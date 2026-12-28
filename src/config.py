"""Carga y resolución de rutas de configuración de Kanshi."""
from __future__ import annotations
import os
from pathlib import Path
import yaml

ROOT = Path(__file__).resolve().parent.parent


def load_config(path: str | os.PathLike | None = None) -> dict:
    """Carga config.yaml (o el path dado) y resuelve rutas relativas a la raíz."""
    p = Path(path) if path else ROOT / "configs" / "config.yaml"
    cfg = yaml.safe_load(p.read_text(encoding="utf-8"))
    return _resolve_paths(cfg)


def load_tasks(path: str | os.PathLike | None = None) -> list[dict]:
    p = Path(path) if path else ROOT / "configs" / "tasks.yaml"
    return yaml.safe_load(p.read_text(encoding="utf-8"))


def _resolve_paths(cfg: dict) -> dict:
    base = ROOT
    for key in ("data_dir", "models_dir", "cache_dir"):
        if key in cfg["paths"]:
            cfg["paths"][key] = str((base / cfg["paths"][key]).resolve())
    # crea directorios si no existen
    for key in ("data_dir", "models_dir", "cache_dir"):
        Path(cfg["paths"][key]).mkdir(parents=True, exist_ok=True)
    return cfg


def env_or(cfg_value, env_name: str, default=None):
    if cfg_value not in (None, ""):
        return cfg_value
    return os.environ.get(env_name, default)


if __name__ == "__main__":
    c = load_config()
    print("Proyecto:", c["project"]["name"], c["project"]["version"])
    print("Rutas:", c["paths"])
