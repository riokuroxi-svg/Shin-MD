"""Guardián de sesiones de WhatsApp de los sub-bots de Shin.

Trabajo del guardián (decidido por el usuario: backup + restauración automática):
  · verificación periódica de integridad (¿existen creds? ¿JSON válido? ¿tamaño sano?)
  · respaldo local rotativo por sub-bot (se conservan los últimos N)
  · restauración automática desde el último backup sano si la sesión se corrompe
  · CANDADO ABSOLUTO: este módulo no tiene NINGUNA función que borre una sesión.
    La única 'eliminación' posible es rotar backups viejos y poner en cuarentena
    una copia corrupta (que se conserva para diagnóstico, no se pierde nada).

Contrato de decisión estilo Laya en cada verificación:
    {prob: salud estimada, route: auto/review, route_reason: ...}
"""
from __future__ import annotations
import json
import time
import zipfile
from pathlib import Path

CREDS_NAMES = ("creds.json", "creds", "auth.json", "session.json")


class SessionGuardian:
    def __init__(self, ops_cfg: dict, bitacora):
        self.cfg = ops_cfg
        self.scfg = ops_cfg.get("sessions", {})
        self.bit = bitacora
        self.root = Path(ops_cfg["bot_root"]).resolve()
        self.backup_dir = (self.root / self.scfg.get("backup_dir", "kanshi/backups/sessions")).resolve()
        self.keep = int(self.scfg.get("backup_keep", 3))
        self.dry_run = bool(ops_cfg.get("dry_run", False))

    # ------------------------------------------------------------------ #
    def session_dirs(self) -> list[Path]:
        """Descubre las carpetas de sesión (una por sub-bot o la principal)."""
        out = []
        for d in self.cfg.get("session_dirs", []):
            base = (self.root / d).resolve()
            try:
                base.relative_to(self.root)
            except ValueError:
                continue
            if not base.is_dir():
                continue
            # si la base misma contiene creds, es UNA sesión; si no, cada
            # subcarpeta con creds es un sub-bot
            if self._has_creds(base):
                out.append(base)
            for sub in sorted(base.iterdir()):
                if sub.is_dir() and self._has_creds(sub):
                    out.append(sub)
        # dedup
        seen, uniq = set(), []
        for p in out:
            if p not in seen:
                seen.add(p)
                uniq.append(p)
        return uniq

    def _has_creds(self, d: Path) -> bool:
        return any((d / n).exists() for n in CREDS_NAMES)

    # ------------------------------------------------------------------ #
    def check_integrity(self, d: Path) -> dict:
        """Salud de UNA sesión, estilo Laya: prob = P(sana), route, razón."""
        creds = None
        for n in CREDS_NAMES:
            if (d / n).exists():
                creds = d / n
                break
        if creds is None:
            return {"target": str(d), "prob": 0.05, "action": "review", "route": "review",
                    "prediction_set": ["dañada"], "abstain": False, "healthy": False,
                    "route_reason": "no se encontró archivo de credenciales: sesión incompleta o no vinculada"}
        # JSON válido y no vacío
        try:
            raw = creds.read_bytes()
            if len(raw) < 16:
                return {"target": str(d), "prob": 0.15, "action": "review", "route": "review",
                        "prediction_set": ["dañada"], "abstain": False, "healthy": False,
                        "route_reason": f"credenciales de {len(raw)} bytes: sesión truncada"}
            data = json.loads(raw.decode("utf-8"))
            if not isinstance(data, dict) or not data:
                return {"target": str(d), "prob": 0.25, "action": "review", "route": "review",
                        "prediction_set": ["dañada"], "abstain": False, "healthy": False,
                        "route_reason": "credenciales con estructura inesperada"}
        except (json.JSONDecodeError, UnicodeDecodeError):
            return {"target": str(d), "prob": 0.10, "action": "review", "route": "review",
                    "prediction_set": ["dañada"], "abstain": False, "healthy": False,
                    "route_reason": "credenciales ilegibles (JSON corrupto)"}
        # edad del último archivo escrito (las sesiones activas se refrescan)
        try:
            mtimes = [f.stat().st_mtime for f in d.rglob("*") if f.is_file()]
            age_days = (time.time() - max(mtimes)) / 86400.0 if mtimes else 999
        except OSError:
            age_days = 999
        p = 0.98 if age_days < 30 else (0.85 if age_days < 90 else 0.65)
        nota = ("sesión activa" if age_days < 30 else
                f"sin actividad desde hace {age_days:.0f} días (puede ser normal si el sub-bot está apagado)")
        return {"target": str(d), "prob": p, "action": "keep", "route": "auto",
                "prediction_set": ["sana"], "abstain": age_days >= 90, "healthy": True,
                "route_reason": f"credenciales válidas, {nota}"}

    # ------------------------------------------------------------------ #
    def backup(self, d: Path) -> dict:
        self.backup_dir.mkdir(parents=True, exist_ok=True)
        name = self._key(d)
        ts = time.strftime("%Y%m%d-%H%M%S")
        dst = self.backup_dir / f"{name}-{ts}.zip"
        if self.dry_run:
            return {"target": str(d), "backup": str(dst), "executed": False,
                    "route_reason": "dry_run: no se creó el respaldo"}
        with zipfile.ZipFile(dst, "w", zipfile.ZIP_DEFLATED) as z:
            for f in d.rglob("*"):
                if f.is_file() and not f.is_symlink():
                    z.write(f, f.relative_to(d))
        self._rotate(name)
        return {"target": str(d), "backup": str(dst), "executed": True,
                "route_reason": "respaldo creado"}

    def _key(self, d: Path) -> str:
        try:
            rel = d.resolve().relative_to(self.root)
            return str(rel).replace("\\", "/").replace("/", "_")
        except ValueError:
            return d.name

    def _rotate(self, name: str):
        snaps = sorted(self.backup_dir.glob(f"{name}-*.zip"))
        while len(snaps) > self.keep:
            viejo = snaps.pop(0)
            try:
                viejo.unlink()
            except OSError:
                break

    def latest_backup(self, d: Path) -> Path | None:
        snaps = sorted(self.backup_dir.glob(f"{self._key(d)}-*.zip"))
        return snaps[-1] if snaps else None

    # ------------------------------------------------------------------ #
    def restore(self, d: Path) -> dict:
        """Restauración automática: cuarentena de la sesión corrupta (se
        CONSERVA para diagnóstico) + restauración del último backup sano."""
        snap = self.latest_backup(d)
        if snap is None:
            return {"target": str(d), "executed": False, "route": "review",
                    "route_reason": "sesión dañada pero no hay respaldo: requiere volver a vincular (aviso al admin en bitácora)"}
        if self.dry_run:
            return {"target": str(d), "executed": False, "route": "auto",
                    "route_reason": f"dry_run: se restauraría desde {snap.name}"}
        # cuarentena: la sesión dañada se mueve, nunca se pierde
        quarantine = d.parent / f"{d.name}.corrupt-{time.strftime('%Y%m%d-%H%M%S')}"
        try:
            d.rename(quarantine)
            d.mkdir(parents=True, exist_ok=True)
            with zipfile.ZipFile(snap) as z:
                z.extractall(d)
            ver = self.check_integrity(d)
            ok = ver["healthy"]
            return {"target": str(d), "executed": True, "route": "auto" if ok else "review",
                    "route_reason": (f"restaurada desde {snap.name}; copia dañada preservada en {quarantine.name}"
                                     if ok else "restauración completada pero la verificación falla: revisar"),
                    "healthy": ok}
        except OSError as e:
            return {"target": str(d), "executed": False, "route": "review",
                    "route_reason": f"error restaurando: {e}"}

    # ------------------------------------------------------------------ #
    def refuse_delete(self, d: Path) -> dict:
        """No existe forma de borrar una sesión en Kanshi. Esta función
        documenta el candado y lo deja en la bitácora si alguien lo intenta."""
        r = {"target": str(d), "prob": 0.0, "action": "refused", "route": "auto",
             "route_reason": "candado absoluto: las sesiones de WhatsApp jamás se borran"}
        self.bit.log("session", "refused_delete", str(d), 0.0, "auto", r["route_reason"], False, self.dry_run)
        return r

    # ------------------------------------------------------------------ #
    def run(self) -> dict:
        """Ciclo del guardián: verificar todas, respaldar las sanas,
        restaurar automáticamente las dañadas si hay backup."""
        resumen = {"sesiones": 0, "sanas": 0, "dañadas": 0, "respaldos": 0, "restauradas": 0}
        if not self.scfg.get("guard", True):
            return resumen
        for d in self.session_dirs():
            resumen["sesiones"] += 1
            ver = self.check_integrity(d)
            self.bit.log("session", "verify", str(d), ver["prob"], ver["route"],
                         ver["route_reason"], True, self.dry_run)
            if ver["healthy"]:
                resumen["sanas"] += 1
                if self.scfg.get("backup", True):
                    b = self.backup(d)
                    if b["executed"]:
                        resumen["respaldos"] += 1
                        self.bit.log("session", "backup", str(d), 0.99, "auto", b["route_reason"], True, self.dry_run)
            else:
                resumen["dañadas"] += 1
                if self.scfg.get("restore_on_corrupt", True):
                    r = self.restore(d)
                    if r.get("executed"):
                        resumen["restauradas"] += 1
                    self.bit.log("session", "restore", str(d), 0.9, r.get("route", "review"),
                                 r["route_reason"], bool(r.get("executed")), self.dry_run)
        return resumen
