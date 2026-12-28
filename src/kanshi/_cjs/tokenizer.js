/**
 * Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
 * Copyright (C) 2026 riokuroxi-svg
 * SPDX-License-Identifier: AGPL-3.0-only
 * Parte de Shin-MD. Mantener este header es obligatorio por AGPL.
 */
/**
 * Tokenizador de Kanshi — réplica EXACTA de la referencia del motor Kanshi (spec kanshi-tok-v3).
 * Si cambias uno, cambia el otro. Sin dependencias.
 *
 * Cadena anti-evasión: invisibles fuera → NFKD → sin combining → homoglifos →
 * palabras base + variantes (símbolos plegados, des-separación, chars repetidos,
 * leetspeak). Todo ADITIVO: el token original se conserva.
 */
'use strict';

const PAD = 0, UNK = 1, BOS = 2, EOS = 3;
const WORD_RE = /[a-z0-9]+/g;
const LEET = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', '$': 's', '€': 'e' };
const INVIS_RE = /[\u200b-\u200f\u2060\ufeff\u00ad\ufe00-\ufe0f\u{e0000}-\u{e007f}]/gu;
const HOMOGLYPHS = {
  'а': 'a', 'е': 'e', 'о': 'o', 'р': 'p', 'с': 'c', 'х': 'x', 'і': 'i',
  'ј': 'j', 'ѕ': 's', 'у': 'y', 'к': 'k', 'м': 'm', 'н': 'h', 'т': 't',
  'в': 'b', 'г': 'r', 'α': 'a', 'ο': 'o', 'ι': 'i', 'ρ': 'p', 'ν': 'v', 'υ': 'u',
  'η': 'n', 'κ': 'k', 'τ': 't',
};
const DESEP_RE = /(?<![a-z0-9])(?:[a-z][\s.\-_*+]+){2,}[a-z](?![a-z0-9])/g;

function stripInvisibles(text) { return text.replace(INVIS_RE, ''); }

function normalize(text) {
  let t = stripInvisibles(String(text)).toLowerCase().trim();
  t = t.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
  let out = '';
  for (const ch of t) out += (HOMOGLYPHS[ch] !== undefined ? HOMOGLYPHS[ch] : ch);
  return out;
}

function symbolFold(t) {
  let out = '';
  for (const ch of t) out += ('@$€'.includes(ch) && LEET[ch] ? LEET[ch] : ch);
  return out;
}

function findWords(t) { const m = t.match(WORD_RE); return m ? m : []; }

function words(text) { return findWords(normalize(text)); }

function collapseRuns(w) { return w.replace(/(.)\1{2,}/g, '$1'); }

function wordsEnhanced(text) {
  const norm = normalize(text);
  const base = findWords(norm);
  const out = base.slice();
  const folded = findWords(symbolFold(norm));
  if (folded.join('\u0000') !== base.join('\u0000')) out.push(...folded);
  // des-separación: "e.s.t.a.f.a" / "e s t a f a" -> estafa
  const desep = norm.match(DESEP_RE) || [];
  for (const seq of desep) {
    const unido = seq.replace(/[^a-z0-9]/g, '');
    if (unido.length >= 3) out.push(unido);
  }
  for (const w of base) {
    const col = collapseRuns(w);
    if (col !== w) out.push(col);
  }
  return out;
}

function deleet(w) {
  if (/[0-9]/.test(w) || /[@$€]/.test(w)) {
    let d = '';
    for (const ch of w) d += (LEET[ch] !== undefined ? LEET[ch] : ch);
    if (d !== w) return d;
  }
  return null;
}

// FNV-1a 32 bits sobre bytes UTF-8 — idéntico a Python.
// OJO: la multiplicación DEBE ser Math.imul (32 bits reales): con `*` normal el
// producto supera 2^53 y se pierde precisión (divergía de Python).
const _enc = new TextEncoder();
function fnv1a(s) {
  const bytes = _enc.encode(s);
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i];
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

function charNgrams(text, n = 3) {
  const out = [];
  for (const w of wordsEnhanced(text)) {
    const variants = [w];
    const d = deleet(w);
    if (d) variants.push(d);
    for (const v of variants) {
      const s = '<' + v + '>';
      for (let i = 0; i <= s.length - n; i++) out.push(s.slice(i, i + n));
    }
  }
  return out;
}

function wordBigrams(text) {
  const ws = wordsEnhanced(text);
  const out = [];
  for (let i = 0; i + 1 < ws.length; i++) out.push(ws[i] + '_' + ws[i + 1]);
  const ds = [];
  let cambio = false;
  for (const w of ws) {
    const d = deleet(w);
    if (d && d !== w) cambio = true;
    ds.push(d ? d : w);
  }
  if (cambio && ds.join('\u0000') !== ws.join('\u0000')) {
    for (let i = 0; i + 1 < ds.length; i++) out.push(ds[i] + '_' + ds[i + 1]);
  }
  return out;
}

class KanshiTokenizer {
  constructor(vocabData) {
    this.word2id = vocabData.vocab;
    this.maxWords = vocabData.max_words;
    this.maxNgrams = vocabData.max_ngrams;
    this.ngramBuckets = vocabData.ngram_buckets;
  }

  encodeWords(text) {
    const ids = [BOS];
    for (const w of wordsEnhanced(text)) {
      ids.push(this.word2id[w] !== undefined ? this.word2id[w] : UNK);
      const d = deleet(w);
      if (d) ids.push(this.word2id[d] !== undefined ? this.word2id[d] : UNK);
    }
    ids.push(EOS);
    ids.length = Math.min(ids.length, this.maxWords);
    while (ids.length < this.maxWords) ids.push(PAD);
    return ids;
  }

  encodeNgrams(text) {
    let feats = charNgrams(text).concat(wordBigrams(text));
    let ids = feats.map(g => 1 + (fnv1a(g) % this.ngramBuckets));
    ids.length = Math.min(ids.length, this.maxNgrams);
    while (ids.length < this.maxNgrams) ids.push(0);
    return ids;
  }
}

module.exports = {
  KanshiTokenizer, normalize, words, wordsEnhanced, deleet, collapseRuns,
  fnv1a, charNgrams, wordBigrams, stripInvisibles, PAD, UNK, BOS, EOS,
};
