/**
 * Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
 * Copyright (C) 2026 riokuroxi-svg
 * SPDX-License-Identifier: AGPL-3.0-only
 * Parte de Shin-MD. Mantener este header es obligatorio por AGPL.
 */
/**
 * Kanshi — contexto y severidad (port JS de la referencia del motor Kanshi).
 *
 * POST-PROCESO, no toca el encoder. Añade conciencia de contexto sobre la
 * decisión ya calibrada, sin reentrenar ni romper el ONNX:
 *
 *   · MEMORIA DE CONTEXTO por remitente (ventana temporal + velocidad).
 *   · ANTIRRAID: velocidad extrema de mensajes -> review.
 *   · FRENO DE INOCIENCIA: remitente conocido con probabilidad marginal ->
 *     route auto -> review (nunca la inversa: solo añade prudencia).
 *
 * Todo computación pura, sin deps. El contrato de salida es idéntico al de
 * Python; solo puede tornar 'auto' -> 'review'.
 */
'use strict';

const DEFAULT_WINDOW = 5;
const DEFAULT_WINDOW_SECONDS = 120;
const DEFAULT_VELOCITY_REVIEW = 8.0;
const DEFAULT_KNOWN_MARGIN = 0.10;
const DEFAULT_VELOCITY_STRONG = 20.0;

class ContextTracker {
  constructor(window = DEFAULT_WINDOW, windowSeconds = DEFAULT_WINDOW_SECONDS,
              maxUsers = 5000) {
    this.window = Math.max(1, Math.floor(window));
    this.windowSeconds = Number(windowSeconds);
    this.maxUsers = Math.floor(maxUsers);
    // tope GENEROSO (no window): la velocidad se mide sobre la ventana temporal
    this.memMaxlen = Math.max(this.window, 1000);
    this.msgs = new Map();        // remitente -> [timestamps]
    this.firstSeen = new Map();
    this.lastSeen = new Map();
    this.strikes = new Map();
    this.count = new Map();
  }

  _evict(now) {
    if (this.lastSeen.size <= this.maxUsers) return;
    for (const [u, t] of this.lastSeen) {
      if (now - t > 86400) {
        for (const m of [this.msgs, this.firstSeen, this.lastSeen, this.strikes, this.count]) m.delete(u);
      }
    }
  }

  registrarMensaje(remitente, ts = null, strikesPrevios = 0) {
    const now = ts === null || ts === undefined ? Date.now() : Number(ts);
    const r = String(remitente);
    let arr = this.msgs.get(r);
    if (!arr) { arr = []; this.msgs.set(r, arr); }
    arr.push(now);
    if (arr.length > this.memMaxlen) arr.splice(0, arr.length - this.memMaxlen);
    this.count.set(r, (this.count.get(r) || 0) + 1);
    if (!this.firstSeen.has(r)) this.firstSeen.set(r, now);
    this.lastSeen.set(r, now);
    if (!this.strikes.has(r)) this.strikes.set(r, Number(strikesPrevios) || 0);
    this._evict(now);
  }

  registrarStrike(remitente, delta = 1) {
    const r = String(remitente);
    this.strikes.set(r, (this.strikes.get(r) || 0) + (Number(delta) || 0));
  }

  contexto(remitente, now = null) {
    const t = now === null || now === undefined ? Date.now() : Number(now);
    const r = String(remitente);
    const arr = this.msgs.get(r) || [];
    const recientes = arr.filter((ts) => t - ts <= this.windowSeconds);
    const n = recientes.length;
    const velocity = this.windowSeconds > 0 ? (n / this.windowSeconds) * 60.0 : 0.0;
    const ant = t - (this.firstSeen.get(r) ?? t);
    return {
      remitente: r,
      n_recientes: n,
      velocidad_msgs_min: Math.round(velocity * 100) / 100,
      antiguedad_s: Math.round(ant * 10) / 10,
      strikes_previos: this.strikes.get(r) || 0,
      conocido: (this.count.get(r) || 0) >= 5,
    };
  }
}

/** POST-PROCESO: ajusta rutas de una decisión ya calibrada usando contexto.
 *  Solo 'auto' -> 'review'. Devuelve la decisión (con `frenado` si aplica). */
function aplicarSeveridad(decision, contexto, cfg = {}) {
  const vReview = Number(cfg.velocidad_review ?? DEFAULT_VELOCITY_REVIEW);
  const vStrong = Number(cfg.velocidad_strong ?? DEFAULT_VELOCITY_STRONG);
  const knownMargin = Number(cfg.known_margin ?? DEFAULT_KNOWN_MARGIN);
  if (!contexto) return decision;
  const velocity = Number(contexto.velocidad_msgs_min ?? 0) || 0;
  const conocido = !!contexto.conocido;
  const strikes = Number(contexto.strikes_previos ?? 0) || 0;

  if (velocity >= vStrong) {
    return frenar(decision, `velocidad extrema de mensajes (${velocity.toFixed(0)} msgs/min ≥ ${vStrong.toFixed(0)}): posible ataque coordinado (anti-raid) — se fuerza revisión`);
  }
  if (velocity >= vReview) {
    return frenar(decision, `velocidad alta de mensajes (${velocity.toFixed(0)} msgs/min ≥ ${vReview.toFixed(0)}): patrón de flood — se revisa`);
  }
  if (conocido && strikes < 2) {
    const answers = decision.answers || {};
    for (const [tid, ans] of Object.entries(answers)) {
      if (ans.route === 'auto' && ans.yes) {
        const prob = Number(ans.prob ?? 0);
        if (prob < 0.5 + knownMargin) {
          return frenarTarea(decision, tid, `freno de inocencia: remitente conocido con prob ${prob.toFixed(2)} marginal (< ${(0.5 + knownMargin).toFixed(2)}) — se revisa antes de actuar sobre un miembro del grupo`);
        }
      }
    }
  }
  return decision;
}

function frenar(decision, motivo) {
  const out = { ...decision, answers: {} };
  for (const [tid, ans] of Object.entries(decision.answers || {})) {
    const a = { ...ans };
    if (a.route === 'auto') {
      a.route = 'review';
      a.route_reason = `${a.route_reason || ''} · ${motivo}`;
    }
    out.answers[tid] = a;
  }
  out.frenado = true;
  return out;
}

function frenarTarea(decision, tid, motivo) {
  const out = { ...decision, answers: {} };
  for (const [t, ans] of Object.entries(decision.answers || {})) {
    const a = { ...ans };
    if (t === tid && a.route === 'auto') {
      a.route = 'review';
      a.route_reason = `${a.route_reason || ''} · ${motivo}`;
    }
    out.answers[t] = a;
  }
  out.frenado = true;
  return out;
}

module.exports = { ContextTracker, aplicarSeveridad,
  DEFAULT_WINDOW, DEFAULT_WINDOW_SECONDS };
