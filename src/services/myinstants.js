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
//  myinstants.js — Buscar el sonido y no la página
//
//  EL PROBLEMA
//
//  La tentación es raspar el HTML de myinstants.com. Y funciona… hasta
//  que cambian una clase de CSS y el comando devuelve cero resultados
//  para siempre sin que nadie lo note.
//
//  Y hay una trampa peor: el enlace que el usuario copia de su navegador
//  es `myinstants.com/en/instant/vine-boom/`, que es una PÁGINA. Si se
//  le pasa eso al descargador, baja 80 KB de HTML, no 30 KB de MP3. El
//  fallo se disfraza de «descarga correcta» y sólo se ve al reproducir.
//
//  LA SOLUCIÓN
//
//  MyInstants tiene una API JSON pública y estable:
//
//     GET /api/v1/instants/?name=<búsqueda>&page=1
//     → { count, next, previous, results: [
//          { name, slug, sound: "https://…/media/sounds/x.mp3", … } ] }
//
//  Se usa esa. Devuelve enlaces directos ya resueltos, así que el paso de
//  «página → mp3» desaparece.
//
//  Y para cuando no haya más remedio que partir de una URL de usuario, se
//  valida con lista blanca de host: sólo `myinstants.com` y sus subdominios,
//  sólo https. Una URL de otro sitio no es asunto de este módulo.
// ═══════════════════════════════════════════════════════════════════

import { descargar } from "../lib/descargaSegura.js";

export const API = "https://www.myinstants.com/api/v1/instants/";
export const HOSTS_PERMITIDOS = Object.freeze(["myinstants.com", "www.myinstants.com"]);
export const TIMEOUT_BUSQUEDA_MS = 15_000;
export const MAX_RESULTADOS = 10;
/** Un sticker sólo puede sonar 20 s: no tiene sentido bajar más de esto. */
export const MAX_BYTES_SONIDO = 8 * 1024 * 1024;
export const MIN_BYTES_SONIDO = 2048;

export class ErrorMyInstants extends Error {
  constructor(mensaje, { paso = "red", causa } = {}) {
    super(mensaje, causa ? { cause: causa } : undefined);
    this.name = "ErrorMyInstants";
    this.paso = paso;
  }
}

/**
 * ¿Esta URL es de MyInstants?
 *
 * Detalle que importa: se compara el host EXACTO o con el punto delante.
 * Un `endsWith("myinstants.com")` a secas aceptaría `evilmyinstants.com`,
 * que es el error clásico de este tipo de validación.
 */
export function esUrlMyInstants(url) {
  let u;
  try {
    u = new URL(String(url));
  } catch {
    return false;
  }
  if (u.username || u.password || (u.port && u.port !== "443")) return false;
  if (u.protocol !== "https:") return false; // nada de http: ni file:
  return HOSTS_PERMITIDOS.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`));
}

/**
 * Convierte un enlace pegado por el usuario en el MP3 directo, si es que
 * ya lo es. Si es una página (`/en/instant/…`), no se puede resolver sin
 * bajar la página, así que se avisa con un mensaje que dice qué hacer.
 *
 * @returns {{directo: string}|{slug: string, requiereResolucion: true}}
 */
export function interpretarEnlace(url) {
  if (!esUrlMyInstants(url)) {
    throw new ErrorMyInstants("Ese enlace no es de MyInstants (o no es https).", { paso: "enlace" });
  }
  const u = new URL(url);

  // Enlace directo al archivo: es lo que queremos.
  if (/\/media\/sounds\/[^/]+$/i.test(u.pathname)) {
    return { directo: u.href };
  }

  // Página del sonido: /<idioma>/instant/<slug>/
  const m = u.pathname.match(/\/instant\/([^/]+)\/?$/i);
  if (m) return { slug: m[1], requiereResolucion: true };

  throw new ErrorMyInstants(
    "No reconozco ese enlace. Copia el del botón de descarga del sonido, no el del navegador.",
    { paso: "enlace" },
  );
}

/** Normaliza un resultado de la API a lo que el comando necesita. */
function normalizar(item) {
  const sound = String(item?.sound || "");
  if (!esUrlMyInstants(sound)) return null; // la API devolvió algo raro: se descarta
  return {
    nombre: String(item.name || "sin nombre").trim(),
    slug: String(item.slug || ""),
    url: sound,
    descripcion: String(item.description || "").trim(),
    /** Enlace de la página, útil para mostrarlo en la lista. */
    pagina: `https://www.myinstants.com/en/instant/${item.slug}/`,
  };
}

/**
 * Busca sonidos por texto.
 *
 * @param {string} texto
 * @param {object} [op]
 * @param {number} [op.limite]
 * @param {typeof fetch} [op.fetchImpl]  inyectable para los tests
 * @returns {Promise<Array<{nombre:string,slug:string,url:string,pagina:string}>>}
 */
export async function buscar(texto, { limite = MAX_RESULTADOS, fetchImpl = fetch } = {}) {
  const consulta = String(texto || "").trim().slice(0, 80);
  if (!consulta) throw new ErrorMyInstants("¿Buscar qué? Escribe algo.", { paso: "entrada" });

  const url = `${API}?name=${encodeURIComponent(consulta)}&page=1`;

  let res;
  try {
    res = await fetchImpl(url, {
      headers: { accept: "application/json", "user-agent": "Shin-MD" },
      signal: AbortSignal.timeout(TIMEOUT_BUSQUEDA_MS),
    });
  } catch (err) {
    throw new ErrorMyInstants("No pude hablar con MyInstants. ¿Hay internet?", { paso: "red", causa: err });
  }

  if (!res.ok) {
    throw new ErrorMyInstants(`MyInstants respondió ${res.status}.`, { paso: "estado" });
  }

  // La cabecera se comprueba antes de parsear: si devolvieran HTML (un
  // portal cautivo, un proxy), `res.json()` daría un error confuso.
  const tipo = res.headers.get("content-type") || "";
  if (!tipo.includes("json")) {
    throw new ErrorMyInstants("MyInstants no devolvió JSON (¿red con portal cautivo?).", { paso: "tipo" });
  }

  let datos;
  try {
    datos = await res.json();
  } catch (err) {
    throw new ErrorMyInstants("La respuesta de MyInstants no se pudo leer.", { paso: "json", causa: err });
  }

  const resultados = Array.isArray(datos?.results) ? datos.results : [];
  return resultados
    .map(normalizar)
    .filter(Boolean)
    .slice(0, Math.max(1, Math.min(limite, MAX_RESULTADOS)));
}

/**
 * Baja un sonido a un archivo temporal, con los cinturones del descargador
 * seguro (tope de tamaño, detección real de tipo, timeout).
 *
 * @param {string} url
 * @param {object} [op]
 * @returns {Promise<{ruta:string, bytes:number, tipo:string}>}
 */
export async function bajarSonido(url, op = {}) {
  const { directo, requiereResolucion } = interpretarEnlace(url);
  if (requiereResolucion) {
    throw new ErrorMyInstants(
      "Ese es el enlace de la página, no del archivo. Usa /stiksound buscar para encontrarlo.",
      { paso: "enlace" },
    );
  }

  try {
    return await descargar(directo, {
      maxBytes: MAX_BYTES_SONIDO,
      minBytes: MIN_BYTES_SONIDO,
      permitidos: ["mp3", "ogg", "wav", "m4a"],
      headers: { "user-agent": "Shin-MD" },
      ...op,
      validarUrl: esUrlMyInstants,
    });
  } catch (err) {
    // Se traduce el error del descargador a uno de este dominio, para que el
    // comando pueda decir «ese sonido no se pudo bajar» y no un stack trace.
    throw new ErrorMyInstants(`No pude bajar el sonido: ${err?.resumen || err?.message || err}`, {
      paso: err?.paso || "descarga",
      causa: err,
    });
  }
}

/**
 * Atajo para el comando: busca y devuelve el primero, sin bajar nada.
 * Separar «buscar» de «bajar» permite mostrar opciones antes de gastar
 * datos, que en Termux con plan limitado importa.
 */
export async function primero(texto, op = {}) {
  const lista = await buscar(texto, op);
  if (!lista.length) throw new ErrorMyInstants(`No encontré nada para «${texto}».`, { paso: "vacio" });
  return lista[0];
}

export const limites = { MAX_BYTES_SONIDO, MIN_BYTES_SONIDO, MAX_RESULTADOS, TIMEOUT_BUSQUEDA_MS };
