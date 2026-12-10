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
  command: ['join', 'unir'],
  category: 'socket',
  description: 'Unir el bot a un grupo.',
  run: async ({ msg, sock, args }) => {
    const idBot = botJid(sock);
    const config = db.getSettings(idBot) || {};
    const isOwner2 = [idBot, ...(config.owner ? [config.owner] : []), ...global.owner.map(num => num + '@s.whatsapp.net')].includes(msg.sender);
    if (!isOwner2) return msg.reply(global.mess.socket);
    if (!args[0]) return msg.reply('《✧》 Ingresa el enlace del grupo para unir el bot.');
    const linkRegex = /chat\.whatsapp\.com\/([0-9A-Za-z]{20,24})/i;
    const match = args[0].match(linkRegex);
    if (!match || !match[1]) {
      return msg.reply('《✧》 El enlace ingresado no es válido o está incompleto.');
    }
    try {
      const inviteCode = match[1];
      await sock.groupAcceptInvite(inviteCode);
      await sock.reply(msg.chat, `❀ ${config.botname || 'Bot'} se ha unido exitosamente al grupo.`, msg);
    } catch (e) {
      const errMsg = String(e.message || e);
      if (errMsg.includes('not-authorized') || errMsg.includes('requires-admin')) {
        await msg.reply('《✧》 La unión requiere aprobación de administrador. Espera a que acepten tu solicitud.');
      } else if (errMsg.includes('not-in-group') || errMsg.includes('removed')) {
        await msg.reply('《✧》 No se pudo unir al grupo porque el bot fue eliminado recientemente.');
      } else {
        await msg.reply('《✧》 No se pudo unir al grupo, verifica el enlace o los permisos.');
      }
    }
  },
};