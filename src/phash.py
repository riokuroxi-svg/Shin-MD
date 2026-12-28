"""pHash perceptual — huella de imagen (DCT-II), 100% computación pura.

Huella perceptual de 64 bits: detectar imágenes casi-idénticas (re-codificación,
re-dimensionado, compresión) sin depender de bytes exactos. Útil para:
  · anti-evasión: la misma imagen de estafa re-enviada con compressão distinta.
  · dedupe de contenido: el bot no procesa dos veces la misma imagen.

La huella se calcula sobre pixeles grises (0-255) ya decodificados. La DECODIFICACIÓN
es la única parte que necesita un decoder (PIL/sharp/canvas) y se delega al
llamante: este módulo solo hace matemática pura (resize + DCT-II + mediana).

Algoritmo (DCT perceptual hash):
  1. Resize a 32×32 (vecino más cercano).
  2. DCT-II separable (tabla COS) -> 32×32 en frecuencia.
  3. Bajos 8×8 (arriba-izquierda, excluyendo nada: la mediana excluye DC).
  4. Mediana de los 64 (excluyendo DC = [0][0]).
  5. Bit = 1 si pixel > mediana.
  6. 64 bits -> hex (16 dígitos).

distancia_hamming(a, b) -> int entre 0 y 64. ≤10 => imágenes similares.
"""
from __future__ import annotations

import math

_SIZE = 32
_LOW = 8


def _cos_table(n: int) -> list[list[float]]:
    """Tabla de cosenos para DCT-II: T[k][x] = cos(pi*(2x+1)k / (2n))."""
    t = [[0.0] * n for _ in range(n)]
    for k in range(n):
        for x in range(n):
            t[k][x] = math.cos(math.pi * (2 * x + 1) * k / (2 * n))
    return t


_COS = _cos_table(_SIZE)
# Normalización: C(k) = sqrt(2/n) si k>0, sqrt(1/n) si k==0
_NORM = [math.sqrt(1.0 / _SIZE) if k == 0 else math.sqrt(2.0 / _SIZE) for k in range(_SIZE)]


def _resize_gray(pixels: list[list[float]], size: int = _SIZE) -> list[list[float]]:
    """Resize bilineal a `size`×`size` (más robusto al re-dimensionado que el
    vecino más cercano: promedia los 4 vecinos, preservando低频)."""
    h = len(pixels)
    w = len(pixels[0]) if h else 0
    out = [[0.0] * size for _ in range(size)]
    for yy in range(size):
        # fuente en coordenadas continuas [0, h-1]
        fy = (yy + 0.5) * h / size - 0.5
        y0 = int(fy)
        y0 = max(0, min(h - 2, y0))
        wy = fy - y0
        for xx in range(size):
            fx = (xx + 0.5) * w / size - 0.5
            x0 = int(fx)
            x0 = max(0, min(w - 2, x0))
            wx = fx - x0
            a = pixels[y0][x0]
            b = pixels[y0][x0 + 1]
            c = pixels[y0 + 1][x0]
            d = pixels[y0 + 1][x0 + 1]
            out[yy][xx] = (a * (1 - wx) * (1 - wy) + b * wx * (1 - wy)
                           + c * (1 - wx) * wy + d * wx * wy)
    return out


def _dct2(block: list[list[float]]) -> list[list[float]]:
    """DCT-II separable sobre una matriz n×n usando la tabla COS."""
    n = len(block)
    # pasada por filas
    tmp = [[0.0] * n for _ in range(n)]
    for y in range(n):
        for k in range(n):
            s = 0.0
            row = block[y]
            for x in range(n):
                s += row[x] * _COS[k][x]
            tmp[y][k] = s * _NORM[k]
    # pasada por columnas
    out = [[0.0] * n for _ in range(n)]
    for x in range(n):
        for k in range(n):
            s = 0.0
            for y in range(n):
                s += tmp[y][x] * _COS[k][y]
            out[k][x] = s * _NORM[k]
    return out


def phash_gray(pixels: list[list[float]], size: int = _SIZE) -> str:
    """Calcula la huella perceptual (hex, 64 bits) de una imagen gris.

    `pixels`: matriz 2D de luminancias 0-255 (puede ser de cualquier tamaño;
    se redimensiona a `size`×`size` internamente). Devuelve hex de 16 dígitos.
    """
    if not pixels or not pixels[0]:
        return "0000000000000000"
    resized = _resize_gray(pixels, size)
    freq = _dct2(resized)
    # bajos 8×8
    low = [freq[y][x] for y in range(_LOW) for x in range(_LOW)]
    rest = low[1:]   # DC (low[0]) se excluye de la mediana
    med = _median(rest) if rest else 0.0
    bits = 0
    for i, v in enumerate(low):
        if v > med:
            bits |= (1 << (63 - i))
    return f"{bits:016x}"


def _median(values: list[float]) -> float:
    s = sorted(values)
    n = len(s)
    if n == 0:
        return 0.0
    mid = n // 2
    return s[mid] if n % 2 else (s[mid - 1] + s[mid]) / 2.0


def distancia_hamming(a: str, b: str) -> int:
    """Distancia de Hamming entre dos huellas hex (0-64)."""
    ba = int(a, 16)
    bb = int(b, 16)
    return bin(ba ^ bb).count("1")


def similares(a: str, b: str, umbral: int = 10) -> bool:
    """True si las huellas están dentro del umbral de Hamming (similares)."""
    return distancia_hamming(a, b) <= umbral
