/**
 * Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
 * Copyright (C) 2026 riokuroxi-svg
 * SPDX-License-Identifier: AGPL-3.0-only
 * Parte de Shin-MD. Mantener este header es obligatorio por AGPL.
 */
// ═══════════════════════════════════════════════════════════════════
//  vigilancia-baileys.test.js — la herramienta que impide repetir el
//  error de parchear lo que la librería ya trae.
//
//  Se prueban las dos preguntas que se pueden contestar sin red: ¿hay
//  deriva entre el pin y lo instalado? y ¿cuántos parches se retirarían
//  al subir a una versión dada? (`--hasta` simula esa versión).
// ═══════════════════════════════════════════════════════════════════

import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const script = path.join(raiz, "scripts", "vigilancia-baileys.mjs");

const correr = (...args) =>
  spawnSync(process.execPath, [script, ...args], { encoding: "utf8", cwd: raiz });

test("con la instalación al día, la vigilancia está en verde", () => {
  const r = correr();
  assert.equal(r.status, 0, r.stderr || r.stdout);
  assert.match(r.stdout, /la versión instalada es la que pide package\.json/);
  assert.match(r.stdout, /coherente: ni parches de más ni deriva de versión/);
});

test("--estricto también sale en verde cuando no hay nada que objetar", () => {
  const r = correr("--estricto");
  assert.equal(r.status, 0, r.stderr || r.stdout);
});

test("una versión futura se ve como más nueva y no inventa retiradas", () => {
  const r = correr("--hasta", "99.0.0");
  assert.equal(r.status, 0, r.stderr || r.stdout);
  assert.match(r.stdout, /hay una versión más nueva \(99\.0\.0\)/);
  // Ya estamos al día con lo que el catálogo conoce: subir no retira nada, y
  // el script lo dice en vez de prometer una limpieza que no existe.
  assert.match(r.stdout, /subir retiraría 0 parche/);
  assert.match(r.stdout, /revisa el CHANGELOG antes de dar el salto/);
});

test("con --estricto, estar por detrás de la última versión es un fallo", () => {
  const r = correr("--hasta", "99.0.0", "--estricto");
  assert.equal(r.status, 1, "debía salir != 0");
  assert.match(r.stdout, /hay una versión más nueva/);
});

test("el catálogo sale del instalador de parches, no de una copia", () => {
  const r = correr("--hasta", "99.0.0");
  // Si el catálogo estuviera duplicado, estas dos listas podrían no coincidir:
  // la vigilancia informa exactamente de lo que el instalador aplicaría.
  assert.match(r.stdout, /7b\. reenvío de multimedia: incluir el 403/);
  assert.match(r.stdout, /parche\(s\) nuestro\(s\) en uso/);
});
