/**
 * Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
 * Copyright (C) 2026 riokuroxi-svg
 * SPDX-License-Identifier: AGPL-3.0-only
 */
// Inspección de enlaces sin hacer peticiones de red (a prueba de SSRF).
import { sendInteractive, quickReply, ctaCopy, ctaUrl } from "#interactive";
import { inspeccionarEnlace } from "#lib/herramientas-shin";

export default {
  command: ["urlinfo", "inspeccionar", "analizarurl", "linkinfo"],
  category: "utils",
  description: "Inspecciona un enlace sin abrirlo 🔎",
  run: async ({ msg, sock, text, usedPrefix }) => {
    if (!text.trim()) {
      const cuerpo =
        `🔎 *Inspector de enlaces*\n\n` +
        `> ${usedPrefix}urlinfo https://ejemplo.com/ruta?a=1\n\n` +
        `Muestra dominio, puerto, ruta y parámetros **sin descargar nada** y ` +
        `avisa si lleva credenciales o apunta a una red interna.`;
      return sendInteractive(sock, msg.chat, {
        body: cuerpo,
        footer: "Cero peticiones de red",
        buttons: [quickReply("📦 Herramientas", "shintools")],
        quoted: msg.full || msg,
        fallbackText: cuerpo,
      });
    }
    const r = inspeccionarEnlace(text.trim().split(/\s+/)[0]);
    if (!r.valido) return msg.reply(`⚠️ ${r.motivo}`);
    const cuerpo =
      `🔎 *Análisis del enlace*\n\n` +
      `· *Protocolo:* ${r.protocolo}\n` +
      `· *Dominio:* ${r.host}\n` +
      `· *Puerto:* ${r.puerto}\n` +
      `· *Ruta:* ${r.ruta.slice(0, 200)}\n` +
      `· *Parámetros:* ${r.parametros.length ? r.parametros.slice(0, 12).join(", ") : "ninguno"}\n` +
      (r.avisos.length ? `\n⚠️ *Avisos:*\n${r.avisos.map((a) => "· " + a).join("\n")}` : `\n✅ Sin avisos evidentes.`);
    const botones = [ctaCopy("📋 Copiar dominio", r.host)];
    if (!r.ipPrivada && !r.credenciales) botones.push(ctaUrl("🌐 Abrir enlace", text.trim().split(/\s+/)[0]));
    botones.push(quickReply("📦 Herramientas", "shintools"));
    await sendInteractive(sock, msg.chat, {
      body: cuerpo,
      footer: "No se hizo ninguna petición",
      buttons: botones,
      quoted: msg.full || msg,
      fallbackText: cuerpo,
    });
  },
};
