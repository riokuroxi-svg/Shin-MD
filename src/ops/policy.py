"""Contrato de decisión estilo Laya para OPERACIONES internas de Kanshi.

Mismo lenguaje que el dominio de mensajes:
    prob · prediction_set · abstain · route (auto/review) · route_reason

pero las probabilidades salen de curvas de riesgo de política (calibradas por
los márgenes de retención configurados y por la experiencia registrada en la
bitácora), no de una red neuronal: para archivos y sesiones la exactitud y la
auditoría importan más que la generalización.

Bandas de decisión (análogas a las bandas de Wilson del dominio de mensajes):
    edad < retención            -> auto-keep   (prob baja, no se toca)
    retención ≤ edad < 1.5×ret  -> review      (zona gris: se consulta/bitácora)
    edad ≥ 1.5×retención        -> auto-delete (prob ≥ tau_delete, certificada)
Rutas protegidas y sesiones: prob 0, auto-keep SIEMPRE (candado duro en código).
"""
from __future__ import annotations
import math
from pathlib import Path


def _sigmoid(x: float) -> float:
    return 1.0 / (1.0 + math.exp(-max(-30.0, min(30.0, x))))


# extensión -> clase de riesgo para borrado
RISK_EXT = {
    # temporales/parciales: seguro borrar
    ".tmp": "tmp", ".temp": "tmp", ".part": "tmp", ".crdownload": "tmp",
    ".download": "tmp", ".partial": "tmp",
    # medios descargados: sujetos a retención de descargas
    ".mp3": "media", ".m4a": "media", ".ogg": "media", ".opus": "media",
    ".wav": "media", ".mp4": "media", ".mkv": "media", ".webp": "media",
    ".jpg": "media", ".jpeg": "media", ".png": "media", ".gif": "media",
    # bases de datos/estado: NUNCA tocar por limpieza
    ".db": "state", ".sqlite": "state", ".sqlite3": "state", ".json": "state",
    ".key": "state", ".pem": "state", ".session": "state", ".dat": "state",
}

NEVER_DELETE_EXT = {".db", ".sqlite", ".sqlite3", ".key", ".pem", ".session", ".dat", ".json"}

SESSION_MARKERS = ("session", "sessions", "auth", "creds", "subbot", "baileys")


def is_protected_path(path: str | Path, protected: list[str], bot_root: str | Path) -> tuple[bool, str]:
    """¿La ruta cae dentro de una zona protegida? Candado DURO e independiente
    de la configuración de retención: esto no hay política que lo sobreescriba."""
    p = Path(path).resolve()
    root = Path(bot_root).resolve()
    try:
        rel = p.relative_to(root)
        rel_s = str(rel).replace("\\", "/").lower()
    except ValueError:
        return True, "ruta fuera de la raíz del bot: intocable por definición"
    for prot in protected:
        prot_l = str(prot).replace("\\", "/").lower().rstrip("/")
        if rel_s == prot_l or rel_s.startswith(prot_l + "/") or ("/" + prot_l + "/") in ("/" + rel_s + "/"):
            return True, f"'{prot}' es ruta protegida del núcleo"
    # candado anti-sesiones por nombre: aunque alguien cambie la config
    for marker in SESSION_MARKERS:
        if marker in rel_s.split("/"):
            return True, "ruta marcada como sesión/autenticación de WhatsApp: candado absoluto"
    return False, ""


def _age_prob(age_h: float, retention_h: float) -> float:
    """Curva logística de 'seguro de borrar' en función de edad/retención.
    Centrada en 1.25×retención: joven -> ~0, viejo -> ~1."""
    if retention_h <= 0:
        return 0.99
    x = (age_h / retention_h - 1.25) * 6.0
    return _sigmoid(x)


def decide_file(info: dict, kind: str, ops_cfg: dict) -> dict:
    """Decide sobre UN archivo. info = {path, age_hours, size_mb, orphan}.
    kind = 'temp' | 'download'. Devuelve decisión estilo Laya."""
    path = info["path"]
    age = float(info.get("age_hours", 0.0))
    ext = Path(path).suffix.lower()
    retention = ops_cfg["retention"]["temp_hours"] if kind == "temp" else ops_cfg["retention"]["download_hours"]
    orphan_h = ops_cfg["retention"].get("orphan_tmp_age_hours", 2)

    base = {
        "target": str(path), "kind": kind, "age_hours": round(age, 2),
        "retention_hours": retention,
    }

    # --- candado 1: rutas protegidas / sesiones ---
    prot, why = is_protected_path(path, ops_cfg.get("protected", []), ops_cfg["bot_root"])
    if prot:
        return {**base, "prob": 0.0, "action": "keep", "route": "auto",
                "prediction_set": ["keep"], "abstain": False,
                "route_reason": f"candado: {why}"}

    # --- candado 2: extensiones de estado (sesiones, creds, bases de datos) ---
    if ext in NEVER_DELETE_EXT:
        return {**base, "prob": 0.0, "action": "keep", "route": "auto",
                "prediction_set": ["keep"], "abstain": False,
                "route_reason": f"extensión '{ext}' es estado del bot (sesiones/creds/BD): jamás se borra por limpieza"}

    # --- huérfanos/parciales de descarga: política propia más agresiva y segura.
    # Un .tmp/.temp normal NO entra aquí: sigue su retención normal (6 h).
    if info.get("orphan"):
        p = _age_prob(age, orphan_h)
        if age >= orphan_h * 1.5:
            return {**base, "prob": round(p, 4), "action": "delete", "route": "auto",
                    "prediction_set": ["delete"], "abstain": False,
                    "route_reason": f"archivo temporal/parcial huérfano con {age:.1f}h ≥ 1.5×{orphan_h}h: purga segura"}
        if age >= orphan_h:
            return {**base, "prob": round(p, 4), "action": "review", "route": "review",
                    "prediction_set": ["delete", "keep"], "abstain": True,
                    "route_reason": f"temporal/parcial en zona gris ({age:.1f}h): se deja para el próximo ciclo"}
        return {**base, "prob": round(p, 4), "action": "keep", "route": "auto",
                "prediction_set": ["keep"], "abstain": False,
                "route_reason": f"temporal/parcial reciente ({age:.1f}h < {orphan_h}h): aún en uso posible"}

    # --- política general por retención ---
    p = _age_prob(age, retention)
    tau_delete = 0.95
    if p >= tau_delete and age >= retention * 1.5:
        return {**base, "prob": round(p, 4), "action": "delete", "route": "auto",
                "prediction_set": ["delete"], "abstain": False,
                "route_reason": f"edad {age:.1f}h ≥ 1.5×retención ({retention}h): banda certificada de purga"}
    if age >= retention:
        return {**base, "prob": round(p, 4), "action": "review", "route": "review",
                "prediction_set": ["delete", "keep"], "abstain": True,
                "route_reason": f"edad {age:.1f}h ≥ retención ({retention}h) pero < 1.5×: zona gris, espera margen"}
    return {**base, "prob": round(p, 4), "action": "keep", "route": "auto",
            "prediction_set": ["keep"], "abstain": False,
            "route_reason": f"edad {age:.1f}h < retención ({retention}h): se conserva"}


def decide_quota(file_infos: list[dict], ops_cfg: dict) -> list[dict]:
    """Purga por cuota de downloads: si la carpeta supera disk_quota_mb, se
    purga lo MÁS VIEJO primero hasta bajar a purge_to_percent de la cuota.
    Devuelve decisiones estilo Laya por archivo candidato."""
    quota = float(ops_cfg["retention"].get("disk_quota_mb", 512))
    target_pct = float(ops_cfg["retention"].get("purge_to_percent", 60)) / 100.0
    total = sum(f.get("size_mb", 0.0) for f in file_infos)
    if total <= quota:
        return []
    objetivo = quota * target_pct
    decisiones = []
    liberado = 0.0
    exceso = total - objetivo
    for f in sorted(file_infos, key=lambda x: -x.get("age_hours", 0.0)):
        if liberado >= exceso:
            break
        prot, why = is_protected_path(f["path"], ops_cfg.get("protected", []), ops_cfg["bot_root"])
        ext = Path(f["path"]).suffix.lower()
        if prot or ext in NEVER_DELETE_EXT:
            continue
        edad = f.get("age_hours", 0.0)
        p = min(0.99, 0.90 + 0.09 * min(1.0, edad / 168.0))  # viejo => más seguro
        decisiones.append({
            "target": str(f["path"]), "kind": "download_quota", "age_hours": round(edad, 2),
            "size_mb": round(f.get("size_mb", 0.0), 3),
            "prob": round(p, 4), "action": "delete", "route": "auto",
            "prediction_set": ["delete"], "abstain": False,
            "route_reason": (f"cuota de descargas superida ({total:.0f} MB > {quota:.0f} MB): "
                             f"purga del más viejo primero hasta {int(target_pct*100)}% de cuota"),
        })
        liberado += f.get("size_mb", 0.0)
    return decisiones
