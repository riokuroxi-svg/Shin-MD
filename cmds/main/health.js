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
import os from 'os';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { sizeFormatter } from 'human-readable';
import db from '../../src/services/ginko-db.js';
import { isYtdlpAvailable } from '#lib/fastFetch';
import {
  installPassiveErrorRecorder,
  logBotError,
  getBotErrors,
  clearBotErrors,
  getBotErrorCount,
  formatUptime,
  truncateError,
} from '#lib/diagnostics';
import { enviarEstadoIntegrado, tabla, texto, codigo } from '../../src/lib/menu-kit/rich.js';
import { getVerifiedQuoted } from '../../src/lib/contextBuilder.js';
import { getBreakerStatus, resetBreaker } from '#lib/apiBreaker';

// El recorder de errores se registra una sola vez. Inofensivo y aditivo.
installPassiveErrorRecorder();

const exec = promisify(execFile);
const format = sizeFormatter({ std: 'JEDEC', decimalPlaces: 2, keepTrailingZeroes: false, render: (literal, symbol) => `${literal} ${symbol}B` });

let _ffmpegCache = null;
async function hasFfmpeg() {
  if (_ffmpegCache !== null) return _ffmpegCache;
  try {
    await exec('ffmpeg', ['-version'], { timeout: 5000 });
    _ffmpegCache = true;
  } catch {
    _ffmpegCache = false;
  }
  return _ffmpegCache;
}

const yesNo = (ok) => (ok ? '✅ Sí' : '❌ No');

export default {
  command: ['health', 'statsbot', 'salud'],
  category: 'main',
  description: 'Ver la salud del bot (RAM, uptime, yt-dlp/ffmpeg y errores recientes).',
  run: async ({ msg, sock, usedPrefix, isOwner }) => {
    try {
      // Subcomando para limpiar el historial de errores (solo owner)
      const sub = (msg.text || '').split(/\s+/)[1]?.toLowerCase();
      if (sub === 'clear' || sub === 'limpiar') {
        if (!isOwner) {
          return msg.reply('> *Health clear* solo puede usarlo el *creador/owner* del bot.');
        }
        clearBotErrors();
        return msg.reply('> ✅ Historial de errores recientes restablecido.');
      }
      // Subcomando para reactivar los circuit-breakers (solo owner)
      if (sub === 'breaker' && (msg.text || '').split(/\s+/)[2]?.toLowerCase() === 'reset') {
        if (!isOwner) {
          return msg.reply('> *Health breaker reset* solo puede usarlo el *creador/owner* del bot.');
        }
        resetBreaker();
        return msg.reply('> ✅ Circuit-breakers restablecidos. Los servicios volverán a intentarse.');
      }

      const botId = sock?.user?.id ? `botJid(sock)` : '';
      const settings = botId ? (db.getSettings(botId) || {}) : {};
      const botname = settings.botname || global.botname || 'Ginko-MD';
      const isOficial = global.sock?.user?.id && botId === (botJid(global.sock));
      const botType = isOficial ? 'Principal/Owner' : 'Sub Bot';
      const connected = !!sock?.user;

      // Recursos
      const memTotal = os.totalmem();
      const memFree = os.freemem();
      const memUsed = memTotal - memFree;
      const mu = process.memoryUsage();

      // Estado de herramientas externas (en paralelo, sin bloquear mucho)
      const [ytdlpOk, ffmpegOk] = await Promise.all([isYtdlpAvailable(), hasFfmpeg()]);

      const users = db.getUser()?.length || 0;
      const groups = db.getChat()?.length || 0;
      const cmdsExec = settings.commandsejecut || 0;

      // Últimos errores (owner ve el detalle; los demás solo el conteo)
      const errCount = getBotErrorCount();
      const errLines = isOwner
        ? getBotErrors(5).map((e) => {
            const t = new Date(e.ts);
            const hhmm = `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`;
            return `▸ ${hhmm} · [${e.scope}] ${truncateError(e.message, 110)}`;
          })
        : [];

      const subs = [
        texto(`《⊛》 Salud de *${botname}*`),
        tabla('Estado', [
          ['Campo', 'Valor'],
          ['Conexión', connected ? '🟢 Conectado' : '🟡 Conectando/Reconectando'],
          ['Tipo', botType],
          ['Node.js', process.version],
          ['Uptime bot', formatUptime(process.uptime())],
          ['Uptime sistema', formatUptime(os.uptime())],
          ['CPU', `${os.cpus().length} cores · ${os.arch()}`],
        ]),
        tabla('Recursos', [
          ['Campo', 'Valor'],
          ['RAM sistema', `${format(memUsed)} / ${format(memTotal)}`],
          ['RAM bot (RSS)', format(mu.rss)],
          ['Heap usado', format(mu.heapUsed)],
        ]),
        tabla('Servicio', [
          ['Campo', 'Valor'],
          ['yt-dlp', yesNo(ytdlpOk)],
          ['ffmpeg', yesNo(ffmpegOk)],
          ['Usuarios', users.toLocaleString()],
          ['Grupos', groups.toLocaleString()],
          ['Comandos', cmdsExec.toLocaleString()],
          ...(isOwner ? [] : [['Errores recientes', String(errCount)]]),
        ]),
      ];

      if (isOwner) {
        subs.push(texto(`❖ Errores recientes (${errCount}):`));
        subs.push(codigo(errLines.length ? errLines.join('\n') : '▸ (sin errores registrados)', 'text'));
        const breakers = getBreakerStatus();
        if (breakers.length) {
          subs.push(tabla('Circuit-breakers', [
            ['Servicio', 'Estado'],
            ...breakers.map((b) => {
              const st = b.state === 'open' ? '🟥 PAUSADO' : b.state === 'half-open' ? '🟨 SONDEANDO' : '🟢 OK';
              const extra = b.state === 'open' && b.retryInMs > 0 ? ` · reintenta en ${Math.ceil(b.retryInMs / 1000)}s` : '';
              return [b.service, `${st} (${b.failures} fallo${b.failures === 1 ? '' : 's'})${extra}`];
            }),
          ]));
          subs.push(texto(`> Resetear todos: *${usedPrefix}health breaker reset*`));
        } else {
          subs.push(texto('⬢ Circuit-breaker: ▸ (sin servicios monitoreados aún)'));
        }
      }

      subs.push(texto(`> Owner puede ver el detalle con *${usedPrefix}health* y borrarlo con *${usedPrefix}health clear*. Si necesitas ayuda con yt-dlp/ffmpeg revisa *docs/YTDLP-INSTALACION.md*.`));
      await enviarEstadoIntegrado(sock, msg.chat, subs, {
        cita: getVerifiedQuoted(),
        botones: [
          { id: 'ping', text: '⚡ Ping' },
          { id: 'runtime', text: '⏱️ Runtime' },
        ],
      });
    } catch (e) {
      logBotError('health', e);
      return msg.reply(`> Ocurrió un error con *health*.\n> [Error: *${e.message}*]`);
    }
  },
};
