/**
 * Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
 * Copyright (C) 2026 riokuroxi-svg
 * SPDX-License-Identifier: AGPL-3.0-only
 * Parte de Shin-MD. Mantener este header es obligatorio por AGPL.
 */
/**
 * Kanshi Runtime NATIVO para Node (núcleo de Shin-MD).
 *
 * Sin keys, sin red, sin servicios externos. Dos backends con el MISMO resultado:
 *   1. onnxruntime-node (si el binario carga: x64 y arm64 con prebuilt)
 *   2. JS puro sobre kanshi.weights.json (fallback universal: Termux sin binarios)
 *
 * Salida estilo Laya idéntica al runtime de Python:
 *   { answers: { tarea: { prob, yes, prediction_set, abstain, unbound, route, route_reason } } }
 *
 * Kanshi NUNCA habla con usuarios: este módulo solo devuelve decisiones.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { KanshiTokenizer, words, deleet, charNgrams, fnv1a } = require('./tokenizer');
const { extract: extractSignals } = require('./signals');
const { decideTask, sigmoid } = require('./decision');
const { ContextTracker, aplicarSeveridad } = require('./context');
const { prepararEntrada } = require('./sanitizer');

const FIT_BUCKETS = 512;
const MAX_TEXTO = 4096;  // tope anti-DoS: idéntico a la referencia del motor Kanshi (paridad)

/** Réplica EXACTA de fit.fit_vector() de Python: bolsa hasheada firmada (512)
 *  + señales (23) + pooled (103). Si cambias uno, cambia el otro. */
function fitVector(text, pooled) {
  const v = new Array(FIT_BUCKETS).fill(0);
  const toks = [];
  for (const w of words(text)) {
    toks.push('w:' + w);
    const d = deleet(w);
    if (d) toks.push('w:' + d);
  }
  for (const g of charNgrams(text)) toks.push('g:' + g);
  for (const t of toks) {
    const h = fnv1a(t);
    v[h % FIT_BUCKETS] += ((h >>> 15) & 1) ? 1 : -1;
  }
  let n = Math.sqrt(v.reduce((s, x) => s + x * x, 0));
  if (n > 0) for (let i = 0; i < v.length; i++) v[i] /= n;
  const sig = extractSignals(text);
  return v.concat(sig, pooled);
}

// ---------------------------------------------------------------------------
// Backend JS puro: forward pass idéntico al grafo ONNX
// ---------------------------------------------------------------------------
class PureJSBackend {
  constructor(weights) {
    this.Ew = weights.Ew; this.Eg = weights.Eg;
    this.W1 = weights.W1; this.b1 = weights.b1;
    this.W2 = weights.W2; this.b2 = weights.b2;
    this.dw = weights.dims[5]; this.dg = weights.dims[6];
    this.nSignals = weights.dims[4];
    this.backend = 'pure-js';
  }

  _pool(table, ids, dim) {
    const out = new Array(dim).fill(0);
    let count = 0;
    for (const id of ids) {
      if (id === 0) continue;
      count++;
      const row = table[id];
      for (let j = 0; j < dim; j++) out[j] += row[j];
    }
    if (count > 0) for (let j = 0; j < dim; j++) out[j] /= count;
    return out;
  }

  run(words, ngrams, signals) {
    const pw = this._pool(this.Ew, words, this.dw);
    const pg = this._pool(this.Eg, ngrams, this.dg);
    const pooled = pw.concat(pg, signals);
    const D = pooled.length, H = this.b1.length, T = this.b2.length;
    const h = new Array(H);
    for (let j = 0; j < H; j++) {
      let s = this.b1[j];
      for (let i = 0; i < D; i++) s += pooled[i] * this.W1[i][j];
      h[j] = Math.tanh(s);
    }
    const probs = new Array(T);
    for (let t = 0; t < T; t++) {
      let s = this.b2[t];
      for (let j = 0; j < H; j++) s += h[j] * this.W2[j][t];
      probs[t] = sigmoid(s);
    }
    return { probs, pooled };
  }
}

// ---------------------------------------------------------------------------
// Backend onnxruntime-node (mismo grafo cuantizado INT8 que Python)
// ---------------------------------------------------------------------------
class OrtBackend {
  constructor(ort, session, dims) {
    this.ort = ort; this.session = session; this.dims = dims;
    this.backend = 'onnxruntime-node';
  }
  async run(words, ngrams, signals) {
    const ort = this.ort;
    const feeds = {
      words: new ort.Tensor('int64', BigInt64Array.from(words.map(BigInt)), [1, words.length]),
      ngrams: new ort.Tensor('int64', BigInt64Array.from(ngrams.map(BigInt)), [1, ngrams.length]),
      signals: new ort.Tensor('float32', Float32Array.from(signals), [1, signals.length]),
    };
    const out = await this.session.run(feeds);
    return {
      probs: Array.from(out.probs.data),
      pooled: Array.from(out.pooled.data),
    };
  }
}

// ---------------------------------------------------------------------------
// KanshiRuntime
// ---------------------------------------------------------------------------
class KanshiRuntime {
  constructor(modelsDir, opts = {}) {
    // carga PEREZOSA y tolerante: si los modelos faltan o están corruptos, el
    // constructor NO revienta; init() informa del fallo y Kanshi se degrada.
    this.dir = modelsDir;
    this.opts = opts;
    this.meta = null;
    this.tok = null;
    this.taskOrder = [];
    this.decision = {};
    this.ood = { centroid: [], dist_threshold: Infinity };
    this.thresholds = {};
    this.blocking = {};
    this.backendImpl = null;
    this.questions = {};
    this.errorCarga = null;
    this.disponible = false;
    // memoria de contexto por remitente (freno inocencia + anti-raid)
    this.contexto = new ContextTracker();
  }

  /** sha256 de un archivo en streaming (para verificar integridad). */
  _sha256(buf) { return crypto.createHash("sha256").update(buf).digest("hex"); }

  _verificarManifiesto() {
    // integridad ANTES de cargar: si meta.json tiene files_sha256, verificar que
    // cada archivo coincida. Si falla, NO se carga (evitamos un modelo dañado).
    const manifest = this.meta?.files_sha256;
    if (!manifest) return; // manifiesto opcional (compatibilidad hacia atrás)
    for (const [rel, sha] of Object.entries(manifest)) {
      const fpath = path.join(this.dir, rel);
      if (!fs.existsSync(fpath)) {
        throw new Error("manifiesto: archivo ausente " + rel);
      }
      const h = this._sha256(fs.readFileSync(fpath));
      if (h !== sha) {
        throw new Error("manifiesto: SHA-256 distinto en " + rel);
      }
    }
  }

  _cargar() {
    this.meta = JSON.parse(fs.readFileSync(path.join(this.dir, 'meta.json'), 'utf8'));
    this.tok = new KanshiTokenizer(JSON.parse(fs.readFileSync(path.join(this.dir, 'tokenizer.json'), 'utf8')));
    this.taskOrder = this.meta.task_order;
    this.decision = this.meta.decision;
    this.ood = this.meta.ood;
    this.thresholds = this.meta.thresholds;
    this.blocking = this.meta.blocking;
    const qpath = path.join(this.dir, 'questions.json');
    this.questions = fs.existsSync(qpath) ? JSON.parse(fs.readFileSync(qpath, 'utf8')) : {};
  }

  async init() {
    if (this.disponible) return this;
    try {
      this._cargar();
      this._verificarManifiesto();
    } catch (e) {
      this.errorCarga = e.message;
      // constructor NO revienta: decide() degrada a ruta revisión
      return this;
    }
    // intento 1: onnxruntime-node
    if (!this.opts.pureJsOnly) {
      try {
        const ort = require('onnxruntime-node');
        const session = await ort.InferenceSession.create(path.join(this.dir, 'kanshi.quant.onnx'));
        this.backendImpl = new OrtBackend(ort, session, this.meta.tokenizer);
        // warmup: una pasada por el backend para detectar fallos en carga (lazy)
        this.backendImpl.run([], [], extractSignals("warmup"));
        this.disponible = true;
        return this;
      } catch { /* sin binario: cae al JS puro */ }
    }
    // intento 2: JS puro (funciona en cualquier parte, incluido Termux)
    const weights = JSON.parse(fs.readFileSync(path.join(this.dir, 'kanshi.weights.json'), 'utf8'));
    this.backendImpl = new PureJSBackend(weights);
    this.disponible = true;
    return this;
  }

  _unbound(pooled) {
    const mu = this.ood.centroid;
    let d = 0;
    for (let i = 0; i < pooled.length; i++) { const x = pooled[i] - mu[i]; d += x * x; }
    d = Math.sqrt(d);
    return { unbound: d > Number(this.ood.dist_threshold), distance: Math.round(d * 1000) / 1000 };
  }

  _fitHead(q, text, pooled) {
    const feat = fitVector(text, pooled);
    let s = Number(q.b);
    for (let i = 0; i < feat.length; i++) s += feat[i] * q.w[i];
    return sigmoid(s);
  }

  async decide(text, question = null, remitente = null) {
    if (!this.disponible) await this.init();
    if (!this.disponible || !this.backendImpl) {
      // modo degradado: nunca tumba el bot; envía todo a revisión
      const answers = {};
      for (const tid of this.taskOrder) {
        answers[tid] = { prob: 0.5, prediction_set: ["sí", "no"], abstain: true,
                         route: "review", route_reason: "modelos no disponibles",
                         yes: false, no: false, label: null };
      }
      return { answers, unbound: { unbound: true, distance: null },
               backend: "none", degraded: true, error: this.errorCarga };
    }
    // tope de entrada ANTES de toda regex/tokenización (OWASP anti-ReDoS)
    text = prepararEntrada(String(text ?? ''), MAX_TEXTO);
    const words = this.tok.encodeWords(text);
    const ngrams = this.tok.encodeNgrams(text);
    const signals = extractSignals(text);
    const { probs, pooled } = await this.backendImpl.run(words, ngrams, signals);
    const { unbound, distance } = this._unbound(pooled);
    const answers = {};
    this.taskOrder.forEach((tid, i) => {
      if (question && question !== tid) return;
      answers[tid] = decideTask(tid, probs[i], unbound, this.decision[tid]);
    });
    for (const [qid, q] of Object.entries(this.questions)) {
      if (question && question !== qid) continue;
      const raw = this._fitHead(q, text, pooled);
      const ans = decideTask(qid, raw, unbound, q.decision);
      ans.fitted = true;
      answers[qid] = ans;
    }
    const result = { answers, unbound, ood_distance: distance, backend: this.backendImpl.backend };
    // post-proceso de contexto: freno inocencia + anti-raid (solo 'auto'->'review')
    if (remitente) {
      const strikes = this.contexto.strikes.get(String(remitente)) || 0;
      this.contexto.registrarMensaje(remitente, null, strikes);
      const ctx = this.contexto.contexto(remitente);
      return aplicarSeveridad(result, ctx, (this.meta && this.meta.action_policy) || {});
    }
    return result;
  }

  /** Registra un evento de contexto para un remitente (sin decidir). */
  registrarContexto(remitente, strikesPrevios = 0) {
    this.contexto.registrarMensaje(remitente, null, strikesPrevios);
  }

  /** Contexto observado de un remitente (para inspección). */
  contextoRemitente(remitente) { return this.contexto.contexto(remitente); }

  /** Actualiza el conteo de strikes de un remitente en la memoria de contexto. */
  registrarStrikeContexto(remitente, delta = 1) {
    this.contexto.registrarStrike(remitente, delta);
  }

  /** Versión del modelo cargado (linaje para bitácora y clave de caché). */
  get modeloVersion() { return this.meta?.version ?? null; }

  /** Atajo para el núcleo: ¿alguna tarea blocking con ruta auto supera su umbral?
   *  Devuelve la tarea que acciona (borrar+strike SILENCIOSO) o null. */
  async shouldBlock(text) {
    const out = await this.decide(text);
    for (const tid of this.taskOrder) {
      const ans = out.answers[tid];
      const thr = Number(this.thresholds[tid] || 0.6);
      if (this.blocking[tid] && ans.route === 'auto' && ans.yes && ans.prob >= thr) {
        return { task: tid, ...ans };
      }
    }
    return null;
  }
}

module.exports = { KanshiRuntime, PureJSBackend };
