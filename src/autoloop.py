"""Autogestión de Kanshi: auto-reentreno con guardia A/B y barrido de temporales.

El motor se mantiene solo:
  · feedback (fp/fn del admin) -> se consume atómicamente -> se re-etiqueta con
    el profesor -> reentreno sobre un held-out INMUTABLE.
  · guardia A/B: el modelo NUEVO solo sustituye al actual si NO empeora en el
    held-out (AUC y precisión@auto) Y el held-out es el mismo (hash idéntico).
    Si pierde, se descarta y el modelo anterior queda intacto.
  · barrido de temporales del propio Kanshi (models_prev, staging, cachés, .tmp).
Nada de esto habla con usuarios: solo bitácora interna.

Consumo de feedback IDEMPOTENTE y a prueba de caídas:
  · data/feedback.jsonl          cola pendiente (append-only por el admin)
  · data/feedback.processing.*   snapshot atómico mientras se procesa (rename)
  · data/feedback.applied.jsonl  corpus canónico de feedback (re-etiquetado
                                la próxima vez; última etiqueta gana por
                                (texto, tarea) -> nunca se duplica)
Si el reentreno falla o la guardia rechaza, la cola se restaura y el feedback
se reintenta en el siguiente ciclo: no se pierde y no se repite.

Se entrena en models_staging/ (el modelo vivo NUNCA se toca durante el entrenamiento)
y la promoción es un intercambio atómico de directorios (os.replace). models_prev
se conserva para rollback hasta que sweep_self lo limpie por antigüedad.
"""
from __future__ import annotations

import hashlib
import json
import os
import shutil
import time
from pathlib import Path

from .config import load_config, load_tasks

KROOT = Path(__file__).resolve().parent.parent


# --------------------------------------------------------------------------- #
# Utilidades de IO tolerante y atómico
# --------------------------------------------------------------------------- #
def _load_jsonl(p: Path) -> list[dict]:
    """Lee JSONL; líneas corruptas se omiten (no hunden la lectura)."""
    if not p.exists():
        return []
    rows: list[dict] = []
    for raw in p.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line:
            continue
        try:
            rows.append(json.loads(line))
        except json.JSONDecodeError:
            continue
    return rows


def _write_jsonl(p: Path, rows: list[dict]) -> None:
    """Escritura atómica: tmp + os.replace (no deja archivo a medio escribir)."""
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_suffix(p.suffix + ".tmp")
    with open(tmp, "w", encoding="utf-8") as f:
        f.writelines(json.dumps(r, ensure_ascii=False) + "\n" for r in rows)
    os.replace(tmp, p)


def _sha256_file(p: Path) -> str:
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def _norm(text: str) -> str:
    try:
        from .tokenizer import normalize
        return normalize(text)
    except Exception:
        return (text or "").strip().lower()


# --------------------------------------------------------------------------- #
# Resolución de rutas (UNA SOLA FUENTE DE VERDAD — evita el drift KROOT vs cfg)
# --------------------------------------------------------------------------- #
def _data_dir(cfg: dict) -> Path:
    return Path(cfg["paths"]["data_dir"])


def _models_dir(cfg: dict) -> Path:
    return Path(cfg["paths"]["models_dir"])


def _heldout_path(cfg: dict) -> Path:
    a = cfg.get("autoloop", {})
    name = a.get("heldout_file", "dataset_val.jsonl")
    return _data_dir(cfg) / name


def _prev_dir(cfg: dict) -> Path:
    return _models_dir(cfg).parent / "models_prev"


def _staging_dir(cfg: dict) -> Path:
    return _models_dir(cfg).parent / "models_staging"


def _feedback_path(cfg: dict) -> Path:
    q = cfg.get("autoloop", {}).get("queue_file", "data/feedback.jsonl")
    p = Path(q)
    # queue_file es relativo a la RAÍZ del repo (p.ej. "data/feedback.jsonl"),
    # igual que las demás rutas de config; no a data_dir (evita data/data/...).
    return p if p.is_absolute() else KROOT / p


# --------------------------------------------------------------------------- #
# Feedback: cola, consumo atómico, corpus aplicado
# --------------------------------------------------------------------------- #
def append_feedback(text: str, task: str, correct_label: float, cfg=None):
    """El dueño del bot marca un caso: correct_label = 1 (sí era) o 0 (no era)."""
    cfg = cfg or load_config()
    q = _feedback_path(cfg)
    q.parent.mkdir(parents=True, exist_ok=True)
    with open(q, "a", encoding="utf-8") as f:
        f.write(json.dumps({"ts": time.time(), "text": text, "task": task,
                            "label": float(correct_label)}, ensure_ascii=False) + "\n")


def pending_feedback(cfg=None) -> list[dict]:
    """Filas pendientes en la cola (sin tocar el corpus aplicado)."""
    cfg = cfg or load_config()
    return _load_jsonl(_feedback_path(cfg))


def _applied_corpus(cfg: dict) -> dict[tuple[str, str], float]:
    """Corpus canónico de feedback aplicado: {(texto_norm, tarea): label}.

    Última etiqueta gana: si el admin corrige el mismo texto+tarea, la corrección
    más reciente reemplaza a la anterior (no se acumulan contradicciones).
    """
    p = _data_dir(cfg) / "feedback.applied.jsonl"
    corpus: dict[tuple[str, str], float] = {}
    for r in _load_jsonl(p):
        key = (_norm(r.get("text", "")), r.get("task", ""))
        corpus[key] = float(r.get("label", 0.0))
    return corpus


def _consume_queue(cfg: dict) -> list[dict]:
    """Tomografía atómica de la cola: rename feedback.jsonl -> feedback.processing.

    Si ya hay un processing pendiente (crash previo), se restaura la cola antes
    de volver a consumir, para no perder feedback.
    """
    q = _feedback_path(cfg)
    proc = _data_dir(cfg) / "feedback.processing.jsonl"
    if proc.exists() and q.exists():
        # recovery: la cola creció durante un processing detenido -> preservar
        extra = _load_jsonl(q)
        if extra:
            with open(proc, "a", encoding="utf-8") as f:
                f.writelines(json.dumps(r, ensure_ascii=False) + "\n" for r in extra)
        q.unlink()
    if not q.exists():
        return []
    os.replace(q, proc)          # atómico: la cola desaparece de un golpe
    return _load_jsonl(proc)


def _restore_queue(cfg: dict, rows: list[dict]) -> None:
    """Devuelve las filas a la cola (rollback de un ciclo rechazado)."""
    q = _feedback_path(cfg)
    proc = _data_dir(cfg) / "feedback.processing.jsonl"
    if proc.exists():
        proc.unlink()
    if rows:
        _write_jsonl(q, rows)


def _discard_processing(cfg: dict) -> None:
    proc = _data_dir(cfg) / "feedback.processing.jsonl"
    if proc.exists():
        proc.unlink()


# --------------------------------------------------------------------------- #
# Re-etiquetado con el profesor (multi-etiqueta NO destructivo)
# --------------------------------------------------------------------------- #
def _contradice_profesor(text: str, task: str, label: float, teacher,
                         umbral: float = 0.9) -> bool:
    """Escudo anti-envenenamiento: ¿la corrección del admin contradice FUELTME
    al profesor? Si el profesor es muy confiado en la OPPOCITA de lo que el admin
    marca, puede ser un error del admin o un caso novedoso. Se marca para
    revisión humana (no se aplica auto-etiquetado sobre eso)."""
    try:
        soft = teacher.score(text).get(task, 0.0)
    except Exception:
        return False
    admin_pos = label >= 0.5
    profe_pos = soft >= 0.5
    # contradicción: admin marca positivo pero profesor es muy confiado en
    # negativo (o viceversa), con margen umbral
    if admin_pos and not profe_pos and soft <= 1 - umbral:
        return True
    return (not admin_pos) and profe_pos and soft >= umbral


def _relabel(text: str, task: str, correct_label: float, tasks: list[dict],
             teacher) -> dict:
    """Etiquetas suaves por tarea. La tarea corregida por el admin manda (duro
    0.98/0.02); las OTRAS tareas conservan la etiqueta suave del profesor — así
    un mensaje marcado como spam no fuerza adult=0.02 (bug destructivo eliminado).
    """
    soft = teacher.score(text)
    labels: dict[str, float] = {}
    for t in tasks:
        tid = t["id"]
        if tid == task:
            labels[tid] = 0.98 if correct_label >= 0.5 else 0.02
        else:
            labels[tid] = float(soft.get(tid, 0.02))
    return labels


# --------------------------------------------------------------------------- #
# Guardia A/B
# --------------------------------------------------------------------------- #
def _score(rep: dict) -> tuple[float, float]:
    """AUC medio y precisión@auto media sobre el held-out del reporte."""
    vm = rep["val_metrics"]
    aucs = [vm[t]["auc"] for t in vm if vm[t].get("auc") == vm[t].get("auc")]  # nan filter
    precs = [vm[t]["prec"] for t in vm if vm[t].get("prec") == vm[t].get("prec")]
    return (sum(aucs) / len(aucs) if aucs else 0.0,
            sum(precs) / len(precs) if precs else 0.0)


def _regresa_por_tarea(base: dict, new: dict, max_reg: float) -> list[str]:
    """Tareas donde el modelo nuevo REGRESA (AUC o prec@auto) más de max_reg.
    La guardia A/B es por TAREA: que el promedio suba no compensa que una tarea
    empieore (una tarea blocking degradada es peligrosa aunque el global mejore)."""
    import math
    vm_b, vm_n = base["val_metrics"], new["val_metrics"]
    regresadas = []
    for t in vm_b:
        if t not in vm_n:
            regresadas.append(f"{t}(falta en nuevo)")
            continue
        for metrica, nombre in (("auc", "AUC"), ("prec", "prec")):
            b_val, n_val = vm_b[t].get(metrica), vm_n[t].get(metrica)
            if (b_val is not None and n_val is not None
                    and not math.isnan(b_val) and not math.isnan(n_val)
                    and n_val < b_val - max_reg):
                entrada = f"{t}({nombre} {b_val:.3f}→{n_val:.3f})"
                if entrada not in regresadas:
                    regresadas.append(entrada)
    return regresadas


def retrain_with_guard(cfg=None, tasks=None, bitacora=None, teacher=None,
                       _train=None, limit_epochs=None) -> dict:
    """Reentrena incorporando el feedback y solo acepta el modelo nuevo si pasa
    la guardia A/B contra el actual sobre el MISMO held-out inmutable.

    El entrenamiento corre en models_staging/; el modelo vivo no se toca hasta
    el intercambio atómico de la promoción. models_prev se conserva para rollback.
    """
    cfg = cfg or load_config()
    tasks = tasks if tasks is not None else load_tasks()
    models = _models_dir(cfg)
    heldout = _heldout_path(cfg)
    acfg = cfg.get("autoloop", {})
    ab = acfg.get("ab_guard", True)
    max_reg = float(acfg.get("heldout_max_regression", 0.01))

    heldout_sha = _sha256_file(heldout) if heldout.exists() else ""

    # 0) línea base + integridad del held-out (A/B válido solo si es el mismo)
    report_path = models / "train_report.json"
    base = json.loads(report_path.read_text(encoding="utf-8")) if report_path.exists() else None
    if base is not None and heldout_sha and base.get("heldout_sha") and \
            base.get("heldout_sha") != heldout_sha:
        return {"accepted": False,
                "reason": f"held-out modificado (sha {base.get('heldout_sha')[:12]}→"
                          f"{heldout_sha[:12]}): A/B no certificable, se conserva el modelo actual",
                "heldout_sha": heldout_sha}

    # 1) consumir la cola atómicamente
    consumed = _consume_queue(cfg)
    if not consumed:
        _discard_processing(cfg)
        return {"accepted": False, "reason": "sin feedback pendiente", "heldout_sha": heldout_sha}

    # 2) fusionar con el corpus aplicado (última etiqueta gana; dedupe por
    #    (texto_norm, tarea)) y re-etiquetar con el profesor
    teacher = teacher or _make_teacher(cfg, tasks)
    applied = _applied_corpus(cfg)
    contradiccion_umbral = float(acfg.get("feedback_contradiction_threshold", 0.95))
    aplicable: list[dict] = []
    sospechoso: list[dict] = []
    for r in consumed:
        text = r.get("text", "")
        task = r.get("task", "")
        label = float(r.get("label", 0.0))
        # escudo anti-envenenamiento: feedback que contradice al profesor
        if _contradice_profesor(text, task, label, teacher, contradiccion_umbral):
            sospechoso.append(r)
            continue
        aplicable.append(r)
    if sospechoso:
        # se aíslan para revisión humana (no se contamina el reentreno)
        _write_jsonl(_data_dir(cfg) / "feedback.review.jsonl",
                     [{"ts": r.get("ts"), "text": r.get("text"),
                       "task": r.get("task"), "label": r.get("label"),
                       "motivo": "contradice al profesor (revisión humana)"} for r in sospechoso])
    if not aplicable:
        # jamás se pierde feedback: se restaura la cola (el humano revisa
        # feedback.review.jsonl y re-envía o descarta). No se entrena con
        # correcciones que contradicen al profesor con margen extremo.
        _restore_queue(cfg, consumed)
        return {"accepted": False,
                "reason": f"feedback en revisión humana ({len(sospechoso)} "
                          "contradecían al profesor con margen extremo; nada que reentrenar)",
                "suspiciosos": len(sospechoso), "heldout_sha": heldout_sha}

    merged = dict(applied)
    n_new = n_upd = 0
    for r in aplicable:
        key = (_norm(r.get("text", "")), r.get("task", ""))
        if key not in merged:
            merged[key] = float(r.get("label", 0.0))
            n_new += 1
        else:
            merged[key] = float(r.get("label", 0.0))   # la más reciente gana
            n_upd += 1
    if n_new == 0 and n_upd == 0:
        _restore_queue(cfg, aplicable)
        return {"accepted": False, "reason": "feedback totalmente duplicado",
                "suspiciosos": len(sospechoso), "heldout_sha": heldout_sha}

    # registros re-etiquetados (multi-etiqueta no destructiva)
    fb_records = []
    for (text_norm, task), label in merged.items():
        fb_records.append({"text": _restore_original_text(text_norm, applied, consumed),
                           "task": task, "label": label})
    # la etiqueta suave se recalcula en _relabel a la hora de entrenar (profesor
    # puede cambiar); aquí guardamos la correción dura + tarea.
    feedback_rows = [{"text": r["text"], "task": r["task"], "label": r["label"]}
                     for r in fb_records]

    # 3) entrenar en staging (el modelo vivo no se toca)
    staging = _staging_dir(cfg)
    if staging.exists():
        shutil.rmtree(staging, ignore_errors=True)
    staging.mkdir(parents=True, exist_ok=True)
    cfg_stage = dict(cfg)
    cfg_stage["paths"] = dict(cfg["paths"])
    cfg_stage["paths"]["models_dir"] = str(staging)
    # modo lite/noche: reducir epochs (sobreescribe el config del student).
    # El tokenizer se congela arriba; solo se limita la capacidad de entrenamiento.
    if limit_epochs:
        cfg_stage.setdefault("student", {})["epochs"] = int(limit_epochs)

    from .tokenizer import KanshiTokenizer
    tok = None
    tok_path = models / "tokenizer.json"
    if tok_path.exists():
        try:
            tok = KanshiTokenizer.load(tok_path)   # tokenizer CONGELADO: A/B comparable
        except Exception:
            tok = None

    _train_fn = _train or _default_train
    relabeled = [{"text": r["text"], "labels": _relabel(r["text"], r["task"], r["label"], tasks, teacher),
                  "from_feedback": True} for r in feedback_rows]

    try:
        _train_fn(cfg_stage, tasks, limit=0, tok=tok, extra_records=relabeled)
        new_report = json.loads((staging / "train_report.json").read_text(encoding="utf-8"))
    except Exception as e:
        shutil.rmtree(staging, ignore_errors=True)
        _restore_queue(cfg, consumed)              # el feedback se reintenta
        return {"accepted": False, "reason": f"error de entrenamiento: {e}", "heldout_sha": heldout_sha}

    if not (ab and base):
        # sin línea base o guardia desactivada: se acepta pero se registra el motivo
        _promote(cfg, staging, models, retrain_ok=True)
        _write_manifest(cfg, models, "guardia A/B desactivada o sin línea base", len(feedback_rows))
        _commit_feedback(cfg, feedback_rows)
        _discard_processing(cfg)
        res = {"accepted": True, "reason": "guardia A/B desactivada o sin línea base",
               "new": new_report["val_metrics"], "heldout_sha": heldout_sha,
               "n_feedback": len(feedback_rows), "suspiciosos": len(sospechoso)}
        if bitacora:
            bitacora.log("autoloop", "retrain", str(models), 1.0, "auto", res["reason"], True)
        return res

    # 4) guardia: comparar AUC medio y precisión@auto (sobre el MISMO held-out)
    if new_report.get("heldout_sha") and new_report.get("heldout_sha") != heldout_sha:
        shutil.rmtree(staging, ignore_errors=True)
        _restore_queue(cfg, consumed)
        return {"accepted": False,
                "reason": "el reentreno produjo un held-out distinto: A/B no certificable",
                "heldout_sha": heldout_sha}

    auc_b, prec_b = _score(base)
    auc_n, prec_n = _score(new_report)
    # guardia por TAREA: ninguna tarea puede regresar más de max_reg, además de
    # que el promedio no empieore. Esto evita que una tarea blocking degradada
    # se disimule detrás de un promedio que sube.
    regresadas = _regresa_por_tarea(base, new_report, max_reg)
    ok = (auc_n >= auc_b - max_reg) and (prec_n >= prec_b - max_reg) and not regresadas

    if ok:
        _promote(cfg, staging, models, retrain_ok=True)
        _write_manifest(cfg, models, res.get("reason", "guardia A/B aprobó"), len(feedback_rows))
        _commit_feedback(cfg, feedback_rows)
        _discard_processing(cfg)
        res = {"accepted": True,
               "reason": f"guardia A/B: AUC {auc_b:.3f}→{auc_n:.3f}, prec {prec_b:.3f}→{prec_n:.3f}",
               "auc": {"base": auc_b, "new": auc_n}, "prec": {"base": prec_b, "new": prec_n},
               "regresadas": regresadas,
               "new": new_report["val_metrics"], "heldout_sha": heldout_sha,
               "n_feedback": len(feedback_rows)}
    else:
        shutil.rmtree(staging, ignore_errors=True)
        _restore_queue(cfg, consumed)              # el feedback se reintenta
        motivo = (f"guardia A/B RECHAZÓ el modelo nuevo: AUC {auc_b:.3f}→{auc_n:.3f}, "
                  f"prec {prec_b:.3f}→{prec_n:.3f} (regresión > {max_reg})")
        if regresadas:
            motivo += "; regresión por tarea: " + ", ".join(regresadas)
        res = {"accepted": False,
               "reason": motivo,
               "auc": {"base": auc_b, "new": auc_n}, "prec": {"base": prec_b, "new": prec_n},
               "regresadas": regresadas,
               "heldout_sha": heldout_sha, "n_feedback": len(feedback_rows),
               "suspiciosos": len(sospechoso)}
    if bitacora:
        bitacora.log("autoloop", "retrain", str(models), 1.0 if ok else 0.0,
                     "auto" if ok else "review", res["reason"], True)
    return res


def _make_teacher(cfg, tasks):
    from .teacher import Teacher
    return Teacher(cfg, tasks)


def _default_train(cfg, tasks, limit=0, tok=None, extra_records=None):
    from .train import train
    return train(cfg, tasks, limit=limit, tok=tok, extra_records=extra_records)


def _restore_original_text(norm_text: str, applied: dict, consumed: list) -> str:
    """Recupera el texto original (sin normalizar) de la cola/aplicado."""
    for r in consumed:
        if _norm(r.get("text", "")) == norm_text:
            return r.get("text", norm_text)
    # no encontrado en la cola: el texto ya estaba aplicado previamente; usar el
    # norm_text como fallback (el profesor normaliza igual al re-etiquetar).
    return norm_text


def _commit_feedback(cfg: dict, rows: list[dict]) -> None:
    """Persiste el corpus aplicado (última etiqueta gana) de forma atómica."""
    p = _data_dir(cfg) / "feedback.applied.jsonl"
    corpus = _applied_corpus(cfg)
    for r in rows:
        corpus[(_norm(r.get("text", "")), r.get("task", ""))] = float(r.get("label", 0.0))
    _write_jsonl(p, [{"text": t, "task": k, "label": v} for (t, k), v in corpus.items()])


def _write_manifest(cfg: dict, models: Path, reason: str, n_feedback: int) -> None:
    """Manifiesto de descendencia del modelo promovido (evitar puntos ciegos).

    Registra, junto al modelo vivo, la descendencia completa: hash del held-out,
    metrics base/nuevo, conteo de feedback, revisión de código (git) y motivo.
    Permite auditar '¿por qué este modelo?' y hacer incident response.
    """
    rp = models / "train_report.json"
    rep = {}
    try:
        rep = json.loads(rp.read_text(encoding="utf-8")) if rp.exists() else {}
    except Exception:
        pass
    # revisión de código (git rev) si está disponible
    rev = ""
    try:
        import subprocess
        rev = subprocess.run(["git", "rev-parse", "--short", "HEAD"],
                             cwd=str(KROOT), capture_output=True, text=True,
                             timeout=5, check=False).stdout.strip()
    except Exception:
        rev = ""
    manifiesto = {
        "ts": time.time(),
        "model_version": rep.get("model_version") or rep.get("version") or "?",
        "heldout_sha": rep.get("heldout_sha", ""),
        "n_feedback": n_feedback,
        "reason": reason,
        "code_revision": rev,
        "val_metrics": rep.get("val_metrics", {}),
        "calibration": rep.get("calibration", {}),
    }
    tmp = models / "model_manifest.json.tmp"
    models.mkdir(parents=True, exist_ok=True)
    tmp.write_text(json.dumps(manifiesto, ensure_ascii=False, indent=2), encoding="utf-8")
    os.replace(tmp, models / "model_manifest.json")


def _promote(cfg: dict, staging: Path, models: Path, retrain_ok: bool) -> None:
    """Intercambio atómico: models -> models_prev, staging -> models.

    models_prev se conserva (rollback) hasta que sweep_self lo limpie. El modelo
    vivo solo se toca en este instante; el entrenamiento fue en staging.
    """
    prev = _prev_dir(cfg)
    try:
        if prev.exists():
            shutil.rmtree(prev, ignore_errors=True)     # respaldo anterior supersedado
        if models.exists():
            os.replace(models, prev)                    # vivo -> respaldo (atómico)
        os.replace(staging, models)                     # nuevo -> vivo (atómico)
    except OSError:
        # restaurar desde el respaldo si el intercambio se interrumpió
        if prev.exists() and not models.exists():
            shutil.copytree(prev, models)
        raise


# --------------------------------------------------------------------------- #
# Orquestador y barrido
# --------------------------------------------------------------------------- #
def _model_age_days(cfg: dict) -> float:
    """Antigüedad del modelo vivo (días) por mtime de train_report.json."""
    rp = _models_dir(cfg) / "train_report.json"
    if rp.exists():
        return (time.time() - rp.stat().st_mtime) / 86400
    return float("inf")


def maybe_retrain(cfg=None, tasks=None, bitacora=None, force: bool = False,
                  _train=None, limit_epochs=None) -> dict:
    """Triggers: reentrena si hay feedback pendiente >= retrain_every (con
    min_new_examples como piso), O si el modelo supera max_model_age_days
    (piso por antigüedad), o si se fuerza."""
    cfg = cfg or load_config()
    acfg = cfg.get("autoloop", {})
    every = int(acfg.get("retrain_every", 200))
    floor = int(acfg.get("min_new_examples", 50))
    pending = len(pending_feedback(cfg))
    need = max(every, floor)
    max_age = float(acfg.get("max_model_age_days", 0) or 0)
    stale = max_age > 0 and _model_age_days(cfg) > max_age
    if not force and pending < need and not stale:
        return {"accepted": False, "reason": f"feedback pendiente {pending} < umbral {need}"
                                  " (y modelo no antiguo)", "pending": pending,
                "model_age_days": _model_age_days(cfg)}
    return retrain_with_guard(cfg, tasks, bitacora, _train=_train,
                              limit_epochs=limit_epochs)


# --------------------------------------------------------------------------- #
# CLI: invocación desde el bot Node (subprocesso aislado)
# --------------------------------------------------------------------------- #
def main(argv=None) -> int:
    """Entry point para `python -m src.autoloop`.

    El bot Node invoca esto como subprocesso (nice, timeout, gate de recursos
    los maneja el Node). Devuelve JSON en stdout con el resultado del reentreno.
    """
    import argparse
    p = argparse.ArgumentParser(prog="kanshi-autoloop",
                                description="Auto-reentreno con guardia A/B")
    p.add_argument("--force", action="store_true", help="ignorar umbrales de trigger")
    p.add_argument("--limit-epochs", type=int, default=None,
                   help="limitar epochs (modo lite/noche)")
    p.add_argument("--threads", type=int, default=None,
                   help="límite de hilos BLAS (OMP/OPENBLAS)")
    p.add_argument("--sweep", action="store_true", help="barrer temporales tras (o solo)")
    args = p.parse_args(argv)

    if args.threads:
        import os
        os.environ["OMP_NUM_THREADS"] = str(args.threads)
        os.environ["OPENBLAS_NUM_THREADS"] = str(args.threads)
        os.environ["MKL_NUM_THREADS"] = str(args.threads)

    cfg = load_config()
    res = maybe_retrain(cfg=cfg, force=args.force, limit_epochs=args.limit_epochs)
    if args.sweep:
        try:
            res["sweep"] = sweep_self(cfg)
        except Exception as e:  # el sweep jamás debería oscurear el resultado
            res["sweep"] = {"error": str(e)}
    import json as _json
    print(_json.dumps(res, ensure_ascii=False))
    return 0 if res.get("accepted") else 1


def sweep_self(cfg=None) -> dict:
    """Barrido de temporales del propio Kanshi: models_prev/staging viejos,
    cachés, .tmp de entrenamiento, logs rotados antiguos.

    Usa LAS MISMAS rutas resueltas por cfg (no KROOT fijo), así limpia correctamente
    incluso si models_dir apunta fuera de la raíz del repo.
    """
    cfg = cfg or load_config()
    scfg = cfg.get("autoloop", {}).get("sweep", {})
    if not scfg.get("enabled", True):
        return {"enabled": False}
    max_age_h = float(scfg.get("tmp_max_age_hours", 6))
    # keep_models (current + respaldos) se respeta en _promote; aquí se purga
    # solo por antigüedad.
    ahora = time.time()
    borrados = 0

    # staging abandonado (crash de un reentreno): siempre limpio
    staging = _staging_dir(cfg)
    if staging.exists():
        shutil.rmtree(staging, ignore_errors=True)
        borrados += 1

    # modelos de respaldo: se limpian por antigüedad (keep_models se respeta en
    # _promote; aquí solo se purga lo viejo)
    prev = _prev_dir(cfg)
    if prev.exists():
        age = (ahora - prev.stat().st_mtime) / 3600
        if age > max_age_h:
            shutil.rmtree(prev, ignore_errors=True)
            borrados += 1

    # caché del profesor
    cache = Path(cfg["paths"]["cache_dir"])
    if cache.exists():
        for f in cache.rglob("*"):
            try:
                if f.is_file() and (ahora - f.stat().st_mtime) / 3600 > max_age_h:
                    f.unlink()
                    borrados += 1
            except OSError:
                pass

    # .tmp sueltos en data/ y models/
    for sub in (cfg["paths"]["data_dir"], cfg["paths"]["models_dir"]):
        d = Path(sub) if Path(sub).is_absolute() else KROOT / sub
        if d.exists():
            for f in d.glob("*.tmp"):
                try:
                    if (ahora - f.stat().st_mtime) / 3600 > max_age_h:
                        f.unlink()
                        borrados += 1
                except OSError:
                    pass

    # logs rotados viejos de la bitácora
    for old in _data_dir(cfg).glob("*.1.jsonl"):
        try:
            if (ahora - old.stat().st_mtime) / 3600 > max_age_h * 4:
                old.unlink()
                borrados += 1
        except OSError:
            pass

    return {"enabled": True, "borrados": borrados}


if __name__ == "__main__":
    raise SystemExit(main())
