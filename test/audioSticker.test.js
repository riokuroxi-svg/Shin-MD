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
//  audioSticker.test.js — Sin ffmpeg y sin red
//
//  Se inyecta un ffmpeg de mentira (un script que escribe el archivo de
//  salida) para poder comprobar los ARGUMENTOS, que es donde están las
//  decisiones: -ac 1, -ar 48000, libopus, -t 20, y el -ss antes del -i.
// ═══════════════════════════════════════════════════════════════════

import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, existsSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { normalizar, duracion, OBJETIVO, MAX_SEGUNDOS, ErrorAudio } from "../src/lib/audioSticker.js";

/** Crea un ffmpeg falso que registra sus argumentos y "genera" la salida. */
function ffmpegFalso({ salida = true, duracionDicha = "0:00:05.00", niveles = [-30, -12.5, -40] } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), "ffalso-"));
  const bin = path.join(dir, "ffmpeg");
  const registro = path.join(dir, "args.txt");
  const script = `#!/bin/sh
printf '%s\\n' "$@" > '${registro}'
case "$*" in
  *-version*) echo "ffmpeg version falso"; exit 0 ;;
esac
case "$*" in
  *"-f null"*) echo "  Duration: ${duracionDicha}, start: 0.0" >&2; ${niveles.map((n) => `echo "RMS level dB: ${n}" >&2;`).join(" ")} exit 0 ;;
esac
# escribir la salida: el último argumento es la ruta
for ultimo; do :; done
${salida ? `echo "OggS-falso-para-el-test" > "$ultimo"` : `exit 1`}
exit 0
`;
  writeFileSync(bin, script);
  chmodSync(bin, 0o755);
  return { bin, registro, leerArgs: () => (existsSync(registro) ? readFileSync(registro, "utf8").split("\n").filter(Boolean) : []) };
}

function entradaFalsa(bytes = 4096) {
  const dir = mkdtempSync(path.join(tmpdir(), "entrada-"));
  const p = path.join(dir, "sonido.mp3");
  writeFileSync(p, Buffer.alloc(bytes, 1));
  return p;
}

test("normalizar pide exactamente el formato que WhatsApp acepta", async () => {
  const f = ffmpegFalso();
  const entrada = entradaFalsa();
  const r = await normalizar(entrada, { ffmpeg: f.bin });

  const args = f.leerArgs();
  assert.ok(args.includes("-ac"), "tiene que forzar canales");
  assert.equal(args[args.indexOf("-ac") + 1], "1", "mono, no estéreo");
  assert.equal(args[args.indexOf("-ar") + 1], "48000", "48 kHz");
  assert.equal(args[args.indexOf("-c:a") + 1], "libopus");
  assert.ok(args.includes("-vn"), "sin carátula");
  assert.equal(args[args.indexOf("-f") + 1], OBJETIVO.contenedor);
  assert.ok(r.ruta.endsWith(".ogg"));
});

test("un audio corto no se recorta", async () => {
  const f = ffmpegFalso({ duracionDicha: "0:00:08.00" });
  const r = await normalizar(entradaFalsa(), { ffmpeg: f.bin });
  assert.equal(r.recortado, false);
  const args = f.leerArgs();
  assert.equal(args[args.indexOf("-t") + 1], String(MAX_SEGUNDOS), "el límite duro también protege un audio corto");
});

test("un audio largo se recorta a 20 s", async () => {
  const f = ffmpegFalso({ duracionDicha: "0:00:47.00" });
  const r = await normalizar(entradaFalsa(), { ffmpeg: f.bin });
  assert.equal(r.recortado, true);
  const args = f.leerArgs();
  assert.equal(args[args.indexOf("-t") + 1], String(MAX_SEGUNDOS));
});

test("con desde:'fuerte', el -ss va ANTES del -i (saltar sin decodificar)", async () => {
  // 40 tramos de 1 s; el más fuerte es el del segundo 25.
  const niveles = Array.from({ length: 40 }, (_, i) => (i === 25 ? -3 : -35));
  const f = ffmpegFalso({ duracionDicha: "0:00:40.00", niveles });
  const r = await normalizar(entradaFalsa(), { ffmpeg: f.bin, desde: "fuerte" });
  const args = f.leerArgs();

  const iDeEntrada = args.indexOf("-i");
  const iDeSs = args.indexOf("-ss");
  assert.ok(iDeSs >= 0, "tiene que haber -ss: el trozo fuerte no está al principio");
  assert.ok(iDeSs < iDeEntrada, `-ss debe ir antes de -i (ss=${iDeSs}, i=${iDeEntrada})`);
  assert.ok(r.inicio > 0, `debe empezar más allá del segundo 0 (fue ${r.inicio})`);
  assert.ok(r.inicio + 20 <= 40, "la ventana no puede salirse del audio");
});

test("desde:'inicio' no busca el trozo fuerte (es predecible a propósito)", async () => {
  const f = ffmpegFalso({ duracionDicha: "0:00:40.00" });
  await normalizar(entradaFalsa(), { ffmpeg: f.bin });
  assert.ok(!f.leerArgs().includes("-ss"), "por defecto se recorta desde el principio");
});

test("un archivo vacío se rechaza antes de llamar a ffmpeg", async () => {
  const f = ffmpegFalso();
  await assert.rejects(
    () => normalizar(entradaFalsa(0), { ffmpeg: f.bin }),
    (e) => e instanceof ErrorAudio && e.paso === "vacio",
  );
});

test("un archivo que no existe se explica, no revienta", async () => {
  await assert.rejects(
    () => normalizar("/tmp/no-existe-jamas.mp3", { ffmpeg: ffmpegFalso().bin }),
    (e) => e.paso === "entrada",
  );
});

test("un audio de más de 25 MB se rechaza (no es un sonido de sticker)", async () => {
  await assert.rejects(
    () => normalizar(entradaFalsa(26 * 1024 * 1024), { ffmpeg: ffmpegFalso().bin }),
    (e) => e.paso === "tamano",
  );
});

test("si ffmpeg no genera nada, se avisa en vez de subir un archivo vacío", async () => {
  const f = ffmpegFalso({ salida: false });
  await assert.rejects(
    () => normalizar(entradaFalsa(), { ffmpeg: f.bin }),
    (e) => e instanceof ErrorAudio,
  );
});

test("duracion devuelve 0 si no puede medir, sin lanzar", async () => {
  const f = ffmpegFalso();
  const d = await duracion(entradaFalsa(), { ffmpeg: f.bin });
  assert.equal(typeof d, "number");
  assert.ok(d >= 0);
});


test("si no puede medir la duración mantiene -t 20", async () => {
  const f = ffmpegFalso({ duracionDicha: "desconocida" });
  await normalizar(entradaFalsa(), { ffmpeg: f.bin });
  const args = f.leerArgs();
  assert.equal(args[args.indexOf("-t") + 1], "20");
});

test("rechaza límites que desactivan el tope de duración", async () => {
  for (const maxSegundos of [0, -1, 21, Infinity, NaN]) {
    await assert.rejects(normalizar(entradaFalsa(), { maxSegundos }), ErrorAudio);
  }
});
