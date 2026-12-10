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
import defaultAvatar from "#lib/default-avatar";
import { tiempoLargo as msToTime } from "#lib/tiempo";
export default {
  command: ['report', 'reporte', 'sug', 'suggest'],
  category: 'main',
  description: 'Enviar una sugerencia a los moderadores.',
  run: async ({ msg, sock, command, text }) => {
    const texto = text.trim();
    const now = Date.now();
    const esReporte = ['report', 'reporte'].includes(command);
    const cooldownHours = 12;
    const cooldownMs = cooldownHours * 60 * 60 * 1000;
    const userKey = esReporte ? 'reportCooldown' : 'sugCooldown';
    db.setCreate('users', msg.sender, userKey, 0);
    let user = db.getUser(msg.sender);
    const cooldown = user[userKey] || 0;
    const restante = cooldown - now;
    if (restante > 0) {
      return msg.reply(`ꕥ Espera *${msToTime(restante)}* para volver a ${esReporte ? 'reportar' : 'sugerir'}.`);
    }
    if (!texto) {
      return msg.reply(`《✧》 Debes *escribir* el ${esReporte ? '*reporte*' : '*sugerencia*'}.`);
    }
    if (texto.length < 10) {
      return msg.reply(`《✧》 Tu mensaje es *demasiado corto*. Explica mejor tu ${esReporte ? 'reporte' : 'sugerencia'} (mínimo 10 caracteres)`);
    }
    const fecha = new Date();
    const fechaLocal = fecha.toLocaleDateString('es-MX', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
    const tipo = esReporte ? '🆁ҽ𝕡σɾƚҽ' : '🆂մց𝕖ɾҽ𝚗cíᥲ';
    const tipo2 = esReporte ? 'ꕥ Reporte' : 'ꕥ Sugerencia';
    const name = user?.name || msg.pushName || 'Usuario desconocido';
    const numero = msg.sender.split('@')[0];
    const pp = await sock.profilePictureUrl(msg.sender, 'image').catch(() => defaultAvatar());
    const botId = botJid(sock);
    const botSettings = db.getSettings(botId) || {};
    const isOficialBot = botId === ((global.sock?.user?.id?.split(':')[0] ?? null) && ((global.sock?.user?.id?.split(':')[0] ?? null) && (botJid(global.sock))));
    const botType = isOficialBot ? 'Principal/Owner' : 'Sub Bot';
    let reportMsg = `🫗۫᷒ᰰ⃘ׅ᷒  ۟　\`${tipo}\`　ׅ　ᩡ\n\n𖹭  ׄ  ְ ❖ *Nombre*\n> ${name}\n\n𖹭  ׄ  ְ ❖ *Número*\n> wa.me/${numero}\n\n𖹭  ׄ  ְ ❖ *Fecha*\n> ${fechaLocal}\n\n𖹭  ׄ  ְ ❖ *Socket*\n> ${botType}\n\n𖹭  ׄ  ְ ❖ *Mensaje*\n> ${texto}\n\n`;
    for (const num of global.owner) {
      try {
        await sock.sendMessage(`${num}@s.whatsapp.net`, { text: reportMsg });
      } catch {}
    }
    db.setUser(msg.sender, userKey, now + cooldownMs);
    await msg.reply(`《✧》 Gracias por tu *${esReporte ? 'reporte' : 'sugerencia'}*\n\n> Tu mensaje fue enviado correctamente a los moderadores`);
  },
};
