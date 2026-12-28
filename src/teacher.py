"""El PROFESOR de Kanshi: etiquetas suaves P(sí) en [0,1] por tarea.

Backend por defecto = `heuristic` (experto, 100% offline, sin keys): combina
léxicos por tarea, patrones, señales duras (signals.py), reglas de combinación
(p.ej. link de Telegram + dinero ≈ estafa segura) y manejo de negación
("no es estafa" baja la probabilidad). Su calidad ES el techo del estudiante,
por eso está diseñado como un sistema experto, no como una lista de palabras.

Backends opcionales para regenerar el corpus en la máquina del usuario:
  ollama (local, sin keys) · gemini · openai (no-nativos, requieren key).
El runtime del bot NUNCA usa el profesor: solo el estudiante destilado.
"""
from __future__ import annotations
import json
import math
import re
from pathlib import Path

from .config import load_config, env_or
from .signals import extract as extract_signals

# ---------------------------------------------------------------------------
# Léxicos expertos por tarea (raíces; se comparan sobre texto normalizado)
# ---------------------------------------------------------------------------
LEXICON = {
    "scam": {
        "inversion": 0.5, "invertir": 0.5, "invierte": 0.55, "invertí": 0.55,
        "plataforma de inversion": 0.6, "ganancia": 0.35, "ganancias": 0.35,
        "rendimiento": 0.3, "rendimientos": 0.35, "rentabilidad": 0.35,
        "garantiz": 0.35, "multiplica": 0.4, "duplica": 0.4, "triplica": 0.4,
        "telegram": 0.35, "t.me": 0.45, "unete": 0.25, "únete": 0.25,
        "deposita": 0.3, "deposito": 0.25, "retiro": 0.2, "retirar": 0.2,
        "bono": 0.2, "cripto": 0.3, "crypto": 0.3, "bitcoin": 0.3,
        "binance": 0.3, "usdt": 0.3, "staking": 0.3, "mineria": 0.35,
        "oportunidad unica": 0.45, "cambia la vida": 0.45,
        "cambiara tu vida": 0.45, "libertad financiera": 0.5,
        "dinero facil": 0.5, "dinero rapido": 0.5,
        "trabaja desde casa": 0.4, "sin esfuerzo": 0.4, "sin riesgo": 0.45,
        "confiable": 0.2, "fiabilidad": 0.25, "no es estafa": -0.5,
        "estafa": 0.1, "piramidal": 0.45, "referidos": 0.3, "invitados": 0.2,
        "saldo": 0.15, "cartera": 0.15, "wallet": 0.2, "asesor": 0.15,
        "asesoria": 0.15, "senales": 0.2, "signal": 0.15, "trading": 0.3,
        "forex": 0.3, "ganar dinero": 0.5, "gana dinero": 0.5,
        "hazte rico": 0.55, "hazte millonario": 0.6, "millonario": 0.4,
        "24 horas": 0.25, "al dia": 0.1, "diario": 0.1,
        "mejor plataforma": 0.5, "rendimientos increibles": 0.55,
        "increibles rendimientos": 0.55, "devolverme la alegria": 0.45,
        "inverti aqui": 0.7, "obtuve una gran ganancia": 0.7,
        "gran ganancia": 0.5, "en solo 24 horas": 0.5, "las 24 horas": 0.3,
        "desde casa": 0.45, "ingresos pasivos": 0.6, "ingreso pasivo": 0.6,  # (dup eliminada)
        "escribeme al dm": 0.5, "escribeme al privado": 0.5, "mandame dm": 0.45,
        "informacion al privado": 0.4, "informacion al dm": 0.4,
    },
    "spam": {
        "oferta": 0.4, "descuento": 0.4, "promo": 0.4, "promocion": 0.4,
         "clic": 0.3, "visita": 0.2, "link": 0.25,
        "compra": 0.3, "comprar": 0.3, "regalo": 0.25, "imperdible": 0.35,
        "exclusiva": 0.3, "exclusivo": 0.3, "gratis": 0.25, "gratuito": 0.2,
        "liquidacion": 0.4, "remate": 0.4, "baratisimo": 0.4, "barato": 0.2,
        "precio": 0.2, "precios": 0.2, "stock": 0.15, "envio gratis": 0.4,
        "ultimas unidades": 0.45, "solo hoy": 0.4, "no te lo pierdas": 0.4,
        "aprovecha": 0.3, "whatsapp al": 0.35, "pedidos al": 0.35,
        "mayoreo": 0.3, "catalogo": 0.3, "sucursal": 0.15, "tienda": 0.15,
        "suscribete": 0.25, "suscripcion": 0.2, "seguidores": 0.3,
        "likes": 0.3, "visitas": 0.2,
    },
    "adult": {
        "porno": 0.9, "porn": 0.9, "xxx": 0.9, "desnudo": 0.8, "desnuda": 0.8,
        "desnudos": 0.8, "explicito": 0.75, "explicita": 0.75, "+18": 0.85,
        "onlyfans": 0.9, "nsfw": 0.9, "hentai": 0.85, "pack de": 0.65,
        "packs": 0.45, "nudes": 0.9, "pornhub": 0.9, "xvideos": 0.9,
        "sexo": 0.6, "sexual": 0.55, "erotico": 0.75, "erotica": 0.75,
        "contenido para adultos": 0.9, "sala privada": 0.6,
        "videos calientes": 0.85, "caliente": 0.3,
        "coger": 0.55, "pene": 0.7, "vagina": 0.7, "tetas": 0.6,
    },
    "cmd_help": {
        "ayuda": 0.7, "ayudame": 0.7, "me ayudas": 0.6, "me puedes ayudar": 0.6,
        "menu": 0.7, "menú": 0.7, "comandos": 0.75, "comando": 0.5,
        "como uso": 0.7, "como se usa": 0.7, "como funciona": 0.6,
        "no entiendo": 0.5, "no se usar": 0.6, "help": 0.7,
        "lista de comandos": 0.8, "que comandos": 0.8, "tutorial": 0.6,
        "manual": 0.4, "instrucciones": 0.4, "guia": 0.4, "guía": 0.4,
        "me pasas el menu": 0.85, "pasame el menu": 0.85, "pasa el menu": 0.8,
        "mandame el menu": 0.85, "me mandas el menu": 0.85, "muestra el menu": 0.8,
        "muestrame el menu": 0.85, "ver el menu": 0.7, "el menu porfa": 0.8,
    },
    "cmd_play": {
        "juguemos": 0.75, "jugar": 0.65, "quiero jugar": 0.8, "juego": 0.5,
        "juegos": 0.6, "ruleta": 0.65, "dado": 0.6, "dados": 0.6,
        "apostamos": 0.65, "apuesta": 0.6, "apuestas": 0.6, "carta": 0.4,
        "cartas": 0.5, "baraja": 0.5, "azar": 0.6, "musica": 0.6,
        "cancion": 0.6, "pon musica": 0.8, "reproduce": 0.6, "playlist": 0.6,
        "adivinanza": 0.65, "trivia": 0.7, "preguntados": 0.7,
        "chiste": 0.6, "chistes": 0.65, "meme": 0.45, "memes": 0.5,
    },
}

PATTERNS = {
    "scam": [
        (r"invierte\s*\$?\s*\d+", 0.65), (r"obten\s*\$?\s*\d+", 0.65),
        (r"unet[ea]s? al (grupo|canal)( de telegram)?", 0.9),
        (r"(grupo|canal) de telegram", 0.55),
        (r"\$\s*\d+\s*(obten|gana|al dia|diarios)", 0.55),
        (r"(ganar|gana)\s*\$?\s*\d+", 0.55), (r"t\.me/\+", 0.7),
        (r"unete a (nuestro|este) (grupo|canal)", 0.45),
        (r"escr[ií]b(e|eme|anos) al (dm|privado|interno)", 0.4),
        (r"\d+\s*%\s*(de )?(ganancia|rendimiento|diario|semanal)", 0.6),
        (r"rendimiento\s*(diario|garantizado|del\s*\d+)", 0.55),
    ],
    "spam": [
        (r"\d+\s*%\s*(de )?descuento", 0.6), (r"solo por hoy", 0.45),
        (r"ultimas? unidades?", 0.45), (r"precio especial", 0.4),
        (r"(visita|entra a) (el|nuestro) link", 0.45),
        (r"pedidos? al \d+", 0.5),
    ],
    "adult": [
        (r"\+18", 0.6), (r"contenido para adultos", 0.6),
        (r"videos? (calientes?|explicitos?)", 0.6),
    ],
    "cmd_help": [
        (r"^\s*ayuda\b", 0.6), (r"qu[eé] comandos", 0.6),
        (r"c[oó]mo (uso|funciona|se usa)", 0.55), (r"^\s*menu\s*$", 0.5),
    ],
    "cmd_play": [
        (r"\bal azar\b", 0.4), (r"\bapost(amos|emos)\b", 0.5),
        (r"pon(me)? musica", 0.6), (r"juguemos", 0.6),
    ],
}

NEGATION = ("no es estafa", "no es una estafa", "no es spam", "no quiero spam",
            "sin spam", "no es porno", "nada de eso", "no gracias")

# combos de señales duras -> empujones fuertes por tarea
def _combo_boosts(text: str, sig: list[float]) -> dict[str, float]:
    (has_url, has_tg, money_sym, has_pct, shout, excl, emoji, money_amt,
     promise, imper, group, crypto, adult_w, spam_w, help_w, play_w,
     is_q, length, wc, repeat, phone, flood, negation) = sig
    b = {k: 0.0 for k in LEXICON}
    # estafa: combinaciones letales
    if has_tg and (money_amt or money_sym > 0 or crypto):
        b["scam"] += 1.1
    if has_url and (promise or crypto) and (money_amt or has_pct):
        b["scam"] += 0.9
    if promise and (imper or group):
        b["scam"] += 0.6
    if has_tg and (imper or group):
        b["scam"] += 0.8
    if crypto and (imper or group):
        b["scam"] += 0.45
    if crypto and (money_amt or promise):
        b["scam"] += 0.5
    if money_amt and shout > 0.5:
        b["scam"] += 0.4
    # spam
    if spam_w and (has_url or phone):
        b["spam"] += 0.5
    if has_pct and spam_w:
        b["spam"] += 0.45
    # adult
    if adult_w:
        b["adult"] += 0.7
    # intenciones de comando: preguntas cortas
    if help_w and is_q and wc < 12:
        b["cmd_help"] += 0.4
    if play_w and wc < 12:
        b["cmd_play"] += 0.35
    return b

# Calibración del profesor: marcada separación en casos CLAROS (positivos
# evidentes ~0.95, neutrales ~0.02) y suavidad solo donde hay ambigüedad real
# (matches parciales, negaciones). Esto da etiquetas honestas y accionables:
# un neutral debe quedar en ~0.02, no en 0.2.
BIAS = {"scam": 2.6, "spam": 1.7, "adult": 1.8, "cmd_help": 1.55, "cmd_play": 1.6}
SCALE = 2.2


def _deleet_text(low: str) -> str:
    """'1nv13rt3 tu d1ner0' -> 'invierte tu dinero' — el profesor ve a través de la ofuscación."""
    table = str.maketrans({"0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t"})
    out = []
    for w in low.split():
        if any(c.isdigit() for c in w) and any(c.isalpha() for c in w):
            out.append(w.translate(table))
        else:
            out.append(w)
    return " ".join(out)


class Teacher:
    def __init__(self, cfg: dict | None = None, tasks: list[dict] | None = None):
        self.cfg = cfg or load_config()
        self.tasks = tasks if tasks is not None else _load_tasks_safe()
        self.backend = self.cfg["teacher"]["backend"]
        self.cache_dir = Path(self.cfg["paths"]["cache_dir"]) / "teacher"
        self.cache_dir.mkdir(parents=True, exist_ok=True)
        self._cache: dict[str, dict] = {}

    def score(self, text: str) -> dict[str, float]:
        if self.backend == "heuristic":
            return self._heuristic(text)
        return self._llm(text)

    # ---- heurístico experto (offline por defecto) -------------------------
    def _heuristic(self, text: str) -> dict[str, float]:
        low = _norm(text)
        lowd = _deleet_text(low)          # también ve a través de "1nv13rt3"
        obf = (lowd != low)               # el mensaje viene ofuscado (leetspeak)
        sig = extract_signals(text)
        boosts = _combo_boosts(text, sig)
        negated = any(neg in low for neg in NEGATION)
        out: dict[str, float] = {}
        for t in self.tasks:
            tid = t["id"]
            s = 0.0
            hit_deleet = False
            for kw, w in LEXICON.get(tid, {}).items():
                if kw in low:
                    s += w
                elif kw in lowd:
                    s += w
                    hit_deleet = True
            for pat, w in PATTERNS.get(tid, []):
                if re.search(pat, low) or re.search(pat, lowd):
                    s += w
            s += boosts.get(tid, 0.0)
            # la ofuscación intencional ES una señal en tareas de seguridad
            if obf and hit_deleet and tid in ("scam", "spam", "adult"):
                s += 1.2
            if negated and tid in ("scam", "spam", "adult"):
                s -= 1.8
            p = 1.0 / (1.0 + math.exp(-(SCALE * (s - BIAS.get(tid, 1.8)))))
            # recorte a [0.02, 0.98]: etiquetas suaves honestas, nunca 0/1
            out[tid] = round(min(0.98, max(0.02, p)), 4)
        return out

    # ---- LLM (opcional, no-nativo; nunca en runtime) -----------------------
    def _llm(self, text: str) -> dict[str, float]:
        key = str(hash(text))
        if key in self._cache:
            return self._cache[key]
        try:
            raw = self._call_llm(self._build_prompt(text))
            data = json.loads(raw)
            out = {t["id"]: float(min(1.0, max(0.0, data.get(t["id"], 0.0))))
                   for t in self.tasks}
        except Exception as e:  # el pipeline nunca cae: fallback heurístico
            out = self._heuristic(text)
            out["_llm_error"] = str(e)[:120]
        self._cache[key] = out
        return out

    def _build_prompt(self, text: str) -> str:
        lines = "\n".join(
            f'  - "{t["id"]}": {t.get("description", "")}' for t in self.tasks)
        return ("Eres un etiquetador de seguridad para un bot de WhatsApp en español. "
                "Para el mensaje siguiente devuelve SOLO un objeto JSON con la "
                "probabilidad de sí (0.0 a 1.0) de cada tarea. Sé calibrado y estricto.\n"
                f"TAREAS:\n{lines}\n\nMENSAJE:\n\"{text}\"\n\nJSON:")

    def _call_llm(self, prompt: str) -> str:
        b = self.backend
        if b == "gemini":
            return _gemini(prompt, self.cfg)
        if b == "openai":
            return _openai(prompt, self.cfg)
        if b == "ollama":
            return _ollama(prompt, self.cfg)
        raise ValueError(f"backend desconocido: {b}")


def _norm(text: str) -> str:
    # fuente única de verdad: la normalización anti-evasión del tokenizador
    # (invisibles fuera, NFKD, sin acentos, homoglifos plegados)
    from .tokenizer import normalize
    return normalize(text)


# --- adaptadores LLM (import perezoso; el demo offline no los necesita) -----
def _gemini(prompt, cfg):
    import requests
    key = env_or(cfg["teacher"].get("api_key"), "GEMINI_API_KEY")
    model = cfg["teacher"].get("model", "gemini-1.5-flash")
    url = (f"https://generativelanguage.googleapis.com/v1beta/models/{model}"
           f":generateContent?key={key}")
    body = {"contents": [{"parts": [{"text": prompt}]}],
            "generationConfig": {"temperature": 0.0, "responseMimeType": "application/json"}}
    r = requests.post(url, json=body, timeout=30)
    r.raise_for_status()
    return r.json()["candidates"][0]["content"]["parts"][0]["text"]


def _openai(prompt, cfg):
    import requests
    key = env_or(cfg["teacher"].get("api_key"), "OPENAI_API_KEY")
    url = cfg["teacher"].get("base_url") or "https://api.openai.com/v1/chat/completions"
    body = {"model": cfg["teacher"].get("model", "gpt-4o-mini"), "temperature": 0.0,
            "response_format": {"type": "json_object"},
            "messages": [{"role": "user", "content": prompt}]}
    r = requests.post(url, json=body, headers={"Authorization": f"Bearer {key}"}, timeout=30)
    r.raise_for_status()
    return r.json()["choices"][0]["message"]["content"]


def _ollama(prompt, cfg):
    import requests
    base = env_or(cfg["teacher"].get("base_url"), "OLLAMA_BASE_URL", "http://localhost:11434")
    body = {"model": cfg["teacher"].get("model", "llama3"), "prompt": prompt,
            "format": "json", "stream": False}
    r = requests.post(f"{base}/api/generate", json=body, timeout=120)
    r.raise_for_status()
    return r.json()["response"]


def _load_tasks_safe():
    try:
        from .config import load_tasks
        return load_tasks()
    except Exception:
        return [{"id": k} for k in LEXICON]
