/**
 * Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
 * Copyright (C) 2026 riokuroxi-svg
 * SPDX-License-Identifier: AGPL-3.0-only
 * Parte de Shin-MD. Mantener este header es obligatorio por AGPL.
 */
// ═══════════════════════════════════════════════════════════════════
//  avisos-baileys.mjs — ¿la versión instalada está por debajo de algún
//  aviso de seguridad publicado?
//
//  POR QUÉ NO SIRVE `npm audit` AQUÍ:
//  los avisos de Baileys y libsignal se publicaron como *avisos del
//  repositorio* (repository advisories), no en la base global de
//  asesorías de GitHub que consulta `npm audit`. El auditor no los ve y
//  devuelve verde aunque la versión sea vulnerable. Además, `baileys`
//  entra como alias (`npm:@whiskeysockets/baileys@x.y.z`) y `libsignal`
//  está forzado por `overrides`, así que el árbol resuelto no se parece
//  a lo que el auditor espera encontrar.
//
//  Lo que hace esto: lee `package-lock.json`, saca las versiones
//  RESUELTAS de baileys y libsignal y las compara contra la tabla de
//  avisos publicados (con su enlace). Sin red, sin dependencias: la
//  fuente de verdad es el lockfile, que es lo que se ejecuta.
//
//  Uso:
//    node security/avisos-baileys.mjs            informe legible
//    node security/avisos-baileys.mjs --json     para máquinas
//    node security/avisos-baileys.mjs --estricto sale != 0 si hay aviso abierto
// ═══════════════════════════════════════════════════════════════════

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const AVISOS_URL = (id) => `https://github.com/WhiskeySockets/Baileys/security/advisories/${id}`;

/**
 * Tabla de avisos. `rangos` son pares [operador, versión] unidos por AND;
 * varias entradas en `rangos` = OR. Se copian del campo "affected versions"
 * de cada aviso publicado.
 */
const AVISOS = [
  {
    id: "GHSA-xq6x-f65q-gm4j",
    gravedad: "alta",
    paquete: "baileys",
    que: "El handshake Noise acepta certificados de servidor que WhatsApp no firmó",
    rangos: [["<=", "7.0.1"]],
    parche: "7.0.2",
  },
  {
    id: "GHSA-mchp-4q3r-rw7m",
    gravedad: "alta",
    paquete: "baileys",
    que: "Los retry receipts pueden hacer que la cuenta reenvíe como propios mensajes recibidos",
    rangos: [["<=", "7.0.1"]],
    parche: "7.0.2",
  },
  {
    id: "GHSA-mpch-h3qj-2v56",
    gravedad: "alta",
    paquete: "baileys",
    que: "Caída remota del proceso desde descargas multimedia y stanzas malformadas",
    rangos: [["<=", "7.0.1"]],
    parche: "7.0.2",
  },
  {
    id: "GHSA-j837-5w38-8ccf",
    gravedad: "media",
    paquete: "baileys",
    que: "La multimedia se descarga del host que elige el remitente y no se comprueba el MAC",
    rangos: [["<=", "7.0.1"]],
    parche: "7.0.2",
  },
  {
    id: "GHSA-cwvh-p3gm-x27q",
    gravedad: "media",
    paquete: "baileys",
    que: "SSRF en las vistas previas de enlaces hacia direcciones privadas o locales",
    rangos: [["<=", "7.0.1"]],
    parche: "7.0.2",
  },
  {
    id: "GHSA-6v5f-rv4q-qmqr",
    gravedad: "baja",
    paquete: "baileys",
    que: "Un id de sender key puede escribir fuera de la carpeta de sesión en Windows",
    rangos: [["<=", "7.0.1"]],
    parche: "7.0.2",
  },
  {
    id: "GHSA-qvv5-jq5g-4cgg",
    gravedad: "crítica",
    paquete: "baileys",
    que: "protocolMessage malicioso: messages.upsert falsos, app state y historial falseados",
    rangos: [
      ["<", "6.7.22"],
      [">=", "7.0.0-rc.1", "<", "7.0.0-rc12"],
    ],
    parche: "6.7.22 / 7.0.0-rc12",
  },
  {
    id: "GHSA-gr39-hf76-ppfv",
    gravedad: "crítica (9.3)",
    paquete: "baileys",
    que: "Envenenamiento del mapeo LID→PN sin autenticar con una oferta de llamada falsa",
    rangos: [[">=", "7.1.1", "<", "7.2.2"]],
    parche: "7.2.2",
  },
  // ── Publicados con la 7.3.1 (25-dic-2026) ────────────────────────────
  // Afectan a todas las versiones <= 7.3.0, es decir a la que corríamos.
  // Dos de ellos importan más de lo que parece: uno reenviaba mensajes a
  // quien no era destinatario, y otro escribía claves multimedia y secretos
  // de sincronización en el registro. Si hay registros guardados de antes,
  // hay que tratarlos como privados.
  {
    id: "GHSA-x2pr-g2wh-m7pq",
    gravedad: "media",
    paquete: "baileys",
    que: "Un mensaje podía reenviarse a alguien que no era destinatario",
    rangos: [["<=", "7.3.0"]],
    parche: "7.3.1",
  },
  {
    id: "GHSA-pp2h-42hr-fw78",
    gravedad: "media",
    paquete: "baileys",
    que: "El registro podía contener la clave multimedia del historial y secretos de sincronización de la cuenta",
    rangos: [["<=", "7.3.0"]],
    parche: "7.3.1",
  },
  {
    id: "GHSA-9xf3-r85r-v86j",
    gravedad: "media",
    paquete: "baileys",
    que: "Sin límite de tamaño al descomprimir el historial descargado",
    rangos: [["<=", "7.3.0"]],
    parche: "7.3.1",
  },
  {
    id: "GHSA-mxpf-29q3-gxf6",
    gravedad: "media",
    paquete: "baileys",
    que: "Sin límite de tamaño al descomprimir el historial que llega en una notificación",
    rangos: [["<=", "7.3.0"]],
    parche: "7.3.1",
  },
  {
    id: "GHSA-7jgx-6q7c-cxq7",
    gravedad: "baja",
    paquete: "baileys",
    que: "Un vídeo manipulado podía hacer que ffmpeg leyera otro archivo del disco",
    rangos: [["<=", "7.3.0"]],
    parche: "7.3.1",
  },
  {
    id: "GHSA-jh5r-fcvq-7393",
    gravedad: "baja",
    paquete: "baileys",
    que: "El historial compartido de un grupo podía confundir un número con un LID de los mismos dígitos",
    rangos: [["<=", "7.3.0"]],
    parche: "7.3.1",
  },
  {
    id: "GHSA-26m9-5cgg-jg63",
    gravedad: "alta",
    paquete: "libsignal",
    que: "Material de llaves de sesión impreso por stdout al abrir y cerrar sesiones",
    rangos: [["<=", "6.0.0"]],
    parche: "6.0.1",
  },
];

// ── semver mínimo (con precedencia de prerelease, que es donde se esconden
//    las versiones rc: 7.0.0-rc14 < 7.0.0 < 7.0.2) ─────────────────────
function parse(v) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+.*)?$/.exec(String(v).trim());
  if (!m) return null;
  return { mayor: +m[1], menor: +m[2], parche: +m[3], pre: m[4] ? m[4].split(".") : [] };
}

function cmpPre(a, b) {
  // Sin prerelease > con prerelease.
  if (a.length === 0 && b.length === 0) return 0;
  if (a.length === 0) return 1;
  if (b.length === 0) return -1;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i];
    const y = b[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    const nx = /^\d+$/.test(x);
    const ny = /^\d+$/.test(y);
    if (nx && ny) {
      if (+x !== +y) return +x < +y ? -1 : 1;
    } else if (nx !== ny) {
      return nx ? -1 : 1; // numérico < alfabético
    } else if (x !== y) {
      return x < y ? -1 : 1;
    }
  }
  return 0;
}

export function comparar(a, b) {
  const x = parse(a);
  const y = parse(b);
  if (!x || !y) throw new Error(`versión no válida: ${a} / ${b}`);
  if (x.mayor !== y.mayor) return x.mayor < y.mayor ? -1 : 1;
  if (x.menor !== y.menor) return x.menor < y.menor ? -1 : 1;
  if (x.parche !== y.parche) return x.parche < y.parche ? -1 : 1;
  return cmpPre(x.pre, y.pre);
}

const OPERADORES = {
  "<": (c) => c < 0,
  "<=": (c) => c <= 0,
  ">": (c) => c > 0,
  ">=": (c) => c >= 0,
  "=": (c) => c === 0,
};

function dentroDeRango(version, condiciones) {
  for (let i = 0; i < condiciones.length; i += 2) {
    const op = condiciones[i];
    const limite = condiciones[i + 1];
    if (!OPERADORES[op](comparar(version, limite))) return false;
  }
  return true;
}

function afecta(aviso, version) {
  return aviso.rangos.some((rango) => dentroDeRango(version, rango));
}

export function versionesResueltas(raiz = RAIZ) {
  const lock = JSON.parse(fs.readFileSync(path.join(raiz, "package-lock.json"), "utf8"));
  const paquetes = lock.packages || {};
  const salida = {};
  for (const [ruta, datos] of Object.entries(paquetes)) {
    // La copia que se ejecuta es la de primer nivel; las anidadas las trae
    // cada dependencia y se informan aparte si aparecen.
    if (ruta === "node_modules/baileys") salida.baileys = datos.version;
    if (ruta === "node_modules/libsignal") salida.libsignal = datos.version;
  }
  const anidadas = Object.entries(paquetes)
    .filter(([ruta]) => /\/node_modules\/(baileys|libsignal)$/.test(ruta))
    .map(([ruta, datos]) => ({ ruta, version: datos.version }));
  return { salida, anidadas };
}

export function auditar(raiz = RAIZ) {
  const { salida, anidadas } = versionesResueltas(raiz);
  const filas = AVISOS.map((aviso) => {
    const version = salida[aviso.paquete];
    const aplica = Boolean(version) && afecta(aviso, version);
    // El aviso puede no aplicar por dos motivos distintos: porque la versión
    // ya lleva el parche, o porque es anterior al rango vulnerable (le pasa a
    // 7.0.2 con el aviso de 7.1.1). Decirlo mal confunde y hace desconfiar.
    const minima = aviso.rangos
      .flatMap((r) => r.filter((x) => parse(x)))
      .sort(comparar)[0];
    const anteriorAlRango = Boolean(version) && Boolean(minima) && comparar(version, minima) < 0;
    return {
      ...aviso,
      version: version ?? "(no instalada)",
      estado: aplica ? "ABIERTO" : anteriorAlRango ? "no aplica" : "cerrado",
      minima,
      url: AVISOS_URL(aviso.id),
    };
  });
  return { versiones: salida, filas, anidadas };
}

function principal(argv) {
  const { versiones, filas, anidadas } = auditar();
  const abiertos = filas.filter((f) => f.estado === "ABIERTO");

  if (argv.includes("--json")) {
    console.log(JSON.stringify({ versiones, abiertos: abiertos.length, filas, anidadas }, null, 2));
    if (argv.includes("--estricto") && abiertos.length > 0) process.exit(1);
    return;
  }

  console.log("Versiones resueltas en package-lock.json:");
  for (const [paquete, version] of Object.entries(versiones)) console.log(`  ${paquete} ${version}`);
  if (anidadas.length) {
    console.log("Copias anidadas (se ejecutan si una dependencia las importa):");
    for (const { ruta, version } of anidadas) console.log(`  ${ruta} ${version}`);
  }
  console.log("");
  for (const fila of filas) {
    const marca = fila.estado === "ABIERTO" ? "✕" : "✓";
    console.log(`${marca} ${fila.id} [${fila.gravedad}] ${fila.paquete} ${fila.version}`);
    console.log(`    ${fila.que}`);
    if (fila.estado === "ABIERTO") console.log(`    SIN PARCHE: hace falta >= ${fila.parche}`);
    else if (fila.estado === "no aplica") console.log(`    no aplica: la versión vulnerable arranca en ${fila.minima}`);
    else console.log(`    cubierto (parche en ${fila.parche})`);
  }
  console.log("");
  console.log(abiertos.length === 0 ? "Sin avisos abiertos." : `${abiertos.length} aviso(s) abierto(s).`);
  if (argv.includes("--estricto") && abiertos.length > 0) process.exit(1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  principal(process.argv.slice(2));
}
