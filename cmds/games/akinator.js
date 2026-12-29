/**

· Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
· Copyright (C) 2026 riokuroxi-svg
· SPDX-License-Identifier: AGPL-3.0-only
·
· Este archivo está protegido. El uso de IA, traducción, refactorización o
· reescritura de código NO exime de las obligaciones de la licencia AGPL-3.0.
· Ver archivo NOTICE para más detalles.
  */
import { quickReply, sendInteractive } from "#interactive";

const TIMEOUT_MS = 5 * 60 * 1000;

// 0 Sí · 1 No · 2 No sé · 3 Probablemente sí · 4 Probablemente no
const MAPA_RESPUESTAS = {
  "si": 0, "sí": 0, "s": 0, "yes": 0, "0": 0,
  "no": 1, "n": 1, "1": 1,
  "nose": 2, "no se": 2, "no sé": 2, "ns": 2, "2": 2,
  "psi": 3, "ps": 3, "probablemente": 3, "3": 3,
  "pno": 4, "pn": 4, "probablemente no": 4, "4": 4,
};

const partidas = new Map();
let libCache = null;

async function cargarLib() {
  if (!libCache) libCache = await import("akinator-client");
  return libCache;
}

/** Mensaje para el jugador según el error del wrapper (sin tecnicismos). */
function mensajeError(e) {
  const codigo = String(e?.code || e?.name || "");
  if (codigo.includes("ANTI_BOT") || /403|challenge/i.test(String(e?.message || ""))) {
    const espera = Number(e?.retryAfter);
    const cola = Number.isFinite(espera) && espera > 0 ? ` Reintenta en ~${Math.ceil(espera)} s.` : " Reintenta en unos minutos.";
    return `🛡️ Akinator bloqueó la conexión (anti-bot) desde este servidor.${cola}`;
  }
  if (codigo.includes("MODULE_NOT_FOUND") || /akinator-client|ERR_MODULE_NOT_FOUND/i.test(String(e?.message || "")) || /Cannot find package/i.test(String(e?.message || ""))) {
    return "⚠️ Falta la dependencia de Akinator en esta instalación. Vuelve a instalar el bot (npm install) y prueba otra vez.";
  }
  return `⚠️ Se cortó la conexión con Akinator (${e?.message || "error de red"}). Prueba otra vez con *.akinator*.`;
}

function aplicarResultado(state, r) {
  if (!r || typeof r !== "object") return;
  if (r.question) state.question = String(r.question);
  if (r.progression !== undefined) state.progression = Number(r.progression);
  if (r.step !== undefined) state.step = Number(r.step);
}

function tomarPropuesta(state) {
  const g = state.client.winResult || {};
  state.modo = "adivina";
  state.guess = {
    name: g.name || "¿?",
    desc: g.description || "",
    photo: g.pictureUrl || "",
    pseudo: g.submittedBy || "",
  };
}

async function iniciarPartida(starter) {
  const lib = await cargarLib();
  const client = new lib.AkinatorClient({
    language: lib.Languages.Spanish,
    theme: lib.Themes.Character,
    childMode: true,
  });
  const r = await client.start();
  const state = {
    starter, client, lib,
    question: r?.question || client.question || "",
    progression: r?.progression ?? 0,
    step: r?.step ?? 1,
    historia: 0, modo: "preguntas", guess: null, ko: false, temporizador: null,
  };
  if (r?.won) tomarPropuesta(state);
  return state;
}

async function responder(state, ans) {
  const r = await state.client.answer(ans);
  aplicarResultado(state, r);
  state.historia++;
  if (r?.won) { tomarPropuesta(state); return "adivina"; }
  if (r?.ko) { state.ko = true; return "ko"; }
  return "pregunta";
}

async function retroceder(state) {
  const r = await state.client.back();
  aplicarResultado(state, r);
  if (!r?.question && state.client.question) state.question = state.client.question;
  state.historia = Math.max(0, state.historia - 1);
  state.modo = "preguntas";
  state.guess = null;
}

async function excluir(state) {
  const r = await state.client.continue();
  aplicarResultado(state, r);
  if (r?.won) { tomarPropuesta(state); return "adivina"; }
  if (r?.ko) { state.ko = true; return "ko"; }
  state.modo = "preguntas";
  return "pregunta";
}

async function confirmar(state) {
  try { await state.client.submitWin(); } catch { /* cortesía: que no rompa el chat */ }
}

function botonesPregunta() {
  return {
    buttons: [
      quickReply("✅ Sí", "akinator:0"),
      quickReply("❌ No", "akinator:1"),
      quickReply("🤔 No sé", "akinator:2"),
      quickReply("👍 Probablemente sí", "akinator:3"),
      quickReply("👎 Probablemente no", "akinator:4"),
      quickReply("↩ Rehacer", "akinator:back"),
    ],
    hoja: { titulo: "Akinator", boton: "Ver respuestas", divisiones: [6] },
  };
}

async function mostrarPregunta(sock, chatId, state, cita) {
  const cuerpo = `🧞 *Akinator* · progreso ${Math.round(Number(state.progression) || 0)}%\n\n*${state.question}*\n\n_Responde con un botón o escribe: si · no · nose · psi · pno · atrás_`;
  try {
    await sendInteractive(sock, chatId, {
      body: cuerpo, footer: "Akinator online",
      ...botonesPregunta(), quoted: cita,
    });
  } catch {
    await sock.reply(chatId, cuerpo, cita);
  }
}

async function mostrarAdivinanza(sock, chatId, state, cita) {
  const g = state.guess;
  const cuerpo = `🎯 *¡Creo que ya lo tengo!*\n\n¿Tu personaje es *${g.name}*${g.desc ? `\n_${g.desc.slice(0, 160)}_` : ""}\n\n_Toca «¡Sí, acertó!» o «No, sigue…»_`;
  try {
    await sendInteractive(sock, chatId, {
      body: cuerpo, footer: "Akinator online",
      ...(g.photo ? { image: g.photo } : {}),
      buttons: [
        quickReply("🏆 ¡Sí, acertó!", "akinator:ok"),
        quickReply("🙈 No, sigue…", "akinator:no"),
      ],
      hoja: { titulo: "¿Acertó?", boton: "Ver opciones", divisiones: [2] },
      quoted: cita,
    });
  } catch {
    await sock.reply(chatId, cuerpo, cita);
  }
}

function rearmarTemporizador(sock, chatId, state, cita) {
  clearTimeout(state.temporizador);
  state.temporizador = setTimeout(async () => {
    if (partidas.get(chatId) === state) {
      partidas.delete(chatId);
      try { await sock.reply(chatId, "⏰ *Akinator:* tiempo agotado, partida cerrada. Usa *.akinator* para otra.", cita); } catch {}
    }
  }, TIMEOUT_MS);
  if (typeof state.temporizador?.unref === "function") state.temporizador.unref();
}

function cerrarPartida(chatId, state) {
  clearTimeout(state?.temporizador);
  partidas.delete(chatId);
}

const esDelJugador = (state, sender) =>
  String(state.starter) === String(sender) ||
  String(state.starter).replace(/\D/g, "") === String(sender || "").replace(/\D/g, "");

async function procesarAccion(sock, chatId, state, accion, cita) {
  rearmarTemporizador(sock, chatId, state, cita);
  if (accion === "salir") {
    cerrarPartida(chatId, state);
    await sock.reply(chatId, "🚪 *Akinator:* partida cerrada. ¡Hasta la próxima!", cita);
    return true;
  }
  try {
    if (state.modo === "adivina") {
      if (accion === "ok") {
        const nombre = state.guess?.name || "¿?";
        await confirmar(state);
        cerrarPartida(chatId, state);
        await sock.reply(chatId, `🏆 *¡Acertó!* Era *${nombre}*. Akinator siempre gana… casi siempre.`, cita);
        return true;
      }
      if (accion === "no") {
        const r = await excluir(state);
        if (r === "ko") {
          cerrarPartida(chatId, state);
          await sock.reply(chatId, "🧞 *Akinator se rinde:* no lo adiviné esta vez. Piensa otro personaje y prueba con *.akinator*.", cita);
          return true;
        }
        if (r === "adivina") await mostrarAdivinanza(sock, chatId, state, cita);
        else await mostrarPregunta(sock, chatId, state, cita);
        return true;
      }
      return false;
    }
    if (accion === "back") {
      if (state.historia <= 0) {
        await sock.reply(chatId, "↩ Nada que rehacer: es la primera pregunta.", cita);
        return true;
      }
      await retroceder(state);
      await mostrarPregunta(sock, chatId, state, cita);
      return true;
    }
    const ans = MAPA_RESPUESTAS[accion];
    if (ans === undefined) return false;
    const r = await responder(state, ans);
    if (r === "ko") {
      cerrarPartida(chatId, state);
      await sock.reply(chatId, "🧞 *Akinator se rinde:* no pude adivinarlo. Piensa otro personaje y prueba con *.akinator*.", cita);
      return true;
    }
    if (r === "adivina") await mostrarAdivinanza(sock, chatId, state, cita);
    else await mostrarPregunta(sock, chatId, state, cita);
    return true;
  } catch (e) {
    cerrarPartida(chatId, state);
    try { await sock.reply(chatId, mensajeError(e), cita); } catch {}
    return true;
  }
}

export default {
  name: "akinator",
  aliases: ["akina"],
  category: "games",
  description: "Akinator online 🧞 Piensa un personaje y lo adivino con preguntas (botones Sí/No).",
  usage: ".akinator",
  cooldown: 5,

  before: async ({ msg, sock }) => {
    const chatId = msg.chat;
    const state = partidas.get(chatId);
    if (!state || !esDelJugador(state, msg.sender)) return;
    const texto = String(msg.text || "").trim().toLowerCase();
    if (!texto || texto.startsWith(".") || texto.startsWith("#") || texto.startsWith("/") || texto.startsWith("!")) return;
    const accion = MAPA_RESPUESTAS[texto] !== undefined ? texto
      : (texto === "atras" || texto === "atrás" || texto === "back" ? "back"
      : (texto === "salir" || texto === "stop" ? "salir" : null));
    if (!accion) return;
    const hecho = await procesarAccion(sock, chatId, state, accion, msg);
    if (hecho) return true;
  },

  async handler(sock, ctx) {
    const chatId = ctx.chatId;
    const starter = (ctx.msg?.sender || ctx.senderId || ctx.sender || "");
    const accionRaw = String(ctx.args?.[0] || "").toLowerCase().replace(/^:/, "");
    let state = partidas.get(chatId);

    if (!state) {
      if (accionRaw) return "🧞 No hay partida de Akinator en este chat. Empieza una con *.akinator*.";
      try {
        await sock.sendMessage(chatId, { text: "🧞 *Akinator* está pensando en un personaje…" }, { quoted: ctx.full }).catch(() => {});
        state = await iniciarPartida(starter);
      } catch (e) {
        return mensajeError(e);
      }
      partidas.set(chatId, state);
      rearmarTemporizador(sock, chatId, state, ctx.full);
      if (state.modo === "adivina") await mostrarAdivinanza(sock, chatId, state, ctx.full);
      else await mostrarPregunta(sock, chatId, state, ctx.full);
      return null;
    }

    if (!esDelJugador(state, starter)) return "🧞 Esa partida la está jugando otra persona en este chat.";
    if (!accionRaw) {
      if (state.modo === "adivina") await mostrarAdivinanza(sock, chatId, state, ctx.full);
      else await mostrarPregunta(sock, chatId, state, ctx.full);
      return null;
    }
    const accion = MAPA_RESPUESTAS[accionRaw] !== undefined ? accionRaw
      : (accionRaw === "atras" || accionRaw === "atrás" ? "back" : accionRaw);
    const hecho = await procesarAccion(sock, chatId, state, accion, ctx.full);
    return hecho ? null : "🧞 Usa los botones (Sí/No/No sé/Probablemente) o escribe *si*, *no*, *nose*…";
  },
};

export { MAPA_RESPUESTAS as _MAPA_RESPUESTAS_AKINATOR, mensajeError as _mensajeErrorAkinator };
