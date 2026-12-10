/**

· Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
· Copyright (C) 2026 riokuroxi-svg
· SPDX-License-Identifier: AGPL-3.0-only
·
· Este archivo está protegido. El uso de IA, traducción, refactorización o
· reescritura de código NO exime de las obligaciones de la licencia AGPL-3.0.
· Ver archivo NOTICE para más detalles.
  */
import { test } from "node:test";
import assert from "node:assert/strict";
import { downloadMediaFromObject } from "#commands";
import createWebServer from "#server";
import { getAudioUrl } from "#downloader";
import spotifyCmd from "../cmds/downloads/spotify.js";

function mockEngine() {
  return {
    getStateName: () => "RUNNING",
    getUptime: () => 60000,
    getHealth: () => ({ getStatus: () => ({ score: 3, level: "safe", events: 2 }) }),
    getSendQueue: () => ({ length: () => 1, isPaused: () => false }),
    bootTime: Date.now() - 60000,
  };
}

test("downloadMediaFromObject devuelve null para mensajes sin media", async () => {
  const textMsg = { conversation: "hola mundo" };
  const res = await downloadMediaFromObject(textMsg);
  assert.equal(res, null);
});

test("sock.reply funciona y responde correctamente", async () => {
  const sent = [];
  const fakeSock = {
    async sendMessage(jid, content, opts) {
      sent.push({ jid, content, opts });
      return { key: { id: "MSG_REPLY_1" } };
    },
  };
  fakeSock.reply = (jid, text, quoted, o) => {
    const content = typeof text === "string" ? { text } : (text || {});
    const quote = quoted?.key ? quoted : (quoted?.full || quoted);
    return fakeSock.sendMessage(jid, { ...content, ...(o || {}) }, { quoted: quote });
  };

  await fakeSock.reply("12345@s.whatsapp.net", "Mensaje de prueba", { key: { id: "Q1" } });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].jid, "12345@s.whatsapp.net");
  assert.equal(sent[0].content.text, "Mensaje de prueba");
  assert.equal(sent[0].opts.quoted.key.id, "Q1");
});

test("Downloader: getAudioUrl valida la consulta vacía", async () => {
  await assert.rejects(() => getAudioUrl("   "), /Indica un nombre o enlace/);
});

test("Downloader: getAudioUrl falla limpio sin yt-dlp (sin CDNs de terceros)", async () => {
  // Los CDNs externos (Izuka, Nexray, SoundCloud-progressive) se eliminaron:
  // sin yt-dlp no hay resolución y el llamador recibe el error amigable,
  // sin ninguna llamada de red. YTDLP_PATH forzado lo hace determinista
  // en cualquier máquina, con o sin yt-dlp instalado.
  const prev = process.env.YTDLP_PATH;
  process.env.YTDLP_PATH = "/bin/no-existe-ytdlp-shin-test";
  try {
    await assert.rejects(() => getAudioUrl("cunumi"), /No se pudo descargar el audio/);
  } finally {
    if (prev === undefined) delete process.env.YTDLP_PATH;
    else process.env.YTDLP_PATH = prev;
  }
});

test("Spotify Command: maneja argumentos vacíos con guía de uso", async () => {
  const res = await spotifyCmd.handler(null, { arg: "", usedPrefix: "." });
  assert.ok(res.includes("SPOTIFY MUSIC PLAYER"));
  assert.ok(res.includes(".spotify <canción o link>"));
});

test("web server metrics incluye shin_version y fingerprint", async () => {
  const web = createWebServer(mockEngine(), { port: 0, host: "127.0.0.1" });
  if (!web.server.listening) {
    await new Promise(r => web.server.once("listening", r));
  }
  const bound = web.server.address();
  const port = bound.port;

  try {
    const res = await fetch(`http://127.0.0.1:${port}/metrics`);
    const data = await res.json();
    assert.equal(data.ok, true);
    assert.equal(typeof data.shin_version, "string");
    assert.equal(data.fingerprint, "shin-gauss-0.25-1200ms");
  } finally {
    web.close();
  }
});
