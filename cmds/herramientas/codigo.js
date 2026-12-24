/**
 * Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
 * Copyright (C) 2026 riokuroxi-svg
 * SPDX-License-Identifier: AGPL-3.0-only
 */
// Transformador de texto local con resultados copiables.
import { sendInteractive, quickReply, ctaCopy } from "#interactive";
import { transformarTexto } from "#lib/herramientas-shin";

const GUARDADOS = new Map();
const TTL_MS = 10 * 60 * 1000;
const MAX_TEXTO = 2000;

function recordar(chat, texto) {
  const ahora = Date.now();
  for (const [k, v] of GUARDADOS) if (ahora - v.fecha > TTL_MS || GUARDADOS.size > 500) GUARDADOS.delete(k);
  GUARDADOS.set(chat, { texto, fecha: ahora });
}

export default {
  command: ["codigo", "texto", "codificar"],
  category: "utils",
  description: "Base64, URL, hex, SHA-256 y estadísticas de texto 🔤",
  run: async ({ msg, sock, args, text, usedPrefix }) => {
    const chat = msg.chat;
    const modos = ["b64", "unb64", "url", "unurl", "hex", "unhex", "invertir", "sha256", "stats"];
    const primer = (args[0] || "").toLowerCase();

    // .codigo b64 <texto>  o  .codigo <texto> (guarda y ofrece botones)
    const modoDirecto = modos.includes(primer);
    const contenido = modoDirecto ? args.slice(1).join(" ") : text.trim();
    const modo = modoDirecto ? primer : "b64";
    if (!contenido) {
      const guardado = GUARDADOS.get(chat);
      if (guardado) {
        const cuerpo = `🔤 *Texto guardado* (${guardado.texto.length} caracteres)\n\n> ${guardado.texto.slice(0, 300)}\n\nElige la transformación:`;
        return sendInteractive(sock, chat, {
          body: cuerpo,
          footer: "Caduca en 10 min · todo local",
          buttons: [
            quickReply("📦 Base64", "codigo:b64"),
            quickReply("🔗 URL", "codigo:url"),
            quickReply("🔢 SHA-256", "codigo:sha256"),
          ],
          quoted: msg.full || msg,
          fallbackText: cuerpo,
        });
      }
      const cuerpo =
        `🔤 *Caja de texto de Shin*\n\n` +
        `> ${usedPrefix}codigo <texto> →guarda el texto y ofrece botones\n` +
        `> ${usedPrefix}codigo b64 <texto> → directo a Base64\n\n` +
        `Modos: ${modos.join(", ")}.`;
      return sendInteractive(sock, chat, {
        body: cuerpo,
        footer: "Base64 · URL · Hex · SHA-256 · stats",
        buttons: [quickReply("📦 Herramientas", "shintools"), ctaCopy("📋 Copiar ejemplo", `${usedPrefix}codigo hola shin`)],
        quoted: msg.full || msg,
        fallbackText: cuerpo,
      });
    }
    if (contenido.length > MAX_TEXTO) return msg.reply(`⚠️ El texto pasa de ${MAX_TEXTO} caracteres.`);
    if (!modoDirecto) recordar(chat, contenido);

    let r;
    try { r = transformarTexto(contenido, modo); }
    catch (e) { return msg.reply(`⚠️ ${e.message}`); }
    const cuerpo = `🔤 *${r.titulo}*\n\n\`\`\`${r.resultado.slice(0, 1800)}\`\`\``;
    await sendInteractive(sock, chat, {
      body: cuerpo,
      footer: "Procesado localmente · Shin-MD",
      buttons: [
        ctaCopy("📋 Copiar resultado", r.resultado.slice(0, 4000)),
        quickReply("🔄 Otra transformación", "codigo"),
        quickReply("📦 Herramientas", "shintools"),
      ],
      quoted: msg.full || msg,
      fallbackText: cuerpo,
    });
  },
};
