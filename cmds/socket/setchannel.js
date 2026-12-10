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
  command: ['setchannel', 'setbotchannel'],
  category: 'socket',
  description: 'Cambiar el canal del bot.',
  run: async ({ msg, sock, args }) => {
    const idBot = botJid(sock);
    let config = db.getSettings(idBot) || {};
    const isOwner2 = [idBot, ...(config.owner ? [config.owner] : []), ...global.owner.map(num => num + '@s.whatsapp.net')].includes(msg.sender);
    if (!isOwner2) return msg.reply(global.mess.socket);
    const value = args.join(' ').trim();
    if (!value) {
      return msg.reply(`❀ Ingresa el enlace de un canal de WhatsApp.\n\nEjemplo:\n*${msg.usedPrefix}setchannel* https://whatsapp.com/channel/XXXXXXXXXXXXXX`);
    }
    const channelUrl = value.match(/(?:https:\/\/)?(?:www\.)?(?:chat\.|wa\.)?whatsapp\.com\/channel\/([0-9A-Za-z]{22,24})/i)?.[1];
    if (!channelUrl) return msg.reply('ꕥ El enlace proporcionado no es válido.');
    const info = await sock.newsletterMetadata("invite", channelUrl);
    if (!info) return msg.reply('ꕥ No se pudo obtener información del canal.');
    config.nameid = info.thread_metadata?.name?.text || "Canal sin nombre";
    db.setSettings(idBot, 'newsletter_id', info.id);
    db.setSettings(idBot, 'nameid', info.thread_metadata?.name?.text || "Canal sin nombre");
    return msg.reply(`❀ Se cambió el canal del Socket a *"${config.nameid}"* correctamente.`);
  },
};
