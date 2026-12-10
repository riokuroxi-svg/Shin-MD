/**

· Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
· Copyright (C) 2026 riokuroxi-svg
· SPDX-License-Identifier: AGPL-3.0-only
·
· Este archivo está protegido. El uso de IA, traducción, refactorización o
· reescritura de código NO exime de las obligaciones de la licencia AGPL-3.0.
· Ver archivo NOTICE para más detalles.
  */
import db from '../../src/services/ginko-db.js';
import { state } from '#lib/theme';
export default {
  command: ['delclaimmsg', 'resetclaimmsg'],
  category: 'gacha',
  description: 'Restablecer el mensaje al reclamar un personaje.',
  run: async ({ msg, usedPrefix, command }) => {
    try {
      const chat = db.getChat(msg.chat);
      if (chat.adminonly || !chat.gacha) {
        return msg.reply(`ꕥ Los comandos de *Gacha* están desactivados en este grupo.\n\nUn *administrador* puede activarlos con el comando:\n» *${usedPrefix}gacha on*`);
      }
      const user = db.getUser(msg.sender);
      if (user.claimMessage) {
        db.setUser(msg.sender, 'claimMessage', '');
      }
      await msg.reply('❀ Mensaje de reclamación restablecido.');
    } catch (e) {
      await msg.reply(state('error', { detail: e.message }));
    }
  },
};