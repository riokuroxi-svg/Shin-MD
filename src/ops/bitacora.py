"""Bitácora de operaciones de Kanshi: cada decisión y acción queda registrada.

JSONL append-only en data/ops_log.jsonl. Entrada = qué se decidió, sobre qué,
con qué probabilidad/ruta/razón, y si se ejecutó. Es la 'memoria auditable'
del motor: el admin (dueño del bot) puede revisar todo lo que Kanshi hizo y por
qué. Nunca contiene conversaciones de usuarios (Kanshi no las procesa para hablar).
"""
from __future__ import annotations

import json
import time
from pathlib import Path


class Bitacora:
    def __init__(self, path: str | Path = "data/ops_log.jsonl", max_mb: float = 5.0):
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.max_mb = max_mb

    def log(self, domain: str, action: str, target: str, prob: float,
            route: str, reason: str, executed: bool, dry_run: bool = False,
            result: str = ""):
        entry = {
            "ts": time.strftime("%Y-%m-%d %H:%M:%S"),
            "domain": domain,          # temp | download | session | log | health | filter
            "action": action,          # delete | keep | review | backup | restore | rotate | kick | ...
            "target": str(target),
            "prob": round(float(prob), 4),
            "route": route,            # auto | review
            "route_reason": reason,
            "executed": bool(executed),
            "dry_run": bool(dry_run),
            "result": result,
        }
        with open(self.path, "a", encoding="utf-8") as f:
            f.write(json.dumps(entry, ensure_ascii=False) + "\n")
        self._rotate()
        return entry

    def _rotate(self):
        try:
            if self.path.exists() and self.path.stat().st_size > self.max_mb * 1e6:
                old = self.path.with_suffix(".1.jsonl")
                if old.exists():
                    old.unlink()
                self.path.rename(old)
        except OSError:
            pass

    def tail(self, n: int = 20) -> list[dict]:
        """Últimas n entradas. Tolerante a líneas corruptas: una línea malformada
        NO ciega toda la lectura (se omite, no lanza)."""
        if not self.path.exists():
            return []
        out = []
        for raw in self.path.read_text(encoding="utf-8").splitlines():
            line = raw.strip()
            if not line:
                continue
            try:
                out.append(json.loads(line))
            except json.JSONDecodeError:
                continue
        return out[-n:] if n > 0 else out
