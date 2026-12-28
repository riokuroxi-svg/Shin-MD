"""OpsEngine: el ciclo de operaciones de Kanshi (lo que corre dentro de Shin).

Un ciclo = salud → sesiones → limpieza → resumen en bitácora. Programable cada
N minutos; también se puede disparar a mano desde el núcleo. NUNCA habla con
usuarios: su única salida son acciones internas y la bitácora auditable.
"""
from __future__ import annotations
import time

from .bitacora import Bitacora
from .sweeper import Sweeper
from .sessions import SessionGuardian
from .health import Health


class OpsEngine:
    def __init__(self, ops_cfg: dict, bitacora: Bitacora | None = None):
        self.cfg = ops_cfg
        self.bit = bitacora or Bitacora()
        self.sweeper = Sweeper(ops_cfg, self.bit)
        self.guardian = SessionGuardian(ops_cfg, self.bit)
        self.health = Health(ops_cfg, self.bit)

    def run_cycle(self) -> dict:
        t0 = time.time()
        resumen = {"ts": time.strftime("%Y-%m-%d %H:%M:%S"),
                   "dry_run": bool(self.cfg.get("dry_run", False))}
        resumen["salud"] = self.health.run()
        resumen["sesiones"] = self.guardian.run()
        resumen["limpieza"] = self.sweeper.run()
        # purga preventiva si el disco está bajo (decisión de salud con ruta auto)
        if resumen["salud"]["disk"].get("action") == "purge_preventive":
            cfg2 = dict(self.cfg)
            cfg2["retention"] = dict(self.cfg["retention"])
            cfg2["retention"]["download_hours"] = min(6, float(self.cfg["retention"]["download_hours"]))
            cfg2["retention"]["disk_quota_mb"] = min(128, float(self.cfg["retention"]["disk_quota_mb"]))
            resumen["purga_preventiva"] = Sweeper(cfg2, self.bit).run()
        resumen["duracion_s"] = round(time.time() - t0, 3)
        self.bit.log("engine", "cycle", str(self.cfg["bot_root"]), 1.0, "auto",
                     f"ciclo de operaciones completado en {resumen['duracion_s']}s",
                     True, self.cfg.get("dry_run", False), "ok")
        return resumen


def run_forever(ops_cfg: dict, once: bool = False):
    """Programador interno. En Shin-MD esto lo llama el núcleo con su propio
    timer (integration/shin); este bucle es para uso standalone/Termux."""
    engine = OpsEngine(ops_cfg)
    if once:
        return engine.run_cycle()
    intervalo = max(1, int(ops_cfg.get("interval_minutes", 30))) * 60
    while True:
        try:
            r = engine.run_cycle()
            print(f"[kanshi-ops] ciclo OK {r['ts']} ({r['duracion_s']}s)")
        except Exception as e:   # el motor jamás tumba al bot
            print(f"[kanshi-ops] error en ciclo (continuando): {e}")
        time.sleep(intervalo)
