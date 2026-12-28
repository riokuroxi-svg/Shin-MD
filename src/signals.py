"""Canales de señal duros de Kanshi (especificación portable Python ↔ Node).

23 features baratas y deterministas que se concatenan al embedding del mensaje.
Son el "arma secreta" antiscam del motor: URLs, links de Telegram, dinero,
mayúsculas, emojis, palabras de promesa... Un LLM grande ni las ve así, y un
modelo pequeño SIN ellas pierde justo donde más importa (estafas ofuscadas).

El orden de esta lista ES el contrato con el modelo ONNX y con signals.js.
"""
from __future__ import annotations
import re

from .tokenizer import normalize, words, deleet

N_SIGNALS = 23

_URL_RE = re.compile(r"(https?://|www\.|\bt\.me/|chat\.whatsapp\.com|bit\.ly|tinyurl)", re.I)
_TG_RE = re.compile(r"(t\.me/|telegram)", re.I)
_MONEY_SYM = re.compile(r"[$€£]")
_PERCENT_RE = re.compile(r"\d+\s*%")
_MONEY_AMT = re.compile(r"(\$\s*\d+|\d+\s*(pesos|usd|dlls|dolares|mxn|euros))", re.I)
_PHONE_RE = re.compile(r"\d{7,}")
_REPEAT_RE = re.compile(r"(.)\1{3,}")  # "holaaaa", "!!!!"
_FLOOD_RE = re.compile(r"\b(\w+)\b(.*\b\1\b){3,}", re.I)
_NEGATION_RE = re.compile(
    r"\b(no es|no son|no era|no fue|nunca|jamas|sin estafa|ni estafa|no quiero|no busco)\b")

_PROMISE = ("garantiz", "ganancia", "ganar", "gana dinero", "rendimiento", "multiplica", "duplica", "triplica", "beneficio")
_IMPERATIVE = ("unete", "entra al grupo", "entra al canal", "escribe al dm", "manda dm",
               "pide informacion", "registrate", "inscribete", "aprovecha")
_GROUP = ("grupo", "canal", "comunidad")
_CRYPTO = ("cripto", "crypto", "bitcoin", "usdt", "binance", "inversion", "invertir", "inverti", "invierte", "invert")
_ADULT = ("porno", "xxx", "+18", "onlyfans", "desnud", "sexo", "explicito", "explicita", "nsfw")
_SPAM = ("oferta", "descuento", "promo", "gratis", "regalo", "compra", "remate", "baratisimo")
_HELP = ("ayuda", "menu", "comando", "help", "tutorial")
_PLAY = ("jugar", "juguemos", "dado", "ruleta", "musica", "cancion", "apostamos")

_EMOJI_RE = re.compile(
    "[\U0001F300-\U0001FAFF\U00002600-\U000027BF\U0001F000-\U0001F0FF]", re.UNICODE)


def _has_any(low: str, stems, lowd: str = "") -> float:
    return 1.0 if any(s in low or (lowd and s in lowd) for s in stems) else 0.0


def _deleet_low(low: str) -> str:
    """Versión sin leetspeak del texto normalizado: '1nv13rt3' -> 'invierte'.
    Los canales de señal deben ver a través de la ofuscación igual que el
    profesor; si no, '1nv13rt3 tu d1ner0' deja todas las señales en cero."""
    out = []
    for w in low.split():
        d = deleet(w)
        out.append(d if d else w)
    return " ".join(out)


def extract(text: str) -> list[float]:
    """Vector de 23 señales en [0,1]. Idéntico en integration/node/signals.js."""
    low = normalize(text)
    lowd = _deleet_low(low)
    ws = words(text)
    n_words = len(ws)

    # mayúsculas sobre el texto ORIGINAL
    letters = [c for c in text if c.isalpha()]
    shout = (sum(1 for c in letters if c.isupper()) / len(letters)) if letters else 0.0

    # los regex de evasión se evalúan sobre el texto CRUDO y sobre el
    # NORMALIZADO: un zero-width dentro de "telegram" no debe cegar la señal
    doble = (text, low, lowd)
    def _rx(rx):
        return 1.0 if any(rx.search(t) for t in doble) else 0.0
    return [
        _rx(_URL_RE),                                               # 0  has_url
        _rx(_TG_RE),                                                # 1  has_telegram
        min(max(len(_MONEY_SYM.findall(t)) for t in doble), 3) / 3.0,  # 2  money_symbols
        _rx(_PERCENT_RE),                                           # 3  has_percent
        round(shout, 4),                                           # 4  shout_ratio
        min(text.count("!") + text.count("¡"), 5) / 5.0,            # 5  exclam_density
        min(len(_EMOJI_RE.findall(text)), 5) / 5.0,                # 6  emoji_density
        _rx(_MONEY_AMT),                                            # 7  has_money_amount
        _has_any(low, _PROMISE, lowd),                                   # 8  promise_words
        _has_any(low, _IMPERATIVE, lowd),                                 # 9  imperative_call
        _has_any(low, _GROUP, lowd),                                      # 10 mentions_group
        _has_any(low, _CRYPTO, lowd),                                     # 11 crypto_words
        _has_any(low, _ADULT, lowd),                                      # 12 adult_words
        _has_any(low, _SPAM, lowd),                                       # 13 spam_words
        _has_any(low, _HELP, lowd),                                       # 14 help_words
        _has_any(low, _PLAY, lowd),                                       # 15 play_words
        1.0 if any(("?" in t or "¿" in t) for t in doble) else 0.0,  # 16 is_question
        min(len(low), 280) / 280.0,                                 # 17 length_norm (normalizado: invariante a invisibles)
        min(n_words, 40) / 40.0,                                   # 18 word_count_norm
        1.0 if (_REPEAT_RE.search(low) or lowd != low and any(c.isdigit() for c in low)) else 0.0,  # 19 repeat_chars
        _rx(_PHONE_RE),                                             # 20 has_phone
        1.0 if _FLOOD_RE.search(low) else 0.0,                      # 21 flood_repeat
        1.0 if (_NEGATION_RE.search(low) or _NEGATION_RE.search(lowd)) else 0.0,  # 22 negation
    ]


SIGNAL_NAMES = [
    "has_url", "has_telegram", "money_symbols", "has_percent", "shout_ratio",
    "exclam_density", "emoji_density", "has_money_amount", "promise_words",
    "imperative_call", "mentions_group", "crypto_words", "adult_words",
    "spam_words", "help_words", "play_words", "is_question", "length_norm",
    "word_count_norm", "repeat_chars", "has_phone", "flood_repeat", "negation",
]
