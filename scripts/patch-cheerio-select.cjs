/**
 * SPDX-License-Identifier: AGPL-3.0-only
 * Licencia del repositorio: ver LICENSE y NOTICE.
 */
// Capa de compatibilidad de dependencias transitivas (postinstall).
// Adapta los dos builds (ESM y CommonJS) de cheerio-select@2.1.0 a la
// generación parcheada de css-select@7, css-what@8 y domutils@4 fijada en
// package.json (overrides). Corresponde a los tres cambios del PR #1210 de
// cheerio-select, aún no publicado en una release:
//   https://github.com/cheeriojs/cheerio-select/pull/1210
// Idempotente: si los dos builds ya están adaptados, no escribe nada.
// Falla en claro si la estructura aguas arriba cambia, sin dejar archivos rotos.

'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const BASE = path.join(__dirname, '..', 'node_modules', 'cheerio-select');
const AYUDA_ES_TAG = (n) => Boolean(n && (n.type === 'tag' || n.type === 'script' || n.type === 'style'));

const BUILD = [
  {
    ruta: 'lib/esm/index.js',
    extTemp: '.mjs',
    anclaHelper: 'import * as DomUtils from "domutils";',
    declaracionHelper: 'const esTag = (n) => Boolean(n && (n.type === "tag" || n.type === "script" || n.type === "style"));',
    reglas: [
      [
        'import { _compileToken as compileToken, prepareContext, } from "css-select";',
        'import { _compileUnsafe as compileToken, prepareContext } from "css-select";',
      ],
      [
        'export { filters, pseudos, aliases } from "css-select";',
        'export const filters = {}, pseudos = {}, aliases = {};',
      ],
    ],
  },
  {
    ruta: 'lib/index.js',
    extTemp: '.cjs',
    anclaHelper: 'var DomUtils = __importStar(require("domutils"));',
    declaracionHelper: 'var esTag = function (n) { return Boolean(n && (n.type === "tag" || n.type === "script" || n.type === "style")); };',
    reglas: [
      ['(0, css_select_1._compileToken)', '(0, css_select_1._compileUnsafe)'],
      ['return css_select_2.filters;', 'return {};'],
      ['return css_select_2.pseudos;', 'return {};'],
      ['return css_select_2.aliases;', 'return {};'],
    ],
  },
];

function adaptar(archivo, espec) {
  const original = fs.readFileSync(archivo, 'utf8');
  let contenido = original;
  let aplicados = 0;

  for (const [antes, despues] of espec.reglas) {
    if (contenido.includes(despues)) continue;
    if (!contenido.includes(antes)) {
      throw new Error(`no encontró la referencia esperada: ${antes}`);
    }
    contenido = contenido.split(antes).join(despues);
    aplicados++;
  }

  // domutils 4.x ya no exporta isTag: se usa el equivalente sobre node.type,
  // tanto en llamadas `isTag(` como en referencias `.filter(DomUtils.isTag)`.
  if (contenido.includes('DomUtils.isTag')) {
    contenido = contenido.split('DomUtils.isTag').join('esTag');
    aplicados++;
  }
  if (!contenido.includes('esTag =') && contenido.includes(espec.anclaHelper)) {
    contenido = contenido.replace(espec.anclaHelper, `${espec.anclaHelper}\n${espec.declaracionHelper}`);
    aplicados++;
  }
  if (contenido.includes('DomUtils.isTag') || !contenido.includes('esTag =')) {
    throw new Error('no pudo resolver DomUtils.isTag ni definir el sustituto');
  }

  if (!aplicados) return 0;

  const temporal = path.join(path.dirname(archivo), `compat-tmp-${process.pid}${espec.extTemp}`);
  try {
    fs.writeFileSync(temporal, contenido, 'utf8');
    execFileSync(process.execPath, ['--check', temporal], { stdio: 'pipe' });
    fs.renameSync(temporal, archivo);
  } catch (err) {
    try { fs.unlinkSync(temporal); } catch {}
    throw new Error(`${err.message || err} → no se escribió nada`);
  }
  return aplicados;
}

let total = 0;
let omitidos = 0;
for (const espec of BUILD) {
  const archivo = path.join(BASE, espec.ruta);
  if (!fs.existsSync(archivo)) {
    console.log(`[compat-cheerio] ${espec.ruta} no instalado; se omite`);
    omitidos++;
    continue;
  }
  const n = adaptar(archivo, espec);
  total += n;
  console.log(n ? `[compat-cheerio] ✅ ${espec.ruta}: ${n} ajuste(s)` : `[compat-cheerio] ${espec.ruta}: ya aplicado`);
}
if (total === 0 && omitidos === 0) console.log('[compat-cheerio] capa ya aplicada en los dos builds');
