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
//  presencia.js — «está pensando…» sin mentir y sin dejar basura
//
//  QUÉ ES EL TRUCO DE LOS OTROS BOTS
//  ────────────────────────────────
//  No hay ninguna API secreta. Son tres piezas de WhatsApp que ya
//  existen y que casi nadie combina:
//
//    1. `sendPresenceUpdate("composing")` → el chat muestra «escribiendo…»
//    2. un mensaje corto («pensando…») que se manda de inmediato
//    3. `delete` de ese mensaje cuando la respuesta está lista
//
//  El resultado es lo que parece «Meta AI está pensando»: un texto que
//  aparece, la presencia activa y el texto final que lo sustituye.
//
//  LO QUE NO HACE: fabricar los certificados de Meta. El formato nativo
//  de progreso exige firmas de verificación de Meta; sin ellas el
//  teléfono muestra «Actualiza WhatsApp». Aquí solo se usan las tres
//  piezas legítimas, que funcionan en cualquier cliente.
// ═══════════════════════════════════════════════════════════════════

import log from "#logger";

const ACTIVO = () => String(process.env.THINKING || "on").trim() !== "off";

/**
 * Mantiene «escribiendo…» mientras se trabaja.
 * WhatsApp caduca la presencia a los ~10 s, así que se refresca.
 *
 * @param {object} sock
 * @param {string} jid
 * @param {{cadaMs?:number}} [op]
 * @returns {() => Promise<void>} función para parar
 */
export function mantenerEscribiendo(sock, jid, { cadaMs = 8000 } = {}) {
  let vivo = true;
  const tick = () => {
    if (!vivo) return;
    sock.sendPresenceUpdate("composing", jid).catch(() => {});
  };
  tick();
  const timer = setInterval(tick, cadaMs);
  if (typeof timer.unref === "function") timer.unref();

  return async () => {
    vivo = false;
    clearInterval(timer);
    try {
      await sock.sendPresenceUpdate("paused", jid);
    } catch {
      /* si se cayó la conexión, nada que hacer */
    }
  };
}

/**
 * Presencia bien terminada: no apagar el «escribiendo…» antes que la respuesta.
 *
 * El bug del bot «mudo»: el router ejecuta el handler, la respuesta queda en la
 * cola anti-ban y la presencia se cerraba de inmediato con `paused`. Si la cola
 * estaba retenida (tope diario del warm-up, presupuesto de ritmo, reconexión en
 * curso), el mensaje tardaba minutos en salir y quien escribió veía el teclado
 * apagarse sin recibir nada: sensación de bot colgado o «mudo».
 *
 * Aquí la presencia se cierra solo cuando la cola ya no tiene trabajo pendiente:
 *   - se para el refresco periódico (`soltar`);
 *   - si la cola sigue retenida se mantiene un refresco ligero con techo de
 *     tiempo y se manda `paused` al final (la presencia no queda viva);
 *   - sin cola retenida, se para al instante.
 *
 * @param {object} sock
 * @param {string} jid
 * @param {(() => Promise<void>)|null} soltar función devuelta por mantenerEscribiendo
 * @param {{getSendQueue?:Function}} [engine]
 */
const ESPERA_COLA_MS = 120000;
const REFRESCO_RETENIDO_MS = 6000;

export async function cerrarPresenciaTrasEnvio(sock, jid, soltar, engine) {
  if (!soltar) return;
  try {
    await soltar();
  } catch {}
  const cola = (() => {
    try {
      return engine?.getSendQueue?.() || null;
    } catch {
      return null;
    }
  })();
  if (!cola || typeof sock?.sendPresenceUpdate !== "function") return;
  const pendiente = () => {
    try {
      if (typeof cola.isPaused === "function" && cola.isPaused()) return true;
      const stats = cola.getStats?.();
      if (stats) return Boolean(stats.paused) || Number(stats.length) > 0;
      return typeof cola.length === "function" && cola.length() > 0;
    } catch {
      return false;
    }
  };
  if (!pendiente()) return;
  const fin = Date.now() + ESPERA_COLA_MS;
  while (pendiente() && Date.now() < fin) {
    try { Promise.resolve(sock.sendPresenceUpdate("composing", jid)).catch(() => {}); } catch {}
    await new Promise((r) => setTimeout(r, REFRESCO_RETENIDO_MS));
  }
  try { Promise.resolve(sock.sendPresenceUpdate("paused", jid)).catch(() => {}); } catch {}
}

/**
 * Manda el aviso de «pensando…» y devuelve cómo borrarlo.
 *
 * @param {object} sock
 * @param {string} jid
 * @param {string} [aviso]
 * @param {object} [cita]
 * @returns {Promise<{mensaje:object|null, borrar:()=>Promise<void>}>}
 */
export async function avisarPensando(sock, jid, aviso, cita = null) {
  const texto = aviso || process.env.THINKING_TEXT || "_pensando…_";
  if (!ACTIVO()) return { mensaje: null, borrar: async () => {} };

  let mensaje = null;
  try {
    mensaje = await sock.sendMessage(jid, { text: texto }, cita ? { quoted: cita } : {});
  } catch (err) {
    log.warn("presencia: no se pudo mandar el aviso (" + (err.message || err) + ")");
  }

  const borrar = async () => {
    if (!mensaje?.key) return;
    try {
      await sock.sendMessage(jid, { delete: mensaje.key });
    } catch {
      /* si ya no existe o la conexión se cayó, no es un error del bot */
    }
  };

  return { mensaje, borrar };
}

/**
 * El envoltorio: aviso → trabajo → borrar aviso → mandar el resultado.
 *
 * Si `trabajo` falla, el aviso se borra igual (nadie ve un «pensando…»
 * colgado para siempre) y el error sube tal cual.
 *
 * @template T
 * @param {object} sock
 * @param {string} jid
 * @param {() => Promise<T>} trabajo
 * @param {{aviso?:string, cita?:object, responder?:(resultado:T)=>Promise<any>}} [op]
 * @returns {Promise<T>}
 */
export async function conAviso(sock, jid, trabajo, { aviso, cita = null, responder } = {}) {
  const parar = mantenerEscribiendo(sock, jid);
  const { borrar } = await avisarPensando(sock, jid, aviso, cita);
  let borrado = false;
  try {
    const resultado = await trabajo();
    await borrar();
    borrado = true;
    if (responder) await responder(resultado);
    return resultado;
  } finally {
    // Si el trabajo reventó (o `responder` falló), el aviso se borra igual:
    // nadie debe quedarse con un «pensando…» colgado para siempre.
    if (!borrado) await borrar();
    await parar();
  }
}

export default { mantenerEscribiendo, cerrarPresenciaTrasEnvio, avisarPensando, conAviso };
