"""Entrena el ESTUDIANTE de Kanshi de punta a punta (100% nativo, sin keys).

Pipeline: corpus (profesor offline) → tokenizador → señales → estudiante
(destilación de etiquetas suaves) → calibración estilo Laya (temperatura,
conformal, bandas de ruta Wilson, abstain, OOD) → ONNX INT8 + meta.json.

Backend por defecto `npy` (numpy puro): entrena AQUÍ, en el entorno aislado.
Los backends `tiny`/`hf` son para la máquina del usuario con GPU; el contrato
ONNX de entrada/salida es idéntico y el runtime Node no cambia.
"""
from __future__ import annotations

import json
from pathlib import Path

import numpy as np

from .config import load_config, load_tasks
from .data_gen import generate
from .signals import N_SIGNALS
from .signals import extract as extract_signals
from .tokenizer import KanshiTokenizer


def _load_dataset(path: Path) -> list[dict]:
    rows = []
    with open(path, encoding="utf-8") as f:
        for raw in f:
            line = raw.strip()
            if line:
                rows.append(json.loads(line))
    return rows


def featurize(recs: list[dict], tok: KanshiTokenizer) -> list[dict]:
    """Añade a cada registro: enc {words, ngrams} y signals [22]."""
    for r in recs:
        r["enc"] = tok.encode(r["text"])
        r["signals"] = extract_signals(r["text"])
    return recs


def train(cfg=None, tasks=None, limit: int = 0, tok=None, extra_records=None):
    """Entrena el estudiante.

    `tok` opcional: tokenizer CONGELADO (cargado de models/tokenizer.json) para que
    el reentreno del autoloop sea comparable A/B con el modelo base (base y nuevo
    ven las mismas features). Si es None, se ajusta al corpus de entrenamiento.

    `extra_records` opcional: filas del feedback re-etiquetado para incorporar al
    entrenamiento (sin tocar el corpus base dataset.jsonl).
    """
    cfg = cfg or load_config()
    tasks = tasks if tasks is not None else load_tasks()
    data_dir = Path(cfg["paths"]["data_dir"])
    models = Path(cfg["paths"]["models_dir"])
    models.mkdir(parents=True, exist_ok=True)

    if limit or not (data_dir / "dataset.jsonl").exists():
        print("[train] generando corpus con el profesor experto (offline)...")
        generate(cfg, tasks, limit=limit)

    train_recs = _load_dataset(data_dir / "dataset.jsonl")
    if extra_records:
        train_recs = list(train_recs) + [dict(r) for r in extra_records]
    val_recs = _load_dataset(data_dir / "dataset_val.jsonl")
    print(f"[train] {len(train_recs)} train / {len(val_recs)} val"
          f" (+{len(extra_records or [])} feedback)")

    npy = cfg["student"]["npy"]
    if tok is None:
        tok = KanshiTokenizer(vocab_size=npy.get("vocab_size", 8000),
                              max_words=npy.get("max_words", 32),
                              max_ngrams=npy.get("max_ngrams", 96),
                              ngram_buckets=npy.get("ngram_buckets", 2048))
        tok.fit([r["text"] for r in train_recs])
    else:
        print("[train] tokenizer CONGELADO (comparabilidad A/B con el modelo base)")
    task_order = [t["id"] for t in tasks]

    train_recs = featurize(train_recs, tok)
    val_recs = featurize(val_recs, tok)

    backend = cfg["student"]["backend"]
    if backend != "npy":
        raise NotImplementedError(
            f"El backend '{backend}' requiere torch/transformers: instala esas deps y "
            "entrena en tu máquina con GPU. El contrato ONNX (words,ngrams,signals)->"
            "(probs,pooled) y el runtime Node son idénticos. Aquí usamos backend: npy.")

    from . import calibrate as cal
    from . import export as export_mod
    from .student_numpy import NumpyStudent

    tr = cfg["training"]
    focal_gamma = float(tr.get("focal_gamma", 0.0))   # 0 = sin focal (comportamiento base)
    n_ensemble = int(tr.get("ensemble", 1))            # 1 = modelo suelto; >1 = soup
    ensemble_seeds = [int(tr.get("seed", 1337)) + 1000 * i for i in range(max(1, n_ensemble))]

    def _new_student(seed):
        return NumpyStudent(task_order, tok.words_vocab_actual, tok.ngram_vocab_actual,
                            tok.max_words, tok.max_ngrams, N_SIGNALS,
                            dw=npy.get("dw", 32), dg=npy.get("dg", 24), hidden=npy.get("hidden", 48),
                            seed=seed)

    if n_ensemble > 1:
        print(f"[train] ensemble de {n_ensemble} estudiantes (model soup: se promedian los pesos)...")
        estudiantes = []
        for i, sd in enumerate(ensemble_seeds):
            s_i = _new_student(sd)
            print(f"[train]  estudiante {i+1}/{n_ensemble} (seed {sd})...")
            s_i.train(train_recs, val_recs, epochs=tr.get("epochs", 40),
                      batch=tr.get("batch_size", 128), lr=tr.get("lr_npy", 0.008),
                      alpha=tr.get("distill_alpha", 0.65), seed=sd, focal=focal_gamma)
            estudiantes.append(s_i)
        # model soup: promediar los pesos de los estudiantes convergentes (misma
        # arquitectura + mismo tokenizer => soup válido, mantiene el contrato ONNX
        # de un solo modelo y la robustez del ensemble sin inflar el grafo).
        s = estudiantes[0]
        params = ["Ew", "Eg", "W1", "b1", "W2", "b2"]
        for k in params:
            acc = sum(getattr(e, k).astype(np.float32) for e in estudiantes[1:]) / (len(estudiantes) - 1)
            getattr(s, k)[...] = (getattr(s, k).astype(np.float32) + acc) / 2.0
        metrics = s.evaluate(val_recs)
        print("[train] métricas de validación (ensemble, prob crudas):")
        print(json.dumps(metrics, indent=2, ensure_ascii=False))
    else:
        s = _new_student(ensemble_seeds[0])
        msg = "[train] destilando al estudiante (Adam, pérdida dura+suave)..."
        if focal_gamma > 0:
            msg += f" + focal gamma={focal_gamma}"
        print(msg)
        metrics = s.train(train_recs, val_recs, epochs=tr.get("epochs", 40),
                          batch=tr.get("batch_size", 128), lr=tr.get("lr_npy", 0.008),
                          alpha=tr.get("distill_alpha", 0.65),
                          seed=ensemble_seeds[0], focal=focal_gamma)
        print("[train] métricas de validación (prob crudas):")
        print(json.dumps(metrics, indent=2, ensure_ascii=False))

    # ---- calibración estilo Laya sobre held-out -------------------------- #
    Xw, Xg, Xs, _ = s._tensorize(val_recs)
    raw_probs = s.predict_probs(Xw, Xg, Xs)
    pooled_val = s.features(Xw, Xg, Xs)
    dec = cfg.get("decision", {})
    calib = cal.calibrate_all(task_order, val_recs, raw_probs, pooled_val,
                              alpha=dec.get("conformal_alpha", 0.10),
                              risk=dec.get("risk", 0.10),
                              precision=dec.get("route_precision", 0.95))
    print("[calib] informe (ECE antes/después, temperatura, bandas, abstain):")
    print(json.dumps(calib["report"], indent=2, ensure_ascii=False))

    s.save(models / "kanshi.npz")
    tok.save(models / "tokenizer.json")
    s.export_onnx(models / "kanshi.onnx")
    export_mod.build_and_quantize(cfg, tasks, tok, task_order,
                                  calib["per_task"], calib["ood"])
    # hash del held-out: la guardia A/B del autoloop solo certifica si el conjunto
    # de validación es idéntico entre el modelo base y el nuevo.
    import hashlib as _hl
    heldout_sha = ""
    _ho = data_dir / "dataset_val.jsonl"
    if _ho.exists():
        _h = _hl.sha256()
        with open(_ho, "rb") as _f:
            for _c in iter(lambda: _f.read(65536), b""):
                _h.update(_c)
        heldout_sha = _h.hexdigest()
    # guarda métricas+informe para la autogestión y el comando `kanshi stats`
    (models / "train_report.json").write_text(json.dumps({
        "val_metrics": metrics, "calibration": calib["report"],
        "n_train": len(train_recs), "n_val": len(val_recs),
        "heldout_sha": heldout_sha,
    }, indent=2, ensure_ascii=False), encoding="utf-8")
    return s, tok


if __name__ == "__main__":
    train()
