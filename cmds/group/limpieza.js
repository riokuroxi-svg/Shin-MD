/**

· Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
· Copyright (C) 2026 riokuroxi-svg
· SPDX-License-Identifier: AGPL-3.0-only
·
· Este archivo está protegido. El uso de IA, traducción, refactorización o
· reescritura de código NO exime de las obligaciones de la licencia AGPL-3.0.
· Ver archivo NOTICE para más detalles.
  */
/**
 * Limpieza de mensajes: .limpiargrupo y .purgeuser.
 *
 * WhatsApp no deja borrar "todo el historial", pero sí los mensajes recientes
 * que el bot acaba de ver. Un hook `before` guarda las últimas 100 claves por
 * chat (solo en memoria) y los comandos borran las que correspondan.
 */

import db from '../../src/services/ginko-db.js';
import { mismaPersona } from '#lib/lid';

const recientes = new Map();
const MAXIMO = 100;

export function before({ msg }) {
  if (!msg?.isGroup || msg.fromMe || !msg.key?.id) return;
  const lista = recientes.get(msg.chat) || [];
  lista.push({ key: msg.key, sender: msg.sender, ts: Date.now() });
  while (lista.length > MAXIMO) lista.shift();
  recientes.set(msg.chat, lista);
}

async function borrarClaves(sock, chat, claves) {
  let borradas = 0;
  for (const entrada of claves.slice(0, 50)) {
    try {
      await sock.sendMessage(chat, {
        delete: {
          remoteJid: chat,
          fromMe: false,
          id: entrada.key.id,
          participant: entrada.key.participant || entrada.sender,
        },
      }).then(() => { borradas++; }).catch(() => {});
    } catch {}
  }
  return borradas;
}

function esAdminOIgual(target, groupMetadata, msg, sock) {
  const bot = sock?.user?.id ? String(sock.user.id).split(':')[0] + '@s.whatsapp.net' : '';
  if (mismaPersona(target, bot) || mismaPersona(target, msg.sender)) return true;
  if (mismaPersona(target, groupMetadata?.owner) || mismaPersona(target, groupMetadata?.ownerPn)) return true;
  return (groupMetadata?.participants || []).some(
    (p) => mismaPersona(p.id, target) && (p.admin === 'admin' || p.admin === 'superadmin')
  );
}

export async function intentarBorrarDe(chat, sender, sock) {
  const lista = (recientes.get(chat) || []).filter((x) => mismaPersona(x.sender, sender));
  return borrarClaves(sock, chat, lista);
}

export default [
  {
    name: 'limpiargrupo',
    aliases: ['limparchat', 'cleanmessages'],
    category: 'group',
    description: 'Borra los mensajes recientes que el bot vio en el grupo.',
    usage: '.limpiargrupo',
    groupOnly: true,
    isAdmin: true,
    botAdmin: true,
    cooldown: 10,
    async handler(sock, ctx) {
      const lista = recientes.get(ctx.chatId) || [];
      if (!lista.length) return '🧹 No hay mensajes recientes para borrar.';
      const borradas = await borrarClaves(sock, ctx.chatId, lista);
      recientes.delete(ctx.chatId);
      db.setChat(ctx.chatId, 'mutedUsers', []);
      db.setChat(ctx.chatId, 'slowmode', 0);
      return `🧹 *GRUPO LIMPIADO*\n\nMensajes recientes borrados: *${borradas}* (máximo 50 por ejecución).\nSilencios y modo lento reiniciados.`;
    },
  },
  {
    name: 'purgeuser',
    aliases: ['purgarusuario', 'purge'],
    category: 'group',
    description: 'Expulsa a un usuario y borra sus mensajes recientes.',
    usage: '.purgeuser @usuario',
    groupOnly: true,
    isAdmin: true,
    botAdmin: true,
    cooldown: 10,
    async handler(sock, ctx) {
      const target = ctx.msg?.mentionedJid?.[0] || ctx.msg?.quoted?.sender;
      if (!target) return '《✧》 Menciona o responde al usuario que quieres purgar.';
      if (esAdminOIgual(target, ctx.groupMetadata, ctx.msg, sock)) {
        return '《✧》 No puedo purgar a un administrador, al dueño del grupo ni al bot.';
      }
      const lista = (recientes.get(ctx.chatId) || []).filter((x) => mismaPersona(x.sender, target));
      const borradas = await borrarClaves(sock, ctx.chatId, lista);
      try {
        await sock.groupParticipantsUpdate(ctx.chatId, [target], 'remove');
      } catch (e) {
        return `⚠️ No se pudo expulsar al usuario: ${e.message}`;
      }
      db.setChatUser(ctx.chatId, target, 'warnings', []);
      return `🧹 *USUARIO PURGADO*\n\n👤 @${String(target).split('@')[0]}\n🗑️ Mensajes borrados: *${borradas}*\n🚪 Expulsado del grupo.`;
    },
  },
];
