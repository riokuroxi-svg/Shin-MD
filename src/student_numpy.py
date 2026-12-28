"""Estudiante nativo de Kanshi (backend `npy`, numpy puro, sin torch).

Arquitectura (misma para el backend hf de producción, solo cambia el encoder):

  pw = media enmascarada de E_w[words]        # (B, dw)   canal de palabras
  pg = media enmascarada de E_g[ngrams]       # (B, dg)   canal de n-gramas de carácter
  x  = concat(pw, pg, signals)                # (B, D)    + 22 señales duras
  h  = tanh(x @ W1 + b1)                      # (B, H)    capa de decisión no lineal
  logits = h @ W2 + b2                        # (B, T)    una cabeza por tarea
  probs  = sigmoid(logits)

Entrenamiento: Adam + pérdida de destilación α·BCE(dura) + (1−α)·BCE(suave)
contra las probabilidades del profesor, early stopping y guardado del mejor.

Exporta ONNX: entradas (words, ngrams, signals) -> salidas (probs, pooled=x).
`pooled` es el vector de representación para la detección OOD (unbound) y para
las cabezas "fit" de preguntas nuevas estilo Laya. El runtime Node usa el mismo grafo.
"""
from __future__ import annotations

from pathlib import Path

import numpy as np


def _sigmoid(x):
    return 1.0 / (1.0 + np.exp(-np.clip(x, -30, 30)))


class NumpyStudent:
    def __init__(self, task_order: list[str], word_vocab: int, ngram_vocab: int,
                 max_words: int, max_ngrams: int, n_signals: int,
                 dw: int = 32, dg: int = 24, hidden: int = 48, seed: int = 1337):
        self.task_order = list(task_order)
        self.word_vocab, self.ngram_vocab = int(word_vocab), int(ngram_vocab)
        self.max_words, self.max_ngrams, self.n_signals = int(max_words), int(max_ngrams), int(n_signals)
        self.dw, self.dg, self.hidden = int(dw), int(dg), int(hidden)
        self.D = self.dw + self.dg + self.n_signals
        self.rng = np.random.default_rng(seed)
        s = 0.08
        self.Ew = (self.rng.standard_normal((self.word_vocab, self.dw)) * s).astype(np.float32)
        self.Eg = (self.rng.standard_normal((self.ngram_vocab, self.dg)) * s).astype(np.float32)
        self.W1 = (self.rng.standard_normal((self.D, self.hidden)) * (1.0 / np.sqrt(self.D))).astype(np.float32)
        self.b1 = np.zeros(self.hidden, dtype=np.float32)
        self.W2 = (self.rng.standard_normal((self.hidden, len(task_order))) * (1.0 / np.sqrt(self.hidden))).astype(np.float32)
        self.b2 = np.zeros(len(task_order), dtype=np.float32)

    # ---------------- forward -------------------------------------------- #
    def features(self, words: np.ndarray, ngrams: np.ndarray, signals: np.ndarray) -> np.ndarray:
        mw = (words != 0).astype(np.float32)[:, :, None]
        pw = (self.Ew[words] * mw).sum(1) / mw.sum(1).clip(min=1.0)
        mg = (ngrams != 0).astype(np.float32)[:, :, None]
        pg = (self.Eg[ngrams] * mg).sum(1) / mg.sum(1).clip(min=1.0)
        return np.concatenate([pw, pg, signals], axis=1)

    def forward(self, words, ngrams, signals):
        x = self.features(words, ngrams, signals)
        h = np.tanh(x @ self.W1 + self.b1)
        logits = h @ self.W2 + self.b2
        return x, h, logits

    def predict_probs(self, words, ngrams, signals):
        return _sigmoid(self.forward(words, ngrams, signals)[2])

    # ---------------- entrenamiento (Adam + destilación) ------------------- #
    def train(self, train_recs, val_recs, epochs=40, batch=128, lr=0.008,
              alpha=0.65, seed=1337, verbose=True, focal=0.0):
        Xw, Xg, Xs, Y = self._tensorize(train_recs)
        Vw, Vg, Vs, Vy = self._tensorize(val_recs) if val_recs else (None, None, None, None)
        params = ["Ew", "Eg", "W1", "b1", "W2", "b2"]
        m = {k: np.zeros_like(getattr(self, k)) for k in params}
        v = {k: np.zeros_like(getattr(self, k)) for k in params}
        t = 0
        best = (1e9, None)
        n = len(Xw)
        rng = np.random.default_rng(seed)
        for ep in range(epochs):
            # decay escalonado: afina al final sin pasarse
            lr_ep = lr * (0.5 if ep >= int(epochs * 0.6) else 1.0) * (0.5 if ep >= int(epochs * 0.85) else 1.0)
            idx = rng.permutation(n)
            for s in range(0, n, batch):
                b = idx[s:s + batch]
                t += 1
                grads = self._grads(Xw[b], Xg[b], Xs[b], Y[b], alpha, focal)
                for k in params:
                    g = grads[k]
                    m[k] = 0.9 * m[k] + 0.1 * g
                    v[k] = 0.999 * v[k] + 0.001 * (g * g)
                    mh = m[k] / (1 - 0.9 ** t)
                    vh = v[k] / (1 - 0.999 ** t)
                    getattr(self, k)[...] -= lr_ep * mh / (np.sqrt(vh) + 1e-8)
            if verbose:
                tr = self._loss(Xw, Xg, Xs, Y, alpha, focal)
                vl = self._loss(Vw, Vg, Vs, Vy, alpha, focal) if Vw is not None else 0.0
                star = ""
                if Vw is not None and vl < best[0] - 1e-5:
                    best = (vl, {k: getattr(self, k).copy() for k in params})
                    star = " *"
                if (ep + 1) % 5 == 0 or ep == 0 or ep == epochs - 1:
                    print(f"  ep {ep+1:3d}/{epochs}  train={tr:.4f}  val={vl:.4f}{star}")
        if best[1] is not None:
            for k, val_ in best[1].items():
                getattr(self, k)[...] = val_
            if verbose:
                print(f"  [early-stop] restaurado mejor val={best[0]:.4f}")
        return self.evaluate(val_recs) if val_recs else {}

    def _tensorize(self, recs):
        words = np.array([r["enc"]["words"] for r in recs], dtype=np.int64)
        ngrams = np.array([r["enc"]["ngrams"] for r in recs], dtype=np.int64)
        sig = np.array([r["signals"] for r in recs], dtype=np.float32)
        y = np.array([[r["labels"].get(t, 0.0) for t in self.task_order]
                      for r in recs], dtype=np.float32)
        return words, ngrams, sig, y

    def _loss(self, words, ngrams, sig, y, alpha, focal=0.0):
        _, _, logits = self.forward(words, ngrams, sig)
        p = _sigmoid(logits)
        eps = 1e-7
        yh = (y >= 0.5).astype(np.float32)
        if focal <= 0:
            bce = lambda yt: float(-(yt * np.log(p + eps) + (1 - yt) * np.log(1 - p + eps)).mean())
            return alpha * bce(yh) + (1 - alpha) * bce(y)
        # focal loss: -[ y(1-p)^g log p + (1-y) p^g log(1-p) ]
        p_ = np.clip(p, eps, 1 - eps)
        def fl(yt):
            pos = yt * ((1 - p_) ** focal) * np.log(p_)
            neg = (1 - yt) * (p_ ** focal) * np.log(1 - p_)
            return float(-(pos + neg).mean())
        return alpha * fl(yh) + (1 - alpha) * fl(y)

    @staticmethod
    def _focal_grad(p, y, focal):
        """Gradiente exacto de la focal loss (soft) respecto del logit.

        L = -[ y(1-p)^g log p + (1-y) p^g log(1-p) ], p=sigmoid(z).
        dL/dz = dL/dp * p(1-p). Reducción a BCE cuando g=0."""
        if focal <= 0:
            return p - np.asarray(y, dtype=float)
        eps = 1e-7
        p_ = np.clip(p, eps, 1 - eps)
        y = np.asarray(y, dtype=float)
        # d(Term1)/dp con Term1 = y(1-p)^g log p
        t1 = y * (-focal * (1 - p_) ** (focal - 1) * np.log(p_) + (1 - p_) ** focal / p_)
        # d(Term2)/dp con Term2 = (1-y) p^g log(1-p)
        t2 = (1 - y) * (focal * p_ ** (focal - 1) * np.log(1 - p_) - p_ ** focal / (1 - p_))
        dLdp = -(t1 + t2)
        return dLdp * p_ * (1 - p_)

    def _grads(self, words, ngrams, sig, y, alpha, focal=0.0):
        B = len(words)
        mw = (words != 0).astype(np.float32)[:, :, None]
        nw = mw.sum(1).clip(min=1.0)
        pw = (self.Ew[words] * mw).sum(1) / nw
        mg = (ngrams != 0).astype(np.float32)[:, :, None]
        ng = mg.sum(1).clip(min=1.0)
        pg = (self.Eg[ngrams] * mg).sum(1) / ng
        x = np.concatenate([pw, pg, sig], axis=1)
        z1 = x @ self.W1 + self.b1
        h = np.tanh(z1)
        logits = h @ self.W2 + self.b2
        p = _sigmoid(logits)
        yh = (y >= 0.5).astype(np.float32)
        # mezcla dura/suave con focal: cada término con su target y focusing
        g_hard = self._focal_grad(p, yh, focal)
        g_soft = self._focal_grad(p, y, focal)
        dlogits = (alpha * g_hard + (1 - alpha) * g_soft) / B * logits.shape[1]  # escala estable
        g = {}
        g["W2"] = h.T @ dlogits
        g["b2"] = dlogits.sum(0)
        dh = dlogits @ self.W2.T
        dz1 = dh * (1 - h * h)
        g["W1"] = x.T @ dz1
        g["b1"] = dz1.sum(0)
        dx = dz1 @ self.W1.T
        dw_ = dx[:, :self.dw]
        dg_ = dx[:, self.dw:self.dw + self.dg]
        # las señales (dx[:, self.dw+self.dg:]) son INPUT, no parámetros: no tienen
        # gradiente que guardar (el gradiente w.r.t. signals se ignora).
        gEw = np.zeros_like(self.Ew)
        np.add.at(gEw, words.ravel(), ((dw_ / nw)[:, None, :] * mw).reshape(-1, self.dw))
        gEg = np.zeros_like(self.Eg)
        np.add.at(gEg, ngrams.ravel(), ((dg_ / ng)[:, None, :] * mg).reshape(-1, self.dg))
        # pequeña regularización L2 en embeddings
        g["Ew"] = gEw + 1e-5 * self.Ew
        g["Eg"] = gEg + 1e-5 * self.Eg
        return g

    # ---------------- evaluación ------------------------------------------ #
    def evaluate(self, recs):
        if not recs:
            return {}
        from sklearn.metrics import (
            accuracy_score,
            precision_score,
            recall_score,
            roc_auc_score,
        )
        Xw, Xg, Xs, Y = self._tensorize(recs)
        probs = self.predict_probs(Xw, Xg, Xs)
        ybin = (Y >= 0.5).astype(int)
        out = {}
        for i, t in enumerate(self.task_order):
            try:
                auc = roc_auc_score(ybin[:, i], probs[:, i])
            except ValueError:
                auc = float("nan")
            pred = (probs[:, i] >= 0.5).astype(int)
            out[t] = {
                "auc": round(float(auc), 3),
                "acc": round(float(accuracy_score(ybin[:, i], pred)), 3),
                "prec": round(float(precision_score(ybin[:, i], pred, zero_division=0)), 3),
                "rec": round(float(recall_score(ybin[:, i], pred, zero_division=0)), 3),
            }
        return out

    def feature_vectors(self, recs):
        Xw, Xg, Xs, _ = self._tensorize(recs)
        return self.features(Xw, Xg, Xs)

    # ---------------- persistencia ---------------------------------------- #
    def save(self, path: str | Path):
        np.savez(path, Ew=self.Ew, Eg=self.Eg, W1=self.W1, b1=self.b1, W2=self.W2, b2=self.b2,
                 task_order=np.array(self.task_order, dtype=object),
                 meta=np.array([self.word_vocab, self.ngram_vocab, self.max_words,
                                self.max_ngrams, self.n_signals, self.dw, self.dg, self.hidden]))

    @classmethod
    def load(cls, path: str | Path):
        d = np.load(path, allow_pickle=True)
        m = [int(x) for x in d["meta"]]
        s = cls(list(d["task_order"]), m[0], m[1], m[2], m[3], m[4], m[5], m[6], m[7])
        s.Ew, s.Eg, s.W1, s.b1, s.W2, s.b2 = d["Ew"], d["Eg"], d["W1"], d["b1"], d["W2"], d["b2"]
        return s

    # ---------------- export ONNX ----------------------------------------- #
    def export_onnx(self, path: str | Path):
        """Grafo ONNX: (words int64[B,LW], ngrams int64[B,LN], signals f32[B,S])
        -> (probs f32[B,T], pooled f32[B,D]). Con pooling, capa oculta y cabezas."""
        import onnx
        from onnx import TensorProto, helper, numpy_helper

        T = len(self.task_order)
        I = lambda name, arr: numpy_helper.from_array(arr, name)
        inits = [
            I("Ew", self.Ew), I("Eg", self.Eg),
            I("zero", np.array([0], np.int64)), I("one", np.array([1.0], np.float32)),
            I("shape_b1", np.array([-1, 1], np.int64)),
            I("axes1", np.array([1], np.int64)),
            I("axes2", np.array([2], np.int64)),
            I("W1", self.W1), I("b1", self.b1), I("W2", self.W2), I("b2", self.b2),
        ]
        def pool(prefix, src, emb_table, out):
            # máscara = 1 donde el token es REAL (id > 0). Con Equal(tokens,0)
            # quedaba invertida y el ONNX divergía del numpy — no repetir.
            return [
                helper.make_node("Greater", [src, "zero"], [f"{prefix}_gt"]),
                helper.make_node("Cast", [f"{prefix}_gt"], [f"{prefix}_mask"], to=TensorProto.FLOAT),
                helper.make_node("Unsqueeze", [f"{prefix}_mask", "axes2"], [f"{prefix}_masku"]),
                helper.make_node("Gather", [emb_table, src], [f"{prefix}_emb"], axis=0),
                helper.make_node("Mul", [f"{prefix}_emb", f"{prefix}_masku"], [f"{prefix}_em"]),
                helper.make_node("ReduceSum", [f"{prefix}_em", "axes1"], [f"{prefix}_sum"], keepdims=0),
                helper.make_node("ReduceSum", [f"{prefix}_mask", "axes1"], [f"{prefix}_den"], keepdims=0),
                helper.make_node("Max", [f"{prefix}_den", "one"], [f"{prefix}_denc"]),
                helper.make_node("Reshape", [f"{prefix}_denc", "shape_b1"], [f"{prefix}_denb"]),
                helper.make_node("Div", [f"{prefix}_sum", f"{prefix}_denb"], [out]),
            ]
        nodes = pool("w", "words", "Ew", "pw") + pool("g", "ngrams", "Eg", "pg") + [
            helper.make_node("Concat", ["pw", "pg", "signals"], ["pooled"], axis=1),
            helper.make_node("MatMul", ["pooled", "W1"], ["z1p"]),
            helper.make_node("Add", ["z1p", "b1"], ["z1"]),
            helper.make_node("Tanh", ["z1"], ["h"]),
            helper.make_node("MatMul", ["h", "W2"], ["lgp"]),
            helper.make_node("Add", ["lgp", "b2"], ["logits"]),
            helper.make_node("Sigmoid", ["logits"], ["probs"]),
        ]
        inputs = [
            helper.make_tensor_value_info("words", TensorProto.INT64, ["B", self.max_words]),
            helper.make_tensor_value_info("ngrams", TensorProto.INT64, ["B", self.max_ngrams]),
            helper.make_tensor_value_info("signals", TensorProto.FLOAT, ["B", self.n_signals]),
        ]
        outputs = [
            helper.make_tensor_value_info("probs", TensorProto.FLOAT, ["B", T]),
            helper.make_tensor_value_info("pooled", TensorProto.FLOAT, ["B", self.D]),
        ]
        graph = helper.make_graph(nodes, "kanshi", inputs, outputs, initializer=inits)
        model = helper.make_model(graph, opset_imports=[helper.make_opsetid("", 17)], ir_version=9)
        onnx.checker.check_model(model)
        onnx.save(model, str(path))
        return str(path)
