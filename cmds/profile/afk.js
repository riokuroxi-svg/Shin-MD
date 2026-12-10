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
export default {
  command: ['afk'],
  category: 'profile',
  description: 'Activar el modo ausente (AFK).',
  run: async ({ msg, sock, args }) => {
    db.setChatUser(msg.chat, msg.sender, 'afk', Date.now());
    db.setChatUser(msg.chat, msg.sender, 'afkReason', args.join(' '));
    const userData = db.getUser(msg.sender);
    const nombre = userData?.name || 'Usuario';
    const motivo = args.length ? `${args.join(' ')}` : 'Sin Especificar!';
    return await sock.reply(msg.chat, `ꕥ El Usuario *${nombre}* estará AFK.\n> ○ Motivo » *${motivo}*`, msg);
  }
};