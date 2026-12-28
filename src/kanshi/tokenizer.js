/**
 * Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
 * Kanshi 監視 — wrapper ESM del módulo tokenizer (CommonJS vendorizado en _cjs/).
 * Copyright (C) 2026 riokuroxi-svg
 * SPDX-License-Identifier: AGPL-3.0-only
 * Parte de Shin-MD. Mantener este header es obligatorio por AGPL.
 */
// Wrapper ESM → CJS. Shin-MD es "type":"module"; el motor Kanshi vive en
// _cjs/ (CommonJS). Carga el módulo CJS con createRequire y re-exporta.
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const cjs = require("./_cjs/tokenizer.js");
export const KanshiTokenizer = cjs.KanshiTokenizer;
export const normalize = cjs.normalize;
export const words = cjs.words;
export const wordsEnhanced = cjs.wordsEnhanced;
export const deleet = cjs.deleet;
export const collapseRuns = cjs.collapseRuns;
export const fnv1a = cjs.fnv1a;
export const charNgrams = cjs.charNgrams;
export const wordBigrams = cjs.wordBigrams;
export const stripInvisibles = cjs.stripInvisibles;
export const PAD = cjs.PAD;
export const UNK = cjs.UNK;
export const BOS = cjs.BOS;
export const EOS = cjs.EOS;
export default cjs;
