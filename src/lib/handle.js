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
//  handle.js — El nombre que se puede publicar
//
//  EL PROBLEMA
//
//  La base indexa por JID, y el JID es el número de teléfono. En cuanto el
//  bot publica un ranking (#top, #lboard), un perfil, una transferencia o
//  una captura de pantalla, está publicando números de gente que no dio
//  permiso. En un grupo de 200 personas eso no es teórico: es un problema.
//
//  LA IDEA
//
//  Un alias estable y corto, derivado del JID, que sí se puede publicar y
//  que sirve para operar: `#transferir S-7K3M9QX2AP 500` funciona igual que
//  con el número, sin que el número aparezca en ningún sitio.
//
//  CUATRO DECISIONES, Y POR QUÉ
//
//  1. HMAC y no SHA pelado. Con SHA a secas, el alias de un número es el
//     mismo en cualquier bot del mundo: sirve para correlacionar usuarios
//     entre instalaciones distintas. Con una sal por instalación, no.
//  2. Crockford base32, no hexadecimal. Diez caracteres dan 50 bits, y el
//     alfabeto no tiene I, L, O ni U: se dicta por voz o se copia a mano sin
//     confundir 0/O ni 1/I/L, que es exactamente lo que pasa con un hash hex.
//  3. La colisión se comprueba, no se espera. Con 50 bits y 100 000 usuarios
//     la probabilidad es pequeña pero no cero; si el alias ya está tomado se
//     reintenta con un sufijo. Es una línea y quita el problema.
//  4. Todo local y sin dependencias: `node:crypto` y nada más. Este módulo no
//     sabe qué es WhatsApp, así que se puede probar suelto.
// ═══════════════════════════════════════════════════════════════════

import { createHmac } from "node:crypto";

const ALFABETO = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"; // Crockford: sin I, L, O, U
const LARGO = 10; // 10 × 5 bits = 50 bits
const PREFIJO = "S-";
const INTENTOS_MAX = 8;

/** Sal por defecto si no hay ninguna configurada. Cambiarla cambia los alias. */
const SAL_POR_DEFECTO = "shin-md";

let salActual = null;

/**
 * Fija la sal de esta instalación.
 *
 * Se llama una vez al arrancar, con lo que haya en la base (o en el entorno).
 * Si no se llama, se usa la de por defecto: los alias funcionan igual, pero
 * dejan de ser distintos a los de otra instalación.
 *
 * @param {string} sal
 */
export function configurarSal(sal) {
  const limpia = String(sal || "").trim();
  if (!limpia) throw new TypeError("la sal no puede estar vacía");
  salActual = limpia;
}

const sal = () => salActual || SAL_POR_DEFECTO;

/**
 * Pasa bytes a base32 de Crockford.
 * @param {Buffer} buffer
 * @param {number} largo
 */
function aBase32(buffer, largo) {
  let bits = 0;
  let valor = 0;
  let salida = "";

  for (const byte of buffer) {
    valor = (valor << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      salida += ALFABETO[(valor >>> (bits - 5)) & 31];
      bits -= 5;
      if (salida.length === largo) return salida;
    }
  }
  return salida.padEnd(largo, ALFABETO[0]);
}

/**
 * Calcula el alias de una identidad, sin tocar ninguna base.
 *
 * `intento` sólo se usa para resolver colisiones: mismo JID + mismo intento
 * da siempre el mismo alias, así que el cálculo es reproducible.
 *
 * @param {string} identidad  el JID, o cualquier cadena estable
 * @param {number} [intento]
 * @returns {string} p. ej. «S-7K3M9QX2AP»
 */
export function calcularHandle(identidad, intento = 0) {
  if (identidad === undefined || identidad === null || identidad === "") {
    throw new TypeError("hace falta una identidad para calcular el alias");
  }
  const base = String(identidad).trim().toLowerCase();
  const entrada = intento > 0 ? `${base}#${intento}` : base;
  const mac = createHmac("sha256", sal()).update(entrada).digest();
  return PREFIJO + aBase32(mac, LARGO);
}

/** ¿Tiene forma de alias? Sirve para decidir si un argumento es un número o un alias. */
export function esHandle(valor) {
  return /^S-[0-9A-HJKMNP-TV-Z]{10}$/.test(String(valor || "").trim().toUpperCase());
}

/**
 * Normaliza lo que escribió el usuario: acepta minúsculas, espacios y la
 * versión sin prefijo. Devolver siempre la misma forma evita que dos alias
 * «iguales» no se encuentren en la base.
 */
export function normalizarHandle(valor) {
  const limpio = String(valor || "")
    .trim()
    .toUpperCase()
    .replace(/^S-?/, "")
    .replace(/[^0-9A-Z]/g, "");
  return limpio ? `${PREFIJO}${limpio}` : "";
}

/**
 * Asigna el alias de un JID y lo guarda, resolviendo colisiones.
 *
 * `almacen` es una interfaz mínima para no atar el módulo a la base del bot:
 *
 *   almacen.porJid(jid)        → { handle } | null
 *   almacen.porHandle(handle)  → { jid }    | null
 *   almacen.guardar({ jid, handle, creado })
 *
 * Devolver el alias de quien ya lo tenía es lo que hace que el ranking no
 * cambie de nombres entre reinicios.
 *
 * @param {{porJid: Function, porHandle: Function, guardar: Function}} almacen
 * @param {string} jid
 * @returns {Promise<string>}
 */
export async function asegurarHandle(almacen, jid) {
  const existente = await almacen.porJid(jid);
  if (existente?.handle) return existente.handle;

  for (let intento = 0; intento < INTENTOS_MAX; intento += 1) {
    const candidato = calcularHandle(jid, intento);
    const ocupado = await almacen.porHandle(candidato);
    if (ocupado && ocupado.jid !== jid) continue; // colisión real: se prueba otro
    await almacen.guardar({ jid, handle: candidato, creado: Date.now() });
    return candidato;
  }

  throw new Error(`no se pudo asignar un alias libre a ${jid} tras ${INTENTOS_MAX} intentos`);
}

/**
 * Recorta un JID a lo que se puede enseñar cuando no hay alias guardado:
 * los últimos cuatro dígitos del número. Es el «5215…4321» de toda la vida.
 */
export function jidDiscreto(jid) {
  const usuario = String(jid || "").split("@")[0].split(":")[0];
  const digitos = usuario.replace(/\D/g, "");
  if (digitos.length < 6) return "…";
  return `…${digitos.slice(-4)}`;
}

export const config = { ALFABETO, LARGO, PREFIJO, INTENTOS_MAX };
