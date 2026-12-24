/**
 * Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
 * Copyright (C) 2026 riokuroxi-svg
 * SPDX-License-Identifier: AGPL-3.0-only
 */
// Caja de herramientas original de Shin: un botón por utilidad.
import { sendInteractive, quickReply } from "#interactive";

export default {
  command: ["shintools", "herramientas", "cajashin", "tools"],
  category: "utils",
  description: "Abre la caja de herramientas de Shin con botones 🧰",
  run: async ({ msg, sock, usedPrefix }) => {
    const cuerpo =
      `🧰 *Caja de herramientas de Shin*\n\n` +
      `Todo funciona local, sin APIs de pago ni claves:\n` +
      `· *${usedPrefix}calc* <cuenta> — calculadora segura\n` +
      `· *${usedPrefix}clave* [6-64] [facil|pin] — generador de contraseñas\n` +
      `· *${usedPrefix}conv* <número> <de> <a> — conversiones de unidades\n` +
      `· *${usedPrefix}codigo* <texto> — Base64, URL, hex, hash y más\n` +
      `· *${usedPrefix}urlinfo* <enlace> — inspecciona un enlace sin abrirlo\n\n` +
      `Toca un botón para saltar directo a la herramienta.`;
    await sendInteractive(sock, msg.chat, {
      body: cuerpo,
      footer: "Shin-MD · herramientas originales",
      buttons: [
        quickReply("🧮 Calculadora", "calc"),
        quickReply("🔐 Generar clave", "clave"),
        quickReply("📐 Convertir", "conv"),
      ],
      quoted: msg.full || msg,
      fallbackText: cuerpo,
    });
  },
};
