/**
 * Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
 * Copyright (C) 2026 riokuroxi-svg
 * SPDX-License-Identifier: AGPL-3.0-only
 */
// Conversor de unidades del mismo sistema (longitud, masa, tiempo, datos, área, temperatura).
import { sendInteractive, quickReply, ctaCopy } from "#interactive";
import { convertirUnidad } from "#lib/herramientas-shin";

export default {
  command: ["conv", "convertir", "unidades", "convert"],
  category: "utils",
  description: "Convierte unidades con botones 📐",
  run: async ({ msg, sock, args, text, usedPrefix }) => {
    if (args.length < 3) {
      const cuerpo =
        `📐 *Conversor de unidades*\n\n` +
        `> ${usedPrefix}conv <número> <de> <a>\n\n` +
        `Ejemplos:\n` +
        `· ${usedPrefix}conv 10 km mi\n` +
        `· ${usedPrefix}conv 100 C F\n` +
        `· ${usedPrefix}conv 2 GB MB\n` +
        `· ${usedPrefix}conv 5 lb kg\n\n` +
        `Familias: longitud, masa, temperatura, tiempo, datos y área.`;
      return sendInteractive(sock, msg.chat, {
        body: cuerpo,
        footer: "Sin conexiones externas",
        buttons: [quickReply("📦 Herramientas", "shintools"), ctaCopy("📋 Copiar ejemplo", `${usedPrefix}conv 10 km mi`)],
        quoted: msg.full || msg,
        fallbackText: cuerpo,
      });
    }
    let r;
    try { r = convertirUnidad(args[0], args[1], args[2]); }
    catch (e) { return msg.reply(`⚠️ ${e.message}`); }
    const resultado = String(r.valor);
    const cuerpo = `📐 *${r.categoria}*\n\n> ${args[0]} ${r.desde} = *${resultado} ${r.hasta}*`;
    await sendInteractive(sock, msg.chat, {
      body: cuerpo,
      footer: "Conversor · Shin-MD",
      buttons: [ctaCopy("📋 Copiar resultado", `${resultado} ${r.hasta}`), quickReply("📐 Otra conversión", "conv"), quickReply("📦 Herramientas", "shintools")],
      quoted: msg.full || msg,
      fallbackText: cuerpo,
    });
  },
};
