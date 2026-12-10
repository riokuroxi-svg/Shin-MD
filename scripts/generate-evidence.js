/**

· Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
· Copyright (C) 2026 riokuroxi-svg
· SPDX-License-Identifier: AGPL-3.0-only
·
· Este archivo está protegido. El uso de IA, traducción, refactorización o
· reescritura de código NO exime de las obligaciones de la licencia AGPL-3.0.
· Ver archivo NOTICE para más detalles.
  */

// generate-evidence.js — Genera la evidencia criptográfica del repositorio:
//   1. evidence/GIT_LOG.txt  → últimas 50 entradas de git log
//   2. evidence/SHA256SUMS   → hash SHA-256 de los archivos clave, con
//                              marca de tiempo UTC al inicio del archivo
//
// Uso: node scripts/generate-evidence.js
//
// Nota sobre rutas: el plan define src/index.js y lib/libid.js; en la
// estructura real de Shin-MD esos archivos son index.js (entry point en la
// raíz) y src/lib/lid.js. Se conserva la ruta planificada si llegara a
// existir, y si no se usa su equivalente real documentado.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EVIDENCE_DIR = path.join(ROOT, 'evidence');

// [ruta del plan, ruta real de respaldo]
const TARGET_FILES = [
  ['package.json', 'package.json'],
  ['NOTICE', 'NOTICE'],
  ['src/index.js', 'index.js'],
  ['lib/libid.js', 'src/lib/lid.js']
];

function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function main() {
  fs.mkdirSync(EVIDENCE_DIR, { recursive: true });

  // 1) Historial de commits
  execSync('git log -n 50 > evidence/GIT_LOG.txt', { cwd: ROOT, shell: true });

  // 2) Hashes SHA-256 (ruta del plan si existe; si no, equivalente real)
  const lines = [];
  for (const [planned, fallback] of TARGET_FILES) {
    const rel = fs.existsSync(path.join(ROOT, planned)) ? planned : fallback;
    const abs = path.join(ROOT, rel);
    if (!fs.existsSync(abs)) {
      throw new Error(`Archivo de evidencia no encontrado: ${rel}`);
    }
    lines.push(`${sha256(abs)}  ${rel}`);
  }

  const stamp = new Date().toISOString();
  const header = `# Generado: ${stamp} (UTC)\n`;
  fs.writeFileSync(path.join(EVIDENCE_DIR, 'SHA256SUMS'), header + lines.join('\n') + '\n');

  console.log('✅ Evidencia generada correctamente en evidence/SHA256SUMS');
}

main();
