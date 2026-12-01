/**
 * Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
 * Copyright (C) 2026 riokuroxi-svg
 * SPDX-License-Identifier: AGPL-3.0-only
 * Parte de Shin-MD. Mantener este header es obligatorio por AGPL.
 */
// ═══════════════════════════════════════════════════════════════════
//  menu-media.js — El vídeo, el audio y la tarjeta de oferta del menú
//
//  POR QUÉ EXISTE
//  ──────────────
//  En v3.7.18+ la miniatura del vídeo se generaba con `execFileSync`
//  DOS VECES por cada `.menu`: primero `ffmpeg -version` para ver si
//  existía (3 s de tope) y luego la extracción del fotograma (4 s).
//  Eso bloquecaba el bucle de eventos del bot y el comando tardaba
//  11–14 s. Coincide con las capturas del teléfono.
//
//  Aquí no se llama a ningún proceso externo:
//   · la miniatura es un ASSET fijo (assets/video/menu-thumb.jpg)
//   · las medidas (segundos, ancho, alto) se leen del propio MP4
//   · el audio ya viene codificado en ogg/opus mono
//
//  Todo se resuelve con `fs.readFileSync` + lectura de bytes.
// ═══════════════════════════════════════════════════════════════════

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import moment from "moment-timezone";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RAIZ = path.resolve(__dirname, "../../..");

const DIR_VIDEO = path.join(RAIZ, "assets/video");
const DIR_AUDIO = path.join(RAIZ, "assets/audio");
const DIR_MARCA = path.join(RAIZ, "assets/brand");

/**
 * Lee las cajas del MP4 y devuelve duración y medidas.
 * Sin ffmpeg, sin procesos, sin bloqueo: solo `Buffer` y `readUInt32BE`.
 *
 * Sin `seconds`, `width` y `height` el teléfono pinta la tarjeta como
 * ARCHIVO descargable («↓ 649 KB» en las capturas) en vez de vídeo.
 *
 * @param {Buffer} buf
 * @returns {{seconds:number,width:number,height:number}|null}
 */
export function datosDelVideo(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 32) return null;

  const caja = (pos) => {
    if (pos + 8 > buf.length) return null;
    const tamano = buf.readUInt32BE(pos);
    const tipo = buf.toString("latin1", pos + 4, pos + 8);
    return { tamano, tipo, cabecera: 8 };
  };

  // `moov` puede ir al principio (faststart) o al final del archivo.
  let moov = null;
  for (let p = 0; p + 8 <= buf.length; ) {
    const c = caja(p);
    if (!c || c.tamano < 8) break;
    if (c.tipo === "moov") {
      moov = { inicio: p + c.cabecera, fin: p + c.tamano };
      break;
    }
    p += c.tamano;
  }
  if (!moov) return null;

  let seconds = 0;
  let width = 0;
  let height = 0;

  for (let p = moov.inicio; p + 8 <= moov.fin; ) {
    const c = caja(p);
    if (!c || c.tamano < 8) break;

    if (c.tipo === "mvhd") {
      const version = buf.readUInt8(p + 8);
      if (version === 0) {
        const escala = buf.readUInt32BE(p + 20);
        const duracion = buf.readUInt32BE(p + 24);
        if (escala) seconds = Math.round(duracion / escala);
      } else {
        const escala = buf.readUInt32BE(p + 28);
        const duracion = Number(buf.readBigUInt64BE(p + 32));
        if (escala) seconds = Math.round(duracion / escala);
      }
    }

    if (c.tipo === "trak") {
      for (let q = p + c.cabecera; q + 8 <= p + c.tamano; ) {
        const t = caja(q);
        if (!t || t.tamano < 8) break;
        if (t.tipo === "tkhd") {
          const fin = q + t.tamano;
          const w = buf.readUInt32BE(fin - 8) / 65536;
          const h = buf.readUInt32BE(fin - 4) / 65536;
          if (w > 0 && h > 0) {
            width = Math.round(w);
            height = Math.round(h);
          }
        }
        q += t.tamano;
      }
    }

    p += c.tamano;
  }

  if (!seconds && !width) return null;
  return { seconds, width, height };
}

/** ¿Existe la ruta y es un archivo normal? */
function esArchivo(p) {
  try {
    return typeof p === "string" && fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

/**
 * El vídeo del menú, ya listo para `prepareWAMessageMedia`.
 *
 * `MENU_VIDEO_PATH` manda si está definido. Si no, se usa el primero de
 * la lista que exista. Si no hay ninguno, devuelve null y el menú sigue
 * con imagen o solo texto: nunca se rompe por falta de un asset.
 *
 * @returns {{buffer:Buffer, path:string, datos:object}|null}
 */
export function videoDelMenu() {
  const candidatos = [
    process.env.MENU_VIDEO_PATH,
    // Panorámicos primero: el vídeo 1:1 se recorta en el chat y se ve
    // como un cuadrado. Si no están los wide, cae a los cuadrados viejos
    // (y entonces se avisa en el log: assets viejos no rompen el menú).
    path.join(DIR_VIDEO, "menu-1-wide.mp4"),
    path.join(DIR_VIDEO, "menu-2-wide.mp4"),
    path.join(DIR_VIDEO, "menu-1.mp4"),
    path.join(DIR_VIDEO, "menu-2.mp4"),
  ].filter(Boolean);

  for (const p of candidatos) {
    if (!esArchivo(p)) continue;
    try {
      const buffer = fs.readFileSync(p);
      const datos = datosDelVideo(buffer) || {};
      return { buffer, path: p, datos };
    } catch {
      /* se prueba el siguiente */
    }
  }
  return null;
}

/**
 * La miniatura del vídeo del menú, como asset fijo (320×180 JPEG).
 *
 * Se extrae de un fotograma real (no del fotograma 0 en blanco) para
 * evitar el recuadro blanco en clientes sin auto-descarga y sin depender
 * de ffmpeg en tiempo de ejecución.
 */
export function miniaturaDelMenu() {
  const candidatos = [
    process.env.MENU_THUMB_PATH,
    path.join(DIR_VIDEO, "menu-thumb.jpg"),
    path.join(DIR_VIDEO, "menu-cover.jpg"),
  ].filter(Boolean);

  for (const p of candidatos) {
    if (!esArchivo(p)) continue;
    try {
      return fs.readFileSync(p);
    } catch {
      /* se prueba el siguiente */
    }
  }
  return null;
}

/**
 * Portada principal HD normal del `.menu` (sin Foto Live ni badge GIF).
 * Prioriza `MENU_COVER_PATH`, luego la portada oficial `assets/brand/waguri-main.jpg`,
 * y cae a `portadaLiveDelMenu()` o a la portada temática si faltara.
 *
 * @returns {{buffer:Buffer, path:string}|null}
 */
export function portadaPrincipalDelMenu() {
  const candidatos = [
    process.env.MENU_COVER_PATH,
    path.join(DIR_MARCA, "waguri-main.jpg"),
  ].filter(Boolean);

  for (const p of candidatos) {
    if (!esArchivo(p)) continue;
    try {
      return { buffer: fs.readFileSync(p), path: p };
    } catch {
      /* se prueba el siguiente */
    }
  }

  return portadaLiveDelMenu() || portadaDelMenu();
}

const ARCHIVO_POR_CATEGORIA = {
  anime: "waguri-pastel.jpg",
  gacha: "waguri-pastel.jpg",
  stickers: "waguri-pastel.jpg",
  profile: "waguri-pastel.jpg",
  info: "waguri-pastel.jpg",
  downloads: "waguri-invierno.jpg",
  economy: "waguri-invierno.jpg",
  utils: "waguri-invierno.jpg",
  utility: "waguri-invierno.jpg",
  main: "waguri-invierno.jpg",
  games: "waguri-pop.jpg",
  fun: "waguri-pop.jpg",
  group: "waguri-pop.jpg",
  socket: "waguri-pop.jpg",
  owner: "waguri-pop.jpg",
  nsfw: "waguri-pop.jpg",
  otros: "waguri-pop.jpg",
};

/**
 * Portada HD específica para cada categoría de menú (`.menu <cat>`,
 * `.menucat <cat>` y tarjetas del carrusel). Cae a la portada principal
 * si el archivo de esa categoría no está presente.
 *
 * @param {string} [categoria]
 * @returns {{buffer:Buffer, path:string, categoria:string}|null}
 */
export function portadaDeCategoria(categoria = "") {
  const cat = String(categoria || "").trim().toLowerCase();
  const archivo = ARCHIVO_POR_CATEGORIA[cat];
  if (archivo) {
    const p = path.join(DIR_MARCA, archivo);
    if (esArchivo(p)) {
      try {
        return { buffer: fs.readFileSync(p), path: p, categoria: cat };
      } catch {
        /* cae a principal */
      }
    }
  }
  const principal = portadaPrincipalDelMenu();
  return principal ? { ...principal, categoria: cat || "principal" } : null;
}

/**
 * Portada HD (640×360 JPEG) para el modo Foto Live (Motion Photo).
 * Cae a la miniatura o a la portada dibujada si falta el archivo HD.
 *
 * @returns {{buffer:Buffer, path:string}|null}
 */
export function portadaLiveDelMenu() {
  const candidatos = [
    process.env.MENU_LIVE_COVER_PATH,
    path.join(DIR_VIDEO, "menu-cover.jpg"),
    path.join(DIR_VIDEO, "menu-thumb.jpg"),
  ].filter(Boolean);

  for (const p of candidatos) {
    if (!esArchivo(p)) continue;
    try {
      return { buffer: fs.readFileSync(p), path: p };
    } catch {
      /* se prueba el siguiente */
    }
  }

  const portada = portadaDelMenu();
  return portada ? { buffer: portada.buffer, path: portada.path } : null;
}

/**
 * El audio del menú en ogg/opus mono, listo para nota de voz (`ptt`).
 *
 * Ya viene codificado: en tiempo de ejecución no hay ninguna conversión
 * ni proceso externo. WhatsApp acepta `audio/ogg; codecs=opus`.
 */
export function audioDelMenu() {
  const candidatos = [
    process.env.MENU_AUDIO_PATH,
    path.join(DIR_AUDIO, "menu-audio.ogg"),
  ].filter(Boolean);

  for (const p of candidatos) {
    if (!esArchivo(p)) continue;
    try {
      return { buffer: fs.readFileSync(p), path: p };
    } catch {
      /* se prueba el siguiente */
    }
  }
  return null;
}

/**
 * La tarjeta de oferta (`limited_time_offer`) que dibuja WhatsApp debajo
 * de la imagen del menú:
 *   🏷️ ¡Buenas Noches! 🌙   (o "Dashboard")
 *      Finaliza hoy a la(s) 11:59 p. m.   (opcional; apágalo con MENU_OFFER_EXPIRA=off)
 *      Código: SHIN-MD
 *
 * WhatsApp Android requiere `url` válida para renderizar esta tarjeta.
 */
export function tarjetaOferta(op = {}) {
  const sinExpira = String(process.env.MENU_OFFER_EXPIRA || "").trim().toLowerCase() === "off";
  let expira = op.expira;
  if (!sinExpira && expira === undefined) {
    const zona = process.env.BOT_TZ || process.env.TZ || "America/Mexico_City";
    expira = moment.tz(zona).hour(23).minute(59).second(0).millisecond(0).valueOf();
  }
  return {
    texto: op.texto || process.env.MENU_OFFER_TEXT || "Dashboard",
    codigo: op.codigo || process.env.MENU_OFFER_CODE || "SHIN-MD",
    url:
      op.url ||
      process.env.MENU_OFFER_URL ||
      globalThis.links?.channel ||
      "https://whatsapp.com/channel/0029VbDVFpSGJP89hfZUe522",
    ...(sinExpira ? {} : expira ? { expira } : {}),
    imagen: esArchivo(path.join(DIR_MARCA, "offer-dashboard.jpg"))
      ? path.join(DIR_MARCA, "offer-dashboard.jpg")
      : null,
  };
}

/**
 * La portada del menú según el tema elegido.
 *   MENU_TEMA=neon | pastel | noche  (por defecto: pastel de día,
 *   noche de noche). Si el archivo no está, devuelve null y el menú
 *   sigue con el vídeo o con texto: nunca se rompe por un asset.
 *
 * @param {Date} [fecha]
 * @returns {{buffer:Buffer, path:string}|null}
 */
export function portadaDelMenu(fecha = new Date()) {
  const pedido = String(process.env.MENU_TEMA || "").trim().toLowerCase();
  const porHora = fecha.getHours() >= 6 && fecha.getHours() < 19 ? "pastel" : "noche";
  const tema = pedido || porHora;
  const archivo =
    tema === "neon" ? "menu-neon.png"
    : tema === "noche" || tema === "noche-ciudad" ? "menu-noche-ciudad.png"
    : "menu-pastel.png";
  const p = path.join(DIR_MARCA, archivo);
  if (!esArchivo(p)) return null;
  try {
    return { buffer: fs.readFileSync(p), path: p, tema };
  } catch {
    return null;
  }
}

/** Las imágenes de marca disponibles (para cabeceras de categorías). */
export function arteDeCategoria() {
  try {
    return fs
      .readdirSync(DIR_MARCA)
      .filter((f) => /\.(jpe?g|png|webp)$/i.test(f))
      .map((f) => path.join(DIR_MARCA, f));
  } catch {
    return [];
  }
}

export default {
  datosDelVideo,
  videoDelMenu,
  miniaturaDelMenu,
  portadaPrincipalDelMenu,
  portadaDeCategoria,
  portadaLiveDelMenu,
  audioDelMenu,
  tarjetaOferta,
  arteDeCategoria,
  portadaDelMenu,
};
