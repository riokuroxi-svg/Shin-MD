/**
 * Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
 * Copyright (C) 2026 riokuroxi-svg
 * SPDX-License-Identifier: AGPL-3.0-only
 * Parte de Shin-MD. Mantener este header es obligatorio por AGPL.
 */
// ═══════════════════════════════════════════════════════════════════
//  wa-nodes-baileys-real.test.js — el nodo `biz` contra la librería
//  instalada de verdad.
//
//  `wa-nodes-biz.test.js` prueba el módulo con una librería simulada.
//  Esto prueba lo otro, que es lo que se rompe al subir de versión: que
//  el nodo que sale con el Baileys REAL sea el mismo que arma la
//  librería, y que nuestro respaldo (el que se usa con versiones viejas
//  o con `WA_NODO_BIZ`) siga dando exactamente lo mismo.
//
//  Si algún día la librería cambia la forma del nodo, esta prueba falla
//  antes de que se entere un teléfono: es la que sostiene los menús
//  personalizados.
// ═══════════════════════════════════════════════════════════════════

import { test } from "node:test";
import assert from "node:assert/strict";

import * as baileys from "baileys";
import { nodosInteractivos, nodoBiz, registrarConstructorBiz, esPrivado } from "../src/lib/wa-nodes.js";

const LIB = baileys.getBizNodeForMessage || baileys.getBizBinaryNode || null;
const VERSION = (() => {
  try {
    return baileys.WA_DEFAULT_VERSION ? null : null;
  } catch {
    return null;
  }
})();
void VERSION;

/** Contenido de una lista, con el constructor de la librería si existe. */
function contenidoLista() {
  if (typeof baileys.buildListMessage === "function") {
    return {
      listMessage: baileys.buildListMessage({
        body: "Elige",
        buttonText: "Ver",
        sections: [{ title: "Descargas", rows: [{ id: "play", title: "Play" }] }],
      }),
    };
  }
  return {
    listMessage: {
      title: "Elige",
      buttonText: "Ver",
      listType: 1,
      sections: [{ title: "Descargas", rows: [{ rowId: "play", title: "Play" }] }],
    },
  };
}

/** Contenido de un interactivo con botones, armado a mano (sin subir medios). */
function contenidoInteractivo() {
  return {
    interactiveMessage: {
      body: { text: "Elige" },
      nativeFlowMessage: {
        buttons: [{ name: "quick_reply", buttonParamsJson: JSON.stringify({ display_text: "Play", id: "play" }) }],
      },
    },
  };
}

test("la librería instalada trae su constructor de nodo `biz`", () => {
  assert.equal(typeof LIB, "function", "baileys 7.3.1 debe exportar getBizNodeForMessage");
});

test("con la librería instalada se usa su nodo, y es idéntico al de una lista", () => {
  const contenido = contenidoLista();
  const suyo = LIB(contenido);
  const nodos = nodosInteractivos("521111111111@s.whatsapp.net", { contenido });

  const biz = nodos.filter((n) => n.tag === "biz");
  assert.equal(biz.length, 1, "un stanza con dos nodos biz se acepta y no se pinta");
  assert.deepEqual(biz[0], suyo, "el nodo debe ser el de la librería, no una copia parecida");

  // La forma de diciembre de 2026: `<biz><list type="product_list" v="2"/></biz>`
  assert.equal(biz[0].content[0].tag, "list");
  assert.deepEqual(biz[0].content[0].attrs, { type: "product_list", v: "2" });
  assert.deepEqual(biz[0].attrs, {}, "el nodo va vacío de atributos");
});

test("nuestro respaldo da exactamente el mismo nodo que la librería", () => {
  const casos = { lista: contenidoLista(), interactivo: contenidoInteractivo() };

  for (const [nombre, contenido] of Object.entries(casos)) {
    registrarConstructorBiz("auto");
    const conLibreria = nodosInteractivos("521111111111@s.whatsapp.net", { contenido })[0];
    registrarConstructorBiz(null); // fuerza el nodo propio
    const propio = nodosInteractivos("521111111111@s.whatsapp.net", { contenido })[0];
    registrarConstructorBiz("auto");

    assert.deepEqual(propio, conLibreria, `${nombre}: el respaldo se separó del de la librería`);
  }
});

test("el nodo no lleva quality_control ni los atributos que ya no van", () => {
  for (const contenido of [contenidoLista(), contenidoInteractivo()]) {
    const [biz] = nodosInteractivos("521111111111@s.whatsapp.net", { contenido });
    const texto = JSON.stringify(biz);
    assert.ok(!texto.includes("quality_control"), "quality_control ya no se manda");
    assert.ok(!texto.includes("decision_id"), "decision_id ya no se manda");
    assert.ok(!texto.includes("privacy_mode_ts"), "privacy_mode_ts ya no se manda");
  }
});

test("el interactivo sale como native_flow v9 mixed", () => {
  const [biz] = nodosInteractivos("521111111111@s.whatsapp.net", { contenido: contenidoInteractivo() });
  const hijo = biz.content[0];
  assert.equal(hijo.tag, "interactive");
  assert.equal(hijo.attrs.type, "native_flow");
  assert.equal(hijo.content[0].tag, "native_flow");
  assert.equal(hijo.content[0].attrs.name, "mixed");
  assert.equal(String(hijo.content[0].attrs.v), "9");
});

test("el nodo `bot` solo va en privados y solo si se pide", () => {
  assert.ok(esPrivado("521111111111@s.whatsapp.net"));
  assert.ok(esPrivado("123456@lid"), "@lid también es privado");
  assert.ok(!esPrivado("120363000000000000@g.us"), "un grupo no es privado");

  const contenido = contenidoInteractivo();
  const privado = nodosInteractivos("521111111111@s.whatsapp.net", { contenido });
  assert.ok(privado.some((n) => n.tag === "bot" && n.attrs.biz_bot === "1"));

  const sinAi = nodosInteractivos("521111111111@s.whatsapp.net", { contenido, ai: false });
  assert.ok(!sinAi.some((n) => n.tag === "bot"));

  const grupo = nodosInteractivos("120363000000000000@g.us", { contenido });
  assert.ok(!grupo.some((n) => n.tag === "bot"));
});

test("lo que no es interactivo no lleva `biz`", () => {
  registrarConstructorBiz("auto");
  // El nodo `bot` es independiente del contenido (marca que contesta un bot en
  // un chat privado); lo que no puede aparecer es un `biz` vacío o inventado.
  const nodos = nodosInteractivos("521111111111@s.whatsapp.net", { contenido: { conversation: "hola" } });
  assert.equal(nodos.filter((n) => n.tag === "biz").length, 0);
  assert.deepEqual(nodos.map((n) => n.tag), ["bot"]);
  assert.equal(nodoBiz({ conversation: "hola" }), null);
  assert.equal(nodoBiz({ imageMessage: { url: "x" } }), null);
});

test("los envoltorios no despistan: un interactivo efímero sigue llevando su nodo", () => {
  const envuelto = { ephemeralMessage: { message: contenidoInteractivo() } };
  const nodos = nodosInteractivos("521111111111@s.whatsapp.net", { contenido: envuelto });
  assert.equal(nodos.filter((n) => n.tag === "biz").length, 1);
});
