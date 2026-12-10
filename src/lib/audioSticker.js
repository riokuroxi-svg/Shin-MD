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
//  audioSticker.js — De un MP3 cualquiera al audio que WhatsApp acepta
//
//  EL PROBLEMA
//
//  MyInstants sirve MP3 de 40 kbps o de 320, mono o estéreo, de 1 s o de
//  40 s. WhatsApp quiere UNA cosa concreta para el sticker: Ogg/Opus,
//  48 kHz, mono, y como mucho 20 s.
//
//  Si se le pasa el MP3 tal cual, el mensaje sale y no suena. Y no da
//  error: el audio simplemente no se reproduce, que es peor.
//
//  LA SOLUCIÓN
//
//  Normalizar siempre con ffmpeg: `-ac 1 -ar 48000 -c:a libopus`. Y
//  comprobar el resultado en lugar de confiar: si ffmpeg no tiene el
//  codificador opus (pasa en builds mínimos), se avisa en vez de subir
//  algo que no va a sonar.
//
//  RECORTAR CON CABEZA Y NO A CIEGAS
//
//  Un sonido de 45 s se recorta a 20. Pero cortar los primeros 20 s de
//  cualquier audio suele dejar la intro y perder el chiste. Por eso:
//
//   · por defecto se recorta desde el principio (predecible), pero
//   · si se pide `desde: 'fuerte'`, se busca el trozo con más energía.
//     Esto es lo que hace que «vine boom» suene al boom y no al silencio
//     que hay antes.
//
//  La búsqueda de «el trozo más fuerte» se hace con `astats` de ffmpeg,
//  sin dependencias: se parte el audio en tramos de 1 s y se queda el que
//  tiene mayor RMS.
// ═══════════════════════════════════════════════════════════════════

import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import { existsSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const exec = promisify(execFile);

/** Lo que WhatsApp acepta para el audio de un sticker. */
export const OBJETIVO = Object.freeze({
  codec: "libopus",
  canales: 1,
  frecuencia: 48_000,
  contenedor: "ogg",
  mimetype: "audio/ogg; codecs=opus",
});

/** Recorte máximo, en segundos. */
export const MAX_SEGUNDOS = 20;
/** Tope de entrada: más que esto no es un sonido de sticker. */
export const MAX_BYTES_ENTRADA = 25 * 1024 * 1024;

export class ErrorAudio extends Error {
  constructor(mensaje, { paso = "audio", causa } = {}) {
    super(mensaje, causa ? { cause: causa } : undefined);
    this.name = "ErrorAudio";
    this.paso = paso;
  }
}

/**
 * Busca ffmpeg. Se puede forzar con `op.ffmpeg` (el proyecto ya tiene su
 * `resolveFfmpeg()` con auto-descarga en `src/lib/mp3Utils.js`).
 */
async function hallarFfmpeg(ffmpeg) {
  if (ffmpeg) return ffmpeg;
  if (process.env.FFMPEG_PATH) return process.env.FFMPEG_PATH;
  // Rutas habituales: PATH, y el binario que el propio bot descarga.
  const candidatos = [
    "ffmpeg",
    path.join(process.cwd(), "bin", "ffmpeg"),
    path.join(os.homedir(), "bin", "ffmpeg"),
  ];
  for (const c of candidatos) {
    if (c !== "ffmpeg" && !existsSync(c)) continue;
    try {
      await exec(c, ["-hide_banner", "-version"], { timeout: 10_000 });
      return c;
    } catch {
      /* se prueba el siguiente */
    }
  }
  throw new ErrorAudio(
    "No encontré ffmpeg. Instálalo (pkg install ffmpeg en Termux) o deja que el bot lo descargue.",
    { paso: "ffmpeg" },
  );
}

/**
 * Duración en segundos, con ffprobe si está; si no, se deduce del propio
 * ffmpeg. Devolver 0 no es un fallo: sólo significa que no se pudo medir.
 */
export async function duracion(ruta, { ffmpeg, ffprobe } = {}) {
  const bin = await hallarFfmpeg(ffmpeg);
  // ffprobe vive al lado de ffmpeg en casi todas las instalaciones.
  const probe = ffprobe || path.join(path.dirname(bin), "ffprobe");
  try {
    const { stdout } = await exec(probe, [
      "-v", "quiet", "-print_format", "json", "-show_format", ruta,
    ], { timeout: 15_000 });
    const s = Number(JSON.parse(stdout)?.format?.duration);
    if (Number.isFinite(s) && s > 0) return s;
  } catch {
    /* sin ffprobe se sigue */
  }
  try {
    // ffmpeg escribe la duración en stderr; con -f null no genera salida.
    const { stderr } = await exec(bin, ["-hide_banner", "-i", ruta, "-f", "null", "-"], {
      timeout: 30_000,
    }).catch((e) => ({ stderr: String(e?.stderr || "") }));
    const m = String(stderr).match(/Duration:\s*(\d+):(\d+):(\d+\.?\d*)/);
    if (m) return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
  } catch {
    /* da igual */
  }
  return 0;
}

/**
 * Encuentra el segundo donde empieza el trozo más fuerte, para que el
 * recorte caiga en la gracia y no en la intro.
 *
 * Método: se pide a ffmpeg el nivel RMS por tramos de 1 s y se elige el
 * mayor. Es una aproximación honesta: no entiende de risas, entiende de
 * volumen — que en un sonido de MyInstants es casi siempre lo mismo.
 *
 * @returns {Promise<number>} segundo de inicio (0 si no se pudo medir)
 */
export async function segundoMasFuerte(ruta, { ffmpeg, ventana = MAX_SEGUNDOS, tramo = 1 } = {}) {
  const bin = await hallarFfmpeg(ffmpeg);
  try {
    const { stderr } = await exec(
      bin,
      ["-hide_banner", "-i", ruta, "-af", `aresample=48000,asetnsamples=n=${Math.max(1, Math.round(tramo * 48000))}:p=1,astats=metadata=1:reset=1,ametadata=print:key=lavfi.astats.Overall.RMS_level`, "-f", "null", "-"],
      { timeout: 30_000 },
    ).catch((e) => ({ stderr: String(e?.stderr || "") }));

    // ametadata imprime un valor global por tramo. El resumen final de
    // astats no contiene la cronología y no sirve para situar el pico.
    const mediciones = [...String(stderr).matchAll(/lavfi\.astats\.Overall\.RMS_level=\s*(-?\d+\.?\d*|-inf)/g)];
    const niveles = (mediciones.length ? mediciones : [...String(stderr).matchAll(/RMS level dB:\s*(-?\d+\.?\d*|-inf)/g)])
      .map((m) => m[1] === "-inf" ? -Infinity : Number(m[1]));
    if (!niveles.length) return 0;

    let mejor = 0;
    for (let i = 1; i < niveles.length; i += 1) if (niveles[i] > niveles[mejor]) mejor = i;

    // Se centra la ventana en el pico, sin salirse del audio.
    const total = await duracion(ruta, { ffmpeg: bin });
    const inicio = Math.max(0, mejor * tramo - ventana / 2);
    return total > 0 ? Math.min(inicio, Math.max(0, total - ventana)) : inicio;
  } catch {
    return 0;
  }
}

/**
 * Convierte cualquier audio en el que WhatsApp acepta.
 *
 * @param {string} entrada   ruta del archivo de origen
 * @param {object} [op]
 * @param {string} [op.salida]     ruta de destino (por defecto, temporal)
 * @param {number} [op.maxSegundos]
 * @param {'inicio'|'fuerte'} [op.desde]
 * @param {string} [op.ffmpeg]
 * @returns {Promise<{ruta:string, buffer:Buffer, segundos:number, recortado:boolean, inicio:number}>}
 */
export async function normalizar(entrada, op = {}) {
  const {
    maxSegundos = MAX_SEGUNDOS,
    desde = "inicio",
    salida = path.join(os.tmpdir(), `shin-sonido-${randomUUID()}.ogg`),
    ffmpeg,
  } = op;

  if (!entrada || !existsSync(entrada)) {
    throw new ErrorAudio("No encuentro el archivo de audio.", { paso: "entrada" });
  }
  const tam = statSync(entrada).size;
  if (tam === 0) throw new ErrorAudio("El archivo de audio está vacío.", { paso: "vacio" });
  if (tam > MAX_BYTES_ENTRADA) {
    throw new ErrorAudio(`El audio pesa ${Math.round(tam / 1024 / 1024)} MB; el tope es 25 MB.`, {
      paso: "tamano",
    });
  }

  if (!Number.isFinite(maxSegundos) || maxSegundos <= 0 || maxSegundos > MAX_SEGUNDOS) {
    throw new ErrorAudio("La duración debe ser mayor que 0 y como mucho 20 segundos.", { paso: "entrada" });
  }
  if (path.resolve(entrada) === path.resolve(salida)) throw new ErrorAudio("Entrada y salida deben ser distintas.", { paso: "entrada" });
  if (!Number.isFinite(op.inicio ?? 0) || (op.inicio ?? 0) < 0) throw new ErrorAudio("Inicio no válido.", { paso: "entrada" });
  const bin = await hallarFfmpeg(ffmpeg);
  const total = await duracion(entrada, { ffmpeg: bin });
  const recortado = total > maxSegundos;

  let inicio = op.inicio ?? 0;
  if (recortado && desde === "fuerte") {
    inicio = await segundoMasFuerte(entrada, { ffmpeg: bin, ventana: maxSegundos });
  }

  const args = ["-hide_banner", "-loglevel", "error", "-y"];
  // -ss ANTES de -i es mucho más rápido: salta sin decodificar lo anterior.
  if (inicio > 0) args.push("-ss", String(inicio.toFixed(2)));
  args.push("-i", entrada);
  args.push("-t", String(maxSegundos));
  args.push(
    "-vn", // sin carátula: si el MP3 trae una, ffmpeg intentaría incluirla
    "-ac", String(OBJETIVO.canales),
    "-ar", String(OBJETIVO.frecuencia),
    "-c:a", OBJETIVO.codec,
    "-b:a", "32k",
    "-f", OBJETIVO.contenedor,
    salida,
  );

  try {
    await exec(bin, args, { timeout: 120_000, maxBuffer: 4 * 1024 * 1024 });
  } catch (err) {
    await rm(salida, { force: true }).catch(() => {});
    const msg = String(err?.stderr || err?.message || err);
    // El fallo más común en builds mínimos: sin codificador opus.
    if (/unknown encoder|encoder.*not found|libopus/i.test(msg)) {
      throw new ErrorAudio(
        "Tu ffmpeg no trae el codificador opus. Reinstálalo con una versión completa.",
        { paso: "codec", causa: err },
      );
    }
    throw new ErrorAudio(`ffmpeg falló: ${msg.split("\n").slice(-3).join(" ")}`, {
      paso: "ffmpeg",
      causa: err,
    });
  }

  if (!existsSync(salida) || statSync(salida).size === 0) {
    throw new ErrorAudio("ffmpeg no generó el audio (¿el archivo de origen no tenía sonido?).", {
      paso: "salida",
    });
  }

  const { readFile } = await import("node:fs/promises");
  const buffer = await readFile(salida);
  const segundosFinal = total > 0 ? Math.min(Math.max(0, total - inicio), maxSegundos) : 0;

  return { ruta: salida, buffer, segundos: segundosFinal, recortado, inicio };
}

/**
 * Atajo para el comando: normalizar y devolver lo que necesita para subir.
 * Se llama `prepararAudioParaSticker` y no `normalizar` para que el comando
 * diga qué está haciendo.
 */
export async function prepararAudioParaSticker(ruta, op = {}) {
  return normalizar(ruta, op);
}

/** Variante explícita para recortar a un tramo concreto. */
export async function recortarAudio(ruta, desdeSeg, segundos, op = {}) {
  return normalizar(ruta, { ...op, desde: "inicio", maxSegundos: segundos, inicio: desdeSeg, ffmpeg: op.ffmpeg });
}

export const limites = { MAX_SEGUNDOS, MAX_BYTES_ENTRADA };
