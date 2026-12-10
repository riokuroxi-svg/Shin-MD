/**

· Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
· Copyright (C) 2026 riokuroxi-svg
· SPDX-License-Identifier: AGPL-3.0-only
·
· Este archivo está protegido. El uso de IA, traducción, refactorización o
· reescritura de código NO exime de las obligaciones de la licencia AGPL-3.0.
· Ver archivo NOTICE para más detalles.
  */

import { state } from '#lib/theme';
export default {
  command: ['setgpdesc'],
  category: 'group',
  description: 'Cambiar la descripción del grupo.',
  isAdmin: true,
  botAdmin: true,
  run: async ({ msg, sock, args, usedPrefix, command }) => {
    const newDesc = args.join(' ').trim();
    if (!newDesc) {
      return msg.reply('《✧》 Por favor, ingrese la nueva descripción que desea ponerle al grupo.');
    }
    try {
      await sock.groupUpdateDescription(msg.chat, newDesc);
      await msg.reply('✿ La descripción del grupo se modificó correctamente.');
    } catch (e) {
      return msg.reply(state('error', { detail: e.message }));
    }
  },
};