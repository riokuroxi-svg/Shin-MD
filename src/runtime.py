"""Runtime NATIVO de Kanshi: ONNX INT8 + capa de decisión estilo Laya.

Sin keys, sin red. Carga kanshi.quant.onnx + tokenizer.json + meta.json y
devuelve, por tarea y en UNA pasada forward:

  prob            probabilidad calibrada (temperatura aplicada)
  yes/no          decisión tipada
  prediction_set  conjunto conformal: ["sí"], ["no"] o ["sí","no"] (ambiguo)
  abstain         se niega a decidir (confianza < requerido para el riesgo)
  unbound         el mensaje parece fuera de distribución (OOD)
  route           "auto" | "review"  — la única señal para actuar (nunca un umbral crudo)
  route_reason    explicación legible y honesta de la ruta

Admite preguntas "fit" (cabezas logísticas sobre el vector pooled, estilo
Laya agent.fit) cargadas desde models/questions.json.
"""
from __future__ import annotations

import hashlib
import json
import math
from pathlib import Path

import numpy as np
import onnxruntime as ort

from .signals import extract as extract_signals
from .tokenizer import KanshiTokenizer
from .context import ContextTracker, aplicar_severidad
from .sanitizer import preparar_entrada


def _logit(p, eps=1e-6):
    p = min(max(p, eps), 1 - eps)
    return math.log(p / (1 - p))


def _sigmoid(x):
    return 1.0 / (1.0 + math.exp(-max(-30.0, min(30.0, x))))


class KanshiRuntime:
    def __init__(self, models_dir: str | Path):
        models_dir = Path(models_dir)
        self.dir = models_dir
        self.error = None
        self.available = False          # False => modo degradado (solo políticas)
        self.session = None
        self.tok = None
        self.meta = None
        self.task_order: list[str] = []
        self.decision: dict = {}
        self.ood = {"centroid": [], "dist_threshold": float("inf")}
        self.thresholds: dict = {}
        self.questions: dict = {}
        # memoria de contexto por remitente (freno inocencia + anti-raid),
        # post-proceso sobre la decisión ya calibrada — no toca el encoder.
        self.contexto = ContextTracker()
        try:
            self._cargar_y_verificar()
            self.available = True
        except Exception as e:
            # degradación ELEGANTE: jamás tumba el bot. El runtime queda
            # disponible pero available=False; decide() devuelve route=review.
            self.error = str(e)
            self.available = False

    def _sha256_file(self, p: Path) -> str:
        h = hashlib.sha256()
        with open(p, "rb") as f:
            for chunk in iter(lambda: f.read(65536), b""):
                h.update(chunk)
        return h.hexdigest()

    def _verificar_manifiesto(self) -> None:
        """Verifica files_sha256 del meta.json (si existe). Un archivo manipulado
        o corrupto se detecta ANTES de operar -> se degrada."""
        if not self.meta or not self.meta.get("files_sha256"):
            return
        for nombre, esperado in self.meta["files_sha256"].items():
            p = self.dir / nombre
            if not p.exists():
                raise RuntimeError(f"falta {nombre} (exigido por el manifiesto)")
            real = self._sha256_file(p)
            if real != esperado:
                raise RuntimeError(
                    f"{nombre} NO coincide con el manifiesto SHA-256 "
                    "(¿archivo manipulado o corrupto?)")

    def _cargar_y_verificar(self) -> None:
        # 1) manifiesto SHA-256 (integridad criptográfica) ANTES de cargar el ONNX
        meta_path = self.dir / "meta.json"
        if meta_path.exists():
            self.meta = json.loads(meta_path.read_text(encoding="utf-8"))
            self._verificar_manifiesto()
        # 2) tokenizer + ONNX
        self.tok = KanshiTokenizer.load(self.dir / "tokenizer.json")
        self.session = ort.InferenceSession(str(self.dir / "kanshi.quant.onnx"),
                                            providers=["CPUExecutionProvider"])
        if not self.meta:
            raise RuntimeError("meta.json no encontrado")
        self.task_order = self.meta["task_order"]
        self.decision = self.meta["decision"]
        self.ood = self.meta["ood"]
        self.thresholds = self.meta["thresholds"]
        qpath = self.dir / "questions.json"
        if qpath.exists():
            self.questions = json.loads(qpath.read_text(encoding="utf-8"))
        # warmup real: una inferencia de extremo a extremo
        self._run(["mensaje de calentamiento del motor"])

    @property
    def modelo_version(self) -> str | None:
        return self.meta.get("version") if self.meta else None

    # ------------------------------------------------------------------ #
    def _run(self, texts: list[str]):
        words = np.array([self.tok.encode_words(t) for t in texts], dtype=np.int64)
        ngrams = np.array([self.tok.encode_ngrams(t) for t in texts], dtype=np.int64)
        sig = np.array([extract_signals(t) for t in texts], dtype=np.float32)
        probs, pooled = self.session.run(["probs", "pooled"],
                                         {"words": words, "ngrams": ngrams, "signals": sig})
        return probs, pooled

    # ------------------------------------------------------------------ #
    def _unbound(self, pooled_vec: np.ndarray) -> tuple[bool, float]:
        mu = np.array(self.ood["centroid"], dtype=np.float32)
        d = float(np.sqrt(((pooled_vec - mu) ** 2).sum()))
        return d > float(self.ood["dist_threshold"]), d

    def _decide_task(self, tid: str, raw_p: float, unbound: bool, d: dict | None = None) -> dict:
        d = d or self.decision[tid]
        p = _sigmoid(_logit(raw_p) / float(d["temperature"]))
        yes = p >= 0.5
        conf = max(p, 1 - p)
        req = float(d["abstain_conf"])
        abstain = conf < req
        # conjunto conformal: incluir label si su no conformidad <= qhat
        qh = float(d["qhat"])
        pset = []
        if (1 - p) <= qh:
            pset.append("sí")
        if p <= qh:
            pset.append("no")
        if not pset:
            pset = ["sí", "no"]          # nada conforme: máxima duda
        ambig = len(pset) > 1
        # ruta estilo Laya. `unbound` se REPORTA pero nunca enruta por sí solo:
        # medido en Laya, disparaba en el 71% de filas normales; la ruta la
        # deciden abstain + conjunto conformal + banda certificada.
        tau_yes, tau_no = d.get("tau_yes"), d.get("tau_no")
        ood_note = " · aviso: fuera de distribución (OOD), se reporta sin vetar" if unbound else ""
        if abstain:
            cert = "" if d.get("abstain_certified") else " (umbral fallback: datos insuficientes para certificar el riesgo)"
            route, reason = "review", f"se abstiene: confianza {conf:.2f} < {req:.2f} exigido para riesgo {d.get('risk', 0.10):.0%}{cert}{ood_note}"
        elif ambig:
            route, reason = "review", f"conjunto conformal ambiguo: {{{', '.join(pset)}}} (α={d.get('alpha', 0.10)}){ood_note}"
        else:
            # conjunto unitario y sin abstención: ¿la banda certificada confirma?
            if yes and tau_yes is not None and p >= float(tau_yes):
                route, reason = "auto", f"conjunto conformal unitario '{pset[0]}' y banda certificada: precisión ≥{d.get('route_precision', 0.95):.0%} (Wilson 95%) con prob {p:.2f} ≥ {tau_yes}{ood_note}"
            elif (not yes) and tau_no is not None and p <= float(tau_no):
                route, reason = "auto", f"conjunto conformal unitario '{pset[0]}' y banda certificada de 'no': precisión ≥{d.get('route_precision', 0.95):.0%} con prob {p:.2f} ≤ {tau_no}{ood_note}"
            elif yes and tau_yes is None:
                route, reason = "review", f"la banda de precisión no es certificable con los datos actuales; decide el conjunto conformal ({pset[0]}), se revisa por prudencia{ood_note}"
            elif not yes:
                # negativo con conjunto unitario y sin abstención: auto 'no' no acciona nada
                route, reason = "auto", f"conjunto conformal unitario '{pset[0]}', sin abstención (un 'no' automático no acciona ninguna sanción){ood_note}"
            else:
                route, reason = "review", f"prob {p:.2f} fuera de la banda certificada; conjunto conformal '{pset[0]}'{ood_note}"
        return {
            "prob": round(p, 4),
            "raw_prob": round(float(raw_p), 4),
            "yes": bool(yes),
            "prediction_set": pset,
            "abstain": bool(abstain),
            "unbound": bool(unbound),
            "route": route,
            "route_reason": reason,
        }

    # ------------------------------------------------------------------ #
    MAX_TEXTO = 4096  # tope anti-DoS: idéntico al runtime de Node (paridad)

    def decide(self, text: str, question: str | None = None,
               remitente: str | None = None) -> dict:
        """Decisión estilo Laya. question=None => todas las tareas fijas +
        preguntas fit; question='id' => solo esa.

        remitente (opcional): si se da, se registra el mensaje en el contexto
        del remitente y se aplica el freno de inocencia / anti-raid
        (post-proceso: solo puede tornar 'auto' -> 'review'). Sin remitente,
        la decisión es pura (comportamiento base, compatible con paridad).

        Si el runtime no está disponible (modelos corruptos/ausentes), devuelve
        route=review para TODAS las tareas (degradación elegante: jamás acciona
        por sí solo sin modelo verificado)."""
        text = preparar_entrada(str(text if text is not None else ""), self.MAX_TEXTO)
        if not self.available:
            tids = [question] if question else self.task_order
            answers = {t: {"prob": 0.5, "raw_prob": 0.5, "yes": False,
                           "prediction_set": ["sí", "no"], "abstain": True,
                           "unbound": False, "route": "review",
                           "route_reason": (f"motor no disponible ({self.error}); "
                                            "solo políticas internas, sin filtrar")}
                      for t in tids}
            return {"answers": answers, "unbound": False, "ood_distance": None,
                    "degraded": True, "modelo_version": self.modelo_version}
        probs, pooled = self._run([text])
        unbound, dist = self._unbound(pooled[0])
        answers = {}
        for i, tid in enumerate(self.task_order):
            if question and question != tid:
                continue
            answers[tid] = self._decide_task(tid, float(probs[0, i]), unbound)
        # preguntas fit (cabezas logísticas sobre features congeladas, estilo agent.fit)
        for qid, q in self.questions.items():
            if question and question != qid:
                continue
            from .fit import fit_vector
            w = np.array(q["w"], dtype=np.float64)
            feat = fit_vector(text, pooled[0])
            logit = float(feat @ w) + float(q["b"])
            raw = _sigmoid(logit)
            d = q.get("decision", {})
            q_dec = {
                "temperature": d.get("temperature", 1.0), "qhat": d.get("qhat", 0.9),
                "alpha": d.get("alpha", 0.1), "tau_yes": d.get("tau_yes"),
                "tau_no": d.get("tau_no"), "route_precision": d.get("route_precision", 0.95),
                "abstain_conf": d.get("abstain_conf", 0.8),
                "abstain_certified": d.get("abstain_certified", False), "risk": d.get("risk", 0.1),
            }
            ans = self._decide_task(qid, raw, unbound, d=q_dec)  # sin mutar self.decision
            ans["fitted"] = True
            answers[qid] = ans
        # post-proceso de contexto: freno inocencia + anti-raid (solo 'auto'->'review')
        contexto = None
        if remitente:
            strikes = int(self.contexto._strikes.get(str(remitente), 0))
            self.contexto.registrar_mensaje(remitente, strikes_previos=strikes)
            contexto = self.contexto.contexto(remitente)
            result = aplicar_severidad(
                {"answers": answers, "unbound": bool(unbound),
                 "ood_distance": round(dist, 3)},
                contexto, cfg=self.meta.get("action_policy", {}) if self.meta else {})
            return result
        return {"answers": answers, "unbound": bool(unbound), "ood_distance": round(dist, 3)}

    def decide_batch(self, texts: list[str]) -> list[dict]:
        return [self.decide(t) for t in texts]

    def registrar_contexto(self, remitente: str, strikes_previos: int = 0) -> None:
        """Registra un evento de contexto para un remitente (sin decidir).
        El núcleo lo llama al recibir/procesar un mensaje para mantener la
        memoria de contexto (velocidad, antigüedad, strikes) sin reentrenar."""
        self.contexto.registrar_mensaje(remitente, strikes_previos=strikes_previos)

    def contexto_remitente(self, remitente: str) -> dict:
        """Devuelve el contexto observado de un remitente (para inspección)."""
        return self.contexto.contexto(remitente)

    def registrar_strike_contexto(self, remitente: str, delta: int = 1) -> None:
        """Actualiza el conteo de strikes de un remitente en la memoria de
        contexto (para el freno de inocencia: strikes reducen la protección)."""
        self.contexto.registrar_strike(remitente, delta)

    def should_block(self, text: str) -> dict | None:
        """Atajo para el núcleo de Shin-MD: ¿alguna tarea blocking con ruta auto
        y yes supera su umbral de acción? Devuelve la tarea que acciona o None."""
        out = self.decide(text)
        for tid in self.task_order:
            ans = out["answers"][tid]
            thr = float(self.thresholds.get(tid, 0.6))
            blocking = bool(self.meta["blocking"].get(tid, False))
            if blocking and ans["route"] == "auto" and ans["yes"] and ans["prob"] >= thr:
                return {"task": tid, **ans}
        return None

    def top(self, text: str, k: int = 3):
        out = self.decide(text)["answers"]
        ranked = sorted(out.items(), key=lambda kv: -kv[1]["prob"])
        return [(t, a["prob"], a["route"]) for t, a in ranked[:k]]


if __name__ == "__main__":
    from .config import load_config
    cfg = load_config()
    rt = KanshiRuntime(cfg["paths"]["models_dir"])
    for msg in [
        "INVIERTE $100 OBTEN $1000 💵 únete a telegram https://t.me/+GsUQgvTfYW9lMWI0",
        "1nv13rt3 tu d1ner0 y g4n4 poder",
        "hola, ¿me pasas el menú?",
    ]:
        print("\n>>", msg)
        print(json.dumps(rt.decide(msg), indent=2, ensure_ascii=False))
