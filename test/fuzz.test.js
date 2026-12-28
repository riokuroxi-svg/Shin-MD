/**
 * Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
 * Fuzzer determinista con propiedades: miles de entradas hostiles/al azar
 * contra tokenizador, señales y motor. Busca crashes y violaciones de
 * propiedades (invariancia, rangos, tope). Semilla fija = reproducible.
 * Copyright (C) 2026 riokuroxi-svg
 * SPDX-License-Identifier: AGPL-3.0-only
 * Parte de Shin-MD. Mantener este header es obligatorio por AGPL.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { KanshiTokenizer, normalize } = require("../src/kanshi/tokenizer.js");
const { extract } = require("../src/kanshi/signals.js");
const { KanshiRuntime } = require("../src/kanshi/runtime.js");

const MODELOS = process.env.KANSHI_MODELOS
  || path.join(import.meta.dirname, "..", "data", "kanshi", "modelos");

// PRNG determinista (mulberry32): misma semilla → misma serie, siempre
function prng(semilla) {
  let a = semilla >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const INVISIBLES = ["\u200b", "\u200c", "\u200d", "\u2060", "\ufeff", "\u00ad"];
const RANGOS = [[0x20, 0x7e], [0x00a0, 0x024f], [0x0370, 0x03ff], [0x0400, 0x04ff],
                [0x1f300, 0x1faff], [0x3040, 0x30ff], [0x0600, 0x06ff], [0x4e00, 0x4eff]];

function textoAleatorio(rnd) {
  const n = Math.floor(rnd() * 300);
  let s = "";
  for (let i = 0; i < n; i++) {
    if (rnd() < 0.06) { s += INVISIBLES[Math.floor(rnd() * INVISIBLES.length)]; continue; }
    const [lo, hi] = RANGOS[Math.floor(rnd() * RANGOS.length)];
    s += String.fromCodePoint(lo + Math.floor(rnd() * (hi - lo + 1)));
  }
  return s;
}

const N = 2000;

test("fuzz tokenizador+señales: 2000 entradas hostiles, cero crashes, rangos válidos", () => {
  const tok = new KanshiTokenizer(JSON.parse(fs.readFileSync(path.join(MODELOS, "tokenizer.json"), "utf8")));
  const rnd = prng(0x4B414E53);   // semilla fija ("KANS")
  for (let i = 0; i < N; i++) {
    const t = textoAleatorio(rnd);
    const w = tok.encodeWords(t);
    const g = tok.encodeNgrams(t);
    const s = extract(t);
    assert.equal(w.length, 32, "words siempre 32");
    assert.equal(g.length, 128, "ngrams siempre 128");
    assert.equal(s.length, 23, "señales siempre 23");
    for (const x of s) assert.ok(Number.isFinite(x) && x >= 0 && x <= 1, `señal fuera de rango: ${x}`);
  }
});

test("propiedad: normalize es invariante a caracteres invisibles intercalados", () => {
  const rnd = prng(0xC0FFEE);
  const base = ["inversion segura que da dinero", "hola grupo como estan todos",
                "ENTERA AL CANAL t.me algo", "buenas tardes", "ваs привет καλημέρα"];
  for (let i = 0; i < 200; i++) {
    const t = base[i % base.length] + textoAleatorio(rnd).replace(/\s+/g, " ");
    const limpio = normalize(t);
    // intercala invisibles entre cada carácter
    let conInv = "";
    for (const ch of t) conInv += ch + INVISIBLES[i % INVISIBLES.length];
    assert.equal(normalize(conInv), limpio, "los invisibles jamás cambian la normalización");
  }
});

test("fuzz motor: 500 textos hostiles, probs válidas y tope de entrada respetado", async () => {
  const rt = new KanshiRuntime(MODELOS);
  await rt.init();
  const rnd = prng(0xBEEF);
  for (let i = 0; i < 500; i++) {
    const t = textoAleatorio(rnd);
    const out = await rt.decide(t);
    for (const [tid, a] of Object.entries(out.answers)) {
      assert.ok(a.prob >= 0 && a.prob <= 1, `${tid}: prob fuera de [0,1]`);
      assert.ok(["auto", "review"].includes(a.route), `${tid}: ruta válida`);
    }
  }
  // propiedad del tope: un texto >4096 decide IGUAL que su prefijo de 4096
  const largo = "gana dinero facil ".repeat(400);   // 7200 chars
  const prefijo = largo.slice(0, 4096);
  const a = await rt.decide(largo);
  const b = await rt.decide(prefijo);
  for (const tid of Object.keys(a.answers)) {
    assert.equal(a.answers[tid].prob, b.answers[tid].prob, "el tope hace equivalente al texto largo");
  }
});
