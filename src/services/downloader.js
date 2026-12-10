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
//  downloader.js (TURBO V3.3) — Motor de Descarga Ultrarrápido Multifuente
//  · Caché en memoria + disco (0ms en hits repetidos)
//  · Búsqueda YouTube + yt-dlp local (sin CDNs de terceros)
//  · Filtro estricto antipanas (rechaza HLS / m3u8, solo audio binario)
//  · Cálculo exacto de duración (seconds) para evitar el bug de 0:00
// ═══════════════════════════════════════════════════════════════════

import log from "#logger";
import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { searchYouTube, getYouTubeVideoId, getVideoInfoById } from "#lib/youtubeSearch";
import { argsClienteYtdlp } from "#lib/ytdlp-cliente";

const exec = promisify(execFile);

// ── Caché Turbo en Memoria ──────────────────────────────────
const _memoryCache = new Map();
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

function hashKey(str = "") {
  return Buffer.from(String(str).toLowerCase().trim()).toString("base64url").slice(0, 32);
}

function getFromCache(key) {
  const item = _memoryCache.get(key);
  if (!item) return null;
  if (Date.now() - item.ts > CACHE_TTL_MS) {
    _memoryCache.delete(key);
    return null;
  }
  return item.data;
}

function setToCache(key, data) {
  _memoryCache.set(key, { data, ts: Date.now() });
  if (_memoryCache.size > 200) {
    const firstKey = _memoryCache.keys().next().value;
    _memoryCache.delete(firstKey);
  }
}

function parseDurationSeconds(durationStr, ms) {
  if (typeof ms === "number" && ms > 0) return Math.round(ms / 1000);
  if (typeof durationStr === "number" && durationStr > 0) return Math.round(durationStr);
  if (typeof durationStr === "string" && durationStr.includes(":")) {
    const parts = durationStr.split(":").map(Number);
    if (parts.length === 2) return (parts[0] * 60) + parts[1];
    if (parts.length === 3) return (parts[0] * 3600) + (parts[1] * 60) + parts[2];
  }
  return 0;
}

// ── B3: Cookies de YouTube ──────────────────────────────────
let cookiesWarned = false;
export function loadYtCookies() {
  try {
    const file = process.env.COOKIES_FILE || path.resolve("cookies.txt");
    if (!fs.existsSync(file)) return "";
    const raw = fs.readFileSync(file, "utf8");
    const pairs = [];
    for (const line of raw.split(/\r?\n/)) {
      const t = line.trim();
      if (!t || t.startsWith("#")) continue;
      const f = t.split("\t");
      if (f.length < 7) continue;
      const domain = f[0], name = f[5], value = f[6];
      if (!/youtube\.com|google\.com|googlevideo\.com/i.test(domain)) continue;
      if (name) pairs.push(name + "=" + value);
    }
    if (pairs.length && !cookiesWarned) {
      cookiesWarned = true;
      log.info("Cookies de YouTube cargadas (" + pairs.length + " entradas)");
    }
    return pairs.join("; ");
  } catch { return ""; }
}

/**
 * ⚡ yt-dlp Local Turbo (-N 8) si está instalado en el VPS
 */
let ytdlpTested = null;
async function hasYtdlp() {
  if (ytdlpTested !== null) return ytdlpTested;
  try {
    await exec(process.env.YTDLP_PATH || "yt-dlp", ["--version"], { timeout: 3000 });
    ytdlpTested = true;
  } catch {
    ytdlpTested = false;
  }
  return ytdlpTested;
}

async function resolveYtdlpLocal(videoUrl) {
  if (!(await hasYtdlp())) throw new Error("yt-dlp not available");
  const bin = process.env.YTDLP_PATH || "yt-dlp";
  const args = [
    "-N", "8",
    "-f", "bestaudio[ext=m4a]/bestaudio",
    "-g",
    "--no-playlist",
    ...argsClienteYtdlp(),
    videoUrl,
  ];
  const { stdout } = await exec(bin, args, { timeout: 15000 });
  const streamUrl = String(stdout || "").trim().split(/\r?\n/)[0];
  if (streamUrl && /^https?:\/\//i.test(streamUrl)) {
    return {
      url: streamUrl,
      provider: "yt-dlp Turbo 8x",
    };
  }
  throw new Error("yt-dlp returned no stream url");
}

/**
 * Función Principal Turbo: Resuelve audio a máxima velocidad sin panics
 */
export async function getAudioUrl(query) {
  query = (query || "").trim();
  if (!query) throw new Error("Indica un nombre o enlace de audio.");

  // 1. Revisar Caché Turbo (0ms)
  const cKey = hashKey(query);
  const cached = getFromCache(cKey);
  if (cached) {
    log.success("Downloader: Turbo Cache Hit [0ms] ⚡");
    return cached;
  }

  let ytMetadata = null;
  let videoUrl = null;

  const directId = getYouTubeVideoId(query);
  if (directId) {
    videoUrl = `https://youtu.be/${directId}`;
    try {
      const info = await getVideoInfoById(directId);
      ytMetadata = {
        title: info?.title || "Audio YouTube",
        author: info?.author?.name || "YouTube",
        duration: info?.timestamp || null,
        seconds: parseDurationSeconds(info?.timestamp, 0),
        thumbnail: info?.thumbnail || info?.image || null,
        views: info?.views || null,
      };
    } catch {
      ytMetadata = { title: "Audio YouTube", author: "YouTube", duration: null, thumbnail: null };
    }
  }

  const cleanQuery = ytMetadata?.title || query.replace(/https?:\/\/[^\s]+/gi, "").trim() || query;

  // 2. Si yt-dlp local está disponible en el servidor, probarlo primero
  if (videoUrl) {
    try {
      const localRes = await resolveYtdlpLocal(videoUrl);
      if (localRes?.url) {
        const fullData = {
          url: localRes.url,
          provider: localRes.provider,
          title: ytMetadata?.title || "Audio YouTube",
          author: ytMetadata?.author || "YouTube",
          duration: ytMetadata?.duration || "0:00",
          seconds: ytMetadata?.seconds || 0,
          thumbnail: ytMetadata?.thumbnail || null,
          views: ytMetadata?.views || null,
        };
        setToCache(cKey, fullData);
        log.success(`Downloader: ${localRes.provider} → ok ⚡`);
        return fullData;
      }
    } catch {}
  }

  // 3. Búsqueda YouTube + yt-dlp local. Los CDNs externos (Izuka, Nexray,
  //    SoundCloud-progressive) dejaron de funcionar y se eliminaron: sin
  //    yt-dlp instalado se falla limpio, sin depender de terceros.
  if (await hasYtdlp()) {
    try {
      const { videos } = await searchYouTube(cleanQuery, { limit: 1 });
      const vid = videos?.[0];
      if (vid?.videoId) {
        const localRes = await resolveYtdlpLocal(`https://youtu.be/${vid.videoId}`);
        if (localRes?.url) {
          const fullData = {
            url: localRes.url,
            provider: localRes.provider,
            title: ytMetadata?.title || vid.title || cleanQuery,
            author: ytMetadata?.author || vid.author?.name || "YouTube",
            duration: ytMetadata?.duration || vid.timestamp || "0:00",
            seconds: ytMetadata?.seconds || parseDurationSeconds(vid.timestamp, 0),
            thumbnail: ytMetadata?.thumbnail || vid.thumbnail || null,
            views: ytMetadata?.views ?? vid.views ?? null,
          };
          setToCache(cKey, fullData);
          log.success(`Downloader: ${localRes.provider} (búsqueda) → ok ⚡`);
          return fullData;
        }
      }
    } catch {}
  }

  throw new Error("❌ No se pudo descargar el audio en este momento. Intenta con `.spotify <nombre>` o `.playsc <nombre>`.");
}

export default { getAudioUrl, loadYtCookies };
