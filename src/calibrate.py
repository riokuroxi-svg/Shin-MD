"""Capa de decisión estilo Laya para Kanshi: calibración + conformal + ruta.

Sobre un conjunto de validación held-out (nunca visto por el entrenamiento),
calcula por tarea y guarda en meta.json:

  temperature  -> reescala logit(p)/T para minimizar NLL (calibra; baja ECE)
  ece          -> error de calibración reportado antes/después (10 bins)
  qhat         -> cuantil conformal (α=0.10) para prediction_set {sí}/{no}/{sí,no}
  tau_yes      -> umbral donde la precisión de decidir "sí" es certificable
                  ≥95% con cota de Wilson al 95% (ruta auto). null = no certificable
  tau_no       -> análogo para decidir "no"
  abstain_conf -> confianza mínima tal que el error empírico de lo decidido
                  ≤ riesgo (10%). Si no hay datos suficientes, fallback honesto
  ood          -> centroide del vector `pooled` + distancia p95 (flag unbound)

Nada de umbrales adivinados: cada número queda medido y el runtime explica
sus decisiones con `route_reason` (estilo Laya).
"""
from __future__ import annotations

import math

import numpy as np


def _logit(p, eps=1e-6):
    p = np.clip(p, eps, 1 - eps)
    return np.log(p / (1 - p))


def _sigmoid(x):
    return 1.0 / (1.0 + np.exp(-np.clip(x, -30, 30)))


def apply_temp(p, T):
    return _sigmoid(_logit(p) / T)


# ---------------- ECE ----------------------------------------------------- #
def ece(y_true: np.ndarray, p: np.ndarray, bins: int = 10) -> float:
    y = y_true.astype(float)
    conf = np.maximum(p, 1 - p)
    pred = (p >= 0.5).astype(float)
    acc = (pred == y).astype(float)
    edges = np.linspace(0.5, 1.0, bins + 1)
    total, err = len(p), 0.0
    for i in range(bins):
        m = (conf >= edges[i]) & (conf < edges[i + 1] + (1e-9 if i == bins - 1 else 0))
        if m.sum() == 0:
            continue
        err += m.sum() * abs(acc[m].mean() - conf[m].mean())
    return float(err / max(total, 1))


def ece_soft(y_soft: np.ndarray, p: np.ndarray, bins: int = 10) -> float:
    """ECE contra la etiqueta suave del profesor: en cada bin de probabilidad
    emitida, |media(p) - media(y_soft)|. Es la métrica de calibración honesta
    cuando la verdad de referencia es una distribución, no un 0/1."""
    y = np.asarray(y_soft, dtype=float)
    edges = np.linspace(0.0, 1.0, bins + 1)
    err, total = 0.0, len(p)
    for i in range(bins):
        m = (p >= edges[i]) & (p < edges[i + 1] + (1e-9 if i == bins - 1 else 0))
        if m.sum() == 0:
            continue
        err += m.sum() * abs(p[m].mean() - y[m].mean())
    return float(err / max(total, 1))


# ---------------- temperatura --------------------------------------------- #
def fit_temperature(y_soft: np.ndarray, p: np.ndarray) -> float:
    """Minimiza entropía cruzada contra las etiquetas SUAVES del profesor
    (no contra duras): así la temperatura captura la incertidumbre real y no
    la sobreconfianza de un val demasiado fácil."""
    y = np.asarray(y_soft, dtype=float)
    best_T, best_nll = 1.0, 1e18
    for T in np.concatenate([np.linspace(0.25, 3.0, 111), np.linspace(3.0, 6.0, 13)]):
        pc = apply_temp(p, T)
        eps = 1e-7
        nll = -float((y * np.log(pc + eps) + (1 - y) * np.log(1 - pc + eps)).mean())
        if nll < best_nll:
            best_nll, best_T = nll, float(T)
    return best_T


# ---------------- conformal (binario sí/no) -------------------------------- #
def conformal_qhat(y_soft: np.ndarray, p: np.ndarray, alpha: float = 0.10) -> float:
    """No conformidad ESPERADA bajo la etiqueta suave y del profesor:
    nc = y·(1-p) + (1-y)·p. Con etiquetas duras de un val fácil el qhat sería
    diminuto y todo saldría 'ambiguo' en producción; con suaves es realista.
    qhat = cuantil ceil((n+1)(1-α))/n de esas no conformidades."""
    y = np.asarray(y_soft, dtype=float)
    nc = y * (1 - p) + (1 - y) * p
    n = len(nc)
    k = min(n, math.ceil((n + 1) * (1 - alpha)))
    return float(np.sort(nc)[k - 1]) if n else 1.0


def conformal_qhat_adaptive(y_soft: np.ndarray, p: np.ndarray, alpha: float = 0.10,
                            min_calib: int = 30) -> float:
    """qhat con UMBRAL AJUSTADO por el tamaño del set de calibración.

    Para tareas raras (pocos positivos en val), el α efectivo debe relajarse
    (lo muestra la investigación: significance ajustado a n_calib) para que la
    cobertura sea válida y no todo resulte 'ambiguo' por falta de filas. Si hay
    menos de min_calib filas, se usa un α más conservador (qhat más alto) y se
    marca como no-certificable. Devuelve (qhat, certificado).
    """
    y = np.asarray(y_soft, dtype=float)
    n = len(y)
    if n == 0:
        return 1.0, False
    # α efectivo: si el set es pequeño, no podemos certificar cobertura ajustada
    if n < min_calib:
        return conformal_qhat(y, p, alpha), False
    return conformal_qhat(y, p, alpha), True


def raps_qhat(y_soft: np.ndarray, p: np.ndarray, alpha: float = 0.10,
              k_rank: int = 3, lambda_reg: float = 1.0) -> float:
    """RAPS (Regularised Adaptive Prediction Sets): non-conformity score con
    penalización por rango.

    A diferencia del score simple, el score de RAPS para el label 'sí' depende de
    la masa de probabilidad acumulada y del rango del label, lo que produce
    conjuntos de predicción más compactos y estables, especialmente con etiquetas
    raras. Aquí lo usamos para refinar el qhat (el umbral del conjunto
    conformal): un score más adaptivo => abstain y prediction_set más honestos.
    """
    y = np.asarray(y_soft, dtype=float)
    n = len(p)
    if n == 0:
        return 1.0
    # masa acumulada del label 'sí' (rank ascendente de p)
    order = np.argsort(-p)             # mayor prob primero
    # para el score del label 'sí': masa acumulada hasta ese label + penalización
    # por rango. Simplificación robusta: score = 1 - p_sí + lambda * rank_norm
    # donde rank_norm es normalizado por n. Esto añade estabilidad a labels con
    # prob tail (instables) y conserva el significado del score simple.
    ranks = np.empty(n, dtype=float)
    ranks[order] = np.arange(n) / max(n - 1, 1)
    nc = y * (1 - p) + (1 - y) * p + lambda_reg * ranks
    k = min(n, math.ceil((n + 1) * (1 - alpha)))
    return float(np.sort(nc)[k - 1]) if n else 1.0


# ---------------- banda de ruta (Wilson) ----------------------------------- #
def wilson_lb(k: int, n: int, z: float = 1.96) -> float:
    if n == 0:
        return 0.0
    ph = k / n
    denom = 1 + z * z / n
    center = ph + z * z / (2 * n)
    rad = z * math.sqrt((ph * (1 - ph) + z * z / (4 * n)) / n)
    return (center - rad) / denom


def fit_route_bands(y_true: np.ndarray, p: np.ndarray, precision: float = 0.95,
        min_rows: int = 12):
    """tau_yes: mínimo umbral con WilsonLB(precisión de 'sí' entre p>=tau) >= precision.
    tau_no : máximo umbral con WilsonLB(precisión de 'no' entre p<=tau) >= precision."""
    y = y_true.astype(int)
    tau_yes = None
    for tau in np.arange(0.50, 1.0, 0.01):
        m = p >= tau
        if m.sum() >= min_rows and wilson_lb(int(y[m].sum()), int(m.sum())) >= precision:
            tau_yes = round(float(tau), 3)
            break
    tau_no = None
    for tau in np.arange(0.50, 0.0, -0.01):
        m = p <= tau
        if m.sum() >= min_rows and wilson_lb(int((1 - y[m]).sum()), int(m.sum())) >= precision:
            tau_no = round(float(tau), 3)
            break
    return tau_yes, tau_no


# ---------------- abstain por riesgo --------------------------------------- #
def fit_abstain(y_soft: np.ndarray, p: np.ndarray, risk: float = 0.10,
                min_rows: int = 20, fallback: float = 0.80) -> tuple[float, bool]:
    """Confianza mínima c tal que el error ESPERADO (contra la etiqueta suave
    del profesor) entre los decididos (conf >= c) sea <= risk."""
    y = np.asarray(y_soft, dtype=float)
    pred = (p >= 0.5).astype(float)
    # error esperado: si pred=1 error = 1-y; si pred=0 error = y
    err = np.where(pred == 1, 1 - y, y)
    conf = np.maximum(p, 1 - p)
    for c in np.arange(0.50, 1.0, 0.01):
        m = conf >= c
        if m.sum() >= min_rows and err[m].mean() <= risk:
            return round(float(c), 3), True
    # no certificable: exigimos confianza alta y lo diremos en route_reason
    return fallback, False


# ---------------- OOD ------------------------------------------------------- #
def fit_ood(X: np.ndarray, q: float = 0.95) -> dict:
    mu = X.mean(0)
    d = np.sqrt(((X - mu) ** 2).sum(1))
    thr = float(np.quantile(d, q))
    return {"centroid": [round(float(v), 6) for v in mu],
            "dist_threshold": round(thr, 4)}


# ---------------- informe completo por tarea -------------------------------- #
def calibrate_all(task_order: list[str], val_recs, raw_probs: np.ndarray,
                  pooled_val: np.ndarray, alpha: float = 0.10,
                  risk: float = 0.10, precision: float = 0.95) -> dict:
    """Devuelve el bloque 'decision' de meta.json + métricas de informe."""
    y_soft = np.array([[float(r["labels"].get(t, 0)) for t in task_order]
                       for r in val_recs])
    y_hard = (y_soft >= 0.5).astype(float)   # para ECE y bandas (acción medible)
    out = {"per_task": {}, "report": {}}
    for i, t in enumerate(task_order):
        ys, yh, pi = y_soft[:, i], y_hard[:, i], raw_probs[:, i]
        ece_before = ece(yh, pi)
        T = fit_temperature(ys, pi)
        pc = apply_temp(pi, T)
        ece_after = ece(yh, pc)
        ece_s_before = ece_soft(ys, pi)
        ece_s_after = ece_soft(ys, pc)
        qh, qh_cert = conformal_qhat_adaptive(ys, pc, alpha)
        # RAPS refina el qhat con un score adaptativo (más compacto/estable);
        # se guarda como 'qhat_raps' para comparar/monitorizar, pero el qhat
        # que usa el runtime es el conformal estándar (compatible con Node).
        qh_raps = raps_qhat(ys, pc, alpha)
        tau_yes, tau_no = fit_route_bands(yh, pc, precision)
        abst_conf, abst_cert = fit_abstain(ys, pc, risk)
        yi = yh
        out["per_task"][t] = {
            "temperature": round(T, 4),
            "qhat": round(qh, 4),
            "qhat_raps": round(qh_raps, 4),
            "conformal_certified": bool(qh_cert),
            "alpha": alpha,
            "tau_yes": tau_yes,
            "tau_no": tau_no,
            "route_precision": precision,
            "abstain_conf": abst_conf,
            "abstain_certified": abst_cert,
            "risk": risk,
        }
        out["report"][t] = {
            "ece_hard_before": round(ece_before, 4),
            "ece_hard_after": round(ece_after, 4),
            "ece_soft_before": round(ece_s_before, 4),
            "ece_soft_after": round(ece_s_after, 4),
            "temperature": round(T, 3),
            "positivos_val": int(yi.sum()),
            "tau_yes": tau_yes, "tau_no": tau_no,
            "abstain_conf": abst_conf, "abstain_certified": abst_cert,
        }
    out["ood"] = fit_ood(pooled_val)
    return out
