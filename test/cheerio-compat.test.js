/**
 * SPDX-License-Identifier: AGPL-3.0-only
 * Licencia del repositorio: ver LICENSE y NOTICE.
 */
// Verifica la capa de compatibilidad de cheerio-select tras `npm ci`.
// Si postinstall no adaptó los dos builds (ESM y CommonJS), los selectores
// fallan en silencio o al primer `.children()` / `.filter()`.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import * as cheerioEsm from 'cheerio';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE = path.join(RAIZ, 'node_modules', 'cheerio-select');
const BUILDS = ['lib/esm/index.js', 'lib/index.js'];
const HTML = '<div class="nav"><a href="/x">hola</a><a href="/y">mundo</a></div>';
const require = createRequire(import.meta.url);

test('cheerio-select queda fijado en 2.1.0 para que la capa sea determinista', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(RAIZ, 'package.json'), 'utf8'));
  assert.equal(pkg.overrides['cheerio-select'], '2.1.0');
  const instalado = JSON.parse(fs.readFileSync(path.join(BASE, 'package.json'), 'utf8'));
  assert.equal(instalado.version, '2.1.0');
});

test('los dos builds de cheerio-select tienen la capa aplicada', () => {
  for (const build of BUILDS) {
    const archivo = path.join(BASE, build);
    assert.ok(fs.existsSync(archivo), `falta ${build}; ejecuta npm ci`);
    const fuente = fs.readFileSync(archivo, 'utf8');
    assert.doesNotMatch(fuente, /_compileToken/, `${build} aún usa _compileToken`);
    assert.doesNotMatch(fuente, /DomUtils\.isTag/, `${build} aún usa DomUtils.isTag`);
    assert.match(fuente, /_compileUnsafe/, `${build} no usa _compileUnsafe`);
    assert.match(fuente, /esTag =/, `${build} no define el sustituto de isTag`);
  }
});

test('la capa es idempotente y no reescribe archivos ya adaptados', () => {
  const antes = BUILDS.map((b) => fs.readFileSync(path.join(BASE, b), 'utf8'));
  const salida = execFileSync(process.execPath, [path.join(RAIZ, 'scripts', 'patch-cheerio-select.cjs')], {
    cwd: RAIZ, encoding: 'utf8',
  });
  assert.match(salida, /ya aplicado/);
  const despues = BUILDS.map((b) => fs.readFileSync(path.join(BASE, b), 'utf8'));
  assert.deepEqual(despues, antes);
});

test('CommonJS: find, children, filter e is funcionan con las versiones parcheadas', () => {
  const cheerio = require('cheerio');
  const $ = cheerio.load(HTML);
  assert.equal($('div.nav a').attr('href'), '/x');
  assert.equal($('div.nav').children('a').length, 2);
  assert.equal($('a').filter(':first-child').length, 1);
  assert.equal($('a').first().is('a[href]'), true);
});

test('ESM: find, children, filter e is funcionan con las versiones parcheadas', () => {
  const $ = cheerioEsm.load(HTML);
  assert.equal($('div.nav a').attr('href'), '/x');
  assert.equal($('div.nav').children('a').length, 2);
  assert.equal($('a').filter(':first-child').length, 1);
  assert.equal($('a').first().is('a[href]'), true);
});
