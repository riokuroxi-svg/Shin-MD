/**
 * Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
 * Copyright (C) 2026 riokuroxi-svg
 * SPDX-License-Identifier: AGPL-3.0-only
 * Parte de Shin-MD. Mantener este header es obligatorio por AGPL.
 */
// ═══════════════════════════════════════════════════════════════════
//  reacciones-media.js — Reacciones anime GIF → MP4 (carga diferida)
//
//  Cubre las 44+ reacciones anime con respaldo multi-fuente:
//    1. nekos.best (con User-Agent explícito)
//    2. api.otakugifs.xyz (65 reacciones)
//    3. nekos.life
//  ffmpeg se resuelve solo cuando se usa una reacción (primero el del
//  sistema en PATH; si no existe, carga diferida de @ffmpeg-installer).
// ═══════════════════════════════════════════════════════════════════

import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const USER_AGENT = "Shin-MD/4.0.0 (+https://github.com/riokuroxi-svg/Shin-MD)";
const MAX_BYTES = 12 * 1024 * 1024;
const TIMEOUT_MS = 12_000;

const ALLOWED_HOSTS = new Set([
  "nekos.best",
  "api.otakugifs.xyz",
  "cdn.otakugifs.xyz",
  "nekos.life",
  "cdn.nekos.life",
  "api.waifu.pics",
  "i.waifu.pics",
]);

// Mapa: clave interna de shares.js → endpoint de nekos.best
const NEKOS_BEST_MAP = Object.freeze({
  angry: "angry",
  baka: "baka",
  bite: "bite",
  blush: "blush",
  bonk: "bonk",
  bored: "bored",
  cry: "cry",
  cuddle: "cuddle",
  dance: "dance",
  eat: "nom",
  facepalm: "facepalm",
  feed: "feed",
  handhold: "handhold",
  handshake: "handshake",
  happy: "happy",
  highfive: "highfive",
  hug: "hug",
  kick: "kick",
  kiss: "kiss",
  kisscheek: "peck",
  laugh: "laugh",
  lick: "lick",
  lurk: "lurk",
  nod: "nod",
  nom: "nom",
  nope: "nope",
  pat: "pat",
  patear: "kick",
  peck: "peck",
  peek: "peek",
  poke: "poke",
  pout: "pout",
  punch: "punch",
  run: "run",
  shoot: "shoot",
  shrug: "shrug",
  slap: "slap",
  sleep: "sleep",
  smile: "smile",
  smug: "smug",
  snuggle: "cuddle",
  stare: "stare",
  tableflip: "tableflip",
  think: "think",
  thinkhard: "think",
  thumbsup: "thumbsup",
  tickle: "tickle",
  wave: "wave",
  wink: "wink",
  yawn: "yawn",
  yeet: "yeet",
  // Extras de shares.js mapeados a equivalentes válidos de nekos.best
  clap: "clap",
  comfort: "pat",
  shy: "blush",
  sad: "cry",
  love: "hug",
  blowkiss: "kiss",
  scared: "run",
  kill: "shoot",
  bully: "slap",
  push: "yeet",
  cringe: "facepalm",
  curious: "think",
  dramatic: "facepalm",
  bleh: "smug",
  meh: "bored",
  scream: "angry",
  jump: "happy",
  walk: "run",
  coffee: "sip",
  bath: "happy",
  sing: "happy",
  gaming: "happy",
  draw: "think",
  call: "wave",
  cold: "cuddle",
  heat: "yawn",
  drunk: "laugh",
  smoke: "smug",
  spit: "angry",
  step: "kick",
  trip: "yeet",
  sniff: "blush",
  seduce: "wink",
});

// Respaldo: api.otakugifs.xyz
const OTAKUGIFS_MAP = Object.freeze({
  hug: "hug", kiss: "kiss", pat: "pat", slap: "slap", punch: "punch",
  kick: "kick", patear: "kick", poke: "poke", tickle: "tickle", cuddle: "cuddle",
  bite: "bite", feed: "hug", nom: "eat", eat: "eat", smile: "smile",
  wink: "wink", blush: "blush", smug: "smug", happy: "happy", angry: "angry",
  bored: "bored", cry: "cry", laugh: "laugh", pout: "pout", baka: "angry",
  bonk: "slap", wave: "wave", nod: "yes", shrug: "shrug", nope: "no",
  thumbsup: "thumbsup", handshake: "brofist", handhold: "handhold", highfive: "cool",
  dance: "dance", run: "run", sleep: "sleep", yawn: "yawn", lurk: "peek",
  stare: "stare", think: "think", facepalm: "facepalm", tableflip: "mad",
  shoot: "angrystare", yeet: "kick", peck: "kiss", peek: "peek",
  clap: "clap", sad: "sad", love: "love", scared: "scared", shy: "shy",
  lick: "lick", roll: "roll", celebrate: "celebrate", sigh: "sigh",
  sweat: "sweat", confused: "confused", kiss2: "airkiss", blowkiss: "airkiss",
});

const NEKOS_LIFE_MAP = Object.freeze({
  hug: "hug", kiss: "kiss", pat: "pat", slap: "slap", poke: "poke",
  tickle: "tickle", cuddle: "cuddle", feed: "feed", smug: "smug", baka: "baka",
});

export const CATEGORIAS = Object.freeze(Object.keys(NEKOS_BEST_MAP));

function urlPermitida(raw) {
  try {
    const u = new URL(String(raw || ""));
    return u.protocol === "https:" && ALLOWED_HOSTS.has(u.hostname.toLowerCase());
  } catch {
    return false;
  }
}

async function fetchSeguro(url, opts = {}) {
  if (!urlPermitida(url)) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      redirect: "error",
      signal: controller.signal,
      headers: { "User-Agent": USER_AGENT, Accept: opts.accept || "*/*" },
    });
    if (!res.ok) return null;
    const len = Number(res.headers.get("content-length") || 0);
    if (len > MAX_BYTES) return null;
    return res;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchBufferLimitado(url) {
  const res = await fetchSeguro(url);
  if (!res) return null;
  const ab = await res.arrayBuffer();
  if (!ab || ab.byteLength === 0 || ab.byteLength > MAX_BYTES) return null;
  return Buffer.from(ab);
}

function esGif(buf) {
  if (!buf || buf.length < 6) return false;
  const h = buf.subarray(0, 6).toString("ascii");
  return h === "GIF87a" || h === "GIF89a";
}

function esMp4(buf) {
  if (!buf || buf.length < 12) return false;
  return buf.subarray(4, 8).toString("ascii") === "ftyp";
}

let _ffmpegPromise = null;
function resolverFfmpeg() {
  if (_ffmpegPromise) return _ffmpegPromise;
  _ffmpegPromise = (async () => {
    // 1) Binario del sistema (evita cargar 66 MB de @ffmpeg-installer si ya existe)
    try {
      await execFileAsync("ffmpeg", ["-version"], { timeout: 3000 });
      return "ffmpeg";
    } catch {}
    // 2) Fallback diferido a @ffmpeg-installer/ffmpeg
    try {
      const mod = await import("@ffmpeg-installer/ffmpeg");
      const p = mod?.default?.path || mod?.path;
      if (p && fs.existsSync(p)) return p;
    } catch {}
    return null;
  })();
  return _ffmpegPromise;
}

async function gifAMp4(gifBuf) {
  const bin = await resolverFfmpeg();
  if (!bin) return null;
  const id = crypto.randomBytes(6).toString("hex");
  const dir = os.tmpdir();
  const src = path.join(dir, `shin-rx-${id}.gif`);
  const dst = path.join(dir, `shin-rx-${id}.mp4`);
  try {
    await fs.promises.writeFile(src, gifBuf);
    await execFileAsync(
      bin,
      [
        "-y",
        "-hide_banner",
        "-loglevel", "error",
        "-i", src,
        "-movflags", "faststart",
        "-pix_fmt", "yuv420p",
        "-vf", "scale='min(480,iw)':-2:flags=fast_bilinear,pad=ceil(iw/2)*2:ceil(ih/2)*2,fps=15",
        "-c:v", "libx264",
        "-preset", "ultrafast",
        "-crf", "28",
        "-threads", "1",
        "-an",
        dst,
      ],
      { timeout: 25_000, maxBuffer: 1024 * 1024 },
    );
    const out = await fs.promises.readFile(dst);
    return out.length > 0 && out.length <= MAX_BYTES ? out : null;
  } catch {
    return null;
  } finally {
    await fs.promises.unlink(src).catch(() => {});
    await fs.promises.unlink(dst).catch(() => {});
  }
}

async function buscarUrlMedia(cat) {
  const nb = NEKOS_BEST_MAP[cat];
  if (nb) {
    const res = await fetchSeguro(`https://nekos.best/api/v2/${encodeURIComponent(nb)}`, { accept: "application/json" });
    if (res) {
      try {
        const j = await res.json();
        const u = j?.results?.[0]?.url;
        if (urlPermitida(u)) return u;
      } catch {}
    }
  }

  const og = OTAKUGIFS_MAP[cat];
  if (og) {
    const res = await fetchSeguro(`https://api.otakugifs.xyz/gif?reaction=${encodeURIComponent(og)}`, { accept: "application/json" });
    if (res) {
      try {
        const j = await res.json();
        const u = j?.url;
        if (urlPermitida(u)) return u;
      } catch {}
    }
  }

  const nl = NEKOS_LIFE_MAP[cat];
  if (nl) {
    const res = await fetchSeguro(`https://nekos.life/api/v2/img/${encodeURIComponent(nl)}`, { accept: "application/json" });
    if (res) {
      try {
        const j = await res.json();
        const u = j?.url;
        if (urlPermitida(u)) return u;
      } catch {}
    }
  }

  return null;
}

/**
 * Obtiene un MP4 listo para `gifPlayback: true` en WhatsApp.
 * Devuelve `Buffer` o `null` si todas las fuentes fallan.
 */
export async function obtenerReaccion(categoria) {
  const cat = String(categoria || "").trim().toLowerCase();
  if (!cat || !(cat in NEKOS_BEST_MAP || cat in OTAKUGIFS_MAP || cat in NEKOS_LIFE_MAP)) {
    return null;
  }
  const url = await buscarUrlMedia(cat);
  if (!url) return null;
  const buf = await fetchBufferLimitado(url);
  if (!buf) return null;
  if (esMp4(buf)) return buf;
  if (esGif(buf)) return await gifAMp4(buf);
  return null;
}

export default { obtenerReaccion, CATEGORIAS };
