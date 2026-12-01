/**
 * Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
 * Copyright (C) 2026 riokuroxi-svg
 * SPDX-License-Identifier: AGPL-3.0-only
 * Parte de Shin-MD. Mantener este header es obligatorio por AGPL.
 */
// ═══════════════════════════════════════════════════════════════════
//  fotolive.js — Convierte cualquier vídeo en Foto Live (Motion Photo)
//
//  Uso:
//    · Responde a un vídeo con       .fotolive
//    · Envía un vídeo con texto      .fotolive [texto opcional]
//    · Prueba inmediata con asset    .fotolive demo
//
//  Protocolo nativo de WhatsApp (WAProto):
//    imageMessage (pairedMediaType = 5) + videoMessage (pairedMediaType = 6)
//    enlazados con messageAssociation.associationType = MOTION_PHOTO (12).
// ═══════════════════════════════════════════════════════════════════

import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { downloadContentFromMessage } from "baileys";
import { enviarFotoLive } from "#menu-kit/fotolive";
import { videoDelMenu, portadaLiveDelMenu, miniaturaDelMenu } from "#menu-media";
import { state, footer } from "#lib/theme";

const execFileAsync = promisify(execFile);

const MAX_SEGUNDOS = 60;
const MAX_BYTES = 16 * 1024 * 1024;

/**
 * Valida si un videoMessage es apto para Foto Live.
 * Pura y exportada para probarse sin red ni sesión.
 *
 * @param {object|null|undefined} videoMessage
 * @returns {{ok:boolean, motivo?:string, segundos?:number}}
 */
export function puedeSerFotoLive(videoMessage) {
  if (!videoMessage) return { ok: false, motivo: "sin video" };

  const segundos = Number(videoMessage.seconds || 0);
  if (segundos > MAX_SEGUNDOS) return { ok: false, motivo: "largo", segundos };

  const bytes = Number(videoMessage.fileLength || 0);
  if (bytes > MAX_BYTES) return { ok: false, motivo: "pesado", segundos };

  return { ok: true, segundos };
}

/** Descarga un videoMessage a Buffer. */
async function bajarVideo(videoMessage) {
  const stream = await downloadContentFromMessage(videoMessage, "video");
  const trozos = [];
  for await (const t of stream) trozos.push(t);
  return Buffer.concat(trozos);
}

/**
 * Extrae una portada JPEG nítida del vídeo.
 * 1) Intenta con `ffmpeg` (asíncrono, sin bloquear el event loop).
 * 2) Si `ffmpeg` no está instalado, usa `videoMessage.jpegThumbnail`
 *    (normalizado a JPEG con sharp si está disponible).
 */
async function extraerPortada(videoBuffer, videoMessage) {
  const stamp = `${Date.now()}_${Math.random().toString(16).slice(2, 8)}`;
  const tmpVid = path.join(os.tmpdir(), `shin_fl_${stamp}.mp4`);
  const tmpImg = path.join(os.tmpdir(), `shin_fl_${stamp}.jpg`);

  try {
    await fs.writeFile(tmpVid, videoBuffer);
    const seek = Number(videoMessage?.seconds || 0) >= 1 ? "00:00:00.5" : "00:00:00";
    try {
      await execFileAsync(
        "ffmpeg",
        ["-y", "-ss", seek, "-i", tmpVid, "-vframes", "1", "-q:v", "2", tmpImg],
        { timeout: 6000 },
      );
    } catch {
      await execFileAsync(
        "ffmpeg",
        ["-y", "-i", tmpVid, "-vframes", "1", "-q:v", "2", tmpImg],
        { timeout: 6000 },
      );
    }
    const extraida = await fs.readFile(tmpImg);
    if (extraida.length > 0) return extraida;
  } catch {
    // Sin ffmpeg o fallo al decodificar: probamos el respaldo con la miniatura del propio mensaje.
  } finally {
    await fs.unlink(tmpVid).catch(() => {});
    await fs.unlink(tmpImg).catch(() => {});
  }

  const thumbRaw = videoMessage?.jpegThumbnail;
  if (thumbRaw && thumbRaw.length > 0) {
    const thumbBuf = Buffer.isBuffer(thumbRaw) ? thumbRaw : Buffer.from(thumbRaw);
    try {
      const { default: sharp } = await import("sharp");
      return await sharp(thumbBuf).jpeg({ quality: 88 }).toBuffer();
    } catch {
      return thumbBuf;
    }
  }

  return null;
}

export default {
  name: "fotolive",
  aliases: ["livephoto", "livepic", "fotoanimada", "motionphoto"],
  category: "utils",
  description: "Convierte un vídeo en Foto Live (Motion Photo nativa de WhatsApp)",
  usage: ".fotolive (respondiendo a un vídeo, o .fotolive demo)",
  cooldown: 10,
  ownerOnly: false,
  groupOnly: false,
  adminOnly: false,

  async handler(sock, ctx) {
    const arg = (ctx.arg || "").trim();

    // ── Demo instantánea con los assets del propio menú ──
    if (arg.toLowerCase() === "demo") {
      const video = videoDelMenu();
      const portada = portadaLiveDelMenu();
      if (!video || !portada) {
        return "⚠️ No encontré los assets del menú (`assets/video/`) para la demo.";
      }
      try {
        await enviarFotoLive(sock, ctx.chatId, {
          imagen: portada.buffer,
          video: video.buffer,
          caption: "📷 *Foto Live (Motion Photo)*\n> Mantén pulsada o abre la imagen para ver la animación.",
          cita: ctx.full,
          miniatura: miniaturaDelMenu(),
          datosVideo: video.datos,
        });
        return null;
      } catch (e) {
        return state("error", { detail: e?.message }) + "\n" + footer();
      }
    }

    const video =
      ctx.replyMsg?.message?.videoMessage ||
      ctx.full?.message?.videoMessage ||
      null;

    if (!video) {
      return (
        state("needQuote", { action: "convertir en Foto Live" }) +
        `\n> Responde a un *vídeo* (máx. 60 s) o prueba con \`${ctx.usedPrefix || "."}fotolive demo\`.`
      );
    }

    const revision = puedeSerFotoLive(video);
    if (!revision.ok) {
      const avisos = {
        largo: `El vídeo dura *${revision.segundos}s* y el máximo son *60s*.`,
        pesado: "El vídeo pesa demasiado (más de 16 MB).",
        "sin video": "No encontré el vídeo.",
      };
      return `📷 *Foto Live*\n> ${avisos[revision.motivo] || "No se puede convertir."}`;
    }

    try {
      const buffer = await bajarVideo(video);
      const portada = await extraerPortada(buffer, video);
      if (!portada) {
        return "📷 *Foto Live*\n> No pude sacar una portada de ese vídeo (el servidor no tiene `ffmpeg` y el vídeo llegó sin miniatura).";
      }

      await enviarFotoLive(sock, ctx.chatId, {
        imagen: portada,
        video: buffer,
        caption: arg || "",
        cita: ctx.full,
        miniatura: portada,
      });
      return null;
    } catch (e) {
      return state("error", { detail: e?.message }) + "\n" + footer();
    }
  },
};
