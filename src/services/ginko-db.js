/**

· Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
· Copyright (C) 2026 riokuroxi-svg
· SPDX-License-Identifier: AGPL-3.0-only
·
· Este archivo está protegido. El uso de IA, traducción, refactorización o
· reescritura de código NO exime de las obligaciones de la licencia AGPL-3.0.
· Ver archivo NOTICE para más detalles.
  */
// ginko-db.js — API DB de Ginko-MD para comandos porteados.
//
// IMPORTANTE: sus tablas usan prefijo `g_` (g_settings, g_users, g_chats,
// g_chat_users, g_characters, g_sticker_packs) para NO colisionar con las tablas
// del sistema propio de Shin-MD (settings, users, groups_data...) que comparten
// el mismo archivo data/shin.db.
import { getDatabase } from "#db";
import { ejecutarSqlOpcional } from "#lib/db-opcional";
import { clave as claveDeIdentidad } from "#lib/lid";

let _d = null;
function db() {
  if (!_d) {
    const d = getDatabase();
    _d = d.db;
    _d.exec("PRAGMA journal_mode = WAL");
    _d.exec("PRAGMA synchronous = NORMAL");
    init(_d);
  }
  return _d;
}

function init(d) {
  d.exec("CREATE TABLE IF NOT EXISTS g_users (id TEXT PRIMARY KEY, name TEXT DEFAULT '', exp INTEGER DEFAULT 0, level INTEGER DEFAULT 0, usedcommands INTEGER DEFAULT 0, pasatiempo TEXT DEFAULT '', description TEXT DEFAULT '', marry TEXT DEFAULT '', genre TEXT DEFAULT '', birth TEXT DEFAULT '', metadatos TEXT, metadatos2 TEXT, Subs INTEGER DEFAULT 0)");
  d.exec("CREATE TABLE IF NOT EXISTS g_chats (id TEXT PRIMARY KEY, isBanned INTEGER DEFAULT 0, welcome INTEGER DEFAULT 0, goodbye INTEGER DEFAULT 0, sWelcome TEXT DEFAULT '', sGoodbye TEXT DEFAULT '', nsfw INTEGER DEFAULT 0, alerts INTEGER DEFAULT 1, gacha INTEGER DEFAULT 1, economy INTEGER DEFAULT 1, adminonly INTEGER DEFAULT 0, primaryBot TEXT, antilinks INTEGER DEFAULT 1, antistatus INTEGER DEFAULT 0, rolls TEXT DEFAULT '{}')");
  d.exec("CREATE TABLE IF NOT EXISTS g_chat_users (chat_id TEXT, user_id TEXT, coins INTEGER DEFAULT 0, bank INTEGER DEFAULT 0, lastCmd INTEGER DEFAULT 0, usedTime TEXT, afk INTEGER DEFAULT -1, afkReason TEXT DEFAULT '', health INTEGER DEFAULT 100, stamina INTEGER DEFAULT 100, magic INTEGER DEFAULT 100, characters TEXT DEFAULT '[]', stats TEXT DEFAULT '{}', PRIMARY KEY (chat_id, user_id))");
  d.exec("CREATE TABLE IF NOT EXISTS g_settings (id TEXT PRIMARY KEY, self INTEGER DEFAULT 0, prefix TEXT DEFAULT '[]', commandsejecut INTEGER DEFAULT 0, newsletter_id TEXT DEFAULT '', nameid TEXT DEFAULT '', type TEXT DEFAULT 'Owner', link TEXT DEFAULT '', banner TEXT DEFAULT '', icon TEXT DEFAULT '', currency TEXT DEFAULT 'Yenes', namebot TEXT DEFAULT 'Shin', botname TEXT DEFAULT 'Shin-MD', owner TEXT DEFAULT '', menu_variant INTEGER DEFAULT 1, menu_estilo TEXT DEFAULT 'lista', instagram TEXT DEFAULT 'https://www.instagram.com/__ikg.05')");
  d.exec("CREATE TABLE IF NOT EXISTS g_characters (id TEXT PRIMARY KEY, data TEXT)");
  d.exec("CREATE TABLE IF NOT EXISTS g_sticker_packs (id TEXT PRIMARY KEY, packs TEXT DEFAULT '[]')");

  ejecutarSqlOpcional(d, "ALTER TABLE g_users ADD COLUMN Subs INTEGER DEFAULT 0");
  ejecutarSqlOpcional(d, "ALTER TABLE g_chats ADD COLUMN autotr TEXT DEFAULT ''");
  ejecutarSqlOpcional(d, "ALTER TABLE g_settings ADD COLUMN menu_variant INTEGER DEFAULT 1");
  ejecutarSqlOpcional(d, "ALTER TABLE g_settings ADD COLUMN menu_estilo TEXT DEFAULT 'lista'");
  ejecutarSqlOpcional(d, "ALTER TABLE g_settings ADD COLUMN instagram TEXT DEFAULT 'https://www.instagram.com/__ikg.05'");

  // ── Columnas que el código escribía sin que existieran ──────────
  //  El SQL se arma pegando el nombre de la columna, así que escribir
  //  en una que no está no da un error visible: revienta la consulta
  //  y, dentro de un hook, se lo traga el catch. Eso llevaba tiempo
  //  pasando en CADA mensaje ("no such column: maxxp") y, de paso,
  //  dejaba sin funcionar las rachas de la diaria, los avisos del
  //  grupo, los enfriamientos de pesca/caza/mina/trabajo y media
  //  gacha. 124 escrituras en 40 comandos.
  //
  //  Se declaran aquí, todas juntas, con su tipo y su valor por
  //  defecto. El ALTER va en try/catch porque en una base ya migrada
  //  vuelve a lanzarse y no pasa nada.
  const EXTRAS = {
    g_users: [
      ["minxp", "INTEGER DEFAULT 0"], ["maxxp", "INTEGER DEFAULT 0"],
      ["streak", "INTEGER DEFAULT 0"], ["lastDailyGlobal", "INTEGER DEFAULT 0"],
      ["weeklyStreak", "INTEGER DEFAULT 0"], ["lastWeeklyGlobal", "INTEGER DEFAULT 0"],
      ["monthlyStreak", "INTEGER DEFAULT 0"], ["lastMonthlyGlobal", "INTEGER DEFAULT 0"],
      ["favorite", "TEXT DEFAULT ''"], ["claimMessage", "TEXT DEFAULT ''"],
      ["lastVote", "INTEGER DEFAULT 0"], ["jointime", "INTEGER DEFAULT 0"],
    ],
    g_chat_users: [
      ["warnings", "INTEGER DEFAULT 0"], ["favorite", "TEXT DEFAULT ''"],
      ["weapons", "TEXT DEFAULT '{}'"], ["tools", "TEXT DEFAULT '{}'"],
      ["inventory", "TEXT DEFAULT '{}'"], ["robVictims", "TEXT DEFAULT '[]'"],
      ["lastdaily", "INTEGER DEFAULT 0"], ["lastweekly", "INTEGER DEFAULT 0"],
      ["lastmonthly", "INTEGER DEFAULT 0"], ["lastwork", "INTEGER DEFAULT 0"],
      ["lastfish", "INTEGER DEFAULT 0"], ["lasthunt", "INTEGER DEFAULT 0"],
      ["lastmine", "INTEGER DEFAULT 0"], ["lastcrime", "INTEGER DEFAULT 0"],
      ["laststeal", "INTEGER DEFAULT 0"], ["lastslut", "INTEGER DEFAULT 0"],
      ["lastadventure", "INTEGER DEFAULT 0"], ["lastdungeon", "INTEGER DEFAULT 0"],
      ["lastcoffer", "INTEGER DEFAULT 0"], ["lastcoinflip", "INTEGER DEFAULT 0"],
      ["lastroulette", "INTEGER DEFAULT 0"], ["lastslot", "INTEGER DEFAULT 0"],
      ["lastppt", "INTEGER DEFAULT 0"], ["lastApuesta", "INTEGER DEFAULT 0"],
      ["lastinvoke", "INTEGER DEFAULT 0"], ["lastClaim", "INTEGER DEFAULT 0"],
      ["lastRoll", "INTEGER DEFAULT 0"], ["lastrobwaifu", "INTEGER DEFAULT 0"],
    ],
    g_chats: [
      ["sales", "TEXT DEFAULT '{}'"], ["intercambios", "TEXT DEFAULT '{}'"],
      ["regalosPendientes", "TEXT DEFAULT '{}'"], ["timeTrade", "INTEGER DEFAULT 0"],
      ["warnLimit", "INTEGER DEFAULT 3"], ["expulsar", "INTEGER DEFAULT 0"],
      ["mutedUsers", "TEXT DEFAULT '[]'"], ["slowmode", "INTEGER DEFAULT 0"],
      ["kanshi", "INTEGER DEFAULT 0"],
    ],
  };
  for (const [tabla, columnas] of Object.entries(EXTRAS)) {
    for (const [nombre, tipo] of columnas) {
      ejecutarSqlOpcional(d, `ALTER TABLE ${tabla} ADD COLUMN ${nombre} ${tipo}`);
    }
  }

}

/**
 * Llave con la que se guarda una persona: su teléfono si el bot lo conoce,
 * si no el JID que haya llegado. Así un mismo usuario no tiene dos filas
 * (una por teléfono y otra por LID) según cómo venga el mensaje.
 *
 * Va aquí, en el único sitio por el que pasan todas las lecturas y
 * escrituras de usuarios, para no tener que repetirlo en cada comando.
 */
function claveUsuario(id) {
  if (!id) return id;
  try {
    return claveDeIdentidad(id) || id;
  } catch {
    return id;
  }
}

const mem = new Map();
function ck(t, i) { return t + ':' + i; }
function gC(k) { const e = mem.get(k); if (!e) return undefined; if (Date.now() - e.ts > e.ttl) { mem.delete(k); return undefined; } return e.d; }
function sC(k, d, t) { mem.set(k, {d, ts: Date.now(), ttl: t || 600000}); }
function dC(k) { mem.delete(k); }
function sv(v) { if (v===null||v===undefined) return null; if (typeof v==='object') return JSON.stringify(v); if (typeof v==='boolean') return v?1:0; return v; }
function pj(v, f) { if (v==null) return f; if (typeof v !== 'string') return v; try { return JSON.parse(v); } catch { return f; } }
function q(sql, ...p) { return db().prepare(sql).get(...p); }
function r(sql, ...p) { return db().prepare(sql).run(...p); }

const gdb = {
  getUser(id) {
    if (!id) {
      return db().prepare('SELECT * FROM g_users').all().map(u => {
        if (u.metadatos && typeof u.metadatos === 'string') { try { u.metadatos = JSON.parse(u.metadatos); } catch {} }
        if (u.metadatos2 && typeof u.metadatos2 === 'string') { try { u.metadatos2 = JSON.parse(u.metadatos2); } catch {} }
        return u;
      });
    }
    const uid = claveUsuario(id);
    const key = ck('u', uid); const ca = gC(key); if (ca !== undefined) return ca;
    let u = q('SELECT * FROM g_users WHERE id = ?', uid);
    if (!u) { r('INSERT OR IGNORE INTO g_users (id) VALUES (?)', uid); u = q('SELECT * FROM g_users WHERE id = ?', uid); }
    if (u && u.metadatos && typeof u.metadatos === 'string') try { u.metadatos = JSON.parse(u.metadatos); } catch {}
    if (u && u.metadatos2 && typeof u.metadatos2 === 'string') try { u.metadatos2 = JSON.parse(u.metadatos2); } catch {}
    sC(key, u); return u;
  },
  setUser(id, field, val) { const uid = claveUsuario(id); dC(ck('u', uid)); r('INSERT OR IGNORE INTO g_users (id) VALUES (?)', uid); return r('UPDATE g_users SET ' + field + ' = ? WHERE id = ?', sv(val), uid); },
  getChat(id) {
    if (!id) {
      return db().prepare('SELECT * FROM g_chats').all().map(c => {
        if (c.rolls && typeof c.rolls === 'string') { try { c.rolls = pj(c.rolls, {}); } catch {} }
        return c;
      });
    }
    const key = ck('c', id); const ca = gC(key); if (ca !== undefined) return ca;
    let c = q('SELECT * FROM g_chats WHERE id = ?', id);
    if (!c) { r('INSERT OR IGNORE INTO g_chats (id) VALUES (?)', id); c = q('SELECT * FROM g_chats WHERE id = ?', id); }
    if (c && c.rolls && typeof c.rolls === 'string') try { c.rolls = pj(c.rolls, {}); } catch {}
    sC(key, c); return c;
  },
  setChat(id, field, val) { dC(ck('c', id)); r('INSERT OR IGNORE INTO g_chats (id) VALUES (?)', id); return r('UPDATE g_chats SET ' + field + ' = ? WHERE id = ?', sv(val), id); },
  getChatUser(chatId, userId) {
    if (!chatId || !userId) return null;
    const uid = claveUsuario(userId);
    const key = ck('cu', chatId + ':' + uid); const ca = gC(key); if (ca !== undefined) return ca;
    let cu = q('SELECT * FROM g_chat_users WHERE chat_id = ? AND user_id = ?', chatId, uid);
    if (!cu) { r('INSERT OR IGNORE INTO g_chat_users (chat_id, user_id) VALUES (?, ?)', chatId, uid); cu = q('SELECT * FROM g_chat_users WHERE chat_id = ? AND user_id = ?', chatId, uid); }
    if (cu && cu.g_characters && typeof cu.g_characters === 'string') try { cu.g_characters = pj(cu.g_characters, []); } catch {}
    if (cu && cu.stats && typeof cu.stats === 'string') try { cu.stats = pj(cu.stats, {}); } catch {}
    sC(key, cu); return cu;
  },
  setChatUser(chatId, userId, field, val) { const uid = claveUsuario(userId); dC(ck('cu', chatId + ':' + uid)); r('INSERT OR IGNORE INTO g_chat_users (chat_id, user_id) VALUES (?, ?)', chatId, uid); return r('UPDATE g_chat_users SET ' + field + ' = ? WHERE chat_id = ? AND user_id = ?', sv(val), chatId, uid); },
  getSettings(id) {
    if (!id) {
      return db().prepare('SELECT * FROM g_settings').all().map(s => {
        if (s.prefix && typeof s.prefix === 'string') { try { s.prefix = pj(s.prefix, []); } catch {} }
        return s;
      });
    }
    const key = ck('s', id); const ca = gC(key); if (ca !== undefined) return ca;
    let s = q('SELECT * FROM g_settings WHERE id = ?', id);
    if (!s) { r('INSERT OR IGNORE INTO g_settings (id) VALUES (?)', id); s = q('SELECT * FROM g_settings WHERE id = ?', id); }
    if (s && s.prefix && typeof s.prefix === 'string') try { s.prefix = pj(s.prefix, []); } catch {}
    sC(key, s, 300000); return s;
  },
  setSettings(id, field, val) {
    dC(ck('s', id));
    r('INSERT OR IGNORE INTO g_settings (id) VALUES (?)', id);
    let st = val; if (val === true) st = '1'; else if (Array.isArray(val) || typeof val === 'object') st = JSON.stringify(val);
    return r('UPDATE g_settings SET ' + field + ' = ? WHERE id = ?', st, id);
  },
  setCreate(tbl, identifier, field, value) {
    const tableKey = String(tbl || '').startsWith('g_') ? tbl : `g_${tbl}`;
    const methods = {
      g_users: { get: (i) => this.getUser(i), set: (i,f,v) => this.setUser(i,f,v) },
      g_chats: { get: (i) => this.getChat(i), set: (i,f,v) => this.setChat(i,f,v) },
      g_chat_users: { get: (i) => this.getChatUser(i[0], i[1]), set: (i,f,v) => this.setChatUser(i[0], i[1], f, v) },
      g_settings: { get: (i) => this.getSettings(i), set: (i,f,v) => this.setSettings(i,f,v) },
    };
    const m = methods[tableKey]; if (!m) return value;
    const current = m.get(identifier);
    if (!current || current[field] === undefined || current[field] === null) {
      m.set(identifier, field, value);
      return value;
    }
    return current[field];
  },
  getCharacters(id) {
    const c = q('SELECT * FROM g_characters WHERE id = ?', id);
    return c ? pj(c.data, {}) : null;
  },
  getStickerPacks(id) {
    const p = q('SELECT * FROM g_sticker_packs WHERE id = ?', id);
    return p ? pj(p.packs, []) : [];
  },
  setStickerPacks(id, packs) {
    r('INSERT OR IGNORE INTO g_sticker_packs (id) VALUES (?)', id);
    return r('UPDATE g_sticker_packs SET packs = ? WHERE id = ?', sv(packs), id);
  },
  // La caché es de filas completas: si una cuenta se fusiona con otra
  // (LID -> teléfono) hay que vaciarla o se seguiría sirviendo la copia
  // vieja. La llama #storage/identities al terminar una fusión.
  limpiarCache() { mem.clear(); },
};

export default gdb;
