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
//  disk-guard.js — Presupuesto de disco en modo shadow.
//
//  Este guardián OBSERVA y registra. No borra, no mueve ni renombra nada
//  del bot: la única rotación que hace es la de su propio journal. La
//  idea es medir primero con datos reales y decidir después si se activa
//  una limpieza real.
//
//  Reglas fijas:
//   · action siempre es "observe".
//   · El presupuesto por clase manda sobre los topes heredados (por
//     ejemplo, los 350 MB de play-fuentes.js). Si el código trae un tope
//     más alto, el guardián registra el conflicto en el journal.
//   · La denylist es inmutable: código, configuración, sesiones, bases,
//     backups y .fix nunca se tocan.
//   · El journal es JSONL con campos fijos y rotación por tamaño.
// ═══════════════════════════════════════════════════════════════════

import fs from "node:fs";
import path from "node:path";
import log from "#logger";

const MB = 1024 * 1024;

/**
 * Presupuestos por clase. El de play-audio es menor que el tope heredado
 * de 350 MB porque en un host de 1 GB ese tope deja demasiado poco margen.
 */
export const DEFAULT_BUDGETS = Object.freeze({
  "play-audio": Object.freeze({ budgetBytes: 150 * MB, legacyMaxBytes: 350 * MB }),
  ytdlp: Object.freeze({ budgetBytes: 150 * MB, legacyMaxBytes: 250 * MB }),
  tmp: Object.freeze({ budgetBytes: 75 * MB, legacyMaxBytes: null }),
  logs: Object.freeze({ budgetBytes: 50 * MB, legacyMaxBytes: null }),
});

/**
 * Rutas que el guardián nunca debe tocar. Es una lista cerrada a propósito:
 * la configuración no puede quitar protecciones, sólo el código puede
 * cambiar esta lista.
 */
export const DENYLIST = Object.freeze([
  "src",
  "cmds",
  "config",
  "boot",
  "scripts",
  "tools",
  "test",
  "docs",
  "lib",
  "core",
  "commands",
  "patches",
  "security",
  "architecture",
  "releases",
  "development-history",
  "evidence",
  "node_modules",
  "media",
  "Sessions",
  "session",
  ".wwebjs_auth",
  "data",
  "backups",
  ".fix",
  ".git",
  ".github",
]);

const DENYLIST_FILES = new Set([
  ".env",
  ".env.example",
  ".editorconfig",
  ".nvmrc",
  ".prettierrc.json",
  ".prettierignore",
  ".gitignore",
  "package.json",
  "package-lock.json",
  "npm-shrinkwrap.json",
  "yarn.lock",
  "pnpm-lock.yaml",
  "index.js",
  "index.mjs",
  "index.cjs",
  "settings.json",
  "config.json",
  "config.yaml",
  "config.yml",
  "install.sh",
  "shin.sh",
  "README.md",
  "LICENSE",
  "NOTICE",
  "SHA256SUMS",
  "tsconfig.json",
  "eslint.config.js",
]);

/** Extensiones de base de datos: donde estén, no se tocan. */
const DENIED_EXTENSIONS = new Set([".db", ".db-wal", ".db-shm", ".sqlite", ".sqlite3"]);

/**
 * Clases que vigila el guardián. Las rutas son hijas directas de la raíz
 * del bot para que no haya ambigüedad sobre qué se está midiendo.
 */
export function defaultClasses(root = process.cwd()) {
  return {
    "play-audio": {
      paths: [path.join(root, "cache", "play-audio")],
      ...DEFAULT_BUDGETS["play-audio"],
    },
    ytdlp: {
      paths: [path.join(root, "media", "cache-ytdlp")],
      ...DEFAULT_BUDGETS.ytdlp,
    },
    tmp: {
      paths: [path.join(root, "tmp"), path.join(root, "temp"), path.join(root, "bin", ".tmp")],
      ...DEFAULT_BUDGETS["tmp"],
    },
    logs: {
      paths: [path.join(root, "logs")],
      ...DEFAULT_BUDGETS["logs"],
    },
  };
}

/**
 * ¿Esta ruta está protegida por la denylist?
 * @param {string} filePath
 * @param {string} root
 * @returns {boolean}
 */
export function isDenied(filePath, root = process.cwd()) {
  const abs = path.resolve(filePath);
  const rel = path.relative(path.resolve(root), abs);
  if (!rel || rel === ".." || rel.startsWith(".." + path.sep)) return true;
  const parts = rel.split(path.sep).filter(Boolean);
  // `media/` contiene assets del bot, pero `media/cache-ytdlp` es una
  // caché que el guardián sí mide. La excepción es sólo esa ruta: el
  // resto de `media/` sigue protegido, y los archivos prohibidos que
  // estén dentro de la caché (.env, .db, etc.) también se deniegan.
  const ytdlpCache = path.join(path.resolve(root), "media", "cache-ytdlp");
  const enCacheYtdlp = abs === ytdlpCache || abs.startsWith(ytdlpCache + path.sep);
  // Cualquier tramo denegado protege todo lo que cuelga de él, a cualquier
  // profundidad: un `.env` o un `data/` dentro de una carpeta de caché no
  // deja de ser configuración o base de datos por estar más abajo.
  if (!enCacheYtdlp && parts.some((part) => DENYLIST.includes(part))) return true;
  const name = parts[parts.length - 1];
  return DENYLIST_FILES.has(name) || DENIED_EXTENSIONS.has(path.extname(name).toLowerCase());
}

/**
 * Suma el tamaño de un directorio sin seguir enlaces simbólicos y sin
 * contar lo que está en la denylist. Sólo lee: no cambia mtimes ni permisos.
 */
function dirSize(dir, root, skipFile = null) {
  let bytes = 0;
  let files = 0;
  let deniedBytes = 0;
  let deniedFiles = 0;

  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return { bytes, files, deniedBytes, deniedFiles };
  }

  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isSymbolicLink()) continue;
    if (skipFile?.(full) || isDenied(full, root)) {
      try {
        const st = fs.statSync(full);
        if (st.isFile()) {
          deniedBytes += st.size;
          deniedFiles++;
        }
      } catch {}
      continue;
    }
    if (entry.isDirectory()) {
      const sub = dirSize(full, root, skipFile);
      bytes += sub.bytes;
      files += sub.files;
      deniedBytes += sub.deniedBytes;
      deniedFiles += sub.deniedFiles;
    } else if (entry.isFile()) {
      try {
        bytes += fs.statSync(full).size;
        files++;
      } catch {}
    }
  }
  return { bytes, files, deniedBytes, deniedFiles };
}

function statfsBytes(root) {
  try {
    const st = fs.statfsSync(root);
    const bsize = Number(st.bsize);
    return {
      freeBytes: Number(st.bavail) * bsize,
      totalBytes: Number(st.blocks) * bsize,
    };
  } catch {
    return { freeBytes: null, totalBytes: null };
  }
}

/**
 * Estima las horas hasta llenar el disco con la mediana de las pendientes
 * entre muestras consecutivas. La mediana evita que una muestra aislada
 * (una limpieza o una descarga grande) se convierta en una proyección
 * alarmista. Si el espacio libre no baja, devuelve null.
 *
 * @param {{ts:number, freeBytes:number}[]} samples
 * @returns {number|null}
 */
export function estimateHoursToFull(samples) {
  if (!Array.isArray(samples) || samples.length < 2) return null;
  const slopes = [];
  for (let i = 1; i < samples.length; i++) {
    const hours = (samples[i].ts - samples[i - 1].ts) / 3_600_000;
    if (!(hours > 0)) continue;
    const lost = samples[i - 1].freeBytes - samples[i].freeBytes;
    if (!Number.isFinite(lost)) continue;
    slopes.push(lost / hours);
  }
  if (!slopes.length) return null;
  slopes.sort((a, b) => a - b);
  const mid = Math.floor(slopes.length / 2);
  const median = slopes.length % 2 ? slopes[mid] : (slopes[mid - 1] + slopes[mid]) / 2;
  if (!(median > 0)) return null;
  const free = samples[samples.length - 1].freeBytes;
  if (!(free >= 0)) return null;
  return Math.round((free / median) * 100) / 100;
}

/**
 * Journal JSONL con tamaño acotado. La rotación sólo afecta a los archivos
 * del propio journal; nunca toca datos del bot.
 */
class Journal {
  constructor(filePath, { maxBytes = 1 * MB, keep = 3 } = {}) {
    this.filePath = filePath;
    this.maxBytes = maxBytes;
    this.keep = Math.max(2, keep);
    this.broken = false;
  }

  write(entry) {
    if (this.broken) return;
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      const line = JSON.stringify(entry) + "\n";
      this.#rotate(line.length);
      fs.appendFileSync(this.filePath, line);
    } catch (err) {
      this.broken = true;
      log.warn("DiskGuard journal: " + (err.message || err));
    }
  }

  #rotate(incomingBytes) {
    let st;
    try {
      st = fs.statSync(this.filePath);
    } catch {
      return;
    }
    if (st.size + incomingBytes <= this.maxBytes) return;

    for (let i = this.keep - 1; i >= 1; i--) {
      const from = `${this.filePath}.${i}`;
      const to = `${this.filePath}.${i + 1}`;
      if (!fs.existsSync(from)) continue;
      if (i + 1 >= this.keep) fs.unlinkSync(from);
      else fs.renameSync(from, to);
    }
    fs.renameSync(this.filePath, `${this.filePath}.1`);
  }
}

/**
 * Crea el guardián. En esta versión sólo existe el modo shadow.
 *
 * @param {object} [options]
 * @param {string} [options.root] raíz del bot
 * @param {Record<string, {paths:string[], budgetBytes:number, legacyMaxBytes?:number|null}>} [options.classes]
 * @param {string} [options.journalPath]
 * @param {number} [options.journalMaxBytes]
 * @param {number} [options.journalKeep]
 * @param {() => number} [options.now]
 */
export function createDiskGuard(options = {}) {
  const root = path.resolve(options.root || process.cwd());
  const classes = options.classes || defaultClasses(root);
  // El journal vive fuera de data/ para que respaldar_datos() no lo copie
  // dentro de cada respaldo, y en su propia carpeta para que el presupuesto
  // de logs no cuente sus rotaciones.
  const journalPath = options.journalPath || path.join(root, "logs", "disk-guard", "journal.jsonl");
  const journalBase = path.resolve(journalPath);
  const isJournalFile = (full) => full === journalBase || full.startsWith(journalBase + ".");
  const journal = new Journal(journalPath, {
    maxBytes: options.journalMaxBytes,
    keep: options.journalKeep,
  });
  const now = options.now || Date.now;
  const readStatfs = options.statfs || (() => statfsBytes(root));
  const readFreeBytes = options.freeBytes || (() => readStatfs().freeBytes);
  // Si una prueba simula sólo el espacio libre, el total se deja en null
  // para que el presupuesto global no mezcle valores reales y simulados.
  const readTotalBytes =
    options.totalBytes || (options.freeBytes ? () => null : () => readStatfs().totalBytes);
  const samples = [];
  let last = null;
  let timer = null;

  function scan() {
    const tsMs = now();
    const ts = new Date(tsMs).toISOString();
    const free = readFreeBytes();
    const total = readTotalBytes();
    if (free !== null) {
      samples.push({ ts: tsMs, freeBytes: free });
      while (samples.length > 12) samples.shift();
    }
    const projectedFullHours = estimateHoursToFull(samples);
    const entries = [];

    for (const [name, config] of Object.entries(classes)) {
      let bytes = 0;
      let files = 0;
      let deniedBytes = 0;
      let deniedFiles = 0;
      const paths = Array.isArray(config.paths) ? config.paths : [config.paths];
      for (const dir of paths) {
        const size = dirSize(path.resolve(dir), root, isJournalFile);
        bytes += size.bytes;
        files += size.files;
        deniedBytes += size.deniedBytes;
        deniedFiles += size.deniedFiles;
      }

      const budgetBytes = config.budgetBytes ?? 0;
      const legacyMaxBytes = config.legacyMaxBytes ?? null;
      // El presupuesto del guardián es la única fuente de verdad. El tope
      // heredado (por ejemplo, los 350 MB de play-fuentes.js) se conserva
      // como referencia histórica y se registra aparte si también se pasa.
      const overBudget = bytes > budgetBytes;
      const legacyExceeded = legacyMaxBytes !== null && bytes > legacyMaxBytes;
      const reason = overBudget ? "over_budget" : "ok";

      const entry = {
        ts,
        class: name,
        bytes,
        action: "observe",
        reason,
        legacyExceeded,
        freeBytes: free,
        projectedFullHours,
        budgetBytes,
        legacyMaxBytes,
      };
      journal.write(entry);
      entries.push({ ...entry, files, deniedBytes, deniedFiles });
    }

    // Presupuesto global: el 80% del disco es el techo que no debe superar
    // la suma de todo lo que el bot escribe. `bytes` aquí es el espacio
    // usado, no el de una clase, y `budgetBytes` es el 80% del total.
    const globalBudgetBytes = total !== null ? Math.floor(total * 0.8) : null;
    const globalUsedBytes = total !== null && free !== null ? total - free : null;
    const globalOverBudget =
      globalUsedBytes !== null && globalBudgetBytes !== null && globalUsedBytes > globalBudgetBytes;
    const globalEntry = {
      ts,
      class: "global",
      bytes: globalUsedBytes,
      action: "observe",
      reason: globalOverBudget ? "over_budget" : "ok",
      legacyExceeded: false,
      freeBytes: free,
      projectedFullHours,
      budgetBytes: globalBudgetBytes,
      legacyMaxBytes: null,
    };
    journal.write(globalEntry);
    entries.push({ ...globalEntry, files: 0, deniedBytes: 0, deniedFiles: 0 });

    last = { ts, root, freeBytes: free, totalBytes: total, projectedFullHours, classes: entries };
    return last;
  }

  function start({ intervalMs = 5 * 60 * 1000 } = {}) {
    if (timer) return;
    const ms = Number(intervalMs);
    const safeIntervalMs = Number.isFinite(ms) && ms > 0 ? ms : 5 * 60 * 1000;
    try {
      scan();
    } catch (err) {
      journal.write({
        ts: new Date(now()).toISOString(),
        class: "guard",
        bytes: 0,
        action: "observe",
        reason: "scan_error",
        legacyExceeded: false,
        freeBytes: null,
        projectedFullHours: null,
        budgetBytes: 0,
        legacyMaxBytes: null,
      });
      log.warn("DiskGuard scan: " + (err.message || err));
    }
    timer = setInterval(() => {
      try {
        scan();
      } catch (err) {
        journal.write({
          ts: new Date(now()).toISOString(),
          class: "guard",
          bytes: 0,
          action: "observe",
          reason: "scan_error",
          legacyExceeded: false,
          freeBytes: null,
          projectedFullHours: null,
          budgetBytes: 0,
          legacyMaxBytes: null,
        });
        log.warn("DiskGuard scan: " + (err.message || err));
      }
    }, safeIntervalMs);
    timer.unref?.();
  }

  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
  }

  return {
    scan,
    start,
    stop,
    state: () => last,
    journalPath,
    classes,
  };
}

export default createDiskGuard;
