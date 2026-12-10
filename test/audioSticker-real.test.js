/**

· Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
· Copyright (C) 2026 riokuroxi-svg
· SPDX-License-Identifier: AGPL-3.0-only
·
· Este archivo está protegido. El uso de IA, traducción, refactorización o
· reescritura de código NO exime de las obligaciones de la licencia AGPL-3.0.
· Ver archivo NOTICE para más detalles.
  */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { normalizar, recortarAudio, segundoMasFuerte } from "../src/lib/audioSticker.js";

const disponible = spawnSync("ffmpeg", ["-version"], { stdio: "ignore" }).status === 0 &&
  spawnSync("ffprobe", ["-version"], { stdio: "ignore" }).status === 0;
const opciones = { skip: disponible ? false : "Requiere ffmpeg y ffprobe reales" };
function banco(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "shin-opus-"));
  return Promise.resolve().then(() => fn(dir)).finally(() => fs.rmSync(dir, { recursive: true, force: true }));
}
function generar(ruta, filtro) {
  execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", filtro, "-y", ruta]);
}
function medir(ruta) {
  return JSON.parse(execFileSync("ffprobe", ["-v", "quiet", "-show_format", "-show_streams", "-of", "json", ruta], { encoding: "utf8" }));
}

test("ffmpeg real genera Ogg/Opus mono a 48 kHz con máximo 20 segundos", opciones, () => banco(async (dir) => {
  const entrada = path.join(dir, "entrada.wav"), salida = path.join(dir, "salida.ogg");
  generar(entrada, "sine=frequency=440:sample_rate=44100:duration=23");
  const r = await normalizar(entrada, { salida });
  const datos = medir(salida), audio = datos.streams[0];
  assert.equal(audio.codec_name, "opus"); assert.equal(audio.channels, 1); assert.equal(audio.sample_rate, "48000");
  assert.ok(Number(datos.format.duration) <= 20.02, datos.format.duration);
  assert.equal(r.recortado, true); assert.equal(r.buffer.subarray(0, 4).toString(), "OggS");
}));

test("recortarAudio real respeta el inicio solicitado", opciones, () => banco(async (dir) => {
  const entrada = path.join(dir, "entrada.wav"), salida = path.join(dir, "salida.ogg");
  generar(entrada, "sine=frequency=440:duration=5");
  const r = await recortarAudio(entrada, 2, 1, { salida });
  assert.equal(r.inicio, 2); assert.equal(r.segundos, 1);
  assert.ok(Number(medir(salida).format.duration) <= 1.02);
}));

test("el pico de energía real se localiza cerca del final, no en el resumen de astats", opciones, () => banco(async (dir) => {
  const entrada = path.join(dir, "pico.wav");
  generar(entrada, "aevalsrc=if(between(t\\,25\\,26)\\,0.8*sin(440*2*PI*t)\\,0.001*sin(440*2*PI*t)):s=48000:d=40");
  const inicio = await segundoMasFuerte(entrada);
  assert.ok(inicio >= 14 && inicio <= 17, `inicio inesperado: ${inicio}`);
}));
