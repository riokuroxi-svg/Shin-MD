"""Ejecutor de limpieza de Kanshi: temporales, descargas y purga por cuota.

CANDADOS DUROS (en código, no en configuración):
  1. Solo opera DENTRO de la raíz del bot y solo en las carpetas declaradas
     (temp_dirs / download_dirs). Jamás fuera, jamás siguiendo symlinks que escapen.
  2. Las rutas protegidas y todo lo que huela a sesión de WhatsApp son INTOCABLES
     (doble check: política + ejecutor, independientes).
  3. Extensiones de estado (.session, .db, .key, .json...) jamás se borran.
  4. Límite de borrados por ciclo (evita una purga masiva por un bug de reloj).
  5. Modo dry_run: decide y registra, no borra.
Cada decisión y cada acción van a la bitácora con su route_reason.
"""
from __future__ import annotations
import os
import time
from pathlib import Path

from .policy import decide_file, decide_quota, is_protected_path, NEVER_DELETE_EXT

MAX_DELETES_PER_CYCLE = 500


def _file_info(p: Path, now: float) -> dict:
    try:
        st = p.stat()
        ext = p.suffix.lower()
        return {
            "path": str(p),
            "age_hours": max(0.0, (now - st.st_mtime) / 3600.0),
            "size_mb": st.st_size / 1e6,
            # huérfano = descarga PARCIAL incompleta (.part/.crdownload/...);
            # un .tmp normal sigue la retención de temporales (6 h), no esta vía
            "orphan": ext in (".part", ".crdownload", ".download", ".partial"),
        }
    except OSError:
        return {"path": str(p), "age_hours": 0.0, "size_mb": 0.0, "orphan": False}


def _safe_iter_files(d: Path, root: Path):
    """Itera archivos regulares sin seguir symlinks que escapen de la raíz."""
    try:
        for dirpath, dirnames, filenames in os.walk(d, followlinks=False):
            dp = Path(dirpath)
            # no bajar a subdirectorios protegidos
            _rel_ok, _ = True, ""
            for sub in list(dirnames):
                sp = dp / sub
                if sp.is_symlink():
                    try:
                        sp.resolve().relative_to(root)
                    except (ValueError, OSError):
                        dirnames.remove(sub)   # symlink que escapa: se ignora
            for fn in filenames:
                f = dp / fn
                if f.is_symlink():
                    continue
                try:
                    f.resolve().relative_to(root)
                except (ValueError, OSError):
                    continue
                yield f
    except OSError:
        return


class Sweeper:
    def __init__(self, ops_cfg: dict, bitacora):
        self.cfg = ops_cfg
        self.bit = bitacora
        self.root = Path(ops_cfg["bot_root"]).resolve()
        self.dry_run = bool(ops_cfg.get("dry_run", False))

    # ------------------------------------------------------------------ #
    def _allowed_dirs(self, key: str) -> list[Path]:
        out = []
        for d in self.cfg.get(key, []):
            p = (self.root / d).resolve() if not Path(d).is_absolute() else Path(d).resolve()
            try:
                p.relative_to(self.root)
            except ValueError:
                continue                     # fuera de la raíz: jamás
            if p.is_dir():
                out.append(p)
        return out

    def _delete(self, path: Path, domain: str, dec: dict) -> bool:
        # --- triple candado del ejecutor (independiente de la política) ---
        prot, why = is_protected_path(path, self.cfg.get("protected", []), self.cfg["bot_root"])
        if prot or path.suffix.lower() in NEVER_DELETE_EXT:
            self.bit.log(domain, "refused_delete", str(path), dec["prob"], "auto",
                         f"candado del ejecutor: {why or 'extensión de estado'}", False, self.dry_run)
            return False
        try:
            path.resolve().relative_to(self.root)
        except (ValueError, OSError):
            self.bit.log(domain, "refused_delete", str(path), dec["prob"], "auto",
                         "candado del ejecutor: fuera de la raíz del bot", False, self.dry_run)
            return False
        if self.dry_run:
            self.bit.log(domain, "delete", str(path), dec["prob"], dec["route"],
                         dec["route_reason"], False, True, "dry_run")
            return False
        try:
            path.unlink()
            self.bit.log(domain, "delete", str(path), dec["prob"], dec["route"],
                         dec["route_reason"], True, False, "ok")
            return True
        except OSError as e:
            self.bit.log(domain, "delete", str(path), dec["prob"], dec["route"],
                         dec["route_reason"], False, False, f"error: {e}")
            return False

    # ------------------------------------------------------------------ #
    def sweep_kind(self, kind: str, dirs_key: str) -> dict:
        now = time.time()
        resumen = {"revisados": 0, "borrados": 0, "zona_gris": 0, "conservados": 0, "negados": 0}
        borrados = 0
        for d in self._allowed_dirs(dirs_key):
            for f in _safe_iter_files(d, self.root):
                info = _file_info(f, now)
                dec = decide_file(info, kind, self.cfg)
                resumen["revisados"] += 1
                if dec["action"] == "delete" and dec["route"] == "auto":
                    if borrados >= MAX_DELETES_PER_CYCLE:
                        break
                    if self._delete(f, kind, dec):
                        borrados += 1
                        resumen["borrados"] += 1
                    else:
                        resumen["negados"] += 1
                elif dec["route"] == "review":
                    resumen["zona_gris"] += 1
                    self.bit.log(kind, "review", str(f), dec["prob"], dec["route"],
                                 dec["route_reason"], False, self.dry_run)
                else:
                    resumen["conservados"] += 1
        return resumen

    def sweep_quota(self) -> dict:
        now = time.time()
        archivos = []
        for d in self._allowed_dirs("download_dirs"):
            for f in _safe_iter_files(d, self.root):
                archivos.append(_file_info(f, now))
        decisiones = decide_quota(archivos, self.cfg)
        resumen = {"cuota_candidatos": len(decisiones), "borrados": 0}
        borrados = 0
        for dec in decisiones:
            if borrados >= MAX_DELETES_PER_CYCLE:
                break
            if self._delete(Path(dec["target"]), "download", dec):
                borrados += 1
                resumen["borrados"] += 1
        return resumen

    def run(self) -> dict:
        r = {
            "temp": self.sweep_kind("temp", "temp_dirs"),
            "downloads": self.sweep_kind("download", "download_dirs"),
            "cuota": self.sweep_quota(),
        }
        return r
