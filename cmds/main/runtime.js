/**

· Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
· Copyright (C) 2026 riokuroxi-svg
· SPDX-License-Identifier: AGPL-3.0-only
·
· Este archivo está protegido. El uso de IA, traducción, refactorización o
· reescritura de código NO exime de las obligaciones de la licencia AGPL-3.0.
· Ver archivo NOTICE para más detalles.
  */
// Runtime — estado del bot

import os from "os";
import { enviarEstadoIntegrado, tabla, texto } from "../../src/lib/menu-kit/rich.js";
import { getVerifiedQuoted } from "../../src/lib/contextBuilder.js";

export default {
  name: "runtime",
  aliases: ["uptime"],
  category: "info",
  description: "Estado y tiempo de actividad del bot",
  usage: ".runtime",
  cooldown: 10,
  ownerOnly: false,
  groupOnly: false,
  adminOnly: false,

  async handler(sock, ctx, engine) {
    const uptime = engine.getUptime();
    const days = Math.floor(uptime / 86400000);
    const hours = Math.floor((uptime % 86400000) / 3600000);
    const minutes = Math.floor((uptime % 3600000) / 60000);
    const seconds = Math.floor((uptime % 60000) / 1000);
    const memMB = Math.round(process.memoryUsage().rss / 1048576);
    const risk = engine.getHealth().getStatus();
    const queue = engine.getSendQueue().length();

    const timeStr = (days ? days + "d " : "") + (hours ? hours + "h " : "") + minutes + "m " + seconds + "s";

    const riskEmoji = risk.score >= 80 ? "🔴" : risk.score >= 50 ? "🟠" : risk.score >= 20 ? "🟡" : "🟢";

    await enviarEstadoIntegrado(
      sock,
      ctx.chatId,
      [
        texto("📊 *Estado · 反魂 Shin-MD*"),
        tabla("Estado", [
          ["Campo", "Valor"],
          ["⏱️ Activo", timeStr],
          ["🧠 RAM", memMB + " MB"],
          ["🖥️ Node", process.version + " · " + process.platform],
          ["🛡️ Riesgo", riskEmoji + " " + risk.score + "% (" + risk.level + ")"],
          ["⏳ Cola", queue + " mensajes"],
          ["🏷️ Estado", engine.getStateName()],
        ]),
      ],
      {
        cita: getVerifiedQuoted(),
        botones: [
          { id: "ping", text: "⚡ Ping" },
          { id: "health", text: "🛡️ Salud" },
        ],
      },
    );
    return null;
  },
};
