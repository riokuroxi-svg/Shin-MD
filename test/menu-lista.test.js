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
//  menu-lista.test.js — el menú con 👍 y la tarjeta de evento
//
//  Lo que se vigila aquí:
//    · que la lista pase por el protobuf de verdad (no que «parezca»
//      bien): se codifica, se decodifica y se miran los campos.
//    · que se respeten los límites de Meta (10 filas, 24/72 chars),
//      que son la causa número uno de que un menú «no salga».
//    · que el rowId sea el comando: el router no sabe de listas, lee el
//      texto y ejecuta; si el rowId no fuera un comando, pulsar no haría
//      nada.
//    · que la tarjeta de evento lleve la firma y las fechas en segundos.
// ═══════════════════════════════════════════════════════════════════
import test from "node:test";
import assert from "node:assert/strict";

import { armarLista, armarBytesLista, revisarLista, recortar, LIMITES, enviarLista } from "../src/lib/menu-kit/lista.js";
import { nodosDeContenido } from "../src/lib/wa-nodes.js";
import { opcionesMenuPrincipal, opcionesMenuCategoria, emojiDeFila } from "../src/lib/menu-kit/menu-lista.js";
import { armarEvento, armarBytesEvento, aSegundos, FIRMA } from "../src/lib/menu-kit/evento.js";

// ── la lista pasa por el protobuf ──────────────────────────────────

test("la lista llega entera al otro lado (codifica y decodifica)", () => {
  const { bytes, decodificado } = armarBytesLista(opcionesMenuPrincipal({
    categorias: [
      { id: "main", titulo: "main", comandos: 12 },
      { id: "fun", titulo: "fun", comandos: 5 },
    ],
    texto: "Buenas Noches 🌙",
    pie: "Shin-MD v3.9.0",
  }));

  assert.ok(bytes.length > 100, "el mensaje salió vacío");
  const lm = decodificado.listMessage;
  assert.ok(lm, "no hay listMessage en el mensaje");
  assert.equal(lm.listType, 1, "listType tiene que ser SINGLE_SELECT (1)");
  assert.equal(lm.description, "Buenas Noches 🌙");
  assert.equal(lm.footerText, "Shin-MD v3.9.0");
  assert.equal(lm.sections.length, 1);
  assert.equal(lm.sections[0].rows.length, 2);
});

test("el rowId de cada fila es el comando que ejecuta el router", () => {
  const { decodificado } = armarBytesLista(opcionesMenuPrincipal({
    categorias: [{ id: "main", titulo: "main", comandos: 3 }],
  }));
  // exactamente lo que src/serialize.js va a entregar al router
  assert.equal(decodificado.listMessage.sections[0].rows[0].rowId, ".menu main");
});

test("dentro de una categoría, el rowId es el comando pelado", () => {
  const { decodificado } = armarBytesLista(opcionesMenuCategoria({
    categoria: { id: "tools", titulo: "tools" },
    comandos: [{ nombre: "ping", descripcion: "latencia" }],
  }));
  const filas = decodificado.listMessage.sections[0].rows;
  assert.equal(filas[0].rowId, ".ping");
  // y siempre hay una vuelta al menú, la última
  assert.equal(filas[filas.length - 1].rowId, ".menu");
});

test("el prefijo se respeta (no todo el mundo usa el punto)", () => {
  const { decodificado } = armarBytesLista(opcionesMenuPrincipal({
    categorias: [{ id: "main", titulo: "main", comandos: 1 }],
    prefijo: "!",
  }));
  assert.equal(decodificado.listMessage.sections[0].rows[0].rowId, "!menu main");
});

// ── límites de Meta ────────────────────────────────────────────────

test("no se pasan de 10 filas aunque haya 20 categorías", () => {
  const muchas = Array.from({ length: 20 }, (_, i) => ({ id: `c${i}`, titulo: `t${i}`, comandos: 1 }));
  const { decodificado } = armarBytesLista(opcionesMenuPrincipal({ categorias: muchas }));
  assert.ok(decodificado.listMessage.sections[0].rows.length <= LIMITES.filasTotales);
});

test("las páginas de categorías permiten llegar a todas sin rebasar diez filas", () => {
  const categorias = Array.from({ length: 20 }, (_, i) => ({ id: `c${i}`, titulo: `t${i}`, comandos: 1 }));
  const encontradas = [];
  for (let pagina = 1; pagina <= 3; pagina++) {
    const { decodificado } = armarBytesLista(opcionesMenuPrincipal({ categorias, pagina }));
    const filas = decodificado.listMessage.sections[0].rows;
    assert.ok(filas.length <= LIMITES.filasTotales);
    encontradas.push(...filas.map(f => f.rowId).filter(id => /^\.menu c\d+$/.test(id)));
    if (pagina < 3) assert.ok(filas.some(f => f.rowId === `.menu pagina ${pagina + 1}`));
    if (pagina > 1) assert.ok(filas.some(f => f.rowId === `.menu pagina ${pagina - 1}`));
  }
  assert.deepEqual(encontradas, categorias.map(c => `.menu ${c.id}`));
});

test("las páginas de una categoría muestran todos los comandos y conservan la vuelta", () => {
  const comandos = Array.from({ length: 20 }, (_, i) => ({ nombre: `cmd${i}` }));
  const encontrados = [];
  for (let pagina = 1; pagina <= 3; pagina++) {
    const { decodificado } = armarBytesLista(opcionesMenuCategoria({ categoria: { id: "grupo", titulo: "grupo" }, comandos, pagina }));
    const filas = decodificado.listMessage.sections[0].rows;
    assert.ok(filas.length <= LIMITES.filasTotales);
    assert.equal(filas.at(-1).rowId, ".menu");
    encontrados.push(...filas.map(f => f.rowId).filter(id => /^\.cmd\d+$/.test(id)));
    if (pagina < 3) assert.ok(filas.some(f => f.rowId === `.menu grupo ${pagina + 1}`));
  }
  assert.deepEqual(encontrados, comandos.map(c => `.${c.nombre}`));
});

test("revisarLista avisa cuando sobran filas", () => {
  const contenido = armarLista({
    secciones: [{ titulo: "x", filas: Array.from({ length: 12 }, (_, i) => ({ titulo: `f${i}`, comando: `.c${i}` })) }],
  });
  const { filas, pasado } = revisarLista(contenido);
  assert.equal(filas, 12);
  assert.equal(pasado, true);
});

test("los títulos largos se recortan sin romper emojis", () => {
  const largo = "🏠 una categoría con un nombre larguísimo de verdad";
  const corto = recortar(largo, LIMITES.tituloFila);
  assert.ok([...corto].length <= LIMITES.tituloFila, "se pasó del límite");
  assert.ok(corto.endsWith("…"), "no se ve que esté recortado");
  assert.ok(corto.startsWith("🏠"), "partió el emoji por la mitad");
});

test("las descripciones también se recortan", () => {
  const { decodificado } = armarBytesLista({
    secciones: [{ titulo: "s", filas: [{ titulo: "t", descripcion: "d".repeat(200), comando: ".x" }] }],
  });
  const desc = decodificado.listMessage.sections[0].rows[0].description;
  assert.ok(desc.length <= LIMITES.descripcionFila, `${desc.length} caracteres, Meta admite ${LIMITES.descripcionFila}`);
});

// ── emojis por categoría ───────────────────────────────────────────

test("cada categoría lleva su emoji; la desconocida lleva el pulgar", () => {
  assert.equal(emojiDeFila("main"), "🏠");
  assert.equal(emojiDeFila("download"), "📥");
  assert.equal(emojiDeFila("categoria-que-no-existe"), "👍");
});

test("la fila del menú principal lleva el emoji delante del nombre", () => {
  const { decodificado } = armarBytesLista(opcionesMenuPrincipal({
    categorias: [{ id: "owner", titulo: "owner", comandos: 4 }],
  }));
  assert.match(decodificado.listMessage.sections[0].rows[0].title, /^👑 owner Menú$/);
});

// ── tarjeta de evento ──────────────────────────────────────────────

test("el evento lleva la firma dentro y fechas en segundos", () => {
  const { bytes, decodificado } = armarBytesEvento({
    nombre: "Buenas Noches 🌙",
    descripcion: "Finaliza hoy a la(s) 2:57 p.m.",
    fin: new Date("2026-11-27T20:57:00Z"),
  });
  const ev = decodificado.eventMessage;
  assert.ok(bytes.length > 40);
  assert.equal(ev.name, "Buenas Noches 🌙");
  assert.match(ev.description, /Creado por Roxi-svg/);
  // 2026-11-27T20:57:00Z = 1796158620 segundos
  assert.equal(Number(ev.endTime), Math.floor(Date.parse("2026-11-27T20:57:00Z") / 1000));
});

test("la firma no se duplica si ya venía escrita", () => {
  const ev = armarEvento({ nombre: "x", descripcion: "Creado por Roxi-svg" }).eventMessage;
  assert.equal(ev.description, `Creado por ${FIRMA}`);
});

test("milisegundos y segundos acaban en segundos", () => {
  assert.equal(aSegundos(1740000000000), 1740000000);
  assert.equal(aSegundos(1740000000), 1740000000);
});

test("un evento sin fechas se queda con una ventana de un día", () => {
  const ev = armarEvento({ nombre: "hoy" }).eventMessage;
  assert.equal(Number(ev.endTime) - Number(ev.startTime), 86400);
});

// ═══════════════════════════════════════════════════════════════════
//  EL NODO `<biz>` DE LA LISTA
//
//  Lo que pasó de verdad: el menú llegaba como texto —«toca el botón y
//  elige una categoría»— y el botón no. El protobuf estaba bien; lo que
//  faltaba era el nodo de al lado. `sendMessage` lo pone solo, pero el
//  menú va por `relayMessage`, que manda la stanza tal cual: sin `<biz>`
//  el servidor acepta y el teléfono tira el mensaje sin pintar nada.
// ═══════════════════════════════════════════════════════════════════

/** Un sock de mentira que se queda con lo que se le pasa a relayMessage. */
function sockEspia() {
  const capturas = [];
  return {
    capturas,
    user: { id: "5210000000000:1@s.whatsapp.net" },
    sendMessage: async () => ({}),
    relayMessage: async (jid, message, opciones) => {
      capturas.push({ jid, message, opciones });
      return {};
    },
  };
}

const MENU = {
  titulo: "Shin-MD",
  texto: "Elige una categoría",
  textoBoton: "Ver categorías",
  secciones: [{ titulo: "Categorías", filas: [{ titulo: "main", comando: ".menu main" }] }],
};

test("la lista viaja con su nodo <biz><list type=\"product_list\" v=\"2\"/></biz>", async () => {
  const sock = sockEspia();
  await enviarLista(sock, "5211111111111@s.whatsapp.net", MENU);

  assert.equal(sock.capturas.length, 1, "una sola stanza");
  const nodos = sock.capturas[0].opciones?.additionalNodes || [];
  const biz = nodos.find((n) => n && n.tag === "biz");
  assert.ok(biz, `la lista tiene que llevar <biz>: ${JSON.stringify(nodos)}`);
  const lista = biz.content?.find((n) => n.tag === "list");
  assert.ok(lista, "y dentro, el nodo <list>");
  assert.equal(lista.attrs.type, "product_list");
  assert.equal(lista.attrs.v, "2");
  // Un solo <biz>: dos nodos biz se aceptan y no se pintan.
  assert.equal(nodos.filter((n) => n && n.tag === "biz").length, 1);
});

test("en un grupo la lista lleva lo mismo, sin el nodo de bot", async () => {
  const sock = sockEspia();
  await enviarLista(sock, "120363000000000000@g.us", MENU);
  const nodos = sock.capturas[0].opciones?.additionalNodes || [];
  assert.ok(nodos.some((n) => n.tag === "biz"));
  assert.ok(!nodos.some((n) => n.tag === "bot"), "el <bot> es de las tarjetas en privado");
});

test("nodosDeContenido no añade nada a un mensaje normal", () => {
  // Texto, audio, imagen: nada que registrar. Si aquí saliera un nodo de más,
  // se estaría marcando como interactivo todo el bot.
  assert.deepEqual(nodosDeContenido("5211111111111@s.whatsapp.net", { conversation: "hola" }), []);
  assert.deepEqual(nodosDeContenido("5211111111111@s.whatsapp.net", { audioMessage: { mimetype: "audio/ogg" } }), []);
  assert.deepEqual(nodosDeContenido("5211111111111@s.whatsapp.net", null), []);
});

test("nodosDeContenido marca el evento y la encuesta como lo hace la librería", () => {
  const evento = nodosDeContenido("5211111111111@s.whatsapp.net", {
    eventMessage: { name: "Buenas Noches" },
  });
  assert.deepEqual(evento, [{ tag: "meta", attrs: { event_type: "creation" } }]);

  const encuesta = nodosDeContenido("5211111111111@s.whatsapp.net", {
    pollCreationMessage: { name: "¿sí o no?" },
  });
  assert.deepEqual(encuesta, [{ tag: "meta", attrs: { polltype: "creation" } }]);
});

test("nodosDeContenido encuentra el contenido dentro de los envoltorios", () => {
  // El menú con `viewOnce` va envuelto: el nodo tiene que salir igual.
  const nodos = nodosDeContenido("5211111111111@s.whatsapp.net", {
    viewOnceMessage: { message: { listMessage: { title: "Shin-MD", sections: [] } } },
  });
  assert.ok(nodos.some((n) => n.tag === "biz"), "el envoltorio no puede esconder el <biz>");
});
