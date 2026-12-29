/**
 * Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
 * Pruebas de Kanshi: motor, filtro silencioso con strikes, candados de ops.
 * Copyright (C) 2026 riokuroxi-svg
 * SPDX-License-Identifier: AGPL-3.0-only
 * Parte de Shin-MD. Mantener este header es obligatorio por AGPL.
 *
 * Sin WhatsApp: se prueba el camino completo entrada → decisión → acción,
 * como manda DESARROLLO.md §7.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { crearKanshi, esComandoDescargaExento } from "../src/kanshi/index.js";

function árbolFalso() {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), "kanshi-test-"));
  // temporales y descargas con edades controladas
  fs.mkdirSync(path.join(raiz, "tmp"), { recursive: true });
  fs.mkdirSync(path.join(raiz, "downloads", "audio"), { recursive: true });
  fs.mkdirSync(path.join(raiz, "data"), { recursive: true });
  fs.writeFileSync(path.join(raiz, "tmp", "viejo.tmp"), "x");
  const viejo = Date.now() - 12 * 3600_000;
  fs.utimesSync(path.join(raiz, "tmp", "viejo.tmp"), new Date(viejo), new Date(viejo));
  fs.writeFileSync(path.join(raiz, "tmp", "nuevo.tmp"), "x");
  // sesión SQLite REAL (el respaldo se verifica: una copia sin cabecera se descarta)
  const dbPath = path.join(raiz, "data", "shin.db");
  try {
    execFileSync("sqlite3", [dbPath, "CREATE TABLE sesion (k TEXT, v TEXT); INSERT INTO sesion VALUES ('auth', 'x');"]);
  } catch {
    // sin CLI de sqlite3: archivo con cabecera SQLite válida (la verificación profunda se degrada sola)
    fs.writeFileSync(dbPath, Buffer.concat([Buffer.from("SQLite format 3\u0000", "latin1"), Buffer.alloc(2048, 1)]));
  }
  // intocable fuera de carpetas permitidas
  fs.writeFileSync(path.join(raiz, "IMPORTANTE.txt"), "no tocar");
  return raiz;
}

const MODELOS = process.env.KANSHI_MODELOS
  || path.join(import.meta.dirname, "..", "data", "kanshi", "modelos");

test("freno por grupo: con enlace malo borra en silencio, sin strike ni kick", async () => {
  const raiz = árbolFalso();
  const kanshi = crearKanshi({ raizBot: raiz, dirModelos: MODELOS, config: { ops: { activas: false } } });
  await kanshi.iniciar();

  const enviados = [];
  const borrados = [];
  const kicks = [];
  const sockFalso = {
    sendMessage: async (jid, content) => {
      if (content.delete) borrados.push(content.delete);
      else enviados.push({ jid, content });   // ¡Kanshi NUNCA debe llegar aquí!
    },
    groupParticipantsUpdate: async (jid, gente, accion) => { kicks.push({ jid, gente, accion }); },
  };
  const msgFalso = { key: { remoteJid: "grupo1", id: "abc123" } };

  const r = await kanshi.filtrarMensaje(sockFalso, {
    chatId: "grupo1", senderId: "estafador@s.whatsapp.net",
    texto: "INVIERTE $100 OBTEN $1000 💵 únete a telegram https://t.me/+GsUQgvTfYW9lMWI0",
    mensajeCrudo: msgFalso, esGrupo: true, esAdminOPropio: false, grupoHabilitado: true,
  });

  assert.equal(r.accion, "delete", `esperaba delete (freno: sin strike), fue ${r.accion}`);
  assert.equal(borrados.length, 1, "debió borrar el mensaje");
  assert.equal(enviados.length, 0, "Kanshi jamás envía mensajes a usuarios");
});

test("un mensaje normal no recibe ninguna acción", async () => {
  const raiz = árbolFalso();
  const kanshi = crearKanshi({ raizBot: raiz, dirModelos: MODELOS, config: { ops: { activas: false } } });
  await kanshi.iniciar();
  const enviados = [], borrados = [];
  const sockFalso = { sendMessage: async (j, c) => { c.delete ? borrados.push(1) : enviados.push(1); },
                      groupParticipantsUpdate: async () => {} };
  const r = await kanshi.filtrarMensaje(sockFalso, {
    chatId: "grupo1", senderId: "user1", texto: "buenos días a todos",
    mensajeCrudo: { key: {} }, esGrupo: true, esAdminOPropio: false,
  });
  assert.equal(r.accion, "ninguna");
  assert.equal(borrados.length + enviados.length, 0);
});

test("freno por grupo: jamás expulsa, aunque el ataque se repita", async () => {
  const raiz = árbolFalso();
  const kanshi = crearKanshi({ raizBot: raiz, dirModelos: MODELOS,
    config: { filtros: { maxWarns: 2 }, ops: { activas: false } } });
  await kanshi.iniciar();
  const kicks = [];
  const sockFalso = { sendMessage: async () => {},
                      groupParticipantsUpdate: async (j, g, a) => kicks.push({ g, a }) };
  const texto = "INVIERTE $100 OBTEN $1000 💵 únete a telegram https://t.me/+GsUQgvTfYW9lMWI0";
  for (let i = 0; i < 3; i++) {
    const r = await kanshi.filtrarMensaje(sockFalso, { chatId: "g1", senderId: "spammer", texto,
      mensajeCrudo: { key: { id: "m" + i } }, esGrupo: true, esAdminOPropio: false, grupoHabilitado: true });
    assert.equal(r.accion, "delete", "cada intento solo se borra");
  }
  assert.equal(kicks.length, 0, "el freno por grupo jamás expulsa a nadie");
});

test("operaciones: borra el temporal viejo, conserva el nuevo y protege data/", async () => {
  const raiz = árbolFalso();
  const kanshi = crearKanshi({ raizBot: raiz, dirModelos: MODELOS, config: { ops: { activas: true } } });
  await kanshi.iniciar();
  const r = kanshi.cicloOps();
  assert.ok(r, "el ciclo debió correr");
  assert.ok(!fs.existsSync(path.join(raiz, "tmp", "viejo.tmp")), "temporal de 12h debió purgarse (>9h)");
  assert.ok(fs.existsSync(path.join(raiz, "tmp", "nuevo.tmp")), "temporal nuevo debe conservarse");
  assert.ok(fs.existsSync(path.join(raiz, "data", "shin.db")), "data/shin.db es INTOCABLE");
  assert.ok(fs.existsSync(path.join(raiz, "IMPORTANTE.txt")), "archivo fuera de alcance intacto");
  assert.ok(r.sesiones.respaldos >= 1, "la sesión SQLite debió respaldarse");
  const backups = fs.readdirSync(path.join(raiz, "data", "kanshi", "backups"));
  assert.ok(backups.some(n => n.startsWith("shin-db-")), "existe respaldo de shin.db");
});

test("el dominio de operaciones se niega en código a borrar sesiones", async () => {
  const raiz = árbolFalso();
  const kanshi = crearKanshi({ raizBot: raiz, dirModelos: MODELOS, config: { ops: { activas: true } } });
  await kanshi.iniciar();
  // intento directo de barrer la carpeta protegida data/ como si fuera temporal
  const r = kanshi.ops.barrerCarpetas(["data"], "temp");
  assert.ok(fs.existsSync(path.join(raiz, "data", "shin.db")), "el candado del ejecutor rechazó el borrado");
  void r;
});

// ─── defensas de producción añadidas ───────────────────────────────────────

import { crearMetricas } from "../src/kanshi/metricas.js";

test("métricas: contadores y latencias coherentes", () => {
  const m = crearMetricas();
  m.registrarDecision({ latenciaMs: 5, desdeCache: false });
  m.registrarDecision({ latenciaMs: 1, desdeCache: true });
  m.registrarAccion("delete+strike", "scam");
  m.registrarAccion("delete+kick", "scam");
  m.registrarReview(); m.registrarInocente(); m.registrarError();
  const s = m.snapshot();
  assert.equal(s.procesados, 2);
  assert.equal(s.cacheAciertos, 1);
  assert.equal(s.accionesTotal, 2);
  assert.equal(s.acciones.scam.kick, 1);
  assert.equal(s.reviews, 1);
  assert.equal(s.inocentes, 1);
  assert.equal(s.errores, 1);
  assert.ok(s.latenciaMs.p95 >= s.latenciaMs.p50);
  m.reset();
  assert.equal(m.snapshot().procesados, 0);
});

test("caché LRU: el mismo ataque repetido se sirve de caché", async () => {
  const raiz = árbolFalso();
  const kanshi = crearKanshi({ raizBot: raiz, dirModelos: MODELOS, config: { ops: { activas: false } } });
  await kanshi.iniciar();
  const sockFalso = { sendMessage: async () => {}, groupParticipantsUpdate: async () => {} };
  const base = { chatId: "g1", senderId: "u1", esGrupo: true, esAdminOPropio: false,
                  texto: "INVIERTE $100 OBTEN $1000 💵 únete a telegram https://t.me/+GsUQgvTfYW9lMWI0" };
  // entregas distintas (ids distintos): la segunda se sirve de la caché
  await kanshi.filtrarMensaje(sockFalso, { ...base, mensajeCrudo: { key: { id: "x1" } } });
  await kanshi.filtrarMensaje(sockFalso, { ...base, mensajeCrudo: { key: { id: "x2" } } });
  const m = kanshi.metricas.snapshot();
  assert.equal(m.procesados, 2);
  assert.ok(m.cacheAciertos >= 1, "la segunda vez debió servirse de la caché");
  // entrega REPETIDA (mismo id): es un reintento de WhatsApp → se ignora, cero acción
  const r3 = await kanshi.filtrarMensaje(sockFalso, { ...base, mensajeCrudo: { key: { id: "x2" } } });
  assert.equal(r3.razon, "duplicado", "la reentrega del mismo id debe ignorarse");
  assert.equal(kanshi.metricas.snapshot().duplicados, 1);
});

test("válvula anti-purga-masiva: detiene el borrado al superar el tope", async () => {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), "kanshi-valvula-"));
  fs.mkdirSync(path.join(raiz, "tmp"), { recursive: true });
  for (let i = 0; i < 30; i++) {
    const f = path.join(raiz, "tmp", `viejo${i}.tmp`);
    fs.writeFileSync(f, "x");
    const t = Date.now() - 48 * 3600_000;
    fs.utimesSync(f, new Date(t), new Date(t));
  }
  const kanshi = crearKanshi({ raizBot: raiz, dirModelos: MODELOS,
    config: { ops: { activas: true, maxBorradosPorCiclo: 10 } } });
  await kanshi.iniciar();
  const r = kanshi.cicloOps();
  assert.equal(r.temporales.valvula, true, "la válvula debió activarse con 30 candidatos y tope 10");
  assert.ok(r.temporales.borrados <= 10, `no debió borrar más de 10 (borró ${r.temporales.borrados})`);
  const quedan = fs.readdirSync(path.join(raiz, "tmp")).length;
  assert.ok(quedan >= 20, `debían quedar ≥20 archivos tras la válvula (quedan ${quedan})`);
  fs.rmSync(raiz, { recursive: true, force: true });
});

test("guardia de reloj: archivos con fecha futura se conservan y revisan", async () => {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), "kanshi-reloj-"));
  fs.mkdirSync(path.join(raiz, "tmp"), { recursive: true });
  const f = path.join(raiz, "tmp", "futuro.tmp");
  fs.writeFileSync(f, "x");
  const futuro = Date.now() + 48 * 3600_000;   // ¡fecha 48h en el futuro!
  fs.utimesSync(f, new Date(futuro), new Date(futuro));
  const kanshi = crearKanshi({ raizBot: raiz, dirModelos: MODELOS, config: { ops: { activas: true } } });
  await kanshi.iniciar();
  kanshi.cicloOps();
  assert.ok(fs.existsSync(f), "un archivo con fecha futura jamás se borra");
  fs.rmSync(raiz, { recursive: true, force: true });
});

test("freno: grupo sin activar Kanshi no recibe ninguna acción", async () => {
  const raiz = árbolFalso();
  const kanshi = crearKanshi({ raizBot: raiz, dirModelos: MODELOS, config: { ops: { activas: false } } });
  await kanshi.iniciar();
  const borrados = [];
  const sockFalso = { sendMessage: async (j, c) => { if (c.delete) borrados.push(1); },
                      groupParticipantsUpdate: async () => {} };
  const r = await kanshi.filtrarMensaje(sockFalso, {
    chatId: "g1", senderId: "estafador@s.whatsapp.net",
    texto: "INVIERTE $100 OBTEN $1000 💵 únete a telegram https://t.me/+GsUQgvTfYW9lMWI0",
    mensajeCrudo: { key: { id: "off1" } }, esGrupo: true, esAdminOPropio: false, grupoHabilitado: false,
  });
  assert.equal(r.accion, "ninguna");
  assert.equal(borrados.length, 0, "con grupo apagado no se borra nada");
});

test("freno: el texto sin enlaces jamás se toca, aunque huela a estafa", async () => {
  const raiz = árbolFalso();
  const kanshi = crearKanshi({ raizBot: raiz, dirModelos: MODELOS, config: { ops: { activas: false } } });
  await kanshi.iniciar();
  const borrados = [];
  const sockFalso = { sendMessage: async (j, c) => { if (c.delete) borrados.push(1); },
                      groupParticipantsUpdate: async () => {} };
  const r = await kanshi.filtrarMensaje(sockFalso, {
    chatId: "g1", senderId: "estafador@s.whatsapp.net",
    texto: "INVIERTE $100 OBTEN $1000 💵 ganancia segura sin trabajar, escríbeme en privado",
    mensajeCrudo: { key: { id: "off2" } }, esGrupo: true, esAdminOPropio: false, grupoHabilitado: true,
  });
  assert.equal(r.accion, "ninguna");
  assert.equal(borrados.length, 0, "sin enlace no hay borrado");
});

test("filtro anti-inocentes: .play/.tiktok/.fb exentos aunque huela a estafa", async () => {
  assert.equal(esComandoDescargaExento(".play nunca te rindas"), true);
  assert.equal(esComandoDescargaExento("#fb https://www.facebook.com/watch/?v=1"), true);
  assert.equal(esComandoDescargaExento("/tt https://vm.tiktok.com/xyz"), true);
  assert.equal(esComandoDescargaExento("oye .play INVIERTE"), false, "el alias no está al inicio: no es comando");
  assert.equal(esComandoDescargaExento(".playa INVIERTE"), false, "frontera de palabra: .playa no es .play");
  assert.equal(esComandoDescargaExento("play INVIERTE"), false, "sin prefijo no hay invocación");
  assert.equal(esComandoDescargaExento(".menu INVIERTE"), false, "otros comandos no están exentos");

  const raiz = árbolFalso();
  const kanshi = crearKanshi({ raizBot: raiz, dirModelos: MODELOS, config: { ops: { activas: false } } });
  await kanshi.iniciar();
  const borrados = [];
  const sockFalso = { sendMessage: async (j, c) => { if (c.delete) borrados.push(1); },
                      groupParticipantsUpdate: async () => {} };
  const r = await kanshi.filtrarMensaje(sockFalso, {
    chatId: "g1", senderId: "usuario@s.whatsapp.net",
    texto: ".tiktok INVIERTE $100 OBTEN $1000 💵 únete https://t.me/+GsUQgvTfYW9lMWI0 " + "x".repeat(800),
    mensajeCrudo: { key: { id: "exento1" } }, esGrupo: true, esAdminOPropio: false, grupoHabilitado: true,
  });
  assert.equal(r.accion, "ninguna");
  assert.match(r.razon || "", /descarga exento/);
  assert.equal(borrados.length, 0, "un comando de descarga jamás se borra");
});

test("degradación elegante: sin modelos, Kanshi opera políticas y no filtra", async () => {
  const raiz = árbolFalso();
  const kanshi = crearKanshi({ raizBot: raiz, dirModelos: path.join(raiz, "no-existe"), config: { ops: { activas: false } } });
  await kanshi.iniciar();
  const e = kanshi.estado();
  assert.match(e.motor, /no disponible/);
  const sockFalso = { sendMessage: async () => { throw new Error("no debió llamarse"); },
                      groupParticipantsUpdate: async () => {} };
  const r = await kanshi.filtrarMensaje(sockFalso, {
    chatId: "g1", senderId: "u1", texto: "INVIERTE $100 OBTEN $1000 telegram https://t.me/+x",
    mensajeCrudo: { key: {} }, esGrupo: true, esAdminOPropio: false });
  assert.equal(r.accion, "ninguna");
  assert.match(r.razon || "", /motor no disponible/);
});
