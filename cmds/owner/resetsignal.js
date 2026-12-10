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
//  resetsignal.js — Purga quirúrgica de llaves Signal desincronizadas
//
//  Cuando un grupo queda con mensajes que aparecen como "enviando…"
//  pero no se dibujan (sender-key desincronizada tras un corte o
//  rollback), este comando borra SOLO `sender-key` y
//  `sender-key-memory` (y opcionalmente `session` 1:1 con `full`) y
//  vacía la caché RAM del keyStore. NUNCA toca `creds` ni `pre-key`,
//  así que no desvincula el bot ni requiere reiniciar.
// ═══════════════════════════════════════════════════════════════════

export default {
  name: "resetsignal",
  aliases: ["fixsignal", "clearsenderkeys"],
  category: "owner",
  description: "Renueva las llaves Signal del grupo (o todas) sin desvincular el bot",
  usage: ".resetsignal [aqui | todos | full]",
  cooldown: 2,
  priority: true,
  ownerOnly: true,
  groupOnly: false,
  adminOnly: false,

  async handler(sock, ctx) {
    if (typeof sock?.resetSignalKeys !== "function") {
      return "⚠️ Este conector no expone `resetSignalKeys` (sesión no inicializada con SQLite).";
    }

    const arg = String(ctx.arg || "").trim().toLowerCase();
    const modoFull = arg === "full" || arg === "todo" || arg === "all";
    const modoTodos = arg === "todos" || modoFull || !ctx.isGroup;
    const chatJid = modoTodos ? "" : ctx.chatId;

    const res = sock.resetSignalKeys({ chatJid, includeSessions: modoFull });
    if (typeof sock.uploadPreKeysToServerIfRequired === "function") {
      await sock.uploadPreKeysToServerIfRequired().catch(() => {});
    }

    const alcance = chatJid ? "este grupo" : "todos los grupos";
    const extra = modoFull ? `\n│  🔑 Sesiones 1:1 purgadas › ${res.sessions}` : "";
    return (
      "╭───「 🔐 *SIGNAL RENOVADO* 」───\n" +
      `│  📂 Alcance › ${alcance}\n` +
      `│  🧹 Sender-keys purgadas › ${res.senderKeys}${extra}\n` +
      "│  ✅ Credenciales (`creds`) intactas\n" +
      "│  ⚡ El próximo mensaje renegocia llave fresca\n" +
      "╰────「 反魂 」────"
    );
  },
};
