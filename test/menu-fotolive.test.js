/**
 * Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
 * Copyright (C) 2026 riokuroxi-svg
 * SPDX-License-Identifier: AGPL-3.0-only
 * Parte de Shin-MD. Mantener este header es obligatorio por AGPL.
 */
// ═══════════════════════════════════════════════════════════════════
//  menu-fotolive.test.js — Cabecera animada (GIF + portada real)
//  y Foto Live / Motion Photo nativa pasando por el protobuf real.
// ═══════════════════════════════════════════════════════════════════

import { test } from "node:test";
import assert from "node:assert/strict";
import { proto } from "baileys";
import {
  gifActivo,
  fotoLiveActivo,
  modoMenu,
  mediaMenu,
  paramsHoja,
  armarBotones,
  armarPayload,
  armarCarrusel,
  botonDeclarativo,
  textoDeRespaldo,
} from "#menu-kit";
import { miniaturaDelMenu, portadaLiveDelMenu, videoDelMenu, tarjetaOferta } from "#menu-media";
import {
  PAIRED_MOTION_PARENT,
  PAIRED_MOTION_CHILD,
  ASSOC_MOTION_PHOTO,
  marcarImagenFotoLive,
  armarVideoHijoFotoLive,
  armarFotoLive,
  enviarFotoLive,
} from "#menu-kit/fotolive";
import fotoliveCmd, { puedeSerFotoLive } from "../cmds/utils/fotolive.js";
import { parseButtonResponse } from "#interactive";
import { createEngine } from "#engine";
import { createRouter } from "#router";
import { loadCharacters, flattenCharacters, getSeriesNameByCharacter } from "#lib/gacha-shared";

function viaje(mensaje) {
  return proto.Message.decode(proto.Message.encode(proto.Message.fromObject(mensaje)).finish());
}

test("menu-media: assets de portada JPEG existen y son válidos (sin cuadro blanco)", () => {
  const thumb = miniaturaDelMenu();
  const cover = portadaLiveDelMenu();
  const video = videoDelMenu();

  assert.ok(Buffer.isBuffer(thumb) && thumb.length > 2000, "menu-thumb.jpg debe existir y no estar vacío");
  assert.equal(thumb[0], 0xff);
  assert.equal(thumb[1], 0xd8);

  assert.ok(cover && Buffer.isBuffer(cover.buffer) && cover.buffer.length > 10000, "menu-cover.jpg HD debe existir");
  assert.equal(cover.buffer[0], 0xff);
  assert.equal(cover.buffer[1], 0xd8);

  assert.ok(video && video.datos?.width > 0 && video.datos?.height > 0 && video.datos?.seconds > 0);
});

test("enviar-menu: gifPlayback está activo por defecto y respeta MENU_GIF=off", () => {
  const previo = process.env.MENU_GIF;
  try {
    delete process.env.MENU_GIF;
    assert.equal(gifActivo(), true);

    process.env.MENU_GIF = "on";
    assert.equal(gifActivo(), true);

    process.env.MENU_GIF = "off";
    assert.equal(gifActivo(), false);

    process.env.MENU_GIF = "0";
    assert.equal(gifActivo(), false);
  } finally {
    if (previo === undefined) delete process.env.MENU_GIF;
    else process.env.MENU_GIF = previo;
  }
});

test("enviar-menu: modoMenu reconoce fotolive / livephoto / live", () => {
  const previo = process.env.MENU_MODO;
  try {
    process.env.MENU_MODO = "fotolive";
    assert.equal(modoMenu(), "fotolive");
    process.env.MENU_MODO = "live";
    assert.equal(modoMenu(), "fotolive");
    delete process.env.MENU_MODO;
    assert.equal(modoMenu(), "moderno");
  } finally {
    if (previo === undefined) delete process.env.MENU_MODO;
    else process.env.MENU_MODO = previo;
  }
});

test("fotolive: los enums nativos de Motion Photo coinciden con WAProto (5, 6, 12)", () => {
  assert.equal(PAIRED_MOTION_PARENT, 5);
  assert.equal(PAIRED_MOTION_CHILD, 6);
  assert.equal(ASSOC_MOTION_PHOTO, 12);
});

test("fotolive: los dos mensajes (padre foto + hijo vídeo) pasan por protobuf sin perder campos", () => {
  const parentKey = { remoteJid: "12345@s.whatsapp.net", fromMe: true, id: "PARENT123" };
  const { fotoPayload, videoPayload } = armarFotoLive({
    imageMessage: {
      url: "https://mmg.whatsapp.net/img",
      mimetype: "image/jpeg",
      fileLength: 40000,
    },
    videoMessage: {
      url: "https://mmg.whatsapp.net/vid",
      mimetype: "video/mp4",
      seconds: 5,
      width: 640,
      height: 360,
    },
    caption: "Menú Foto Live",
    parentMessageKey: parentKey,
  });

  const decFoto = viaje(fotoPayload);
  assert.equal(decFoto.imageMessage.caption, "Menú Foto Live");
  assert.equal(decFoto.imageMessage.contextInfo.pairedMediaType, 5);
  assert.equal(decFoto.imageMessage.contextInfo.statusSourceType, 0);

  const decVid = viaje(videoPayload);
  assert.equal(decVid.videoMessage.seconds, 5);
  assert.equal(decVid.videoMessage.contextInfo.pairedMediaType, 6);
  assert.equal(decVid.messageContextInfo.messageAssociation.associationType, 12);
  assert.equal(decVid.messageContextInfo.messageAssociation.parentMessageKey.id, "PARENT123");
});

test("fotolive: enviarFotoLive sube ambos medios y enlaza el vídeo al id de la foto", async () => {
  const enviados = [];
  const subidos = [];
  const sock = {
    user: { id: "5210000000000:1@s.whatsapp.net" },
    waUploadToServer: async (_file, meta) => {
      subidos.push(meta.mediaType);
      return { mediaUrl: `https://mmg.whatsapp.net/${meta.mediaType}`, directPath: `/v/${meta.mediaType}` };
    },
    relayMessage: async (jid, message, opts) => {
      enviados.push({ jid, message, opts });
    },
  };

  const portada = portadaLiveDelMenu();
  const video = videoDelMenu();
  const res = await enviarFotoLive(sock, "5219999999999@s.whatsapp.net", {
    imagen: portada.buffer,
    video: video.buffer,
    caption: "Prueba Foto Live",
    miniatura: miniaturaDelMenu(),
    datosVideo: video.datos,
  });

  assert.equal(enviados.length, 2, "debe enviar primero la foto y después el vídeo hijo");
  assert.ok(subidos.includes("image") && subidos.includes("video"));

  const msgFoto = enviados[0].message;
  const msgVid = enviados[1].message;

  assert.equal(msgFoto.imageMessage.contextInfo.pairedMediaType, 5);
  assert.equal(msgFoto.imageMessage.caption, "Prueba Foto Live");
  assert.equal(msgVid.videoMessage.contextInfo.pairedMediaType, 6);
  assert.equal(msgVid.messageContextInfo.messageAssociation.associationType, 12);
  assert.equal(msgVid.messageContextInfo.messageAssociation.parentMessageKey.id, res.foto.key.id);
});

test("comando .fotolive: valida límites reales antes de descargar", () => {
  assert.equal(fotoliveCmd.name, "fotolive");
  assert.equal(puedeSerFotoLive(null).ok, false);
  assert.equal(puedeSerFotoLive({ seconds: 75 }).motivo, "largo");
  assert.equal(puedeSerFotoLive({ seconds: 5, fileLength: 20 * 1024 * 1024 }).motivo, "pesado");
  assert.equal(puedeSerFotoLive({ seconds: 5, fileLength: 562295 }).ok, true);
});

test("menu-media: tarjetaOferta incluye url válida, código y expiración (respetando MENU_OFFER_EXPIRA=off)", () => {
  const prevExpira = process.env.MENU_OFFER_EXPIRA;
  try {
    delete process.env.MENU_OFFER_EXPIRA;
    const oferta = tarjetaOferta({ texto: "¡Buenas Noches! 🌙", codigo: "SHIN-MD" });
    assert.equal(oferta.texto, "¡Buenas Noches! 🌙");
    assert.equal(oferta.codigo, "SHIN-MD");
    assert.match(oferta.url, /^https:\/\//);
    assert.equal(typeof oferta.expira, "number");
    assert.ok(oferta.expira > Date.now() - 86_400_000);

    process.env.MENU_OFFER_EXPIRA = "off";
    const sinReloj = tarjetaOferta({ texto: "Dashboard", codigo: "SHIN-MD" });
    assert.equal(sinReloj.expira, undefined);
    assert.match(sinReloj.url, /^https:\/\//);
  } finally {
    if (prevExpira === undefined) delete process.env.MENU_OFFER_EXPIRA;
    else process.env.MENU_OFFER_EXPIRA = prevExpira;
  }
});

test("enviar-menu: paramsHoja incluye has_multiple_buttons y limited_time_offer completo + messageVersion: 1", () => {
  const botones = armarBotones([
    { text: "📢 Canal", url: "https://whatsapp.com/channel/x" },
    { text: "ℹ️ Info Menú", id: ".menu info" },
    { text: "📥 Descargas Menú", id: ".menu downloads" },
    { text: "🎨 Stickers Menú", id: ".menu stickers" },
  ]);
  const oferta = tarjetaOferta({ texto: "¡Buenas Noches! 🌙", codigo: "SHIN-MD" });
  const raw = paramsHoja(botones, {
    titulo: "Por favor selecciona el menú",
    abrir: "☰ Ver categorías",
    limiteEnHilo: 1,
    oferta,
  });
  const parsed = JSON.parse(raw);

  assert.equal(parsed.has_multiple_buttons, true);
  assert.equal(parsed.bottom_sheet.list_title, "Por favor selecciona el menú");
  assert.equal(parsed.bottom_sheet.button_title, "☰ Ver categorías");
  assert.equal(parsed.bottom_sheet.in_thread_buttons_limit, 1);
  assert.deepEqual(parsed.bottom_sheet.divider_indices, [0, 1, 2, 3]);

  assert.equal(parsed.limited_time_offer.text, "¡Buenas Noches! 🌙");
  assert.equal(parsed.limited_time_offer.copy_code, "SHIN-MD");
  assert.match(parsed.limited_time_offer.url, /^https:\/\//);
  assert.equal(typeof parsed.limited_time_offer.expiration_time, "number");

  const payload = armarPayload({ cuerpo: "Menú", pie: "Shin-MD", botones: [{ text: "Ping", id: ".ping" }] });
  const dec = viaje(payload);
  assert.equal(dec.interactiveMessage.nativeFlowMessage.messageVersion, 1);
});

test("enviar-menu: mediaMenu usa imagen HD por defecto (sin GIF) y respeta MENU_MEDIA=video", () => {
  const prev = process.env.MENU_MEDIA;
  try {
    delete process.env.MENU_MEDIA;
    assert.equal(mediaMenu(), "imagen");

    process.env.MENU_MEDIA = "video";
    assert.equal(mediaMenu(), "video");

    process.env.MENU_MEDIA = "gif";
    assert.equal(mediaMenu(), "video");
  } finally {
    if (prev === undefined) delete process.env.MENU_MEDIA;
    else process.env.MENU_MEDIA = prev;
  }
});

test("router: al pulsar un botón con prefijo (.ping / .menu info) no duplica el punto (..ping)", async () => {
  const engine = createEngine();
  const router = createRouter(engine);
  await router.init();
  const enviados = [];
  const fakeSock = {
    user: { id: "5210000000000:1@s.whatsapp.net" },
    sendMessage: async (_jid, payload) => {
      enviados.push(payload);
    },
  };
  const fakeBtnMsg = {
    key: { remoteJid: "521234567890@s.whatsapp.net", fromMe: false, id: "BTN_PREF_1" },
    pushName: "Tester",
    message: {
      interactiveResponseMessage: {
        nativeFlowResponseMessage: {
          name: "quick_reply",
          paramsJson: JSON.stringify({ id: ".ping" }),
        },
      },
    },
  };
  assert.equal(parseButtonResponse(fakeBtnMsg), ".ping");
  await router.handle(fakeSock, fakeBtnMsg);
  assert.ok(enviados.length >= 1, "un botón con id '.ping' debe ejecutar .ping y responder");
  assert.ok(enviados[0].text.includes("Pong"), "la respuesta del botón debe ser Pong");
});

test("gacha: core/characters.json carga catálogo real (>2000 personajes) sin crashear .rw", async () => {
  const chars = await loadCharacters();
  const all = flattenCharacters(chars);
  assert.ok(all.length > 2000, `debe haber más de 2000 personajes, encontrados: ${all.length}`);
  const first = all[0];
  assert.ok(first && first.id && first.name);
  const serie = getSeriesNameByCharacter(chars, first.id);
  assert.notEqual(serie, "Desconocido");
});

test("fotolive interactivo: header.imageMessage preserva pairedMediaType=5 y el hijo enlaza associationType=12", () => {
  const imgFake = {
    url: "https://mmg.whatsapp.net/v/t62.7118-24/fake-parent",
    mimetype: "image/jpeg",
    fileLength: 32000,
    width: 1280,
    height: 720,
  };
  const vidFake = {
    url: "https://mmg.whatsapp.net/v/t62.7161-24/fake-child",
    mimetype: "video/mp4",
    fileLength: 450000,
    seconds: 8,
    width: 1280,
    height: 720,
  };

  const payloadPadre = armarPayload({
    cuerpo: "Menú interactivo con Foto Live",
    pie: "Shin-MD v3.9.5",
    imageMessage: imgFake,
    fotoLive: true,
    botones: [
      { text: "📢 Canal", url: "https://whatsapp.com/channel/test" },
      {
        text: "ℹ️ INFO Menú",
        icon: "REVIEW",
        sections: [{ title: "Info", rows: [{ title: "1. .ping", description: "Latencia", id: ".ping" }] }],
      },
    ],
  });

  const decPadre = viaje(payloadPadre);
  assert.equal(decPadre.interactiveMessage.header.hasMediaAttachment, true);
  assert.equal(decPadre.interactiveMessage.header.imageMessage.contextInfo.pairedMediaType, PAIRED_MOTION_PARENT);
  assert.equal(decPadre.interactiveMessage.header.imageMessage.contextInfo.statusSourceType, 0);

  const parentKey = { remoteJid: "120363000000000000@g.us", fromMe: true, id: "MENU_LIVE_CARD_1" };

  // Forma directa (fotolive.js / Ryo_Yamada case 7)
  const hijoDirecto = viaje(armarVideoHijoFotoLive({ videoMessage: vidFake, parentMessageKey: parentKey }));
  assert.equal(hijoDirecto.videoMessage.contextInfo.pairedMediaType, PAIRED_MOTION_CHILD);
  assert.equal(Number(hijoDirecto.videoMessage.motionPhotoPresentationOffsetMs), 0);
  assert.equal(hijoDirecto.messageContextInfo.messageAssociation.associationType, ASSOC_MOTION_PHOTO);
  assert.equal(hijoDirecto.messageContextInfo.messageAssociation.parentMessageKey.id, "MENU_LIVE_CARD_1");

  // Forma envuelta associatedChildMessage (formato nativo móvil WAHA #1762)
  const hijoAsoc = viaje(
    armarVideoHijoFotoLive({ videoMessage: vidFake, parentMessageKey: parentKey, envolverAsociado: true }),
  );
  assert.equal(hijoAsoc.associatedChildMessage.message.videoMessage.contextInfo.pairedMediaType, PAIRED_MOTION_CHILD);
  assert.equal(hijoAsoc.messageContextInfo.messageAssociation.associationType, ASSOC_MOTION_PHOTO);
  assert.equal(marcarImagenFotoLive(imgFake).contextInfo.pairedMediaType, 5);
});

test("enviar-menu: fotoLiveActivo está encendido por defecto y respeta MENU_FOTOLIVE=off", () => {
  const prev = process.env.MENU_FOTOLIVE;
  try {
    delete process.env.MENU_FOTOLIVE;
    assert.equal(fotoLiveActivo(), true);
    process.env.MENU_FOTOLIVE = "off";
    assert.equal(fotoLiveActivo(), false);
    process.env.MENU_FOTOLIVE = "0";
    assert.equal(fotoLiveActivo(), false);
  } finally {
    if (prev === undefined) delete process.env.MENU_FOTOLIVE;
    else process.env.MENU_FOTOLIVE = prev;
  }
});

test("botones nuevos y 2.ª hoja nativa: icon REVIEW/DOCUMENT/PROMOTION, cta_reminder, send_location, address_message", () => {
  const singleReview = botonDeclarativo({
    text: "🎮 JUEGOS Menú",
    icon: "REVIEW",
    sections: [{ title: "Juegos", rows: [{ title: "1. .ttt", description: "Tres en raya", id: ".ttt" }] }],
  });
  assert.equal(singleReview.name, "single_select");
  assert.equal(JSON.parse(singleReview.buttonParamsJson).icon, "REVIEW");

  assert.equal(botonDeclarativo({ text: "Recordar", reminder: ".ping" }).name, "cta_reminder");
  assert.equal(botonDeclarativo({ text: "Cancelar", cancelReminder: ".ping" }).name, "cta_cancel_reminder");
  assert.equal(botonDeclarativo({ text: "Dirección", address: ".ping" }).name, "address_message");
  assert.equal(botonDeclarativo({ text: "Ubicación", location: true }).name, "send_location");

  const webBtn = botonDeclarativo({ text: "Web", url: "https://example.com", webview: true, icon: "promotion" });
  assert.equal(webBtn.name, "cta_url");
  assert.equal(JSON.parse(webBtn.buttonParamsJson).webview_interaction, true);
  assert.equal(JSON.parse(webBtn.buttonParamsJson).icon, "PROMOTION");

  // Respaldo compacto cuando hay >3 single_select (2.ª hoja de categorías)
  const muchos = armarBotones([1, 2, 3, 4].map((n) => ({
    text: `Cat ${n}`,
    icon: "REVIEW",
    sections: [{ title: `S${n}`, rows: [{ title: `1. .cmd${n}`, id: `.cmd${n}` }] }],
  })));
  const texto = textoDeRespaldo("Menú", muchos, ".");
  assert.match(texto, /▸ Cat 1: \.cmd1/);
});

test("router: al pulsar una fila de 2.ª hoja nativa (single_select) ejecuta el comando sin duplicar prefijo", async () => {
  const engine = createEngine();
  const router = createRouter(engine);
  await router.init();
  const enviados = [];
  const fakeSock = {
    user: { id: "5210000000000:1@s.whatsapp.net" },
    sendMessage: async (_jid, payload) => {
      enviados.push(payload);
    },
  };
  const fakeSelectMsg = {
    key: { remoteJid: "120363000000000000@g.us", participant: "521234567890@s.whatsapp.net", fromMe: false, id: "SEL_ROW_1" },
    pushName: "Tester",
    message: {
      interactiveResponseMessage: {
        body: { text: "1. .ping" },
        nativeFlowResponseMessage: {
          name: "single_select",
          paramsJson: JSON.stringify({ id: ".ping", description: "Latencia del bot" }),
        },
      },
    },
  };
  assert.equal(parseButtonResponse(fakeSelectMsg), ".ping");
  await router.handle(fakeSock, fakeSelectMsg);
  assert.ok(enviados.length >= 1, "una fila de single_select con id '.ping' debe ejecutar .ping");
  assert.ok(enviados[0].text.includes("Pong"));
});

test("carrusel: armarCarrusel construye carouselMessage válido en protobuf de Baileys 7", () => {
  const payload = armarCarrusel({
    cuerpo: "Explora categorías",
    pie: "Shin-MD v3.9.5",
    tarjetas: [
      {
        cuerpo: "Tarjeta 1",
        pie: "Shin-MD",
        imageMessage: { mimetype: "image/jpeg", fileLength: 10000, width: 640, height: 360 },
        botones: [{ text: "Abrir", id: ".menu info", icon: "REVIEW" }],
      },
      {
        cuerpo: "Tarjeta 2",
        pie: "Shin-MD",
        imageMessage: { mimetype: "image/jpeg", fileLength: 10000, width: 640, height: 360 },
        botones: [{ text: "Canal", url: "https://whatsapp.com/channel/test" }],
      },
    ],
  });
  const dec = viaje(payload);
  assert.equal(dec.interactiveMessage.carouselMessage.cards.length, 2);
  assert.equal(dec.interactiveMessage.carouselMessage.cards[0].nativeFlowMessage.buttons[0].name, "quick_reply");
  assert.equal(dec.interactiveMessage.carouselMessage.cards[1].nativeFlowMessage.buttons[0].name, "cta_url");
});
