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
//  descargaSegura.js — Traer un archivo sin romper el bot
//
//  EL PROBLEMA, EN ORDEN DE FRECUENCIA
//
//  1. La "descarga" que no era una descarga. La API caduca el enlace y
//     contesta una página de error de 400 bytes con estado 200. `axios` no
//     falla: te entrega el HTML y el bot lo manda como si fuera el MP4. El
//     usuario recibe un documento llamado «Error 404» y nadie sabe por qué.
//
//  2. El archivo de 2 GB. Sin tope, la descarga se come la RAM del móvil y
//     el sistema mata el proceso. En Android eso se ve como «se cerró solo».
//
//  3. El archivo vacío. Algunos alojamientos contestan 200 con 0 bytes.
//
//  4. La descarga colgada. La conexión se queda abierta y el comando nunca
//     termina ni avisa; el usuario cree que el bot se murió.
//
//  CÓMO SE CORTA CADA UNO
//
//  · content-length  → si ya anuncia más de lo permitido, no se empieza.
//  · bytes en vuelo  → se aborta en cuanto se pasa, aunque no lo anunciara.
//  · tamaño final    → por debajo de un mínimo, no es un archivo: es un error.
//  · magic bytes     → si acaba siendo HTML/XML, no es lo que pedimos.
//  · reloj           → AbortController corta y se informa del motivo.
//
//  Cada archivo va a tmp/shin/<pid>/: si algún día corren varias instancias,
//  ninguna limpia los temporales de la otra.
// ═══════════════════════════════════════════════════════════════════

import { createWriteStream, promises as fsp, rmSync } from "node:fs";
import { pipeline } from "node:stream/promises";
import { Readable, Transform } from "node:stream";
import path from "node:path";
import os from "node:os";
import { fileTypeFromFile } from "file-type";

const MAX_BYTES = 200 * 1024 * 1024; // 200 MB: holgado para audio y vídeo corto
const MIN_BYTES = 1024; // por debajo de 1 KB, casi siempre es un error
const TIMEOUT_MS = 120_000;

// Lo que nunca es una descarga válida, aunque venga con estado 200.
const TIPOS_PROHIBIDOS = new Set(["html", "xml", "php", "xhtml"]);

/** Registro de temporales vivos de este proceso, para poder borrarlos. */
const temporales = new Set();

const RAIZ_TMP = path.join(os.tmpdir(), "shin", String(process.pid));

/** Error con el paso exacto en el que falló: sirve para el mensaje al usuario. */
export class ErrorDescarga extends Error {
  constructor(paso, mensaje, extra = {}) {
    super(mensaje);
    this.name = "ErrorDescarga";
    this.paso = paso; // 'red' | 'estado' | 'tamano' | 'tipo' | 'escritura' | 'tiempo'
    this.extra = extra;
  }

  /** Texto corto para el usuario, sin jerga. */
  get resumen() {
    switch (this.paso) {
      case "red":
        return "no hubo conexión con el servidor";
      case "estado":
        return `el servidor contestó ${this.extra.status || "un error"}`;
      case "tamano":
        return this.extra.demasiadoGrande
          ? "el archivo es demasiado grande"
          : "la respuesta llegó vacía o incompleta";
      case "tipo":
        return `el servidor devolvió ${this.extra.tipo}, no un archivo`;
      case "escritura":
        return "no se pudo escribir en el teléfono (¿queda espacio?)";
      case "tiempo":
        return "tardó demasiado y se canceló";
      default:
        return "falló la descarga";
    }
  }
}

async function asegurarDir() {
  await fsp.mkdir(RAIZ_TMP, { recursive: true });
  return RAIZ_TMP;
}

/**
 * Descarga `url` a un archivo temporal y devuelve cómo fue.
 *
 * @param {string} url
 * @param {object} [op]
 * @param {number} [op.maxBytes]  tope duro de tamaño
 * @param {number} [op.minBytes]  mínimo para considerar que es un archivo
 * @param {number} [op.timeoutMs] reloj de la operación completa
 * @param {string[]} [op.permitidos] extensiones aceptadas ('mp3', 'mp4'…)
 * @param {Record<string,string>} [op.headers]
 * @returns {Promise<{ruta: string, bytes: number, tipo: string|null, mime: string|null}>}
 */
export async function descargar(url, op = {}) {
  const {
    maxBytes = MAX_BYTES,
    minBytes = MIN_BYTES,
    timeoutMs = TIMEOUT_MS,
    permitidos = null,
    headers = {},
    validarUrl = null,
  } = op;

  if (typeof url !== "string" || !/^https?:\/\//i.test(url)) {
    throw new ErrorDescarga("red", "el enlace no es http(s)", { url });
  }

  const dir = await asegurarDir();
  const ruta = path.join(
    dir,
    `dl-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  );
  temporales.add(ruta);

  const control = new AbortController();
  let motivoTiempo = false;
  const reloj = setTimeout(() => {
    motivoTiempo = true;
    control.abort();
  }, timeoutMs);

  const olvidar = () => temporales.delete(ruta);

  try {
    // 1) La petición
    let res;
    try {
      if (!validarUrl) {
        res = await fetch(url, { headers, signal: control.signal, redirect: "follow" });
      } else {
        let actual = url;
        for (let salto = 0; salto <= 5; salto++) {
          if (!validarUrl(actual)) throw new Error("Destino de descarga no permitido");
          res = await fetch(actual, { headers, signal: control.signal, redirect: "manual" });
          if (![301, 302, 303, 307, 308].includes(res.status)) break;
          await res.body?.cancel().catch(() => {});
          const siguiente = res.headers.get("location");
          if (!siguiente || salto === 5) throw new Error("Demasiadas redirecciones o destino ausente");
          actual = new URL(siguiente, actual).href;
        }
      }
    } catch (err) {
      if (motivoTiempo) throw new ErrorDescarga("tiempo", "timeout al conectar");
      throw new ErrorDescarga("red", err?.message || String(err), { causa: err });
    }

    // 2) El estado. Un 4xx/5xx no es un archivo.
    //
    //    Al salir antes de leer, hay que cerrar el cuerpo: si no, Node deja
    //    la petición abierta y avisa de «stream no consumido». `cancel()` no
    //    falla nunca, así que no hay nada que proteger.
    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      throw new ErrorDescarga("estado", `HTTP ${res.status}`, { status: res.status });
    }

    // 3) Lo que anuncia. Si ya se pasa, no se baja ni un byte.
    const anunciado = Number(res.headers.get("content-length") || 0);
    if (anunciado && anunciado > maxBytes) {
      await res.body?.cancel().catch(() => {});
      throw new ErrorDescarga("tamano", `anuncia ${anunciado} B`, {
        demasiadoGrande: true,
        anunciado,
      });
    }

    // 4) Los bytes que van llegando, contados por nosotros: content-length
    //    puede faltar (chunked) o mentir.
    let bajado = 0;
    const origen = Readable.fromWeb(res.body);
    const contador = new Transform({
      transform(chunk, _enc, cb) {
        bajado += chunk.length;
        if (bajado > maxBytes) {
          cb(new ErrorDescarga("tamano", `pasa de ${maxBytes} B`, { demasiadoGrande: true }));
          return;
        }
        cb(null, chunk);
      },
    });

    try {
      await pipeline(origen, contador, createWriteStream(ruta));
    } catch (err) {
      if (err instanceof ErrorDescarga) throw err;
      if (motivoTiempo) throw new ErrorDescarga("tiempo", "timeout al recibir");
      throw new ErrorDescarga("escritura", err?.message || String(err), { causa: err });
    }

    // 5) ¿Es un archivo o un mensaje de error disfrazado?
    //
    //    El tipo se mira ANTES que el tamaño a propósito. Una página de error
    //    suele pesar menos que el mínimo, así que si se comprobara el tamaño
    //    primero se diría «llegó vacía» cuando lo que pasó es que el servidor
    //    mandó su HTML de «enlace caducado». El motivo que se le enseña al
    //    usuario tiene que ser el de verdad.
    const tipo = await detectarTipo(ruta);
    if (tipo && TIPOS_PROHIBIDOS.has(tipo.ext)) {
      throw new ErrorDescarga("tipo", `es ${tipo.ext}`, { tipo: tipo.ext });
    }

    //    El magic byte no basta para el HTML: no tiene firma, así que
    //    `file-type` devuelve null y una página de error pasaría por archivo.
    //    La cabecera del servidor sí lo dice, y es la única pista que hay.
    const cabecera = String(res.headers.get("content-type") || "").toLowerCase();
    const esTextoCaro = /^text\/|application\/(xhtml|xml|json)/.test(cabecera);
    if (esTextoCaro && !tipo) {
      throw new ErrorDescarga("tipo", `dice ser ${cabecera.split(";")[0]}`, {
        tipo: cabecera.split(";")[0],
      });
    }
    if (bajado < minBytes) {
      throw new ErrorDescarga("tamano", `solo ${bajado} B`, { demasiadoGrande: false, bytes: bajado });
    }
    if (permitidos && (!tipo || !permitidos.includes(tipo.ext))) {
      throw new ErrorDescarga("tipo", `es ${tipo?.ext || "desconocido"}`, { tipo: tipo?.ext || "desconocido", esperados: permitidos });
    }

    olvidar();
    return {
      ruta,
      bytes: bajado,
      tipo: tipo?.ext || null,
      mime: tipo?.mime || res.headers.get("content-type") || null,
    };
  } catch (err) {
    await fsp.rm(ruta, { force: true }).catch(() => {});
    olvidar();
    throw err;
  } finally {
    clearTimeout(reloj);
  }
}

/**
 * Tipo real por magic bytes.
 *
 * `file-type` ya es dependencia del proyecto (lo usa el comando de stickers),
 * así que se importa arriba y no de forma dinámica: si faltara, es un fallo
 * de instalación y conviene que se vea al arrancar, no la primera vez que
 * alguien descarga algo. Devuelve null cuando el formato no tiene firma
 * conocida (texto plano, por ejemplo), y eso NO es un error.
 */
async function detectarTipo(ruta) {
  try {
    return await fileTypeFromFile(ruta);
  } catch {
    return null;
  }
}

/** Borra un temporal concreto. */
export async function borrarTemporal(ruta) {
  temporales.delete(ruta);
  await fsp.rm(ruta, { force: true }).catch(() => {});
}

/**
 * Borra todos los temporales de este proceso. Se llama al salir y desde el
 * limpiador periódico si hay uno. Un fallo aquí nunca debe tumbar el bot.
 */
export async function limpiarTemporalesPropios() {
  const rutas = [...temporales];
  temporales.clear();
  await Promise.all(rutas.map((r) => fsp.rm(r, { force: true }).catch(() => {})));
  return rutas.length;
}

export const rutaTemporalBase = RAIZ_TMP;
export const limites = { MAX_BYTES, MIN_BYTES, TIMEOUT_MS };

// Al salir, que no queden archivos. Es best-effort: si el proceso muere de
// golpe (OOM), el barrido de arranque de la próxima vez los recoge.
process.on("exit", () => {
  for (const r of temporales) {
    try {
      // En 'exit' sólo valen las funciones síncronas: por eso rmSync y no fsp.
      rmSync(r, { force: true });
    } catch {}
  }
});
