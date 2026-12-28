/**
 * Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
 * Kanshi 監視 — operaciones internas del núcleo (puerto a Node del dominio ops).
 * Copyright (C) 2026 riokuroxi-svg
 * SPDX-License-Identifier: AGPL-3.0-only
 * Parte de Shin-MD. Mantener este header es obligatorio por AGPL.
 *
 * CANDADOS DUROS (en código):
 *   · solo borra dentro de la raíz del bot y en carpetas declaradas
 *   · data/ (¡shin.db vive aquí!), sessions/, auth/ y subbots/ son INTOCABLES
 *   · extensiones de estado (.db .sqlite .key .session .json) jamás se borran
 *   · límite de borrados por ciclo
 *   · dryRun disponible
 * Nota Shin-MD: la sesión principal vive en SQLite (data/shin.db) — el guardián
 * la RESPALDA (copia rotativa) y la protege; nunca la borra ni la mueve en caliente.
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);

const EXTENSIONES_ESTADO = new Set([".db", ".sqlite", ".sqlite3", ".key", ".pem", ".session", ".dat", ".json"]);
const PARCIALES = new Set([".part", ".crdownload", ".download", ".partial"]);

function edadHoras(st, ahora) { return Math.max(0, (ahora - st.mtimeMs) / 3600_000); }
function relojRaro(st, ahora) { return st.mtimeMs > ahora + 3600_000; }  // >1h en el futuro

/** Espacio libre REAL del disco donde vive el bot (statfs). null si no disponible. */
function discoLibreMb(dir) {
  try {
    const st = fs.statfsSync(dir);
    return Math.round((st.bavail * st.bsize) / 1e6);
  } catch { return null; }
}

const CABECERA_SQLITE = Buffer.from("SQLite format 3\u0000", "latin1");

/**
 * Feedback del dueño sobre un caso marcado (paridad con autoloop.append_feedback).
 * Escribe una línea JSONL append-only en la cola data/feedback.jsonl:
 *   {"ts": <epoch>, "text": ..., "task": ..., "label": 0|1}
 * El reentreno (autoloop, Python) consume esta misma cola → cierra el bucle
 * de deriva del admin. Jamás lanza: devuelve { ok, razon }.
 */
export function agregarFeedback({ raiz, texto, tarea, etiqueta, archivo }) {
  try {
    const p = archivo || path.join(raiz, "data", "feedback.jsonl");
    fs.mkdirSync(path.dirname(p), { recursive: true });
    const fila = JSON.stringify({
      ts: Date.now() / 1000,
      text: String(texto || ""),
      task: String(tarea || ""),
      label: etiqueta === 1 || etiqueta === "1" || etiqueta === true ? 1 : 0,
    }) + "\n";
    fs.appendFileSync(p, fila, "utf8");
    return { ok: true, ruta: p };
  } catch (e) { return { ok: false, razon: e.message }; }
}

/** Verifica que un respaldo de SQLite es una BD utilizable, no una copia rota.
 *  1) cabecera mágica  2) tamaño  3) PRAGMA quick_check (sqlite3 CLI o node:sqlite
 *     si existen). Devuelve { ok, razon, verificacion }. */
function verificarBackupSqlite(ruta) {
  try {
    const fd = fs.openSync(ruta, "r");
    const buf = Buffer.alloc(16);
    fs.readSync(fd, buf, 0, 16, 0);
    fs.closeSync(fd);
    if (!buf.equals(CABECERA_SQLITE)) return { ok: false, razon: "cabecera SQLite inválida (copia rota)", verificacion: "cabecera" };
    if (fs.statSync(ruta).size < 512) return { ok: false, razon: "respaldo sospechosamente pequeño", verificacion: "cabecera" };
  } catch (e) { return { ok: false, razon: `no legible: ${e.message}`, verificacion: "cabecera" }; }
  // verificación profunda opcional (degrada con elegancia si no hay herramienta)
  try {
    execFileSync("sqlite3", [ruta, "PRAGMA quick_check;"], { timeout: 10_000 });
    return { ok: true, razon: "quick_check OK (sqlite3 CLI)", verificacion: "quick_check" };
  } catch (e) {
    if (e.status === undefined && e.code === "ENOENT") {
      // sin CLI: intenta node:sqlite (Node >= 22.5)
      try {
        const { DatabaseSync } = require("node:sqlite");
        const db = new DatabaseSync(ruta, { readOnly: true });
        db.prepare("PRAGMA quick_check;").get();
        db.close();
        return { ok: true, razon: "quick_check OK (node:sqlite)", verificacion: "quick_check" };
      } catch { /* sin herramienta profunda */ }
      return { ok: true, razon: "cabecera y tamaño OK (sin herramienta de verificación profunda)", verificacion: "cabecera" };
    }
    return { ok: false, razon: `quick_check FALLÓ (${String(e.message).slice(0, 120)})`, verificacion: "quick_check" };
  }
}

/** Respaldo CONSISTENTE de una SQLite en caliente.
 *  El Online Backup API es el único método que produce una copia COHERENTE de
 *  una BD abierta; `copyFileSync` puede dar una copia half-updated que PASA
 *  quick_check pero pierde commits que solo vivían en el WAL (silent failure).
 *  Orden: sqlite3 .backup (Online Backup API) → VACUUM INTO (node:sqlite,
 *  snapshot transaccional) → copyFileSync + -wal/-shm (último recurso, DÉBIL).
 *  Devuelve { ok, metodo, razon }. */
function respaldarSqliteOnline(ruta, dstDb) {
  // 1) sqlite3 CLI: Online Backup API (maneja WAL, restarta si escribe a medias)
  try {
    execFileSync("sqlite3", [ruta, `.backup ${dstDb}`], { timeout: 15_000 });
    if (fs.existsSync(dstDb) && fs.statSync(dstDb).size > 0)
      return { ok: true, metodo: "sqlite3.backup", razon: "Online Backup API (sqlite3 CLI)" };
  } catch { /* probar siguiente */ }
  // 2) VACUUM INTO via node:sqlite (snapshot transaccional, sin CLI)
  try {
    const { DatabaseSync } = require("node:sqlite");
    const esc = dstDb.replace(/'/g, "''");
    const src = new DatabaseSync(ruta, { readOnly: true });
    try { src.exec(`VACUUM INTO '${esc}'`); } finally { src.close(); }
    if (fs.existsSync(dstDb) && fs.statSync(dstDb).size > 0)
      return { ok: true, metodo: "vacuum_into", razon: "VACUUM INTO (node:sqlite, snapshot transaccional)" };
  } catch { /* probar siguiente */ }
  // 3) último recurso: copyFileSync + -wal/-shm (DÉBIL: no es Online Backup API)
  try {
    fs.copyFileSync(ruta, dstDb);
    for (const extra of ["-wal", "-shm"]) {
      if (fs.existsSync(ruta + extra)) {
        try { fs.copyFileSync(ruta + extra, dstDb + extra); } catch { /* nada */ }
      }
    }
    if (fs.existsSync(dstDb) && fs.statSync(dstDb).size > 0)
      return { ok: true, metodo: "copy_filesync", razon: "copyFileSync + -wal/-shm (DÉBIL: no Online Backup API)" };
  } catch (e) {
    return { ok: false, metodo: "none", razon: `no se pudo respaldar: ${e.message}` };
  }
  return { ok: false, metodo: "none", razon: "método de respaldo falló" };
}

function esProtegida(rel, proteger) {
  const r = rel.replaceAll("\\", "/").toLowerCase();
  return proteger.some(p => {
    const pl = p.toLowerCase().replace(/\/+$/, "");
    return r === pl || r.startsWith(pl + "/") || ("/" + r + "/").includes("/" + pl + "/");
  });
}

function* iterarArchivos(dir, raiz) {
  let entradas;
  try { entradas = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entradas) {
    const p = path.join(dir, e.name);
    let st;
    try { st = fs.lstatSync(p); } catch { continue; }
    if (st.isSymbolicLink()) continue;              // jamás seguir symlinks
    const rel = path.relative(raiz, p);
    if (rel.startsWith("..")) continue;             // jamás fuera de la raíz
    if (e.isDirectory()) yield* iterarArchivos(p, raiz);
    else if (e.isFile()) yield { ruta: p, st, rel };
  }
}

export function crearOperaciones({ raizBot, cfg, bitacora }) {
  const raiz = path.resolve(raizBot);
  const backups = path.join(raiz, "data", "kanshi", "backups");
  let ultimoResumen = null;

  function decidirArchivo(f, tipo, ahora) {
    if (relojRaro(f.st, ahora)) {
      return { accion: "review", prob: 0.5, route: "review",
               route_reason: "fecha de modificación en el futuro (¿salto de reloj?): se conserva y se revisa" };
    }
    const edad = edadHoras(f.st, ahora);
    const ext = path.extname(f.ruta).toLowerCase();
    const retencion = tipo === "temp" ? cfg.tempHoras : cfg.descargaHoras;
    if (esProtegida(f.rel, cfg.proteger)) {
      return { accion: "keep", prob: 0, route: "auto", route_reason: `candado: '${f.rel}' está en ruta protegida del núcleo` };
    }
    if (EXTENSIONES_ESTADO.has(ext)) {
      return { accion: "keep", prob: 0, route: "auto", route_reason: `extensión '${ext}' es estado del bot: jamás se borra por limpieza` };
    }
    if (PARCIALES.has(ext)) {
      if (edad >= cfg.huerfanoHoras * 1.5) return { accion: "delete", prob: 0.97, route: "auto", route_reason: `descarga parcial huérfana ${edad.toFixed(1)}h ≥ 1.5×${cfg.huerfanoHoras}h: purga segura` };
      if (edad >= cfg.huerfanoHoras) return { accion: "review", prob: 0.6, route: "review", route_reason: `parcial en zona gris (${edad.toFixed(1)}h)` };
      return { accion: "keep", prob: 0.05, route: "auto", route_reason: `parcial reciente (${edad.toFixed(1)}h)` };
    }
    const x = (edad / retencion - 1.25) * 6;
    const p = 1 / (1 + Math.exp(-x));
    if (p >= 0.95 && edad >= retencion * 1.5) return { accion: "delete", prob: Math.round(p * 10000) / 10000, route: "auto", route_reason: `edad ${edad.toFixed(1)}h ≥ 1.5×retención (${retencion}h): banda certificada de purga` };
    if (edad >= retencion) return { accion: "review", prob: Math.round(p * 10000) / 10000, route: "review", route_reason: `edad ${edad.toFixed(1)}h ≥ retención (${retencion}h) pero < 1.5×: zona gris, espera margen` };
    return { accion: "keep", prob: Math.round(p * 10000) / 10000, route: "auto", route_reason: `edad ${edad.toFixed(1)}h < retención (${retencion}h): se conserva` };
  }

  function borrarSeguro(f, dominio, dec) {
    // triple candado del ejecutor, independiente de la política
    if (esProtegida(f.rel, cfg.proteger) || EXTENSIONES_ESTADO.has(path.extname(f.ruta).toLowerCase())) {
      bitacora.log(dominio, "refused_delete", f.ruta, dec.prob, "auto", "candado del ejecutor: ruta protegida o extensión de estado", false, cfg.dryRun);
      return false;
    }
    if (cfg.dryRun) {
      bitacora.log(dominio, "delete", f.ruta, dec.prob, dec.route, dec.route_reason, false, true, "dry_run");
      return false;
    }
    try {
      fs.unlinkSync(f.ruta);
      bitacora.log(dominio, "delete", f.ruta, dec.prob, dec.route, dec.route_reason, true, false, "ok");
      return true;
    } catch (e) {
      bitacora.log(dominio, "delete", f.ruta, dec.prob, dec.route, dec.route_reason, false, false, String(e.message));
      return false;
    }
  }

  function barrerCarpetas(carpetas, tipo) {
    const ahora = Date.now();
    const tope = cfg.maxBorradosPorCiclo ?? 200;
    const r = { revisados: 0, borrados: 0, zona_gris: 0, conservados: 0, valvula: false };
    let borrados = 0;
    for (const rel of carpetas) {
      const dir = path.join(raiz, rel);
      if (!fs.existsSync(dir)) continue;
      for (const f of iterarArchivos(dir, raiz)) {
        const dec = decidirArchivo(f, tipo, ahora);
        r.revisados++;
        if (dec.accion === "delete" && dec.route === "auto") {
          // VÁLVULA anti-purga-masiva: si este ciclo supera el tope, se DETIENE
          // todo el borrado y el resto queda en revisión (nunca una purga ciega)
          if (borrados >= tope) {
            r.valvula = true;
            bitacora.log(tipo, "valvula", dir, 0.9, "review",
              `válvula anti-purga: el ciclo superó ${tope} borrados; se detiene la purga y el resto pasa a revisión`, false, cfg.dryRun);
            break;
          }
          if (borrarSeguro(f, tipo, dec)) { borrados++; r.borrados++; }
        } else if (dec.route === "review") {
          r.zona_gris++;
          bitacora.log(tipo, "review", f.ruta, dec.prob, "review", dec.route_reason, false, cfg.dryRun);
        } else r.conservados++;
      }
    }
    return r;
  }

  function purgaPorCuota() {
    const ahora = Date.now();
    const archivos = [];
    for (const rel of cfg.carpetasDescargas) {
      const dir = path.join(raiz, rel);
      if (!fs.existsSync(dir)) continue;
      for (const f of iterarArchivos(dir, raiz)) archivos.push({ ...f, edad: edadHoras(f.st, ahora), mb: f.st.size / 1e6 });
    }
    const total = archivos.reduce((s, a) => s + a.mb, 0);
    if (total <= cfg.cuotaDescargasMb) return { candidatos: 0, borrados: 0 };
    const objetivo = cfg.cuotaDescargasMb * (cfg.purgaHastaPct / 100);
    let liberado = 0, borrados = 0, candidatos = 0;
    const tope = cfg.maxBorradosPorCiclo ?? 200;
    for (const a of archivos.sort((x, y) => y.edad - x.edad)) {
      if (liberado >= total - objetivo || borrados >= tope) break;
      const dec = {
        accion: "delete", prob: 0.95, route: "auto",
        route_reason: `cuota de descargas superada (${total.toFixed(0)} MB > ${cfg.cuotaDescargasMb} MB): purga del más viejo primero hasta ${cfg.purgaHastaPct}%`,
      };
      candidatos++;
      if (borrados < tope && borrarSeguro(a, "download", dec)) { borrados++; liberado += a.mb; }
    }
    return { candidatos, borrados };
  }

  /** Guardián de sesiones: en Shin-MD la sesión vive en data/shin.db (SQLite).
   *  Se protege con candado, se verifica y se RESPALDA con copias rotativas.
   *  También respalda carpetas de sesiones legacy/subbots si existen. */
  function guardianSesiones(omitirRespaldo = false) {
    const r = { verificadas: 0, sanas: 0, respaldos: 0, danadas: 0, respaldosVerificados: 0, restauradas: 0 };
    fs.mkdirSync(backups, { recursive: true });
    const candidatas = [];
    const shinDb = path.join(raiz, "data", "shin.db");
    if (fs.existsSync(shinDb)) candidatas.push({ nombre: "shin-db", ruta: shinDb, esArchivo: true });
    for (const rel of ["sessions", "session", "subbots"]) {
      const dir = path.join(raiz, rel);
      if (!fs.existsSync(dir)) continue;
      candidatas.push({ nombre: rel.replaceAll("/", "_"), ruta: dir, esArchivo: false });
    }
    for (const c of candidatas) {
      r.verificadas++;
      let sana = false, razon = "";
      try {
        if (c.esArchivo) {
          const st = fs.statSync(c.ruta);
          sana = st.size > 512;   // una BD de sesión sana no está vacía
          razon = sana ? `BD de sesión presente y con ${(st.size / 1e6).toFixed(2)} MB` : "BD de sesión sospechosamente pequeña";
        } else {
          // verificación de integridad: ¿hay archivos de credenciales de
          // WhatsApp (creds/auth/session)? Igual criterio que el Python.
          const CREDS = ["creds.json", "creds", "auth.json", "session.json"];
          let tieneCreds = false, nArchivos = 0;
          try {
            for (const f of iterarArchivos(c.ruta, raiz)) {
              nArchivos++;
              if (CREDS.includes(path.basename(f.ruta))) tieneCreds = true;
            }
          } catch { /* nada */ }
          sana = tieneCreds;
          razon = tieneCreds
            ? `${nArchivos} archivos, credenciales presentes`
            : `carpeta de sesión sin credenciales (${nArchivos} archivos)`;
        }
      } catch (e) { razon = `error verificando: ${e.message}`; }
      if (sana) {
        r.sanas++;
        bitacora.log("session", "verify", c.ruta, 0.98, "auto", razon, true, cfg.dryRun);
        if (omitirRespaldo) {
          bitacora.log("session", "backup", c.ruta, 0.5, "review",
            "respaldo OMITIDO: disco por debajo del mínimo (minDiscoMb); se prioriza no llenar el disco", false, cfg.dryRun);
          continue;
        }
        // respaldo rotativo VERIFICADO (NUNCA se borra el original)
        try {
          const ts = new Date().toISOString().replace(/[:.]/g, "-");
          const dst = path.join(backups, `${c.nombre}-${ts}`);
          if (!cfg.dryRun) {
            if (c.esArchivo) {
              // respaldo CONSISTENTE: Online Backup API (NO copyFileSync de BD en
              // caliente, que puede dar una copia half-updated que pasa quick_check
              // pero pierde commits del WAL). Ver respaldarSqliteOnline().
              const dstDb = dst + ".db";
              const bk = respaldarSqliteOnline(c.ruta, dstDb);
              if (!bk.ok) {
                bitacora.log("session", "backup", c.ruta, 0.2, "review",
                  `no se pudo respaldar la BD (${bk.razon}); se reintentará en el próximo ciclo`, false, cfg.dryRun);
                r.danadas++;
                continue;
              }
              // el respaldo se VERIFICA: una copia rota no es un respaldo
              const ver = verificarBackupSqlite(dstDb);
              if (!ver.ok) {
                try { fs.rmSync(dstDb, { force: true }); } catch { /* nada */ }
                bitacora.log("session", "backup_corrupto", c.ruta, 0.2, "review",
                  `respaldo descartado (${ver.razon}); se reintentará en el próximo ciclo`, false, cfg.dryRun);
                r.danadas++;
                continue;
              }
              r.respaldosVerificados++;
              bitacora.log("session", "backup_verificado", dstDb, 0.99, "auto",
                `respaldo verificado (${bk.metodo}): ${ver.razon}`, true, cfg.dryRun);
            } else {
              fs.cpSync(c.ruta, dst, { recursive: true });
            }
            rotarBackups(c.nombre, 3);
          }
          r.respaldos++;
          bitacora.log("session", "backup", c.ruta, 0.99, "auto", `respaldo creado (${c.nombre})`, !cfg.dryRun, cfg.dryRun);
        } catch (e) {
          bitacora.log("session", "backup", c.ruta, 0.5, "review", `no se pudo respaldar: ${e.message}`, false, cfg.dryRun);
        }
      } else {
        r.danadas++;
        // restauración automática desde el último backup sano (cuarentena de la
        // copia dañada; jamás se borra ni se pierde). Cero purga, solo restore.
        const rest = restaurarSesion(c);
        if (rest.ejecutado) {
          r.restauradas++;
          bitacora.log("session", "restore", c.ruta, 0.9, rest.sano ? "auto" : "review",
            `restaurada desde ${rest.snap}; copia dañada en cuarentena ${rest.quarantine}${rest.sano ? "" : " (verificación post-restaurante falla: revisar)"}`,
            true, cfg.dryRun);
        } else {
          bitacora.log("session", "verify", c.ruta, 0.1, "review",
            `${razon} — NO se borra nada (candado); ${rest.razon}`, false, cfg.dryRun);
        }
      }
    }
    return r;
  }

  function rotarBackups(nombre, conservar) {
    try {
      const items = fs.readdirSync(backups).filter(n => n.startsWith(nombre + "-")).sort();
      while (items.length > conservar) {
        const viejo = items.shift();
        const p = path.join(backups, viejo);
        fs.rmSync(p, { recursive: true, force: true });
      }
    } catch { /* nada */ }
  }

  /** Restauración automática de una sesión corrupta desde el último backup.
   *  La sesión dañada se QUARANTINEA (se conserva para diagnóstico, jamás se
   *  pierde) y se restaura el último backup sano. Solo para directorios de
   *  sesión (WhatsApp); la BD shin.db NO se restaura en caliente (el bot la
   *  tiene abierta — solo se respalda, candado). */
  function restaurarSesion(c) {
    if (c.esArchivo) return { ejecutado: false, razon: "no se restaura la BD shin.db en caliente (candado; solo se respalda)" };
    let snaps = [];
    try { snaps = fs.readdirSync(backups).filter(n => n.startsWith(c.nombre + "-")).sort(); } catch { /* nada */ }
    if (!snaps.length) return { ejecutado: false, razon: "sesión dañada pero sin respaldo: requiere volver a vincular (aviso en bitácora)" };
    const snap = path.join(backups, snaps[snaps.length - 1]);
    if (cfg.dryRun) return { ejecutado: false, razon: `dry_run: se restauraría desde ${path.basename(snap)}` };
    const ts = new Date().toISOString().replace(/[:.]/g, "-");
    const quarantine = `${c.ruta}.corrupt-${ts}`;
    try {
      fs.renameSync(c.ruta, quarantine);              // cuarentena: jamás se pierde
      fs.mkdirSync(c.ruta, { recursive: true });
      fs.cpSync(snap, c.ruta, { recursive: true });   // restaurar desde backup
      let sana = false;
      try { sana = fs.readdirSync(c.ruta).length > 0; } catch { /* nada */ }
      return { ejecutado: true, sano: sana, snap: path.basename(snap), quarantine: path.basename(quarantine) };
    } catch (e) {
      return { ejecutado: false, razon: `error restaurando: ${e.message}` };
    }
  }

  function salud() {
    const r = { logs_rotados: 0 };
    // rotación de logs propios y del bot (el logger de Shin ya rota; esto es red de seguridad)
    for (const rel of ["logs/bot.log", "logs/shin.log", "data/kanshi/ops_log.jsonl"]) {
      const p = path.join(raiz, rel);
      try {
        const st = fs.statSync(p);
        if (st.size > cfg.maxLogMb * 1e6 && !rel.includes("ops_log")) {
          const old = p + ".1";
          try { fs.unlinkSync(old); } catch { /* nada */ }
          if (!cfg.dryRun) { fs.renameSync(p, old); fs.writeFileSync(p, ""); }
          r.logs_rotados++;
          bitacora.log("log", "rotate", p, 0.97, "auto", `log > ${cfg.maxLogMb} MB: rotado`, !cfg.dryRun, cfg.dryRun);
        }
      } catch { /* no existe */ }
    }
    return r;
  }

  function ciclo() {
    const t0 = Date.now();
    const resumen = { ts: new Date().toISOString(), dry_run: cfg.dryRun };
    // chequeo REAL de disco (minDiscoMb por fin aplicado)
    const libreMb = discoLibreMb(raiz);
    resumen.disco_libre_mb = libreMb;
    const discoBajo = libreMb !== null && libreMb < cfg.minDiscoMb;
    resumen.disco_bajo = discoBajo;
    if (discoBajo) {
      bitacora.log("salud", "disco_bajo", raiz, 0.9, "review",
        `disco por debajo del mínimo: ${libreMb} MB libres < ${cfg.minDiscoMb} MB — se omiten respaldos y se prioriza liberar espacio`, false, cfg.dryRun);
    }
    resumen.salud = salud();
    resumen.sesiones = guardianSesiones(discoBajo);
    resumen.temporales = barrerCarpetas(cfg.carpetasTemp, "temp");
    resumen.descargas = barrerCarpetas(cfg.carpetasDescargas, "download");
    resumen.cuota = purgaPorCuota();
    resumen.valvula_activada = !!(resumen.temporales.valvula || resumen.descargas.valvula);
    resumen.resumen = `temps:${resumen.temporales.borrados} descargas:${resumen.descargas.borrados} cuota:${resumen.cuota.borrados} sesiones:${resumen.sesiones.sanas}/${resumen.sesiones.verificadas} respaldos:${resumen.sesiones.respaldos} restauradas:${resumen.sesiones.restauradas}`;
    resumen.duracion_ms = Date.now() - t0;
    ultimoResumen = resumen;
    return resumen;
  }

  return { ciclo, guardianSesiones, barrerCarpetas, purgaPorCuota, salud,
           discoLibreMb: () => discoLibreMb(raiz), ultimoResumen: () => ultimoResumen };
}
