/**
 * Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
 * Copyright (C) 2026 riokuroxi-svg
 * SPDX-License-Identifier: AGPL-3.0-only
 * Parte de Shin-MD. Mantener este header es obligatorio por AGPL.
 */
// ═══════════════════════════════════════════════════════════════════
//  vigilancia-baileys.mjs — ¿estamos parcheando lo que la librería ya
//  trae?
//
//  POR QUÉ EXISTE
//  Se escribieron siete parches para fallos que la versión publicada de
//  Baileys ya traía arreglados. Se descubrió de la peor manera: al
//  aplicar el instalador sobre la versión nueva, que aborta porque las
//  anclas ya no existen. El tiempo se fue en parchear lo que bastaba con
//  actualizar.
//
//  Este script contesta tres preguntas, en ese orden:
//    1. ¿La versión instalada es la que dice package.json? (deriva)
//    2. ¿Algún parche del catálogo sigue puesto aunque `presenteEn` diga
//       que la librería ya lo trae? (contradicción: parche de más)
//    3. Si hay una versión más nueva publicada, ¿cuántos parches se
//       retirarían solos al subir? (el dato que faltaba antes)
//
//  Sin red, sólo con lo instalado y el catálogo:
//    node scripts/vigilancia-baileys.mjs
//  Preguntando a npm cuál es la última (necesita red):
//    node scripts/vigilancia-baileys.mjs --red
//  Simulando una versión futura (para pruebas y para preguntar "¿y si
//  subo a 7.4?"):
//    node scripts/vigilancia-baileys.mjs --hasta 7.4.0
//  Para automatizar (sale != 0 si hay deriva o parche de más):
//    node scripts/vigilancia-baileys.mjs --estricto
// ═══════════════════════════════════════════════════════════════════

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);

const argv = process.argv.slice(2);
const opciones = {
  red: argv.includes("--red"),
  estricto: argv.includes("--estricto"),
  hasta: (() => {
    const i = argv.indexOf("--hasta");
    return i !== -1 && argv[i + 1] ? argv[i + 1] : null;
  })(),
};

const linea = (m) => console.log(m);
const mal = (m) => console.log("  ✗ " + m);
const bien = (m) => console.log("  ✓ " + m);
const ojo = (m) => console.log("  ! " + m);

/** Versión que pide package.json (el pin, que es lo que se instala). */
function versionFijada() {
  const pkg = JSON.parse(fs.readFileSync(path.join(RAIZ, "package.json"), "utf8"));
  const crudo = pkg.dependencies?.baileys || "";
  const m = /(?:npm:)?@whiskeysockets\/baileys@(.+)$/.exec(crudo);
  return m ? m[1] : crudo || null;
}

/** Versión que hay de verdad en node_modules (lo que se ejecuta). */
function versionInstalada() {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(RAIZ, "node_modules", "baileys", "package.json"), "utf8"));
    return pkg.version || null;
  } catch {
    return null;
  }
}

/** Última versión publicada, si hay red y se pidió. */
function ultimaPublicada() {
  if (opciones.hasta) return opciones.hasta;
  if (!opciones.red) return null;
  try {
    const salida = execFileSync("npm", ["view", "@whiskeysockets/baileys", "dist-tags.latest", "--silent"], {
      encoding: "utf8",
      timeout: 20000,
    }).trim();
    return salida || null;
  } catch {
    ojo("no se pudo preguntar a npm (sin red o sin npm en el PATH): se sigue sin ese dato");
    return null;
  }
}

function main() {
  const fijada = versionFijada();
  const instalada = versionInstalada();
  let problemas = 0;

  linea("▸ Baileys: versión y parches");
  linea(`  package.json pide ${fijada || "¿?"} · instalado ${instalada || "¿no hay node_modules?"}`);

  if (fijada && instalada && fijada !== instalada) {
    mal(`deriva: se pide ${fijada} y hay ${instalada}. Ejecuta "npm install".`);
    problemas++;
  } else if (fijada && instalada) {
    bien("la versión instalada es la que pide package.json");
  }

  if (!instalada) {
    linea('  (sin node_modules no se puede mirar el catálogo de parches: "npm install" primero)');
    return problemas === 0 ? 0 : 1;
  }

  // El catálogo de parches lo manda el propio instalador: aquí no se
  // duplica la lista, se lee la suya para que no puedan contradecirse.
  const parches = require(path.join(RAIZ, "scripts", "patch-baileys.cjs"));
  parches.abrirAlmacen(path.join(RAIZ, "node_modules", "baileys", "lib"));
  const { filas } = parches.estadoParches(path.join(RAIZ, "node_modules", "baileys", "lib"));
  const comparar = parches.compararVersiones;

  const puestos = filas.filter((f) => f.estado === "aplicado" || f.estado === "pendiente");
  const retirados = filas.filter((f) => f.estado === "librería" || f.estado === "bloqueado");
  linea(`  ${puestos.length} parche(s) nuestro(s) en uso · ${retirados.length} retirado(s) por la librería`);

  // Contradicción: el catálogo dice que la librería ya lo trae, pero el
  // parche está puesto igual. Es exactamente el error que originó esto.
  for (const f of puestos) {
    if (f.presenteEn && comparar(instalada, f.presenteEn) >= 0) {
      mal(`${f.id}. ${f.titulo}: la librería lo trae desde ${f.presenteEn} y el parche sigue puesto`);
      problemas++;
    }
  }

  if (puestos.length) {
    for (const f of puestos) {
      linea(`    · ${f.id}. ${f.titulo}${f.presenteEn ? "" : "  (sin arreglar arriba: revisar cada subida)"}`);
    }
  }

  const ultima = ultimaPublicada();
  if (ultima) {
    const c = comparar(ultima, instalada);
    linea(`▸ Última versión considerada: ${ultima}`);
    if (c === null) {
      ojo("no se pudo comparar las versiones");
    } else if (c <= 0) {
      bien("estamos en la última");
    } else {
      const seRetiran = filas.filter((f) => f.presenteEn && comparar(ultima, f.presenteEn) >= 0 && !(comparar(instalada, f.presenteEn) >= 0));
      const quedan = filas.filter((f) => !f.presenteEn || comparar(ultima, f.presenteEn) < 0);
      linea(`  hay una versión más nueva (${ultima}); subir retiraría ${seRetiran.length} parche(s)`);
      for (const f of seRetiran) linea(`    · se retira: ${f.id}. ${f.titulo} (arriba desde ${f.presenteEn})`);
      for (const f of quedan) linea(`    · seguiría: ${f.id}. ${f.titulo}`);
      if (!seRetiran.length) ojo("subir no retira ningún parche: revisa el CHANGELOG antes de dar el salto");
      if (opciones.estricto) problemas++;
    }
  }

  if (!problemas) bien("coherente: ni parches de más ni deriva de versión");
  return problemas ? 1 : 0;
}

process.exit(main());
