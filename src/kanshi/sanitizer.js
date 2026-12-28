/**
 * Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
 * Kanshi 監視 — wrapper ESM del módulo sanitizer (CommonJS vendorizado en _cjs/).
 * Copyright (C) 2026 riokuroxi-svg
 * SPDX-License-Identifier: AGPL-3.0-only
 * Parte de Shin-MD. Mantener este header es obligatorio por AGPL.
 */
// Wrapper ESM → CJS. Shin-MD es "type":"module"; el motor Kanshi vive en
// _cjs/ (CommonJS). Carga el módulo CJS con createRequire y re-exporta.
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const cjs = require("./_cjs/sanitizer.js");
export const sanizar = cjs.sanizar;
export const expandirAcortadores = cjs.expandirAcortadores;
export const prepararEntrada = cjs.prepararEntrada;
export const MAX_LEN = cjs.MAX_LEN;
export default cjs;
