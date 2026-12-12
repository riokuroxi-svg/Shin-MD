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
//  disk-guard.test.js — El presupuesto de disco, probado sin riesgo.
//
// Todo ocurre en directorios temporales. Los archivos grandes son sparse
// (ocupan 0 bytes reales y declaran 50 MB), así que el caso de 20 pistas
// no necesita un disco de 1 GB de verdad: se simula con `freeBytes`.
//
// Lo que esta suite garantiza:
//   · La denylist es inmutable y cubre código, configuración, sesión,
//     bases de datos, backups y .fix, a cualquier profundidad.
//   · El presupuesto del guardián manda sobre el tope heredado de 350 MB.
//   · Ningún escaneo borra, mueve o renombra un archivo medido.
//   · El journal es JSONL de campos fijos y sólo rota sus propios archivos.
// ═══════════════════════════════════════════════════════════════════

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  DEFAULT_BUDGETS,
  DENYLIST,
  createDiskGuard,
  estimateHoursToFull,
  isDenied,
} from "../src/services/disk-guard.js";

const MB = 1024 * 1024;
const DISCO_1GB = 1024 * MB;
const CAMPOS_JOURNAL = [
  "ts",
  "class",
  "bytes",
  "action",
  "reason",
  "legacyExceeded",
  "freeBytes",
  "projectedFullHours",
  "budgetBytes",
  "legacyMaxBytes",
];

const raices = [];
function raiz() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "shin-disk-guard-"));
  raices.push(dir);
  return dir;
}
process.on("exit", () => {
  for (const dir of raices) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {}
  }
});

/** Archivo sparse: declara `bytes` pero no ocupa ese espacio en el disco. */
function archivoDisco(file, bytes) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, "");
  fs.truncateSync(file, bytes);
}

/** Foto de tamaño y mtime para demostrar que un escaneo no toca nada. */
function foto(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  const walk = (actual) => {
    for (const entry of fs.readdirSync(actual, { withFileTypes: true })) {
      const full = path.join(actual, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) {
        const st = fs.statSync(full);
        out.push([path.relative(dir, full), st.size, st.mtimeMs]);
      }
    }
  };
  walk(dir);
  return out.sort((a, b) => a[0].localeCompare(b[0]));
}

function lineas(journal) {
  if (!fs.existsSync(journal)) return [];
  return fs
    .readFileSync(journal, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

test("la denylist es inmutable y cubre código, configuración, sesión, DB, backups y .fix", () => {
  assert.ok(Object.isFrozen(DENYLIST));
  assert.throws(() => DENYLIST.push("cache"), TypeError);

  const root = raiz();
  const denegadas = [
    "src/services/disk-guard.js",
    "boot/index.js",
    "index.js",
    ".env",
    ".env.example",
    "config/bot.json",
    "config.json",
    "data/shin.db",
    "database.sqlite",
    "Sessions/Owner/creds.json",
    "session/creds.json",
    ".wwebjs_auth/creds.json",
    ".fix",
    "backups/pre-actualizacion-20261212-000000",
    "node_modules/baileys/index.js",
    "media/audio-cover.jpg",
    "media/cache-ytdlp/.env",
    "cache/play-audio/.env",
  ];
  for (const rel of denegadas) {
    assert.equal(isDenied(path.join(root, rel), root), true, rel);
  }

  const permitidas = [
    "cache/play-audio/pista.mp3",
    "media/cache-ytdlp/video.mp4",
    "tmp/descarga.bin",
    "logs/shin-2026-12-12.log",
    "bin/.tmp/x.tmp",
  ];
  for (const rel of permitidas) {
    assert.equal(isDenied(path.join(root, rel), root), false, rel);
  }
});

test("el presupuesto del guardián manda sobre el tope heredado de 350 MB", () => {
  assert.equal(DEFAULT_BUDGETS["play-audio"].budgetBytes, 150 * MB);
  assert.equal(DEFAULT_BUDGETS["play-audio"].legacyMaxBytes, 350 * MB);
  assert.ok(
    DEFAULT_BUDGETS["play-audio"].budgetBytes < DEFAULT_BUDGETS["play-audio"].legacyMaxBytes
  );
  assert.ok(Object.isFrozen(DEFAULT_BUDGETS["play-audio"]));
  assert.equal(DEFAULT_BUDGETS.ytdlp.budgetBytes, 150 * MB);
  assert.equal(DEFAULT_BUDGETS.ytdlp.legacyMaxBytes, 250 * MB);
  assert.equal(DEFAULT_BUDGETS.tmp.budgetBytes, 75 * MB);
  assert.equal(DEFAULT_BUDGETS.logs.budgetBytes, 50 * MB);
});

test("ytdlp se mide como caché y avisa al superar su presupuesto", () => {
  const root = raiz();
  archivoDisco(path.join(root, "media", "cache-ytdlp", "video.mp4"), 200 * MB);
  const guard = createDiskGuard({
    root,
    journalPath: path.join(root, "data", "disk-guard.jsonl"),
    freeBytes: () => DISCO_1GB,
  });

  const entry = guard.scan().classes.find((c) => c.class === "ytdlp");
  assert.equal(entry.bytes, 200 * MB);
  assert.equal(entry.reason, "over_budget");
  assert.equal(entry.budgetBytes, 150 * MB);
  assert.equal(entry.legacyMaxBytes, 250 * MB);
  assert.equal(entry.legacyExceeded, false);
  assert.equal(entry.action, "observe");
});

test("el presupuesto global avisa al superar el 80% del disco", () => {
  const root = raiz();
  const guard = createDiskGuard({
    root,
    journalPath: path.join(root, "data", "disk-guard.jsonl"),
    freeBytes: () => 100 * MB,
    totalBytes: () => 1024 * MB,
  });

  const entry = guard.scan().classes.find((c) => c.class === "global");
  assert.equal(entry.bytes, 924 * MB);
  assert.equal(entry.budgetBytes, Math.floor(1024 * MB * 0.8));
  assert.equal(entry.reason, "over_budget");
  assert.equal(entry.action, "observe");
  assert.equal(entry.freeBytes, 100 * MB);
});

test("20 pistas de 50 MB en play-audio: 1 GB lógicos, over_budget y nada borrado", () => {
  const root = raiz();
  const dir = path.join(root, "cache", "play-audio");
  for (let i = 0; i < 20; i++) {
    archivoDisco(path.join(dir, `pista-${i}.mp3`), 50 * MB);
  }
  const antes = foto(dir);
  const journalPath = path.join(root, "data", "disk-guard.jsonl");
  // Disco de 1 GB con 960 MB ocupados: quedan 64 MB libres.
  const guard = createDiskGuard({ root, journalPath, freeBytes: () => 64 * MB });

  const entry = guard.scan().classes.find((c) => c.class === "play-audio");
  assert.equal(entry.bytes, 1000 * MB);
  assert.equal(entry.reason, "over_budget");
  assert.equal(entry.legacyExceeded, true);
  assert.equal(entry.action, "observe");
  assert.equal(entry.freeBytes, 64 * MB);
  assert.deepEqual(foto(dir), antes, "el escaneo no debe tocar los archivos");

  const linea = lineas(journalPath).find((l) => l.class === "play-audio");
  assert.equal(linea.bytes, 1000 * MB);
  assert.equal(linea.reason, "over_budget");
  assert.equal(linea.legacyExceeded, true);
  assert.equal(linea.budgetBytes, 150 * MB);
  assert.equal(linea.legacyMaxBytes, 350 * MB);
  assert.equal(linea.action, "observe");
});

test("caso B: 500 MB recientes en tmp se registran como over_budget y no se borran", () => {
  const root = raiz();
  const dir = path.join(root, "tmp");
  for (let i = 0; i < 10; i++) {
    archivoDisco(path.join(dir, `reciente-${i}.bin`), 50 * MB);
  }
  const antes = foto(dir);
  const guard = createDiskGuard({
    root,
    journalPath: path.join(root, "data", "disk-guard.jsonl"),
    freeBytes: () => 500 * MB,
  });

  const entry = guard.scan().classes.find((c) => c.class === "tmp");
  assert.equal(entry.bytes, 500 * MB);
  assert.equal(entry.reason, "over_budget");
  assert.equal(entry.legacyExceeded, false);
  assert.equal(entry.action, "observe");
  assert.deepEqual(foto(dir), antes, "el escaneo no debe tocar los temporales");
});

test("logs de 60 MB se registran como over_budget y siguen intactos", () => {
  const root = raiz();
  const dir = path.join(root, "logs");
  archivoDisco(path.join(dir, "shin-2026-12-12.log"), 60 * MB);
  const antes = foto(dir);
  const guard = createDiskGuard({
    root,
    journalPath: path.join(root, "data", "disk-guard.jsonl"),
    freeBytes: () => DISCO_1GB,
  });

  const entry = guard.scan().classes.find((c) => c.class === "logs");
  assert.equal(entry.bytes, 60 * MB);
  assert.equal(entry.reason, "over_budget");
  assert.equal(entry.budgetBytes, 50 * MB);
  assert.equal(entry.action, "observe");
  assert.deepEqual(foto(dir), antes);
});

test("el journal es JSONL de campos fijos y sólo rota sus propios archivos", () => {
  const root = raiz();
  const journalPath = path.join(root, "data", "disk-guard.jsonl");
  const guard = createDiskGuard({
    root,
    journalPath,
    journalMaxBytes: 300,
    journalKeep: 2,
    freeBytes: () => DISCO_1GB,
  });

  for (let i = 0; i < 8; i++) guard.scan();

  const actuales = lineas(journalPath);
  assert.ok(actuales.length >= 1);
  for (const linea of actuales) {
    assert.equal(linea.action, "observe");
    assert.deepEqual(Object.keys(linea).sort(), [...CAMPOS_JOURNAL].sort());
  }
  assert.ok(fs.existsSync(journalPath + ".1"), "debe existir la primera rotación");
  assert.ok(!fs.existsSync(journalPath + ".2"), "keep=2 no debe crear una segunda rotación");
});

test("el journal por defecto queda fuera de data/ y no infla el presupuesto de logs", () => {
  const root = raiz();
  archivoDisco(path.join(root, "logs", "shin-2026-12-12.log"), 10 * MB);
  const guard = createDiskGuard({ root, freeBytes: () => DISCO_1GB });

  const state = guard.scan();

  assert.ok(guard.journalPath.startsWith(path.join(root, "logs", "disk-guard")));
  assert.ok(!guard.journalPath.startsWith(path.join(root, "data")));
  assert.equal(
    state.classes.find((c) => c.class === "logs").bytes,
    10 * MB,
    "el journal y sus rotaciones no cuentan como logs del bot"
  );
});

test("estimateHoursToFull usa la mediana y no proyecta si el espacio no baja", () => {
  assert.equal(estimateHoursToFull([]), null);
  assert.equal(estimateHoursToFull([{ ts: 0, freeBytes: 1000 * MB }]), null);
  assert.equal(
    estimateHoursToFull([
      { ts: 0, freeBytes: 1000 * MB },
      { ts: 3_600_000, freeBytes: 900 * MB },
    ]),
    9
  );
  assert.equal(
    estimateHoursToFull([
      { ts: 0, freeBytes: 1000 * MB },
      { ts: 3_600_000, freeBytes: 900 * MB },
      { ts: 7_200_000, freeBytes: 800 * MB },
    ]),
    8
  );
  assert.equal(
    estimateHoursToFull([
      { ts: 0, freeBytes: 900 * MB },
      { ts: 3_600_000, freeBytes: 1000 * MB },
    ]),
    null
  );
  assert.equal(
    estimateHoursToFull([
      { ts: 0, freeBytes: 1000 * MB },
      { ts: 3_600_000, freeBytes: 1000 * MB },
    ]),
    null
  );
});

test("la configuración no puede desactivar la denylist ni medir una base de datos", () => {
  const root = raiz();
  archivoDisco(path.join(root, "data", "shin.db"), 10 * MB);
  const journalPath = path.join(root, "data", "disk-guard.jsonl");
  const guard = createDiskGuard({
    root,
    journalPath,
    classes: {
      data: { paths: [path.join(root, "data")], budgetBytes: 1 },
    },
    freeBytes: () => DISCO_1GB,
  });

  const entry = guard.scan().classes.find((c) => c.class === "data");
  assert.equal(entry.bytes, 0, "una ruta denegada no aporta bytes al presupuesto");
  assert.ok(entry.deniedBytes >= 10 * MB, "la base denegada debe quedar contada como tal");
  assert.equal(entry.reason, "ok");
});

test("no sigue enlaces simbólicos dentro de las carpetas medidas", () => {
  const root = raiz();
  const fuera = path.join(root, "fuera.bin");
  archivoDisco(fuera, 100 * MB);
  const dir = path.join(root, "cache", "play-audio");
  fs.mkdirSync(dir, { recursive: true });
  fs.symlinkSync(fuera, path.join(dir, "enlace.bin"));

  const guard = createDiskGuard({
    root,
    journalPath: path.join(root, "data", "disk-guard.jsonl"),
    freeBytes: () => DISCO_1GB,
  });
  const entry = guard.scan().classes.find((c) => c.class === "play-audio");
  assert.equal(entry.bytes, 0);
});

test("start() escanea por intervalo y stop() lo detiene", async () => {
  const root = raiz();
  const journalPath = path.join(root, "data", "disk-guard.jsonl");
  const guard = createDiskGuard({ root, journalPath, freeBytes: () => DISCO_1GB });

  guard.start({ intervalMs: 10 });
  await new Promise((resolve) => setTimeout(resolve, 45));
  guard.stop();

  const antes = lineas(journalPath).length;
  assert.ok(antes >= 6, `sólo se escribieron ${antes} entradas`);
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(lineas(journalPath).length, antes, "stop() debe detener los escaneos");
});
