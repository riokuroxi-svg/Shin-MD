/**

· Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
· Copyright (C) 2026 riokuroxi-svg
· SPDX-License-Identifier: AGPL-3.0-only
·
· Este archivo está protegido. El uso de IA, traducción, refactorización o
· reescritura de código NO exime de las obligaciones de la licencia AGPL-3.0.
· Ver archivo NOTICE para más detalles.
  */
// Utilidades para manejar MP3 sin corrupciones
// Basado en las recomendaciones oficiales de issues de Baileys (#1797) y pruebas reales
// WhatsApp Android renombra a AUD-xxxx cuando:
//   1. El MP3 tiene metadatos ID3 corruptos/duplicados/gigantes
//   2. La portada embebida es demasiado grande (>500KB o >1000px causa fallos)
//   3. El codec/header MPEG no es estándar (Xing/VBR headers rotos)
// Solución: RECODIFICAR COMPLETAMENTE el MP3 con libmp3lame a 128kbps 44100Hz stereo,
//           portada 500x500 JPEG comprimida (~30KB), ID3v2.3 limpio.
import { execFile } from 'child_process';
import { promisify } from 'util';
import fs from 'fs';
import path from 'path';
import os from 'os';
import zlib from 'zlib';
import {
  getYtdlpEnv,
  getAppTmpDir,
  esErrorPYI,
  forceReinstallYtdlp,
} from '#lib/ytdlp';

const exec = promisify(execFile);
// Portada embebida en el MP3 (ID3v2 APIC).
//  · media/covers/*.jpg|png → galería: se elige una AL AZAR por canción.
//  · media/audio-cover.jpg  → portada única de respaldo (compatibilidad).
// Si no hay ninguna, el MP3 sale sin portada (nunca revienta).
const COVER_PATH = path.join(process.cwd(), 'media', 'audio-cover.jpg');
const COVER_DIR = path.join(process.cwd(), 'media', 'covers');
const COVER_EXT = /\.(jpe?g|png)$/i;
// Tope duro: una portada >500KB hace que WhatsApp Android renombre el audio
// a AUD-xxxx (ver cabecera de este archivo). Las que se pasen, se ignoran.
const COVER_MAX_BYTES = 500 * 1024;
const ALBUM_NAME = (process.env.MUSIC_ALBUM_NAME || 'Shin-MD').slice(0, 60);
const DEFAULT_ARTIST = (process.env.MUSIC_ARTIST_NAME || 'Shin-MD').slice(0, 60);
let ffmpegDisponible = null;

// ── Resolución de ffmpeg/ffprobe (con auto-descarga si no están) ──────────
// En contenedores de hosting (BoxMine) suele faltar ffmpeg. Si no está en el
// sistema, el bot descarga un binario estático a bin/ffmpeg (y ffprobe) y lo
// usa, para que .play MP3 funcione sin que el usuario instale nada.
let _ffmpegPath = null, _ffmpegResuelto = false;
let _ffprobePath = null, _ffprobeResuelto = false;
const FFMPEG_RELEASE = 'b6.1.1';

async function _buscarCmd(cmd) {
  const candidatos = [
    path.join(process.cwd(), 'bin', cmd),
    `/usr/local/bin/${cmd}`,
    `/usr/bin/${cmd}`,
    cmd,
  ];
  for (const c of candidatos) {
    try { await exec(c, ['-version'], { timeout: 5000 }); return c; } catch {}
  }
  return null;
}

function _assetPara(cmd) {
  const { platform, arch } = process;
  if (platform === 'linux') {
    if (arch === 'x64') return `${cmd}-linux-x64.gz`;
    if (arch === 'arm64') return `${cmd}-linux-arm64.gz`;
    if (arch === 'arm') return `${cmd}-linux-arm.gz`;
  } else if (platform === 'darwin') {
    return arch === 'arm64' ? `${cmd}-darwin-arm64.gz` : `${cmd}-darwin-x64.gz`;
  } else if (platform === 'win32') {
    return `${cmd}-win32-x64.gz`;
  }
  return null;
}

async function _descargarBinario(cmd) {
  try {
    const asset = _assetPara(cmd);
    if (!asset) return null;
    const binDir = path.join(process.cwd(), 'bin');
    fs.mkdirSync(binDir, { recursive: true });
    const binPath = path.join(binDir, cmd);
    const res = await fetch(`https://github.com/eugeneware/ffmpeg-static/releases/download/${FFMPEG_RELEASE}/${asset}`);
    if (!res.ok) return null;
    const gz = Buffer.from(await res.arrayBuffer());
    const buf = zlib.gunzipSync(gz);
    fs.writeFileSync(binPath, buf);
    if (process.platform !== 'win32') fs.chmodSync(binPath, 0o755);
    return binPath;
  } catch { return null; }
}

async function _resolverBinario(cmd) {
  if (cmd === 'ffmpeg' && _ffmpegResuelto) return _ffmpegPath;
  if (cmd === 'ffprobe' && _ffprobeResuelto) return _ffprobePath;
  let p = await _buscarCmd(cmd);
  if (!p) {
    p = await _descargarBinario(cmd);
    if (p) { try { await exec(p, ['-version'], { timeout: 10000 }); } catch { p = null; } }
  }
  if (cmd === 'ffmpeg') { _ffmpegPath = p; _ffmpegResuelto = true; }
  else { _ffprobePath = p; _ffprobeResuelto = true; }
  return p;
}

export async function resolveFfmpeg() {
  return await _resolverBinario('ffmpeg');
}
export async function resolveFfprobe() {
  return await _resolverBinario('ffprobe');
}

async function hasFfmpeg() {
  if (ffmpegDisponible !== null) return ffmpegDisponible;
  ffmpegDisponible = Boolean(await resolveFfmpeg());
  return ffmpegDisponible;
}

// Verifica si un buffer es un MP3 válido por magic bytes
export function isMp3Valid(buf) {
  if (!buf || buf.length < 10) return false;
  // ID3v2 header (10 bytes): 'ID3' + ver_mayor + ver_menor + flags + tamaño(4 bytes syncsafe)
  if (buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33) {
    // Tamaño del tag en bytes 6-9 (syncsafe: cada byte usa solo 7 bits)
    const tagSize = ((buf[6] & 0x7F) << 21) | ((buf[7] & 0x7F) << 14) | ((buf[8] & 0x7F) << 7) | (buf[9] & 0x7F);
    if (tagSize > 512 * 1024) return false; // ID3 tag demasiado grande, WhatsApp lo renombra a AUD-xxxx
    return true;
  }
  // MPEG frame sync (0xFF 0xE0..0xFF) - MP3 sin ID3
  if (buf[0] === 0xFF && (buf[1] & 0xE0) === 0xE0) return true;
  return false;
}

// Obtener duración en segundos con ffprobe (exportable para que el comando lo use como 'seconds')
export async function getMp3Duration(filePath) {
  try {
    const { stdout } = await exec(await resolveFfprobe() || 'ffprobe', [
      '-v', 'quiet',
      '-print_format', 'json',
      '-show_format',
      filePath
    ], { timeout: 10000 });
    const data = JSON.parse(stdout);
    return Math.round(parseFloat(data.format?.duration || 0));
  } catch {
    return 0;
  }
}

// ── Galería de portadas ──────────────────────────────────────────────
// Se relee cada 60s para poder agregar/quitar imágenes sin reiniciar el bot.
let _coverCache = { at: 0, list: [] };

function _esPortadaUsable(p) {
  try {
    const st = fs.statSync(p);
    return st.isFile() && st.size > 0 && st.size <= COVER_MAX_BYTES;
  } catch { return false; }
}

/** Lista de portadas disponibles (rutas absolutas). Puede venir vacía. */
export function listAudioCovers(force = false) {
  if (!force && Date.now() - _coverCache.at < 60000) return _coverCache.list;
  const list = [];
  try {
    for (const f of fs.readdirSync(COVER_DIR)) {
      if (!COVER_EXT.test(f)) continue;
      const p = path.join(COVER_DIR, f);
      if (_esPortadaUsable(p)) list.push(p);
    }
  } catch {}
  list.sort();
  // Respaldo: la portada única de siempre
  if (!list.length && _esPortadaUsable(COVER_PATH)) list.push(COVER_PATH);
  _coverCache = { at: Date.now(), list };
  return list;
}

/** Elige una portada al azar. Devuelve '' si no hay ninguna disponible. */
export function pickAudioCover() {
  const list = listAudioCovers();
  if (!list.length) return '';
  return pickRandom(list);
}

// Portada ya optimizada en disco (500x500, ~30-55KB). Se elige una al azar
// por canción para que la galería rote sola.
async function getOptimizedCover() {
  return pickAudioCover() || COVER_PATH;
}

/**
 * REMUX rápido: copia el audio sin recodificar y solo incrusta portada +
 * metadatos limpios. Válido únicamente para MP3 generados por ffmpeg
 * (descargas locales con yt-dlp). Devuelve null si no valida → el
 * llamador cae a la recodificación completa (seguridad AUD-xxxx intacta).
 */
import log from "#logger";
import { pickRandom } from "#lib/random";
import { argsClienteYtdlp } from "#lib/ytdlp-cliente";
async function remuxConPortada(inputBuffer, safeTitle, artista, coverPath, secondsHint = 0) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ginko-remux-'));
  const inPath = path.join(tmpDir, 'input.mp3');
  const outPath = path.join(tmpDir, 'final.mp3');
  try {
    fs.writeFileSync(inPath, inputBuffer);
    const hasCover = coverPath && fs.existsSync(coverPath);

    const args = ['-hide_banner', '-loglevel', 'error', '-y', '-i', inPath];
    if (hasCover) args.push('-i', coverPath);
    args.push('-map', '0:a');
    if (hasCover) {
      args.push('-map', '1:v', '-c:v', 'mjpeg', '-disposition:v', 'attached_pic',
        '-metadata:s:v', 'comment=Cover (front)', '-metadata:s:v', 'title=Album cover');
    }
    args.push(
      '-c:a', 'copy',            // ⚡ NO recodificar: el audio de yt-dlp ya es limpio
      '-id3v2_version', '3',
      '-map_metadata', '-1',
      '-metadata', `title=${safeTitle}`,
      '-metadata', `artist=${artista}`,
      '-metadata', 'album=Shin-MD Music',
      '-avoid_negative_ts', 'make_zero',
      outPath,
    );

    await exec(await resolveFfmpeg() || 'ffmpeg', args, { timeout: 60000, maxBuffer: 10 * 1024 * 1024 });
    if (!fs.existsSync(outPath)) return null;

    const finalBuf = fs.readFileSync(outPath);
    if (!isMp3Valid(finalBuf)) return null;

    const seconds = secondsHint > 0 ? secondsHint : await getMp3Duration(outPath);
    return { buffer: finalBuf, seconds };
  } catch (e) {
    log.info('[mp3Utils] remux rápido falló:', e.message?.slice(0, 120));
    return null;
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  }
}

/**
 * Procesa un buffer MP3 para que WhatsApp lo acepte como archivo de música.
 * - origen 'local' (audio descargado con yt-dlp, ya limpio de ffmpeg):
 *   REMUX rápido — copia el audio sin recodificar y solo incrusta portada
 *   y metadatos (~0.1s vs ~6s). Si el resultado no valida, cae
 *   automáticamente a la recodificación completa.
 * - origen 'api' (APIs públicas, MP3s con headers posibles rotos):
 *   RECODIFICACIÓN completa con libmp3lame (fix del AUD-xxxx).
 * Devuelve { buffer, seconds }
 */
export async function processMp3ForWhatsApp(inputBuffer, titulo, artista = DEFAULT_ARTIST, bitrateKbps = 128, origen = 'api', secondsHint = 0) {
  // Verificar ffmpeg una sola vez por proceso; evita pagar `ffmpeg -version` en cada canción.
  if (!(await hasFfmpeg())) return { buffer: inputBuffer, seconds: 0 };

  const coverPath = await getOptimizedCover();
  const hasCover = fs.existsSync(coverPath);
  const safeTitle = String(titulo || 'Audio').slice(0, 200);

  // ── Vía rápida: remux para audio limpio o CDN válido ──
  if (origen === 'local' || origen === 'cdn' || origen === 'turbo-cdn' || isMp3Valid(inputBuffer)) {
    const rapido = await remuxConPortada(inputBuffer, safeTitle, artista, coverPath, secondsHint);
    if (rapido) return rapido;
    log.info('[mp3Utils] remux no válido → recodificación completa de respaldo');
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ginko-mp3-'));
  const inPath = path.join(tmpDir, 'input.mp3');
  const outPath = path.join(tmpDir, 'final.mp3');

  try {
    fs.writeFileSync(inPath, inputBuffer);

    const args = ['-hide_banner', '-loglevel', 'error', '-y', '-i', inPath];

    // Agregar la portada como segundo input si existe
    if (hasCover) {
      args.push('-i', coverPath);
    }

    // Mapear streams: audio del input 0, imagen del input 1 si existe
    args.push('-map', '0:a');
    if (hasCover) {
      args.push('-map', '1:v');
    }

    // ⚠️ REC0DIFICAR SIEMPRE (no usar -c copy) para reparar headers Xing/VBR corruptos
    // y eliminar metadatos antiguos. 44100Hz stereo = formato que WhatsApp acepta 100%
    args.push(
      '-c:a', 'libmp3lame',
      '-b:a', `${bitrateKbps}k`,
      '-threads', '0',
      '-ar', '44100',
      '-ac', '2',
      '-id3v2_version', '3',      // ID3v2.3: máxima compatibilidad con Android/iOS/WhatsApp
      '-write_id3v1', '1',         // Agregar ID3v1 también para reproductores antiguos
      '-map_metadata', '-1',       // ❌ BORRAR TODOS los metadatos anteriores de yt-dlp
    );

    if (hasCover) {
      // La portada va como stream de video con disposición attached_pic (portada embebida)
      args.push(
        '-c:v', 'mjpeg',           // JPEG para la portada
        '-disposition:v', 'attached_pic',
        '-metadata:s:v', 'comment=Cover (front)',
        '-metadata:s:v', 'title=Album cover',
      );
    }

    // Metadatos limpios
    args.push(
      '-metadata', `title=${safeTitle}`,
      '-metadata', `artist=${artista}`,
      '-metadata', 'album=Shin-MD Music',
    );

    // Asegurar que el MP3 no tenga problemas de timestamps negativos
    args.push('-avoid_negative_ts', 'make_zero');
    args.push(outPath);

    await exec(await resolveFfmpeg() || 'ffmpeg', args, {
      timeout: 60000,
      maxBuffer: 10 * 1024 * 1024
    });

    if (!fs.existsSync(outPath)) return { buffer: inputBuffer, seconds: 0 };

    const finalBuf = fs.readFileSync(outPath);

    // Verificar que el resultado sea un MP3 válido
    if (!isMp3Valid(finalBuf)) {
      log.info('[mp3Utils] Advertencia: MP3 procesado no superó validación, devolviendo original');
      return { buffer: inputBuffer, seconds: 0 };
    }

    // Calcular duración
    const seconds = secondsHint > 0 ? secondsHint : await getMp3Duration(outPath);

    return { buffer: finalBuf, seconds };
  } catch (e) {
    log.info('[mp3Utils] Error procesando MP3:', e.message?.slice(0, 200));
    return { buffer: inputBuffer, seconds: 0 };
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  }
}

// Compatibilidad con código viejo que usa addCustomCoverToMp3
export async function addCustomCoverToMp3(inputBuffer, titulo, artista) {
  const { buffer } = await processMp3ForWhatsApp(inputBuffer, titulo, artista);
  return buffer;
}

// Descarga audio de YouTube con yt-dlp a un ARCHIVO TEMPORAL (sin mezclar logs con binario)
export async function downloadAudioYtdlp(url, modo = 'fast', ytdlpPath = 'yt-dlp') {
  let bin = ytdlpPath;
  // Máximo 2 intentos: si el binario falla por error PyInstaller (PYI-*, típico de
  // contenedores con /tmp problemático), se re-instala verificado y se reintenta.
  for (let intento = 0; intento < 2; intento++) {
    const tmpDir = fs.mkdtempSync(path.join(getAppTmpDir(), 'ginko-dl-'));
    const outTemplate = path.join(tmpDir, 'audio.%(ext)s');
    let audioQuality = '128K'; // estándar MP3 pasable sin inflar demasiado el archivo
    if (modo === 'mp3') audioQuality = '0'; // máxima del origen cuando se pida modo MP3/HQ
    if (modo === 'normal') audioQuality = '128K';
    if (modo === 'fast') audioQuality = '128K';

    const args = [
      '-f', 'bestaudio/best',
      '-x',
      '--audio-format', 'mp3',
      '--audio-quality', audioQuality,
      '--no-playlist',
      '--no-warnings',
      ...argsClienteYtdlp(),       // cliente por defecto de yt-dlp (ver #lib/ytdlp-cliente)
      '--no-embed-metadata',       // NO embeber metadatos de YouTube (ffmpeg los pondrá limpios)
      '--no-embed-chapters',
      '--no-part',                 // escribe directo, menos I/O de .part
      '-N', '8',
      '-o', outTemplate,
      '--', url
    ];

    let outputFile = null;
    try {
      // env fija TMPDIR/TMP/TEMP a un dir de disco propiedad del bot → la
      // extracción de PyInstaller no usa /tmp (evita PYI-180: decomposition -1).
      await exec(bin, args, {
        timeout: 120000,
        windowsHide: true,
        cwd: tmpDir,
        maxBuffer: 10 * 1024 * 1024,
        env: getYtdlpEnv(),
      });
      // Buscar el archivo descargado
      const files = fs.readdirSync(tmpDir).filter(f => f.endsWith('.mp3'));
      if (files.length === 0) throw new Error('No se encontró el archivo MP3 descargado');
      outputFile = path.join(tmpDir, files[0]);
      let buf = fs.readFileSync(outputFile);
      if (!isMp3Valid(buf)) throw new Error('El archivo descargado no es un MP3 válido');

      return buf;
    } catch (e) {
      if (intento === 0 && esErrorPYI(e)) {
        log.warn(`[yt-dlp] falló con error PyInstaller; auto-reparando y reintentando... ${String(e?.stderr || '').slice(0, 160)}`);
        const nuevo = await forceReinstallYtdlp();
        if (nuevo) { bin = nuevo; continue; }
      }
      throw e;
    } finally {
      try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
    }
  }
}


// Descarga solo la fuente de audio comprimida (m4a/webm) sin convertir.
// Para .play esto permite hacer UNA sola pasada de ffmpeg después: convertir
// a MP3 128K + portada/metadatos Ginko, en vez de convertir con yt-dlp y luego
// volver a remuxear para la portada.
//
// Nota (velocidad/fiabilidad en contenedores): YouTube bot-bloquea / ralentiza
// la IP de datacenter (BoxMine/VPS), y no todos los "player_client" responden
// igual. Algunos devuelven "Requested format is not available" o "Sign in to
// confirm you're not a bot". Rotamos por una lista de clientes, probando el
// siguiente solo si el anterior falla. En Termux (IP residencial) el primero
// (android,web,web_embedded) ya funciona, así que no cambia el comportamiento:
// solo añadimos opciones por si el primero no responde.
const DEFAULT_YTDLP_CLIENTS = [
  'default',                  // el de yt-dlp: el que pasa el PO-token desde datacenter (probado 2026-10-02)
  'android,web,web_embedded', // el de antes (ya pulido para Termux)
  'tv_embedded',              // suele esquivar el bloqueo de datacenters
  'web_safari',
  'ios',
  'android_vr',
];

async function _descargarFuenteUnCliente(url, bin, playerClient) {
  const tmpDir = fs.mkdtempSync(path.join(getAppTmpDir(), 'ginko-src-'));
  const outTemplate = path.join(tmpDir, 'audio.%(ext)s');
  const args = [
    '-f', 'bestaudio[ext=m4a]/bestaudio[ext=webm]/bestaudio/best',
    '--no-playlist',
    '--no-warnings',
    '--no-embed-metadata',
    '--no-embed-chapters',
    ...argsClienteYtdlp(playerClient),
    '--no-part',                 // escribe directo, menos I/O de .part
    '-N', '8',
    '-o', outTemplate,
    '--', url
  ];
  try {
    await exec(bin, args, {
      timeout: 120000,
      windowsHide: true,
      cwd: tmpDir,
      maxBuffer: 10 * 1024 * 1024,
      env: getYtdlpEnv(),
    });
    const files = fs.readdirSync(tmpDir).filter((file) => /^audio\.[a-z0-9]+$/i.test(file));
    if (files.length === 0) throw new Error('No se encontró la fuente de audio descargada');
    const outputFile = path.join(tmpDir, files[0]);
    const buf = fs.readFileSync(outputFile);
    if (!buf || buf.length < 50 * 1024) throw new Error('Fuente de audio demasiado pequeña');
    return { buffer: buf, ext: path.extname(outputFile).slice(1).toLowerCase() || 'audio', playerClient };
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  }
}

export async function downloadAudioSourceYtdlp(url, ytdlpPath = 'yt-dlp', clients = null) {
  const playerClients = Array.isArray(clients) && clients.length ? clients : DEFAULT_YTDLP_CLIENTS;
  let bin = ytdlpPath;
  let reparado = false;
  let lastError = null;
  for (const playerClient of playerClients) {
    try {
      return await _descargarFuenteUnCliente(url, bin, playerClient);
    } catch (e) {
      // Auto-reparación del binario (PYI-*, /tmp roto) una sola vez durante esta descarga.
      if (!reparado && esErrorPYI(e)) {
        reparado = true;
        log.warn(`[yt-dlp] error PyInstaller; auto-reparando y reintentando... ${String(e?.stderr || '').slice(0, 160)}`);
        const nuevo = await forceReinstallYtdlp();
        if (nuevo) { bin = nuevo; continue; } // reintenta el MISMO cliente con el binario nuevo
      }
      lastError = e;
      // Youtube bloqueó/throttló este cliente / formato no disponible → probar el siguiente.
    }
  }
  throw lastError || new Error('No se pudo descargar la fuente de audio (sin clientes probados)');
}
