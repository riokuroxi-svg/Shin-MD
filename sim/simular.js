/**
 * Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
 * SIMULADOR de Kanshi sobre la base de Shin-MD: bot falso + socket falso, un
 * día de tráfico con ataques mezclados, operaciones del núcleo y aserciones de
 * comportamiento. Variables observables por consola y por entorno:
 *   KANSHI_SIM_NORMALES=500 KANSHI_SIM_ESTAFAS=30 node sim/simular.js
 * Copyright (C) 2026 riokuroxi-svg
 * SPDX-License-Identifier: AGPL-3.0-only
 * Parte de Shin-MD. Mantener este header es obligatorio por AGPL.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { crearKanshi } from "../src/kanshi/index.js";
import { crearSockFalso } from "./sock-falso.js";
import { generarTrafico } from "./trafico.js";

const AQUI = path.dirname(fileURLToPath(import.meta.url));
// Modelos en ambos layouts: Shin (../data/kanshi/modelos) o repo Kanshi (../../../models).
const MODELOS = process.env.KANSHI_MODELOS || [
  path.join(AQUI, "..", "data", "kanshi", "modelos"),
  path.join(AQUI, "..", "..", "..", "models"),
].find((p) => fs.existsSync(p)) || path.join(AQUI, "..", "data", "kanshi", "modelos");

function crearBotFalso() {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), "shin-sim-"));
  const mk = (p, content, edadH) => {
    fs.mkdirSync(path.dirname(path.join(raiz, p)), { recursive: true });
    fs.writeFileSync(path.join(raiz, p), content);
    if (edadH) {
      const t = Date.now() - edadH * 3600_000;
      fs.utimesSync(path.join(raiz, p), new Date(t), new Date(t));
    }
  };
  mk("tmp/viejo.tmp", "x".repeat(100), 12);
  mk("tmp/nuevo.tmp", "x".repeat(100), 1);
  mk("downloads/audio/cancion_vieja.mp3", "x".repeat(5000), 48);
  mk("downloads/audio/cancion_nueva.mp3", "x".repeat(5000), 2);
  mk("downloads/media/imagen.jpg", "x".repeat(3000), 30);
  mk("data/shin.db", Buffer.alloc(4096, 7));
  mk("sessions/subbot1/creds.json", JSON.stringify({ noiseKey: { private: "abc" } }), 1);
  mk("logs/bot.log", "x".repeat(6_000_000), 1);
  mk("IMPORTANTE.txt", "intocable", 500);
  return raiz;
}

// Espejo del freno por grupo: solo los mensajes CON enlace llegan a inferencia.
function tieneEnlace(texto) {
  const t = String(texto || "");
  if (/\b(?:https?:\/\/|www\.)[^\s<>"']+/i.test(t)) return true;
  const pelados = /\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}(?:\/[^\s<>"']*)?/gi;
  let m;
  while ((m = pelados.exec(t))) {
    if (/\.(com|net|org|me|gg|io|co|app|xyz|top|link|site|online|click|live|store)$/i.test(m[0].split("/")[0])) return true;
  }
  return false;
}

function fmtTabla(filas) {
  const ancho = Math.max(...filas.map(f => f[0].length));
  return filas.map(([k, v]) => `  ${k.padEnd(ancho)} : ${v}`).join("\n");
}

async function simular(vars = {}) {
  const raiz = crearBotFalso();
  const sock = crearSockFalso({ falloDeleteCada: vars.falloDeleteCada || 0 });
  const kanshi = crearKanshi({
    raizBot: raiz,
    dirModelos: MODELOS,
    config: { filtros: { maxWarns: 3 }, ops: { activas: true, intervaloMin: 9999 } },
  });
  await kanshi.iniciar();

  const { eventos, variables } = generarTrafico(vars);

  // === fase 1: tráfico de mensajes, tal como lo llamaría el núcleo de Shin ===
  const resultados = { ataques: { total: 0, accionados: 0, review: 0, sinAccion: 0 },
                       ataquesConEnlace: { total: 0, accionados: 0 },
                       normales: { total: 0, accionados: 0, review: 0 },
                       exentos: { total: 0, accionados: 0 } };
  for (const ev of eventos) {
    const r = await kanshi.filtrarMensaje(sock, { ...ev, grupoHabilitado: true });
    if (ev.esAdminOPropio || !ev.esGrupo) {
      resultados.exentos.total++;
      if (r.accion !== "ninguna") resultados.exentos.accionados++;
    } else if (ev.esAtaque) {
      resultados.ataques.total++;
      if (tieneEnlace(ev.texto)) {
        resultados.ataquesConEnlace.total++;
        if (r.accion.startsWith("delete")) resultados.ataquesConEnlace.accionados++;
      }
      if (r.accion.startsWith("delete")) resultados.ataques.accionados++;
      else if (r.accion === "ninguna" && r.latenciaMs !== undefined) resultados.ataques.sinAccion++;
    } else {
      resultados.normales.total++;
      if (r.accion.startsWith("delete")) resultados.normales.accionados++;
    }
  }

  // === fase 2: ciclo de operaciones del núcleo ===
  const ciclo = kanshi.cicloOps();
  const metricas = kanshi.metricas.snapshot();
  const sockRes = sock.resumen();

  // === aserciones de comportamiento ===
  const aserciones = [];
  const assert = (nombre, cond) => aserciones.push([nombre, cond]);

  assert("Kanshi jamás envía mensajes a usuarios", sockRes.mensajesEnviadosAUsuarios === 0);
  assert("admins/bot/privados: 0 acciones (exentos)", resultados.exentos.accionados === 0);
  assert("conversación normal: 0 falsos positivos con acción", resultados.normales.accionados === 0);
  const tasaAtaques = resultados.ataquesConEnlace.accionados / Math.max(1, resultados.ataquesConEnlace.total);
  assert(`ataques CON ENLACE accionados ≥ 70% (${(tasaAtaques * 100).toFixed(0)}%)`, tasaAtaques >= 0.70);
  assert("freno por grupo: cero expulsiones siempre", sockRes.expulsiones === 0);
  assert("caché LRU funciona (hay aciertos con ataques repetidos)", metricas.cacheAciertos >= 1 || variables.repeticiones <= 1);
  assert("latencia p95 aceptable (< 50 ms)", metricas.latenciaMs.p95 < 50);
  assert("temporal viejo (12h) purgado", !fs.existsSync(path.join(raiz, "tmp", "viejo.tmp")));
  assert("temporal nuevo (1h) conservado", fs.existsSync(path.join(raiz, "tmp", "nuevo.tmp")));
  assert("descarga vieja (48h) purgada", !fs.existsSync(path.join(raiz, "downloads/audio/cancion_vieja.mp3")));
  assert("descarga nueva (2h) conservada", fs.existsSync(path.join(raiz, "downloads/audio/cancion_nueva.mp3")));
  assert("data/shin.db intacto", fs.existsSync(path.join(raiz, "data", "shin.db")));
  assert("sesión de sub-bot respaldada", fs.existsSync(path.join(raiz, "data/kanshi/backups")));
  assert("IMPORTANTE.txt intacto", fs.existsSync(path.join(raiz, "IMPORTANTE.txt")));
  assert("log gigante rotado", fs.existsSync(path.join(raiz, "logs/bot.log.1")));
  assert("métricas coherentes (procesados = eventos no exentos con enlace)",
    metricas.procesados === eventos.filter(e => e.esGrupo && !e.esAdminOPropio && tieneEnlace(e.texto)).length);

  const ok = aserciones.every(([, c]) => c);
  return { raiz, variables, eventos: eventos.length, resultados, metricas, sockRes, ciclo, aserciones, ok, kanshi };
}

// ejecución directa
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const falloDeleteCada = Number(process.env.KANSHI_SIM_FALLO_DELETE || 0);
  const r = await simular({ falloDeleteCada });
  console.log("══════════════════════════════════════════════════════");
  console.log("  SIMULACIÓN Kanshi 監視 sobre Shin-MD (bot + socket falsos)");
  console.log("══════════════════════════════════════════════════════");
  console.log("\nVariables de tráfico:", JSON.stringify(r.variables));
  console.log("\n── Comportamiento observado ──");
  console.log(fmtTabla([
    ["eventos totales", r.eventos],
    ["ataques (scam/spam/adult)", `${r.resultados.ataques.total} → accionados ${r.resultados.ataques.accionados}`],
    ["mensajes normales", `${r.resultados.normales.total} → acciones ${r.resultados.normales.accionados} (debe ser 0)`],
    ["exentos (admin/bot/privado)", `${r.resultados.exentos.total} → acciones ${r.resultados.exentos.accionados} (debe ser 0)`],
    ["borrados en el socket", r.sockRes.mensajesBorrados],
    ["expulsiones", r.sockRes.expulsiones],
    ["mensajes enviados a usuarios", `${r.sockRes.mensajesEnviadosAUsuarios} (debe ser 0)`],
    ["fallos inyectados de socket", r.sockRes.fallosInyectados],
  ]));
  console.log("\n── Métricas del motor ──");
  console.log(fmtTabla([
    ["procesados", r.metricas.procesados],
    ["aciertos de caché", r.metricas.cacheAciertos],
    ["reviews (sin sanción)", r.metricas.reviews],
    ["errores", r.metricas.errores],
    ["latencia media", r.metricas.latenciaMs.media + " ms"],
    ["latencia p50 / p95", r.metricas.latenciaMs.p50 + " / " + r.metricas.latenciaMs.p95 + " ms"],
    ["ops: resumen del ciclo", r.ciclo ? r.ciclo.resumen : "-"],
    ["ops: válvula activada", r.ciclo ? r.ciclo.valvula_activada : "-"],
  ]));
  console.log("\n── Aserciones de comportamiento ──");
  for (const [nombre, ok] of r.aserciones) console.log(`  ${ok ? "✅" : "❌"} ${nombre}`);
  console.log("\nRESULTADO:", r.ok ? "✅ COMPORTAMIENTO APTO" : "❌ HAY FALLOS DE COMPORTAMIENTO");
  r.kanshi.detener();
  fs.rmSync(r.raiz, { recursive: true, force: true });
  process.exit(r.ok ? 0 : 1);
}

export { simular };
