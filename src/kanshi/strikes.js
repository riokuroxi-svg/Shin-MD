/**
 * Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
 * Kanshi 監視 — strikes SILENCIOSOS por grupo y usuario.
 * Copyright (C) 2026 riokuroxi-svg
 * SPDX-License-Identifier: AGPL-3.0-only
 * Parte de Shin-MD. Mantener este header es obligatorio por AGPL.
 *
 * Strikes sin ninguna comunicación al usuario. Ventana temporal: los strikes
 * viejos caducan. Estado en data/kanshi/strikes.json (sin tocar la BD de nadie).
 *
 * Endurecido para producción:
 *   · escritura ATÓMICA (tmp + rename): un crash a mitad jamás corrompe el estado
 *   · copia .bak del último estado válido + cuarentena del archivo corrupto
 *     (strikes.json.corrupt-<ts>) con aviso en bitácora: NADA se pierde en silencio
 *   · poda global: usuarios sin strikes vivos y sin actividad en 30 días salen
 *     del archivo (jids desechables no pueden inflar memoria ni disco)
 *   · tope duro de usuarios registrados con expulsión del más inactivo
 */
import fs from "node:fs";

const MAX_USUARIOS = 50_000;
const INACTIVIDAD_DIAS = 30;

export function crearGestorStrikes(archivo, cfg, bitacora) {
  let estado = { grupos: {} };
  let avisos = [];

  function cargarDe(ruta) {
    const e = JSON.parse(fs.readFileSync(ruta, "utf8"));
    if (!e || typeof e !== "object") throw new Error("estado ilegible");
    if (!e.grupos || typeof e.grupos !== "object") e.grupos = {};
    return e;
  }

  // carga con recuperación: principal → cuarentena → .bak → nuevo (siempre avisando)
  try {
    if (fs.existsSync(archivo)) {
      estado = cargarDe(archivo);
      try { fs.copyFileSync(archivo, archivo + ".bak"); } catch { /* nada */ }
    }
  } catch (e) {
    const cuarentena = `${archivo}.corrupt-${Date.now()}`;
    try { fs.renameSync(archivo, cuarentena); } catch { /* nada */ }
    try {
      estado = cargarDe(archivo + ".bak");
      avisos.push(`strikes.json corrupto (${e.message}); recuperado desde .bak; original en cuarentena: ${cuarentena}`);
    } catch {
      estado = { grupos: {} };
      avisos.push(`strikes.json corrupto (${e.message}) y sin .bak utilizable; se inicia estado nuevo; original en cuarentena: ${cuarentena}`);
    }
  }

  function escribirAtomico(ruta, datos) {
    const tmp = `${ruta}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(datos));
    fs.renameSync(tmp, ruta);   // en POSIX el rename es atómico
  }

  function podar(lista) {
    const corte = Date.now() - cfg.warnWindowHoras * 3600_000;
    return lista.filter(t => t > corte);
  }

  /** Poda global: quita usuarios sin strikes vivos y sin actividad reciente. */
  function podarGlobal() {
    const corte = Date.now() - INACTIVIDAD_DIAS * 86_400_000;
    let usuarios = 0;
    for (const [gid, g] of Object.entries(estado.grupos)) {
      for (const [uid, u] of Object.entries(g)) {
        usuarios++;
        const vivos = podar(u.strikes || []);
        const ultima = Number(u.ultimaVez || (u.strikes && u.strikes[u.strikes.length - 1]) || 0);
        if (vivos.length === 0 && ultima < corte) { delete g[uid]; usuarios--; }
      }
      if (Object.keys(g).length === 0) delete estado.grupos[gid];
    }
    // tope duro: si aún hay demasiados, fuera los más inactivos
    if (usuarios > MAX_USUARIOS) {
      const todos = [];
      for (const [gid, g] of Object.entries(estado.grupos))
        for (const [uid, u] of Object.entries(g))
          todos.push([gid, uid, Number(u.ultimaVez || 0)]);
      todos.sort((a, b) => a[2] - b[2]);
      for (let i = 0; i < usuarios - MAX_USUARIOS; i++) {
        const [gid, uid] = todos[i];
        delete estado.grupos[gid][uid];
      }
      avisos.push(`tope de ${MAX_USUARIOS} usuarios de strikes alcanzado: se expulsaron los más inactivos`);
    }
  }

  podarGlobal();

  function guardar() {
    try {
      podarGlobal();
      escribirAtomico(archivo, estado);
      try { fs.copyFileSync(archivo, archivo + ".bak"); } catch { /* nada */ }
    } catch (e) {
      avisos.push(`no se pudo guardar strikes (${e.message}); el estado sigue en memoria`);
    }
  }

  // vuelca los avisos de arranque a la bitácora (nunca pérdidas en silencio)
  function drenarAvisos() {
    const out = avisos; avisos = [];
    for (const a of out) {
      try { bitacora?.log?.("strikes", "aviso", archivo, 0.5, "review", a, false); } catch { /* nada */ }
    }
    return out;
  }
  drenarAvisos();

  function registrar(chatId, senderId, tarea, prob) {
    const g = (estado.grupos[chatId] ??= {});
    const u = (g[senderId] ??= { strikes: [], historia: [], ultimaVez: 0 });
    u.strikes = podar(u.strikes);
    u.strikes.push(Date.now());
    u.ultimaVez = Date.now();
    u.historia.push({ ts: new Date().toISOString(), tarea, prob: Math.round(prob * 10000) / 10000 });
    if (u.historia.length > 50) u.historia = u.historia.slice(-50);
    const total = u.strikes.length;
    const expulsar = total >= cfg.maxWarns;
    if (expulsar) u.strikes = []; // tras expulsar, contador limpio
    guardar();
    drenarAvisos();
    return { total, expulsar };
  }

  function ver(chatId, senderId) {
    const u = estado.grupos?.[chatId]?.[senderId];
    if (!u) return { total: 0, historia: [] };
    const vivos = podar(u.strikes);
    return { total: vivos.length, historia: u.historia.slice(-10) };
  }

  function reset(chatId, senderId) {
    if (estado.grupos?.[chatId]?.[senderId]) {
      estado.grupos[chatId][senderId].strikes = [];
      guardar();
      bitacora.log("strikes", "reset", `${chatId}/${senderId}`, 1, "auto", "strikes reseteados por admin", true);
      return true;
    }
    return false;
  }

  function estadisticas() {
    let usuarios = 0;
    for (const g of Object.values(estado.grupos)) usuarios += Object.keys(g).length;
    return { usuarios, grupos: Object.keys(estado.grupos).length, avisosPendientes: avisos.length };
  }

  return { registrar, ver, reset, estadisticas };
}
