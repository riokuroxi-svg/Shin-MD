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
 * Consola del dueño: últimas líneas del log y seguimiento en vivo.
 *
 * WhatsApp no tiene un stream, así que "en vivo" significa leer el archivo
 * de log del día y mandar solo las líneas nuevas cada pocos segundos, con un
 * tope de mensajes para no saturar el chat ni el servidor.
 */

import fs from 'node:fs';
import path from 'node:path';

const DIRECTORIO = path.resolve(process.cwd(), 'logs');
const VIVAS = new Map();
const DURACION_MS = 60_000;
const INTERVALO_MS = 5_000;
const MAX_ACTUALIZACIONES = 8;

function archivoDeHoy() {
  return path.join(DIRECTORIO, 'shin-' + new Date().toISOString().slice(0, 10) + '.log');
}

function leerLineas(cantidad) {
  const archivo = archivoDeHoy();
  if (!fs.existsSync(archivo)) return [];
  const texto = fs.readFileSync(archivo, 'utf8');
  // eslint-disable-next-line no-control-regex -- el log puede traer colores ANSI
  return texto.replace(/\u001b\[[0-9;]*m/g, '').split('\n').filter(Boolean).slice(-cantidad);
}

function recortar(linea) {
  const limpia = String(linea).replace(/\s+/g, ' ').trim();
  return limpia.length > 320 ? limpia.slice(0, 317) + '...' : limpia;
}

function cola(n = 15) {
  const lineas = leerLineas(n);
  if (!lineas.length) return '📜 No hay registros de hoy todavía.';
  return '📜 *CONSOLA · últimas ' + lineas.length + ' líneas*\n\n' + lineas.map(recortar).join('\n');
}

function detener(chatId) {
  const viva = VIVAS.get(chatId);
  if (!viva) return;
  clearTimeout(viva.timer);
  VIVAS.delete(chatId);
}

function programar(sock, chatId, viva) {
  if (Date.now() >= viva.fin || viva.actualizaciones >= MAX_ACTUALIZACIONES) {
    detener(chatId);
    sock.sendMessage(chatId, { text: '⏹ *Consola en vivo detenida.*' }).catch(() => {});
    return;
  }
  viva.timer = setTimeout(async () => {
    try {
      const archivo = archivoDeHoy();
      if (!fs.existsSync(archivo)) return programar(sock, chatId, viva);
      const tamaño = fs.statSync(archivo).size;
      if (tamaño > viva.posicion) {
        const flujo = fs.createReadStream(archivo, { encoding: 'utf8', start: viva.posicion });
        let nuevo = '';
        for await (const trozo of flujo) nuevo += trozo;
        viva.posicion = tamaño;
        // eslint-disable-next-line no-control-regex -- el log puede traer colores ANSI
        const lineas = nuevo.replace(/\u001b\[[0-9;]*m/g, '').split('\n').map((l) => l.trim()).filter(Boolean);
        if (lineas.length) {
          viva.actualizaciones++;
          const texto = lineas.slice(0, 15).map(recortar).join('\n');
          await sock.sendMessage(chatId, { text: '🔴 *CONSOLA EN VIVO*\n\n' + texto }).catch(() => {});
        }
      }
    } catch {}
    programar(sock, chatId, viva);
  }, INTERVALO_MS);
}

export default [
  {
    name: 'consola',
    aliases: ['logs', 'log'],
    category: 'owner',
    description: 'Muestra los registros recientes del bot.',
    usage: '.consola [líneas]',
    ownerOnly: true,
    cooldown: 3,
    async handler(sock, ctx) {
      const cantidad = Math.max(5, Math.min(40, Number(String(ctx.arg || '').trim()) || 15));
      return cola(cantidad);
    },
  },
  {
    name: 'consolaviva',
    aliases: ['consolalive', 'liveconsole'],
    category: 'owner',
    description: 'Sigue la actividad de la consola en tiempo real durante 60 segundos.',
    usage: '.consolaviva',
    ownerOnly: true,
    cooldown: 5,
    async handler(sock, ctx) {
      const chatId = ctx.chatId;
      if (VIVAS.has(chatId)) return '🔴 La consola en vivo ya está activa en este chat.';
      const archivo = archivoDeHoy();
      const posicion = fs.existsSync(archivo) ? fs.statSync(archivo).size : 0;
      const viva = { posicion, fin: Date.now() + DURACION_MS, actualizaciones: 0, timer: null };
      VIVAS.set(chatId, viva);
      await sock.sendMessage(chatId, { text: '🔴 *CONSOLA EN VIVO*\n\nDurante 60 segundos enviaré las líneas nuevas (máximo 8 actualizaciones).' }, { quoted: ctx.full });
      programar(sock, chatId, viva);
      return null;
    },
  },
];
