/**
 * SPDX-License-Identifier: AGPL-3.0-only
 * Licencia del repositorio: ver LICENSE y NOTICE.
 */

// Prepara la entrada del sub-bot sin cambiar el objeto original de Baileys.
export async function atenderMensajeSubbot(raw, { sock, router, enviados, bootTime }) {
  if (!raw?.message || raw.key?.remoteJid === 'status@broadcast') return false;
  if (raw.key?.fromMe && enviados?.has(raw.key.id)) return false;
  const marca = typeof raw.messageTimestamp === 'object' && raw.messageTimestamp !== null
    ? Number(raw.messageTimestamp.low || raw.messageTimestamp)
    : Number(raw.messageTimestamp || 0);
  if (marca > 0 && marca * 1000 < bootTime - 15_000) return false;
  let inner = raw.message;
  while (inner?.ephemeralMessage?.message || inner?.viewOnceMessage?.message || inner?.viewOnceMessageV2?.message || inner?.viewOnceMessageV2Extension?.message || inner?.documentWithCaptionMessage?.message || inner?.editedMessage?.message) {
    inner = inner.ephemeralMessage?.message || inner.viewOnceMessage?.message || inner.viewOnceMessageV2?.message || inner.viewOnceMessageV2Extension?.message || inner.documentWithCaptionMessage?.message || inner.editedMessage?.message;
  }
  if (typeof router?.handle !== 'function') throw new Error('Router no disponible para el sub-bot');
  await router.handle(sock, { ...raw, message: inner });
  return true;
}
