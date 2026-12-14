/**

· Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
· Copyright (C) 2026 riokuroxi-svg
· SPDX-License-Identifier: AGPL-3.0-only
·
· Este archivo está protegido. El uso de IA, traducción, refactorización o
· reescritura de código NO exime de las obligaciones de la licencia AGPL-3.0.
· Ver archivo NOTICE para más detalles.
  */
// ═══════════════════════════════════════════════════════════════════
//  play-fuentes.js — De dónde sale el audio y el video de `.play`.
//
//  Salió de cmds/downloads/play.js (que tenía 753 líneas): aquí vive
//  todo lo que consigue los bytes — búsqueda de metadata, yt-dlp local,
//  CDN de audio, APIs de video — y las dos cachés (RAM y disco) que
//  evitan bajar dos veces la misma canción.
//
//  Lo que NO está aquí: la tarjeta, los botones, las reacciones y el
//  flujo con el usuario. Eso se quedó en el comando.
// ═══════════════════════════════════════════════════════════════════

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import axios from "axios";
import { getAudioUrl } from "#downloader";
import { searchYouTube, getVideoInfoById } from "#lib/youtubeSearch";
import { fastFetch, globalFetchCache, isYtdlpAvailable, resolveYtdlpBinary } from "#lib/fastFetch";
import { downloadAudioSourceYtdlp, processMp3ForWhatsApp, isMp3Valid } from "#lib/mp3Utils";
import { argsClienteYtdlp } from "#lib/ytdlp-cliente";
import { conProceso } from "#lib/procesos";
import log from "#logger";

const execFileAsync = promisify(execFile);
const MAX_MB_VIDEO = 100 * 1024 * 1024;
let _ffmpegCheck = null;

function tieneFfmpeg() {
  if (!_ffmpegCheck) {
    _ffmpegCheck = execFileAsync("ffmpeg", ["-version"], { timeout: 3000, windowsHide: true })
      .then(() => true)
      .catch(() => false);
  }
  return _ffmpegCheck;
}

// ── Red y archivos ──────────────────────────────────────────
export async function descargarBuffer(url, timeoutMs = 5000) {
  if (!url || typeof url !== "string") return null;
  try {
    const res = await fastFetch(url, { timeout: timeoutMs });
    if (!res?.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    return buf && buf.length ? buf : null;
  } catch { return null; }
}


// ── Caché de audio: RAM y disco ─────────────────────────────
const MAX_MB_AUDIO = 50 * 1024 * 1024;

const MB = 1024 * 1024;

const AUDIO_CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_AUDIO_CACHE_ENTRIES = 10;
const DISK_AUDIO_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
// Tope heredado de 350 MB: el Disk Budget Guard (src/services/disk-guard.js)
// trabaja en modo shadow, así que todavía no lo aplica ni manda sobre este
// valor; sólo registra en su journal que el caché lo supera. Se conserva
// hasta que se apruebe la limpieza real.
const MAX_DISK_AUDIO_CACHE_BYTES = 350 * MB;
const DISK_AUDIO_CACHE_DIR = path.join(process.cwd(), "cache", "play-audio");


// ── yt-dlp local (se detecta una vez) ────────────────────────
let YTDLP = process.env.YTDLP_PATH || "yt-dlp";
let ytdlpDisponible = null;


// ── Nombres, duraciones y validaciones ──────────────────────
export function sanitizeFilename(name = "audio") {
  return String(name)
    .replace(/\.(mp3|mp4|mkv|webm|mov|avi|m4a)$/i, "")
    .replace(/[\\/:*?"<>|]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 100) || "audio";
}

export function parseDurationSeconds(label = "") {
  if (typeof label === "number" && label > 0) return Math.round(label);
  const parts = String(label || "").trim().split(":").map(Number);
  if (!parts.length || parts.some(p => !Number.isFinite(p))) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

export function esMp4Valido(buf) {
  if (!buf || buf.length < 12) return false;
  try { return buf.slice(4, 8).toString("latin1") === "ftyp"; } catch { return false; }
}


// ── Identificador de YouTube ─────────────────────────────────
export const getVideoId = (text = "") => {
  const raw = String(text || "").trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(raw)) return raw;
  const patterns = [
    /youtu\.be\/([a-zA-Z0-9_-]{11})/,
    /youtube\.com\/watch\?v=([a-zA-Z0-9_-]{11})/,
    /youtube\.com\/embed\/([a-zA-Z0-9_-]{11})/,
    /youtube\.com\/shorts\/([a-zA-Z0-9_-]{11})/,
    /youtube\.com\/live\/([a-zA-Z0-9_-]{11})/,
    /youtube\.com\/v\/([a-zA-Z0-9_-]{11})/,
    /[?&]v=([a-zA-Z0-9_-]{11})/,
  ];
  for (const pattern of patterns) {
    const m = raw.match(pattern);
    if (m?.[1]) return m[1];
  }
  return null;
};



// ── Metadata de YouTube ──────────────────────────────────────
async function getVideoInfoFast(videoId) {
  const cacheKey = `ytmeta:${videoId}`;
  const cached = globalFetchCache.get(cacheKey);
  if (cached) return cached;
  try {
    const res = await fastFetch(`https://www.youtube.com/oembed?url=https://youtu.be/${videoId}&format=json`, { timeout: 4000 });
    if (!res.ok) return null;
    const json = await res.json();
    const info = {
      videoId,
      url: `https://youtu.be/${videoId}`,
      title: json.title || "Audio",
      thumbnail: json.thumbnail_url || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      author: { name: json.author_name || "Desconocido" },
      timestamp: "0:00",
      ago: "",
      views: 0,
    };
    globalFetchCache.set(cacheKey, info, 60 * 60 * 1000);
    return info;
  } catch {
    return null;
  }
}

export async function getVideoInfo(input, video_id) {
  if (video_id) {
    const fast = await getVideoInfoFast(video_id);
    if (fast) return fast;
    try {
      const info = await getVideoInfoById(video_id);
      if (info) return { ...info, url: `https://youtu.be/${video_id}`, thumbnail: info.thumbnail || info.image };
    } catch {}
  }
  try {
    const s = await searchYouTube(input, { limit: 1 });
    const list = s?.videos || (Array.isArray(s) ? s : []);
    if (list.length > 0) return list[0];
  } catch {}
  return null;
}

// ── Caché RAM + Disco de Audio Procesado ─────────────────────


// ── Caché RAM + Disco de Audio Procesado ─────────────────────
const audioProcesadoCache = new Map();

function limpiarAudioCache() {
  const now = Date.now();
  for (const [key, entry] of audioProcesadoCache) {
    if (entry.expires <= now) audioProcesadoCache.delete(key);
  }
  while (audioProcesadoCache.size > MAX_AUDIO_CACHE_ENTRIES) {
    audioProcesadoCache.delete(audioProcesadoCache.keys().next().value);
  }
}

function audioCacheKey(job = {}) {
  return job.videoId || getVideoId(job.url) || job.url || job.title;
}

function audioDiskCachePaths(job = {}) {
  const rawKey = audioCacheKey(job);
  if (!rawKey) return null;
  const key = crypto.createHash("sha1").update(String(rawKey)).digest("hex");
  return {
    audio: path.join(DISK_AUDIO_CACHE_DIR, `${key}.mp3`),
    meta: path.join(DISK_AUDIO_CACHE_DIR, `${key}.json`),
  };
}

function leerAudioDiskCache(job = {}) {
  try {
    const paths = audioDiskCachePaths(job);
    if (!paths || !fs.existsSync(paths.audio) || !fs.existsSync(paths.meta)) return null;
    const meta = JSON.parse(fs.readFileSync(paths.meta, "utf8"));
    if (!meta?.createdAt || Date.now() - meta.createdAt > DISK_AUDIO_CACHE_TTL_MS) return null;
    const stat = fs.statSync(paths.audio);
    if (!stat.size || stat.size > MAX_MB_AUDIO) return null;
    const buffer = fs.readFileSync(paths.audio);
    if (!isMp3Valid(buffer)) return null;
    fs.utimesSync(paths.audio, new Date(), new Date());
    return { buffer, seconds: Number(meta.seconds || 0), cached: "disk" };
  } catch {
    return null;
  }
}

function guardarAudioDiskCache(job = {}, result = {}) {
  try {
    if (!result?.buffer?.length || result.buffer.length > MAX_MB_AUDIO) return;
    const paths = audioDiskCachePaths(job);
    if (!paths) return;
    fs.mkdirSync(DISK_AUDIO_CACHE_DIR, { recursive: true });
    fs.writeFileSync(paths.audio, result.buffer);
    fs.writeFileSync(paths.meta, JSON.stringify({ createdAt: Date.now(), seconds: result.seconds || 0, title: job.title || "Audio" }));
  } catch {}
}

async function descargarAudioFuenteYtdlp(url) {
  const src = await downloadAudioSourceYtdlp(url, YTDLP);
  return { buffer: src.buffer, origen: "raw-local", ext: src.ext };
}

/**
 * Respaldo de audio cuando YouTube pide verificación (IP de datacenter):
 * SoundCloud suele responder sin cookies. yt-dlp descarga el streaming HLS
 * y lo convierte con ffmpeg; --ignore-errors salta los tracks con DRM.
 *
 * @param {string} consulta
 * @returns {Promise<{buffer:Buffer, origen:string, ext:string}|null>}
 */
async function descargarAudioSoundcloud(consulta) {
  // SoundCloud corta la búsqueda en el primer «|» (devuelve 0 entradas y
  // cuelga): se quitan separadores y paréntesis antes de buscar.
  const query = String(consulta || "")
    .replace(/\s*[|·•–—]\s*/g, " ")
    .replace(/[(\[][^)\]]*[)\]]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!query) return null;
  const tmpBase = path.join(process.cwd(), "bin", ".tmp");
  try { fs.mkdirSync(tmpBase, { recursive: true }); } catch {}
  const tmpDir = fs.mkdtempSync(path.join(tmpBase, "sc-audio-"));
  const args = [
    "-f", "bestaudio[ext=m4a]/bestaudio[ext=webm]/bestaudio/best",
    "--no-playlist", "--no-warnings", "--no-part", "--ignore-errors",
    // Sin filtro caen mixes de 82 minutos (39 MB): duración y tamaño máximos.
    "--match-filter", "duration < 600 & !is_live",
    "--max-filesize", "40M",
    "--playlist-items", "1-4",
    ...argsClienteYtdlp(),
    "-o", path.join(tmpDir, "audio.%(ext)s"),
    `scsearch3:${query}`,
  ];
  try {
    // yt-dlp sale con código 1 si UN track del search tiene DRM, aunque los
    // demás se descarguen bien: el error no debe tirar el archivo válido.
    try {
      await conProceso(
        () => execFileAsync(YTDLP, args, { timeout: 35000, windowsHide: true, cwd: tmpDir }),
        "yt-dlp soundcloud",
      );
    } catch {}
    const archivo = fs.readdirSync(tmpDir).find(f => /^audio\.[a-z0-9]+$/i.test(f));
    if (!archivo) return null;
    const buffer = fs.readFileSync(path.join(tmpDir, archivo));
    if (buffer.length < 50 * 1024) return null;
    return { buffer, origen: "soundcloud", ext: path.extname(archivo).slice(1) || "audio" };
  } catch {
    return null;
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  }
}

async function descargarAudioSmart(job) {
  // 1. Probar yt-dlp local si está disponible
  if (ytdlpDisponible && job.url) {
    try {
      const src = await descargarAudioFuenteYtdlp(job.url);
      if (src?.buffer?.length) return src;
    } catch {}
  }

  // 2. Resolución vía getAudioUrl (búsqueda YouTube + yt-dlp local;
  //     los CDNs externos de terceros se eliminaron por estar caídos)
  const query = job.title ? `${job.title} ${job.channel || ""}` : (job.url || "");
  // getAudioUrl lanza cuando YouTube pide verificación por IP; sin este catch
  // se saltaba el respaldo de SoundCloud del paso 3.
  try {
    const audioData = await getAudioUrl(query);
    if (audioData?.url) {
      const res = await fastFetch(audioData.url, { timeout: 20000 });
      if (!res.ok) throw new Error(`HTTP ${res.status} al descargar stream`);
      const buffer = Buffer.from(await res.arrayBuffer());
      if (buffer.length < 20 * 1024) throw new Error("Audio corrupto o muy pequeño");
      return { buffer, origen: audioData.provider || "turbo-cdn", seconds: audioData.seconds || 0 };
    }
  } catch (e) {
    log.warn(`[play] YouTube no respondió para el audio (${String(e.message).slice(0, 80)}); probando SoundCloud`);
  }

  // 3. SoundCloud: última red cuando YouTube pide verificación por IP.
  const sc = await descargarAudioSoundcloud(query);
  if (sc?.buffer?.length) return sc;

  throw new Error("No se pudo obtener el audio de ninguna fuente");
}

async function prepararAudioProcesado(job) {
  const title = sanitizeFilename(job.title || "Audio");
  const cached = leerAudioDiskCache(job);
  if (cached) return cached;

  const audioDescargado = await descargarAudioSmart(job);
  const buffer = audioDescargado.buffer;
  if (buffer.length > MAX_MB_AUDIO) throw new Error("Archivo muy grande (>50MB)");

  let procesadoBuffer = buffer;
  let durSegundos = audioDescargado.seconds || parseDurationSeconds(job.duration);

  try {
    const p = await processMp3ForWhatsApp(
      buffer,
      title,
      // Artista real del ID3: el canal de YouTube suele ser el artista.
      // Sin canal (ej. `.mp3 <nombre>`), cae al nombre por defecto.
      sanitizeFilename(job.channel || "").slice(0, 60) || undefined,
      128,
      audioDescargado.origen || "local",
      durSegundos,
    );
    if (p?.buffer) {
      procesadoBuffer = p.buffer;
      if (p.seconds) durSegundos = p.seconds;
    }
  } catch {}

  const result = { buffer: procesadoBuffer, seconds: durSegundos };
  guardarAudioDiskCache(job, result);
  return result;
}

export function obtenerAudioProcesado(job) {
  limpiarAudioCache();
  const key = audioCacheKey(job);
  const cached = key ? audioProcesadoCache.get(key) : null;
  if (cached && cached.expires > Date.now()) return cached.promise;
  const promise = prepararAudioProcesado(job).catch(e => {
    if (key) audioProcesadoCache.delete(key);
    throw e;
  });
  if (key) audioProcesadoCache.set(key, { promise, expires: Date.now() + AUDIO_CACHE_TTL_MS });
  return promise;
}

/**
 * ⚡ PRECALENTANDO: Inicia la descarga y procesamiento del audio en background
 * apenas se envía la tarjeta visual, eliminando la espera del usuario.
 */
export function precalentarAudio(job) {
  obtenerAudioProcesado(job).catch(() => {});
}


// ── Video: yt-dlp local + parser Izuka actualizado + respaldos ──

// Itags progresivos de YouTube que ya llevan vídeo + audio muxed en un solo MP4.
const ITAGS_MUXED_PREF = [22, 18, 59, 37];
// Itags DASH video-only de YouTube (sin pista de audio: evitar si hay muxed).
const ITAGS_VIDEO_ONLY = new Set([133, 134, 135, 136, 137, 160, 298, 299, 394, 395, 396, 397, 398, 399, 400, 401]);

/**
 * Extrae una URL descargable de vídeo MP4 (con audio incluido) de la
 * respuesta de `my.izuka-api.xyz/api/downloader/ytmp4`.
 *
 * Soporta tanto el formato antiguo (`result.download_url` / `result.url`)
 * como el formato nuevo (`result.data.medias[]`), evitando elegir streams
 * DASH video-only (p. ej. itag 136/135) que llegan mudos.
 *
 * @param {any} data
 * @returns {{url:string, calidad:string, title?:string}|null}
 */
export function extraerUrlVideoIzuka(data) {
  if (!data || typeof data !== "object") return null;

  const directo = data?.result?.download_url || data?.result?.url || data?.data?.download;
  if (typeof directo === "string" && /^https?:\/\//i.test(directo)) {
    const title = data?.result?.title || data?.title;
    return { url: directo, calidad: "720p", ...(title && title !== "None" ? { title } : {}) };
  }

  const medias = data?.result?.data?.medias || data?.data?.medias || data?.result?.medias;
  if (!Array.isArray(medias) || medias.length === 0) return null;

  const tituloRaw = data?.result?.data?.title || data?.result?.title;
  const title = tituloRaw && tituloRaw !== "None" ? String(tituloRaw) : undefined;

  const candidatas = [];
  for (const m of medias) {
    if (!m || m.locked) continue;
    const url = typeof m.url === "string" ? m.url.trim() : "";
    if (!/^https?:\/\//i.test(url)) continue;
    const fmt = String(m.format || "");
    // Descartar pistas de solo audio (.m4a, .weba, .mp3, audio/mp4, audio/webm)
    if (/\.(m4a|weba|mp3|opus|ogg)\b/i.test(fmt) || /mime=audio(?:%2F|\/)/i.test(url)) continue;
    const itagMatch = url.match(/[?&]itag=(\d+)/);
    const itag = itagMatch ? Number(itagMatch[1]) : 0;
    const esMp4 = /\.mp4\b/i.test(fmt) || /mime=video(?:%2F|\/)mp4/i.test(url) || itag === 18 || itag === 22;
    candidatas.push({
      url,
      calidad: String(m.quality || (itag === 22 ? "720p" : itag === 18 ? "360p" : "MP4")),
      itag,
      esMp4,
      requiresMerge: m.requiresMerge,
    });
  }

  if (candidatas.length === 0) return null;

  // 1. Priorizar itags progresivos con audio+vídeo (22 → 720p, 18 → 360p)
  for (const preferido of ITAGS_MUXED_PREF) {
    const hit = candidatas.find((c) => c.itag === preferido);
    if (hit) return { url: hit.url, calidad: hit.calidad, ...(title ? { title } : {}) };
  }

  // 2. Cualquier MP4 que NO sea un itag DASH video-only (p. ej. proxy pre-muxed)
  const muxedGenerico = candidatas.find(
    (c) => c.esMp4 && c.requiresMerge !== true && (!c.itag || !ITAGS_VIDEO_ONLY.has(c.itag)),
  );
  if (muxedGenerico) {
    return { url: muxedGenerico.url, calidad: muxedGenerico.calidad, ...(title ? { title } : {}) };
  }

  return null;
}

/**
 * Descarga el vídeo directamente con `yt-dlp` local (sin depender de APIs
 * públicas). Si hay `ffmpeg` combina hasta 720p H.264 + AAC; si no hay
 * `ffmpeg` descarga el formato progresivo MP4 con audio incluido (`itag 18`).
 *
 * @param {string} videoUrl
 * @returns {Promise<{buffer:Buffer, calidad:string, origen:string}|null>}
 */
/**
 * Extrae la metadata de un video de cualquier sitio que entienda yt-dlp
 * (Facebook, X, TikTok, Instagram, Vimeo...), sin descargar el archivo.
 *
 * Por qué existe: los scrapers propios de Facebook/X/TikTok se rompen en
 * cuanto el sitio cambia el HTML o bloquea IPs de datacenter; yt-dlp está
 * mantenido a diario y resuelve lo mismo con `--simulate`.
 *
 * @param {string} url
 * @returns {Promise<{title:string|null, duration:number|null, thumbnail:string|null, ext:string|null, webpage_url:string|null, description:string|null}|null>}
 */
export async function metadataConYtdlp(url) {
  if (!url || typeof url !== "string") return null;
  const disponible = await prepararYtdlp();
  if (!disponible) return null;
  const args = [
    "--simulate", "--no-warnings", "--no-playlist", "--socket-timeout", "15",
    "--print", "%(.{title,duration,thumbnail,ext,webpage_url,description})j",
    "--", url,
  ];
  try {
    const { stdout } = await conProceso(
      () => execFileAsync(YTDLP, args, { timeout: 25000, windowsHide: true }),
      "yt-dlp metadata",
    );
    const linea = String(stdout || "").trim().split(/\r?\n/).filter(Boolean).at(-1);
    if (!linea) return null;
    const j = JSON.parse(linea);
    if (!j || (!j.title && !j.webpage_url)) return null;
    return {
      title: j.title || null,
      duration: Number(j.duration) || null,
      thumbnail: j.thumbnail || null,
      ext: j.ext || null,
      webpage_url: j.webpage_url || url,
      description: j.description || null,
    };
  } catch {
    return null;
  }
}

export async function descargarVideoYtdlp(videoUrl) {
  if (!videoUrl || typeof videoUrl !== "string") return null;
  const disponible = await prepararYtdlp();
  if (!disponible) return null;

  const conFfmpeg = await tieneFfmpeg();
  const formato = conFfmpeg
    ? "bestvideo[height<=720][vcodec^=avc1][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=720][ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4][acodec!=none][vcodec!=none]/18/best[ext=mp4]"
    : "best[ext=mp4][acodec!=none][vcodec!=none]/18/best[ext=mp4]";

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "shin-playvid-"));
  const outTemplate = path.join(tmpDir, "video.%(ext)s");
  const argsBase = [
    "-f", formato,
    ...(conFfmpeg ? ["--merge-output-format", "mp4"] : []),
    "-N", "4",
    "--no-playlist",
    "--no-warnings",
    "--max-filesize", "100M",
    ...argsClienteYtdlp(),
    "-o", outTemplate,
    "--", videoUrl,
  ];
  const argsConJs = process.execPath
    ? ["--js-runtimes", `node:${process.execPath}`, ...argsBase]
    : argsBase;

  try {
    try {
      await conProceso(
        () => execFileAsync(YTDLP, argsConJs, { timeout: 180000, windowsHide: true, cwd: tmpDir }),
        "yt-dlp video",
      );
    } catch (err) {
      const msgErr = String(err?.stderr || err?.message || "");
      // Compatibilidad con versiones viejas de yt-dlp que no conocen --js-runtimes
      if (/--js-runtimes|unrecognized|no such option/i.test(msgErr)) {
        await conProceso(
          () => execFileAsync(YTDLP, argsBase, { timeout: 180000, windowsHide: true, cwd: tmpDir }),
          "yt-dlp video (reintento)",
        );
      } else {
        throw err;
      }
    }

    const archivos = fs
      .readdirSync(tmpDir)
      .filter((f) => /\.(mp4|mkv|webm|mov)$/i.test(f) && !f.endsWith(".part"));
    if (archivos.length === 0) return null;

    const ruta = path.join(tmpDir, archivos[0]);
    const st = fs.statSync(ruta);
    if (!st.size || st.size < 20 * 1024 || st.size > MAX_MB_VIDEO) return null;

    const buffer = fs.readFileSync(ruta);
    return { buffer, calidad: conFfmpeg ? "720p" : "360p", origen: "yt-dlp" };
  } catch (err) {
    log.warn("[play] yt-dlp video falló, probando respaldo API: " + String(err?.message || err).slice(0, 140));
    return null;
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  }
}

export async function descargarVideoApis(videoUrl) {
  // 1. Motor local yt-dlp (misma vía confiable que los audios MP3)
  try {
    const local = await descargarVideoYtdlp(videoUrl);
    if (local?.buffer?.length > 20 * 1024) return local;
  } catch {}

  const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36";

  // 2. Izuka ytmp4 (esquema nuevo result.data.medias[] y legado)
  try {
    const res = await axios.get(`https://my.izuka-api.xyz/api/downloader/ytmp4?url=${encodeURIComponent(videoUrl)}`, {
      timeout: 12000,
      headers: { "User-Agent": UA },
    });
    const izuka = extraerUrlVideoIzuka(res.data);
    if (izuka?.url) {
      const vRes = await fastFetch(izuka.url, { timeout: 60000 });
      if (vRes.ok) {
        const buffer = Buffer.from(await vRes.arrayBuffer());
        if (buffer.length > 50 * 1024) return { buffer, calidad: izuka.calidad || "360p", origen: "izuka" };
      }
    }
  } catch {}

  // 3. Nexray ytmp4 (respaldo secundario)
  try {
    const res = await axios.get(`https://api.nexray.eu.cc/downloader/ytmp4?url=${encodeURIComponent(videoUrl)}`, {
      timeout: 12000,
      headers: { "User-Agent": UA },
    });
    const dl = res.data?.result?.url || res.data?.result?.download_url;
    if (dl && /^https?:\/\//i.test(dl)) {
      const vRes = await fastFetch(dl, { timeout: 60000 });
      if (vRes.ok) {
        const buffer = Buffer.from(await vRes.arrayBuffer());
        if (buffer.length > 50 * 1024) return { buffer, calidad: "360p", origen: "nexray" };
      }
    }
  } catch {}

  throw new Error("No se pudo obtener el video");
}

// ── Listener de Botones, Citas y Reacciones ─────────────────

/**
 * Detecta yt-dlp una sola vez y dice si está disponible.
 * Antes vivía dentro del comando; ahora el módulo es quien lo sabe.
 * Se guarda la promesa (no solo el resultado) para que dos llamadas a la
 * vez compartan la misma detección en lugar de lanzar dos.
 * @returns {Promise<boolean>}
 */
export function prepararYtdlp() {
  if (!deteccionYtdlp) deteccionYtdlp = detectarYtdlp();
  return deteccionYtdlp;
}

let deteccionYtdlp = null;
async function detectarYtdlp() {
  ytdlpDisponible = await isYtdlpAvailable();
  if (ytdlpDisponible) {
    const bin = await resolveYtdlpBinary();
    if (bin) YTDLP = bin;
    log.info(`[play] ⚡ yt-dlp detectado (${YTDLP}): descargas locales rápidas`);
  }
  return !!ytdlpDisponible;
}
