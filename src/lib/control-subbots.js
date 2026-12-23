/**

· Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
· Copyright (C) 2026 riokuroxi-svg
· SPDX-License-Identifier: AGPL-3.0-only
·
· Este archivo está protegido. El uso de IA, traducción, refactorización o
· reescritura de código NO exime de las obligaciones de la licencia AGPL-3.0.
· Ver archivo NOTICE para más detalles.
  */
/**
 * Interruptor y límite de sub-bots.
 *
 * Vive en data/control-subbots.json (escritura atómica) para que sobreviva a
 * los reinicios. No toca sesiones ni credenciales: solo decide si se permite
 * crear un sub-bot nuevo y cuántos como máximo.
 */

import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const DEFECTO = Object.freeze({ enabled: true, limit: 10 });

function rutaControl() {
  return process.env.CONTROL_SUBBOTS_PATH || path.resolve(process.cwd(), 'data', 'control-subbots.json');
}

function normalizar(valor) {
  const limite = Number(valor?.limit);
  return {
    enabled: valor?.enabled !== false,
    limit: Number.isFinite(limite) ? Math.max(1, Math.min(50, Math.trunc(limite))) : DEFECTO.limit,
  };
}

export function leerControl() {
  try {
    const crudo = JSON.parse(fs.readFileSync(rutaControl(), 'utf8'));
    return normalizar(crudo);
  } catch {
    return { ...DEFECTO };
  }
}

export function guardarControl(parcial) {
  const actual = leerControl();
  const siguiente = normalizar({ ...actual, ...(parcial || {}) });
  const ruta = rutaControl();
  fs.mkdirSync(path.dirname(ruta), { recursive: true });
  const temporal = `${ruta}.${process.pid}.tmp`;
  fs.writeFileSync(temporal, JSON.stringify(siguiente, null, 2) + '\n', 'utf8');
  fs.renameSync(temporal, ruta);
  return siguiente;
}

export function puedeCrearSubbot(activos = 0) {
  const control = leerControl();
  if (!control.enabled) {
    return { ok: false, control, mensaje: '⛔ La creación de sub-bots está desactivada.' };
  }
  if (Number(activos) >= control.limit) {
    return { ok: false, control, mensaje: `⚠️ Límite de sub-bots alcanzado (${control.limit}).` };
  }
  return { ok: true, control, mensaje: '' };
}

export function conexionesDe(conns) {
  return conns instanceof Map ? [...conns.values()] : Array.isArray(conns) ? conns : [];
}

export function sesionSubbotExiste(carpeta) {
  return ['auth.db', 'creds.json'].some((archivo) => fs.existsSync(path.join(carpeta, archivo)));
}

// La presencia de un archivo no garantiza que la vinculación terminara.
// Leer la base existente sin crearla ni modificar las credenciales.
export function sesionSubbotRegistrada(carpeta) {
  const archivo = path.join(carpeta, 'auth.db');
  if (fs.existsSync(archivo)) {
    let db;
    try {
      db = new DatabaseSync(archivo, { readOnly: true });
      const fila = db.prepare("SELECT value FROM creds WHERE key = ?").get('__creds__');
      return fila ? JSON.parse(fila.value)?.registered === true : false;
    } catch { return false; }
    finally { try { db?.close(); } catch {} }
  }
  try {
    return JSON.parse(fs.readFileSync(path.join(carpeta, 'creds.json'), 'utf8'))?.registered === true;
  } catch { return false; }
}

export function activosDeConns(conns) {
  const numeros = new Set();
  for (const conn of conexionesDe(conns)) {
    const id = conn?.user?.id || conn?.userId;
    if (id) numeros.add(String(id).split(':')[0].split('@')[0]);
  }
  return numeros.size;
}

export default { leerControl, guardarControl, puedeCrearSubbot, activosDeConns, conexionesDe, sesionSubbotExiste, sesionSubbotRegistrada, DEFECTO };
