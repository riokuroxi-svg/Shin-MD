/**
 * Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
 * Kanshi 監視 — ORQUESTADOR DEL AUTOLOOP (auto-reentreno).
 * Copyright (C) 2026 riokuroxi-svg
 * SPDX-License-Identifier: AGPL-3.0-only
 * Parte de Shin-MD. Mantener este header es obligatorio por AGPL.
 *
 * Conecta el autoloop Python (src/autoloop.py) con el bot Node, cerrando el
 * bucle de deriva. El pipeline Python no se publica en este repositorio: si no
 * está presente, el scheduler se autodesactiva y el dueño reentrena con el
 * script JS (scripts/kanshi-entrenar.mjs). Es el "piloto automático" del
 * reentreno, con los blindajes que el entorno real exige (Termux/VPS con
 * LITE_MODE):
 *
 *   · scheduler REAL (intervalo): chequea si debe reentrenar (no es decorativo)
 *   · gate de RECURSOS: disco libre + RAM disponibles antes de lanzar Python
 *   · LOCK de reentreno: dos procesos jamás entrenan a la vez
 *   · COOLDOWN: mínimo entre reentrenos (evita flapping)
 *   · MODOS: lite / night / full (epochs, threads, ventana)
 *   · antigüedad del modelo: reentrenar al menos cada N días
 *   · invocación por SUBPROCESO aislado con `nice -n 19` + timeout
 *   · kill switch: `.kanshi autoloop on/off`
 *
 * Jamás lanza: toda falla se bitaquea y se degrada a "no se ejecuta".
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const ESTADO_ARCHIVO = "autoloop_state.json";
const LOCK_ARCHIVO = "retrain.lock";

/** RAM disponible (MB) vía /proc/meminfo (Linux/Termux). null si no disponible. */
function ramDisponibleMb() {
  try {
    const txt = fs.readFileSync("/proc/meminfo", "utf8");
    const m = txt.match(/MemAvailable:\s+(\d+)\s*kB/i);
    if (m) return Math.round(Number(m[1]) / 1024);
  } catch { /* no Linux */ }
  return null;
}

/** Espacio libre real del disco donde vive el bot (statfs). */
function discoLibreMb(dir) {
  try {
    const st = fs.statfsSync(dir);
    return Math.round((st.bavail * st.bsize) / 1e6);
  } catch { return null; }
}

/** Convierte "HH:MM" a minutos desde medianoche. */
function aMinutos(hhmm) {
  const [h, m] = String(hhmm).split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

/** ¿el horario actual está dentro de la ventana [start, end]? */
function enVentana(ahora, start, end) {
  if (!start || !end) return true;
  const cur = (ahora.getHours() * 60 + ahora.getMinutes());
  const s = aMinutos(start), e = aMinutos(end);
  return cur >= s && cur < e;
}

export function crearAutoloop({ raiz, dirKanshi, cfg, bitacora }) {
  const acfg = cfg.autoloop || {};
  const repoRoot = acfg.repo_root
    || path.resolve(import.meta.dirname, "..", "..", "..", "..");
  // El pipeline Python no se publica en este repositorio (runtime JS puro).
  // Sin él no hay scheduler que intente `python3 -m src.autoloop` cada 15 min.
  const pythonDisponible = (() => {
    try {
      return fs.existsSync(path.join(repoRoot, "src", "autoloop.py"));
    } catch {
      return false;
    }
  })();
  const estadoArchivo = path.join(dirKanshi, ESTADO_ARCHIVO);
  const lockArchivo = path.join(dirKanshi, LOCK_ARCHIVO);

  let estado = {
    activado: acfg.enabled !== false,
    ultimo_train_ts: 0,
    ultimo_resultado: null,
    ultimo_razon: "",
    ejecuciones: 0,
  };
  let timer = null;

  function cargarEstado() {
    try {
      if (fs.existsSync(estadoArchivo)) {
        const e = JSON.parse(fs.readFileSync(estadoArchivo, "utf8"));
        if (e && typeof e === "object") estado = { ...estado, ...e };
      }
    } catch { /* estado ilegible → defaults */ }
  }
  function guardarEstado() {
    try {
      const tmp = `${estadoArchivo}.tmp-${process.pid}`;
      fs.writeFileSync(tmp, JSON.stringify(estado));
      fs.renameSync(tmp, estadoArchivo);
    } catch { /* nada */ }
  }

  // ---- lock de reentreno (evita carrera entre scheduler y reentrenar manual) ----
  function adquirirLock() {
    try {
      if (fs.existsSync(lockArchivo)) {
        let prev = null;
        try { prev = JSON.parse(fs.readFileSync(lockArchivo, "utf8")); } catch { prev = null; }
        if (prev && prev.pid && prev.pid !== process.pid) {
          // ¿vivo? process.kill(pid, 0) lanza si no existe.
          let vivo = false;
          try { process.kill(prev.pid, 0); vivo = true; } catch { vivo = false; }
          if (vivo) return { propio: false, pid: prev.pid };
        }
      }
      fs.writeFileSync(lockArchivo, JSON.stringify({ pid: process.pid, ts: new Date().toISOString() }));
      return { propio: true, pid: process.pid };
    } catch { return { propio: true, pid: process.pid, advertencia: "lock no adquirible" }; }
  }
  function liberarLock() {
    try {
      if (fs.existsSync(lockArchivo)) {
        const prev = JSON.parse(fs.readFileSync(lockArchivo, "utf8"));
        if (prev.pid === process.pid) fs.unlinkSync(lockArchivo);
      }
    } catch { /* nada */ }
  }

  // ---- gate de recursos ----
  function recursosOk() {
    const minFree = Number(acfg.min_free_mb) || 0;
    const maxRam = Number(acfg.max_ram_mb) || 0;
    const free = discoLibreMb(raiz);
    const ram = ramDisponibleMb();
    const falta = [];
    if (minFree && free != null && free < minFree) falta.push(`disco ${free}MB < ${minFree}MB`);
    if (maxRam && ram != null && ram < maxRam) falta.push(`RAM ${ram}MB < ${maxRam}MB`);
    return { ok: falta.length === 0, free, ram, falta };
  }

  // ---- modo ----
  function modo() {
    return String(acfg.mode || "night").toLowerCase();
  }
  function modoPermiteAhora(ahora) {
    const m = modo();
    if (m === "night") return enVentana(ahora, acfg.window_start, acfg.window_end);
    // lite y full: cualquier hora (el gate de recursos + cooldown ya protegen)
    return true;
  }

  function cooldownPasado(ahora) {
    const cdH = Number(acfg.cooldown_hours) || 0;
    if (!cdH || !estado.ultimo_train_ts) return true;
    return (ahora - estado.ultimo_train_ts) / 3600_000 >= cdH;
  }

  /** ¿debe reentrenar ahora? (sin forzar). Devuelve { ok, razon }. */
  function debeEjecutar(ahora = new Date()) {
    if (!estado.activado) return { ok: false, razon: "autoloop APAGADO (kill switch)" };
    if (!modoPermiteAhora(ahora)) {
      return { ok: false, razon: `fuera de ventana ${acfg.window_start}-${acfg.window_end} (modo ${modo()})` };
    }
    if (!cooldownPasado(ahora)) {
      return { ok: false, razon: `cooldown activo (último reentreno ${new Date(estado.ultimo_train_ts).toLocaleString()})` };
    }
    const rec = recursosOk();
    if (!rec.ok) return { ok: false, razon: `recursos insuficientes: ${rec.falta.join(", ")}` };
    return { ok: true, razon: "ok", recursos: rec };
  }

  // ---- invocación del subprocesso Python ----
  function argsModo() {
    const m = modo();
    const mcfg = acfg[m] || {};
    const args = [];
    if (mcfg.limit_epochs) args.push("--limit-epochs", String(mcfg.limit_epochs));
    if (mcfg.threads) args.push("--threads", String(mcfg.threads));
    return args;
  }
  function argsBase(force) {
    // --force va DETRÁS de `-m src.autoloop` (antes lo interpretaba python3)
    const args = ["-m", "src.autoloop"];
    if (force) args.push("--force");
    args.push(...argsModo(), "--sweep");
    return args;
  }

  function ejecutarReentreno(force = false) {
    if (!pythonDisponible) {
      return {
        ok: false,
        razon: "autoloop Python no incluido en esta instalación; usa node scripts/kanshi-entrenar.mjs",
      };
    }
    const ahora = new Date();
    // 1) gate (fuerza ignora umbrales de trigger, pero NO los de seguridad)
    if (!force) {
      const r = debeEjecutar(ahora);
      if (!r.ok) {
        bitacora.log("autoloop", "skip", "scheduler", 0.5, "review",
          `no reentrena: ${r.razon}`, false);
        return { ok: false, razon: r.razon };
      }
    } else {
      // forzar: chequear recursos + lock sí o sí (seguridad)
      const rec = recursosOk();
      if (!rec.ok) return { ok: false, razon: `recursos insuficientes: ${rec.falta.join(", ")}` };
    }
    // 2) lock
    const lock = adquirirLock();
    if (!lock.propio) {
      return { ok: false, razon: `otro reentreno corriendo (pid ${lock.pid})` };
    }
    try {
      const nice = Number(acfg.nice) || 19;
      const timeout = (Number(acfg.timeout_secs) || 900) * 1000;
      const args = argsBase(force);
      bitacora.log("autoloop", "train_start", repoRoot, 1, "auto",
        `inicia reentreno (modo ${modo()}, nice ${nice}, epochs ${acfg[modo()]?.limit_epochs ?? "default"})`, true);
      let out = "", err = "";
      try {
        out = execFileSync("nice", ["-n", String(nice), "python3", ...args],
          { cwd: repoRoot, encoding: "utf8", timeout, maxBuffer: 8 * 1024 * 1024,
            stdio: ["ignore", "pipe", "pipe"] });
      } catch (e) {
        out = e.stdout || "";
        err = e.stderr || e.message || "error de subprocesso";
      }
      let res;
      try { res = JSON.parse(out.trim().split("\n").filter(Boolean).pop() || "{}"); }
      catch { res = { accepted: false, reason: `salida ilegible: ${(out || err).slice(0, 200)}` }; }
      if (err && !res.reason) res.stderr = err.slice(0, 500);
      const ok = !!res.accepted;
      // 3) actualizar estado
      estado.ultimo_train_ts = Date.now();
      estado.ultimo_resultado = res;
      estado.ultimo_razon = res.reason || (ok ? "aceptado" : "rechazado");
      estado.ejecuciones++;
      guardarEstado();
      bitacora.log("autoloop", ok ? "train_ok" : "train_rechazado", repoRoot,
        ok ? 1 : 0.3, ok ? "auto" : "review",
        `reentreno ${ok ? "ACEPTADO" : "RECHAZADO"}: ${estado.ultimo_razon}`, ok,
        { n_feedback: res.n_feedback, auc: res.auc });
      return { ok, res };
    } catch (e) {
      bitacora.log("autoloop", "train_error", repoRoot, 0, "review",
        `error en reentreno: ${e.message}`, false);
      return { ok: false, razon: e.message };
    } finally {
      liberarLock();
    }
  }

  /** Chequeo del scheduler (llamado por intervalo). */
  function chequeo() {
    try {
      const r = debeEjecutar();
      if (!r.ok) return { ok: false, razon: r.razon };
      return ejecutarReentreno(false);
    } catch (e) {
      bitacora.log("autoloop", "error_chequeo", "scheduler", 0, "review",
        `error en chequeo: ${e.message}`, false);
      return { ok: false, razon: e.message };
    }
  }

  function iniciar() {
    cargarEstado();
    if (!pythonDisponible) {
      bitacora.log("autoloop", "no_incluido", "scheduler", 0.5, "review",
        "autoloop Python no incluido; reentrena con node scripts/kanshi-entrenar.mjs", true);
      return estado;
    }
    if (estado.activado && acfg.enabled !== false) {
      const intervalo = (Number(acfg.check_interval_min) || 15) * 60_000;
      timer = setInterval(() => chequeo(), intervalo);
      timer.unref?.();
      bitacora.log("autoloop", "scheduler_on", "scheduler", 1, "auto",
        `scheduler activado (modo ${modo()}, cada ${acfg.check_interval_min || 15} min, ventana ${acfg.window_start}-${acfg.window_end})`, true);
    }
    return estado;
  }

  function detener() {
    if (timer) { clearInterval(timer); timer = null; }
    bitacora.log("autoloop", "scheduler_off", "scheduler", 1, "auto",
      "scheduler del autoloop detenido", true);
  }

  /** Toggle kill switch. */
  function setActivado(v) {
    estado.activado = !!v;
    guardarEstado();
    bitacora.log("autoloop", "toggle", "scheduler", v ? 1 : 0.5, v ? "auto" : "review",
      `autoloop ${v ? "ACTIVADO" : "APAGADO"} por el dueño`, true);
    return estado.activado;
  }

  function estadoPanel() {
    const rec = recursosOk();
    const ahora = new Date();
    return {
      disponible: pythonDisponible,
      activado: estado.activado,
      modo: modo(),
      ventana: `${acfg.window_start}-${acfg.window_end}`,
      dentro_ventana: modoPermiteAhora(ahora),
      cooldown_pasado: cooldownPasado(ahora),
      recursos: rec,
      ultimo_train: estado.ultimo_train_ts ? new Date(estado.ultimo_train_ts).toLocaleString() : "nunca",
      ultimo_razon: estado.ultimo_razon || "-",
      ejecuciones: estado.ejecuciones,
      repo_root: repoRoot,
    };
  }

  return { iniciar, detener, chequeo, ejecutarReentreno, debeEjecutar,
           recursosOk, setActivado, estadoPanel, estado, disponible: pythonDisponible };
}
