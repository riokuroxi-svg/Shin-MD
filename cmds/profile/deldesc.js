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
  command: ['deldescription', 'deldesc'],
  category: 'profile',
  description: 'Eliminar tu descripción de perfil.',
  run: async ({ msg }) => {
    const user = db.getUser(msg.sender);
    if (!user.description) {
      return msg.reply(`《✧》 No tienes una descripción establecida.`);
    }
    db.setUser(msg.sender, 'description', '');
    return msg.reply(`✎ Tu descripción ha sido eliminada.`);
  },
};