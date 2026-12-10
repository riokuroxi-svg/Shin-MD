/**

· Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
· Copyright (C) 2026 riokuroxi-svg
· SPDX-License-Identifier: AGPL-3.0-only
·
· Este archivo está protegido. El uso de IA, traducción, refactorización o
· reescritura de código NO exime de las obligaciones de la licencia AGPL-3.0.
· Ver archivo NOTICE para más detalles.
  */
import { botJid } from "#serialize";
import db from '../../src/services/ginko-db.js';
export default {
  command: ['bot'],
  category: 'group',
  description: 'Activar o desactivar el bot en el grupo.',
  isAdmin: true,
  run: async ({ msg, sock, args }) => {
    const chat = db.getChat(msg.chat);
    const botId = botJid(sock);
    const botSettings = db.getSettings(botId) || {};
    const namebot = botSettings.namebot || 'Bot';
    const estado = chat.isBanned ? 1 : 0;
    if (args[0] === 'off') {
      if (estado) return msg.reply('《✧》 El *Bot* ya estaba *desactivado* en este grupo.');
      chat.isBanned = 1;
      db.setChat(msg.chat, 'isBanned', 1);
      return msg.reply(`《✧》 Has *Desactivado* a *${namebot}* en este grupo.`);
    }
    if (args[0] === 'on') {
      if (!estado) return msg.reply(`《✧》 *${namebot}* ya estaba *activado* en este grupo.`);
      chat.isBanned = 0;
      db.setChat(msg.chat, 'isBanned', 0);
      return msg.reply(`《✧》 Has *Activado* a *${namebot}* en este grupo.`);
    }
    return msg.reply(`*✿ Estado de ${namebot} (｡•́‿•̀｡)*\n✐ *Actual ›* ${estado ? '✗ Desactivado' : '✓ Activado'}\n\n✎ Puedes cambiarlo con:\n> ● _Activar ›_ *bot on*\n> ● _Desactivar ›_ *bot off*`);
  },
};