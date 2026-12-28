/**
· Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
· Copyright (C) 2026 riokuroxi-svg
· SPDX-License-Identifier: AGPL-3.0-only
·
· Este archivo está protegido. El uso de IA, traducción, refactorización o
· reescritura de código NO exime de las obligaciones de la licencia AGPL-3.0.
· Ver archivo NOTICE para más detalles.
  */
// ═══════════════════════════════════════════════════════════════════
//  estado-rich.test.js — Los comandos de estado en UN solo mensaje
//
//  `.runtime`, `.warmup`, `.kanshi estado|metricas`, `.health` e
//  `.infobot` responden con el mensaje integrado de `rich.js`
//  (`enviarEstadoIntegrado`): cita diseñada de estado arriba, los
//  datos en el cuerpo y botones `quick_reply` en línea debajo — sin
//  foto de portada ni hoja de opciones. Aquí se verifica ese único
//  mensaje (cuerpo + botones + cita). El ping va en arreglos-3.9.1.
// ═══════════════════════════════════════════════════════════════════

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import runtimeCmd from "../cmds/main/runtime.js";
import warmupCmd from "../cmds/main/warmup.js";
import kanshiCmd from "../cmds/owner/kanshi.js";
import { getDatabase } from "../src/storage/database.js";

// BD temporal: esta prueba ejerce el toggle de warmup
// (warmup_sin_limite) y NO debe escribir en la BD viva del laboratorio
// (data/shin.db) — una corrida anterior regresó el ajuste del dueño a
// "0" mientras probaba. getDatabase() es perezoso y lee SHIN_DB_PATH
// al crearse, así que basta fijarlo antes de la primera llamada.
const dirTemporal = fs.mkdtempSync(path.join(os.tmpdir(), "shin-estado-rich-"));
process.env.SHIN_DB_PATH = path.join(dirTemporal, "shin.db");

const CHAT = "5219999999999@s.whatsapp.net";

/** Socket falso que captura lo que sale por relay o por sendMessage. */
function sockFalso(enviados) {
  return {
    user: { id: "5210000000000:1@s.whatsapp.net" },
    relayMessage: async (jid, message) => {
      enviados.push({ jid, message });
    },
    sendMessage: async (jid, payload) => {
      enviados.push({ jid, message: payload });
      return { key: { id: "RESPALDO" } };
    },
  };
}

/** El cuerpo del mensaje integrado (o el texto del respaldo). */
function cuerpoDe(mensaje) {
  const cuerpo = mensaje?.interactiveMessage?.body?.text || mensaje?.text;
  assert.ok(cuerpo, "debe traer el cuerpo del mensaje integrado");
  return cuerpo;
}

/** ids de los botones quick_reply de un mensaje interactivo capturado. */
function idsBotones(mensaje) {
  const botones = mensaje?.interactiveMessage?.nativeFlowMessage?.buttons || [];
  return botones
    .map((b) => {
      try {
        return JSON.parse(b.buttonParamsJson || "{}").id;
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

test(".runtime manda el estado integrado en un solo mensaje", async () => {
  const enviados = [];
  const engine = {
    getUptime: () => 3661000,
    getHealth: () => ({ getStatus: () => ({ score: 10, level: "bajo" }) }),
    getSendQueue: () => ({ length: () => 2 }),
    getStateName: () => "RUNNING",
  };
  const salida = await runtimeCmd.handler(sockFalso(enviados), { chatId: CHAT }, engine);
  assert.equal(salida, null, "ya no devuelve texto: manda el integrado");
  assert.equal(enviados.length, 1, "un solo mensaje: sin foto ni segundo envío");
  const cuerpo = cuerpoDe(enviados[0].message);
  assert.match(cuerpo, /Estado/);
  assert.match(cuerpo, /RUNNING/);
  assert.match(cuerpo, /1h 1m 1s/);
  assert.deepEqual(idsBotones(enviados[0].message), ["ping", "health"]);
  assert.ok(
    enviados[0].message.interactiveMessage.contextInfo?.quotedMessage,
    "arriba va la cita diseñada de estado"
  );
});

function kanshiFalso() {
  return {
    estado: () => ({
      motor: "pure-js",
      versionModelo: "0.2.0",
      tareas: ["scam", "spam"],
      filtros: "ACTIVOS",
      ops: "ACTIVAS",
      instancia: "propia (pid 1)",
      cache: 0,
      dedupe: 0,
      strikes: { usuarios: 0, grupos: 0 },
      avisosConfig: [],
    }),
    ops: { ultimoResumen: () => null },
    cfg: {
      filtros: { maxWarns: 3, maxKicksPorHoraGrupo: 5 },
      ops: { intervaloMin: 30, maxBorradosPorCiclo: 50 },
    },
    bitacora: { archivo: "data/kanshi/ops_log.jsonl" },
    metricas: {
      snapshot: () => ({
        uptimeS: 60,
        procesados: 3,
        acciones: {},
        reviews: 1,
        inocentes: 2,
        cacheAciertos: 0,
        duplicados: 0,
        valvulasKick: 0,
        errores: 0,
        latenciaMs: { media: 1, p50: 1, p95: 2 },
        ciclosOps: 1,
        opsTotales: {
          temporalesBorrados: 0,
          descargasBorradas: 0,
          sesionesRespaldadas: 1,
          logsRotados: 0,
        },
        histProbs: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
        histProbsPorTarea: {},
        silentDeletes: {},
        feedbackTP: {},
        feedbackFP: {},
        historico: null,
      }),
    },
  };
}

test(".kanshi estado manda su panel integrado", async () => {
  const enviados = [];
  const engine = { getKanshi: () => kanshiFalso() };
  const salida = await kanshiCmd.handler(
    sockFalso(enviados),
    { chatId: CHAT, args: ["estado"] },
    engine
  );
  assert.equal(salida, null);
  assert.equal(enviados.length, 1, "un solo mensaje integrado");
  const cuerpo = cuerpoDe(enviados[0].message);
  assert.match(cuerpo, /pure-js/);
  assert.match(cuerpo, /scam, spam/);
  assert.ok(idsBotones(enviados[0].message).includes("kanshi metricas"));
});

test(".kanshi metricas manda sus métricas integradas", async () => {
  const enviados = [];
  const engine = { getKanshi: () => kanshiFalso() };
  const salida = await kanshiCmd.handler(
    sockFalso(enviados),
    { chatId: CHAT, args: ["metricas"] },
    engine
  );
  assert.equal(salida, null);
  assert.equal(enviados.length, 1, "un solo mensaje integrado");
  const cuerpo = cuerpoDe(enviados[0].message);
  assert.match(cuerpo, /Procesados/);
  assert.match(cuerpo, /distribución de probs/);
});

test(".warmup: el botón quita el límite de la sesión y el de restaurar lo devuelve", async () => {
  let limite = 20;
  let sinLimite = false;
  const throttler = {
    getStats: () => ({
      day: 1,
      dailyLimit: limite,
      msgsToday: 1,
      totalSent: 1,
      warmUpComplete: false,
      sinLimite,
    }),
    quitarLimite: () => {
      limite = 1e9;
      sinLimite = true;
    },
    restaurarLimite: () => {
      limite = 20;
      sinLimite = false;
    },
  };
  const engine = {
    getThrottler: () => throttler,
    getSendQueue: () => ({ length: () => 0 }),
  };

  const enviados1 = [];
  await warmupCmd.handler(sockFalso(enviados1), { chatId: CHAT, args: [] }, engine);
  assert.equal(enviados1.length, 1, "un solo mensaje integrado");
  assert.match(cuerpoDe(enviados1[0].message), /1 \/ 20/);
  assert.ok(idsBotones(enviados1[0].message).includes("warmup off"));

  // El botón «Quitar límite» entra como comando con argumento.
  const enviados2 = [];
  await warmupCmd.handler(sockFalso(enviados2), { chatId: CHAT, args: ["off"] }, engine);
  assert.equal(limite, 1e9, "el tope de la sesión quedó desactivado");
  assert.match(cuerpoDe(enviados2[0].message), /DESACTIVADO/);
  assert.match(
    cuerpoDe(enviados2[0].message),
    /Advertencia/,
    "con el límite quitado se muestra la advertencia"
  );
  assert.equal(
    getDatabase().settings.get("warmup_sin_limite"),
    "1",
    "el override quedó guardado entre reinicios"
  );
  assert.ok(idsBotones(enviados2[0].message).includes("warmup on"));

  const enviados3 = [];
  await warmupCmd.handler(sockFalso(enviados3), { chatId: CHAT, args: ["on"] }, engine);
  assert.equal(limite, 20, "el tope volvió");
  assert.equal(
    getDatabase().settings.get("warmup_sin_limite"),
    "0",
    "al restaurar, el guardado también vuelve"
  );
  assert.match(cuerpoDe(enviados3[0].message), /1 \/ 20/);
});

test(".health (vista pública) manda la salud integrada", async () => {
  const healthCmd = (await import("../cmds/main/health.js")).default;
  const enviados = [];
  const msg = {
    chat: CHAT,
    sender: CHAT,
    text: ".health",
    key: { remoteJid: CHAT, id: "SALUD1", fromMe: false },
    message: { conversation: ".health" },
    reply: async () => {},
  };
  await healthCmd.run({
    msg,
    sock: sockFalso(enviados),
    usedPrefix: ".",
    isOwner: false,
    command: "health",
  });
  assert.equal(enviados.length, 1, "un solo mensaje integrado");
  const cuerpo = cuerpoDe(enviados[0].message);
  assert.match(cuerpo, /Salud/);
  assert.match(cuerpo, /Errores recientes/);
  assert.ok(idsBotones(enviados[0].message).includes("ping"));
});

test(".infobot manda la info integrada", async () => {
  const infoCmd = (await import("../cmds/main/infobot.js")).default;
  const enviados = [];
  const msg = {
    chat: CHAT,
    sender: CHAT,
    text: ".infobot",
    key: { remoteJid: CHAT, id: "INFO1", fromMe: false },
    message: { conversation: ".infobot" },
    reply: async () => {},
  };
  await infoCmd.run({
    msg,
    sock: sockFalso(enviados),
    usedPrefix: ".",
    command: "infobot",
  });
  assert.equal(enviados.length, 1, "un solo mensaje integrado");
  const cuerpo = cuerpoDe(enviados[0].message);
  assert.match(cuerpo, /Información del bot/);
  assert.match(cuerpo, /Nombre corto/);
});
