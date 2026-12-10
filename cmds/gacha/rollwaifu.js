/**

· Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
· Copyright (C) 2026 riokuroxi-svg
· SPDX-License-Identifier: AGPL-3.0-only
·
· Este archivo está protegido. El uso de IA, traducción, refactorización o
· reescritura de código NO exime de las obligaciones de la licencia AGPL-3.0.
· Ver archivo NOTICE para más detalles.
  */
import db from "../../src/services/ginko-db.js";
import {
  flattenCharacters,
  getSeriesNameByCharacter,
  loadCharacters,
  tirarPersonajeGacha,
} from "#lib/gacha-shared";

const rollLocks = new Map();

function cleanOldLocks() {
  const now = Date.now();
  for (const [userId, lockTime] of rollLocks.entries()) {
    if (now - lockTime > 30000) rollLocks.delete(userId);
  }
}

// Precalentar caché al cargar el comando
loadCharacters().catch(() => {});

export default {
  command: ["rollwaifu", "rw", "roll"],
  category: "gacha",
  description: "Waifu o husbando aleatorio.",
  run: async ({ msg, sock, usedPrefix, command }) => {
    const userId = msg.sender;
    const chatId = msg.chat;
    cleanOldLocks();

    if (rollLocks.has(userId)) {
      const lockTime = rollLocks.get(userId);
      if (Date.now() - lockTime < 15000) return;
      rollLocks.delete(userId);
    }

    const chat = db.getChat(chatId);
    if (chat.adminonly || !chat.gacha) {
      return msg.reply(
        `ꕥ Los comandos de *Gacha* están desactivados en este grupo.\n\nUn *administrador* puede activarlos con el comando:\n» *${usedPrefix}gacha on*`,
      );
    }

    db.setCreate("chat_users", [chatId, userId], "lastRoll", 0);
    const me = db.getChatUser(chatId, userId);
    const now = Date.now();
    const cooldown = 15 * 60 * 1000;

    if (me.lastRoll && now < me.lastRoll) {
      const r = Math.ceil((me.lastRoll - now) / 1000);
      const min = Math.floor(r / 60);
      const sec = r % 60;
      let timeText = "";
      if (min > 0) timeText += `${min} minuto${min !== 1 ? "s" : ""} `;
      if (sec > 0 || timeText === "") timeText += `${sec} segundo${sec !== 1 ? "s" : ""}`;
      return msg.reply(`ꕥ Debes esperar *${timeText.trim()}* para usar *${usedPrefix}rw* de nuevo.`);
    }

    rollLocks.set(userId, now);
    try {
      await sock.sendMessage(chatId, { react: { text: "🎲", key: msg.key } });
    } catch {}

    try {
      const chars = await loadCharacters();
      const all = flattenCharacters(chars);

      if (!all.length) {
        try {
          await sock.sendMessage(chatId, { react: { text: "❌", key: msg.key } });
        } catch {}
        return msg.reply("❌ No hay personajes cargados en el catálogo (`core/characters.json`).");
      }

      const tirado = await tirarPersonajeGacha(all);
      if (!tirado) {
        try {
          await sock.sendMessage(chatId, { react: { text: "❌", key: msg.key } });
        } catch {}
        return msg.reply(
          "ꕥ Safebooru y Danbooru no devolvieron ninguna imagen esta vez.\n> Intenta de nuevo en un momento.",
        );
      }

      const { personaje: selected, imagen } = tirado;
      const id = String(selected.id);
      const source = getSeriesNameByCharacter(chars, selected.id);

      const charKey = chatId + "__" + id;
      if (!db.getCharacter(charKey)) {
        db.setCharacter(charKey, { name: String(selected.name || "Sin nombre") });
      } else if (!db.getCharacter(charKey)?.name) {
        db.setCharacter(charKey, { ...db.getCharacter(charKey), name: String(selected.name || "Sin nombre") });
      }

      const globalChar = db.getCharacter(id) || {};
      const chatChar = db.getCharacter(charKey) || {};
      chatChar.name = String(selected.name || "Sin nombre");
      chatChar.value = typeof globalChar.value === "number" ? globalChar.value : Number(selected.value) || 100;
      chatChar.votes = Number(chatChar.votes || globalChar.votes || 0);
      chatChar.reservedBy = userId;
      chatChar.reservedUntil = now + 20000;
      chatChar.expiresAt = now + 60000;
      db.setCharacter(charKey, chatChar);

      const claimedBy = chatChar?.user || null;
      const owner = claimedBy ? db.getUser(claimedBy)?.name || claimedBy.split("@")[0] : "desconocido";
      const caption =
        `❀ Nombre » *${chatChar.name}*\n` +
        `⚥ Género » *${selected.gender || "Desconocido"}*\n` +
        `✰ Valor » *${chatChar.value.toLocaleString()}*\n` +
        `♡ Estado » *${claimedBy ? `Reclamado por ${owner}` : "Libre"}*\n` +
        `❖ Fuente » *${source}*\u206c`;

      const sent = await sock.sendMessage(chatId, { image: imagen.buffer, caption }, { quoted: msg });

      if (!chat.rolls) chat.rolls = {};
      chat.rolls[sent.key.id] = {
        id,
        charKey,
        name: chatChar.name,
        expiresAt: chatChar.expiresAt,
        reservedBy: userId,
        reservedUntil: chatChar.reservedUntil,
      };
      db.setChat(chatId, "rolls", chat.rolls);
      db.setChatUser(chatId, userId, "lastRoll", now + cooldown);
      try {
        await sock.sendMessage(chatId, { react: { text: "✅", key: msg.key } });
      } catch {}
    } catch (e) {
      try {
        await sock.sendMessage(chatId, { react: { text: "❌", key: msg.key } });
      } catch {}
      await msg.reply(`> Ocurrió un error al ejecutar *${usedPrefix + command}*.\n> Error: *${e.message}*`);
    } finally {
      rollLocks.delete(userId);
    }
  },
};
