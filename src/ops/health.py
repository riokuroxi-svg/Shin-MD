"""Salud del núcleo: disco, logs del bot y del propio Kanshi.

Mismo contrato de decisión. Acciones: rotar logs que superan el límite,
purga preventiva si el disco baja del mínimo, informe de salud para el dueño.
"""
from __future__ import annotations

import shutil
from pathlib import Path


def _dir_mb(p: Path) -> float:
    total = 0
    try:
        for f in p.rglob("*"):
            if f.is_file() and not f.is_symlink():
                total += f.stat().st_size
    except OSError:
        pass
    return total / 1e6


class Health:
    def __init__(self, ops_cfg: dict, bitacora):
        self.cfg = ops_cfg
        self.hcfg = ops_cfg.get("health", {})
        self.bit = bitacora
        self.root = Path(ops_cfg["bot_root"]).resolve()
        self.dry_run = bool(ops_cfg.get("dry_run", False))

    def check_disk(self) -> dict:
        try:
            usage = shutil.disk_usage(self.root)
            free_mb = usage.free / 1e6
        except OSError:
            return {"prob": 0.5, "action": "review", "route": "review",
                    "route_reason": "no se pudo leer el estado del disco", "free_mb": None}
        min_free = float(self.hcfg.get("min_free_disk_mb", 200))
        if free_mb >= min_free:
            return {"prob": 0.99, "action": "keep", "route": "auto", "free_mb": round(free_mb, 1),
                    "route_reason": f"disco sano: {free_mb:.0f} MB libres (mínimo {min_free:.0f} MB)"}
        return {"prob": 0.1, "action": "purge_preventive", "route": "auto", "free_mb": round(free_mb, 1),
                "route_reason": f"disco bajo: {free_mb:.0f} MB libres < {min_free:.0f} MB: se activa purga preventiva de descargas antiguas"}

    def rotate_logs(self) -> dict:
        max_mb = float(self.hcfg.get("max_log_mb", 5))
        rotados = 0
        for lf in self.cfg.get("log_files", []):
            p = (self.root / lf).resolve()
            try:
                p.relative_to(self.root)
            except ValueError:
                continue
            if not p.is_file():
                continue
            size_mb = p.stat().st_size / 1e6
            if size_mb > max_mb:
                dec_reason = (f"log de {size_mb:.1f} MB > {max_mb} MB: se rota a .1 y se empieza uno nuevo")
                if self.dry_run:
                    self.bit.log("log", "rotate", str(p), 0.97, "auto", dec_reason, False, True)
                    continue
                try:
                    old = p.with_suffix(p.suffix + ".1")
                    if old.exists():
                        old.unlink()
                    p.rename(old)
                    p.touch()
                    rotados += 1
                    self.bit.log("log", "rotate", str(p), 0.97, "auto", dec_reason, True, False, "ok")
                except OSError as e:
                    self.bit.log("log", "rotate", str(p), 0.97, "auto", dec_reason, False, False, str(e))
        return {"logs_rotados": rotados}

    def kanshi_self_size(self) -> dict:
        """El propio Kanshi vigila lo que ocupa (modelos, datos, backups)."""
        # producción: bajo la raíz del bot; desarrollo: rutas del repo
        info = {}
        candidatos = []
        for sub in ("data/kanshi", "kanshi/models", "kanshi/backups"):
            candidatos.append(self.root / sub)
        pkg_root = Path(__file__).resolve().parent.parent.parent
        for sub in ("models", "data"):
            candidatos.append(pkg_root / sub)
        for p in candidatos:
            try:
                resolved = p.resolve()
            except OSError:
                continue
            if resolved.is_dir():
                info[str(resolved.relative_to(self.root)) if resolved.is_relative_to(self.root) else str(resolved)] = round(_dir_mb(resolved), 3)
        return info

    def run(self) -> dict:
        disk = self.check_disk()
        self.bit.log("health", "disk", str(self.root), disk["prob"], disk["route"],
                     disk["route_reason"], True, self.dry_run)
        logs = self.rotate_logs()
        return {"disk": disk, **logs, "kanshi_mb": self.kanshi_self_size()}
