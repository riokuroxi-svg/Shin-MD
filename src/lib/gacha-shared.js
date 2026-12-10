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
//  gacha-shared.js — Utilidades del gacha, en un solo sitio.
//
//  ANTES: `loadCharacters` estaba copiada 18 veces (5 variantes),
//  `flattenCharacters` 6 veces y `getSeriesNameByCharacter` 4 veces,
//  todas dentro de cmds/gacha/.
//
//  ⚠️ HALLAZGO IMPORTANTE: las 18 copias leían `./core/characters.json`
//  y ese archivo NO existe en el repositorio (ni está en .gitignore, ni
//  lo genera ningún script, ni está documentado). Un clon limpio tiene
//  el gacha entero roto con ENOENT. Aquí el catálogo se busca en una
//  ruta configurable y, si falta, se avisa UNA vez y se sigue con una
//  lista vacía en vez de reventar en 18 comandos distintos.
// ═══════════════════════════════════════════════════════════════════

import fs from "node:fs";
import path from "node:path";
import log from "#logger";

/**
 * Ruta del catálogo de personajes.
 * Se puede sacar del repo con CHARACTERS_FILE=/ruta/a/characters.json
 * (útil para hosting donde el catálogo va en un volumen aparte).
 */
export const CHARACTERS_FILE = process.env.CHARACTERS_FILE
  ? path.resolve(process.env.CHARACTERS_FILE)
  : path.resolve(process.cwd(), "core", "characters.json");

let _cache = null; // { file, mtimeMs, data }
let _avisoDado = false;

/**
 * Lee el catálogo de personajes. Cachea por mtime: si el archivo no
 * cambió, no se vuelve a leer (rollwaifu ya hacía esto a mano).
 *
 * Nunca lanza: devuelve `{}` si el catálogo falta o está corrupto, y
 * avisa una sola vez. Antes, la ausencia del archivo producía un error
 * genérico distinto en cada uno de los 18 comandos del gacha.
 *
 * @param {string} [filePath] ruta explícita (por defecto CHARACTERS_FILE)
 * @returns {Promise<object>}
 */
export async function loadCharacters(filePath = CHARACTERS_FILE) {
  try {
    const stat = await fs.promises.stat(filePath);
    if (_cache && _cache.file === filePath && _cache.mtimeMs === stat.mtimeMs) {
      return _cache.data;
    }
    const data = JSON.parse(await fs.promises.readFile(filePath, "utf-8"));
    _cache = { file: filePath, mtimeMs: stat.mtimeMs, data };
    return data;
  } catch (err) {
    if (!_avisoDado) {
      _avisoDado = true;
      const faltante = err?.code === "ENOENT";
      log.warn(
        faltante
          ? `Catálogo del gacha no encontrado en ${filePath}. Los comandos de gacha funcionarán vacíos. Ponlo ahí o define CHARACTERS_FILE en el .env.`
          : `Catálogo del gacha ilegible (${err?.message || err}). Se sigue con lista vacía.`
      );
    }
    return {};
  }
}

/** Aplana {serie: {characters:[...]}} en una sola lista de personajes. */
export function flattenCharacters(structure) {
  return Object.values(structure).flatMap((s) => (Array.isArray(s.characters) ? s.characters : []));
}

/**
 * Nombre de la serie a la que pertenece un personaje.
 * Antes: 4 copias de la misma búsqueda, con distintos nombres de
 * parámetro. @returns {string} nombre de la serie o "Desconocido".
 */
export function getSeriesNameByCharacter(structure, id) {
  return (
    Object.values(structure).find(
      (s) => Array.isArray(s.characters) && s.characters.some((c) => String(c.id) === String(id))
    )?.name || "Desconocido"
  );
}

/** Da formato a un tag/normaliza un texto de búsqueda del gacha. */
export function formatTag(tag) {
  return String(tag || "")
    .trim()
    .toLowerCase()
    .replace(/['"]/g, "")
    .replace(/\s+/g, "_");
}

// ── Búsqueda y descarga resiliente de imágenes (Safebooru + Danbooru) ──

const PRESUPUESTO_GACHA = 12_000;
const PLAZO_BUSQUEDA = 6_000;
const PLAZO_DESCARGA = 5_000;
const PESO_MAXIMO = 8 * 1024 * 1024;
const LADO_MAXIMO = 900;
const VIDA_CACHE_URLS = 10 * 60 * 1000;
const CASTIGO_PROVEEDOR = 5 * 60 * 1000;

const AGENTE_API = "Shin-MD/4.0.0 (+https://github.com/riokuroxi-svg/Shin-MD)";
const AGENTE_IMAGEN =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";

const _cacheUrls = new Map();
const _castigados = new Map();
let _sharpMod = null;

function _queda(limite) {
  return Math.max(0, limite - Date.now());
}

function _plazoDe(limite, propio) {
  return Math.max(300, Math.min(propio, _queda(limite)));
}

function _refererDe(url) {
  if (url.includes("safebooru.org")) return "https://safebooru.org/";
  if (url.includes("danbooru.donmai.us")) return "https://danbooru.donmai.us/";
  return "";
}

function _esImagenValida(url) {
  return typeof url === "string" && /^https?:\/\//.test(url) && /\.(jpe?g|png)(\?|$)/i.test(url);
}

function _ordenarPorPeso(candidatas) {
  const puntuar = (c) => {
    const esJpg = /\.jpe?g(\?|$)/i.test(c.url) ? 0 : 10;
    const muestra = c.muestra ? 0 : 5;
    const ancho = Number(c.ancho) || 0;
    let tamano = 0;
    if (ancho > 2500) tamano = 20;
    else if (ancho > 1600) tamano = 8;
    else if (ancho && ancho < 500) tamano = 3;
    return muestra + esJpg + tamano;
  };
  return [...candidatas].sort((a, b) => puntuar(a) - puntuar(b));
}

async function _consultarProveedor(nombre, url, limite) {
  if ((_castigados.get(nombre) || 0) > Date.now()) return [];
  try {
    const res = await fetch(url, {
      headers: { "user-agent": AGENTE_API, accept: "application/json" },
      signal: AbortSignal.timeout(_plazoDe(limite, PLAZO_BUSQUEDA)),
    });
    if (!res.ok) {
      if (res.status === 403 || res.status === 429) _castigados.set(nombre, Date.now() + CASTIGO_PROVEEDOR);
      return [];
    }
    const tipo = res.headers.get("content-type") || "";
    if (!tipo.includes("json")) return [];

    const texto = await res.text();
    if (!texto.trim()) return [];
    let json = null;
    try {
      json = JSON.parse(texto);
    } catch {
      return [];
    }
    const lista = Array.isArray(json) ? json : json?.post || json?.data || [];
    const candidatas = [];
    const vistos = new Set();
    for (const p of lista) {
      const original = p?.file_url || p?.large_file_url || p?.image || p?.media_asset?.variants?.[0]?.url;
      const muestra = p?.sample_url || p?.large_file_url;
      const u = _esImagenValida(muestra) ? muestra : original;
      if (!_esImagenValida(u) || vistos.has(u)) continue;
      vistos.add(u);
      candidatas.push({
        url: u,
        muestra: u === muestra,
        ancho: Number(p?.sample_width || p?.width || p?.image_width || 0) || 0,
        alto: Number(p?.sample_height || p?.height || p?.image_height || 0) || 0,
      });
    }
    _castigados.delete(nombre);
    return candidatas;
  } catch (err) {
    if (err?.name === "TimeoutError" || err?.name === "AbortError") {
      _castigados.set(nombre, Date.now() + CASTIGO_PROVEEDOR);
    }
    return [];
  }
}

export async function buscarImagenesGacha(tag, limite = Date.now() + PLAZO_BUSQUEDA) {
  const consulta = formatTag(tag);
  if (!consulta) return [];
  const guardado = _cacheUrls.get(consulta);
  if (guardado && Date.now() - guardado.cuando < VIDA_CACHE_URLS) return guardado.urls;

  const [safebooru, danbooru] = await Promise.all([
    _consultarProveedor(
      "safebooru",
      `https://safebooru.org/index.php?page=dapi&s=post&q=index&json=1&limit=100&tags=${encodeURIComponent(
        `${consulta} rating:general`,
      )}`,
      limite,
    ),
    _consultarProveedor(
      "danbooru",
      `https://danbooru.donmai.us/posts.json?limit=100&tags=${encodeURIComponent(`${consulta} rating:g`)}`,
      limite,
    ),
  ]);

  const candidatas = _ordenarPorPeso(safebooru.length ? safebooru : danbooru);
  if (candidatas.length) _cacheUrls.set(consulta, { urls: candidatas, cuando: Date.now() });
  return candidatas;
}

export async function descargarImagenGacha(url, limite = Date.now() + PLAZO_DESCARGA, senal = null) {
  const reloj = AbortSignal.timeout(_plazoDe(limite, PLAZO_DESCARGA));
  const res = await fetch(url, {
    headers: {
      "user-agent": AGENTE_IMAGEN,
      accept: "image/avif,image/webp,image/png,image/jpeg,*/*;q=0.8",
      ...(_refererDe(url) ? { referer: _refererDe(url) } : {}),
    },
    signal: senal && typeof AbortSignal.any === "function" ? AbortSignal.any([reloj, senal]) : reloj,
  });
  if (!res.ok) throw new Error(`la imagen respondió ${res.status}`);

  const tipo = (res.headers.get("content-type") || "").split(";")[0].trim();
  if (tipo && !tipo.startsWith("image/")) throw new Error(`eso no era una imagen (${tipo})`);

  const largo = Number(res.headers.get("content-length") || 0);
  if (largo > PESO_MAXIMO) throw new Error("la imagen pesa demasiado");

  const buffer = Buffer.from(await res.arrayBuffer());
  if (!buffer.length) throw new Error("la imagen vino vacía");
  if (buffer.length > PESO_MAXIMO) throw new Error("la imagen pesa demasiado");

  return { buffer, tipo: tipo || "image/jpeg", url };
}

async function _comprimirImagen(buffer) {
  try {
    if (!_sharpMod) _sharpMod = import("sharp").then((m) => m.default).catch(() => null);
    const sharp = await _sharpMod;
    if (!sharp) return null;
    const salida = await sharp(buffer)
      .resize({ width: LADO_MAXIMO, height: LADO_MAXIMO, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 82, mozjpeg: true })
      .toBuffer();
    return salida.length < buffer.length ? salida : null;
  } catch {
    return null;
  }
}

async function _bajarPrimera(candidatas, limite) {
  if (!candidatas.length) return null;
  const control = new AbortController();
  const tareas = candidatas.slice(0, 3).map((c) =>
    descargarImagenGacha(c.url, limite, control.signal).then((bajada) => {
      control.abort();
      return bajada;
    }),
  );
  try {
    return await Promise.any(tareas);
  } catch {
    return null;
  }
}

export async function imagenDePersonaje(personaje, limite = Date.now() + PRESUPUESTO_GACHA) {
  const candidatos = [personaje?.tags?.[0], personaje?.name].filter(Boolean);
  for (const tag of candidatos) {
    if (_queda(limite) < 1000) break;
    const candidatas = await buscarImagenesGacha(tag, limite);
    if (!candidatas.length) continue;
    const finales = candidatas.slice(0, 3).sort(() => Math.random() - 0.5);
    const bajada = await _bajarPrimera(finales, limite);
    if (!bajada) continue;
    const comprimida = await _comprimirImagen(bajada.buffer);
    return comprimida ? { buffer: comprimida, tipo: "image/jpeg", url: bajada.url } : bajada;
  }
  return null;
}

export async function tirarPersonajeGacha(personajes = [], { intentos = 3, plazo = PRESUPUESTO_GACHA } = {}) {
  if (!personajes.length) return null;
  const limite = Date.now() + plazo;
  const yaProbados = new Set();

  for (let i = 0; i < intentos; i++) {
    if (_queda(limite) < 1500) break;
    const disponibles = personajes.filter((p) => !yaProbados.has(String(p.id)));
    if (!disponibles.length) break;
    const personaje = disponibles[Math.floor(Math.random() * disponibles.length)];
    yaProbados.add(String(personaje.id));
    const imagen = await imagenDePersonaje(personaje, limite);
    if (imagen) return { personaje, imagen };
  }
  return null;
}

export default {
  loadCharacters,
  flattenCharacters,
  getSeriesNameByCharacter,
  formatTag,
  CHARACTERS_FILE,
  buscarImagenesGacha,
  descargarImagenGacha,
  imagenDePersonaje,
  tirarPersonajeGacha,
};
