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
//  stiksound.js — Stickers que suenan
//
//  USO
//    .sks                       → ayuda
//    .sks buscar vine boom      → busca en MyInstants y lista
//    .sks vine boom             → busca y usa el primero
//    .sks 2                     → el resultado 2 de la búsqueda anterior
//    .sks <enlace de MyInstants>→ usa ese sonido
//    .sks sonido                → saca el audio del sticker citado
//    .sks estado                → comprueba que el parche esté activo
//
//  En todos: hay que RESPONDER al sticker, salvo en «sonido» y «estado».
//
//  EL CONTRATO DEL PROYECTO (no inventarlo, está en src/commands/context.js)
//    msg.reply(texto|objeto)   msg.react(emoji)   msg.download()
//    msg.chatId                msg.senderId       msg.quoted.{msg,message,id,download}
//  — ``msg.chat`` y ``msg.sender`` NO existen: se llaman chatId y senderId.
// ═══════════════════════════════════════════════════════════════════

import { state } from '#lib/theme';
import { prepareWAMessageMedia, generateWAMessageFromContent, downloadContentFromMessage, proto } from 'baileys';

import { buscar, bajarSonido, interpretarEnlace, ErrorMyInstants } from '../../src/services/myinstants.js';
import { borrarTemporal } from '../../src/lib/descargaSegura.js';
import { prepararEnvio, estaInstalado, recogerAudio } from '../../src/lib/patchStickerSonido.js';
import { MIMETYPE_AUDIO } from '../../src/lib/stickerSonido.js';
import {
  abrirSesion,
  leerSesion,
  cerrarSesion,
  almacenEnMemoria,
  programarBarrido,
} from '../../src/services/sesiones.js';
import { prepararAudioParaSticker } from '../../src/lib/audioSticker.js';

/** Juego de sesiones: aquí se guarda la última búsqueda de cada persona. */
const JUEGO = 'stiksound';
/** Almacén propio: no depende de ginko-db, que no tiene clave-valor genérico. */
const bd = almacenEnMemoria();
programarBarrido(bd);

export default {
  command: ['stiksound', 'sks', 'stickerconsonido'],
  category: 'stickers',
  description: 'Crea stickers con sonido usando un sticker y un audio de MyInstants.',

  run: async ({ msg, sock, args = [], text = '', command, usedPrefix }) => {
    const sub = String(args[0] || '').toLowerCase();
  const prefijo = usedPrefix || '.';

    try {
      if (!text.trim() && !msg.quoted) return msg.reply(ayuda(usedPrefix, command));
      if (sub === 'estado' || sub === 'status') return msg.reply(resumenEstado());
      if (sub === 'sonido' || sub === 'audio') return await sacarSonido({ msg, sock });
      if (sub === 'buscar' || sub === 'search') {
      return await listar({ msg, consulta: args.slice(1).join(' ').trim(), prefijo, comando: command || 'sks' });
    }
      if (/^\d+$/.test(sub)) return await usarResultado({ msg, sock, indice: Number(sub) });

      return await ponerSonido({ msg, sock, consulta: text.trim() });
    } catch (e) {
      if (e instanceof ErrorMyInstants) return msg.reply(state('error', { detail: e.message }));
      return msg.reply(state('error', { detail: e?.message || 'algo salió mal' }));
    }
  },
};

// ═══════════════════════════════════════════════════════════════════
//  Buscar y listar (gastar datos es decisión de la persona, no mía)
// ═══════════════════════════════════════════════════════════════════

async function listar({ msg, consulta, prefijo = '.', comando = 'sks' }) {
  if (!consulta) {
    return msg.reply(state('usage', { usage: '.sks buscar <algo>', example: '.sks buscar vine boom' }));
  }
  await msg.react('🔎');
  const lista = await buscar(consulta);
  if (!lista.length) {
    return msg.reply(state('notfound', { what: consulta, hint: 'Prueba con otras palabras, o pega el enlace.' }));
  }

  // Se guarda para que la persona elija con «.sks 2» sin volver a buscar.
  // Caduca sola en 10 minutos (ver sesiones.js): no se acumula.
  await abrirSesion(bd, msg.senderId, JUEGO, { resultados: lista });

  const lineas = lista.map((r, i) => `│ ${i + 1}. ${r.nombre}`).join('\n');
  await msg.react('✅');
  return msg.reply(
    `┌─「 Resultados para «${consulta}」 」\n${lineas}\n│\n` +
    `│ ⌬ Responde al sticker y escribe \`${prefijo}${comando} <número>\`\n└─`,
  );
}

// ═══════════════════════════════════════════════════════════════════
//  Poner sonido
// ═══════════════════════════════════════════════════════════════════

async function ponerSonido({ msg, sock, consulta }) {
  const sticker = await conseguirSticker(msg);
  if (!sticker) return msg.reply(state('needQuote', { action: 'convertir en sticker con sonido' }));
  if (!consulta) {
    return msg.reply(state('usage', { usage: '.sks <sonido>', example: '.sks vine boom' }));
  }

  await msg.react('🔎');
  const sonido = await resolverSonido(consulta, msg.senderId);
  return await bajarYEnviar({ msg, sock, sticker, sonido });
}

async function usarResultado({ msg, sock, indice }) {
  const sesion = await leerSesion(bd, msg.senderId, JUEGO);
  if (!sesion?.resultados?.length) {
    return msg.reply(state('usage', { usage: '.sks buscar <algo>', example: '.sks buscar vine boom' }));
  }
  const elegido = sesion.resultados[indice - 1];
  if (!elegido) {
    return msg.reply(state('usage', {
      usage: `.sks 1..${sesion.resultados.length}`,
      example: '.sks 2',
    }));
  }

  const sticker = await conseguirSticker(msg);
  if (!sticker) return msg.reply(state('needQuote', { action: 'convertir en sticker con sonido' }));

  await cerrarSesion(bd, msg.senderId, JUEGO);
  return await bajarYEnviar({ msg, sock, sticker, sonido: elegido });
}

/** De texto o enlace a { nombre, url }. */
async function resolverSonido(consulta, usuario) {
  if (/^https?:\/\//i.test(consulta)) {
    const interpretado = interpretarEnlace(consulta);
    if (interpretado.requiereResolucion) {
      // Es la página del sonido, no el MP3. Se busca por el slug.
      const lista = await buscar(slugALectura(interpretado.slug));
      if (!lista.length) throw new ErrorMyInstants('Ese enlace no tiene un sonido descargable.', { paso: 'enlace' });
      return lista[0];
    }
    return { nombre: 'tu enlace', url: interpretado.directo };
  }

  const lista = await buscar(consulta);
  if (!lista.length) throw new ErrorMyInstants(`No encontré «${consulta}» en MyInstants.`, { paso: 'vacio' });
  if (lista.length > 1) await abrirSesion(bd, usuario, JUEGO, { resultados: lista });
  return lista[0];
}

/** Descarga el audio, lo normaliza, lo sube y manda el sticker envuelto. */
async function bajarYEnviar({ msg, sock, sticker, sonido }) {
  await msg.react('⬇️');
  const bajado = await bajarSonido(sonido.url);

  let preparado;
  try {
    preparado = await prepararAudioParaSticker(bajado.ruta);
  } finally {
    await borrarTemporal(bajado.ruta).catch(() => {});
  }

  await msg.react('🎧');
  try {
    return await enviar({ msg, sock, sticker, preparado, sonido });
  } finally {
    // El Ogg normalizado también es temporal: sin esto se acumula un
    // archivo por sticker y en Termux se nota en pocos días.
    await borrarTemporal(preparado.ruta).catch(() => {});
  }
}

export async function enviar({ msg, sock, sticker, preparado, sonido }, {
  prepararMedio = prepareWAMessageMedia, generarMensaje = generateWAMessageFromContent,
} = {}) {
  // ── 1. Subir el audio ─────────────────────────────────────────────
  // El mensaje no lleva los bytes: lleva la referencia a un medio que ya
  // tiene que estar en los servidores de WhatsApp.
  let audioSubido;
  try {
    audioSubido = await prepararMedio(
      { audio: preparado.buffer, mimetype: MIMETYPE_AUDIO, ptt: false, seconds: preparado.segundos },
      { upload: sock.waUploadToServer },
    );
  } catch (e) {
    await msg.react('⚠️');
    // Se manda el sticker mudo antes que dejar a la persona sin nada.
    await sock.sendMessage(msg.chatId, { sticker: sticker.buffer }, { quoted: msg.full });
    return msg.reply(state('error', {
      detail: `no pude subir el audio (${e?.message || e}); te mando el sticker sin sonido`,
    }));
  }

  if (!audioSubido?.audioMessage) {
    await msg.react('⚠️');
    return msg.reply(state('error', { detail: 'WhatsApp no devolvió el audio subido; prueba otra vez' }));
  }
  const audioBytes = proto.Message.AudioMessage.encode(audioSubido.audioMessage).finish();

  // ── 2. Construir el mensaje y envolverlo ──────────────────────────
  const stickerSubido = await prepararMedio(
    { sticker: sticker.buffer }, { upload: sock.waUploadToServer },
  );
  if (!stickerSubido?.stickerMessage?.mediaKey || !stickerSubido.stickerMessage.directPath) {
    throw new Error("WhatsApp no devolvió el sticker subido; no se envió el mensaje");
  }
  stickerSubido.stickerMessage.isAnimated = sticker.animado;
  const mensaje = await generarMensaje(
    msg.chatId,
    stickerSubido,
    { userJid: sock.user?.id, quoted: msg.full },
  );

  mensaje.message = prepararEnvio(mensaje.message, audioBytes, { emoji: '🔊' });
  await sock.relayMessage(msg.chatId, mensaje.message, { messageId: mensaje.key.id });

  await msg.react('✅');
  const seg = Math.round(preparado.segundos) || '?';
  return msg.reply(state('success', {
    text: `Sticker con sonido enviado · «${sonido.nombre}» · ${seg}s` +
      (preparado.recortado ? ' (recortado a lo que acepta WhatsApp)' : ''),
  }));
}

// ═══════════════════════════════════════════════════════════════════
//  Sacar el sonido del sticker citado
// ═══════════════════════════════════════════════════════════════════

export async function sacarSonido({ msg, sock }, { descargarMedio = downloadContentFromMessage } = {}) {
  if (!msg.quoted) return msg.reply(state('needQuote', { action: 'sacar el sonido' }));

  // El audio sólo existe en el cable: se guardó en el buzón en el momento
  // de decodificar el mensaje (ver patchStickerSonido.js). Se busca por el
  // id del mensaje citado y, si no, por la huella del propio sticker.
  const id = msg.quoted.id || msg.quoted.stanzaId;
  let datos = recogerAudio(id);

  if (!datos) {
    // Segunda vía: la huella del sticker citado. Es la clave que usa el
    // buzón cuando el id del mensaje no coincide.
    const sha = msg.quoted.msg?.fileSha256 || msg.quoted.message?.stickerMessage?.fileSha256;
    if (sha) datos = recogerAudio(hexDe(sha));
  }

  if (!datos) {
    return msg.reply(state('notfound', {
      what: 'sonido en ese sticker',
      hint: 'O no trae, o llegó antes de activar el parche (`.sks estado`).',
    }));
  }

  const audioMessage = proto.Message.AudioMessage.decode(datos.audio);
  if (!audioMessage.mediaKey || (!audioMessage.directPath && !audioMessage.url)) {
    throw new Error('El sticker no contiene una referencia de audio válida');
  }
  await msg.react('🎧');
  const stream = await descargarMedio(audioMessage, 'audio');
  const trozos = [];
  let bytes = 0;
  for await (const trozo of stream) {
    bytes += trozo.length;
    if (bytes > 8 * 1024 * 1024) { stream.destroy?.(); throw new Error('El audio supera 8 MB'); }
    trozos.push(trozo);
  }
  if (!bytes) throw new Error('WhatsApp devolvió un audio vacío');
  await sock.sendMessage(
    msg.chatId,
    { audio: Buffer.concat(trozos), mimetype: MIMETYPE_AUDIO, ptt: true },
    { quoted: msg.full },
  );
  await msg.react('✅');
  return msg.reply(state('success', { text: `Ahí tienes el sonido${datos.emoji ? ` ${datos.emoji}` : ''}.` }));
}

// ═══════════════════════════════════════════════════════════════════
//  Utilidades
// ═══════════════════════════════════════════════════════════════════

/**
 * Consigue el sticker al que se le va a poner el sonido.
 *
 * Usa el contrato real: `msg.quoted.msg` es el contenido del medio y
 * `msg.quoted.mimetype` dice si es webp. `msg.download()` baja el medio del
 * mensaje PROPIO del comando (por si adjuntan el sticker con el comando).
 */
async function conseguirSticker(msg) {
  const q = msg.quoted;
  if (q) {
    const mime = q.mimetype || q.msg?.mimetype || '';
    if (!/webp/i.test(mime)) return null; // citaron otra cosa
    const buffer = await q.download?.();
    if (!buffer || !buffer.length) return null;
    return { buffer: Buffer.from(buffer), animado: Boolean(q.msg?.isAnimated) };
  }

  const propio = msg.message?.stickerMessage;
  if (propio) {
    const buffer = await msg.download?.();
    if (!buffer || !buffer.length) return null;
    return { buffer: Buffer.from(buffer), animado: Boolean(propio.isAnimated) };
  }
  return null;
}

function hexDe(bytes) {
  try {
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return '';
  }
}

function slugALectura(slug) {
  return String(slug).replace(/-/g, ' ').replace(/\b\d{3,}\b/g, '').trim();
}

function resumenEstado() {
  return estaInstalado()
    ? state('success', { text: 'El parche de stickers con sonido está puesto: se pueden enviar y leer.' })
    : state('error', { detail: 'el parche NO está puesto; reinicia el bot (mira el log al arrancar)' });
}

function ayuda(prefijo = '.', comando = 'sks') {
  return [
    '┌─「 Stickers con sonido 」',
    '│',
    `│ ⌬ ${prefijo}${comando} buscar <texto>`,
    '│   Busca sonidos en MyInstants.',
    `│ ⌬ ${prefijo}${comando} <texto>`,
    '│   Busca y usa el primero (responde al sticker).',
    `│ ⌬ ${prefijo}${comando} <número>`,
    '│   Usa un resultado de la búsqueda anterior.',
    `│ ⌬ ${prefijo}${comando} <enlace de MyInstants>`,
    '│   Usa ese sonido directamente.',
    `│ ⌬ ${prefijo}${comando} sonido`,
    '│   Saca el audio de un sticker con sonido.',
    `│ ⌬ ${prefijo}${comando} estado`,
    '│   Comprueba que el parche esté activo.',
    '│',
    '│ ⓘ  El audio dura como mucho 20 s; lo demás se recorta.',
    '└─',
  ].join('\n');
}
