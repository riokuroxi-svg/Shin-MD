"""Sanitizador de entrada + expansión de acortadores — computación pura.

Capa de PRE-PROCESO de entrada, antes de tokenizar/extraer señales. Dos
funciones complementarias, sin deps:

  · sanizar(texto): limpieza de SEGURIDAD — control chars, bytes nulos,
    invisibles, whitespace excesivo y tope de longitud (anti-DoS). Protege al
    motor de entradas hostiles sin alterar el significado.

  · expandir_acortadores(texto): expansión de acortadores y shorthand comunes
    (tlm→telegram, wpp→whatsapp, btc→bitcoin, xq→porque...) para que el brain
    detecte patrones de estafa escritos en forma abreviada. Es ADITIVA a la
    anti-evasión del tokenizer (leet, des-separación, homoglifos): cubre
    acortadores que esos mecanismos no resuelven.

  · preparar_entrada(texto): sanizar + expandir (flujo típico de entrada).

La expansión respeta bordes de palabra (solo abreviaciones completas) y solo
expande acortadores de 2+ caracteres, para no degradar letras sueltas.
"""
from __future__ import annotations

import re
import unicodedata

MAX_LEN = 4000   # tope anti-DoS (la runtime también corta, esta es defensa en profundidad)

# Control chars + invisibles a eliminar (se preservan espacio/tab/newline normalizados)
_CONTROL_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f‍⁠﻿]")
_WS_RE = re.compile(r"[ \t\r\f\v]+")
_MULTI_NL_RE = re.compile(r"\n{3,}")

# Acortadores / shorthand (español + estafa). Solo se expanden si coinciden
# como palabra completa (bordes \b). Ord alfabético para estabilidad.
_ACORTADOS: dict[str, str] = {
    "tlm": "telegram", "tlg": "telegram", "tlgrm": "telegram",
    "wpp": "whatsapp", "wapp": "whatsapp", "wa": "whatsapp",
    "whats": "whatsapp", "wats": "whatsapp",
    "btc": "bitcoin", "btct": "bitcoin",
    "usd": "dolares", "dlr": "dolares", "usdt": "dolares",
    "dm": "directo", "mp": "mercadopago", "mpp": "mercadopago",
    "grp": "grupo", "grupo": "grupo",
    "xq": "porque", "pq": "porque", "xke": "que", "k": "que",
    "st": "esta", "nt": "nota", "rec": "recibe", "sig": "sigue",
    "bn": "buen", "bns": "buenos", "tb": "tambien", "tbk": "tambien",
    "dng": "dinero", "gto": "geto", "inv": "inversion", "invs": "inversion",
    "sigfn": "sigue", "cta": "cuenta",
}

# Patrón: palabra completa (letras/números) para sustituir con \b
_ACORTADO_RE = re.compile(
    r"\b(" + "|".join(sorted(_ACORTADOS.keys(), key=len, reverse=True)) + r")\b",
    re.IGNORECASE,
)


def sanizar(texto: str, max_len: int = MAX_LEN) -> str:
    """Limpieza de seguridad: control chars, invisibles, whitespace, tope."""
    text = str(texto)
    # NFKD primero para desenvolver algunos invisibles compuestos
    text = unicodedata.normalize("NFKD", text)
    text = _CONTROL_RE.sub("", text)
    text = _WS_RE.sub(" ", text)
    text = _MULTI_NL_RE.sub("\n\n", text)
    text = text.strip()
    if max_len and len(text) > max_len:
        text = text[:max_len]
    return text


def expandir_acortadores(texto: str) -> str:
    """Expande acortadores/shorthand a su forma completa (bordes de palabra)."""
    return _ACORTADO_RE.sub(
        lambda m: _ACORTADOS[m.group(1).lower()], texto)


def preparar_entrada(texto: str, max_len: int = MAX_LEN) -> str:
    """Flujo típico de entrada: sanizar + expandir acortadores."""
    return expandir_acortadores(sanizar(texto, max_len))
