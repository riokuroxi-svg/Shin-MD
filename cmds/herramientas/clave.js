/**
 * Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
 * Copyright (C) 2026 riokuroxi-svg
 * SPDX-License-Identifier: AGPL-3.0-only
 */
// Contraseñas criptográficas sin sesgo: node:crypto randomInt.
import { sendInteractive, quickReply, ctaCopy } from "#interactive";
import { generarClave } from "#lib/herramientas-shin";

export default {
  command: ["clave", "password", "pass", "genclave"],
  category: "utils",
  description: "Genera una contraseña segura con botones 🔐",
  run: async ({ msg, sock, args, text, usedPrefix }) => {
    const longitud = args[0] && /^\d+$/.test(args[0]) ? Number(args[0]) : 20;
    const modo = (args[1] || args[0] || "full").toLowerCase();
    const modoValido = ["full", "facil", "pin"].includes(modo) ? modo : "full";
    if (text && !/^\d+(\s+(full|facil|pin))?$/i.test(text.trim())) {
      return msg.reply(`⚠️ Uso: ${usedPrefix}clave [longitud 6-64] [full|facil|pin]`);
    }
    let clave;
    try { clave = generarClave({ longitud, modo: modoValido }); }
    catch (e) { return msg.reply(`⚠️ ${e.message}`); }
    const cuerpo =
      `🔐 *Clave generada* (${clave.length} caracteres · modo ${modoValido})\n\n` +
      `> \`${clave}\`\n\n` +
      `_Guárdala en un gestor de contraseñas y no la compartas por grupos._`;
    await sendInteractive(sock, msg.chat, {
      body: cuerpo,
      footer: "Generada con crypto.randomInt",
      buttons: [
        ctaCopy("📋 Copiar clave", clave),
        quickReply("🔄 Otra clave", `clave ${clave.length} ${modoValido}`),
        quickReply("📦 Herramientas", "shintools"),
      ],
      quoted: msg.full || msg,
      fallbackText: cuerpo,
    });
  },
};
