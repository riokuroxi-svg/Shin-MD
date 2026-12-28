"""`kanshi fit` — preguntas NUEVAS sin reentrenar el encoder, estilo Laya agent.fit().

Sobre el vector congelado `pooled` del motor (103 dims: palabras+ngramas+señales),
ajusta una cabeza logística por pregunta nueva: problema convexo, solución única,
segundos, sin gradiente sobre el encoder. Reglas de honestidad (copiadas del
espíritu de Laya):

  · validación cruzada de 5 folds: la cabeza solo se SIRVE si supera al azar
    Y a la línea base (mayoría) en CV — si pierde, se dice y no se sirve.
  · un cuarto de las filas se reserva para CALIBRAR: temperatura, qhat conformal
    y umbral de abstain de la pregunta nueva.
  · la pregunta se guarda en models/questions.json y el runtime la responde con
    el MISMO contrato estilo Laya (prob, prediction_set, abstain, route, razón).

Uso desde el núcleo de Shin (solo admin): definir una pregunta con ejemplos:
    fit_question("es_queja", [("el bot no sirve", 1), ("gracias bot", 0), ...])
"""
from __future__ import annotations
import json
from pathlib import Path

import numpy as np

from .config import load_config
from .tokenizer import KanshiTokenizer
from .signals import extract as extract_signals


def _sigmoid(x):
    return 1.0 / (1.0 + np.exp(-np.clip(x, -30, 30)))


FIT_BUCKETS = 512   # dims de la proyección hasheada para cabezas fit


def fit_features(text: str) -> np.ndarray:
    """Vector CONGELADO y GENÉRICO para cabezas fit (estilo Laya: cabeza
    logística sobre features fijas). 638 dims:
      · 512: bolsa de palabras + n-gramas de carácter con hashing firmado FNV-1a
        (determinista y portable a Node; conserva similitud léxica, que es lo
        que una pregunta NUEVA necesita distinguir)
      · 23 canales de señal
      · vector pooled del encoder (103)
    Todo normalizado L2 para que la cabeza convexa esté bien condicionada."""
    from .tokenizer import words, deleet, char_ngrams, fnv1a
    v = np.zeros(FIT_BUCKETS, dtype=np.float64)
    toks = []
    for w in words(text):
        toks.append("w:" + w)
        d = deleet(w)
        if d:
            toks.append("w:" + d)
    toks += ["g:" + g for g in char_ngrams(text)]
    for t in toks:
        h = fnv1a(t)
        idx = h % FIT_BUCKETS
        signo = 1.0 if ((h >> 15) & 1) else -1.0
        v[idx] += signo
    n = np.linalg.norm(v)
    if n > 0:
        v /= n
    sig = np.array(extract_signals(text), dtype=np.float64)
    return v, sig


def fit_vector(text: str, pooled: np.ndarray | None = None) -> np.ndarray:
    v, sig = fit_features(text)
    if pooled is None:
        pooled = np.zeros(103)
    return np.concatenate([v, sig, np.asarray(pooled, dtype=np.float64)])


def _featurize(texts: list[str], models_dir: Path):
    from .student_numpy import NumpyStudent
    s = NumpyStudent.load(models_dir / "kanshi.npz")
    tok = KanshiTokenizer.load(models_dir / "tokenizer.json")
    w = np.array([tok.encode_words(t) for t in texts], dtype=np.int64)
    g = np.array([tok.encode_ngrams(t) for t in texts], dtype=np.int64)
    sgl = np.array([extract_signals(t) for t in texts], dtype=np.float32)
    pooled = s.features(w, g, sgl)
    # features fit = bolsa hasheada firmada (512) + señales (23) + pooled (103)
    return np.array([fit_vector(t, pooled[i]) for i, t in enumerate(texts)])


def _fit_logistic(X: np.ndarray, y: np.ndarray, l2: float = 0.05, iters: int = 300):
    """Regresión logística convexa (IRLS-Newton amortiguado). Solución única."""
    n, d = X.shape
    Xb = np.hstack([X, np.ones((n, 1))])
    w = np.zeros(d + 1)
    for _ in range(iters):
        p = _sigmoid(Xb @ w)
        g = Xb.T @ (p - y) / n + l2 * np.r_[w[:-1], 0.0]
        Wd = p * (1 - p) + 1e-6
        H = (Xb.T * Wd) @ Xb / n + l2 * np.diag(np.r_[np.ones(d), 0.0])
        try:
            step = np.linalg.solve(H, g)
        except np.linalg.LinAlgError:
            break
        w -= step
        if np.abs(step).max() < 1e-6:
            break
    return w[:-1], w[-1]


def _acc(X, y, w, b) -> float:
    p = _sigmoid(X @ w + b)
    return float(((p >= 0.5).astype(float) == y).mean())


def _cv_acc(X, y, folds=5) -> float:
    n = len(y)
    idx = np.arange(n)
    accs = []
    for k in range(folds):
        mask = (idx % folds) == k
        if mask.sum() == 0 or (~mask).sum() == 0:
            continue
        w, b = _fit_logistic(X[~mask], y[~mask])
        accs.append(_acc(X[mask], y[mask], w, b))
    return float(np.mean(accs)) if accs else 0.0


def fit_question(qid: str, examples: list[tuple[str, float]], cfg=None,
                 min_rows: int = 12) -> dict:
    """Ajusta y (si gana en CV) sirve una pregunta nueva. examples = [(texto, 0/1)]."""
    cfg = cfg or load_config()
    models = Path(cfg["paths"]["models_dir"])
    if len(examples) < min_rows:
        return {"served": False,
                "reason": f"hacen falta al menos {min_rows} ejemplos (hay {len(examples)}): "
                          "una ruta actuable quiere datos"}
    texts = [t for t, _ in examples]
    y = np.array([float(l) for _, l in examples])
    if y.sum() < 3 or (1 - y).sum() < 3:
        return {"served": False, "reason": "se necesitan al menos 3 ejemplos de cada clase"}

    X = _featurize(texts, models)

    # reserva un cuarto para calibrar (estilo Laya)
    n = len(y)
    n_cal = max(4, n // 4)
    Xfit, yfit = X[:-n_cal], y[:-n_cal]
    Xcal, ycal = X[-n_cal:], y[-n_cal:]

    # guardas: CV de la cabeza vs mayoría
    mayoría = max(yfit.mean(), 1 - yfit.mean())
    head_cv = _cv_acc(Xfit, yfit)
    if head_cv <= mayoría + 0.02 or head_cv < 0.65:
        return {"served": False,
                "reason": f"la cabeza NO se sirve: CV {head_cv:.3f} no supera a la línea base "
                          f"({mayoría:.3f}) con margen. La pregunta queda sin cabeza y se dice."}

    w, b = _fit_logistic(Xfit, yfit)

    # calibración sobre el cuarto reservado
    from . import calibrate as cal
    p_cal = _sigmoid(Xcal @ w + b)
    T = cal.fit_temperature(ycal, p_cal) if len(np.unique(ycal)) > 1 else 1.0
    pc = cal.apply_temp(p_cal, T)
    qh = cal.conformal_qhat(ycal, pc) if len(ycal) >= 4 else 0.9
    tau_yes, tau_no = cal.fit_route_bands(ycal, pc, min_rows=max(4, len(ycal) // 3))
    abst, abst_ok = cal.fit_abstain(ycal, pc, min_rows=max(4, len(ycal) // 2))

    qpath = models / "questions.json"
    questions = json.loads(qpath.read_text(encoding="utf-8")) if qpath.exists() else {}
    questions[qid] = {
        "w": [float(v) for v in w], "b": float(b),
        "n_fit": int(len(yfit)), "n_cal": int(len(ycal)),
        "head_cv": round(head_cv, 3), "baseline": round(float(mayoría), 3),
        "decision": {
            "temperature": round(float(T), 4), "qhat": round(float(qh), 4),
            "alpha": 0.10, "tau_yes": tau_yes, "tau_no": tau_no,
            "route_precision": 0.95, "abstain_conf": abst,
            "abstain_certified": bool(abst_ok), "risk": 0.10,
        },
    }
    qpath.write_text(json.dumps(questions, indent=2, ensure_ascii=False), encoding="utf-8")
    return {"served": True, "qid": qid, "head_cv": round(head_cv, 3),
            "baseline": round(float(mayoría), 3), "n_fit": int(len(yfit)),
            "n_cal": int(len(ycal)),
            "reason": f"cabeza servida: CV {head_cv:.3f} > línea base {mayoría:.3f}; "
                      f"calibrada con {n_cal} filas reservadas"}
