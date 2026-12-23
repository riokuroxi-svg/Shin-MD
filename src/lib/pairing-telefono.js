/**
 * SPDX-License-Identifier: AGPL-3.0-only
 * Licencia del repositorio: ver LICENSE y NOTICE.
 */

// Solo acepta un PN explícito; un LID no es un número telefónico.
export function telefonoDesdeJid(jid) {
  const m = typeof jid === 'string' && jid.match(/^(\d+)(?::\d+)?@s\.whatsapp\.net$/i);
  return m && /^\d{8,15}$/.test(m[1]) ? m[1] : '';
}

export function telefonoEscrito(valor) {
  const texto = String(valor || '').trim();
  if (!texto || !/^\+?[\d\s().-]+$/.test(texto)) return '';
  const digitos = texto.replace(/\D/g, '');
  return /^\d{8,15}$/.test(digitos) && !digitos.startsWith('0') ? digitos : '';
}

// La clave original identifica al remitente; no usar identidades ya fusionadas
// ni un socket global. Nunca aprende o fusiona una pareja durante esta consulta.
export async function resolverTelefonoPairing({ key = {}, sender = '', sock, escrito = '' } = {}) {
  if (escrito) return { telefono: telefonoEscrito(escrito), origen: 'manual' };
  const principal = key.remoteJid || sender;
  if (key.fromMe || !principal || principal.endsWith('@g.us')) return { telefono: '', origen: 'desconocido' };
  const directo = telefonoDesdeJid(principal);
  if (directo) return { telefono: directo, origen: 'mensaje' };
  if (!/^(\d+)(?::\d+)?@(?:lid|hosted\.lid)$/i.test(principal)) return { telefono: '', origen: 'desconocido' };
  const alterno = telefonoDesdeJid(key.remoteJidAlt || key.senderPn || '');
  if (alterno) return { telefono: alterno, origen: 'alternativo' };
  try {
    const consulta = sock?.signalRepository?.lidMapping?.getPNForLID;
    const resultado = await consulta?.call(sock.signalRepository.lidMapping, principal);
    const guardado = telefonoDesdeJid(resultado);
    if (guardado) return { telefono: guardado, origen: 'sesion' };
  } catch { /* no se interpreta el LID como número */ }
  return { telefono: '', origen: 'desconocido' };
}
