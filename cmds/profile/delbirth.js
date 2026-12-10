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
  command: ['delbirth'],
  category: 'profile',
  description: 'Borrar tu fecha de cumpleaños.',
  run: async ({ msg }) => {
    const user = db.getUser(msg.sender);
    if (!user.birth) {
      return msg.reply(`《✧》 No tienes una fecha de nacimiento establecida.`);
    }
    db.setUser(msg.sender, 'birth', '');
    return msg.reply(`✎ Tu fecha de nacimiento ha sido eliminada.`);
  },
};