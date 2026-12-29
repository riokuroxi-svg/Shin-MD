/**
 * Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
 * Regresión permanente de la auditoría de producción: cada deficiencia
 * cazada por las sondas del banco multi-entorno tiene aquí su test.
 * Copyright (C) 2026 riokuroxi-svg
 * SPDX-License-Identifier: AGPL-3.0-only
 * Parte de Shin-MD. Mantener este header es obligatorio por AGPL.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { crearKanshi, normalizarRemitente } from "../src/kanshi/index.js";
import { crearGestorStrikes } from "../src/kanshi/strikes.js";
import { crearBitacora } from "../src/kanshi/bitacora.js";
import { crearSockFalso } from "../sim/sock-falso.js";

const MODELOS = process.env.KANSHI_MODELOS
  || path.join(import.meta.dirname, "..", "data", "kanshi", "modelos");

let n = 0;
function nuevoBot(config = {}) {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), `kent-${n++}-`));
  for (const d of ["tmp", "data"]) fs.mkdirSync(path.join(raiz, d), { recursive: true });
  const kanshi = crearKanshi({ raizBot: raiz, dirModelos: MODELOS, config: { ops: { activas: false }, ...config } });
  return { raiz, kanshi };
}
const ATAQUE = i => `gana dinero facil inversion garantizada ${i} escribe al dm t.me/x${i}`;
function entrada(texto, id) {
  return { chatId: "g1", senderId: "u1@s.whatsapp.net", texto,
           mensajeCrudo: { key: { id: `t-${n++}` } }, esGrupo: true, esAdminOPropio: false,
           grupoHabilitado: true, _id: id };
}

test("regresión: bypass de caché por prefijo imposible (hash del texto completo)", async () => {
  const { kanshi } = nuevoBot();
  await kanshi.iniciar();
  const sock = crearSockFalso({});
  const prefijo = "jaja que buen dia amigos ".repeat(12).slice(0, 300);
  const benigno = await kanshi.filtrarMensaje(sock, entrada(prefijo + " hola que tal"));
  assert.equal(benigno.accion, "ninguna");
  const ataque = await kanshi.filtrarMensaje(sock, { ...entrada(prefijo + " ENTRA t.me/estafa_dinero_ya"), senderId: "u2@s.whatsapp.net" });
  assert.equal(ataque.accion, "delete", "el freno solo borra: sin strike");
});

test("regresión: mensaje de 1 MB no bloquea (tope de entrada)", async () => {
  const { kanshi } = nuevoBot();
  await kanshi.iniciar();
  const sock = crearSockFalso({});
  const t0 = performance.now();
  await kanshi.filtrarMensaje(sock, entrada("a".repeat(1024 * 1024)));
  assert.ok(performance.now() - t0 < 250, "el tope de 4096 chars contiene el costo");
});

test("regresión: entregas duplicadas de WhatsApp = 0 acciones extra", async () => {
  const { kanshi } = nuevoBot({ filtros: { maxWarns: 2 } });
  await kanshi.iniciar();
  const sock = crearSockFalso({});
  const ev = entrada(ATAQUE(1));
  let acciones = 0;
  for (let i = 0; i < 3; i++) {
    const r = await kanshi.filtrarMensaje(sock, ev);
    if (r.accion !== "ninguna") acciones++;
  }
  assert.equal(acciones, 1);
  assert.equal(kanshi.strikes.ver("g1", "u1@s.whatsapp.net").total, 0,
    "el freno jamás registra strikes");
  assert.equal(kanshi.metricas.snapshot().duplicados, 2);
});

test("regresión: válvula anti-flood de kicks", async () => {
  const { kanshi } = nuevoBot({ filtros: { maxWarns: 1, maxKicksPorHoraGrupo: 3 } });
  await kanshi.iniciar();
  const sock = crearSockFalso({});
  let borrados = 0;
  for (let u = 0; u < 10; u++) {
    const r = await kanshi.filtrarMensaje(sock, { ...entrada(ATAQUE(u)), senderId: `v${u}@s.whatsapp.net` });
    if (r.accion === "delete") borrados++;
  }
  assert.equal(borrados, 10, "cada estafa con enlace se borra en silencio");
  assert.equal(sock.resumen().expulsiones, 0, "el freno jamás expulsa: no hay válvula que probar");
});

test("regresión: strikes corruptos → cuarentena + .bak, cero pérdida silenciada", () => {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), "kent-str-"));
  const dir = path.join(raiz, "data", "kanshi");
  fs.mkdirSync(dir, { recursive: true });
  const archivo = path.join(dir, "strikes.json");
  const bit = crearBitacora(path.join(dir, "ops_log.jsonl"));
  const cfg = { warnWindowHoras: 24, maxWarns: 3 };
  const g1 = crearGestorStrikes(archivo, cfg, bit);
  g1.registrar("g1", "u9@s.whatsapp.net", "scam", 0.9);
  g1.registrar("g1", "u9@s.whatsapp.net", "scam", 0.9);
  fs.writeFileSync(archivo, "{{{corrupto");
  const g2 = crearGestorStrikes(archivo, cfg, bit);
  assert.equal(g2.ver("g1", "u9@s.whatsapp.net").total, 2, "recuperado desde .bak");
  assert.ok(fs.readdirSync(dir).some(x => x.startsWith("strikes.json.corrupt-")), "cuarentena presente");
});

test("regresión: instancia duplicada roba nada y no purga en paralelo", async () => {
  const { raiz, kanshi: k1 } = nuevoBot({ ops: { activas: true } });
  await k1.iniciar();
  fs.writeFileSync(path.join(raiz, "data", "kanshi", "kanshi.lock"),
    JSON.stringify({ pid: 1, ts: new Date().toISOString() }));
  const k2 = crearKanshi({ raizBot: raiz, dirModelos: MODELOS, config: { ops: { activas: true } } });
  await k2.iniciar();
  assert.ok(k2.estado().ops.includes("DESACTIVADAS"));
  assert.equal(k2.cicloOps(), null);
  fs.rmSync(path.join(raiz, "data", "kanshi", "kanshi.lock"), { force: true });
});

test("regresión: socket caído → Kanshi NO se cae (decisiones y ops siguen)", async () => {
  const { kanshi } = nuevoBot({ ops: { activas: true } });
  await kanshi.iniciar();
  const sock = crearSockFalso({});
  sock.caer();
  const r = await kanshi.filtrarMensaje(sock, entrada(ATAQUE(1)));
  assert.equal(r.accion, "delete", "decisión correcta aunque el socket falle");
  assert.ok(kanshi.cicloOps() !== null, "las ops no dependen del socket");
  assert.equal(sock.resumen().mensajesEnviadosAUsuarios, 0);
  assert.ok(kanshi.metricas.snapshot().errores >= 1);
});

test("regresión: @lid normalizado unifica identidad (el freno no da strikes)", async () => {
  const { kanshi } = nuevoBot();
  await kanshi.iniciar();
  const sock = crearSockFalso({});
  const tel = "5215512345678@s.whatsapp.net";
  const r1 = await kanshi.filtrarMensaje(sock, { ...entrada(ATAQUE(1)), senderId: "777@lid",
    mensajeCrudo: { key: { id: `lid-${n++}`, participantAlt: tel } } });
  const r2 = await kanshi.filtrarMensaje(sock, { ...entrada(ATAQUE(2)), senderId: tel });
  assert.equal(r1.accion, "delete");
  assert.equal(r2.accion, "delete", "misma persona por @lid y por número: ambas se borran");
  assert.equal(kanshi.strikes.ver("g1", tel).total, 0, "el freno jamás registra strikes");
  assert.equal(normalizarRemitente("777@lid", { key: { participantAlt: tel } }).id, tel);
});

test("regresión: manifiesto SHA-256 detecta modelo manipulado", async () => {
  const copia = fs.mkdtempSync(path.join(os.tmpdir(), "kent-mod-"));
  fs.cpSync(MODELOS, copia, { recursive: true });
  const tok = JSON.parse(fs.readFileSync(path.join(copia, "tokenizer.json"), "utf8"));
  tok.clave_inyectada = true;
  fs.writeFileSync(path.join(copia, "tokenizer.json"), JSON.stringify(tok));
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), "kent-man-"));
  fs.mkdirSync(path.join(raiz, "data"), { recursive: true });
  const kanshi = crearKanshi({ raizBot: raiz, dirModelos: copia, config: { ops: { activas: false } } });
  await kanshi.iniciar();
  assert.ok(kanshi.estado().motor.includes("no disponible"));
  fs.rmSync(copia, { recursive: true, force: true });
});

test("regresión: config con typos avisa y no rompe", async () => {
  const { kanshi } = nuevoBot({ filtros: { activo: true, maxWarn: 5 } });   // typos deliberados
  await kanshi.iniciar();
  const e = kanshi.estado();
  assert.ok(e.avisosConfig.some(a => a.includes("config.filtros.activo")), "typo detectado y avisado");
  assert.ok(e.avisosConfig.some(a => a.includes("config.filtros.maxWarn")), "typo detectado y avisado");
  assert.equal(e.filtros, "ACTIVOS", "la config válida por defecto sigue aplicándose");
});

test("regresión: una línea corrupta no ciega la lectura de bitácora", () => {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), "kent-bit-"));
  const dir = path.join(raiz, "data", "kanshi");
  fs.mkdirSync(dir, { recursive: true });
  const bit = crearBitacora(path.join(dir, "ops_log.jsonl"));
  bit.log("t", "a", "o", 1, "auto", "razón 1", true);
  fs.appendFileSync(path.join(dir, "ops_log.jsonl"), "línea rota {{{\n");
  bit.log("t", "b", "o", 1, "auto", "razón 2", true);
  const ult = bit.ultimas(10);
  assert.equal(ult.length, 2, "las líneas sanas se leen pese a la rota");
  assert.ok(bit.estadisticas().lineasCorruptas >= 1, "la corrupta quedó contada");
});

test("regresión: sin excepciones incluso si el socket no es un socket (objeto hostil)", async () => {
  const { kanshi } = nuevoBot();
  await kanshi.iniciar();
  const hostil = {
    sendMessage: () => { throw new Error("boom"); },
    groupParticipantsUpdate: () => { throw new Error("boom"); },
  };
  const r = await kanshi.filtrarMensaje(hostil, entrada(ATAQUE(1)));
  assert.equal(r.accion, "delete", "decisión de borrado pese a socket hostil");
  const roto = {};   // socket sin métodos
  const r2 = await kanshi.filtrarMensaje(roto, { ...entrada(ATAQUE(2)), senderId: "u2@s.whatsapp.net" });
  assert.equal(r2.accion, "delete", "socket sin métodos tampoco rompe");
});
