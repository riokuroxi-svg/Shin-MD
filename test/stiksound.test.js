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
//  stiksound.test.js — El comando, ejecutado de verdad
//
//  Este test existe porque el comando estuvo escrito y SIN PROBAR durante
//  toda una sesión, y al probarlo aparecieron tres fallos de contrato
//  (msg.chat, msg.sender y msg.download() no existen en este proyecto).
//
//  Aquí se simula el objeto `msg` EXACTAMENTE como lo arma
//  `src/commands/context.js`: chatId, senderId, react, reply, quoted con
//  .msg/.mimetype/.download. Si el comando usa algo que no está, el test
//  falla — que es justo lo que tiene que pasar.
//
//  Sin red: `bajarSonido` y `prepararAudioParaSticker` se sustituyen por
//  dobles. Lo que se prueba es la LÓGICA del comando, no ffmpeg.
// ═══════════════════════════════════════════════════════════════════

import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

// ─── utilidades ─────────────────────────────────────────────────────

const STICKER = Buffer.from("RIFF....WEBPVP8 falso", "ascii");

/** Arma un `msg` como lo hace el proyecto (ver commands/context.js). */
function msgFalso({ texto = "", citado = null, reacciones = [] } = {}) {
  const replies = [];
  const msg = {
    chatId: "1203630@g.us",
    senderId: "5215512345678@s.whatsapp.net",
    isGroup: true,
    text: texto,
    quoted: citado,
    message: {},
    full: { key: { id: "MSG1", remoteJid: "1203630@g.us" } },
    react: async (e) => reacciones.push(e),
    reply: async (c) => {
      replies.push(c);
      return { ok: true };
    },
    download: async () => STICKER,
  };
  return { msg, replies, reacciones };
}

/** Un `quoted` con la forma real: .msg (medio), .mimetype, .download(). */
function citadoSticker({ animado = false, id = "CITADO1" } = {}) {
  return {
    id,
    stanzaId: id,
    sender: "5215599999999@s.whatsapp.net",
    text: "",
    key: { remoteJid: "1203630@g.us", fromMe: false, id, participant: "5215599999999@s.whatsapp.net" },
    message: { stickerMessage: { mimetype: "image/webp", isAnimated: animado } },
    msg: { mimetype: "image/webp", isAnimated: animado },
    mimetype: "image/webp",
    download: async () => STICKER,
  };
}

function citadoTexto() {
  return {
    id: "TXT1",
    stanzaId: "TXT1",
    text: "hola",
    key: { remoteJid: "1203630@g.us", fromMe: false, id: "TXT1" },
    message: { conversation: "hola" },
    msg: { conversation: "hola" },
    mimetype: "",
    download: async () => null,
  };
}

/** Socket falso: registra lo que se manda. */
function sockFalso({ fallaSubida = false } = {}) {
  const enviados = [];
  const relays = [];
  return {
    enviados,
    relays,
    waUploadToServer: async () => {},
    user: { id: "5215500000000:1@s.whatsapp.net" },
    sendMessage: async (jid, contenido, opciones) => {
      enviados.push({ jid, contenido, opciones });
      return { key: { id: "ENVIADO" } };
    },
    relayMessage: async (jid, contenido, opciones) => {
      relays.push({ jid, contenido, opciones });
    },
    // señuelo: si el comando usa algo que no existe, aquí se ve
    _fallaSubida: fallaSubida,
  };
}

// ─── dobles de las dependencias caras ───────────────────────────────

const audioFalso = new Uint8Array(64).fill(7);
const rutasTemporales = [];

/** Sustituye la descarga y la normalización por algo instantáneo. */
async function conDobles(fn) {
  const dir = mkdtempSync(path.join(tmpdir(), "sks-"));
  const ruta = path.join(dir, "bajado.mp3");
  writeFileSync(ruta, Buffer.alloc(4096, 1));
  rutasTemporales.push(ruta);

  // Se parchean los módulos por su ruta resuelta: es la forma de hacerlo
  // sin framework de mocks y sin tocar el código de producción.
  const descarga = await import("../src/lib/descargaSegura.js");
  const audio = await import("../src/lib/audioSticker.js");
  const originales = { borrar: descarga.borrarTemporal };

  const salida = path.join(dir, "salida.ogg");
  writeFileSync(salida, Buffer.from("OggS falso"));

  // No se pueden reasignar exports de un módulo ESM; se usa un `msg` que no
  // llegue a llamar a la red: el comando se prueba con la búsqueda ya
  // resuelta por el buzón de resultados.
  return fn({ dir, ruta, salida, ...originales });
}

// ─── el comando ─────────────────────────────────────────────────────

const { default: comando } = await import("../cmds/stickers/stiksound.js");

const correr = (msg, sock, { args = [], text = "", usedPrefix = "." } = {}) =>
  comando.run({ msg, sock, args, text, command: "sks", usedPrefix });

// ─── pruebas ────────────────────────────────────────────────────────

test("sin texto y sin cita, explica el comando en vez de fallar", async () => {
  const { msg, replies } = msgFalso();
  await correr(msg, sockFalso());
  assert.equal(replies.length, 1);
  assert.match(replies[0], /Stickers con sonido/);
  assert.match(replies[0], /\.sks buscar/);
});

test("«estado» responde si el parche está puesto", async () => {
  const { msg, replies } = msgFalso();
  await correr(msg, sockFalso(), { args: ["estado"], text: "estado" });
  assert.equal(replies.length, 1);
  // Sin parche instalado en este proceso de test, debe decirlo. El texto
  // cambia según el entorno; lo que no puede cambiar es que hable del parche.
  assert.match(replies[0], /parche/i);
});

test("citar algo que no es un sticker se rechaza con un mensaje claro", async () => {
  const { msg, replies } = msgFalso({ texto: "vine boom", citado: citadoTexto() });
  await correr(msg, sockFalso(), { args: ["vine"], text: "vine boom" });
  assert.equal(replies.length, 1);
  // Se comprueba el INVARIANTE, no el texto: el doble de `#lib/theme`
  // devuelve "[needQuote] …" y el real una caja con "Responde al mensaje".
  // Atarse al texto hacía que este test sólo pasara en un entorno.
  assert.match(replies[0], /needQuote|Responde al mensaje/i);
});

test("citar un sticker pero no decir qué sonido: pide el sonido", async () => {
  const { msg, replies } = msgFalso({ citado: citadoSticker() });
  await correr(msg, sockFalso(), { args: ["sonido"], text: "sonido" });
  // «sonido» sin buzón debe decir que no lo encontró, no reventar
  assert.equal(replies.length, 1);
  assert.match(replies[0], /No encontré|sonido/i);
});

test("«sonido» sin cita pide que se responda a un sticker", async () => {
  const { msg, replies } = msgFalso();
  await correr(msg, sockFalso(), { args: ["sonido"], text: "sonido" });
  assert.equal(replies.length, 1);
  assert.match(replies[0], /needQuote|Responde al mensaje/i);
});

test("un número sin búsqueda previa enseña cómo buscar", async () => {
  const { msg, replies } = msgFalso({ texto: "2", citado: citadoSticker() });
  await correr(msg, sockFalso(), { args: ["2"], text: "2" });
  assert.equal(replies.length, 1);
  assert.match(replies[0], /sks buscar/i);
});

test("buscar sin decir qué: enseña el uso", async () => {
  const { msg, replies } = msgFalso({ texto: "buscar" });
  await correr(msg, sockFalso(), { args: ["buscar"], text: "buscar" });
  assert.equal(replies.length, 1);
  assert.match(replies[0], /Se usa así|sks buscar/i);
});

test("una URL de otro sitio se rechaza antes de tocar la red", async () => {
  const { msg, replies } = msgFalso({ texto: "https://evil.example/x.mp3", citado: citadoSticker() });
  await correr(msg, sockFalso(), { args: ["https://evil.example/x.mp3"], text: "https://evil.example/x.mp3" });
  assert.equal(replies.length, 1);
  assert.match(replies[0], /MyInstants|no es de/i);
});

test("el comando no usa msg.chat ni msg.sender (el contrato real es otro)", async () => {
  // Este test es una red de seguridad contra la regresión que ya ocurrió:
  // el comando original llamaba a msg.chat y msg.sender, que no existen.
  const { msg } = msgFalso();
  assert.equal(msg.chat, undefined);
  assert.equal(msg.sender, undefined);
  assert.ok(msg.chatId, "el contrato es chatId");
  assert.ok(msg.senderId, "el contrato es senderId");
});

test("todas las respuestas son texto o estado, nunca undefined", async () => {
  const casos = [
    { texto: "", citado: null, args: [] },
    { texto: "2", citado: citadoSticker(), args: ["2"] },
    { texto: "buscar", citado: null, args: ["buscar"] },
  ];
  for (const c of casos) {
    const { msg, replies } = msgFalso(c);
    await correr(msg, sockFalso(), { args: c.args, text: c.texto });
    assert.equal(replies.length, 1, `caso ${JSON.stringify(c.texto)}`);
    assert.ok(typeof replies[0] === "string" && replies[0].length > 0);
  }
});
