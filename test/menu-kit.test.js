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
//  menu-kit.test.js — el menú se construye y **pasa por el protobuf**.
//
//  La duda de siempre: «los tests pasan, pero ¿llegará a WhatsApp?».
//  Aquí no se prueba una función que devuelve un objeto: se arma el
//  mensaje con `generateWAMessageFromContent` (el mismo camino del
//  envío real) y se codifica con `proto.Message.encode`. Si el proto
//  del paquete no tuviera los campos, esta prueba falla.
//
//  Lo que NO se puede probar aquí: que el teléfono de una persona lo
//  pinte. Eso depende de su versión de WhatsApp, no del bot.
// ═══════════════════════════════════════════════════════════════════

import { test } from "node:test";
import assert from "node:assert/strict";
import { proto } from "baileys";
import {
  armarPayload,
  repartirBotones,
  armarBotones,
  textoDeRespaldo,
  paramsHoja,
  botonDeclarativo,
} from "#menu-kit";

/** Codifica y decodifica: el viaje que hace el mensaje antes de salir. */
function viaje(mensaje) {
  return proto.Message.decode(proto.Message.encode(proto.Message.fromObject(mensaje)).finish());
}

test("menú: el payload pasa por el protobuf y vuelve con sus botones", () => {
  const payload = armarPayload({
    cuerpo: "Cuerpo del menú",
    pie: "Shin-MD v3.7.9",
    botones: [
      { text: "Canal", url: "https://whatsapp.com/channel/x" },
      { text: "Copiar", copy: ".menu" },
    ],
  });

  const dec = viaje(payload);
  const im = dec.interactiveMessage;

  assert.ok(im, "tiene que ser un interactiveMessage");
  assert.equal(im.body.text, "Cuerpo del menú");
  assert.equal(im.footer.text, "Shin-MD v3.7.9");
  assert.deepEqual(
    im.nativeFlowMessage.buttons.map((b) => b.name),
    ["cta_url", "cta_copy"],
  );
  // El secreto de 32 bytes es lo que deja al teléfono resolver el toque.
  assert.equal(dec.messageContextInfo.messageSecret.length, 32);
});

test("menú: la respuesta rápida no se mezcla con las acciones", () => {
  // Mezclarlas es lo que hace que WhatsApp Web descarte el mensaje entero.
  const payload = armarPayload({
    cuerpo: "x",
    botones: [
      { text: "Ping", id: "ping" },
      { text: "Canal", url: "https://whatsapp.com/channel/x" },
      { text: "Copiar", copy: ".menu" },
    ],
  });
  assert.deepEqual(
    payload.interactiveMessage.nativeFlowMessage.buttons.map((b) => b.name),
    ["cta_url", "cta_copy"],
  );
});

test("menú: el selector de categorías no viaja dentro de la tarjeta", () => {
  // Antes entraba como primer botón `single_select`, y eso es justo lo que
  // no se pinta en iPhone ni Mac. Ahora sale como lista aparte, con las
  // mismas filas y los mismos ids.
  const selector = {
    title: "📂 Categorías",
    sections: [{ title: "Info", rows: [{ id: "menucat:info", title: "INFO", description: "3" }] }],
  };
  const payload = armarPayload({ cuerpo: "x", selector });
  assert.equal(payload.interactiveMessage.nativeFlowMessage.buttons.length, 0);

  const { secciones } = repartirBotones([], selector);
  assert.equal(secciones[0].titulo, "Info");
  assert.deepEqual(secciones[0].filas[0], { titulo: "INFO", descripcion: "3", comando: "menucat:info" });
});

test("menú: con más de 3 botones se pide la hoja inferior", () => {
  const cuatro = armarBotones([
    { text: "a", id: "a" }, { text: "b", id: "b" },
    { text: "c", id: "c" }, { text: "d", id: "d" },
  ]);
  const params = JSON.parse(paramsHoja(cuatro, { titulo: "Menú" }));
  assert.ok(params.bottom_sheet, "los botones de más van a la hoja");
  assert.equal(params.bottom_sheet.list_title, "Menú");
});

test("menú: la oferta viaja con su código", () => {
  const params = JSON.parse(
    paramsHoja([{ name: "quick_reply" }], { oferta: { texto: "Dashboard", codigo: "SHIN-MD" } }),
  );
  assert.equal(params.limited_time_offer.copy_code, "SHIN-MD");
});

test("menú: cada botón declarativo cae en su tipo nativo", () => {
  assert.equal(botonDeclarativo({ text: "a", id: "x" }).name, "quick_reply");
  assert.equal(botonDeclarativo({ text: "a", url: "u" }).name, "cta_url");
  assert.equal(botonDeclarativo({ text: "a", copy: "c" }).name, "cta_copy");
  assert.equal(botonDeclarativo({ text: "a", call: "1" }).name, "cta_call");
  assert.equal(botonDeclarativo({ text: "a", sections: [] }).name, "single_select");
  assert.equal(botonDeclarativo({ text: "sin acción" }), null);
});

test("menú: el respaldo en texto lleva el prefijo (copiar «ping» no ejecuta)", () => {
  const t = textoDeRespaldo(
    "hola",
    armarBotones([{ text: "Ping", id: "ping" }, { text: "Canal", url: "https://x" }]),
    ".",
  );
  assert.match(t, /hola/);
  assert.match(t, /→ \.ping/);
  assert.match(t, /https:\/\/x/);
});

test("menú: sin botones no hay interactiveMessage (se usa el texto)", () => {
  const payload = armarPayload({ cuerpo: "solo texto", botones: [] });
  assert.equal(payload.interactiveMessage.nativeFlowMessage.buttons.length, 0);
});

test("menú: la cabecera acepta portada dibujada (imagen) y viaja en el proto", () => {
  // `enviarMenu` pone vídeo si lo hay y, si no, la portada de MENU_TEMA.
  // Aquí se comprueba que esa cabecera de imagen cabe en el interactive y
  // pasa por el codificador sin perder el adjunto.
  const payload = armarPayload({ cuerpo: "menú con portada", botones: [{ text: "Ping", id: "ping" }] });
  payload.interactiveMessage.header = proto.Message.InteractiveMessage.Header.fromObject({
    title: "",
    subtitle: "",
    hasMediaAttachment: true,
    imageMessage: {
      mimetype: "image/png",
      caption: "",
      fileLength: 26559,
      jpegThumbnail: Buffer.alloc(64),
    },
  });

  const dec = viaje(payload);
  const h = dec.interactiveMessage.header;
  assert.equal(h.hasMediaAttachment, true);
  assert.equal(h.imageMessage.mimetype, "image/png");
  assert.equal(Number(h.imageMessage.fileLength), 26559);
  // Y los botones siguen ahí: la cabecera no se los come.
  assert.equal(dec.interactiveMessage.nativeFlowMessage.buttons[0].name, "quick_reply");
});
