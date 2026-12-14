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
//  facebook.js — Video de Facebook, con la cadena de fuentes en el
//  orden que de verdad funciona.
//
//  ORDEN PROBADO (medido, no supuesto):
//    1. yt-dlp local. Extrae y descarga el video por sí solo; es lo que
//       mejor aguanta los cambios de Facebook y los bloqueos por IP.
//       Además entrega el archivo, así que no depende de URLs de CDN que
//       caducan a los minutos (fbcdn lleva firma con expiración).
//    2. Scraper propio + /share/ + og:url, para lo que yt-dlp no vea.
//    3. APIs públicas de respaldo, la lista tal cual (se caen solas).
//
//  ANTES: el scraper iba primero. Facebook responde 400/403 a las IPs de
//  datacenter, así que el comando tardaba 19 s y contestaba «No se pudo
//  obtener el contenido» aunque el video fuera público.
// ═══════════════════════════════════════════════════════════════════
import fetch from 'node-fetch'
import { state } from '#lib/theme'
import { metadataConYtdlp, descargarVideoYtdlp } from '../../src/lib/play-fuentes.js'

export default {
  command: ['fb', 'facebook'],
  category: 'downloads',
  description: 'Descargar un video de Facebook.',
  run: async ({ msg, sock, args, usedPrefix, command }) => {
    if (!args[0]) {
      return msg.reply('《✧》 Por favor, Ingrese un enlace de Facebook.')
    }
    if (!args[0].match(/facebook\.com|fb\.watch|video\.fb\.com/)) {
      return msg.reply('《✧》 El enlace es invalido, envía un link de Facebook válido')
    }
    try {
      const data = await getFacebookMedia(args[0])
      if (!data) return msg.reply('《✧》 No se pudo obtener el contenido.\nSi el Reel es privado o pide login en Facebook, ningún bot lo puede bajar sin cookies. Probá con un Reel público.')
      const caption = `ㅤ۟∩　ׅ　★　ׅ　🅕𝖡 🅓ownload　ׄᰙ　\n\n${data.title ? `𖣣ֶㅤ֯⌗ ☆  ׄ ⬭ *Titulo* › ${data.title}\n` : ''}${data.resolution ? `𖣣ֶㅤ֯⌗ ☆  ׄ ⬭ *Resolución* › ${data.resolution}\n` : ''}${data.format ? `𖣣ֶㅤ֯⌗ ☆  ׄ ⬭ *Formato* › ${data.format}\n` : ''}${data.duration ? `𖣣ֶㅤ֯⌗ ☆  ׄ ⬭ *Duración* › ${data.duration}\n` : ''}𖣣ֶㅤ֯⌗ ☆  ׄ ⬭ *Enlace* › ${args[0]}`
      if (data.type === 'video') {
        // Si ya trae buffer (yt-dlp) se manda el archivo; si es una URL de API,
        // se deja que Baileys la descargue.
        const video = data.buffer ? data.buffer : { url: data.url }
        await sock.sendMessage(msg.chat, { video, caption, mimetype: 'video/mp4', fileName: 'fb.mp4' }, { quoted: msg })
      } else if (data.type === 'image') {
        const image = data.buffer ? data.buffer : { url: data.url }
        await sock.sendMessage(msg.chat, { image, caption }, { quoted: msg })
      } else {
        throw new Error('Contenido no soportado.')
      }
    } catch (e) {
      await msg.reply(state('error', { detail: e.message }))
    }
  }
}

const RE_URL = /(?:https?:\/\/)?(?:www\.|m\.|web\.|l\.)?facebook\.com\/[^\s<>"']+|fb\.watch\/[^\s<>"']+/i
const RE_ID = /\/reel\/(\d+)|[?&]v=(\d+)|\/videos\/(\d+)/
const RE_SHORT = /\/share\/(?:v|r|p)\/|fb\.watch\//

const HDR = {
  accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
  'accept-language': 'es-ES,es;q=0.9,en;q=0.8',
  'cache-control': 'no-cache',
  pragma: 'no-cache',
  'sec-fetch-dest': 'document',
  'sec-fetch-mode': 'navigate',
  'sec-fetch-site': 'none',
  'sec-fetch-user': '?1',
  'upgrade-insecure-requests': '1',
  'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36'
}

const fb = async (url, { headers = {}, timeout = 45e3, binary = false } = {}) => {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeout)

  try {
    const res = await fetch(url, {
      redirect: 'follow',
      headers: { ...HDR, ...headers },
      signal: controller.signal
    })

    const body = binary ? Buffer.from(await res.arrayBuffer()) : await res.text()
    return { status: res.status, url: res.url, body }
  } finally {
    clearTimeout(timer)
  }
}

const reelPage = id => `https://www.facebook.com/reel/${id}`
const reelId = u => (u.match(RE_ID) || []).slice(1).find(Boolean)

const unesc = s => String(s || '')
  .replace(/\\u([0-9a-f]{4})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
  .replace(/\\\//g, '/')

const decodeHtml = s => String(s || '')
  .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&#x27;/gi, "'")

/** Segundos -> "1:23" (o "1:02:03" si pasa de una hora). */
function mmss(seg) {
  const n = Math.round(Number(seg) || 0)
  if (!n) return null
  const h = Math.floor(n / 3600)
  const m = Math.floor((n % 3600) / 60)
  const s = n % 60
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`
}

async function getReel(url) {
  const r = await fb(url)
  if (r.status >= 400) {
    const e = new Error(`Facebook respondió ${r.status} al pedir la página`)
    e.status = r.status
    throw e
  }
  const html = r.body

  // 1. Metadatos Open Graph (los pone Facebook siempre, incluso en reels)
  const ogTitle = html.match(/property="og:title" content="([^"]*)"/i)?.[1]
  const ogDesc = html.match(/property="og:description" content="([^"]*)"/i)?.[1]
  const ogImage = html.match(/property="og:image" content="([^"]*)"/i)?.[1]
  const ogVideo = html.match(/property="og:video(?::secure_url)?(?::url)?" content="([^"]*)"/i)?.[1]

  // 2. URLs de video embebidas (hd_url / sd_url / playable_url)
  const playable = unesc(
    html.match(/"playable_url(?:_quality_hd)?":"([^"]+)"/i)?.[1] || ''
  )
  const hd = unesc(html.match(/"playable_url_quality_hd":"([^"]+)"/i)?.[1] || '')
  const videoUrl = hd || playable || (ogVideo ? decodeHtml(ogVideo) : null)

  const title = decodeHtml(ogTitle || ogDesc || 'Facebook Video')
  return { videoUrl: videoUrl || null, description: title, thumbnail: ogImage ? decodeHtml(ogImage) : null }
}

/**
 * Los enlaces /share/ y fb.watch no traen el id del reel: redirigen. Antes el
 * scraper moría con ellos y el comando contestaba «no se pudo obtener» aunque
 * el vídeo fuera público. Se sigue la redirección y se saca el id real (o el
 * og:url) para poder pedir la página del reel.
 */
async function resolveShare(url) {
  if (!/\/share\//.test(url) && !/fb\.watch/.test(url)) return url
  try {
    const r = await fb(url)
    const id = reelId(r.url) || r.body.match(/\/reel\/(\d+)/)?.[1] || r.body.match(/"video_id":"(\d+)"/)?.[1]
    if (id) return reelPage(id)
    const m = r.body.match(/property="og:url" content="([^"]+)"/i)?.[1]
    if (m) return m
  } catch (e) {
    console.log('[FB share resolve fallo]', e.message)
  }
  return url
}

/**
 * Respaldo por APIs públicas. En la sonda de 2026-12-14 de las ocho que había
 * solo `neoxr` respondía 200; el resto daba ENOTFOUND, 401 o 404. Se dejan
 * todas ordenadas por lo que respondió y con timeout corto: la primera que
 * dé un mp4 válido gana.
 */
async function tryApi(url) {
  const apis = [
    `https://api.neoxr.eu/api/fbdl?url=${encodeURIComponent(url)}`,
    `https://api.siputzx.my.id/api/d/facebook?url=${encodeURIComponent(url)}`,
    `https://api.vreden.my.id/api/fbdl?url=${encodeURIComponent(url)}`,
    `https://api.ryzendesu.vip/api/downloader/fbdl?url=${encodeURIComponent(url)}`,
    `https://api.agatz.xyz/api/fbdl?url=${encodeURIComponent(url)}`
  ]
  for (const api of apis) {
    try {
      const r = await fetch(api, { headers: { 'user-agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(12000) })
      const j = await r.json().catch(() => null)
      if (!j) continue
      const s = JSON.stringify(j)
      const allUrls = s.match(/https?:\/\/[^\s"\\]+/g) || []
      const m = allUrls.filter(u => u.includes('.mp4') || u.includes('fbcdn') || u.includes('video'))
      const cand = j?.result?.url?.[0]?.url || j?.result?.url || j?.data?.url || j?.result?.[0]?.url || j?.url || j?.data?.[0]?.url || j?.result?.hd_url || j?.result?.sd_url || j?.data?.hd_url || j?.result?.download || j?.data?.download
      const videoUrl = typeof cand === 'string' ? cand : (m.length ? decodeURIComponent(m[0].replace(/\\/g, '')) : null)
      if (videoUrl && videoUrl.startsWith('http')) {
        return { type: 'video', title: j?.result?.title || j?.data?.title || 'Facebook Video', resolution: 'HD', format: 'mp4', url: videoUrl, thumbnail: null, duration: null }
      }
    } catch {}
  }
  return null
}

async function getFacebookMedia(url) {
  // ── 1. yt-dlp: metadata + archivo. La fuente que mejor aguanta. ──
  try {
    const meta = await metadataConYtdlp(url)
    if (meta) {
      const descarga = await descargarVideoYtdlp(meta.webpage_url || url)
      if (descarga?.buffer?.length > 20 * 1024) {
        return {
          type: 'video',
          title: meta.title || 'Facebook Video',
          resolution: descarga.calidad || '720p',
          format: 'mp4',
          duration: mmss(meta.duration),
          buffer: descarga.buffer,
          url: null
        }
      }
    }
  } catch (e) {
    console.log('[FB] yt-dlp falló, probando scraper:', e.message)
  }

  // ── 2. Scraper propio (sirve cuando yt-dlp se atasca) ──
  const resolved = await resolveShare(url)
  if (resolved !== url) console.log('[FB] share resuelto ->', resolved)
  try {
    const target = await getReel(resolved)
    if (target?.videoUrl) return {
      type: 'video',
      title: target.description || 'Facebook Video',
      resolution: 'HD',
      format: 'mp4',
      url: target.videoUrl,
      thumbnail: target.thumbnail,
      duration: null
    }
  } catch (e) {
    console.log('[FB scraper fallo]', e.message)
  }

  // ── 3. APIs públicas (la última red) ──
  for (const u of [...new Set([resolved, url])]) {
    const apiRes = await tryApi(u)
    if (apiRes) return apiRes
  }
  return null
}
