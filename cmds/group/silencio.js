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
 * Silencio por usuario y modo lento.
 *
 * El estado se guarda en el chat (mutedUsers / slowmode). El hook `before`
 * borra el mensaje del usuario silenciado o del que habla antes de que venza
 * el modo lento; nunca toca a administradores ni al dueño del bot.
 */

import db from '../../src/services/ginko-db.js';
import { mismaPersona } from '#lib/lid';

const ultimoMensaje = new Map();
const ultimoAviso = new Map();

function listaMuteados(chat) {
  try {
    const lista = JSON.parse(chat?.mutedUsers || '[]');
    return Array.isArray(lista) ? lista : [];
  } catch {
    return [];
  }
}

function esAdministrador(isAdmins) {
  return isAdmins === true;
}

function esDueno(msg) {
  const numeros = (Array.isArray(global.owner) ? global.owner : global.owner ? [global.owner] : [])
    .map((n) => String(n).replace(/\D/g, ''));
  return numeros.includes(String(msg.sender).replace(/\D/g, ''));
}

export async function before({ msg, sock, isAdmins, isBotAdmins, isOwner }) {
  if (!msg.isGroup || msg.fromMe || !msg.key?.id) return;
  const chat = db.getChat(msg.chat) || {};
  const muteados = listaMuteados(chat);
  const silenciado = muteados.some((jid) => mismaPersona(jid, msg.sender));
  const lento = Math.max(0, Number(chat.slowmode) || 0);
  if (!silenciado && !lento) return;
  if (isOwner || esDueno(msg) || esAdministrador(isAdmins)) return;
  if (!isBotAdmins) return;

  if (silenciado) {
    await sock.sendMessage(msg.chat, {
      delete: { remoteJid: msg.chat, fromMe: false, id: msg.key.id, participant: msg.key.participant || msg.sender },
    }).catch(() => {});
    return;
  }

  const clave = `${msg.chat}:${msg.sender}`;
  const ahora = Date.now();
  const anterior = Number(ultimoMensaje.get(clave) || 0);
  if (anterior && ahora - anterior < lento * 1000) {
    await sock.sendMessage(msg.chat, {
      delete: { remoteJid: msg.chat, fromMe: false, id: msg.key.id, participant: msg.key.participant || msg.sender },
    }).catch(() => {});
    if (ahora - Number(ultimoAviso.get(clave) || 0) > 10_000) {
      ultimoAviso.set(clave, ahora);
      await sock.sendMessage(msg.chat, {
        text: `🐢 El modo lento está activo: espera *${lento}* segundos entre mensajes.`,
        mentions: [msg.sender],
      }).catch(() => {});
    }
    return;
  }
  ultimoMensaje.set(clave, ahora);
}

function objetivo(msg) {
  return msg.mentionedJid?.[0] || msg.quoted?.sender || null;
}

function proteger(target, groupMetadata, sock) {
  const bot = sock?.user?.id ? String(sock.user.id).split(':')[0] + '@s.whatsapp.net' : '';
  const duenoGrupo = groupMetadata?.owner || groupMetadata?.ownerPn;
  if (mismaPersona(target, bot) || mismaPersona(target, duenoGrupo)) return true;
  const admins = groupMetadata?.participants || [];
  return admins.some((p) => mismaPersona(p.id, target) && (p.admin === 'admin' || p.admin === 'superadmin'));
}

export default [
  {
    command: ['silenciarusuario', 'mute', 'silenciar'],
    category: 'group',
    description: 'Silencia a un miembro del grupo.',
    usage: '.silenciarusuario @usuario',
    groupOnly: true,
    isAdmin: true,
    botAdmin: true,
    async run({ msg, sock, groupMetadata }) {
      const target = objetivo(msg);
      if (!target) return msg.reply('《✧》 Menciona o responde al usuario que quieres silenciar.');
      if (proteger(target, groupMetadata, sock)) return msg.reply('《✧》 No puedo silenciar a un administrador, al dueño del grupo ni al bot.');
      const chat = db.getChat(msg.chat);
      const lista = listaMuteados(chat).filter((jid) => !mismaPersona(jid, target));
      lista.push(target);
      db.setChat(msg.chat, 'mutedUsers', lista);
      return msg.reply(`🛡️ Usuario silenciado: @${String(target).split('@')[0]}`, { mentions: [target] });
    },
  },
  {
    command: ['desilenciarusuario', 'unmute', 'desilenciar'],
    category: 'group',
    description: 'Quita el silencio a un miembro del grupo.',
    usage: '.desilenciarusuario @usuario',
    groupOnly: true,
    isAdmin: true,
    botAdmin: true,
    async run({ msg, sock }) {
      const target = objetivo(msg);
      if (!target) return msg.reply('《✧》 Menciona o responde al usuario que quieres desilenciar.');
      const chat = db.getChat(msg.chat);
      const lista = listaMuteados(chat).filter((jid) => !mismaPersona(jid, target));
      db.setChat(msg.chat, 'mutedUsers', lista);
      return msg.reply(`🔊 Usuario desilenciado: @${String(target).split('@')[0]}`, { mentions: [target] });
    },
  },
  {
    command: ['slowmode', 'modolento'],
    category: 'group',
    description: 'Activa el modo lento (segundos entre mensajes).',
    usage: '.slowmode 5',
    groupOnly: true,
    isAdmin: true,
    async run({ msg, args, usedPrefix, command }) {
      const valor = Number(String(args[0] ?? '').replace(/[^\d]/g, ''));
      if (!Number.isInteger(valor) || valor < 0 || valor > 120) {
        const actual = Number(db.getChat(msg.chat)?.slowmode || 0);
        return msg.reply(`🐢 *Modo lento*\n> Estado actual: *${actual}s*\n> Para cambiarlo: \`${usedPrefix}${command} 5\` (0 para apagar).`);
      }
      db.setChat(msg.chat, 'slowmode', valor);
      if (valor === 0) return msg.reply('🐢 Modo lento *desactivado*.');
      ultimoMensaje.clear();
      return msg.reply(`🐢 Modo lento activado: *${valor} segundos* entre mensajes.`);
    },
  },
];
