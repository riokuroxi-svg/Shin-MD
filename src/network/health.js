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

export function createHealthMonitor() {
  const events = [];
  const MAX_EVENTS = 1000;
  const EVENT_TTL = 3600000;

  function prune() {
    const cutoff = Date.now() - EVENT_TTL;
    while (events.length > 0 && events[0].ts < cutoff) events.shift();
  }

  function record(type, data) {
    prune();
    events.push({ ts: Date.now(), type, data });
    if (events.length > MAX_EVENTS) events.shift();
  }

  function getRiskScore() {
    prune();
    const now = Date.now();
    const hourAgo = now - 3600000;
    const recent = events.filter(e => e.ts > hourAgo);

    const disconnects = recent.filter(e => e.type === "disconnect").length;
    const errors = recent.filter(e => e.type === "error").length;
    const failures = recent.filter(e => e.type === "send_fail").length;
    const totalSends = recent.filter(e => e.type === "send").length;

    let score = 0;

    // Disconnect frequency (max 30 points)
    score += Math.min(30, disconnects * 10);

    // Error rate (max 30 points)
    score += Math.min(30, errors * 5);

    // Send failure rate (max 30 points)
    if (totalSends > 0) {
      const failRate = failures / totalSends;
      score += Math.min(30, failRate * 100 * 0.5);
    }

    // Recent 403 (max 10 points)
    const has403 = recent.some(e => e.type === "error" && e.data && e.data.code === 403);
    if (has403) score += 10;

    return Math.round(Math.min(100, Math.max(0, score)));
  }

  function getStatus() {
    const score = getRiskScore();
    let level = "safe";
    if (score >= 80) level = "critical";
    else if (score >= 50) level = "warning";
    else if (score >= 20) level = "elevated";
    return { score, level, events: events.length };
  }

  // Extrae el status HTTP real. Los errores de Baileys/WhatsApp son Boom:
  // el código vive en err.output.statusCode (o err.statusCode), NO en
  // err.code (que es una cadena como "Error: Forbidden"). Sin esto el 403
  // nunca llegaba a la rule has403 ni al riesgo de errores.
  function errCode(err) {
    return err?.output?.statusCode ?? err?.statusCode ?? err?.code
      ?? (err?.message ? String(err.message).slice(0, 60) : "unknown");
  }

  function recordSend() { record("send"); }
  function recordDisconnect() { record("disconnect"); }
  function recordError(err) { record("error", { code: errCode(err), msg: err?.message }); }
  function recordSendFail(err) {
    const code = errCode(err);
    record("send_fail", { code, msg: err?.message });
    // Un 403/429 en envío es una señal de BAN a nivel de error: también
    // se registra como "error" para que la rule has403 y el error-rate lo vean.
    if (code === 403 || code === 429) record("error", { code, msg: err?.message });
  }

  return {
    recordSend, recordDisconnect, recordError, recordSendFail,
    getRiskScore, getStatus, getEvents: () => [...events],
  };
}

let defaultHealth = null;
export function getHealthMonitor() {
  if (!defaultHealth) defaultHealth = createHealthMonitor();
  return defaultHealth;
}

export default { createHealthMonitor, getHealthMonitor };
