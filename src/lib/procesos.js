/**

· Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
· Copyright (C) 2026 riokuroxi-svg
· SPDX-License-Identifier: AGPL-3.0-only
·
· Este archivo está protegido. El uso de IA, traducción, refactorización o
· reescritura de código NO exime de las obligaciones de la licencia AGPL-3.0.
· Ver archivo NOTICE para más detalles.
  */
// ═══════════════════════════════════════════════════════════════════
//  procesos.js — Cuántos binarios externos pueden correr a la vez.
//
//  EL PROBLEMA REAL (medido en las pruebas del 2026-12-14)
//  ────────────────────────────────────────────────────────
//  Sin límite, dos comandos lanzados en paralelo (dos personas pidiendo
//  `.spotify` a la vez, o el precalentado de `.play` mientras se usa
//  `.sp`) abren dos instancias de yt-dlp. En un VPS de 1 vCPU o en un
//  Termux de teléfono eso satura la máquina, y yt-dlp empieza a soltar
//  `Unable to extract` / timeouts: el comando contesta «no se encontró
//  la canción» aunque la canción exista. Se reprodujo en el banco de
//  pruebas: en serie falla 0 de cada 3; en paralelo, la mitad.
//
//  LA SOLUCIÓN
//  ───────────
//  Un semáforo simple: como máximo N procesos de descarga a la vez.
//  El resto ESPERA en cola (no falla). N se puede cambiar con
//  YTDLP_PROCESOS (por defecto 2: suficiente para un VPS pequeño, una
//  persona no nota la espera y la máquina no se ahoga).
//
//  Lo que NO hace: cancelar ni matar procesos. Si un binario se cuelga,
//  el plazo del propio comando (execFile `timeout`) lo corta.
// ═══════════════════════════════════════════════════════════════════

import log from "#logger";

const MAX = Math.max(1, Number(process.env.YTDLP_PROCESOS) || 2);
const ESPERA_MAX_MS = Number(process.env.YTDLP_ESPERA_MAX_MS) || 120000;

let activos = 0;
const cola = [];

function numero() {
  return { max: MAX, activos, esperando: cola.length };
}

/**
 * Ejecuta `trabajo` cuando haya hueco. Si no hay hueco, espera en cola.
 *
 * @template T
 * @param {() => Promise<T>} trabajo
 * @param {string} [etiqueta] para los mensajes de registro
 * @param {number} [esperaMaxMs] abandono de la cola si se pasa de tiempo
 * @returns {Promise<T>}
 */
export async function conProceso(trabajo, etiqueta = "proceso", esperaMaxMs = ESPERA_MAX_MS) {
  if (activos < MAX) {
    activos++;
  } else {
    await new Promise((resolver, rechazar) => {
      const entrada = { resolver, rechazar };
      const reloj = setTimeout(() => {
        const i = cola.indexOf(entrada);
        if (i >= 0) cola.splice(i, 1);
        rechazar(new Error(`${etiqueta}: la cola de descargas está llena (${MAX} a la vez), intenta de nuevo`));
      }, esperaMaxMs);
      if (typeof reloj.unref === "function") reloj.unref();
      entrada.resolver = (v) => { clearTimeout(reloj); resolver(v); };
      cola.push(entrada);
    });
    activos++;
  }
  try {
    return await trabajo();
  } finally {
    activos = Math.max(0, activos - 1);
    const siguiente = cola.shift();
    if (siguiente) siguiente.resolver();
  }
}

/** Cuántos hay ahora mismo (para `.health` o diagnóstico). */
export function estadoProcesos() {
  return numero();
}

/** Solo para pruebas: deja el contador a cero. */
export function reiniciarProcesos() {
  activos = 0;
  cola.length = 0;
}

export default { conProceso, estadoProcesos, reiniciarProcesos };
