"""Capa de contexto y severidad de Kanshi — POST-PROCESO, no toca el encoder.

Kanshi decide por mensaje individual con el contrato de decisión ya calibrado
(prob · prediction_set · abstain · route). Esta módulo añade CONCIENCIA DE
CONTEXTO sin reentrenar el modelo ni romper el ONNX existente:

  · MEMORIA DE CONTEXTO por usuario: evalúa la ventana de los últimos N mensajes
    de un mismo remitente para cazar ataques divididos en mensajes cortos.
  · ANTIRRAID: cruza la predicción de texto con velocidad de mensajes y
    antigüedad del remitente para detectar ataques coordinados.
  · FRENO DE INOCIENCIA: si el remitente es conocido (admin / con historial
    sano) y la probabilidad es marginal, fuerza route=review antes de que el
    filtro accione — evita que el bot dañe o expulse a alguien inocente del grupo.

Todo es computación pura (sin deps, sin modelo nuevo): el contexto entra como
POST-PROCESO sobre la decisión ya calibrada. El contrato de salida es idéntico;
solo puede tornar una ruta 'auto' en 'review' (nunca la inversa), así el freno
es conservador: solo añade prudencia, jamás acciona por sí solo.

El contexto se alimenta del estado observado del grupo/usuario (no del texto),
calculado por el núcleo y entregado aquí. Si no hay contexto, se degrada al
comportamiento base (decide tal cual).
"""
from __future__ import annotations

import time
from collections import defaultdict, deque

# Ventana de contexto y umbrales (configurables; defaults conservadores)
DEFAULT_WINDOW = 5            # últimos N mensajes del remitente
DEFAULT_WINDOW_SECONDS = 120  # ventana temporal
DEFAULT_VELOCITY_REVIEW = 8.0  # msgs/min -> review (anti-raid)
DEFAULT_KNOWN_MARGIN = 0.10    # margen para forzar review en conocidos
DEFAULT_VELOCITY_STRONG = 20.0  # msgs/min -> review + abstain forzado


class ContextTracker:
    """Memoria de contexto por remitente: ventana de mensajes + métricas de
    comportamiento (velocidad, antigüedad, strikes previos). Cero deps."""

    def __init__(self, window: int = DEFAULT_WINDOW,
                 window_seconds: float = DEFAULT_WINDOW_SECONDS,
                 max_users: int = 5000):
        self.window = max(1, int(window))
        self.window_seconds = float(window_seconds)
        self.max_users = int(max_users)
        # La memoria guardia los timestamps con un tope GENEROSO (no window):
        # la velocidad se mide sobre la ventana temporal (window_seconds), y
        # un ataque coordinado puede enviar más mensajes que `window` en esa
        # ventana. `window` se usa solo para la ventana analítica de contexto.
        self._mem_maxlen = max(self.window, 1000)
        self._msgs: dict[str, deque] = defaultdict(
            lambda: deque(maxlen=self._mem_maxlen))
        self._first_seen: dict[str, float] = {}
        self._last_seen: dict[str, float] = {}
        self._strikes: dict[str, int] = {}
        self._count: dict[str, int] = defaultdict(int)

    def _evict(self, now: float):
        # poda usuarios inactivos (anti-crecimiento de memoria)
        if len(self._last_seen) <= self.max_users:
            return
        stale = [u for u, t in self._last_seen.items() if now - t > 86400]
        for u in stale:
            for k in (self._msgs, self._first_seen, self._last_seen,
                      self._strikes, self._count):
                k.pop(u, None)

    def registrar_mensaje(self, remitente: str, ts: float | None = None,
                          strikes_previos: int = 0) -> None:
        """Registra un mensaje del remitente y actualiza su contexto."""
        now = time.time() if ts is None else float(ts)
        r = str(remitente)
        self._msgs[r].append(now)
        self._count[r] += 1
        self._first_seen.setdefault(r, now)
        self._last_seen[r] = now
        self._strikes.setdefault(r, int(strikes_previos))
        self._evict(now)

    def registrar_strike(self, remitente: str, delta: int = 1) -> None:
        r = str(remitente)
        self._strikes[r] = self._strikes.get(r, 0) + int(delta)

    def contexto(self, remitente: str, now: float | None = None) -> dict:
        """Devuelve el contexto observado del remitente (sin el texto)."""
        now = time.time() if now is None else float(now)
        r = str(remitente)
        msgs = list(self._msgs.get(r, ()))
        # msgs en la ventana temporal
        recientes = [t for t in msgs if now - t <= self.window_seconds]
        n = len(recientes)
        velocity = (n / self.window_seconds) * 60.0 if self.window_seconds > 0 else 0.0
        ant = now - self._first_seen.get(r, now)
        strikes = self._strikes.get(r, 0)
        return {
            "remitente": r,
            "n_recientes": n,
            "velocidad_msgs_min": round(velocity, 2),
            "antiguedad_s": round(ant, 1),
            "strikes_previos": strikes,
            "conocido": self._count.get(r, 0) >= 5,  # histórico de ≥5 msgs
        }


def aplicar_severidad(decision: dict, contexto: dict | None,
                      cfg: dict | None = None) -> dict:
    """POST-PROCESO: ajusta la ruta de una decisión ya calibrada usando contexto.

    Solo puede tornar 'auto' -> 'review' (freno conservador). Jamás acciona ni
    eleva la probabilidad. Devuelve la decisión con route_reason actualizado
    si se aplica un freno, o la decisión sin cambios.
    """
    c = cfg or {}
    v_review = float(c.get("velocidad_review", DEFAULT_VELOCITY_REVIEW))
    v_strong = float(c.get("velocidad_strong", DEFAULT_VELOCITY_STRONG))
    known_margin = float(c.get("known_margin", DEFAULT_KNOWN_MARGIN))

    if not contexto:
        return decision

    ctx = contexto if isinstance(contexto, dict) else {}
    velocity = float(ctx.get("velocidad_msgs_min", 0.0) or 0.0)
    conocido = bool(ctx.get("conocido", False))
    strikes = int(ctx.get("strikes_previos", 0) or 0)

    # --- anti-raid: velocidad extrema -> review + abstain forzado ---
    if velocity >= v_strong:
        return _frenar(decision, "velocidad extrema de mensajes "
                       f"({velocity:.0f} msgs/min ≥ {v_strong:.0f}): posible "
                       "ataque coordinado (anti-raid) — se fuerza revisión")

    # --- anti-raid: velocidad alta -> review ---
    if velocity >= v_review:
        return _frenar(decision, f"velocidad alta de mensajes ({velocity:.0f} "
                       f"msgs/min ≥ {v_review:.0f}): patrón de flood — se revisa")

    # --- freno de inocencia: conocido + probabilidad marginal -> review ---
    # Protege a miembros del grupo: si el remitente tiene historial y la
    # decisión es auto-actuable pero con poca evidencia, no se acciona.
    if conocido and strikes < 2:
        for tid, ans in decision.get("answers", {}).items():
            if ans.get("route") == "auto" and ans.get("yes"):
                prob = float(ans.get("prob", 0.0))
                if prob < 0.5 + known_margin:
                    return _frenar_tarea(decision, tid,
                        f"freno de inocencia: remitente conocido con "
                        f"prob {prob:.2f} marginal (< {0.5 + known_margin:.2f}) — "
                        "se revisa antes de actuar sobre un miembro del grupo")

    return decision


def _frenar(decision: dict, motivo: str) -> dict:
    """Torna TODAS las rutas 'auto' en 'review' (freno global)."""
    out = dict(decision)
    answers = {}
    for tid, ans in decision.get("answers", {}).items():
        a = dict(ans)
        if a.get("route") == "auto":
            a["route"] = "review"
            a["route_reason"] = f"{a.get('route_reason', '')} · {motivo}"
        answers[tid] = a
    out["answers"] = answers
    out["frenado"] = True
    return out


def _frenar_tarea(decision: dict, tid: str, motivo: str) -> dict:
    """Torna la ruta 'auto' de UNA tarea en 'review' (freno selectivo)."""
    out = dict(decision)
    answers = {}
    for t, ans in decision.get("answers", {}).items():
        a = dict(ans)
        if t == tid and a.get("route") == "auto":
            a["route"] = "review"
            a["route_reason"] = f"{a.get('route_reason', '')} · {motivo}"
        answers[t] = a
    out["answers"] = answers
    out["frenado"] = True
    return out
