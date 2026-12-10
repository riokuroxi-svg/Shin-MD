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
  command: ['pfp', 'getpic'],
  category: 'utils',
  description: 'Ver la foto de perfil de un usuario.',
  run: async ({ msg, sock, usedPrefix, command, text }) => {
    const who = msg.mentionedJid?.[0] || msg.quoted?.sender || null;
    if (!who) {
      return msg.reply(`《✧》 Etiqueta o menciona al usuario del que quieras ver su foto de perfil.`);
    }
    try {
      const img = await sock.profilePictureUrl(who, 'image').catch(() => null);
      if (!img) {
        return sock.sendMessage(msg.chat, { text: `《✧》 No se pudo obtener la foto de perfil de @${who.split('@')[0]}.`, mentions: [who] }, { quoted: msg });
      }
      await sock.sendMessage(msg.chat, { image: { url: img }, caption: null }, { quoted: msg });
    } catch (e) {
      await msg.reply(state('error', { detail: e.message }));
    }
  },
};