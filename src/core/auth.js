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
//  auth.js — Auth state de Baileys persistido en SQLite
//  WAL mode + synchronous=NORMAL + busy_timeout para evitar locks
//  durante el pairing (como Ginko-MD)
// ═══════════════════════════════════════════════════════════════════

import { DatabaseSync, importJsonFallback } from "../storage/sqlite-compat.js";
import { initAuthCreds, BufferJSON } from "baileys";
import fs from "fs";
import path from "path";
import log from "#logger";

export async function useSQLiteAuthState(sessionDir) {
  fs.mkdirSync(sessionDir, { recursive: true });
  const dbPath = path.join(sessionDir, "auth.db");

  let db;
  try {
    db = new DatabaseSync(dbPath);
  } catch (err) {
    log.error("SQLite auth failed: " + (err.message || err));
    throw err;
  }

  // B5.1: auth.db guarda las credenciales de la sesión — solo el dueño del
  // proceso debe poder leerla. try/catch: en Windows chmod no aplica igual.
  try { fs.chmodSync(dbPath, 0o600); } catch {}

  // ── PRAGMAs estilo Ginko-MD: evitan locks durante pairing ──
  db.exec("PRAGMA journal_mode = WAL");
  db.exec("PRAGMA synchronous = NORMAL");
  db.exec("PRAGMA busy_timeout = 5000");

  // B1.3: checkpoint WAL al abrir. Tras un corte brusco (batería, kill)
  // puede quedar un -wal huérfano; el checkpoint lo pliega a la DB
  // principal para que creds/keys se lean siempre completos y frescos.
  try { db.exec("PRAGMA wal_checkpoint(TRUNCATE)"); } catch {}

  db.exec(`
    CREATE TABLE IF NOT EXISTS creds (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      data TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS signal_keys (
      category TEXT NOT NULL,
      id TEXT NOT NULL,
      data TEXT NOT NULL,
      PRIMARY KEY (category, id)
    );
    CREATE INDEX IF NOT EXISTS idx_signal_cat ON signal_keys(category);
  `);

  // Si la sesión vivía en el respaldo JSON (auth.db.json) y ahora hay
  // SQLite real, se copia una sola vez para no tener que vincular de nuevo.
  try {
    const n = importJsonFallback(db, dbPath + ".json");
    if (n > 0) log.info("Sesión recuperada del respaldo JSON: " + n + " filas");
  } catch (err) {
    log.warn("No se pudo leer el respaldo JSON de la sesión: " + (err.message || err));
  }

  const credsRow = db.prepare("SELECT data FROM creds WHERE id = 1").get();
  const creds = credsRow ? JSON.parse(credsRow.data, BufferJSON.reviver) : initAuthCreds();

  function parseEntry(category, id, raw) {
    try {
      let value = JSON.parse(raw.toString(), BufferJSON.reviver);
      if (category === "app-state-sync-key" && value?.keyData) {
        value = { keyData: Buffer.from(value.keyData, "base64") };
      }
      return value;
    } catch {
      return null;
    }
  }

  // Statement preparado UNA sola vez (antes se creaba dentro del loop).
  const stmtGet = db.prepare("SELECT data FROM signal_keys WHERE category = ? AND id = ?");
  const stmtSet = db.prepare("INSERT OR REPLACE INTO signal_keys (category, id, data) VALUES (?, ?, ?)");
  const stmtRemove = db.prepare("DELETE FROM signal_keys WHERE category = ? AND id = ?");

  const keys = {
    async get(type, ids) {
      const out = {};
      for (const id of ids) {
        const row = stmtGet.get(type, id);
        if (row) {
          const parsed = parseEntry(type, id, row.data);
          if (parsed) out[id] = parsed;
        }
      }
      return out;
    },
    async set(data) {
      for (const category in data) {
        for (const id in data[category]) {
          const value = data[category][id];
          try {
            stmtSet.run(category, id, JSON.stringify(value, BufferJSON.replacer));
          } catch (err) {
            log.error("keys.set(" + category + "," + id + "): " + (err.message || err));
          }
        }
      }
    },
    async remove(ids) {
      // Baileys llama a remove con ids como "senderKey:<chat>:<sender>"
      // (varios ":" dentro). split(":") truncaba la keyId → DELETE que
      // nunca coincidía → las keys muertas se acumulaban en la tabla.
      // Partir SOLO en el primer ":".
      for (const id of ids) {
        const idx = String(id).indexOf(":");
        const cat = idx === -1 ? id : id.slice(0, idx);
        const keyId = idx === -1 ? "" : id.slice(idx + 1);
        try { stmtRemove.run(cat, keyId); } catch (err) {
          log.error("keys.remove(" + id + "): " + (err.message || err));
        }
      }
    },
  };

  async function saveCreds() {
    if (!creds) return;
    try {
      db.prepare("INSERT OR REPLACE INTO creds (id, data) VALUES (1, ?)")
        .run(JSON.stringify(creds, BufferJSON.replacer));
    } catch (err) {
      log.error("saveCreds: " + (err.message || err));
    }
  }

  function resetSignalKeys(opts = {}) {
    return purgarLlavesSignal(db, opts);
  }

  return { state: { creds, keys }, saveCreds, resetSignalKeys };
}

/**
 * Purga quirúrgica de llaves efímeras de cifrado Signal en SQLite.
 *
 * NUNCA toca `creds`, `pre-key`, `identity-key`, `lid-mapping`,
 * `device-list` ni `app-state-*`: la cuenta sigue vinculada y sin
 * pérdida de identidad. Solo elimina `sender-key` / `sender-key-memory`
 * (y opcionalmente `session` 1:1 si `includeSessions: true`) para que
 * Baileys renegocie llaves frescas al siguiente envío.
 */
export function purgarLlavesSignal(db, { chatJid = "", includeSessions = false } = {}) {
  if (!db) return { senderKeys: 0, sessions: 0, total: 0, alcance: chatJid || "todos" };
  let senderKeys = 0;
  let sessions = 0;

  if (chatJid) {
    const r = db
      .prepare(
        "DELETE FROM signal_keys WHERE category IN ('sender-key', 'sender-key-memory') AND (id = ? OR id LIKE ?)",
      )
      .run(chatJid, `${chatJid}::%`);
    senderKeys = Number(r?.changes || 0);
  } else {
    const r = db
      .prepare("DELETE FROM signal_keys WHERE category IN ('sender-key', 'sender-key-memory')")
      .run();
    senderKeys = Number(r?.changes || 0);
  }

  if (includeSessions) {
    const r = db.prepare("DELETE FROM signal_keys WHERE category = 'session'").run();
    sessions = Number(r?.changes || 0);
  }

  return {
    senderKeys,
    sessions,
    total: senderKeys + sessions,
    alcance: chatJid || "todos",
  };
}

export default { useSQLiteAuthState, purgarLlavesSignal };