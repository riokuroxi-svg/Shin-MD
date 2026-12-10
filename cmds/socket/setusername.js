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
  command: ['setusername'],
  category: 'socket',
  description: 'Cambiar el nombre de usuario del bot.',
  run: async ({ msg, sock, args, usedPrefix, command }) => {
    const idBot = botJid(sock);
    const config = db.getSettings(idBot) || {};
    const isOwner2 = [idBot, ...(config.owner ? [config.owner] : []), ...global.owner.map(num => num + '@s.whatsapp.net')].includes(msg.sender);
    if (!isOwner2) return msg.reply(global.mess.socket);
    const value = args.join(' ').trim();
    if (!value) return msg.reply(`✎ Debes escribir un nombre de usuario valido.\n> Ejemplo: *${usedPrefix + command} Ginko-MD*`);
    await sock.updateProfileName(value);
    return msg.reply(`✿ El nombre de usuario del bot ha sido actualizado a *${value}*!`);
  },
};