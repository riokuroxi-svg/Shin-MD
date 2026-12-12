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
//  ytdlp-cliente.test.js — Cliente de YouTube que se le pide a yt-dlp.
//  Por defecto ninguno (el de yt-dlp); con YTDLP_PLAYER_CLIENTS se fuerza.
// ═══════════════════════════════════════════════════════════════════

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { argsClienteYtdlp } from "../src/lib/ytdlp-cliente.js";

/** Corre en un directorio limpio para que cookies.txt de la máquina no interfiera. */
function conCwd(fn) {
  const anterior = process.cwd();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "shin-ytdlp-"));
  process.chdir(dir);
  try {
    return fn(dir);
  } finally {
    process.chdir(anterior);
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test("sin configurar: no se fuerza cliente (yt-dlp elige)", () => {
  const antes = process.env.YTDLP_PLAYER_CLIENTS;
  delete process.env.YTDLP_PLAYER_CLIENTS;
  try {
    conCwd(() => {
      assert.deepEqual(argsClienteYtdlp(), []);
      assert.deepEqual(argsClienteYtdlp("default"), []);
      assert.deepEqual(argsClienteYtdlp(""), []);
    });
  } finally {
    if (antes !== undefined) process.env.YTDLP_PLAYER_CLIENTS = antes;
  }
});

test("con cliente explícito o por .env: se pasa a yt-dlp", () => {
  conCwd(() => {
    assert.deepEqual(argsClienteYtdlp("tv_embedded"), [
      "--extractor-args",
      "youtube:player_client=tv_embedded",
    ]);
  });
  const antes = process.env.YTDLP_PLAYER_CLIENTS;
  process.env.YTDLP_PLAYER_CLIENTS = "android,web";
  try {
    conCwd(() => {
      assert.deepEqual(argsClienteYtdlp(), ["--extractor-args", "youtube:player_client=android,web"]);
    });
  } finally {
    if (antes === undefined) delete process.env.YTDLP_PLAYER_CLIENTS;
    else process.env.YTDLP_PLAYER_CLIENTS = antes;
  }
});

test("con cookies.txt: las añade una sola vez y conserva el cliente", () => {
  conCwd((dir) => {
    const cookies = path.join(dir, "cookies.txt");
    fs.writeFileSync(cookies, "# Netscape HTTP Cookie File\n");
    assert.deepEqual(argsClienteYtdlp(), ["--cookies", cookies, "--js-runtimes", "node"]);
    assert.deepEqual(argsClienteYtdlp("tv_embedded"), [
      "--cookies",
      cookies,
      "--js-runtimes",
      "node",
      "--extractor-args",
      "youtube:player_client=tv_embedded",
    ]);
  });
});
