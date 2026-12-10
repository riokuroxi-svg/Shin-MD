/**

· Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
· Copyright (C) 2026 riokuroxi-svg
· SPDX-License-Identifier: AGPL-3.0-only
·
· Este archivo está protegido. El uso de IA, traducción, refactorización o
· reescritura de código NO exime de las obligaciones de la licencia AGPL-3.0.
· Ver archivo NOTICE para más detalles.
  */
import axios from 'axios';
import fs from 'fs';
import db from '../../src/services/ginko-db.js';
import { runGuarded } from '#lib/apiBreaker';
import { state } from '#lib/theme';

const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms));

const fetchSticker = async (text, attempt = 1) => {
  try {
    const response = await runGuarded('brat', async () => axios.get(`https://skyzxu-brat.hf.space/brat`, { params: { text }, responseType: 'arraybuffer' }));
    return response.data;
  } catch (error) {
    if (error.response?.status === 429 && attempt <= 3) {
      const retryAfter = error.response.headers['retry-after'] || 5;
      await delay(retryAfter * 1000);
      return fetchSticker(text, attempt + 1);
    }
    throw error;
  }
};

export default {
  command: ['brat'],
  category: 'stickers',
  description: 'Crear un sticker estilo brat con texto.',
  run: async ({ msg, sock, usedPrefix, command, text }) => {
    try {
      text = msg.quoted?.text || text;
      if (!text) {
        return sock.reply(msg.chat, `《✧》 Por favor, responde a un mensaje o ingresa un texto para crear el Sticker.`, msg);
      }
      await msg.react('🕒');
      let user = db.getUser(msg.sender);
      const name = user.name || msg.sender.split('@')[0];
      const hasMeta1 = user.metadatos ? String(user.metadatos).trim() : '';
      const hasMeta2 = user.metadatos2 ? String(user.metadatos2).trim() : '';
      let texto1 = hasMeta1 ? user.metadatos : global.stickerBrand || '🍁 Ginko-MD';
      let texto2 = hasMeta1 ? (hasMeta2 ? user.metadatos2 : '') : `@${name}`;
      const buffer = await fetchSticker(text);
      const tmpFile = `./tmp/brat-${Date.now()}.webp`;
      fs.writeFileSync(tmpFile, buffer);
      await sock.sendImageAsSticker(msg.chat, tmpFile, msg, { packname: texto1, author: texto2 });
      fs.unlinkSync(tmpFile);
      await msg.react('✔️');
    } catch (e) {
      await msg.react('✖️');
      return msg.reply(state('error', { detail: e.message }));
    }
  }
};
