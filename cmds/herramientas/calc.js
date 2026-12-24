/**
 * Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
 * Copyright (C) 2026 riokuroxi-svg
 * SPDX-License-Identifier: AGPL-3.0-only
 */
// Calculadora con analizador propio: nunca usa eval.
import { sendInteractive, quickReply, ctaCopy } from "#interactive";
import { evaluarExpresion } from "#lib/herramientas-shin";

export default {
  command: ["calc", "calculadora", "calcular", "cuenta"],
  category: "utils",
  description: "Calculadora segura con botones 🧮",
  run: async ({ msg, sock, text, usedPrefix }) => {
    if (!text.trim()) {
      const cuerpo =
        `🧮 *Calculadora de Shin*\n\n` +
        `Escribe la cuenta detrás del comando:\n` +
        `> ${usedPrefix}calc 2 + 3 * (4 - 1)\n` +
        `> ${usedPrefix}calc sqrt(144) + pi\n` +
        `> ${usedPrefix}calc max(10, 25) / 2\n\n` +
        `Acepta + - * / ^ % paréntesis y las funciones ` +
        `sqrt, abs, round, floor, ceil, log, min, max, pow (y las constantes pi, e).`;
      return sendInteractive(sock, msg.chat, {
        body: cuerpo,
        footer: "Sin eval · resultado copiable",
        buttons: [quickReply("📦 Herramientas", "shintools"), ctaCopy("📋 Copiar ejemplo", "2 + 3 * (4 - 1)")],
        quoted: msg.full || msg,
        fallbackText: cuerpo,
      });
    }
    let valor;
    try { valor = evaluarExpresion(text); }
    catch (e) { return msg.reply(`⚠️ ${e.message}`); }
    const resultado = String(valor);
    const cuerpo = `🧮 *Resultado*\n\n> \`${text.trim()}\`\n> *${resultado}*`;
    await sendInteractive(sock, msg.chat, {
      body: cuerpo,
      footer: "Calculadora · Shin-MD",
      buttons: [ctaCopy("📋 Copiar resultado", resultado), quickReply("🧮 Otra cuenta", "calc"), quickReply("📦 Herramientas", "shintools")],
      quoted: msg.full || msg,
      fallbackText: cuerpo,
    });
  },
};
