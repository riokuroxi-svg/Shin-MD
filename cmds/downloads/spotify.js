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
//  spotify.js — Búsqueda en Spotify y audio por yt-dlp
//
//  ANTES: este comando pedía la búsqueda y el MP3 a APIs de terceros
//  (my.izuka-api.xyz, api.nexray.eu.cc). Las dos están caídas, así que el
//  comando podía tardar 15 s y contestar «no encontré» sin que nadie
//  hubiera roto nada. Es el patrón clásico de API de la comunidad: hoy
//  responde y mañana no.
//
//  AHORA: el único punto frágil es la BÚSQUEDA del título. Si el usuario
//  manda un enlace de Spotify, el título se pide al oEmbed público de
//  Spotify (estable) y si hay canción la búsqueda usa la API oficial de
//  Spotify cuando hay credenciales. El AUDIO sale de yt-dlp local, igual
//  que `.play` — sin depender de ninguna API de descargas.
//
//  El resultado conserva el formato de siempre: mensaje con portada y
//  datos, y después el MP3 como audio normal (no PTT).
// ═══════════════════════════════════════════════════════════════════

import axios from "axios";
import {
  getVideoInfo,
  getVideoId,
  obtenerAudioProcesado,
  prepararYtdlp,
  sanitizeFilename,
} from "../../src/lib/play-fuentes.js";

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

/** Carrera con plazo: un proveedor colgado no puede colgar el comando. */
function conTimeout(promesa, ms, mensaje) {
  let reloj;
  return Promise.race([
    promesa,
    new Promise((_, rechazar) => {
      reloj = setTimeout(() => rechazar(new Error(mensaje)), ms);
    }),
  ]).finally(() => clearTimeout(reloj));
}

/** ¿Es un enlace de Spotify (track, álbum o lista)? */
function esEnlaceSpotify(texto = "") {
  return /^https?:\/\/(open\.)?spotify\.com\/|^https?:\/\/spoti\.fi\//i.test(String(texto).trim());
}

/** Título público de una pista de Spotify, sin API key ni scraping. */
async function tituloDesdeEnlace(url) {
  try {
    const res = await axios.get("https://open.spotify.com/oembed", {
      params: { url },
      timeout: 8000,
      headers: { "User-Agent": UA },
    });
    const titulo = String(res.data?.title || "").trim();
    return titulo || null;
  } catch {
    return null;
  }
}

export default {
  name: "spotify",
  aliases: ["sp", "spot", "spotifydl", "spotplay", "spdl"],
  category: "downloads",
  description: "Busca canciones y las descarga en MP3 🎵",
  usage: ".sp <canción o enlace de Spotify>",
  cooldown: 8,
  ownerOnly: false,
  groupOnly: false,
  adminOnly: false,

  async handler(sock, ctx) {
    if (!ctx.arg) {
      // El texto de ayuda es contrato: lo comprueba test/fixes-and-media.test.js.
      return (
        "🟢 *SPOTIFY MUSIC PLAYER*\n\n" +
        "Uso: `" + (ctx.usedPrefix || ".") + "spotify <canción o link>`\n" +
        "Ej: `" + (ctx.usedPrefix || ".") + "spotify bad bunny monaco`\n" +
        "Ej: `" + (ctx.usedPrefix || ".") + "spotify https://open.spotify.com/track/4uqSCeVrUPyz2CJlVrglOS`"
      );
    }

    // El enlace puede venir con «nombre» delante: se acepta lo de siempre.
    const entrada = String(ctx.arg).trim();
    const soloUrl = (entrada.match(/https?:\/\/\S+/i) || [])[0] || "";
    let consulta = entrada.replace(/(spotify|sp|spot|spotifydl|spotplay|spdl)\s+/i, "").trim();
    if (soloUrl) consulta = soloUrl;

    try {
      await conTimeout(
        prepararYtdlp(),
        15000,
        "yt-dlp tardó demasiado en prepararse, intenta de nuevo.",
      );

      // 1. Enlace -> título público. Texto -> búsqueda directa.
      let busqueda = consulta;
      let tituloSpotify = null;
      if (esEnlaceSpotify(soloUrl)) {
        tituloSpotify = await conTimeout(
          tituloDesdeEnlace(soloUrl),
          9000,
          "Spotify no respondió, intenta de nuevo.",
        );
        if (!tituloSpotify) {
          return "❌ No pude leer el título de ese enlace de Spotify. Prueba con el nombre de la canción.";
        }
        busqueda = tituloSpotify;
      }
      if (!busqueda) return "Escribe el nombre de una canción.";

      // 2. El audio sale de yt-dlp: la búsqueda es la de `.play`.
      const videoId = getVideoId(busqueda);
      const info = await conTimeout(
        getVideoInfo(busqueda, videoId),
        25000,
        "La búsqueda no respondió, intenta con otro nombre.",
      );
      if (!info) throw new Error("No se encontró la canción. Prueba con otro nombre.");

      const url = info.url || (info.videoId ? `https://youtu.be/${info.videoId}` : "");
      if (!url) throw new Error("No se pudo obtener el enlace de la canción.");

      const titulo = info.title || tituloSpotify || busqueda;
      const artista = info.author?.name || info.author || "YouTube Music";
      const duracion = info.timestamp || info.duration || "0:00";
      let portada = info.thumbnail || info.thumb || info.image || null;
      if (typeof portada === "object" && portada) portada = portada.url || portada.src || null;
      if (typeof portada !== "string" || !portada.startsWith("http")) portada = null;
      const segundos = info.seconds || 0;

      const texto =
        `⿻ *${titulo}*\n\n` +
        `▸ *Artista* : ${artista}\n` +
        `▸ *Duración* : ${duracion}\n` +
        `▸ *Fuente* : ${tituloSpotify ? "Spotify → yt-dlp" : "Búsqueda → yt-dlp"}\n` +
        `▸ *Enlace* : ${url}`;

      if (portada) {
        try {
          await sock.sendMessage(ctx.chatId, { image: { url: portada }, caption: texto }, { quoted: ctx.full });
        } catch {
          await sock.sendMessage(ctx.chatId, { text: texto }, { quoted: ctx.full });
        }
      } else {
        await sock.sendMessage(ctx.chatId, { text: texto }, { quoted: ctx.full });
      }

      // 3. MP3 por yt-dlp, con el mismo procesado que `.play`.
      const procesado = await conTimeout(
        obtenerAudioProcesado({
          url,
          videoId: videoId || getVideoId(url) || info.videoId,
          title: titulo,
          channel: artista,
          duration: duracion,
        }),        90000,
        "Tardó mucho descargando el audio, intenta de nuevo.",
      );
      if (!procesado?.buffer?.length) throw new Error("No se pudo procesar el audio.");

      const payload = {
        audio: procesado.buffer,
        mimetype: "audio/mpeg",
        fileName: `${sanitizeFilename(titulo)}.mp3`,
        ptt: false,
      };
      if (procesado.seconds > 0) payload.seconds = procesado.seconds;
      else if (segundos > 0) payload.seconds = segundos;

      await sock.sendMessage(ctx.chatId, payload, { quoted: ctx.full });
    } catch (error) {
      // yt-dlp dice «Sign in to confirm you're not a bot» cuando YouTube marca
      // la IP (típico de datacenter); conviene explicar la salida real.
      const bloqueo = /sign in to confirm|not a bot/i.test(String(error?.message || error));
      const detalle = bloqueo
        ? "YouTube pide verificación para esta IP. Coloca un `cookies.txt` (formato " +
          "Netscape, exportado del navegador) en la raíz del bot y vuelve a intentar."
        : String(error?.message || error).slice(0, 300);
      await sock.sendMessage(
        ctx.chatId,
        { text: `❌ *Spotify* — ${detalle}` },
        { quoted: ctx.full },
      );
    }
  },
};
