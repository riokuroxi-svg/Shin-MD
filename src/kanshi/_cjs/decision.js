/**
 * Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
 * Copyright (C) 2026 riokuroxi-svg
 * SPDX-License-Identifier: AGPL-3.0-only
 * Parte de Shin-MD. Mantener este header es obligatorio por AGPL.
 */
/**
 * Capa de decisión estilo Laya — réplica EXACTA de la referencia del motor Kanshi/_decide_task.
 * probabilidades calibradas, conjunto conformal, abstain, OOD, route + reason.
 */
'use strict';

function logit(p) { p = Math.min(Math.max(p, 1e-6), 1 - 1e-6); return Math.log(p / (1 - p)); }
function sigmoid(x) { return 1.0 / (1.0 + Math.exp(-Math.max(-30, Math.min(30, x)))); }

function applyTemp(p, T) { return sigmoid(logit(p) / T); }

function decideTask(tid, rawP, unbound, d) {
  const p = applyTemp(rawP, Number(d.temperature));
  const yes = p >= 0.5;
  const conf = Math.max(p, 1 - p);
  const req = Number(d.abstain_conf);
  const abstain = conf < req;
  const qh = Number(d.qhat);
  const pset = [];
  if ((1 - p) <= qh) pset.push('sí');
  if (p <= qh) pset.push('no');
  if (pset.length === 0) pset.push('sí', 'no');
  const ambig = pset.length > 1;
  const tauYes = d.tau_yes, tauNo = d.tau_no;
  const oodNote = unbound ? ' · aviso: fuera de distribución (OOD), se reporta sin vetar' : '';
  let route, reason;
  if (abstain) {
    const cert = d.abstain_certified ? '' : ' (umbral fallback: datos insuficientes para certificar el riesgo)';
    route = 'review';
    reason = `se abstiene: confianza ${conf.toFixed(2)} < ${req.toFixed(2)} exigido para riesgo ${Math.round((d.risk || 0.10) * 100)}%${cert}${oodNote}`;
  } else if (ambig) {
    route = 'review';
    reason = `conjunto conformal ambiguo: {${pset.join(', ')}} (α=${d.alpha})${oodNote}`;
  } else if (yes && tauYes !== null && tauYes !== undefined && p >= Number(tauYes)) {
    route = 'auto';
    reason = `conjunto conformal unitario '${pset[0]}' y banda certificada: precisión ≥${Math.round((d.route_precision || 0.95) * 100)}% (Wilson 95%) con prob ${p.toFixed(2)} ≥ ${tauYes}${oodNote}`;
  } else if (!yes && tauNo !== null && tauNo !== undefined && p <= Number(tauNo)) {
    route = 'auto';
    reason = `conjunto conformal unitario '${pset[0]}' y banda certificada de 'no': precisión ≥${Math.round((d.route_precision || 0.95) * 100)}% con prob ${p.toFixed(2)} ≤ ${tauNo}${oodNote}`;
  } else if (yes && (tauYes === null || tauYes === undefined)) {
    route = 'review';
    reason = `la banda de precisión no es certificable con los datos actuales; decide el conjunto conformal (${pset[0]}), se revisa por prudencia${oodNote}`;
  } else if (!yes) {
    route = 'auto';
    reason = `conjunto conformal unitario '${pset[0]}', sin abstención (un 'no' automático no acciona ninguna sanción)${oodNote}`;
  } else {
    route = 'review';
    reason = `prob ${p.toFixed(2)} fuera de la banda certificada; conjunto conformal '${pset[0]}'${oodNote}`;
  }
  return {
    prob: Math.round(p * 10000) / 10000,
    raw_prob: Math.round(rawP * 10000) / 10000,
    yes, prediction_set: pset, abstain, unbound,
    route, route_reason: reason,
  };
}

module.exports = { decideTask, applyTemp, logit, sigmoid };
