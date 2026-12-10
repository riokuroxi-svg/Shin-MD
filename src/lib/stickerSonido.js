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
//  stickerSonido.js — Stickers que suenan
//
//  EL PROBLEMA (y su fecha: 24 de noviembre de 2026)
//
//  WhatsApp empezó a desplegar los stickers con sonido: un sticker que
//  reproduce un clip de audio de hasta 20 s. El asunto es que NO son un
//  campo nuevo del sticker, sino una capa nueva por fuera. El mensaje
//  llega así:
//
//     Message { 134 { 1: Message { 26: StickerMessage } } }
//                                  └─ con extras: 24, 25 (emoji), 26 (audio)
//
//  WAProto de Baileys 7.0.0-rc14 no conoce el campo 134, así que al
//  decodificar lo DESCARTA ENTERO y el bot recibe un mensaje vacío. No
//  da error: da un mensaje que no es nada. Y al revés igual — si no
//  sabemos emitir 134, no podemos enviarlos.
//
//  LA SOLUCIÓN
//
//  Envolver y desenvolver el mensaje en el cable, justo antes de
//  decodificar y justo después de codificar. Es la única capa donde el
//  campo desconocido sigue intacto. El resto del bot no se entera de nada:
//  sigue viendo un StickerMessage normal, con el audio pegado al lado.
//
//  ESTO ES UN ANDAMIO, Y SE DICE
//
//  El arreglo de verdad es que WAProto incluya el campo 134. El día que
//  lo haga, este módulo no hace daño: si el mensaje ya viene con
//  `stickerMessage` normal, no se toca. Está escrito para poder borrarse
//  sin dejar rastro (ver `esAndamioNecesario`).
//
//  Y una advertencia que no se puede omitir: es un campo no documentado
//  de WhatsApp. Va contra sus términos, puede cambiar sin avisar, y el
//  audio puede no reproducirse en clientes viejos. La interoperabilidad
//  requiere una comprobación con dispositivos reales actualizados.
// ═══════════════════════════════════════════════════════════════════

import { Escritor, Lector, WIRE, primerCampo } from "./wireProto.js";

/** Número del campo nuevo, en el nivel de Message. */
export const CAMPO_ENVOLTORIO = 134;
/** Dentro del envoltorio, el campo 1 es un Message completo. */
export const CAMPO_MENSAJE = 1;
/** En StickerMessage: el audio incrustado. */
export const CAMPO_AUDIO = 26;
/** En StickerMessage: emoji asociado (opcional, utf-8). */
export const CAMPO_EMOJI = 25;
/** En StickerMessage: entero, 0 en todas las muestras reales. */
export const CAMPO_DESCONOCIDO = 24;

/** Límites reales observados: el audio de un sticker dura hasta 20 s. */
export const MAX_SEGUNDOS = 20;
/** Formato que usa WhatsApp para este audio: Ogg/Opus mono. */
export const MIMETYPE_AUDIO = "audio/ogg; codecs=opus";

/**
 * ¿El mensaje que llega es un sticker con sonido sin desenvolver?
 *
 * Se comprueba el campo 134 en el primer nivel. Ojo: un mensaje normal
 * nunca lo trae, así que un `true` aquí es señal bastante fiable.
 */
export function esStickerConSonido(crudo) {
  if (!crudo || typeof crudo.length !== "number" || crudo.length === 0) return false;
  const envoltorio = primerCampo(crudo, CAMPO_ENVOLTORIO);
  if (!envoltorio) return false;
  // Y dentro tiene que haber un Message con un campo LEN en la posición 1.
  return Boolean(primerCampo(envoltorio, CAMPO_MENSAJE));
}

/**
 * Desenvuelve un sticker con sonido y devuelve un Message NORMAL.
 *
 * El resultado es exactamente lo que el bot espera: un `Message` cuyo
 * campo 26 es el `StickerMessage` de siempre, más los campos 24/25/26
 * dentro del sticker. Al decodificarlo con el proto actual, el audio se
 * pierde (no lo conoce) pero el sticker se ve y se puede responder a él,
 * que es lo que rompe hoy: el mensaje llegaba vacío y el bot no sabía ni
 * que era un sticker.
 *
 * @param {Uint8Array} crudo  bytes del Message tal como llegaron
 * @returns {Uint8Array} bytes de un Message normal
 */
export function desenvolver(crudo) {
  const envoltorio = primerCampo(crudo, CAMPO_ENVOLTORIO);
  if (!envoltorio) return crudo; // no era un sticker con sonido: no se toca
  const interior = primerCampo(envoltorio, CAMPO_MENSAJE);
  if (!interior) return crudo;

  // Se copian los campos del Message interior, pero el sticker se reescribe
  // para quitarle los extras (24/25/26). Si no se quitaran, un sticker con
  // un campo 26 que el proto no conoce... en realidad es al revés: el proto
  // SÍ conoce el 26 de StickerMessage como `firstFrameSidecar` (bytes), así
  // que si dejáramos el audio ahí, se interpretaría como basura. Hay que
  // sacarlo.
  const out = new Escritor();
  // El contexto exterior (secreto del mensaje, dispositivos) no pertenece
  // al envoltorio y debe sobrevivir a la lectura.
  for (const c of new Lector(crudo).campos()) {
    if (c.campo === CAMPO_ENVOLTORIO) continue;
    if (c.tipo === WIRE.LEN) out.bytes(c.campo, c.valor);
    else if (c.tipo === WIRE.VARINT) out.varint(c.campo, c.valor);
    else if (c.crudo) out.copiarCampos(c.crudo);
  }
  for (const c of new Lector(interior).campos()) {
    if (c.campo === CAMPO_AUDIO && c.tipo === WIRE.LEN) {
      // stickerMessage: limpiar los extras antes de reenviarlo
      out.bytes(CAMPO_AUDIO, limpiarExtras(c.valor));
      continue;
    }
    if (c.tipo === WIRE.LEN) {
      // Copiar sin tocar: no hace falta entender el resto del mensaje.
      out.bytes(c.campo, c.valor);
    } else if (c.tipo === WIRE.VARINT) {
      out.varint(c.campo, c.valor);
    } else if (c.crudo) {
      out.copiarCampos(c.crudo);
    }
  }
  return out.terminar();
}

/**
 * Quita de un StickerMessage los campos que el proto actual interpretaría
 * mal (24, 25, 26).
 *
 * El 26 es el peligroso: en rc14 ese número es `firstFrameSidecar` (bytes)
 * y no `audio`. Dejarlo ahí mete un Ogg de varios KB donde el cliente
 * espera una miniatura.
 *
 * Sirve también para lo contrario: si algún día se quiere el audio de un
 * sticker recibido, `extraerAudio` lo saca antes de limpiar.
 */
function limpiarExtras(stickerBytes) {
  const out = new Escritor();
  for (const c of new Lector(stickerBytes).campos()) {
    if (c.campo === CAMPO_AUDIO || c.campo === CAMPO_EMOJI || c.campo === CAMPO_DESCONOCIDO) continue;
    if (c.tipo === WIRE.LEN) out.bytes(c.campo, c.valor);
    else if (c.tipo === WIRE.VARINT) out.varint(c.campo, c.valor);
    else if (c.crudo) out.copiarCampos(c.crudo);
  }
  return out.terminar();
}

/**
 * Saca el audio incrustado de un sticker recibido.
 *
 * Devuelve los bytes tal cual vienen, que son un mensaje protobuf
 * completo (`Message.AudioMessage`). Con esos bytes se puede construir un
 * `{ key, message: { audioMessage } }` sintético y descargarlo con el
 * camino normal de medios de Baileys. Es lo que hace falta para el
 * comando de «guardar el sonido de este sticker».
 *
 * @returns {{audio: Uint8Array, emoji: string|null}|null}
 */
export function extraerAudio(crudo) {
  const envoltorio = primerCampo(crudo, CAMPO_ENVOLTORIO);
  if (!envoltorio) return null;
  const interior = primerCampo(envoltorio, CAMPO_MENSAJE);
  if (!interior) return null;
  const sticker = primerCampo(interior, CAMPO_AUDIO);
  if (!sticker) return null;

  let audio = null;
  let emoji = null;
  for (const c of new Lector(sticker).campos()) {
    if (c.campo === CAMPO_AUDIO && c.tipo === WIRE.LEN) audio = c.valor;
    else if (c.campo === CAMPO_EMOJI && c.tipo === WIRE.LEN) {
      try {
        emoji = new TextDecoder().decode(c.valor) || null;
      } catch {
        emoji = null;
      }
    }
  }
  return audio ? { audio, emoji } : null;
}

/**
 * Envuelve un `Message` normal para que viaje como sticker con sonido.
 *
 * @param {Uint8Array} mensaje       bytes del Message ya codificado (con su StickerMessage en el 26)
 * @param {Uint8Array} audio         bytes del `AudioMessage` ya subido
 * @param {object}     [op]
 * @param {string}     [op.emoji]    emoji asociado; se omite si no hay
 * @returns {Uint8Array} bytes del Message con el campo 134
 */
export function envolver(mensaje, audio, { emoji } = {}) {
  if (!mensaje || !audio) throw new TypeError("hacen falta el mensaje del sticker y el audio");

  // 1) Sacar el StickerMessage de dentro del Message.
  let sticker = null;
  const resto = [];
  for (const c of new Lector(mensaje).campos()) {
    if (c.campo === CAMPO_AUDIO && c.tipo === WIRE.LEN) sticker = c.valor;
    else resto.push(c);
  }
  if (!sticker) throw new TypeError("el mensaje no trae un StickerMessage (campo 26)");

  // 2) Reconstruir el sticker agregándole el audio y, si hay, el emoji.
  const stickerConAudio = new Escritor()
    .copiarCampos(sticker)
    .varint(CAMPO_DESCONOCIDO, 0)
    .bytes(CAMPO_AUDIO, audio);
  if (emoji) stickerConAudio.bytes(CAMPO_EMOJI, new TextEncoder().encode(emoji));

  // 3) El Message interior conserva lo demás (contextInfo, etc.) y lleva el
  //    sticker enriquecido.
  const interior = new Escritor();
  for (const c of resto) {
    if (c.tipo === WIRE.LEN) interior.bytes(c.campo, c.valor);
    else if (c.tipo === WIRE.VARINT) interior.varint(c.campo, c.valor);
    else if (c.crudo) interior.copiarCampos(c.crudo);
  }
  interior.bytes(CAMPO_AUDIO, stickerConAudio.terminar());

  // 4) Y el envoltorio de tres niveles.
  const envoltorio = new Escritor().bytes(CAMPO_MENSAJE, interior.terminar()).terminar();
  return new Escritor().bytes(CAMPO_ENVOLTORIO, envoltorio).terminar();
}

/**
 * ¿Hace falta todavía el andamio?
 *
 * Se le pasa el proto de Baileys y responde si ya conoce el campo 134. El
 * día que Baileys lo traiga, esto devuelve `false` y el módulo entero se
 * puede quitar de un plumazo sin tocar los comandos.
 *
 * No se puede mirar `proto.Message.audioStickerMessage` porque el nombre
 * todavía no está decidido; se mira el protobuf crudo del mensaje.
 */
export function esAndamioNecesario(proto) {
  try {
    const prueba = new Escritor().bytes(CAMPO_ENVOLTORIO, new Uint8Array([0])).terminar();
    const decodificado = proto.Message.decode(prueba);
    // Si el proto conoce el campo, aparecerá alguna propiedad nueva.
    return Object.keys(decodificado).length === 0;
  } catch {
    // Si ni siquiera puede decodificar un campo vacío, hay algo más raro:
    // mejor decir que sí hace falta y no romper nada.
    return true;
  }
}

/** Resumen legible de un sticker con sonido, para logs y para el comando. */
export function describir(crudo) {
  const datos = extraerAudio(crudo);
  if (!datos) return null;
  return {
    tieneAudio: true,
    emoji: datos.emoji,
    bytesAudio: datos.audio.length,
    mimetype: MIMETYPE_AUDIO,
  };
}

export const config = {
  CAMPO_ENVOLTORIO,
  CAMPO_MENSAJE,
  CAMPO_AUDIO,
  CAMPO_EMOJI,
  CAMPO_DESCONOCIDO,
  MAX_SEGUNDOS,
  MIMETYPE_AUDIO,
};
