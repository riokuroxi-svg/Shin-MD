/**

· Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
· Copyright (C) 2026 riokuroxi-svg
· SPDX-License-Identifier: AGPL-3.0-only
·
· Este archivo está protegido. El uso de IA, traducción, refactorización o
· reescritura de código NO exime de las obligaciones de la licencia AGPL-3.0.
· Ver archivo NOTICE para más detalles.
  */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { portadaPrincipalDelMenu, portadaDeCategoria } from "#menu-media";
import { extraerUrlVideoIzuka } from "#lib/play-fuentes";
import axios from "axios";
import menu from "../cmds/main/menu.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RAIZ = path.resolve(__dirname, "..");

test("menu-media: portadaPrincipalDelMenu y portadaDeCategoria cargan las 4 imágenes HD de Waguri", () => {
  const principal = portadaPrincipalDelMenu();
  assert.ok(principal && Buffer.isBuffer(principal.buffer), "portada principal debe existir");
  assert.equal(principal.buffer[0], 0xff);
  assert.equal(principal.buffer[1], 0xd8);
  assert.match(principal.path, /waguri-main\.jpg$/);

  const anime = portadaDeCategoria("anime");
  const descargas = portadaDeCategoria("downloads");
  const juegos = portadaDeCategoria("games");
  const desconocida = portadaDeCategoria("inexistente");

  assert.match(anime.path, /waguri-pastel\.jpg$/);
  assert.match(descargas.path, /waguri-invierno\.jpg$/);
  assert.match(juegos.path, /waguri-pop\.jpg$/);
  assert.match(desconocida.path, /waguri-main\.jpg$/);

  const distintas = new Set([principal.path, anime.path, descargas.path, juegos.path]);
  assert.equal(distintas.size, 4, "deben usarse las 4 imágenes distintas entre menú principal y categorías");
});

test("cmds/main/menu.js: menú principal usa imagen normal HD (fotoLive: false), sin audio y submenús usan portadaDeCategoria", () => {
  const src = fs.readFileSync(path.join(RAIZ, "cmds/main/menu.js"), "utf8");
  assert.match(src, /fotoLive:\s*false/, "el menú principal no debe activar Foto Live por defecto");
  assert.doesNotMatch(src, /fotoLive:\s*!pideVideo/, "no debe reactivarse Foto Live en el menú principal");
  assert.doesNotMatch(src, /notaDeVoz:\s*true/, "el menú no debe enviar nota de voz por defecto");
  assert.match(src, /portadaDeCategoria\(matchedCat\)/, "submenús de categoría deben usar portadaDeCategoria");
});

test("menu botones informa si fallan tanto el interactivo como el respaldo", async () => {
  const anterior = axios.get;
  axios.get = async () => { throw new Error("sin red"); };
  const sock = {
    user: { id: "5210000000000@s.whatsapp.net" },
    async relayMessage() { throw new Error("envío interactivo fallido"); },
    async sendMessage() { throw new Error("envío de respaldo fallido"); },
  };
  try {
    const result = await menu.handler(sock, {
      arg: "botones", chatId: "5210000000001@s.whatsapp.net", usedPrefix: ".", full: {},
    }, {}, new Map());
    assert.match(result, /No pude enviar la demostración/);
  } finally {
    axios.get = anterior;
  }
});

test("menu lista navega páginas y no atribuye rango de dueño a quien no lo es", async () => {
  const previo = process.env.MENU_MODO;
  const anterior = axios.get;
  process.env.MENU_MODO = "lista";
  axios.get = async () => { throw new Error("sin red"); };
  const enviados = [];
  const sock = {
    user: { id: "5210000000000@s.whatsapp.net" },
    async relayMessage(jid, message) { enviados.push(message); },
    async sendMessage() { return { key: { id: "OK" } }; },
  };
  const comandos = new Map(Array.from({ length: 20 }, (_, i) => [
    `cmd${i}`, { name: `cmd${i}`, category: "grupo", description: "prueba" },
  ]));
  const ctx = { arg: "", chatId: "5210000000001@s.whatsapp.net", senderId: "5210000000001@s.whatsapp.net", usedPrefix: ".", full: { key: { remoteJid: "5210000000001@s.whatsapp.net", id: "ORIGINAL", fromMe: false }, message: { conversation: ".menu" } }, isOwner: () => false };
  try {
    await menu.handler(sock, ctx, { getOwnerJid: () => "5210000000000@s.whatsapp.net" }, comandos);
    // El menú principal v3.5 en UNA sola burbuja con la hoja completa
    // de la versión anterior: «Todos los comandos» arriba, una hoja
    // por categoría y los extras al final. Tocar una categoría abre
    // su segunda hoja con TODOS sus comandos dentro.
    const tarjeta = enviados[0].interactiveMessage;
    assert.ok(tarjeta, "el menú principal tiene que ser la tarjeta");
    assert.match(tarjeta.body.text, /👤 Usuario/);
    assert.ok(
      tarjeta.nativeFlowMessage.buttons.some((b) => b.name === "single_select"),
      "la tarjeta lleva las hojas de categoría como selectores",
    );
    const filasPrincipal = tarjeta.nativeFlowMessage.buttons
      .filter((b) => b.name === "single_select")
      .flatMap((b) => JSON.parse(b.buttonParamsJson).sections.flatMap((sec) => sec.rows));
    assert.ok(filasPrincipal.some((f) => f.id === ".cmd19"), "la segunda hoja trae TODOS los comandos de la categoría dentro");
    assert.ok(!filasPrincipal.some((f) => f.id === ".menu grupo"), "sin fila de desborde «Ver los N»");
    await menu.handler(sock, { ...ctx, arg: "grupo 2" }, {}, comandos);
    const filas = enviados[1].listMessage.sections[0].rows;
    assert.ok(filas.some(f => f.rowId === ".cmd7"));
    assert.ok(filas.some(f => f.rowId === ".menu grupo 3"));
  } finally {
    axios.get = anterior;
    if (previo === undefined) delete process.env.MENU_MODO;
    else process.env.MENU_MODO = previo;
  }
});

test("play-fuentes: extraerUrlVideoIzuka prioriza itag muxed (22/18) y evita DASH video-only sin audio", () => {
  const respuestaNueva = {
    status: "True",
    result: {
      code: "0000",
      data: {
        title: "Video de prueba",
        medias: [
          { url: "None", quality: "1080p", locked: true, format: "1080p [.mp4]" },
          {
            url: "https://rr5.googlevideo.com/videoplayback?itag=136&mime=video%2Fmp4",
            quality: "720p",
            locked: false,
            format: "720p (25 MB) [.mp4]",
          },
          {
            url: "https://rr5.googlevideo.com/videoplayback?itag=135&mime=video%2Fmp4",
            quality: "480p",
            locked: false,
            format: "480p (13 MB) [.mp4]",
          },
          {
            url: "https://rr5.googlevideo.com/videoplayback?itag=18&mime=video%2Fmp4",
            quality: "360p",
            locked: false,
            format: "360p [.mp4]",
          },
          {
            url: "https://rr5.googlevideo.com/videoplayback?itag=140&mime=audio%2Fmp4",
            quality: "720p",
            locked: false,
            format: "3.29 MB [.m4a]",
          },
        ],
      },
    },
  };

  const elegido = extraerUrlVideoIzuka(respuestaNueva);
  assert.ok(elegido, "debe extraer URL del esquema nuevo result.data.medias");
  assert.match(elegido.url, /itag=18/, "debe elegir itag=18 (muxed con audio) y no itag=136 video-only");
  assert.equal(elegido.calidad, "360p");
  assert.equal(elegido.title, "Video de prueba");
});

test("play-fuentes: extraerUrlVideoIzuka conserva compatibilidad con formato antiguo y rechaza solo-audio", () => {
  const legado = extraerUrlVideoIzuka({
    result: { download_url: "https://cdn.example.com/video.mp4", title: "Demo" },
  });
  assert.equal(legado?.url, "https://cdn.example.com/video.mp4");
  assert.equal(legado?.calidad, "720p");

  const soloAudio = extraerUrlVideoIzuka({
    result: {
      data: {
        medias: [
          {
            url: "https://rr5.googlevideo.com/videoplayback?itag=140&mime=audio%2Fmp4",
            quality: "720p",
            locked: false,
            format: "3 MB [.m4a]",
          },
        ],
      },
    },
  });
  assert.equal(soloAudio, null, "no debe devolver pistas de solo audio como vídeo");
});
