"""Exporta/cuantiza el ONNX de Kanshi a INT8 (< 50 MB) y escribe meta.json.

meta.json lleva TODO lo que el runtime nativo (Python y Node) necesita para
decidir estilo Laya: orden de tareas, temperaturas, qhat conformal, bandas de
ruta, abstain, OOD, política de acciones y contrato de entradas/salidas.
"""
from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import onnx
from onnxruntime.quantization import QuantType, quantize_dynamic


def quantize(src: str | Path, dst: str | Path, per_channel: bool = True):
    quantize_dynamic(str(src), str(dst), weight_type=QuantType.QInt8,
                     per_channel=per_channel)
    return Path(dst)


def build_meta(cfg: dict, tasks: list[dict], tok, task_order: list[str],
               decision: dict, ood: dict, out: str | Path):
    thresholds, actions, blocking = {}, {}, {}
    for t in tasks:
        tid = t["id"]
        thresholds[tid] = float(t.get("threshold", cfg["runtime"]["default_threshold"]))
        actions[tid] = t.get("action", {})
        blocking[tid] = bool(t.get("blocking", False))
    meta = {
        "project": cfg["project"]["name"],
        "version": cfg["project"]["version"],
        "spec": "kanshi-meta-v2",
        "backend": cfg["student"]["backend"],
        "task_order": task_order,
        "thresholds": thresholds,
        "blocking": blocking,
        "actions": actions,
        "decision": decision,          # temperaturas, qhat, bandas, abstain por tarea
        "ood": ood,                    # centroide + umbral de distancia
        "tokenizer": {"spec": "kanshi-tok-v1", "max_words": tok.max_words,
                       "max_ngrams": tok.max_ngrams},
        "signals": {"spec": "kanshi-signals-v2", "n": 23},
        "inputs": ["words", "ngrams", "signals"],
        "outputs": ["probs", "pooled"],
        "action_policy": cfg.get("actions", {}),
        "note": ("INT8, nativo, sin keys ni red. Salida estilo Laya: prob calibrada, "
                 "prediction_set conformal, abstain, unbound, route y route_reason."),
    }
    # tokenizer_sha256: versiona el tokenizador en meta para que la caché de
    # decisiones (texto + modelo + tokenizer) no sirva decisiones de un tokenizador
    # distinto. Se calcula sobre tokenizer.json si existe.
    tok_path = Path(cfg["paths"]["models_dir"]) / "tokenizer.json"
    if tok_path.exists():
        import hashlib as _hl
        _h = _hl.sha256()
        with open(tok_path, "rb") as _f:
            for _c in iter(lambda: _f.read(65536), b""):
                _h.update(_c)
        meta["tokenizer_sha256"] = _h.hexdigest()

    Path(out).write_text(json.dumps(meta, indent=2, ensure_ascii=False), encoding="utf-8")
    return meta


def build_and_quantize(cfg: dict, tasks: list[dict], tok, task_order: list[str],
                       decision: dict, ood: dict):
    models = Path(cfg["paths"]["models_dir"])
    onnx_path = models / "kanshi.onnx"
    quant_path = models / "kanshi.quant.onnx"
    max_mb = float(cfg["export"].get("max_model_mb", 50))

    quantize(onnx_path, quant_path, per_channel=True)
    fp = onnx_path.stat().st_size / 1e6
    q = quant_path.stat().st_size / 1e6
    print(f"[export] ONNX FP32: {fp:.2f} MB  ->  INT8: {q:.2f} MB  (límite {max_mb} MB)")
    if q > max_mb:
        print(f"[export] ⚠️  INT8 ({q:.2f} MB) supera {max_mb} MB")

    build_meta(cfg, tasks, tok, task_order, decision, ood, models / "meta.json")

    # pesos en JSON para el runtime JS puro (fallback si onnxruntime-node no
    # está disponible en Termux/arm64). Mismos pesos, mismo resultado.
    npz = np.load(models / "kanshi.npz", allow_pickle=True)
    weights = {
        "spec": "kanshi-weights-v1",
        "Ew": npz["Ew"].tolist(), "Eg": npz["Eg"].tolist(),
        "W1": npz["W1"].tolist(), "b1": npz["b1"].tolist(),
        "W2": npz["W2"].tolist(), "b2": npz["b2"].tolist(),
        "dims": [int(x) for x in npz["meta"]],
        "task_order": [str(t) for t in npz["task_order"]],
    }
    (models / "kanshi.weights.json").write_text(
        json.dumps(weights), encoding="utf-8")

    _ = onnx.load(str(quant_path))
    print(f"[export] ✅ {quant_path.name} + meta.json listos para inferencia nativa.")
    return quant_path
