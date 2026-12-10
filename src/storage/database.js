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
//  database.js — Capa SQLite con migraciones versionadas
//  Usa node:sqlite (Node >= 22.5.0). Singleton con export por defecto.
// ═══════════════════════════════════════════════════════════════════

import { DatabaseSync, importJsonFallback } from "./sqlite-compat.js";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "node:url";
import { MIGRATIONS } from "#migrations";
import log from "#logger";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function createDatabase(dbPath) {
  // SHIN_DB_PATH permite usar otra base (una copia, o una carpeta temporal
  // en las pruebas) sin tocar la del bot. Sin esta variable, todo igual
  // que siempre: data/shin.db.
  const resolved = dbPath || process.env.SHIN_DB_PATH || path.join(__dirname, "../../data", "shin.db");
  fs.mkdirSync(path.dirname(resolved), { recursive: true });

  let db;
  try {
    db = new DatabaseSync(resolved);
  } catch (err) {
    log.error("Database init failed: " + (err.message || err));
    throw err;
  }

  // B5.1: la DB guarda economía/perfil/settings de los usuarios — 600.
  try { fs.chmodSync(resolved, 0o600); } catch {}

  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA synchronous = NORMAL;");
  // Complemento de B1.3: el checkpoint del commit a68059b solo cubre
  // auth.js. La DB principal (usuarios, economía, settings) también usa
  // WAL: consolidarla al abrir evita arrastrar un WAL huérfano tras un
  // apagón que deje los datos "invisibles" aunque estén escritos.
  try { db.exec("PRAGMA wal_checkpoint(TRUNCATE);"); } catch {}

  // Tabla de migraciones
  db.exec(`
    CREATE TABLE IF NOT EXISTS migrations (
      version  INTEGER PRIMARY KEY,
      name     TEXT NOT NULL,
      applied_at INTEGER NOT NULL
    );
  `);

  function migrate() {
    const applied = new Set(
      db.prepare("SELECT version FROM migrations").all().map(r => r.version)
    );
    // Las migraciones se resumen en una línea al terminar. Antes cada una
    // soltaba dos («Migrating…» / «applied»): seis líneas de ruido en el
    // arranque por algo que el dueño no tiene que leer. Si una falla, sí
    // se dice cuál y por qué.
    const nuevas = [];
    for (const m of MIGRATIONS) {
      if (applied.has(m.version)) continue;
      try {
        m.up(db);
        db.prepare("INSERT INTO migrations (version, name, applied_at) VALUES (?, ?, ?)")
          .run(m.version, m.name, Date.now());
        nuevas.push(m.version);
      } catch (err) {
        log.error("Migración v" + m.version + " (" + m.name + ") falló: " + (err.message || err));
        throw err;
      }
    }
    if (nuevas.length) {
      const ultima = nuevas[nuevas.length - 1];
      log.success("Base de datos al día: " + (nuevas.length === 1 ? "1 migración nueva" : nuevas.length + " migraciones nuevas") + " (v" + ultima + ")");
    }
  }

  migrate();

  // Si antes se usó el respaldo JSON (shin.db.json) y ahora hay SQLite real,
  // se copian esos datos una sola vez (solo a tablas vacías).
  try {
    const n = importJsonFallback(db, resolved + ".json");
    if (n > 0) log.info("Datos recuperados del respaldo JSON: " + n + " filas");
  } catch (err) {
    log.warn("No se pudo leer el respaldo JSON de la base: " + (err.message || err));
  }

  // Helpers de settings
  const settings = {
    get(key) {
      const r = db.prepare("SELECT value FROM settings WHERE key = ?").get(key);
      if (!r) return null;
      try { return JSON.parse(r.value); } catch { return r.value; }
    },
    set(key, value) {
      db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)")
        .run(key, JSON.stringify(value));
    },
    del(key) {
      db.prepare("DELETE FROM settings WHERE key = ?").run(key);
    },
    all() {
      return db.prepare("SELECT key, value FROM settings").all()
        .map(r => {
          let v = r.value;
          try { v = JSON.parse(v); } catch {}
          return { key: r.key, value: v };
        });
    },
  };

  function close() {
    try { db.close(); } catch {}
    log.gray("Database closed");
  }

  return { db, migrate, settings, close };
}

let defaultDb = null;
export function getDatabase() {
  if (!defaultDb) defaultDb = createDatabase();
  return defaultDb;
}

export default { createDatabase, getDatabase };
