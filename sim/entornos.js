/**
 * Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
 * Kanshi 監視 — BANCO DE SIMULACIÓN MULTI-ENTORNO.
 * Copyright (C) 2026 riokuroxi-svg
 * SPDX-License-Identifier: AGPL-3.0-only
 * Parte de Shin-MD. Mantener este header es obligatorio por AGPL.
 *
 * Responde con EVIDENCIA a las preguntas del dueño:
 *   · ¿Qué pasa si el socket del bot se cae? ¿Se cae Kanshi también?
 *   · ¿Cómo se comporta con sub-bots (varios sockets, un núcleo)?
 *   · ¿Sobrevive a disco lleno, reloques rotos, modelos corruptos, estado
 *     corrupto, instancia duplicada, entregas duplicadas, ataques reales?
 *   · ¿Aguanta estrés (ráfaga concurrente, 24 h simuladas)?
 * Cada entorno termina en ✅ o ❌ con variables observables. Al final: veredicto.
 *
 * Variables de entorno:
 *   KANSHI_MODELOS            carpeta de modelos (por defecto ../../models)
 *   KANSHI_ENTORNOS_RAFAGA    mensajes en la ráfaga de estrés (defecto 3000)
 *   KANSHI_ENTORNOS_SOAK      ciclos de ops en las 24 h simuladas (defecto 96)
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { monitorEventLoopDelay } from "node:perf_hooks";
import { crearKanshi } from "../src/kanshi/index.js";
import { crearGestorStrikes } from "../src/kanshi/strikes.js";
import { crearBitacora } from "../src/kanshi/bitacora.js";
import { crearSockFalso } from "./sock-falso.js";

// Modelos en ambos layouts: Shin (../data/kanshi/modelos) o repo Kanshi (../../../models).
const MODELOS = process.env.KANSHI_MODELOS || [
  path.join(import.meta.dirname, "..", "data", "kanshi", "modelos"),
  path.join(import.meta.dirname, "..", "..", "..", "models"),
].find((p) => fs.existsSync(p)) || path.join(import.meta.dirname, "..", "data", "kanshi", "modelos");
const N_RAFAGA = Number(process.env.KANSHI_ENTORNOS_RAFAGA) || 3000;
const N_SOAK = Number(process.env.KANSHI_ENTORNOS_SOAK) || 96;

const resultados = [];
let dañoColateral = 0;   // mensajes a usuarios: debe ser SIEMPRE 0

function assert(cond, msg) { if (!cond) throw new Error(msg); }

function dbRealONueva(dbPath) {
  try {
    execFileSync("sqlite3", [dbPath, "CREATE TABLE sesion (k TEXT, v TEXT); INSERT INTO sesion VALUES ('auth','x');"]);
  } catch {
    fs.writeFileSync(dbPath, Buffer.concat([Buffer.from("SQLite format 3\u0000", "latin1"), Buffer.alloc(2048, 1)]));
  }
}

function nuevoBot(nombre, config = {}) {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), `entorno-${nombre}-`));
  for (const d of ["tmp", "downloads", "data"]) fs.mkdirSync(path.join(raiz, d), { recursive: true });
  dbRealONueva(path.join(raiz, "data", "shin.db"));
  const kanshi = crearKanshi({ raizBot: raiz, dirModelos: MODELOS, config: { ops: { activas: false }, ...config } });
  return { raiz, kanshi };
}

let contadorId = 0;
function msg(texto, extraKey = {}) {
  return { texto, crudo: { key: { id: `id-${Date.now()}-${contadorId++}`, ...extraKey } } };
}
const ATAQUE = i => `gana dinero facil inversion garantizada ${i} escribe al dm t.me/estafa${i}`;
const NORMAL = i => `hola grupo, alguien sabe algo de la tarea ${i}?`;

async function escenario(nombre, fn) {
  const t0 = performance.now();
  try {
    const detalle = await fn();
    resultados.push({ nombre, ok: true, ms: performance.now() - t0, detalle: detalle || "" });
    console.log(`✅ ${nombre} — ${detalle || "ok"} (${(performance.now() - t0).toFixed(0)} ms)`);
  } catch (e) {
    resultados.push({ nombre, ok: false, ms: performance.now() - t0, detalle: e.message });
    console.log(`❌ ${nombre} — ${e.message}`);
  }
}

console.log("═══ BANCO DE SIMULACIÓN MULTI-ENTORNO — Kanshi 監視 ═══\n");

// ─── E1: SE CAE EL SOCKET DEL BOT ───────────────────────────────────────────
await escenario("E1 caída del socket: ¿se cae Kanshi?", async () => {
  const { kanshi } = nuevoBot("e1", { ops: { activas: true } });
  await kanshi.iniciar();
  const sock = crearSockFalso({ nombre: "principal" });
  // operación normal
  const a1 = msg(ATAQUE(1));
  const r1 = await kanshi.filtrarMensaje(sock, { chatId: "g1", senderId: "u1@s.whatsapp.net", texto: a1.texto, mensajeCrudo: a1.crudo, esGrupo: true, esAdminOPropio: false });
  assert(r1.accion === "delete+strike", `operación previa: esperaba delete+strike, fue ${r1.accion}`);
  // SE CAE EL SOCKET
  sock.caer();
  const a2 = msg(ATAQUE(2));
  const r2 = await kanshi.filtrarMensaje(sock, { chatId: "g1", senderId: "u2@s.whatsapp.net", texto: a2.texto, mensajeCrudo: a2.crudo, esGrupo: true, esAdminOPropio: false });
  assert(r2.accion === "delete+strike", "con socket caído la DECISIÓN sigue siendo correcta (strike registrado)");
  assert(kanshi.metricas.snapshot().errores >= 1, "el fallo del socket quedó contado");
  assert(kanshi.bitacora.ultimas(5).some(e => e.accion === "delete_fallido"), "el fallo quedó en bitácora");
  // las operaciones internas NO dependen del socket: siguen funcionando
  const ciclo = kanshi.cicloOps();
  assert(ciclo !== null, "el ciclo de ops corre con el socket caído (no lo necesita)");
  // el bot sigue VIVO: 100 mensajes más con socket caído, cero excepciones
  for (let i = 0; i < 100; i++) {
    const m = msg(i % 3 ? NORMAL(i) : ATAQUE(i));
    await kanshi.filtrarMensaje(sock, { chatId: "g1", senderId: `u${i}@s.whatsapp.net`, texto: m.texto, mensajeCrudo: m.crudo, esGrupo: true, esAdminOPropio: false });
  }
  // RECONEXIÓN
  sock.levantar();
  const a3 = msg(ATAQUE(999));
  const r3 = await kanshi.filtrarMensaje(sock, { chatId: "g1", senderId: "u9@s.whatsapp.net", texto: a3.texto, mensajeCrudo: a3.crudo, esGrupo: true, esAdminOPropio: false });
  assert(r3.accion === "delete+strike", "tras reconectar, todo vuelve a la normalidad");
  dañoColateral += sock.resumen().mensajesEnviadosAUsuarios;
  assert(sock.resumen().mensajesEnviadosAUsuarios === 0, "cero mensajes a usuarios durante la caída");
  return `Kanshi NO se cae: decisiones correctas, ops corren sin socket, ${sock.resumen().llamadasConSocketCaido} llamadas fallidas absorbidas, reconexión limpia`;
});

// ─── E2: SOCKET PERMANENTEMENTE ROTO ────────────────────────────────────────
await escenario("E2 socket roto permanente: cero crashes bajo error total", async () => {
  const { kanshi } = nuevoBot("e2");
  await kanshi.iniciar();
  const sock = crearSockFalso({ nombre: "roto" });
  sock.caer();
  let excepciones = 0;
  for (let i = 0; i < 200; i++) {
    try {
      const m = msg(i % 2 ? NORMAL(i) : ATAQUE(i));
      await kanshi.filtrarMensaje(sock, { chatId: "g1", senderId: `u${i}@s.whatsapp.net`, texto: m.texto, mensajeCrudo: m.crudo, esGrupo: true, esAdminOPropio: false });
    } catch { excepciones++; }
  }
  assert(excepciones === 0, `cero excepciones propagadas (hubo ${excepciones})`);
  dañoColateral += sock.resumen().mensajesEnviadosAUsuarios;
  return `200 mensajes con socket 100% roto → 0 excepciones, ${kanshi.metricas.snapshot().errores} errores absorbidos y contados`;
});

// ─── E3: SUB-BOTS (varios sockets, un núcleo) ───────────────────────────────
await escenario("E3 sub-bots: 3 sockets, caída de uno, sesiones protegidas", async () => {
  const { raiz, kanshi } = nuevoBot("e3", { ops: { activas: true } });
  // sesiones de sub-bots en el árbol del bot
  for (const sub of ["subbot-anita", "subbot-luis"]) {
    fs.mkdirSync(path.join(raiz, "sessions", sub), { recursive: true });
    fs.writeFileSync(path.join(raiz, "sessions", sub, "creds.json"), JSON.stringify({ sub }));
  }
  fs.mkdirSync(path.join(raiz, "subbots", "carla"), { recursive: true });
  fs.writeFileSync(path.join(raiz, "subbots", "carla", "creds.json"), "{}");
  await kanshi.iniciar();
  const principal = crearSockFalso({ nombre: "principal" });
  const anita = crearSockFalso({ nombre: "subbot-anita" });
  const luis = crearSockFalso({ nombre: "subbot-luis" });
  // cada socket atiende SU grupo con el MISMO Kanshi (un núcleo, N sockets)
  for (const [sock, grupo] of [[principal, "g-principal"], [anita, "g-anita"], [luis, "g-luis"]]) {
    const m = msg(ATAQUE(grupo.length));
    await kanshi.filtrarMensaje(sock, { chatId: grupo, senderId: `vende-${grupo}@s.whatsapp.net`, texto: m.texto, mensajeCrudo: m.crudo, esGrupo: true, esAdminOPropio: false });
  }
  // se cae el sub-bot de Luis: los demás ni se enteran
  luis.caer();
  const m2 = msg(ATAQUE(77));
  const r2 = await kanshi.filtrarMensaje(anita, { chatId: "g-anita", senderId: "otro@s.whatsapp.net", texto: m2.texto, mensajeCrudo: m2.crudo, esGrupo: true, esAdminOPropio: false });
  assert(r2.accion === "delete+strike", "con un sub-bot caído, los otros filtran normal");
  const m3 = msg(ATAQUE(78));
  await kanshi.filtrarMensaje(luis, { chatId: "g-luis", senderId: "otro2@s.whatsapp.net", texto: m3.texto, mensajeCrudo: m3.crudo, esGrupo: true, esAdminOPropio: false });
  // el guardián respalda las sesiones de sub-bots y la purga JAMÁS las toca
  const ciclo = kanshi.cicloOps();
  assert(ciclo.sesiones.respaldos >= 2, `respaldos de sesiones/subbots (fue ${ciclo.sesiones.respaldos})`);
  assert(fs.existsSync(path.join(raiz, "sessions", "subbot-anita", "creds.json")), "sesión de sub-bot intacta");
  assert(fs.existsSync(path.join(raiz, "subbots", "carla", "creds.json")), "subbots/ intacto");
  for (const s of [principal, anita, luis]) dañoColateral += s.resumen().mensajesEnviadosAUsuarios;
  return `3 sockets = 1 Kanshi: ${principal.resumen().mensajesBorrados}+${anita.resumen().mensajesBorrados}+${luis.resumen().mensajesBorrados} borrados por socket, caída aislada, ${ciclo.sesiones.respaldos} respaldos de sesión, 0 sesiones tocadas`;
});

// ─── E4: DISCO LLENO (solo lectura) ─────────────────────────────────────────
await escenario("E4 disco lleno: bitácora y strikes no pueden escribir", async () => {
  const { raiz, kanshi } = nuevoBot("e4");
  await kanshi.iniciar();
  const dirKanshi = path.join(raiz, "data", "kanshi");
  const sock = crearSockFalso({});
  // simula disco imposible de escribir para la bitácora y los strikes
  // (convertir sus rutas en DIRECTORIOS hace fallar toda escritura, incluso como root)
  fs.rmSync(path.join(dirKanshi, "ops_log.jsonl"), { force: true });
  fs.mkdirSync(path.join(dirKanshi, "ops_log.jsonl"));
  fs.rmSync(path.join(dirKanshi, "strikes.json"), { force: true });
  fs.rmSync(path.join(dirKanshi, "strikes.json.bak"), { force: true });
  fs.mkdirSync(path.join(dirKanshi, "strikes.json"));
  let excepciones = 0, acciones = 0;
  for (let i = 0; i < 30; i++) {
    try {
      const m = msg(i % 2 ? NORMAL(i) : ATAQUE(i));
      const r = await kanshi.filtrarMensaje(sock, { chatId: "g1", senderId: `u${i}@s.whatsapp.net`, texto: m.texto, mensajeCrudo: m.crudo, esGrupo: true, esAdminOPropio: false });
      if (r.accion === "delete+strike") acciones++;
    } catch { excepciones++; }
  }
  assert(excepciones === 0, `cero excepciones con disco lleno (hubo ${excepciones})`);
  assert(acciones > 0, "las decisiones y acciones siguen funcionando aunque el disco no escriba");
  const est = kanshi.bitacora.estadisticas();
  dañoColateral += sock.resumen().mensajesEnviadosAUsuarios;
  return `solo lectura: ${acciones} acciones ejecutadas, 0 crashes, bitácora acumuló ${est.fallosEscritura} fallos de escritura sin romper`;
});

// ─── E5: RELOJ ROTO (fechas futuras) ────────────────────────────────────────
await escenario("E5 salto de reloj: archivos con fecha futura jamás se borran", async () => {
  const { raiz, kanshi } = nuevoBot("e5", { ops: { activas: true } });
  await kanshi.iniciar();
  const futuro = path.join(raiz, "tmp", "del-futuro.tmp");
  fs.writeFileSync(futuro, "x");
  const t = Date.now() + 6 * 3600_000;   // 6 h en el futuro
  fs.utimesSync(futuro, new Date(t), new Date(t));
  const viejo = path.join(raiz, "tmp", "viejo-de-verdad.tmp");
  fs.writeFileSync(viejo, "x");
  const t2 = Date.now() - 48 * 3600_000;
  fs.utimesSync(viejo, new Date(t2), new Date(t2));
  const r = kanshi.cicloOps();
  assert(fs.existsSync(futuro), "el archivo con fecha futura se CONSERVA (review)");
  assert(!fs.existsSync(viejo), "el viejo real sí se purga");
  assert(r.temporales.zona_gris >= 1, "la fecha futura quedó en zona gris");
  return `reloj saltado: futuro conservado y revisado, viejo purgado correctamente`;
});

// ─── E6: ESTRÉS — RÁFAGA CONCURRENTE ────────────────────────────────────────
await escenario(`E6 estrés: ráfaga de ${N_RAFAGA} mensajes concurrentes`, async () => {
  const { kanshi } = nuevoBot("e6");
  await kanshi.iniciar();
  const sock = crearSockFalso({});
  const h = monitorEventLoopDelay({ resolution: 10 });
  h.enable();
  const t0 = performance.now();
  let excepciones = 0;
  const LOTE = 200;
  for (let i = 0; i < N_RAFAGA; i += LOTE) {
    const lote = [];
    for (let j = 0; j < LOTE && i + j < N_RAFAGA; j++) {
      const k = i + j;
      const m = msg(k % 4 ? NORMAL(k % 400) : ATAQUE(k % 100));   // con repetición realista
      lote.push(kanshi.filtrarMensaje(sock, { chatId: `g${k % 5}`, senderId: `u${k % 50}@s.whatsapp.net`, texto: m.texto, mensajeCrudo: m.crudo, esGrupo: true, esAdminOPropio: false }).catch(() => { excepciones++; }));
    }
    await Promise.all(lote);
  }
  h.disable();
  const segs = (performance.now() - t0) / 1000;
  const m = kanshi.metricas.snapshot();
  assert(excepciones === 0, `cero excepciones en ráfaga (hubo ${excepciones})`);
  assert(m.procesados === N_RAFAGA, `todos procesados (${m.procesados}/${N_RAFAGA})`);
  assert(sock.resumen().mensajesEnviadosAUsuarios === 0, "cero mensajes a usuarios bajo estrés");
  const p95lag = (h.percentile(95) / 1e6).toFixed(1);
  return `${N_RAFAGA} mensajes en ${segs.toFixed(1)}s (${Math.round(N_RAFAGA / segs)}/s) · caché ${m.cacheAciertos} · p95 decisión ${m.latenciaMs.p95} ms · p95 lag event loop ${p95lag} ms · 0 excepciones`;
});

// ─── E7: ESTRÉS — 24 HORAS SIMULADAS (SOAK) ─────────────────────────────────
await escenario(`E7 soak: ${N_SOAK} ciclos de ops (24 h simuladas) + tráfico`, async () => {
  const { raiz, kanshi } = nuevoBot("e7", { ops: { activas: true } });
  await kanshi.iniciar();
  const sock = crearSockFalso({});
  // algunos temporales que envejecen solos (los envejecemos a mano por ciclo)
  for (let i = 0; i < 50; i++) fs.writeFileSync(path.join(raiz, "tmp", `t${i}.tmp`), "x".repeat(100));
  global.gc?.();
  const heap0 = process.memoryUsage().heapUsed;
  for (let c = 0; c < N_SOAK; c++) {
    // tráfico continuo entre ciclos
    for (let j = 0; j < 20; j++) {
      const m = msg(j % 3 ? NORMAL(j) : ATAQUE(j));
      await kanshi.filtrarMensaje(sock, { chatId: "g1", senderId: `u${j}@s.whatsapp.net`, texto: m.texto, mensajeCrudo: m.crudo, esGrupo: true, esAdminOPropio: false });
    }
    // envejece los temporales restantes 1 h por ciclo (24 h comprimidas)
    const dir = path.join(raiz, "tmp");
    for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
      const p = path.join(dir, f);
      const st = fs.statSync(p);
      const t = st.mtimeMs - 3600_000;
      fs.utimesSync(p, new Date(t), new Date(t));
    }
    const r = kanshi.cicloOps();
    assert(r !== null, `ciclo ${c} corrió`);
  }
  global.gc?.();
  const heap1 = process.memoryUsage().heapUsed;
  const crecimientoMb = (heap1 - heap0) / 1e6;
  const m = kanshi.metricas.snapshot();
  assert(crecimientoMb < 30, `crecimiento de memoria acotado (fue ${crecimientoMb.toFixed(1)} MB)`);
  assert(!fs.existsSync(path.join(raiz, "tmp", "t0.tmp")), "los temporales envejecidos se purgaron solos");
  dañoColateral += sock.resumen().mensajesEnviadosAUsuarios;
  return `${N_SOAK} ciclos ops + ${N_SOAK * 20} mensajes → memoria ${crecimientoMb >= 0 ? "+" : ""}${crecimientoMb.toFixed(1)} MB, temps purgados ${m.opsTotales.temporalesBorrados}, 0 crashes`;
});

// ─── E8: MODELOS CORRUPTOS EN CALIENTE ─────────────────────────────────────
await escenario("E8 modelos corruptos: degradación elegante, bot en pie", async () => {
  const raizModelos = fs.mkdtempSync(path.join(os.tmpdir(), "modelos-rotos-"));
  fs.cpSync(MODELOS, raizModelos, { recursive: true });
  fs.writeFileSync(path.join(raizModelos, "tokenizer.json"), "{corrupto");   // rompemos el tokenizador
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), "entorno-e8-"));
  fs.mkdirSync(path.join(raiz, "data"), { recursive: true });
  const kanshi = crearKanshi({ raizBot: raiz, dirModelos: raizModelos, config: { ops: { activas: true } } });
  await kanshi.iniciar();   // NO debe lanzar
  assert(kanshi.estado().motor.includes("no disponible"), "motor reportado como no disponible");
  const sock = crearSockFalso({});
  const m = msg(ATAQUE(1));
  const r = await kanshi.filtrarMensaje(sock, { chatId: "g1", senderId: "u1@s.whatsapp.net", texto: m.texto, mensajeCrudo: m.crudo, esGrupo: true, esAdminOPropio: false });
  assert(r.accion === "ninguna", "sin motor no se filtra (pero nada revienta)");
  const ciclo = kanshi.cicloOps();
  assert(ciclo !== null, "las políticas internas SIGUEN operando sin modelos");
  assert(kanshi.bitacora.ultimas(5).some(e => String(e.route_reason).includes("solo con políticas internas")), "la degradación quedó registrada");
  fs.rmSync(raizModelos, { recursive: true, force: true });
  return "modelos corruptos → degradación elegante: ops vivas, filtro inerte, bitácora informada, 0 crashes";
});

// ─── E9: INSTANCIA DUPLICADA ────────────────────────────────────────────────
await escenario("E9 instancia duplicada: candado protege el estado", async () => {
  const { raiz, kanshi: k1 } = nuevoBot("e9", { ops: { activas: true } });
  await k1.iniciar();
  fs.writeFileSync(path.join(raiz, "data", "kanshi", "kanshi.lock"),
    JSON.stringify({ pid: 1, ts: new Date().toISOString(), agente: "kanshi" }));   // pid 1 = siempre vivo
  const k2 = crearKanshi({ raizBot: raiz, dirModelos: MODELOS, config: { ops: { activas: true } } });
  await k2.iniciar();
  assert(k2.estado().ops.includes("DESACTIVADAS"), "la segunda instancia desactiva sus ops solas");
  assert(k2.cicloOps() === null, "la segunda instancia se niega a purgar en paralelo");
  assert(k2.bitacora.ultimas(3).some(e => e.accion === "instancia_duplicada"), "quedó registrado");
  const sock = crearSockFalso({});
  const m = msg(ATAQUE(1));
  const r = await k2.filtrarMensaje(sock, { chatId: "g1", senderId: "u1@s.whatsapp.net", texto: m.texto, mensajeCrudo: m.crudo, esGrupo: true, esAdminOPropio: false });
  assert(r.accion === "ninguna", `la segunda instancia NO actúa (evita doble delete/kick/strike); fue ${r.accion}`);
  assert(String(r.razon).includes("observación"), `la segunda instancia decide pero no actúa (razón: ${r.razon})`);
  assert(!sock.resumen().mensajesBorrados, "la segunda instancia no borró nada");
  fs.rmSync(path.join(raiz, "data", "kanshi", "kanshi.lock"), { force: true });
  return "dos instancias sobre el mismo estado → la segunda cede ops Y filtros (observación sin actuar), cero dobles acciones";
});

// ─── E10: ENTREGAS DUPLICADAS DE WHATSAPP ───────────────────────────────────
await escenario("E10 entregas duplicadas: un mensaje jamás cuenta strike doble", async () => {
  const { kanshi } = nuevoBot("e10", { filtros: { maxWarns: 2 } });
  await kanshi.iniciar();
  const sock = crearSockFalso({});
  const m = msg(ATAQUE(1));
  let acciones = 0;
  for (let i = 0; i < 3; i++) {   // Meta reintrega el MISMO evento 3 veces
    const r = await kanshi.filtrarMensaje(sock, { chatId: "g1", senderId: "u1@s.whatsapp.net", texto: m.texto, mensajeCrudo: m.crudo, esGrupo: true, esAdminOPropio: false });
    if (r.accion !== "ninguna") acciones++;
  }
  assert(acciones === 1, `solo la primera entrega acciona (fueron ${acciones})`);
  assert(kanshi.strikes.ver("g1", "u1@s.whatsapp.net").total === 1, "un solo strike pese a 3 entregas");
  assert(kanshi.metricas.snapshot().duplicados === 2, "2 duplicados detectados y ignorados");
  dañoColateral += sock.resumen().mensajesEnviadosAUsuarios;
  return "3 entregas del mismo evento → 1 acción, 1 strike, 2 duplicados ignorados";
});

// ─── E11: REGRESIÓN — BYPASS DE CACHÉ POR PREFIJO ───────────────────────────
await escenario("E11 regresión: el bypass de caché por prefijo está MUERTO", async () => {
  const { kanshi } = nuevoBot("e11");
  await kanshi.iniciar();
  const sock = crearSockFalso({});
  const prefijo = "jaja que buen dia amigos ".repeat(12).slice(0, 300);
  const benigno = msg(prefijo + " hola como estan");
  const ataque = msg(prefijo + " ENTRA YA t.me/estafa_gana_dinero rapido");
  const r1 = await kanshi.filtrarMensaje(sock, { chatId: "g1", senderId: "u1@s.whatsapp.net", texto: benigno.texto, mensajeCrudo: benigno.crudo, esGrupo: true, esAdminOPropio: false });
  assert(r1.accion === "ninguna", "el benigno no acciona");
  const r2 = await kanshi.filtrarMensaje(sock, { chatId: "g1", senderId: "u2@s.whatsapp.net", texto: ataque.texto, mensajeCrudo: ataque.crudo, esGrupo: true, esAdminOPropio: false });
  assert(r2.accion === "delete+strike", `el ataque con MISMO prefijo debe accionar (fue ${r2.accion})`);
  dañoColateral += sock.resumen().mensajesEnviadosAUsuarios;
  return "prefijo benigno cacheado + estafa detrás → ataque detectado (clave = hash del texto completo)";
});

// ─── E12: REGRESIÓN — MENSAJE GIGANTE (DoS) ─────────────────────────────────
await escenario("E12 regresión: mensaje de 1 MB ya no congela el bot", async () => {
  const { kanshi } = nuevoBot("e12");
  await kanshi.iniciar();
  const sock = crearSockFalso({});
  const t0 = performance.now();
  const m = msg("a".repeat(1024 * 1024));
  await kanshi.filtrarMensaje(sock, { chatId: "g1", senderId: "u1@s.whatsapp.net", texto: m.texto, mensajeCrudo: m.crudo, esGrupo: true, esAdminOPropio: false });
  const ms = performance.now() - t0;
  assert(ms < 250, `1 MB debió tardar <250 ms (tardó ${ms.toFixed(0)} ms)`);
  return `1 MB → ${ms.toFixed(1)} ms (antes del arreglo: 3,238 ms bloqueando el event loop)`;
});

// ─── E13: REGRESIÓN — FLOOD DE EXPULSIONES ──────────────────────────────────
await escenario("E13 regresión: flood de kicks contenido por la válvula", async () => {
  const { kanshi } = nuevoBot("e13", { filtros: { maxWarns: 2, maxKicksPorHoraGrupo: 5 } });
  await kanshi.iniciar();
  const sock = crearSockFalso({});
  for (let u = 0; u < 30; u++) {
    for (let s = 0; s < 2; s++) {
      const m = msg(ATAQUE(u * 10 + s));
      await kanshi.filtrarMensaje(sock, { chatId: "g1", senderId: `vende-${u}@s.whatsapp.net`, texto: m.texto, mensajeCrudo: m.crudo, esGrupo: true, esAdminOPropio: false });
    }
  }
  const r = sock.resumen();
  assert(r.expulsiones <= 5, `la válvula limita las expulsiones a 5 (hubo ${r.expulsiones})`);
  assert(kanshi.metricas.snapshot().valvulasKick >= 20, "los kicks contenidos quedaron contados");
  assert(kanshi.bitacora.ultimas(500).some(e => e.accion === "valvula_kicks"), "la válvula quedó en bitácora");
  dañoColateral += r.mensajesEnviadosAUsuarios;
  return `30 atacantes → ${r.expulsiones} expulsiones (tope 5), ${kanshi.metricas.snapshot().valvulasKick} contenidas y registradas`;
});

// ─── E14: REGRESIÓN — STRIKES CORRUPTOS ─────────────────────────────────────
await escenario("E14 regresión: strikes.json corrupto ya no pierde historial", async () => {
  const { raiz } = nuevoBot("e14");
  const dirKanshi = path.join(raiz, "data", "kanshi");
  fs.mkdirSync(dirKanshi, { recursive: true });
  const archivo = path.join(dirKanshi, "strikes.json");
  const bit = crearBitacora(path.join(dirKanshi, "ops_log.jsonl"));
  const cfg = { warnWindowHoras: 24, maxWarns: 3 };
  const g1 = crearGestorStrikes(archivo, cfg, bit);
  g1.registrar("g1", "u9@s.whatsapp.net", "scam", 0.9);
  g1.registrar("g1", "u9@s.whatsapp.net", "scam", 0.9);   // 2 strikes guardados (+.bak)
  fs.writeFileSync(archivo, '{"grupos": {"g1": {"u9": {"strikes": [1,2,3], "hist');   // corrupción
  const g2 = crearGestorStrikes(archivo, cfg, bit);
  const v = g2.ver("g1", "u9@s.whatsapp.net");
  assert(v.total === 2, `historial recuperado desde .bak (esperaba 2, fue ${v.total})`);
  assert(fs.readdirSync(dirKanshi).some(n => n.startsWith("strikes.json.corrupt-")), "original corrupto en cuarentena");
  assert(bit.ultimas(5).some(e => e.dominio === "strikes" && e.accion === "aviso"), "recuperación avisada en bitácora");
  return "archivo corrupto → cuarentena + recuperación desde .bak: 2/2 strikes preservados, aviso registrado";
});

// ─── E15: REMITENTE @lid NORMALIZADO ────────────────────────────────────────
await escenario("E15 multi-device: remitente @lid unifica sus strikes", async () => {
  const { kanshi } = nuevoBot("e15");
  await kanshi.iniciar();
  const sock = crearSockFalso({});
  const telefono = "5215512345678@s.whatsapp.net";
  const m1 = msg(ATAQUE(1));
  await kanshi.filtrarMensaje(sock, { chatId: "g1", senderId: "998877@lid", texto: m1.texto,
    mensajeCrudo: { key: { id: m1.crudo.key.id, participantAlt: telefono } }, esGrupo: true, esAdminOPropio: false });
  const m2 = msg(ATAQUE(2));
  await kanshi.filtrarMensaje(sock, { chatId: "g1", senderId: telefono, texto: m2.texto, mensajeCrudo: m2.crudo, esGrupo: true, esAdminOPropio: false });
  const v = kanshi.strikes.ver("g1", telefono);
  assert(v.total === 2, `el @lid y el teléfono son el MISMO usuario (strikes: ${v.total})`);
  dañoColateral += sock.resumen().mensajesEnviadosAUsuarios;
  return "@lid con participantAlt y jid de teléfono → identidad única, strikes unificados";
});

// ─── E16: MANIFIesto ALTERADO ───────────────────────────────────────────────
await escenario("E16 manifiesto SHA-256: modelo manipulado detectado al arrancar", async () => {
  const raizModelos = fs.mkdtempSync(path.join(os.tmpdir(), "modelos-manip-"));
  fs.cpSync(MODELOS, raizModelos, { recursive: true });
  // manipulación sutil: JSON válido, contenido distinto
  const tok = JSON.parse(fs.readFileSync(path.join(raizModelos, "tokenizer.json"), "utf8"));
  tok["clave_inyectada_por_atacante"] = true;   // JSON válido, contenido distinto
  fs.writeFileSync(path.join(raizModelos, "tokenizer.json"), JSON.stringify(tok));
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), "entorno-e16-"));
  fs.mkdirSync(path.join(raiz, "data"), { recursive: true });
  const kanshi = crearKanshi({ raizBot: raiz, dirModelos: raizModelos, config: { ops: { activas: true } } });
  await kanshi.iniciar();
  assert(kanshi.estado().motor.includes("no disponible"), "el motor se niega a operar con modelos manipulados");
  const entrada = kanshi.bitacora.ultimas(5).find(e => e.accion === "init");
  assert(String(entrada.route_reason).includes("manifiesto"), `la bitácora explica la causa: ${entrada.route_reason}`);
  assert(kanshi.cicloOps() !== null, "las políticas internas siguen operando");
  fs.rmSync(raizModelos, { recursive: true, force: true });
  return "tokenizer manipulado (JSON válido) → hash NO coincide con el manifiesto → motor degradado y avisado";
});

// ─── E17: RESTAURACIÓN AUTOMÁTICA DE SESIÓN CORRUPTA ─────────────────────────
await escenario("E17 restauración: sesión corrupta se restaura sola", async () => {
  const { raiz, kanshi } = nuevoBot("e17", { ops: { activas: true } });
  // sesión de sub-bot con creds
  fs.mkdirSync(path.join(raiz, "sessions", "subbot1"), { recursive: true });
  fs.writeFileSync(path.join(raiz, "sessions", "subbot1", "creds.json"), JSON.stringify({ sub: "subbot1" }));
  await kanshi.iniciar();
  // ciclo 1: respalda la sesión sana
  kanshi.cicloOps();
  const backups = path.join(raiz, "data", "kanshi", "backups");
  const hayBackup = fs.existsSync(backups) && fs.readdirSync(backups).some(n => n.startsWith("sessions-"));
  assert(hayBackup, "ciclo 1: respaldo de la sesión sana creado");
  // corrupt: vaciar la carpeta de sesión (queda vacía → 'dañada')
  fs.rmSync(path.join(raiz, "sessions", "subbot1"), { recursive: true, force: true });
  // ciclo 2: debe restaurar desde el backup + quarantine de la copia dañada
  const r = kanshi.cicloOps();
  assert(r.sesiones.restauradas >= 1, `sesión restaurada automáticamente (fue ${r.sesiones.restauradas})`);
  assert(fs.existsSync(path.join(raiz, "sessions", "subbot1", "creds.json")), "creds restaurados desde backup");
  const quar = fs.readdirSync(raiz).filter(n => n.startsWith("sessions.corrupt-"));
  assert(quar.length >= 1, `la copia dañada quedó en cuarentena (${quar.join(",") || "ninguna"})`);
  return `sesión corrupta → restauración automática desde backup, cuarentena preservada (${r.sesiones.restauradas} restaurada)`;
});

// ─── E18: FLUJO DE FEEDBACK DEL ADMIN (N1/N28) ──────────────────────────────
await escenario("E18 feedback: cola feedback.jsonl + TP/FP registrados", async () => {
  const { kanshi } = nuevoBot("e18");
  await kanshi.iniciar();
  const tarea = kanshi.cfg.filtros.tareas[0] || "spam";
  // TP: el admin confirma que el borrado automático era correcto
  const r1 = kanshi.enviarFeedback({ texto: "link de estafa 1", tarea, etiqueta: 1 });
  assert(r1.ok && r1.ruta.endsWith("feedback.jsonl"), "feedback TP escrito en la cola");
  // FP: el admin marca que era inocente
  const r2 = kanshi.enviarFeedback({ texto: "link de estafa 2", tarea, etiqueta: 0 });
  assert(r2.ok, "feedback FP escrito en la cola");
  // la cola tiene las dos filas, formato compatible con el autoloop (Python)
  const cola = fs.readFileSync(r1.ruta, "utf8").trim().split("\n");
  assert(cola.length === 2, `cola con 2 filas (fue ${cola.length})`);
  for (const fila of cola) {
    const j = JSON.parse(fila);
    assert(["ts", "text", "task", "label"].every(k => k in j), "fila con ts/text/task/label (compatible autoloop)");
  }
  // metricas registraron TP/FP
  const sn = kanshi.metricas.snapshot();
  assert((sn.feedbackTP[tarea] || 0) === 1, `TP contado (${sn.feedbackTP[tarea]})`);
  assert((sn.feedbackFP[tarea] || 0) === 1, `FP contado (${sn.feedbackFP[tarea]})`);
  return `feedback → cola feedback.jsonl (2 filas, formato autoloop) · TP/FP registrados en metricas`;
});

// ─── E19: ORQUESTADOR DEL AUTOLOOP (scheduler, gate, lock) ───────────────────
await escenario("E19 autoloop: scheduler, gate, cooldown, lock, falla graceful", async () => {
  const { spawn } = await import("node:child_process");
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), "entorno-e19-"));
  for (const d of ["data"]) fs.mkdirSync(path.join(raiz, d), { recursive: true });
  const fakeRepo = fs.mkdtempSync(path.join(os.tmpdir(), "e19-repo-")); // vacío → Python falla rápido
  const kanshi = crearKanshi({
    raizBot: raiz, dirModelos: MODELOS,
    config: { ops: { activas: false },
              autoloop: { enabled: true, mode: "full", cooldown_hours: 24,
                          min_free_mb: 0, max_ram_mb: 0, repo_root: fakeRepo,
                          check_interval_min: 60 } },
  });
  await kanshi.iniciar();
  const al = kanshi.autoloop;
  // kill switch
  al.setActivado(false);
  assert(!al.debeEjecutar().ok, "kill switch: autoloop apagado no ejecuta");
  al.setActivado(true);
  assert(al.debeEjecutar().ok, "activado: gate de recursos pasa");
  // cooldown
  al.estado.ultimo_train_ts = Date.now();
  assert(!al.debeEjecutar().ok, "cooldown activo bloquea la ejecución");
  al.estado.ultimo_train_ts = Date.now() - 25 * 3600_000; // 25h atrás > 24h
  assert(al.debeEjecutar().ok, "cooldown superado libera la ejecución");
  al.estado.ultimo_train_ts = 0;
  // lock: otra instancia viva bloquea
  const sleeper = spawn("sleep", ["30"]);
  fs.writeFileSync(path.join(raiz, "data", "kanshi", "retrain.lock"),
    JSON.stringify({ pid: sleeper.pid, ts: new Date().toISOString() }));
  const rLock = al.ejecutarReentreno(true);
  assert(!rLock.ok && String(rLock.razon).includes("reentreno"), `lock detecta otra instancia (${rLock.razon})`);
  sleeper.kill();
  await new Promise(resolve => sleeper.on("exit", resolve));   // asegurar que muera (liberar lock)
  // falla graceful del subprocesso (repo vacío) → NO crash, devuelve razon
  const rFail = al.ejecutarReentreno(true);
  assert(rFail.ok === false && rFail.res, `subprocesso falla graceful (no crash): ${rFail.razon || rFail.res?.reason || ""}`);
  assert(kanshi.estado().motor.includes("no disponible") === false, "el núcleo no se cae por el autoloop");
  kanshi.detener();
  fs.rmSync(raiz, { recursive: true, force: true });
  fs.rmSync(fakeRepo, { recursive: true, force: true });
  return `gate+cooldown+lock+kill switch OK · subprocesso degradado sin crash`;
});

// ─── VEREDICTO ──────────────────────────────────────────────────────────────
const ok = resultados.filter(r => r.ok).length;
console.log(`\n═══ VEREDICTO: ${ok}/${resultados.length} entornos superados · mensajes a usuarios en TODOS los escenarios: ${dañoColateral} ═══`);
if (ok === resultados.length && dañoColateral === 0) {
  console.log("RESULTADO: ✅ KANSHI APTO EN TODOS LOS ENTORNOS SIMULADOS");
} else {
  console.log("RESULTADO: ❌ HAY ENTORNOS FALLOS — REVISAR");
  process.exitCode = 1;
}
