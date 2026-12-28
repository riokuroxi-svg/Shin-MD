/**
 * Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
 * Kanshi 監視 — wrapper ESM del módulo phash (CommonJS vendorizado en _cjs/).
 * Copyright (C) 2026 riokuroxi-svg
 * SPDX-License-Identifier: AGPL-3.0-only
 * Parte de Shin-MD. Mantener este header es obligatorio por AGPL.
 */
// Wrapper ESM → CJS. Shin-MD es "type":"module"; el motor Kanshi vive en
// _cjs/ (CommonJS). Carga el módulo CJS con createRequire y re-exporta.
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const cjs = require("./_cjs/phash.js");
export const phashGray = cjs.phashGray;
export const distanciaHamming = cjs.distanciaHamming;
export const similares = cjs.similares;
export const SIZE = cjs.SIZE;
export const LOW = cjs.LOW;
export default cjs;
