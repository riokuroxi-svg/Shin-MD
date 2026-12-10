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
  command: ['dep', 'deposit', 'd', 'depositar'],
  category: 'economy',
  description: 'Depositar tus coins en el banco.',
  run: async ({ msg, sock, args, usedPrefix }) => {
    const chatData = db.getChat(msg.chat);
    if (chatData.adminonly || !chatData.economy) {
      return msg.reply(`ꕥ Los comandos de *Economía* están desactivados en este grupo.\n\nUn *administrador* puede activarlos con el comando:\n» *${usedPrefix}economy on*`);
    }
    const idBot = botJid(sock);
    const settings = db.getSettings(idBot);
    const monedas = settings.currency;
    const user = db.getChatUser(msg.chat, msg.sender);
    if (!args[0]) {
      return msg.reply(`《✧》 Ingresa la cantidad de *${monedas}* que quieras *depositar*.`);
    }
    if (args[0] < 1 && args[0].toLowerCase() !== 'all') {
      return msg.reply('✎ Ingresa una cantidad *válida* para depositar');
    }
    if (args[0].toLowerCase() === 'all') {
      if (user.coins <= 0) return msg.reply(`✎ No tienes *${monedas}* para depositar en tu *banco*`);
      const count = user.coins;
      db.setChatUser(msg.chat, msg.sender, 'coins', 0);
      db.setChatUser(msg.chat, msg.sender, 'bank', (user.bank || 0) + count);
      await msg.reply(`ꕥ Has depositado *¥${count.toLocaleString()} ${monedas}* en tu Banco`);
      return true;
    }
    if (!Number(args[0]) || parseInt(args[0]) < 1) {
      return msg.reply('《✧》 Ingresa una cantidad *válida* para depositar');
    }
    const count = parseInt(args[0]);
    if (user.coins <= 0 || user.coins < count) {
      return msg.reply(`❀ No tienes suficientes *${monedas}* para depositar`);
    }
    db.setChatUser(msg.chat, msg.sender, 'coins', (user.coins || 0) - count);
    db.setChatUser(msg.chat, msg.sender, 'bank', (user.bank || 0) + count);
    await msg.reply(`ꕥ Has depositado *¥${count.toLocaleString()} ${monedas}* en tu Banco`);
  }
};