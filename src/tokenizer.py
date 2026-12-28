"""Tokenizador portátil de Kanshi (Python ↔ Node idéntico, spec kanshi-tok-v3).

Híbrido palabras + n-gramas hasheados (estilo FastText) diseñado para moderación
en tiempo real, con cadena anti-evasión completa según buenas prácticas de
detección de ofuscación (normalización solo para detección; el original se
conserva y el bot jamás muestra nada):

  1. Invisibles FUERA: zero-width (U+200B–200F), word joiner (U+2060), BOM
     (U+FEFF), soft hyphen (U+00AD), selectores de variación (U+FE00–FE0F),
     tags Unicode (U+E0000–E007F) — rompen el matching de subcadenas.
  2. NFKD + strip de combining (colapsa fullwidth ｉ→i y formas matemáticas
     𝐢→i, y quita acentos: menú→menu).
  3. Plegado de homoglifos cirílicos/griegos → latín (а→a, о→o, α→a...,
     mapa estrecho y documentado; NO se pliega todo Unicode para no destruir
     texto multilingüe legítimo).
  4. Palabras base + variantes: símbolos internos (p@labra→palabra, $→s, €→e),
     leetspeak (1nv13rt3→invierte), chars repetidos (holaaaa→hola) y
     des-separación (e.s.t.a.f.a / e s t a f a → estafa). Las variantes se
     AÑADEN, nunca sustituyen: el token original se conserva.
  5. N-gramas: trigramas de carácter con bordes + bigramas de palabra
     (solo se añade la variante deleet si DIFIERE — sin duplicados), todo
     hasheado FNV-1a 32 bits a buckets fijos: sin diccionarios gigantes y
     con paridad exacta Python↔Node.

Escalable por configuración: vocab_size, max_words, max_ngrams y
ngram_buckets se ajustan en configs/config.yaml sin tocar código.
"""
from __future__ import annotations
import json
import re
import unicodedata
from pathlib import Path

PAD, UNK, BOS, EOS = 0, 1, 2, 3

_SPEC = "kanshi-tok-v3"
_WORD_RE = re.compile(r"[a-z0-9]+")
_LEET = {"0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", "$": "s", "€": "e"}
# invisibles que rompen matching (zero-width, BOM, bidi suave, selectores, tags)
_INVIS_RE = re.compile(
    "[\u200b-\u200f\u2060\ufeff\u00ad\ufe00-\ufe0f\U000e0000-\U000e007f]")
# homoglifos frecuentes cirílicos/griegos -> latín (mapa estrecho y documentado)
_HOMOGLYPHS = {
    "а": "a", "е": "e", "о": "o", "р": "p", "с": "c", "х": "x", "і": "i",
    "ј": "j", "ѕ": "s", "у": "y", "к": "k", "м": "m", "н": "h", "т": "t",
    "в": "b", "г": "r", "α": "a", "ο": "o", "ι": "i", "ρ": "p", "ν": "v", "υ": "u",
    "η": "n", "κ": "k", "τ": "t",
}
# secuencias de letras sueltas separadas: "e.s.t.a.f.a" / "e s t a f a" -> estafa
_DESEP_RE = re.compile(r"(?<![a-z0-9])(?:[a-z][\s.\-_*+]+){2,}[a-z](?![a-z0-9])")


def strip_invisibles(text: str) -> str:
    return _INVIS_RE.sub("", text)


def normalize(text: str) -> str:
    """Cadena de normalización para DETECCIÓN (el original no se toca):
    invisibles fuera → minúsculas → NFKD → sin combining → homoglifos → latín."""
    text = strip_invisibles(text)
    text = text.lower().strip()
    text = unicodedata.normalize("NFKD", text)
    text = "".join(ch for ch in text if not unicodedata.combining(ch))
    text = "".join(_HOMOGLYPHS.get(ch, ch) for ch in text)
    return text


def _symbol_fold(text: str) -> str:
    """pliega símbolos usados como letras DENTRO del texto ya normalizado:
    'p@labra' -> 'palabra', '€stafa' -> 'estafa'."""
    return "".join(_LEET.get(ch, ch) if ch in "@$€" else ch for ch in text)


def words(text: str) -> list[str]:
    return _WORD_RE.findall(normalize(text))


def words_enhanced(text: str) -> list[str]:
    """Palabras base + variantes anti-evasión (aditivas, sin duplicar la lista
    base si no cambia): símbolos plegados, des-separación y chars repetidos."""
    norm = normalize(text)
    base = _WORD_RE.findall(norm)
    out = list(base)
    # símbolos como letras: p@labra -> palabra
    folded = _WORD_RE.findall(_symbol_fold(norm))
    if folded != base:
        out.extend(folded)
    # des-separación: "e.s.t.a.f.a" / "e s t a f a" -> estafa
    for m in _DESEP_RE.finditer(norm):
        unido = re.sub(r"[^a-z0-9]", "", m.group(0))
        if len(unido) >= 3:
            out.append(unido)
    # chars repetidos: holaaaa -> hola (solo rachas de 3+, respeta dobles legítimas)
    for w in base:
        col = collapse_runs(w)
        if col != w:
            out.append(col)
    return out


def deleet(w: str) -> str | None:
    """variante sin leetspeak: '1nv13rt3' -> 'invierte'. None si no aplica."""
    if any(c.isdigit() for c in w) or any(c in "@$€" for c in w):
        d = "".join(_LEET.get(ch, ch) for ch in w)
        if d != w:
            return d
    return None


def collapse_runs(w: str) -> str:
    """colapsa rachas de 3+ caracteres iguales a 1: 'holaaaa'->'hola'."""
    return re.sub(r"(.)\1{2,}", r"\1", w)


def fnv1a(s: str) -> int:
    """FNV-1a 32 bits sobre bytes UTF-8 — idéntico en JS (con Math.imul)."""
    h = 0x811C9DC5
    for b in s.encode("utf-8"):
        h ^= b
        h = (h * 0x01000193) & 0xFFFFFFFF
    return h


def char_ngrams(text: str, n: int = 3) -> list[str]:
    out: list[str] = []
    for w in words_enhanced(text):
        variants = [w]
        d = deleet(w)
        if d:
            variants.append(d)
        for v in variants:
            s = "<" + v + ">"
            for i in range(len(s) - n + 1):
                out.append(s[i:i + n])
    return out


def word_bigrams(text: str) -> list[str]:
    """Bigramas de palabra ('no_es', 'es_estafa', 'como_uso'): capturan ORDEN y
    negación. La variante deleet solo se añade si DIFIERE de la original
    (sin bigramas duplicados que gasten el presupuesto de max_ngrams)."""
    ws = words_enhanced(text)
    out = [f"{a}_{b}" for a, b in zip(ws, ws[1:], strict=False)]
    ds = []
    cambio = False
    for w in ws:
        d = deleet(w)
        if d and d != w:
            cambio = True
        ds.append(d if d else w)
    if cambio and ds != ws:
        out += [f"{a}_{b}" for a, b in zip(ds, ds[1:], strict=False)]
    return out


class KanshiTokenizer:
    def __init__(self, vocab_size: int = 8000, max_words: int = 32,
                 max_ngrams: int = 128, ngram_buckets: int = 3072):
        self.vocab_size = int(vocab_size)
        self.max_words = int(max_words)
        self.max_ngrams = int(max_ngrams)
        self.ngram_buckets = int(ngram_buckets)
        self.word2id = {"<pad>": PAD, "<unk>": UNK, "<bos>": BOS, "<eos>": EOS}

    # ------------------------------------------------------------------ #
    def fit(self, texts: list[str]):
        freq: dict[str, int] = {}
        for t in texts:
            for w in words_enhanced(t):
                freq[w] = freq.get(w, 0) + 1
                d = deleet(w)
                if d:
                    freq[d] = freq.get(d, 0) + 1
        top = sorted(freq.items(), key=lambda kv: (-kv[1], kv[0]))
        for w, _ in top[: self.vocab_size - 4]:
            if w not in self.word2id:
                self.word2id[w] = len(self.word2id)
        return self

    def encode_words(self, text: str) -> list[int]:
        ids = [BOS]
        for w in words_enhanced(text):
            ids.append(self.word2id.get(w, UNK))
            d = deleet(w)
            if d:
                ids.append(self.word2id.get(d, UNK))
        ids.append(EOS)
        ids = ids[: self.max_words]
        ids += [PAD] * (self.max_words - len(ids))
        return ids

    def encode_ngrams(self, text: str) -> list[int]:
        feats = char_ngrams(text) + word_bigrams(text)
        ids = [1 + (fnv1a(g) % self.ngram_buckets) for g in feats]
        ids = ids[: self.max_ngrams]
        ids += [0] * (self.max_ngrams - len(ids))
        return ids

    def encode(self, text: str) -> dict:
        return {"words": self.encode_words(text), "ngrams": self.encode_ngrams(text)}

    @property
    def words_vocab_actual(self) -> int:
        return len(self.word2id)

    @property
    def ngram_vocab_actual(self) -> int:
        return self.ngram_buckets + 1  # 0 = pad

    # ------------------------------------------------------------------ #
    def save(self, path: str | Path):
        json.dump({
            "vocab": self.word2id,
            "vocab_size": self.vocab_size,
            "max_words": self.max_words,
            "max_ngrams": self.max_ngrams,
            "ngram_buckets": self.ngram_buckets,
            "spec": _SPEC,
        }, open(path, "w", encoding="utf-8"), ensure_ascii=False)

    @classmethod
    def load(cls, path: str | Path) -> "KanshiTokenizer":
        d = json.load(open(path, encoding="utf-8"))
        tok = cls(d["vocab_size"], d["max_words"], d["max_ngrams"], d["ngram_buckets"])
        tok.word2id = {str(k): int(v) for k, v in d["vocab"].items()}
        return tok


# Compatibilidad con el nombre antiguo usado por módulos previos
SimpleTokenizer = KanshiTokenizer
