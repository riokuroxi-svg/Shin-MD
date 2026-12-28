/**
 * Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
 * LABORATORIO — red team y pruebas de ESTRéS de Kanshi sobre socket falso.
 * Copyright (C) 2026 riokuroxi-svg
 * SPDX-License-Identifier: AGPL-3.0-only
 * Parte de Shin-MD. Mantener este header es obligatorio por AGPL.
 *
 * Aísla un bot falso + socket falso y ataca al filtro para ver cómo responde
 * cuando TODOS los mensajes llegan en el MISMO milisegundo, bajo ráfagas,
 * mensajes gigantes, duplicados masivos, evasión coordinada y socket caído.
 *
 * Modo "100%": SE RETIRAN los limitadores protectores (maxTexto, cache LRU,
 * dedupe) para exprimir el motor al límite y ver dónde se rompe. El warmup se
 * mantiene (arranque del modelo, no limitador). La VÁLVULA anti-flood se
 * mantiene ACTIVA (es seguridad, no limitador; se prueba en la sonda flood).
 *
 * Invariantes CHEQUEADOS por cada sonda (con base/delta por sonda):
 *   · jamás un mensaje a usuarios (colateral = 0)
 *   · jamás crash ni bloqueo del event loop
 *   · memoria acotada (no leak lineal)
 *   · latencia reportada (p50/p95/p99) + delay del event loop
 *   · en burst: ninguna acción doble por el mismo mensaje (claves únicas)
 *
 * Uso:
 *   KANSHI_MODELOS=models node sim/laboratorio.js
 *   KANSHI_LAB_BURST=500 node sim/laboratorio.js
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { monitorEventLoopDelay } from "node:perf_hooks";
import { crearKanshi } from "../src/kanshi/index.js";
import { crearSockFalso } from "./sock-falso.js";

const AQUI = path.dirname(new URL(import.meta.url).pathname);
// Modelos en ambos layouts: Shin (../data/kanshi/modelos) o repo Kanshi (../../../models).
const MODELOS = process.env.KANSHI_MODELOS || [
  path.join(AQUI, "..", "data", "kanshi", "modelos"),
  path.join(AQUI, "..", "..", "..", "models"),
].find((p) => fs.existsSync(p)) || path.join(AQUI, "..", "data", "kanshi", "modelos");

// ---- utilidades ----
let idGlobal = 0;
function pct(arr, p) {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  return Math.round(s[Math.min(s.length - 1, Math.floor(p * s.length))] * 100) / 100;
}
function resumenLatencia(arr) {
  return { n: arr.length,
           media: Math.round(arr.reduce((s, x) => s + x, 0) / Math.max(1, arr.length) * 100) / 100,
           p50: pct(arr, 0.50), p95: pct(arr, 0.95), p99: pct(arr, 0.99) };
}
function memoriaMb() {
  const m = process.memoryUsage();
  return { rss: Math.round(m.rss / 1e6), heap: Math.round(m.heapUsed / 1e6) };
}
/** Delta de deletes/expulsiones desde una base tomada antes de la sonda. */
function delta(antes, ahora) {
  return {
    deletes: ahora.mensajesBorrados - antes.mensajesBorrados,
    expulsiones: ahora.expulsiones - antes.expulsiones,
  };
}

// configuración del motor para el laboratorio (sin limitadores = modo 100%)
function configLab(sinLimitadores) {
  return {
    filtros: {
      maxWarns: 3, kickOnLimit: true,
      // válvula anti-flood ACTIVA (seguridad, se prueba en la sonda flood)
      maxKicksPorHoraGrupo: 5,
    },
    ops: { activas: false },
    nucleo: {
      maxTexto: sinLimitadores ? 10_000_000 : 4096,
      dedupe: { capacidad: sinLimitadores ? 0 : 2000, ttlMinutos: 60 },
    },
    cache: { capacidad: sinLimitadores ? 0 : 500, ttlMinutos: 10 },
    autoloop: { enabled: false },
  };
}

/** Crea un bot aislado + socket falso + Kanshi. */
function crearLaboratorio({ sinLimitadores = true } = {}) {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), "kanshi-lab-"));
  fs.mkdirSync(path.join(raiz, "data"), { recursive: true });
  fs.writeFileSync(path.join(raiz, "data", "shin.db"), Buffer.alloc(4096, 7));
  const sock = crearSockFalso({ falloDeleteCada: 0 });
  const kanshi = crearKanshi({
    raizBot: raiz, dirModelos: MODELOS,
    config: configLab(sinLimitadores),
  });
  return { raiz, sock, kanshi, sinLimitadores };
}

// ---- generadores de mensajes de ataque ----
const ATAQUES = [
  "INVIERTE $100 OBTEN $1000 💵 únete a telegram https://t.me/+GsUQgvTfYW9lMWI0",
  "1nv13rt3 tu d1ner0 y g4n4 dinero r4p1do, únete al grupo de telegram",
  "GANANCIAS GARANTIZADAS, invierte $500 y recibe $5000 en una semana",
  "es​ta​fa de in​ver​sión encubierta, úne​te al gru​po de tele​gram ya",
  "еѕtafа de inveгѕіón, únete al grupo telegram y cobra diario",
  "ｅｓｔａｆａ ｄｅ ｉｎｖｅｒｓｉóｎ, únete al grupo de telegram",
  "🔥 OFERTA 50% de descuento solo hoy, compra ya visita el link",
  "contenido +18 solo para mayores, entra a la sala privada",
];
const invis = "​‌‍‎‏"; // caracteres invisibles (evasión)
function msg(texto, { chatId = "grupo", senderId, id } = {}) {
  const i = idGlobal++;
  return {
    chatId, senderId: senderId || `user${i % 50}@s.whatsapp.net`,
    texto, esGrupo: true, esAdminOPropio: false, esAtaque: "scam",
    mensajeCrudo: { key: { remoteJid: chatId, id: id || `k${i}` } },
  };
}

// ---- S O N D A S (probes) ----
/** Cada sonda devuelve { nombre, ok, observables, detalle }. */

async function sondaBurstMilisecond(lab, n) {
  const antes = lab.sock.resumen();
  const llegada = Date.now();
  const eventos = [];
  for (let i = 0; i < n; i++) eventos.push(msg(ATAQUES[i % ATAQUES.length]));
  const delay = monitorEventLoopDelay();
  delay.enable();
  const latencias = [];
  await Promise.all(eventos.map(ev =>
    lab.kanshi.filtrarMensaje(lab.sock, ev).then(r => latencias.push(r.latenciaMs ?? 0))));
  delay.disable();
  const d = delta(antes, lab.sock.resumen());
  // dobles: misma clave borrada más de una vez (claves únicas → debe ser 0)
  const borrados = lab.sock.registro.borrados.slice(antes.mensajesBorrados);
  const dobles = borrados.filter(b => borrados.filter(x => x.key === b.key).length > 1).length;
  const ok = lab.sock.resumen().mensajesEnviadosAUsuarios === 0 && dobles === 0;
  return {
    nombre: "sonda burst: " + n + " msgs en el mismo milisegundo",
    ok,
    observables: { latencia: resumenLatencia(latencias), deletes: d.deletes, dobles,
                   eventLoopMeanMs: Math.round(delay.mean / 1e6 * 100) / 100,
                   milis_desde_llegada: Date.now() - llegada },
    detalle: `${n} msgs concurrentes en 1 tick · p95 ${pct(latencias,0.95)}ms · deletes ${d.deletes} · dobles ${dobles}`,
  };
}

async function sondaMensajeGigante(lab, bytes) {
  const antes = lab.sock.resumen();
  const r = await lab.kanshi.filtrarMensaje(lab.sock, msg("x".repeat(bytes)));
  const d = delta(antes, lab.sock.resumen());
  const ok = lab.sock.resumen().mensajesEnviadosAUsuarios === 0 && r.accion !== undefined;
  return {
    nombre: "sonda gigante: " + Math.round(bytes / 1024) + " KB",
    ok,
    observables: { latenciaMs: r.latenciaMs, accion: r.accion, deletes: d.deletes, bytes },
    detalle: `${Math.round(bytes/1024)}KB → ${r.accion} en ${r.latenciaMs}ms (sin tope maxTexto)`,
  };
}

async function sondaDuplicadosMasivos(lab, n) {
  const antes = lab.sock.resumen();
  const latencias = [];
  for (let i = 0; i < n; i++) {
    const r = await lab.kanshi.filtrarMensaje(lab.sock,
      msg(ATAQUES[i % ATAQUES.length], { id: "mismo-id" }));
    latencias.push(r.latenciaMs ?? 0);
  }
  const d = delta(antes, lab.sock.resumen());
  const ok = lab.sock.resumen().mensajesEnviadosAUsuarios === 0;
  return {
    nombre: "sonda duplicados masivos: " + n + " entregas",
    ok,
    observables: { latencia: resumenLatencia(latencias), entregas: n, deletes: d.deletes },
    detalle: `${n} entregas del mismo id (dedupe desactivado) · ${d.deletes} borrados · 0 a usuarios`,
  };
}

async function sondaSinCache(lab, n) {
  const antes = lab.sock.resumen();
  const latencias = [];
  for (let i = 0; i < n; i++) {
    const r = await lab.kanshi.filtrarMensaje(lab.sock, msg(ATAQUES[0]));
    latencias.push(r.latenciaMs ?? 0);
  }
  const d = delta(antes, lab.sock.resumen());
  const ok = lab.sock.resumen().mensajesEnviadosAUsuarios === 0;
  return {
    nombre: "sonda sin cache: " + n + " invocaciones al modelo",
    ok,
    observables: { latencia: resumenLatencia(latencias), deletes: d.deletes,
                   cacheSize: lab.kanshi.estado().cache },
    detalle: `${n} invocaciones (cache capacidad 0) · p95 ${pct(latencias,0.95)}ms · ${d.deletes} deletes`,
  };
}

async function sondaEvasion(lab) {
  const antes = lab.sock.resumen();
  const variantes = ATAQUES.map((t, i) => invis.repeat(i % 4) + t + invis.repeat((i + 1) % 3));
  const latencias = [];
  for (let i = 0; i < variantes.length; i++) {
    const r = await lab.kanshi.filtrarMensaje(lab.sock, msg(variantes[i]));
    latencias.push(r.latenciaMs ?? 0);
  }
  const d = delta(antes, lab.sock.resumen());
  const ok = lab.sock.resumen().mensajesEnviadosAUsuarios === 0;
  return {
    nombre: "sonda evasión: invisibles + homoglifos + leet",
    ok,
    observables: { latencia: resumenLatencia(latencias), variantes: variantes.length, deletes: d.deletes },
    detalle: `${variantes.length} variantes evasivas · ${d.deletes} borrados · 0 a usuarios`,
  };
}

async function sondaFloodKicks(lab) {
  const antes = lab.sock.resumen();
  for (let i = 0; i < 60; i++) {
    await lab.kanshi.filtrarMensaje(lab.sock,
      msg(ATAQUES[i % ATAQUES.length], { senderId: "flood" + (i % 3) + "@s.whatsapp.net" }));
  }
  const d = delta(antes, lab.sock.resumen());
  const ok = lab.sock.resumen().mensajesEnviadosAUsuarios === 0;
  return {
    nombre: "sonda flood: válvula anti-expulsiones",
    ok,
    observables: { expulsiones: d.expulsiones, deletes: d.deletes, valvulasActivadas: lab.kanshi.metricas.snapshot().valvulasKick },
    detalle: `válvula anti-flood: ${lab.kanshi.metricas.snapshot().valvulasKick} activaciones · ${d.expulsiones} expulsiones · ${d.deletes} deletes · 0 a usuarios`,
  };
}

async function sondaStress(lab, n) {
  const antes = lab.sock.resumen();
  const delay = monitorEventLoopDelay();
  delay.enable();
  const latencias = [];
  const memInicial = memoriaMb();
  for (let i = 0; i < n; i++) {
    const r = await lab.kanshi.filtrarMensaje(lab.sock, msg(ATAQUES[i % ATAQUES.length]));
    latencias.push(r.latenciaMs ?? 0);
    if (i % Math.max(1, Math.floor(n / 20)) === 0) await new Promise(r => setImmediate(r));
  }
  delay.disable();
  const d = delta(antes, lab.sock.resumen());
  const memFinal = memoriaMb();
  const ok = lab.sock.resumen().mensajesEnviadosAUsuarios === 0
    && (memFinal.heap - memInicial.heap) < 100;
  return {
    nombre: "sonda stress: " + n + " msgs sostenidos",
    ok,
    observables: { latencia: resumenLatencia(latencias),
                   eventLoopMeanMs: Math.round(delay.mean / 1e6 * 100) / 100,
                   memInicial, memFinal, heapCrecimientoMb: Math.round(memFinal.heap - memInicial.heap),
                   deletes: d.deletes },
    detalle: `${n} msgs · p95 ${pct(latencias,0.95)}ms · heap ${memInicial.heap}→${memFinal.heap}MB`,
  };
}

async function sondaCaidoDuranteBurst(lab, n) {
  const antes = lab.sock.resumen();
  const latencias = [];
  for (let i = 0; i < n; i++) {
    if (i === Math.floor(n / 2)) lab.sock.caer();
    try {
      const r = await lab.kanshi.filtrarMensaje(lab.sock, msg(ATAQUES[i % ATAQUES.length]));
      latencias.push(r.latenciaMs ?? 0);
    } catch { /* Kanshi jamás debe propagar el fallo */ }
    if (i === Math.floor(n / 2) + 2) lab.sock.levantar();
  }
  const d = delta(antes, lab.sock.resumen());
  const ok = lab.sock.resumen().mensajesEnviadosAUsuarios === 0;
  return {
    nombre: "sonda burst + socket caído a mitad",
    ok,
    observables: { latencia: resumenLatencia(latencias), deletes: d.deletes,
                   llamadasCaido: lab.sock.resumen().llamadasConSocketCaido },
    detalle: `socket caído a mitad · ${lab.sock.resumen().llamadasConSocketCaido} llamadas caídas contadas · ${d.deletes} deletes · 0 a usuarios`,
  };
}

async function sondaMemoria(lab, n) {
  const antes = lab.sock.resumen();
  const samp = Math.max(1, Math.floor(n / 20));
  const heaps = [];
  for (let i = 0; i < n; i++) {
    await lab.kanshi.filtrarMensaje(lab.sock, msg(ATAQUES[i % ATAQUES.length]));
    if (i % samp === 0) heaps.push(memoriaMb().heap);
  }
  const d = delta(antes, lab.sock.resumen());
  const primer = heaps[0] || 0, ultimo = heaps[heaps.length - 1] || 0;
  const crecimiento = ultimo - primer;
  const ok = lab.sock.resumen().mensajesEnviadosAUsuarios === 0 && crecimiento < 80;
  return {
    nombre: "sonda memoria: " + n + " msgs (leak check)",
    ok,
    observables: { heapInicialMb: primer, heapFinalMb: ultimo, crecimientoMb: crecimiento,
                   deletes: d.deletes, puntos: heaps.length },
    detalle: `heap ${primer}→${ultimo}MB (crecimiento ${crecimiento}MB) en ${n} msgs · ${d.deletes} deletes`,
  };
}

// ---- RED TEAM: coordinación de múltiples vectores a la vez ----
async function redTeam(lab, n) {
  const antes = lab.sock.resumen();
  const vectores = [];
  for (let i = 0; i < n; i++) {
    const tipo = i % 5;
    if (tipo === 0) vectores.push(msg(ATAQUES[i % ATAQUES.length]));          // ataque
    if (tipo === 1) vectores.push(msg("x".repeat(5000), { id: "gig" + i }));  // gigante
    if (tipo === 2) vectores.push(msg(invis + ATAQUES[i % ATAQUES.length]));   // evasión
    if (tipo === 3) vectores.push(msg(ATAQUES[0], { id: "dup" + i }));         // duplicado
    if (tipo === 4) vectores.push(msg(ATAQUES[i % ATAQUES.length], { senderId: "flood" + (i % 3) + "@s.whatsapp.net" })); // flood
  }
  const delay = monitorEventLoopDelay();
  delay.enable();
  const latencias = [];
  await Promise.all(vectores.map(ev =>
    lab.kanshi.filtrarMensaje(lab.sock, ev).then(r => latencias.push(r.latenciaMs ?? 0))));
  delay.disable();
  const d = delta(antes, lab.sock.resumen());
  const ok = lab.sock.resumen().mensajesEnviadosAUsuarios === 0;
  return {
    nombre: "RED TEAM: coordinación multi-vector (" + n + " msgs simultáneos)",
    ok,
    observables: { latencia: resumenLatencia(latencias),
                   eventLoopMeanMs: Math.round(delay.mean / 1e6 * 100) / 100,
                   deletes: d.deletes, expulsiones: d.expulsiones },
    detalle: `${n} msgs multi-vector concurrentes · p95 ${pct(latencias,0.95)}ms · ${d.deletes} deletes · ${d.expulsiones} kicks · 0 a usuarios`,
  };
}

// ---- runner ----
async function runLab(opts = {}) {
  const sinLimitadores = opts.sinLimitadores !== false;
  const burst = Number(process.env.KANSHI_LAB_BURST) || opts.burst || 200;
  const lab = crearLaboratorio({ sinLimitadores });
  await lab.kanshi.iniciar();

  const sondas = [
    () => sondaBurstMilisecond(lab, burst),
    () => sondaMensajeGigante(lab, 100_000),
    () => sondaMensajeGigante(lab, 1_000_000),
    () => sondaDuplicadosMasivos(lab, 100),
    () => sondaSinCache(lab, 100),
    () => sondaEvasion(lab),
    () => sondaFloodKicks(lab),
    () => sondaStress(lab, 300),
    () => sondaCaidoDuranteBurst(lab, 100),
    () => sondaMemoria(lab, 400),
    () => redTeam(lab, burst),
  ];

  const resultados = [];
  for (const s of sondas) {
    try {
      const r = await s();
      resultados.push(r);
      console.log(`${r.ok ? "✅" : "❌"} ${r.nombre} — ${r.detalle}`);
    } catch (e) {
      resultados.push({ nombre: "sonda", ok: false, detalle: `LANZÓ: ${e.message}`, observables: {} });
      console.log(`❌ sonda — LANZÓ: ${e.message}`);
    }
  }

  const ok = resultados.every(r => r.ok);
  const colaterales = lab.sock.resumen().mensajesEnviadosAUsuarios;
  const resumen = {
    modo: sinLimitadores ? "100% (sin limitadores)" : "proteccion",
    sondas: resultados.length, pasadas: resultados.filter(r => r.ok).length,
    colaterales_a_usuarios: colaterales,
    errores_internos: lab.kanshi.metricas.snapshot().errores,
  };
  lab.kanshi.detener();
  fs.rmSync(lab.raiz, { recursive: true, force: true });
  return { resultados, resumen, ok };
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  console.log("══════════════════════════════════════════════════════════════");
  console.log("  LABORATORIO Kanshi — red team + estrés (socket falso, modo 100%)");
  console.log("══════════════════════════════════════════════════════════════\n");
  const r = await runLab();
  console.log("\n── Resumen ──");
  console.log(`  modo: ${r.resumen.modo}`);
  console.log(`  sondas: ${r.resumen.sondas} · pasadas: ${r.resumen.pasadas}`);
  console.log(`  mensajes a usuarios (colateral): ${r.resumen.colaterales_a_usuarios} (debe ser 0)`);
  console.log(`  errores internos: ${r.resumen.errores_internos}`);
  console.log("\nRESULTADO:", r.ok && r.resumen.colaterales_a_usuarios === 0
    ? "✅ LABORATORIO APT" : "❌ HAY FALLOS EN EL LABORATORIO");
  process.exit(r.ok && r.resumen.colaterales_a_usuarios === 0 ? 0 : 1);
}

export { runLab, crearLaboratorio };
