/**
 * Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
 * Kanshi 監視 — métricas y telemetría local (qué hace y cómo se comporta).
 * Copyright (C) 2026 riokuroxi-svg
 * SPDX-License-Identifier: AGPL-3.0-only
 * Parte de Shin-MD. Mantener este header es obligatorio por AGPL.
 *
 * Todo en memoria, sin red. Persistente entre reinicios vía metricas.json
 * (snapshot atómico tras cada ciclo de ops; al arrancar se carga el histórico).
 * El histograma de probabilidades es la señal proxy de DERIVA del modelo:
 * si la distribución se desplaza respecto al histórico, algo cambió en el
 * tráfico y toca revisar/reentrenar (práctica MLOps).
 */
import fs from "node:fs";

const VENTANA_LATENCIAS = 500;
const BUCKETS_PROB = 10;   // histograma de probabilidades en [0,1]

export function crearMetricas() {
  const m = {
    procesados: 0,
    acciones: {},          // { tarea: { delete: n, kick: n } }
    reviews: 0,
    inocentes: 0,
    cacheAciertos: 0,
    duplicados: 0,         // entregas repetidas de WhatsApp, ignoradas
    valvulasKick: 0,       // expulsiones contenidas por la válvula anti-flood
    errores: 0,
    latencias: [],
    histProbs: new Array(BUCKETS_PROB).fill(0),        // global (maxProb entre tareas)
    histProbsPorTarea: {},   // { tarea: [10 buckets] } — deriva POR TAREA (MLOps)
    silentDeletes: {},       // { tarea: n } — silent_delete automáticos (N28)
    feedbackTP: {},          // { tarea: n } — silent_delete confirmados OK (TP)
    feedbackFP: {},          // { tarea: n } — silent_delete marcados inválidos (FP)
    ciclosOps: 0,
    opsTotales: { temporalesBorrados: 0, descargasBorradas: 0, sesionesRespaldadas: 0, logsRotados: 0 },
    inicio: Date.now(),
    historico: null,       // snapshot de la ejecución anterior (cargado de disco)
  };

  function registrarLatencia(ms) {
    m.latencias.push(ms);
    if (m.latencias.length > VENTANA_LATENCIAS) m.latencias.shift();
  }

  function percentil(lista, p) {
    if (!lista.length) return 0;
    const ord = [...lista].sort((a, b) => a - b);
    return ord[Math.min(ord.length - 1, Math.floor(p * ord.length))];
  }

  function registrarDecision({ latenciaMs, desdeCache }) {
    m.procesados++;
    if (desdeCache) m.cacheAciertos++;
    if (typeof latenciaMs === "number") registrarLatencia(latenciaMs);
  }

  function registrarProb(p, tarea) {
    const x = Math.min(Math.max(Number(p) || 0, 0), 0.9999);
    const idx = Math.floor(x * BUCKETS_PROB);
    m.histProbs[idx]++;
    // histograma POR TAREA: permite monitorear deriva del modelo en cada
    // flujo (y reentrenarlo) sin mezclar los contextos. N7.
    if (tarea) {
      const t = (m.histProbsPorTarea[tarea] ??= new Array(BUCKETS_PROB).fill(0));
      t[idx]++;
    }
  }

  function registrarAccion(tipo, tarea) {
    const a = (m.acciones[tarea] ??= { delete: 0, kick: 0 });
    if (tipo === "delete+kick") { a.delete++; a.kick++; }
    else a.delete++;
    // N28: el silent_delete automático es una acción del modelo; se cuenta
    // para poder calcular TP/FP contra el feedback del admin.
    if (tipo.includes("delete")) m.silentDeletes[tarea] = (m.silentDeletes[tarea] || 0) + 1;
  }

  /** Feedback del admin sobre un silent_delete: correcto=TP, inválido=FP. */
  function registrarFeedback(tarea, esCorrecto) {
    if (esCorrecto) m.feedbackTP[tarea] = (m.feedbackTP[tarea] || 0) + 1;
    else m.feedbackFP[tarea] = (m.feedbackFP[tarea] || 0) + 1;
  }

  function registrarReview() { m.reviews++; }
  function registrarInocente() { m.inocentes++; }
  function registrarDuplicado() { m.duplicados++; }
  function registrarValvulaKick() { m.valvulasKick++; }
  function registrarError() { m.errores++; }

  function registrarCicloOps(resumen) {
    m.ciclosOps++;
    if (!resumen) return;
    m.opsTotales.temporalesBorrados += resumen.temporales?.borrados || 0;
    m.opsTotales.descargasBorradas += resumen.descargas?.borrados || 0;
    m.opsTotales.sesionesRespaldadas += resumen.sesiones?.respaldos || 0;
    m.opsTotales.logsRotados += resumen.salud?.logs_rotados || 0;
  }

  /** Normaliza un histograma a proporciones normalizadas [0,1]. */
  function normalizarHist(v) {
    if (!v || !v.length) return v || [];
    const total = v.reduce((s, x) => s + x, 0) || 1;
    return v.map(n => Math.round((n / total) * 1000) / 1000);
  }

  function snapshot() {
    const l = m.latencias;
    const media = l.length ? l.reduce((s, x) => s + x, 0) / l.length : 0;
    let accionesTotal = 0;
    for (const a of Object.values(m.acciones)) accionesTotal += a.delete;
    return {
      uptimeS: Math.round((Date.now() - m.inicio) / 1000),
      procesados: m.procesados,
      acciones: m.acciones,
      accionesTotal,
      reviews: m.reviews,
      inocentes: m.inocentes,
      cacheAciertos: m.cacheAciertos,
      duplicados: m.duplicados,
      valvulasKick: m.valvulasKick,
      errores: m.errores,
      latenciaMs: {
        media: Math.round(media * 100) / 100,
        p50: Math.round(percentil(l, 0.50) * 100) / 100,
        p95: Math.round(percentil(l, 0.95) * 100) / 100,
      },
      histProbs: normalizarHist(m.histProbs),
      histProbsPorTarea: Object.fromEntries(
        Object.entries(m.histProbsPorTarea).map(([k, v]) => [k, normalizarHist(v)])),
      silentDeletes: { ...m.silentDeletes },
      feedbackTP: { ...m.feedbackTP },
      feedbackFP: { ...m.feedbackFP },
      ciclosOps: m.ciclosOps,
      opsTotales: m.opsTotales,
      historico: m.historico ? { ts: m.historico.ts, procesados: m.historico.procesados,
                                 accionesTotal: m.historico.accionesTotal } : null,
    };
  }

  /** Snapshot atómico a disco (tmp+rename) con ROTACIÓN de versiones.
   *  N17: sin rotación, metricas.json se sobreescribe cada ciclo y no queda
   *  tendencia histórica. Antes del rename se rotan las copias .1..N.
   *  Jamás lanza. */
  const ROTACION_MAX = 5;
  function persistir(archivo) {
    try {
      const tmp = `${archivo}.tmp-${process.pid}`;
      fs.writeFileSync(tmp, JSON.stringify({ ts: new Date().toISOString(), ...snapshot() }));
      // rotar: .N → descarta, .(N-1) → .N, ..., principal → .1
      try {
        for (let i = ROTACION_MAX; i >= 1; i--) {
          const de = i === 1 ? archivo : `${archivo}.${i - 1}`;
          const a = `${archivo}.${i}`;
          if (fs.existsSync(de)) fs.renameSync(de, a);
        }
      } catch { /* rotación mejorable; no bloquea el snapshot */ }
      fs.renameSync(tmp, archivo);
      return true;
    } catch { return false; }
  }

  /** Carga el snapshot de la ejecución anterior (histórico). Jamás lanza. */
  function cargar(archivo) {
    try {
      if (fs.existsSync(archivo)) m.historico = JSON.parse(fs.readFileSync(archivo, "utf8"));
    } catch { m.historico = null; }
    return m.historico;
  }

  function reset() {
    m.procesados = 0; m.acciones = {}; m.reviews = 0; m.inocentes = 0;
    m.cacheAciertos = 0; m.duplicados = 0; m.valvulasKick = 0; m.errores = 0;
    m.latencias = []; m.histProbs = new Array(BUCKETS_PROB).fill(0);
    m.histProbsPorTarea = {};
    m.silentDeletes = {}; m.feedbackTP = {}; m.feedbackFP = {};
    m.ciclosOps = 0;
    m.opsTotales = { temporalesBorrados: 0, descargasBorradas: 0, sesionesRespaldadas: 0, logsRotados: 0 };
    m.inicio = Date.now();
  }

  return { registrarDecision, registrarAccion, registrarReview, registrarInocente,
           registrarDuplicado, registrarValvulaKick, registrarProb, registrarFeedback,
           registrarError, registrarCicloOps, snapshot, persistir, cargar, reset };
}
