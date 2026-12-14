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
//  twitter.js — Video/imagen de X, con yt-dlp como primera fuente.
//
//  ORDEN PROBADO (2026-12-14):
//    1. yt-dlp local (`--simulate` para metadata + descarga directa).
//       Extrajo el Starship de SpaceX sin login y sin API key.
//    2. APIs públicas configuradas en el .env (GINKO_API_URL, ...).
//  Antes solo existía la vía 2 y, sin variables de entorno, el comando
//  contestaba «No se pudo obtener el contenido» en 150 ms.
// ═══════════════════════════════════════════════════════════════════
import fetch from 'node-fetch'
import { state } from '#lib/theme';
import { metadataConYtdlp, descargarVideoYtdlp } from '../../src/lib/play-fuentes.js'

const CON_TIMEOUT = (p, ms, m) => {
  let t;
  return Promise.race([p, new Promise((_, r) => { t = setTimeout(() => r(new Error(m)), ms) })])
    .finally(() => clearTimeout(t))
}

export default {
  command: ['twitter', 'x'],
  category: 'downloads',
  description: 'Descargar un video/imagen de Twitter/X.',
  run: async ({ msg, sock, args, usedPrefix, command }) => {
    if (!args[0]) {
      return msg.reply('《✧》 Por favor, ingrese un enlace de Twitter/X.')
    }
    if (!args[0].match(/(twitter|x)\.com\/\w+\/status\//)) {
      return msg.reply('《✧》 El enlace no parece válido. Asegúrate de que sea de Twitter/X.')
    }
    try {
      const data = await getTwitterMedia(args[0])
      if (!data) return msg.reply('《✧》 No se pudo obtener el contenido.')
      const caption = `ㅤ۟∩　ׅ　★ ໌　ׅ　🅣witter 🅓ownload　ׄᰙ\n\n${data.title ? `𖣣ֶㅤ֯⌗ ❀  ⬭ *Título* › ${data.title}\n` : ''}${data.author ? `𖣣ֶㅤ֯⌗ ❀  ⬭ *Autor* › ${data.author}\n` : ''}${data.date ? `𖣣ֶㅤ֯⌗ ❀  ⬭ *Fecha* › ${data.date}\n` : ''}${data.duration ? `𖣣ֶㅤ֯⌗ ❀  ⬭ *Duración* › ${data.duration}\n` : ''}${data.resolution ? `𖣣ֶㅤ֯⌗ ❀  ⬭ *Resolución* › ${data.resolution}\n` : ''}${data.views ? `𖣣ֶㅤ֯⌗ ❀  ⬭ *Vistas* › ${data.views}\n` : ''}${data.likes ? `𖣣ֶㅤ֯⌗ ❀  ⬭ *Likes* › ${data.likes}\n` : ''}${data.comments ? `𖣣ֶㅤ֯⌗ ❀  ⬭ *Comentarios* › ${data.comments}\n` : ''}${data.retweets ? `𖣣ֶㅤ֯⌗ ❀  ⬭ *Retweets* › ${data.retweets}\n` : ''}𖣣ֶㅤ֯⌗ ❀  ⬭ *Enlace* › ${args[0]}`
      if (data.type === 'video') {
        const video = data.buffer ? data.buffer : { url: data.url }
        await sock.sendMessage(msg.chat, { video, caption, mimetype: 'video/mp4', fileName: 'twitter.mp4' }, { quoted: msg })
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

function mmss(seg) {
  const n = Math.round(Number(seg) || 0)
  if (!n) return null
  const m = Math.floor(n / 60), s = n % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

async function getTwitterMedia(url) {
  // ── 1. yt-dlp: la vía que no depende del .env ni de APIs de terceros ──
  try {
    const meta = await metadataConYtdlp(url)
    if (meta) {
      const descarga = await CON_TIMEOUT(descargarVideoYtdlp(url), 90000, 'yt-dlp tardó demasiado en X')
      if (descarga?.buffer?.length > 20 * 1024) {
        return {
          type: 'video',
          title: meta.title || null,
          duration: mmss(meta.duration),
          resolution: descarga.calidad || '720p',
          buffer: descarga.buffer,
        }
      }
    }
  } catch (e) {
    console.log('[twitter] yt-dlp falló, probando APIs:', e.message)
  }

  // ── 2. APIs públicas (las pocas fuentes que respondan) ──
  // En la sonda del 2026-12-14 las tres configuradas estaban sin URL en el
  // entorno; el optional chaining y el filtro impiden pedir «undefined/dl/».
  const apis = [
    { endpoint: `${global.APIs?.delirius?.url}/download/twitterdl?url=${encodeURIComponent(url)}`, extractor: (res) => {
        if (!res.found || !res.media?.length) return null
        return { type: res.type || 'video', title: res.info?.text || null, author: res.info?.user_name || res.info?.user_screen_name || null, date: res.info?.date || null, url: res.media[0]?.url || null, likes: res.info?.likes || null, comments: res.info?.replies || null, retweets: res.info?.retweets || null }
      }
    },
    { endpoint: `${global.APIs?.Ginko?.url}/dl/twitter?url=${encodeURIComponent(url)}&key=${global.APIs?.Ginko?.key}`, extractor: (res) => {
        if (!res.status || !res.data?.result?.length) return null
        const hd = res.data.result.find(x => x.quality === '1920p' || x.quality === '1280p')
        const sd = res.data.result.find(x => x.quality === '852p' || x.quality === '568p')
        const media = hd || sd || res.data.result[0]
        if (!media?.url) return null
        return { type: res.data.type || 'video', title: res.data.title || null, duration: res.data.duration || null, resolution: media.quality || null, url: media.url, thumbnail: res.data.thumbnail || null }
      }
    },
    { endpoint: `${global.APIs?.zenzxz?.url}/download/twitter?url=${encodeURIComponent(url)}`, extractor: (res) => {
        if (!res.status || !res.result?.length) return null
        const hd = res.result.find(x => x.quality.includes('1080') || x.quality.includes('HD'))
        const sd = res.result.find(x => x.quality.includes('720'))
        const media = hd || sd || res.result[0]
        if (!media?.url) return null
        return { type: 'video', resolution: media.quality || null, url: media.url }
      }
    }
  ]
  .filter(({ endpoint }) => typeof endpoint === "string" && endpoint && !endpoint.includes("undefined") && !endpoint.includes("null"))

  for (const { endpoint, extractor } of apis) {
    try {
      const res = await (await fetch(endpoint)).json()
      const result = extractor(res)
      if (result) return result
    } catch {}
    await new Promise(r => setTimeout(r, 500))
  }
  return null
}
