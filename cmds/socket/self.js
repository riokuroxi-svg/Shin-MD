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
  command: ['self', 'antiprivado', 'desactivarprivado'],
  category: 'socket',
  description: 'Hacer privado o público tu bot.',
  run: async ({ msg, sock, args, command }) => {
    const idBot = botJid(sock);
    let config = db.getSettings(idBot) || {};
    const isOwner2 = [idBot, ...(config.owner ? [config.owner] : []), ...global.owner.map(num => num + '@s.whatsapp.net')].includes(msg.sender);
    if (!isOwner2) return msg.reply(global.mess.socket);
    const estado = config.self ? 1 : 0;
    if (command === 'antiprivado') {
      if (!estado) db.setSettings(idBot, 'self', 1);
      return msg.reply('✅ *MODO PRIVADO ACTIVADO*\n\nSolo los owners pueden usar el bot por privado.');
    }
    if (command === 'desactivarprivado') {
      if (estado) db.setSettings(idBot, 'self', 0);
      return msg.reply('🔓 *MODO PRIVADO DESACTIVADO*\n\nLos mensajes privados vuelven a estar abiertos para todos.');
    }
    if (args[0] === 'enable' || args[0] === 'on') {
      if (estado) return msg.reply('《✧》 El modo *Self* ya estaba activado.');
      db.setSettings(idBot, 'self', 1);
      return msg.reply('《✧》 Has *Activado* el modo *Self*.');
    }
    if (args[0] === 'disable' || args[0] === 'off') {
      if (!estado) return msg.reply('《✧》 El modo *Self* ya estaba desactivado.');
      db.setSettings(idBot, 'self', 0);
      return msg.reply('《✧》 Has *Desactivado* el modo *Privado*.');
    }
    return msg.reply(`*☆ Self (✿❛◡❛)*\n➮ *Estado ›* ${estado ? '✓ Activado' : '✗ Desactivado'}\n\n❀ Puedes cambiarlo con:\n> ● _Activar ›_ *self enable*\n> ● _Desactivar ›_ *self disable*`);
  },
};