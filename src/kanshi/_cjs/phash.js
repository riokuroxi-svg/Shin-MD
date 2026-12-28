/**
 * Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
 * Copyright (C) 2026 riokuroxi-svg
 * SPDX-License-Identifier: AGPL-3.0-only
 * Parte de Shin-MD. Mantener este header es obligatorio por AGPL.
 */
/**
 * pHash perceptual — huella de imagen (DCT-II), 100% computación pura.
 * Port JS de la referencia del motor Kanshi. Detecta imágenes casi-idénticas (re-codificación,
 * re-dimensionado, compresión) sin depender de bytes exactos.
 *
 * La huella se calcula sobre pixeles grises (0-255) ya decodificados; la
 * decodificación (sharp/canvas) se delega al llamante. Este módulo solo hace
 * matemática pura (resize + DCT-II + mediana).
 *
 * distanciaHamming(a, b) -> 0..64. similares(a, b, umbral=10).
 */
'use strict';

const SIZE = 32;
const LOW = 8;

// tabla COS para DCT-II: T[k][x] = cos(pi*(2x+1)k/(2n))
const COS = Array.from({ length: SIZE }, (_, k) =>
  Array.from({ length: SIZE }, (_, x) => Math.cos((Math.PI * (2 * x + 1) * k) / (2 * SIZE))));
// normalización: sqrt(1/n) si k==0, sqrt(2/n) si k>0
const NORM = Array.from({ length: SIZE }, (_, k) =>
  Math.sqrt(k === 0 ? 1 / SIZE : 2 / SIZE));

function resizeGray(pixels, size = SIZE) {
  const h = pixels.length;
  const w = pixels[0] ? pixels[0].length : 0;
  const out = Array.from({ length: size }, () => new Array(size).fill(0));
  for (let yy = 0; yy < size; yy++) {
    const fy = ((yy + 0.5) * h) / size - 0.5;
    let y0 = Math.floor(fy);
    y0 = Math.max(0, Math.min(h - 2, y0));
    const wy = fy - y0;
    for (let xx = 0; xx < size; xx++) {
      const fx = ((xx + 0.5) * w) / size - 0.5;
      let x0 = Math.floor(fx);
      x0 = Math.max(0, Math.min(w - 2, x0));
      const wx = fx - x0;
      const a = pixels[y0][x0];
      const b = pixels[y0][x0 + 1];
      const c = pixels[y0 + 1][x0];
      const d = pixels[y0 + 1][x0 + 1];
      out[yy][xx] = a * (1 - wx) * (1 - wy) + b * wx * (1 - wy)
                  + c * (1 - wx) * wy + d * wx * wy;
    }
  }
  return out;
}

function dct2(block) {
  const n = block.length;
  const tmp = Array.from({ length: n }, () => new Array(n).fill(0));
  // pasada por filas
  for (let y = 0; y < n; y++) {
    const row = block[y];
    for (let k = 0; k < n; k++) {
      let s = 0;
      for (let x = 0; x < n; x++) s += row[x] * COS[k][x];
      tmp[y][k] = s * NORM[k];
    }
  }
  // pasada por columnas
  const out = Array.from({ length: n }, () => new Array(n).fill(0));
  for (let x = 0; x < n; x++) {
    for (let k = 0; k < n; k++) {
      let s = 0;
      for (let y = 0; y < n; y++) s += tmp[y][x] * COS[k][y];
      out[k][x] = s * NORM[k];
    }
  }
  return out;
}

function median(values) {
  const s = [...values].sort((a, b) => a - b);
  const n = s.length;
  if (n === 0) return 0;
  const mid = Math.floor(n / 2);
  return n % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function phashGray(pixels, size = SIZE) {
  if (!pixels || !pixels.length || !pixels[0] || !pixels[0].length) return '0000000000000000';
  const resized = resizeGray(pixels, size);
  const freq = dct2(resized);
  const low = [];
  for (let y = 0; y < LOW; y++) for (let x = 0; x < LOW; x++) low.push(freq[y][x]);
  const med = median(low.slice(1));
  // BigInt: los bitwise de JS son 32-bit, no representan 64 bits
  let bits = 0n;
  for (let i = 0; i < low.length; i++) {
    if (low[i] > med) bits |= (1n << BigInt(63 - i));
  }
  return bits.toString(16).padStart(16, '0');
}

function distanciaHamming(a, b) {
  const ba = BigInt('0x' + a);
  const bb = BigInt('0x' + b);
  let d = 0;
  let x = ba ^ bb;
  while (x) { d += Number(x & 1n); x >>= 1n; }
  return d;
}

function similares(a, b, umbral = 10) {
  return distanciaHamming(a, b) <= umbral;
}

module.exports = { phashGray, distanciaHamming, similares, SIZE, LOW };
