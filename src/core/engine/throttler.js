/**

· Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
· Copyright (C) 2026 riokuroxi-svg
· SPDX-License-Identifier: AGPL-3.0-only
·
· Este archivo está protegido. El uso de IA, traducción, refactorización o
· reescritura de código NO exime de las obligaciones de la licencia AGPL-3.0.
· Ver archivo NOTICE para más detalles.
  */
import log from "#logger";

function shinJitter(mean, stddev) {
  let u = 0, v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return mean + stddev * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

const DEFAULTS = {
  baseDelayMs: 1200,
  jitterStddev: 0.25,
  minDelayMs: 400,
  maxDelayMs: 5000,
  msPerChar: 25,
  newContactPenalty: 1.5,
  warmUpDays: 7,
  warmUpStartMsgsPerDay: 20,
  warmUpMaxMsgsPerDay: 500,
};

export function createThrottler(opts) {
  opts = opts || {};
  const config = {};
  for (const k of Object.keys(DEFAULTS)) {
    config[k] = opts[k] !== undefined ? opts[k] : DEFAULTS[k];
  }

  const state = {
    warmUpStartDate: opts.warmUpStartDate || new Date().toISOString().slice(0, 10),
    warmUpMsgsToday: opts.warmUpMsgsToday || 0,
    warmUpLastReset: opts.warmUpLastReset || new Date().toISOString().slice(0, 10),
    totalSent: 0,
    // Override por botón en .warmup: quita el tope sin tocar el .env.
    // La intención se persiste en BD (warmup_sin_limite) vía boot.
    // Permanente = WARMUP=off en el .env (ver envOff).
    sinLimite: !!opts.sinLimite,
    // WARMUP=off en el .env: boot pone los topes diarios en MAX. Este
    // flag no cambia el límite; solo distingue la causa en .warmup.
    envOff: !!opts.envOff,
  };

  function checkReset() {
    const today = new Date().toISOString().slice(0, 10);
    if (state.warmUpLastReset !== today) {
      state.warmUpMsgsToday = 0;
      state.warmUpLastReset = today;
    }
  }

  function getDailyLimit() {
    if (state.sinLimite) return Number.MAX_SAFE_INTEGER;
    const start = new Date(state.warmUpStartDate).getTime();
    const now = Date.now();
    const day = Math.max(0, Math.min(config.warmUpDays, Math.floor((now - start) / 86400000)));
    const progress = config.warmUpDays > 0 ? (day / config.warmUpDays) : 1;
    const range = config.warmUpMaxMsgsPerDay - config.warmUpStartMsgsPerDay;
    return Math.round(config.warmUpStartMsgsPerDay + range * progress);
  }

  function calcDelay(extra) {
    extra = extra || {};
    checkReset();

    if (extra.isPriority) return config.minDelayMs;

    let delay = config.baseDelayMs + shinJitter(0, config.baseDelayMs * config.jitterStddev);

    if (extra.messageLength > 10) {
      delay += Math.min(extra.messageLength * config.msPerChar, 2000);
    }

    if (extra.isNewContact) {
      delay *= config.newContactPenalty;
    }

    return Math.round(Math.max(config.minDelayMs, Math.min(config.maxDelayMs, delay)));
  }

  function canSend() {
    checkReset();
    return state.warmUpMsgsToday < getDailyLimit();
  }

  function recordSent() {
    checkReset();
    state.warmUpMsgsToday++;
    state.totalSent++;
  }

  function getStats() {
    checkReset();
    const start = new Date(state.warmUpStartDate).getTime();
    const day = Math.floor((Date.now() - start) / 86400000) + 1;
    return {
      day: day,
      dailyLimit: getDailyLimit(),
      msgsToday: state.warmUpMsgsToday,
      totalSent: state.totalSent,
      warmUpComplete: day > config.warmUpDays,
      dailyLimitReached: state.warmUpMsgsToday >= getDailyLimit(),
      sinLimite: state.sinLimite,
      envOff: state.envOff,
    };
  }

  function quitarLimite() {
    state.sinLimite = true;
  }

  function restaurarLimite() {
    state.sinLimite = false;
  }

  return { calcDelay, canSend, recordSent, getStats, quitarLimite, restaurarLimite, state };
}

let defaultThrottler = null;
export function getThrottler() {
  if (!defaultThrottler) defaultThrottler = createThrottler();
  return defaultThrottler;
}

export default { createThrottler, getThrottler };
