/**

· Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
· Copyright (C) 2026 riokuroxi-svg
· SPDX-License-Identifier: AGPL-3.0-only
·
· Este archivo está protegido. El uso de IA, traducción, refactorización o
· reescritura de código NO exime de las obligaciones de la licencia AGPL-3.0.
· Ver archivo NOTICE para más detalles.
  */
import log from "#logger";
import { botJid, normalizeJid } from "#serialize";
import db from '../src/services/ginko-db.js';
export async function before({ msg, sock, groupMetadata, participants, isAdmins, isBotAdmins }) {
  if (!msg.isGroup) return;
  if (msg.isBot) return;
  const botId = botJid(sock);
  if (!groupMetadata) return;
  const botSettings = db.getSettings(botId);
  const isSelf = botSettings.self ?? 0;
  if (isSelf) return;
  const chat = db.getChat(msg.chat);
  const primaryBotId = chat?.primaryBot;
  const isPrimary = !primaryBotId || primaryBotId === botId;
  const isEstado = msg.quoted?.groupStatusMentionMessage || msg.quoted?.type === 'groupStatusMentionMessage' || msg.message?.groupStatusMentionMessage || (msg.message?.extendedTextMessage?.contextInfo?.quotedMessage?.groupStatusMentionMessage);
  if (!isEstado || !chat?.antistatus || isAdmins || !isBotAdmins || !isPrimary) return;
  try {
    let deleteObj = null;
    let participantToUse = null;
    // Para borrar un mensaje hay que devolver el participante TAL COMO vino
    // (puede ser un LID: WhatsApp lo acepta y es el mismo que usó el grupo).
    // Antes se armaba `participant.split(':')[0] + '@s.whatsapp.net'`, que
    // con un LID producía un JID imposible (`123@lid@s.whatsapp.net`): el
    // borrado fallaba y el aviso se quedaba en el chat.
    const participanteDe = (clave) =>
      normalizeJid(clave?.participant || clave?.participantAlt || clave?.participantPn || "") ||
      msg.sender;
    if (msg.quoted && (msg.quoted.groupStatusMentionMessage || msg.quoted.type === 'groupStatusMentionMessage')) {
      const quotedKey = msg.quoted.key;
      participantToUse = participanteDe(quotedKey);
      deleteObj = { remoteJid: msg.chat, fromMe: false, id: quotedKey.id, participant: participantToUse };
    } else if (msg.message?.groupStatusMentionMessage) {
      participantToUse = participanteDe(msg.key);
      deleteObj = { remoteJid: msg.chat, fromMe: false, id: msg.key.id, participant: participantToUse };
    } else if (msg.message?.extendedTextMessage?.contextInfo) {
      const contextInfo = msg.message.extendedTextMessage.contextInfo;
      if (contextInfo.quotedMessage?.groupStatusMentionMessage || contextInfo.stanzaId) {
        participantToUse = normalizeJid(contextInfo.participant || "") || msg.sender;
        deleteObj = { remoteJid: msg.chat, fromMe: false, id: contextInfo.stanzaId, participant: participantToUse };
      }
    }
    if (deleteObj) {
      await sock.sendMessage(msg.chat, { delete: deleteObj }).catch(err => log.error('Error al borrar status:', err));
      const currentParticipant = participanteDe(msg.key);
      const currentDeleteObj = { remoteJid: msg.chat, fromMe: false, id: msg.key.id, participant: currentParticipant };
      if (currentDeleteObj.id !== deleteObj.id) {
        await sock.sendMessage(msg.chat, { delete: currentDeleteObj }).catch(err => log.error('Error al borrar comando actual:', err));
      }
    }
    const targetId = msg.sender;
    db.setCreate('chat_users', [msg.chat, targetId], 'warnings', []);
    let user = db.getChatUser(msg.chat, targetId);
    let warnings = user.warnings;
    if (typeof warnings === 'string') {
      try { warnings = JSON.parse(warnings); } catch { warnings = []; }
    }
    if (!Array.isArray(warnings)) warnings = [];
    const now = new Date();
    const timestamp = now.toLocaleString('es-CO', { timeZone: 'America/Bogota', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    warnings.unshift({ reason: 'Anti-Status detectado', timestamp, by: botId });
    db.setChatUser(msg.chat, targetId, 'warnings', warnings);
    const total = warnings.length;
    const warnLimit = chat.warnLimit || 3;
    const expulsar = chat.expulsar === 1;
    const warningList = warnings.map((w, i) => {
      const index = total - i;
      return `\`#${index}\` » ${w.reason}\n> » Fecha: ${w.timestamp}`;
    }).join('\n');
    let message = `✐ Se ha añadido una advertencia automática a @${targetId.split('@')[0]} por *Anti-Status*.\n✿ Advertencias totales \`(${total})\`:\n\n${warningList}`;
    if (total >= warnLimit && expulsar) {
      try {
        await sock.groupParticipantsUpdate(msg.chat, [targetId], 'remove');
        db.setChatUser(msg.chat, targetId, 'warnings', []);
        message += `\n\n> ❖ El usuario alcanzó el límite de advertencias y fue expulsado del grupo.`;
      } catch {
        message += `\n\n> ❖ El usuario alcanzó el límite, pero no se pudo expulsar automáticamente.`;
      }
    } else if (total >= warnLimit && !expulsar) {
      message += `\n\n> ❖ El usuario ha alcanzado el límite de advertencias.`;
    }
    await sock.reply(msg.chat, message, msg, { mentions: [targetId] });
  } catch (error) {
    log.error('Error general en Anti-Estado:', error);
  }
}