/**
 * Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
 * SIMULACIÓN ACELERADA DE VARIOS DÍAS — comportamiento de Kanshi a lo largo de
 * varios días (deriva, strikes, ops, memoria, disco, bucle de deriva).
 * Copyright (C) 2026 riokuroxi-svg
 * SPDX-License-Identifier: AGPL-3.0-only
 * Parte de Shin-MD. Mantener este header es obligatorio por AGPL.
 *
 * Aprovecha el laboratorio (socket falso + bot aislado) para COMPRESSAR varios
 * días en segundos: cada "día" inyecta tráfico, corre ciclos de ops, acumula
 * feedback del admin, envejece artefactos (logs/descargas/temps) para que la
 * poda y rotación actúen, y mide la evolución.
 *
 * Observables por día:
 *   · tráfico: procesados, deletes, reviews, errores
 *   · strikes: usuarios registrados (debe quedar acotado — poda)
 *   · deriva: histProbs del modelo
 *   · bucle de deriva: feedback pendiente vs umbral de reentreno
 *   · recursos: heap (RAM), tamaño data/kanshi (disco), latencia p95, event-loop
 *
 * Invariantes (sempre):
 *   · 0 mensajes a usuarios (colateral)
 *   · memoria acotada (no leak a lo largo de los días)
 *   · strikes acotados (no crece sin control)
 *   · no crash, latencia p95 acotada
 *
 * Uso:
 *   KANSHI_MODELOS=models node sim/simulacion_dias.js
 *   KANSHI_SIM_DIAS=10 KANSHI_SIM_MSG_POR_DIA=200 node sim/simulacion_dias.js
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { monitorEventLoopDelay } from "node:perf_hooks";
import { execFileSync } from "node:child_process";
import { crearKanshi } from "../src/kanshi/index.js";
import { crearSockFalso } from "./sock-falso.js";

const AQUI = path.dirname(new URL(import.meta.url).pathname);
// Modelos en ambos layouts: Shin (../data/kanshi/modelos) o repo Kanshi (../../../models).
const MODELOS = process.env.KANSHI_MODELOS || [
  path.join(AQUI, "..", "data", "kanshi", "modelos"),
  path.join(AQUI, "..", "..", "..", "models"),
].find((p) => fs.existsSync(p)) || path.join(AQUI, "..", "data", "kanshi", "modelos");

const DIAS = Number(process.env.KANSHI_SIM_DIAS) || 7;
const MSG_POR_DIA = Number(process.env.KANSHI_SIM_MSG_POR_DIA) || 150;
const OPS_POR_DIA = Number(process.env.KANSHI_SIM_OPS_POR_DIA) || 4;

// ---- generadores de tráfico ----
const NORMALES = [
  "buenos días a todos", "hola, ¿cómo están?", "¿alguien vio el partido?",
  "jajaja qué buen meme", "gracias por la ayuda", "¿qué hora es la reunión?",
  "yo llevo el refresco", "buena esa", "mi correo es juan@gmail.com",
  "el sábado es la fiesta, no pueden faltar", "jaja no manches",
  "¿pasas la ubicación?", "ya casi llego", "buenas noches grupo",
];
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
let idG = 0;
function msg(texto, { senderId, esAtaque } = {}) {
  const i = idG++;
  return {
    chatId: "grupo-dias",
    senderId: senderId || `user${i % 60}@s.whatsapp.net`,
    texto, esGrupo: true, esAdminOPropio: false, esAtaque,
    mensajeCrudo: { key: { remoteJid: "grupo-dias", id: `k${i}` } },
  };
}

// ---- tamaño de data/kanshi (disco usado por Kanshi) ----
function tamañoKanshiMb(raiz) {
  const dir = path.join(raiz, "data", "kanshi");
  let bytes = 0;
  if (fs.existsSync(dir)) {
    for (const f of fs.readdirSync(dir)) {
      const p = path.join(dir, f);
      try { bytes += fs.statSync(p).size; } catch { /* nada */ }
    }
  }
  return Math.round(bytes / 1e6 * 10) / 10;
}
function libreMb(raiz) {
  try { const st = fs.statfsSync(raiz); return Math.round(st.bavail * st.bsize / 1e6); }
  catch { return null; }
}

/** Crea un shin.db SQLite REAL (no un buffer falso) para que el guardián lo
 *  respalde/verifique sin ruido. */
function dbReal(dbPath) {
  try {
    execFileSync("sqlite3", [dbPath,
      "CREATE TABLE sesion (k TEXT, v TEXT); INSERT INTO sesion VALUES ('auth','x');"]);
  } catch {
    fs.writeFileSync(dbPath, Buffer.concat(
      [Buffer.from("SQLite format 3\u0000", "latin1"), Buffer.alloc(2048, 1)]));
  }
}

// ---- envejecer artefactos (para que poda/rotación actúen) ----
function envejecer(p, horas) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, "x".repeat(1000));
  const t = Date.now() - horas * 3600_000;
  fs.utimesSync(p, new Date(t), new Date(t));
}

async function runSimulacion() {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), "kanshi-dias-"));
  for (const d of ["tmp", "downloads/audio", "downloads/media", "data", "logs"])
    fs.mkdirSync(path.join(raiz, d), { recursive: true });
  dbReal(path.join(raiz, "data", "shin.db"));

  const sock = crearSockFalso({ falloDeleteCada: 0 });
  const kanshi = crearKanshi({
    raizBot: raiz, dirModelos: MODELOS,
    config: {
      filtros: { maxWarns: 3, kickOnLimit: true, maxKicksPorHoraGrupo: 5 },
      ops: { activas: true, intervaloMin: 30, maxBorradosPorCiclo: 200, minDiscoMb: 50 },
      autoloop: { enabled: true, mode: "full", cooldown_hours: 0,
                  min_free_mb: 0, max_ram_mb: 0, check_interval_min: 999 }, // scheduler no auto-corre
    },
  });
  await kanshi.iniciar();

  const daily = [];
  const delay = monitorEventLoopDelay();
  delay.enable();

  for (let dia = 1; dia <= DIAS; dia++) {
    // Simular el "rolling" de la ventana de velocidad (120s): al start de cada
    // día vaciamos los timestamps de velocidad (los strikes/count PERSISTEN).
    // En producción la ventana rueda por sí sola; en el sim acelerado la
    // simulamos para que el anti-raid no se active por la compresión temporal.
    if (dia > 1 && kanshi.runtime?.contexto?.msgs) {
      kanshi.runtime.contexto.msgs.clear();
    }
    // proporción de ataques creciente (ver deriva): 15% → 45%
    const ratio = 0.15 + (dia / DIAS) * 0.30;
    const nAtaques = Math.round(MSG_POR_DIA * ratio);
    const latencias = [];
    let procesados = 0, deletesDia = 0;

    // --- tráfico del día (mezclado) ---
    const eventos = [];
    for (let i = 0; i < MSG_POR_DIA; i++) {
      if (i < nAtaques) eventos.push(msg(ATAQUES[i % ATAQUES.length], { esAtaque: "scam", senderId: `atk${i % 8}@s.whatsapp.net` }));
      else eventos.push(msg(NORMALES[i % NORMALES.length]));
    }
    for (const ev of eventos) {
      const r = await kanshi.filtrarMensaje(sock, ev);
      latencias.push(r.latenciaMs ?? 0);
      procesados++;
      if (r.accion && r.accion.startsWith("delete")) deletesDia++;
    }

    // --- ciclos de ops (simulando la ejecución cada intervalo) ---
    let cicloResumen = "";
    for (let c = 0; c < OPS_POR_DIA; c++) {
      const rc = kanshi.cicloOps();
      if (rc) cicloResumen = rc.resumen;
      // envejecer artefactos para que poda/rotación actúen
      envejecer(path.join(raiz, "logs", "bot.log"), 2);
      envejecer(path.join(raiz, "tmp", "viejo.tmp"), 12);
      envejecer(path.join(raiz, "downloads/audio", "cancion_vieja.mp3"), 48);
    }

    // --- feedback del admin (bucle de deriva): marcar algunos silent_delete ---
    for (let f = 0; f < Math.max(1, Math.round(MSG_POR_DIA * 0.05)); f++) {
      kanshi.enviarFeedback({ texto: ATAQUES[f % ATAQUES.length] + " " + f, tarea: "scam", etiqueta: 1 });
    }

    // --- observables del día ---
    const m = kanshi.metricas.snapshot();
    const st = kanshi.strikes.estadisticas();
    const feedbackPend = fs.existsSync(path.join(raiz, "data", "feedback.jsonl"))
      ? fs.readFileSync(path.join(raiz, "data", "feedback.jsonl"), "utf8").trim().split("\n").filter(Boolean).length
      : 0;
    daily.push({
      dia, procesados, deletesDia,
      reviews: m.reviews, inocentes: m.inocentes, errores: m.errores,
      strikesUsuarios: st.usuarios,
      feedbackPend,
      histProbs: m.histProbs,
      memoryMb: Math.round(process.memoryUsage().heapUsed / 1e6),
      kanshiMb: tamañoKanshiMb(raiz),
      libreMb: libreMb(raiz),
      latenciaP95: Math.round(pct(latencias, 0.95) * 100) / 100,
      ciclo: cicloResumen.slice(0, 40),
    });
    console.log(`Día ${dia}: ${procesados} msgs · deletes ${deletesDia} · strikes ${st.usuarios} · feedback ${feedbackPend} · `
      + `heap ${daily[daily.length - 1].memoryMb}MB · kanshi ${daily[daily.length - 1].kanshiMb}MB · p95 ${daily[daily.length - 1].latenciaP95}ms`);
  }
  delay.disable();

  // --- invariantes ---
  const colaterales = sock.resumen().mensajesEnviadosAUsuarios;
  const memPrimer = daily[0].memoryMb, memUltimo = daily[daily.length - 1].memoryMb;
  const memCrecimiento = memUltimo - memPrimer;
  const maxStrikes = Math.max(...daily.map(d => d.strikesUsuarios));
  const maxP95 = Math.max(...daily.map(d => d.latenciaP95));
  const feedbackTotal = daily[daily.length - 1].feedbackPend;
  const umbral = 200;

  const invariantes = [
    ["0 mensajes a usuarios cada día", colaterales === 0],
    ["memoria acotada (crecimiento < 80MB)", memCrecimiento < 80],
    ["strikes acotados (< 4× msgs/dia)", maxStrikes < MSG_POR_DIA * 4],
    ["latencia p95 acotada (< 200ms)", maxP95 < 200],
    ["no crash (errores controlados)", daily.every(d => d.errores < MSG_POR_DIA)],
  ];

  kanshi.detener();
  fs.rmSync(raiz, { recursive: true, force: true });

  return { DIAS, MSG_POR_DIA, daily, colaterales, memCrecimiento, maxStrikes, maxP95,
           feedbackTotal, umbral, invariantes, ok: invariantes.every(([, v]) => v) };
}

function pct(arr, p) {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(p * s.length))];
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  console.log("══════════════════════════════════════════════════════════════");
  console.log(`  SIMULACIÓN ACELERADA — ${DIAS} días · ${MSG_POR_DIA} msgs/día · ops ${OPS_POR_DIA}/día`);
  console.log("══════════════════════════════════════════════════════════════\n");
  const r = await runSimulacion();

  console.log("\n── Evolución por día ──");
  console.log("  día | msgs | del | strikes | feedback | heap | kanshi | p95");
  for (const d of r.daily) {
    console.log(`  ${String(d.dia).padStart(3)} | ${String(d.procesados).padStart(4)} | ${String(d.deletesDia).padStart(3)} | `
      + `${String(d.strikesUsuarios).padStart(6)} | ${String(d.feedbackPend).padStart(7)} | `
      + `${String(d.memoryMb).padStart(4)}MB | ${String(d.kanshiMb).padStart(6)}MB | ${d.latenciaP95}ms`);
  }

  console.log("\n── Deriva del modelo (histProbs, buckets alta probabilidad) ──");
  for (const d of r.daily) {
    const alta = d.histProbs.slice(7).reduce((s, x) => s + x, 0);
    console.log(`  día ${d.dia}: fracción alta-prob = ${(alta * 100).toFixed(1)}%  [${d.histProbs.join(",")}]`);
  }

  console.log("\n── Bucle de deriva (feedback vs umbral) ──");
  console.log(`  feedback acumulado: ${r.feedbackTotal} / umbral ${r.umbral} → reentreno necesario en ${r.umbral / Math.max(1, r.feedbackTotal / r.DIAS | 0) | 0} día(s) aproximado`);

  console.log("\n── Invariantes ──");
  for (const [n, v] of r.invariantes) console.log(`  ${v ? "✅" : "❌"} ${n}`);
  console.log(`\nRESULTADO: ${r.ok ? "✅ SIMULACIÓN DE DÍAS APT" : "❌ HAY FALLOS EN LA SIMULACIÓN"}`);
  process.exit(r.ok ? 0 : 1);
}
