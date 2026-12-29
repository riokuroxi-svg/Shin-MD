/**
 * Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
 * Kanshi 監視 — motor de decisiones y autogestión del núcleo.
 * Copyright (C) 2026 riokuroxi-svg
 * SPDX-License-Identifier: AGPL-3.0-only
 * Parte de Shin-MD. Mantener este header es obligatorio por AGPL.
 *
 * Kanshi NO habla con los usuarios. Este módulo solo decide y actúa por dentro:
 *   · filtros silenciosos POR GRUPO (apagado por defecto; al activarlo,
 *     solo borra en silencio enlaces Telegram/TikTok/cripto/raros, sin strikes
 *     ni expulsiones — el freno para que un falso positivo no lastime a nadie)
 *   · exentos: los comandos de descarga/búsqueda (.play, .tiktok, .fb…) porque
 *     traen enlaces legítimos a propósito; Kanshi no los toca jamás
 *   · operaciones internas (temporales, descargas, sesiones, logs, salud)
 *   · bitácora auditable de cada acción y métricas observables
 * Endurecido para producción (auditoría 2026-12):
 *   · integridad CRIPTOGRÁFICA de modelos al arrancar (manifiesto SHA-256 en meta)
 *     + coherencia meta/tokenizador + warmup real; si algo falla → degradación
 *     elegante a solo-políticas-internas. Jamás tumba el bot.
 *   · caché LRU por HASH del texto completo + versión del modelo (inviolable
 *     por prefijos: un ataque jamás reutiliza una decisión benigna cacheada)
 *   · tope de entrada de 4096 chars ANTES de toda regex/tokenización (anti-DoS)
 *   · dedupe por id de mensaje (WhatsApp reintrega entregas: strike jamás doble)
 *   · válvula de expulsiones (anti-flood de kicks) espejo de la anti-purga
 *   · strikes con escritura atómica + cuarentena + poda global anti-crecimiento
 *   · normalización JID↔LID del remitente (multi-device no fragmenta strikes)
 *   · candado de instancia única (dos bots jamás corrompen el estado compartido)
 *   · apagado ordenado (SIGTERM/SIGINT), config validada, métricas persistentes
 *     con histograma de probabilidades (señal de deriva del modelo)
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { KanshiRuntime } from "./runtime.js";
import { aplicarSeveridad } from "./context.js";
import { crearGestorStrikes } from "./strikes.js";
import { crearOperaciones, agregarFeedback } from "./ops.js";
import { crearBitacora } from "./bitacora.js";
import { crearMetricas } from "./metricas.js";
import { crearAutoloop } from "./autoloop.js";

// El backend del runtime es el JS puro: el manifiesto cubre weights+tokenizer.
// Los binarios ONNX/NPZ son exportaciones opcionales del pipeline Python y
// ya no forman parte de la copia de producción (nada que verificar ahí).
const MODELOS_REQUERIDOS = ["meta.json", "tokenizer.json", "kanshi.weights.json"];

// ── Freno por grupo (solo enlaces malos) ──────────────────────────────
// Kanshi en un grupo SOLO actúa si el mensaje trae un enlace de los que se
// persiguen (Telegram, TikTok, cripto/estafa o acortadores raros) y la
// tarea scam lo confirma; cualquier otro enlace exige probabilidad >= 0.85.
// El texto sin enlaces jamás se toca y la acción es solo borrar en silencio:
// sin strikes ni expulsiones, para que un falso positivo no lastime a nadie.
const HOSTS_MALOS = [
  "t.me", "telegram.me", "telegram.org",
  "tiktok.com", "vt.tiktok.com", "vm.tiktok.com",
  "bit.ly", "tinyurl.com", "is.gd", "cutt.ly", "rb.gy", "shorturl.at",
];
const CRIPTO_PALABRAS = /(crypto|cripto|coin|btc|bitcoin|usdt|tron|wallet|metamask)/i;
const SOSPECHA_PALABRAS = /(free|gratis|claim|airdrop|giveaway|bonus|reward|recompensa|support|soporte|verify|verificar|official|oficial|seguridad)/i;

function extraerUrls(texto) {
  const out = new Set();
  let m;
  const conEsquema = /\b(?:https?:\/\/|www\.)[^\s<>"']+/gi;
  while ((m = conEsquema.exec(texto))) out.add(m[0].replace(/[.,;:!?)\]]+$/, ""));
  if (!out.size) {
    const pelados = /\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}(?:\/[^\s<>"']*)?/gi;
    while ((m = pelados.exec(texto))) {
      const host = m[0].split("/")[0];
      if (/\.(com|net|org|me|gg|io|co|app|xyz|top|link|site|online|click|live|store)$/i.test(host)) out.add(m[0]);
    }
  }
  return [...out];
}

function esEnlaceMalo(url) {
  let host = "";
  try { host = new URL(String(url).includes("://") ? url : "https://" + url).hostname.toLowerCase().replace(/^www\./, ""); }
  catch { return false; }
  if (HOSTS_MALOS.some((h) => host === h || host.endsWith("." + h))) return true;
  const nombre = host.split(".").slice(0, -1).join(".");
  const tldRaro = /\.(xyz|top|click|site|online|link|live|store|shop|fun|info)$/.test(host);
  if (SOSPECHA_PALABRAS.test(nombre) && (CRIPTO_PALABRAS.test(nombre) || tldRaro)) return true;
  return false;
}

// Filtro anti-inocentes: los comandos de descarga/búsqueda traen enlaces a
// propósito (un .tiktok con su link, un .play con su búsqueda). Si el mensaje
// EMPIEZA con un invocación de comando (prefijo + alias exacto), Kanshi no lo
// toca — sin importar el enlace ni el largo del mensaje. Sin límite de
// caracteres a propósito: un límite reintroduce falsos positivos (títulos
// largos, links de TikTok con tracking) y no cierra la evasión real (una
// estafa corta anteponiendo .play pasa igual; una larga se parte en dos).
// El alias tiene que ser el primer token tras el prefijo: "oye .play ..." NO
// es comando y sí se filtra.
const ALIAS_DESCARGA_EXENTOS = new Set([
  "play", "yt", "musica", "music", "mp3", "ytmp3", "ytaudio", "playaudio", "playmp3",
  "play2", "mp4", "playvideo", "ytvideo", "ytmp4", "video",
  "spotify", "sp", "spot", "spotifydl", "spotplay", "spdl",
  "playsoundcloud", "playsc", "scplay", "soundcloud", "scdl",
  "tiktok", "tt", "buscartiktok", "btt", "buscartt",
  "fb", "facebook", "instagram", "ig", "reel",
  "ytdlp", "ytdl", "ytsearch", "search", "yts",
  "twitter", "x", "mediafire", "mf", "pinterest", "pin",
  "deezer", "dzr", "deezermusic", "drive", "gdrive",
  "imagen", "img", "image",
  "pelicula", "pelis", "movie", "film", "largo", "película", "peliculas", "películas",
  "apk", "aptoide", "apkdl",
]);

export function esComandoDescargaExento(texto) {
  const m = /^\s*[.#/!$%&*~+?-]([^\s.#/!$%&*~+?,:;]+)/.exec(String(texto || ""));
  return m ? ALIAS_DESCARGA_EXENTOS.has(m[1].toLowerCase()) : false;
}


const CLAVES_CONFIG = {
  filtros: ["activos", "tareas", "maxWarns", "warnWindowHoras", "kickOnLimit", "maxKicksPorHoraGrupo"],
  ops: ["activas", "intervaloMin", "dryRun", "tempHoras", "descargaHoras", "cuotaDescargasMb",
         "purgaHastaPct", "huerfanoHoras", "maxLogMb", "minDiscoMb", "maxBorradosPorCiclo",
         "proteger", "carpetasTemp", "carpetasDescargas"],
  cache: ["capacidad", "ttlMinutos"],
  nucleo: ["maxTexto", "dedupe"],
};

function validarConfig(config) {
  const avisos = [];
  for (const k of Object.keys(config)) {
    if (!CLAVES_CONFIG[k]) { avisos.push(`sección desconocida config.${k} (¿typo?) — se ignora`); continue; }
    const dada = config[k];
    if (dada === undefined) continue;
    if (typeof dada !== "object" || dada === null) { avisos.push(`config.${k} debe ser un objeto — se ignora`); continue; }
    for (const c of Object.keys(dada)) {
      if (!CLAVES_CONFIG[k].includes(c)) avisos.push(`clave desconocida config.${k}.${c} (¿typo?) — se ignora`);
    }
  }
  return avisos;
}

function crearCacheLRU(capacidad, ttlMs) {
  const mapa = new Map();
  return {
    obtener(k) {
      const e = mapa.get(k);
      if (!e) return null;
      if (Date.now() - e.t > ttlMs) { mapa.delete(k); return null; }
      mapa.delete(k); mapa.set(k, e);   // refresca posición (LRU)
      return e.v;
    },
    poner(k, v) {
      if (mapa.has(k)) mapa.delete(k);
      mapa.set(k, { v, t: Date.now() });
      if (mapa.size > capacidad) mapa.delete(mapa.keys().next().value);
    },
    tamano: () => mapa.size,
  };
}

/** Dedupe de ids de mensaje (WhatsApp reintrega entregas hasta 7 días). */
function crearDedupe(capacidad, ttlMs) {
  const mapa = new Map();
  return {
    visto(id) {
      const ahora = Date.now();
      const t = mapa.get(id);
      if (t !== undefined && ahora - t < ttlMs) return true;
      mapa.set(id, ahora);
      if (mapa.size > capacidad) mapa.delete(mapa.keys().next().value);
      return false;
    },
    tamano: () => mapa.size,
  };
}

/** Multi-device: el remitente puede llegar como @lid; se normaliza al jid de
 *  teléfono cuando el sobre del mensaje lo trae, para no fragmentar strikes. */
export function normalizarRemitente(senderId, mensajeCrudo) {
  const candidatos = [
    mensajeCrudo?.key?.participantAlt,
    mensajeCrudo?.key?.participant,
    mensajeCrudo?.participant,
    senderId,
  ];
  for (const c of candidatos) {
    if (typeof c === "string" && c.endsWith("@s.whatsapp.net")) return { id: c, eraLid: String(senderId).endsWith("@lid") };
  }
  return { id: String(senderId), eraLid: String(senderId).endsWith("@lid") };
}

// Un único hook de proceso para todas las instancias (evita fuga de listeners)
const LIBERADORES = new Set();
let hookExitInstalado = false;
function registrarLiberador(fn) {
  LIBERADORES.add(fn);
  if (!hookExitInstalado) {
    hookExitInstalado = true;
    process.on("exit", () => { for (const f of LIBERADORES) { try { f(); } catch { /* nada */ } } });
  }
}

export function crearKanshi({ raizBot, dirModelos, config = {} }) {
  const raiz = path.resolve(raizBot);
  const dirKanshi = path.join(raiz, "data", "kanshi");
  fs.mkdirSync(dirKanshi, { recursive: true });

  const avisosConfig = validarConfig(config);

  const cfg = {
    // filtros silenciosos (decisión del dueño): nada visible para usuarios
    filtros: {
      activos: true,
      tareas: ["scam", "spam", "adult"],
      maxWarns: 3,
      warnWindowHoras: 24,
      kickOnLimit: true,
      maxKicksPorHoraGrupo: 5,      // válvula anti-flood de expulsiones
      ...config.filtros,
    },
    // operaciones internas (retención moderada decidida por el dueño)
    ops: {
      activas: true,
      intervaloMin: 30,
      dryRun: false,
      tempHoras: 6,
      descargaHoras: 24,
      cuotaDescargasMb: 512,
      purgaHastaPct: 60,
      huerfanoHoras: 2,
      maxLogMb: 5,
      minDiscoMb: 200,
      maxBorradosPorCiclo: 200,     // válvula anti-purga-masiva
      proteger: ["sessions", "session", "auth", "subbots", "data", ".git",
                 "node_modules", "package.json", "config.json", "src", "cmds"],
      carpetasTemp: ["tmp", "temp", "cache"],
      carpetasDescargas: ["downloads", "tmp/downloads"],
      ...config.ops,
    },
    // caché de decisiones (el spam se repite: ahorro real de CPU)
    cache: { capacidad: 500, ttlMinutos: 10, ...config.cache },
    // núcleo
    nucleo: {
      maxTexto: 4096,                              // tope anti-DoS de entrada
      dedupe: { capacidad: 2000, ttlMinutos: 60 }, // ids de mensaje ya vistos
      ...config.nucleo,
    },
    // autoloop: scheduler de auto-reentreno (solo si el pipeline Python está presente)
    autoloop: {
      enabled: true,
      mode: "night",               // lite | night | full
      window_start: "02:00",
      window_end: "06:00",
      cooldown_hours: 24,
      max_model_age_days: 14,
      min_free_mb: 300,
      max_ram_mb: 400,
      nice: 19,
      timeout_secs: 900,
      check_interval_min: 15,
      lite: { limit_epochs: 15, threads: 1 },
      night: { limit_epochs: 40, threads: 2 },
      full: { limit_epochs: 40, threads: 0 },
      ...config.autoloop,
    },
  };
  const MAX_TEXTO = Number(cfg.nucleo.maxTexto) || 4096;

  const bitacora = crearBitacora(path.join(dirKanshi, "ops_log.jsonl"));
  const metricas = crearMetricas();
  const metricasArchivo = path.join(dirKanshi, "metricas.json");
  metricas.cargar(metricasArchivo);   // histórico de la ejecución anterior
  const strikes = crearGestorStrikes(path.join(dirKanshi, "strikes.json"), cfg.filtros, bitacora);
  let runtime;
  try { runtime = new KanshiRuntime(dirModelos); }
  catch { runtime = new KanshiRuntime(dirModelos); }  // el constructor ya es tolerante; doble red
  const ops = crearOperaciones({ raizBot: raiz, cfg: cfg.ops, bitacora, metricas });
  const autoloop = crearAutoloop({ raiz, dirKanshi, cfg, bitacora });
  const cache = crearCacheLRU(cfg.cache.capacidad, cfg.cache.ttlMinutos * 60_000);
  const dedupe = crearDedupe(cfg.nucleo.dedupe.capacidad, cfg.nucleo.dedupe.ttlMinutos * 60_000);

  let timer = null;
  let motorSano = false;
  let candado = { propio: true, pid: process.pid };

  // válvula de expulsiones: marcas de tiempo de kicks por grupo (última hora)
  const kicksPorGrupo = new Map();
  // agregación de reviews: 1 registro de bitácora por usuario/minuto
  const ultimoReview = new Map();

  function claveCache(texto) {
    // hash criptográfico del texto COMPLETO + versión del modelo + hash del
    // tokenizer: un atacante jamás reutiliza una decisión cacheada, y una
    // decisión no se sirve con un tokenizer distinto (cambio de vocabulario).
    const h = crypto.createHash("sha256").update(texto).digest("base64");
    const tok = runtime.meta?.tokenizer_sha256 ?? "t?";
    return `${runtime.modeloVersion ?? "v?"}:${tok}:${h}`;
  }

  function valvulaKicksActiva(chatId) {
    const ahora = Date.now();
    const lista = (kicksPorGrupo.get(chatId) || []).filter(t => ahora - t < 3600_000);
    kicksPorGrupo.set(chatId, lista);
    return lista.length >= cfg.filtros.maxKicksPorHoraGrupo;
  }
  function registrarKickHecho(chatId) {
    const l = kicksPorGrupo.get(chatId) || [];
    l.push(Date.now());
    kicksPorGrupo.set(chatId, l);
  }

  function debeRegistrarReview(clave) {
    const ahora = Date.now();
    const t = ultimoReview.get(clave);
    if (t !== undefined && ahora - t < 60_000) return false;
    ultimoReview.set(clave, ahora);
    if (ultimoReview.size > 5000) ultimoReview.delete(ultimoReview.keys().next().value);
    return true;
  }

  /** Candado de instancia única: dos procesos jamás comparten el estado. */
  function adquirirCandado() {
    const ruta = path.join(dirKanshi, "kanshi.lock");
    try {
      if (fs.existsSync(ruta)) {
        let prev = null;
        try { prev = JSON.parse(fs.readFileSync(ruta, "utf8")); } catch { prev = null; }
        if (prev && prev.pid && prev.pid !== process.pid) {
          let vivo = false;
          try { process.kill(prev.pid, 0); vivo = true; }
          catch (e) { vivo = e.code === "EPERM"; }   // EPERM = existe pero es ajeno → VIVO
          const edadMs = Date.now() - (prev.ts ? Date.parse(prev.ts) : 0);
          if (vivo && edadMs < 2 * 3600_000) return { propio: false, pid: prev.pid, ts: prev.ts };
        }
      }
      fs.writeFileSync(ruta, JSON.stringify({ pid: process.pid, ts: new Date().toISOString(), agente: "kanshi" }));
      return { propio: true, pid: process.pid };
    } catch (e) {
      return { propio: true, pid: process.pid, advertencia: e.message };
    }
  }
  function liberarCandado() {
    try {
      const ruta = path.join(dirKanshi, "kanshi.lock");
      if (!fs.existsSync(ruta)) return;
      const prev = JSON.parse(fs.readFileSync(ruta, "utf8"));
      if (prev.pid === process.pid) fs.unlinkSync(ruta);
    } catch { /* nada */ }
  }

  /** Verifica que los modelos existan, sean AUTÉNTICOS (SHA-256), carguen y
   *  respondan (warmup). La coherencia se contrasta contra la meta REAL cargada. */
  async function verificarModelos() {
    for (const f of MODELOS_REQUERIDOS) {
      const p = path.join(dirModelos, f);
      if (!fs.existsSync(p)) return { ok: false, razon: `falta ${f}` };
      if (fs.statSync(p).size === 0) return { ok: false, razon: `${f} vacío` };
    }
    const meta = runtime.meta;
    if (!meta) return { ok: false, razon: "meta.json no cargada" };
    // coherencia de especificaciones entre meta y tokenizador (meta REAL, no this)
    try {
      const tok = JSON.parse(fs.readFileSync(path.join(dirModelos, "tokenizer.json"), "utf8"));
      if (meta.tokenizer?.spec && tok.spec && tok.spec !== meta.tokenizer.spec) {
        return { ok: false, razon: `spec de tokenizador (${tok.spec}) no coincide con meta (${meta.tokenizer.spec})` };
      }
    } catch (e) { return { ok: false, razon: `modelos ilegibles: ${e.message}` }; }
    // integridad CRIPTOGRÁFICA: manifiesto SHA-256 dentro de meta.json
    if (meta.files_sha256) {
      for (const [f, hashEsperado] of Object.entries(meta.files_sha256)) {
        const p = path.join(dirModelos, f);
        if (!fs.existsSync(p)) return { ok: false, razon: `falta ${f} (exigido por el manifiesto)` };
        const hashReal = crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex");
        if (hashReal !== hashEsperado) {
          return { ok: false, razon: `${f} NO coincide con el manifiesto SHA-256 (¿archivo manipulado o corrupto?)` };
        }
      }
    }
    // warmup: una inferencia real de extremo a extremo
    const t0 = performance.now?.() ?? Date.now();
    const out = await runtime.decide("mensaje de calentamiento del motor");
    const ms = (performance.now?.() ?? Date.now()) - t0;
    if (!out || !out.answers || Object.keys(out.answers).length === 0) {
      return { ok: false, razon: "el warmup no produjo respuestas" };
    }
    return { ok: true, razon: `warmup ${ms.toFixed(1)} ms, backend ${runtime.backendImpl.backend}, ${runtime.taskOrder.length} tareas, modelo ${runtime.modeloVersion ?? "?"}` };
  }

  async function iniciar() {
    for (const a of avisosConfig) {
      bitacora.log("nucleo", "config", "config", 0.5, "review", a, false);
    }
    candado = adquirirCandado();
    if (!candado.propio) {
      bitacora.log("nucleo", "instancia_duplicada", path.join(dirKanshi, "kanshi.lock"), 0.9, "review",
        `otra instancia viva (pid ${candado.pid}) — operaciones automáticas DESACTIVADAS aquí para no duplicar purgas; los filtros siguen operando`, false);
    }
    registrarLiberador(liberarCandado);   // un solo hook global, sin fuga de listeners
    try {
      await runtime.init();
      const ver = await verificarModelos();
      motorSano = ver.ok;
      bitacora.log("nucleo", "init", dirModelos, ver.ok ? 1 : 0, ver.ok ? "auto" : "review",
        ver.ok ? `motor cargado y verificado: ${ver.razon}`
               : `motor NO sano (${ver.razon}); Kanshi opera solo con políticas internas`, ver.ok);
    } catch (e) {
      motorSano = false;
      metricas.registrarError();
      bitacora.log("nucleo", "init", dirModelos, 0, "review",
        `motor NO disponible (${e.message}); Kanshi opera solo con políticas internas`, false);
    }
    if (cfg.ops.activas && candado.propio) {
      // primer ciclo a los 90 s de arrancar, luego cada intervalo
      setTimeout(() => cicloOps(), 90_000).unref?.();
      timer = setInterval(() => cicloOps(), cfg.ops.intervaloMin * 60_000);
      timer.unref?.();
    }
    // scheduler del autoloop: solo la instancia propia (como las ops)
    if (candado.propio) autoloop.iniciar();
    return api;
  }

  function cicloOps() {
    if (!candado.propio) return null;   // instancia duplicada: jamás purgar en paralelo
    try {
      const r = ops.ciclo();
      metricas.registrarCicloOps(r);
      metricas.persistir(metricasArchivo);
      bitacora.log("nucleo", "ciclo", raiz, 1, "auto",
        `ciclo ops: ${r.resumen}${r.valvula_activada ? " ⚠️ VÁLVULA activada" : ""}${r.disco_bajo ? " ⚠️ DISCO BAJO" : ""}`, true);
      return r;
    } catch (e) {
      metricas.registrarError();
      bitacora.log("nucleo", "ciclo", raiz, 0, "review", `error en ciclo: ${e.message}`, false);
      return null;
    }
  }

  /**
   * FILTRO SILENCIOSO — llamar desde el núcleo por cada mensaje entrante de
   * grupo, ANTES del router de comandos. Devuelve qué se hizo; NUNCA envía
   * mensajes al usuario. sock solo se usa para borrar/expulsar.
   * Tolera: socket caído (delete/kick fallan → bitácora, sin crash), mensajes
   * gigantes (tope), entregas duplicadas (dedupe), remitentes @lid (normalizado).
   */
  async function filtrarMensaje(sock, { chatId, senderId, texto, mensajeCrudo, esGrupo, esAdminOPropio, grupoHabilitado }) {
    try {
      if (!cfg.filtros.activos || !texto || !esGrupo || esAdminOPropio) return { accion: "ninguna" };
      if (grupoHabilitado === false) return { accion: "ninguna", razon: "grupo sin Kanshi" };
      // Filtro anti-inocentes: invocación de descarga (.play, .tiktok, .fb…)
      // jamás se toca, traiga el enlace que traiga y sea del tamaño que sea.
      if (esComandoDescargaExento(texto)) return { accion: "ninguna", razon: "comando de descarga exento" };
      if (!runtime.backendImpl || !motorSano) return { accion: "ninguna", razon: "motor no disponible" };

      // dedupe por id de mensaje: Meta reintrega entregas, strike jamás doble
      const idMsg = mensajeCrudo?.key?.id;
      if (idMsg && dedupe.visto(String(idMsg))) {
        metricas.registrarDuplicado();
        return { accion: "ninguna", razon: "duplicado" };
      }

      const { id: remitente } = normalizarRemitente(senderId, mensajeCrudo);
      const textoCap = String(texto).slice(0, MAX_TEXTO);   // tope anti-DoS
      // Freno: sin enlaces no se filtra nada; el texto normal nunca se toca.
      const urls = extraerUrls(textoCap);
      if (!urls.length) return { accion: "ninguna", razon: "sin enlaces" };
      const enlaceMalo = urls.some(esEnlaceMalo);

      // caché LRU por hash del texto COMPLETO + versión del modelo.
      // Se cachea la decisión BASE (sin contexto): la severidad (freno
      // inocencia/anti-raid) depende del remitente y se aplica POST-caché,
      // así un mismo texto cacheado no hereda el contexto de otro remitente.
      const clave = claveCache(textoCap);
      const t0 = performance.now?.() ?? Date.now();
      let decision = cache.obtener(clave);
      const desdeCache = !!decision;
      if (!decision) {
        try {
          decision = await runtime.decide(textoCap);
          cache.poner(clave, decision);
        } catch {
          metricas.registrarError();
          return { accion: "ninguna", razon: "error de inferencia (no se filtra)" };
        }
      }
      const latenciaMs = (performance.now?.() ?? Date.now()) - t0;
      metricas.registrarDecision({ latenciaMs, desdeCache });

      // contexto del remitente: registrar el mensaje + aplicar severidad
      // post-proceso (solo puede tornar 'auto' -> 'review', jamás la inversa)
      runtime.registrarContexto(remitente, strikes.ver(chatId, remitente)?.total || 0);
      decision = aplicarSeveridad(decision, runtime.contextoRemitente(remitente),
        (runtime.meta && runtime.meta.action_policy) || {});

      // histograma de probabilidades: señal de deriva del modelo.
      // Se registra POR TAREA (histProbsPorTarea) para monitorear deriva de
      // cada flujo, y el máximo global para la alerta agregada. N7.
      let maxProb = 0;
      for (const tid of cfg.filtros.tareas) {
        const a = decision.answers[tid];
        if (a && a.prob > maxProb) maxProb = a.prob;
        if (a) metricas.registrarProb(a.prob, tid);
      }
      if (cfg.filtros.tareas.length === 0) metricas.registrarProb(maxProb);

      const versionModelo = runtime.modeloVersion ?? "?";
      // instancia duplicada: observación SIN actuar. Si dos procesos comparten
      // data/, ambos filtran y ambos borran/kick/strike → doble acción
      // silenciosa. Aquí se decide y se bitaquea, pero jamás se actúa ni se
      // escribe strikes (el dueño de la instancia es quien actúa).
      if (!candado.propio) {
        bitacora.log("filtro", "observacion", `${chatId}/${remitente}`, maxProb, "review",
          `instancia duplicada (pid ${candado.pid}): se decide pero NO se actúa (evitar doble delete/kick/strike)`,
          false, false, "", { modelo: versionModelo, idMsg });
        return { accion: "ninguna", razon: "observación (instancia duplicada)", latenciaMs };
      }
      let huboReview = false;
      for (const tid of cfg.filtros.tareas) {
        const ans = decision.answers[tid];
        const umbral = Number(runtime.thresholds[tid] ?? 0.6);
        const esBlocking = runtime.blocking[tid] !== false;
        // solo ruta AUTO acciona; review jamás sanciona (queda en bitácora)
        const umbralGrupo = enlaceMalo ? umbral : Math.max(umbral, 0.85);
        // FRENO por grupo: solo la tarea scam y solo borrar en silencio.
        // Sin strikes ni expulsiones: un falso positivo jamás lastima a nadie.
        if (tid === "scam" && esBlocking && ans && ans.route === "auto" && ans.yes && ans.prob >= umbralGrupo) {
          try {
            await sock.sendMessage(chatId, { delete: mensajeCrudo.key });
          } catch (e) {
            metricas.registrarError();
            bitacora.log("filtro", "delete_fallido", `${chatId}/${remitente}`, ans.prob, "review",
              `no se pudo borrar (${e.message}); ¿socket caído o bot sin admin?`, false,
              false, "", { modelo: versionModelo, idMsg });
          }
          bitacora.log("filtro", "delete_grupo", `${chatId}/${remitente}`, ans.prob, "auto",
            `${tid} con enlace ${enlaceMalo ? "malo conocido" : "sospechoso"}: ${ans.prob.toFixed(3)} >= ${umbralGrupo} — borrado silencioso (freno por grupo, sin strike)`, true,
            false, "", { modelo: versionModelo, idMsg });
          metricas.registrarAccion("delete", tid);
          return { accion: "delete", tarea: tid, prob: ans.prob, latenciaMs };
        }
        if (ans && ans.route === "review" && ans.yes) huboReview = true;
      }
      if (huboReview) {
        metricas.registrarReview();
        if (debeRegistrarReview(`${chatId}/${remitente}`)) {   // agregado: 1/min por usuario
          bitacora.log("filtro", "review", `${chatId}/${remitente}`, 0.5, "review",
            `mensaje dudoso registrado sin sancionar`, false, false, "", { modelo: versionModelo, idMsg });
        }
      } else {
        metricas.registrarInocente();
      }
      return { accion: "ninguna", latenciaMs };
    } catch (e) {
      // última red de seguridad: el filtro JAMÁS propaga una excepción al núcleo
      metricas.registrarError();
      try { bitacora.log("filtro", "error_interno", `${chatId}/${senderId}`, 0, "review", `excepción contenida: ${e.message}`, false); } catch { /* nada */ }
      return { accion: "ninguna", razon: "error interno contenido" };
    }
  }

  /** Apagado ordenado opcional: engancha SIGTERM/SIGINT. Si no se entrega
   *  callback, termina el proceso con 0 tras limpiar (patrón estándar Node). */
  function instalarApagado(alTerminar) {
    let hecho = false;
    const manejar = (senal) => {
      if (hecho) return;
      hecho = true;
      try { bitacora.log("nucleo", "apagado", raiz, 1, "auto", `apagado ordenado por ${senal}`, true); } catch { /* nada */ }
      detener();
      try { metricas.persistir(metricasArchivo); } catch { /* nada */ }
      if (typeof alTerminar === "function") { try { alTerminar(senal); } catch { /* nada */ } }
      else process.exit(0);
    };
    process.once("SIGTERM", () => manejar("SIGTERM"));
    process.once("SIGINT", () => manejar("SIGINT"));
    return manejar;
  }

  function estado() {
    return {
      motor: motorSano ? runtime.backendImpl?.backend : "no disponible (solo políticas internas)",
      versionModelo: runtime.modeloVersion ?? null,
      tareas: runtime.taskOrder || [],
      filtros: cfg.filtros.activos ? "ACTIVOS" : "APAGADOS",
      ops: cfg.ops.activas ? (!candado.propio ? "DESACTIVADAS (instancia duplicada)" : cfg.ops.dryRun ? "ACTIVAS (dry_run)" : "ACTIVAS") : "APAGADAS",
      cache: cache.tamano(),
      dedupe: dedupe.tamano(),
      strikes: strikes.estadisticas(),
      instancia: candado.propio ? `propia (pid ${process.pid})` : `duplicada — viva pid ${candado.pid}`,
      avisosConfig,
    };
  }

  function detener() {
    if (timer) clearInterval(timer);
    timer = null;
    try { autoloop.detener(); } catch { /* nada */ }
    liberarCandado();
  }

  function enviarFeedback({ texto, tarea, etiqueta }) {
    const r = agregarFeedback({ raiz, texto, tarea, etiqueta });
    if (!r.ok) return { ok: false, razon: r.razon };
    // N28: el feedback del admin marca un silent_delete como TP (etiqueta 1)
    // o FP (etiqueta 0) → alimenta el ajuste de thresholds/deriva.
    try { metricas.registrarFeedback(tarea, Number(etiqueta) === 1); } catch { /* nada */ }
    bitacora.log("feedback", "registrado", r.ruta, Number(etiqueta) === 1 ? 1 : 0.5, "review",
      `feedback del admin: tarea=${tarea} etiqueta=${etiqueta} → cola ${path.basename(r.ruta)}`, true);
    return { ok: true, ruta: r.ruta };
  }

  const api = { iniciar, filtrarMensaje, cicloOps, detener, instalarApagado, estado,
                runtime, ops, strikes, bitacora, metricas, cfg, enviarFeedback,
                autoloop, _normalizarRemitente: normalizarRemitente };
  return api;
}
