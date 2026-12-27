/**
 * Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
 * Copyright (C) 2026 riokuroxi-svg
 * SPDX-License-Identifier: AGPL-3.0-only
 * Parte de Shin-MD. Mantener este header es obligatorio por AGPL.
 */
// ═══════════════════════════════════════════════════════════════════
//  reglas-render.test.js — que el menú no salga con una forma que
//  algún teléfono descarta en silencio.
//
//  Estas pruebas existen por un síntoma real: «a veces el menú no
//  aparece y sale el aviso de actualizar WhatsApp». No era la conexión
//  ni la red: eran mensajes con una forma que WhatsApp Web rechaza y
//  que el iPhone esconde, sin decir nada.
// ═══════════════════════════════════════════════════════════════════

import { test } from "node:test";
import assert from "node:assert/strict";

import {
  revisarMensaje,
  resumenRevision,
  seVeEnTodos,
  tipoDeMensaje,
  botonesDe,
  TABLA_RENDER,
  LIMITES,
  CLIENTES,
} from "../src/lib/menu-kit/reglas-render.js";
import { armarPayload, avisarRender, olvidarAvisosDeRender } from "../src/lib/menu-kit/enviar-menu.js";

/** Un interactivo con los botones que se le pasen. */
const interactivo = (...nombres) => ({
  interactiveMessage: {
    body: { text: "Elige" },
    nativeFlowMessage: { buttons: nombres.map((name) => ({ name, buttonParamsJson: "{}" })) },
  },
});

/** Una lista con `n` filas. */
const lista = (n, titulo = "Comando") => ({
  listMessage: {
    title: "Menú",
    buttonText: "Ver",
    sections: [{ title: "General", rows: Array.from({ length: n }, (_, i) => ({ id: `c${i}`, title: `${titulo} ${i}` })) }],
  },
});

test("una lista se pinta en todos los clientes", () => {
  const rev = revisarMensaje(lista(5));
  assert.equal(rev.tipo, "lista");
  assert.ok(seVeEnTodos(rev), resumenRevision(rev));
  assert.equal(rev.problemas.length, 0);
});

test("`single_select` no se pinta en iPhone y en Web pide abrir el teléfono", () => {
  const rev = revisarMensaje(interactivo("single_select"));
  assert.equal(rev.pintaEn.iphone, "no");
  assert.equal(rev.pintaEn.web, "parcial");
  assert.equal(rev.pintaEn.android, "si");
  assert.ok(rev.problemas.some((p) => p.codigo === "single_select"));
  assert.ok(!seVeEnTodos(rev));
});

test("las respuestas rápidas sí se pintan en todos", () => {
  const rev = revisarMensaje(interactivo("quick_reply", "quick_reply", "quick_reply"));
  assert.ok(seVeEnTodos(rev), resumenRevision(rev));
  assert.equal(rev.pintaEn.iphone, "si");
});

test("mezclar respuestas rápidas con botones de acción rompe WhatsApp Web", () => {
  const rev = revisarMensaje(interactivo("quick_reply", "cta_url"));
  assert.ok(rev.problemas.some((p) => p.codigo === "mezcla" && p.gravedad === "error"));
  assert.equal(rev.pintaEn.web, "no");
  assert.ok(!seVeEnTodos(rev));
});

test("más de diez respuestas rápidas o más de tres acciones: no se pinta", () => {
  const once = revisarMensaje(interactivo(...Array(11).fill("quick_reply")));
  assert.ok(once.problemas.some((p) => p.codigo === "demasiadas_rapidas"));

  const cuatro = revisarMensaje(interactivo(...Array(4).fill("cta_url")));
  assert.ok(cuatro.problemas.some((p) => p.codigo === "demasiadas_acciones"));
});

test("un buttonsMessage crudo se rechaza con error 400", () => {
  const rev = revisarMensaje({ buttonsMessage: { contentText: "Elige", buttons: [] } });
  assert.equal(rev.tipo, "buttonsMessage_crudo");
  assert.ok(rev.problemas.some((p) => p.codigo === "buttons_crudo"));
  assert.equal(rev.pintaEn.web, "no");
});

test("un templateMessage no se pinta en ningún cliente", () => {
  const rev = revisarMensaje({ templateMessage: { hydratedTemplate: { hydratedContentText: "Elige" } } });
  assert.equal(rev.tipo, "plantilla");
  assert.ok(rev.problemas.some((p) => p.codigo === "plantilla"));
  for (const c of CLIENTES) assert.notEqual(rev.pintaEn[c], "si", `${c} no debería pintarlo`);
  assert.ok(!seVeEnTodos(rev));
});

test("los límites de la lista se comprueban antes de enviarla", () => {
  assert.ok(seVeEnTodos(revisarMensaje(lista(LIMITES.filasDeLista))));
  assert.ok(revisarMensaje(lista(LIMITES.filasDeLista + 1)).problemas.some((p) => p.codigo === "filas"));

  const titulLargo = lista(1, "x".repeat(LIMITES.tituloDeFila + 5));
  assert.ok(revisarMensaje(titulLargo).problemas.some((p) => p.codigo === "titulo_fila"));

  const vacia = { listMessage: { buttonText: "Ver", sections: [] } };
  assert.ok(revisarMensaje(vacia).problemas.some((p) => p.codigo === "lista_vacia"));
});

test("el carrusel avisa de que Mac no lo muestra", () => {
  const rev = revisarMensaje({ interactiveMessage: { body: { text: "x" }, carouselMessage: { cards: [] } } });
  assert.equal(rev.tipo, "carrusel");
  assert.equal(rev.pintaEn.mac, "parcial");
  assert.ok(rev.problemas.some((p) => p.codigo === "carrusel_mac"));
});

test("los envoltorios no esconden el tipo", () => {
  assert.equal(tipoDeMensaje({ ephemeralMessage: { message: lista(2) } }), "lista");
  assert.equal(tipoDeMensaje({ viewOnceMessageV2: { message: interactivo("quick_reply") } }), "interactivo");
});

test("los botones se leen en orden, que es el que ve la persona", () => {
  assert.deepEqual(botonesDe(interactivo("quick_reply", "cta_url", "single_select")), [
    "quick_reply",
    "cta_url",
    "single_select",
  ]);
});

test("la tabla oficial cubre los tipos que usamos", () => {
  for (const tipo of ["quick_reply", "cta_url", "cta_call", "cta_copy", "single_select", "lista", "carrusel", "plantilla"]) {
    assert.ok(TABLA_RENDER[tipo], `falta ${tipo} en la tabla`);
    for (const c of CLIENTES) assert.ok(TABLA_RENDER[tipo][c], `falta ${tipo}/${c}`);
  }
});

// ─── El payload que manda nuestro menú, revisado ───────────────────

test("el menú con selector ya no sale con `single_select` dentro de la tarjeta", () => {
  // Antes el selector viajaba como primer botón, mezclado con las respuestas
  // rápidas: es lo que hacía que WhatsApp Web descartara el menú. Ahora la
  // tarjeta se queda con los botones y el selector baja a su propia lista.
  const payload = armarPayload({
    cuerpo: "Menú",
    selector: { title: "Categorías", sections: [{ title: "General", rows: [{ id: "a", title: "A" }] }] },
    botones: [{ id: "b", text: "B" }],
  });

  const rev = revisarMensaje(payload);
  assert.equal(rev.tipo, "interactivo");
  assert.ok(!rev.problemas.some((p) => p.codigo === "single_select"), resumenRevision(rev));
  assert.ok(!rev.problemas.some((p) => p.codigo === "mezcla"), resumenRevision(rev));
  assert.ok(seVeEnTodos(rev), resumenRevision(rev));
});

test("avisarRender no lanza, dice si se ve y no repite el aviso", () => {
  olvidarAvisosDeRender();
  // Una forma que sí falla: respuestas rápidas mezcladas con una acción.
  const payload = {
    interactiveMessage: {
      body: { text: "Menú" },
      nativeFlowMessage: {
        buttons: [
          { name: "quick_reply", buttonParamsJson: "{}" },
          { name: "cta_url", buttonParamsJson: "{}" },
        ],
      },
    },
  };
  const primera = avisarRender(payload);
  const segunda = avisarRender(payload);
  assert.equal(primera.seVe, false);
  assert.equal(segunda.seVe, false);
  assert.ok(primera.revision.problemas.length > 0);

  // Un mensaje sano no dispara nada.
  const sano = avisarRender({ conversation: "hola" });
  assert.equal(sano.seVe, true);
});
