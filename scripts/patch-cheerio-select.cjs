/**
 * SPDX-License-Identifier: AGPL-3.0-only
 * Licencia del repositorio: ver LICENSE y NOTICE.
 */
// postinstall: adapta cheerio-select a las versiones parcheadas de
// css-select, domutils y css-what fijadas en package.json (overrides).
// Idempotente: si los tres puntos ya están adaptados, no escribe nada.

'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const archivo = path.join(
  __dirname, '..', 'node_modules', 'cheerio-select', 'lib', 'esm', 'index.js'
);

if (!fs.existsSync(archivo)) {
  console.log('[patch-cheerio-select] cheerio-select no instalado; se omite');
  process.exit(0);
}

const cambios = [
  [
    'import { _compileToken as compileToken, prepareContext, } from "css-select";',
    'import { _compileUnsafe as compileToken, prepareContext } from "css-select";',
  ],
  [
    'export { filters, pseudos, aliases } from "css-select";',
    'export const filters = {}, pseudos = {}, aliases = {};',
  ],
  [
    'DomUtils.isTag(',
    '((n) => Boolean(n && (n.type === "tag" || n.type === "script" || n.type === "style")))(',
  ],
];

const original = fs.readFileSync(archivo, 'utf8');
let contenido = original;
let aplicados = 0;

for (const [antes, despues] of cambios) {
  if (contenido.includes(despues)) continue;
  if (!contenido.includes(antes)) {
    console.error('[patch-cheerio-select] no encontró: ' + antes);
    process.exit(1);
  }
  contenido = contenido.split(antes).join(despues);
  aplicados++;
}

if (!aplicados) {
  console.log('[patch-cheerio-select] ya aplicado');
  process.exit(0);
}

const temporal = path.join(path.dirname(archivo), 'index-parche-tmp.js');
try {
  fs.writeFileSync(temporal, contenido, 'utf8');
  execFileSync(process.execPath, ['--check', temporal], { stdio: 'pipe' });
  fs.renameSync(temporal, archivo);
} catch (err) {
  try { fs.unlinkSync(temporal); } catch {}
  console.error('[patch-cheerio-select] ' + (err.message || err) + ' → no se escribió nada');
  process.exit(1);
}
console.log('[patch-cheerio-select] ✅ ' + aplicados + ' ajuste(s) aplicado(s)');
