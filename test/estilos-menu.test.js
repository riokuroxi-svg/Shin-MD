/**
 * Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
 * Copyright (C) 2026 riokuroxi-svg
 * SPDX-License-Identifier: AGPL-3.0-only
 * Parte de Shin-MD. Mantener este header es obligatorio por AGPL.
 */
// ═══════════════════════════════════════════════════════════════════
//  estilos-menu.test.js — el dueño elige cómo se entrega el menú, y
//  ninguna de las dos formas se rompe en algún teléfono.
// ═══════════════════════════════════════════════════════════════════

import { test } from "node:test";
import assert from "node:assert/strict";

import {
  ESTILOS,
  ESTILO_POR_DEFECTO,
  estiloPorNumero,
  numeroDeEstilo,
  estiloActual,
  fichaEstilos,
} from "../src/lib/menu-kit/estilos.js";
import { repartirBotones, armarPayload } from "../src/lib/menu-kit/enviar-menu.js";
import { revisarMensaje, seVeEnTodos } from "../src/lib/menu-kit/reglas-render.js";

// ─── Elegir estilo ─────────────────────────────────────────────────

test("se elige por número, como se teclea", () => {
  assert.equal(estiloPorNumero("1"), "lista");
  assert.equal(estiloPorNumero("2"), "clasico");
  assert.equal(estiloPorNumero(1), "lista");
  assert.equal(estiloPorNumero("lista"), "lista");
  assert.equal(estiloPorNumero("CLASICO"), "clasico");
});

test("lo que no reconoce no cambia el menú a ciegas", () => {
  assert.equal(estiloPorNumero("3"), null);
  assert.equal(estiloPorNumero(""), null);
  assert.equal(estiloPorNumero(null), null);
  assert.equal(estiloPorNumero("loquesea"), null);
});

test("sin nada puesto se usa el desplegable, que es el que se ve en todos", () => {
  assert.equal(ESTILO_POR_DEFECTO, "lista");
  assert.equal(estiloActual({ env: {} }), "lista");
  assert.equal(estiloActual({ env: {}, ajustes: null }), "lista");
});

test("lo que dejó puesto el dueño manda sobre el defecto", () => {
  assert.equal(estiloActual({ env: {}, ajustes: { menu_estilo: 2 } }), "clasico");
  assert.equal(estiloActual({ env: {}, ajustes: { menu_estilo: "2" } }), "clasico");
  assert.equal(estiloActual({ env: {}, ajustes: { menu_estilo: 1 } }), "lista");
  // Un valor raro en la base no puede dejar el menú sin forma.
  assert.equal(estiloActual({ env: {}, ajustes: { menu_estilo: "vete a saber" } }), "lista");
});

test("el entorno sigue mandando, para no romper a quien ya lo tenía así", () => {
  assert.equal(estiloActual({ env: { MENU_MODO: "2" } }), "clasico");
  assert.equal(estiloActual({ env: { MENU_LISTA: "on" }, ajustes: { menu_estilo: 2 } }), "lista");
  assert.equal(estiloActual({ env: { MENU_MODO: "clasico" } }), "clasico");
});

test("el número que se guarda es el que se puede volver a leer", () => {
  assert.equal(numeroDeEstilo("clasico"), 2);
  assert.equal(numeroDeEstilo("lista"), 1);
  for (const e of Object.values(ESTILOS)) {
    assert.equal(estiloPorNumero(String(numeroDeEstilo(e.clave))), e.clave);
  }
});

test("la ficha del comando enseña las dos opciones y cuál está puesta", () => {
  const texto = fichaEstilos(".", "clasico");
  assert.match(texto, /Menú Shin-MD \(v3\.5\)/);
  assert.match(texto, /Menú de botones/);
  assert.match(texto, /puesto/);
  assert.match(texto, /\.menu 1/);
});

// ─── Reparto entre tarjeta y lista ─────────────────────────────────

const rapida = (id) => ({ text: id, id: `.${id}` });
const enlace = (url = "https://ejemplo.com") => ({ text: "Canal", url });
const selector = {
  title: "Categorías",
  sections: [{ title: "General", rows: [{ title: "main", description: "12 comandos", id: ".menu main" }] }],
};

test("el selector no entra en la tarjeta: va en la lista", () => {
  const { tarjeta, secciones } = repartirBotones([rapida("ping")], selector);
  assert.deepEqual(tarjeta.map((b) => b.id), [".ping"]);
  assert.equal(secciones.length, 1);
  assert.equal(secciones[0].filas[0].comando, ".menu main");
});

test("respuestas rápidas y enlaces no se mezclan en el mismo mensaje", () => {
  const { tarjeta, secciones } = repartirBotones([rapida("ping"), enlace()], null);
  assert.equal(tarjeta.length, 1);
  assert.ok(tarjeta[0].url, "la tarjeta se queda con la acción");
  // La rápida no se pierde: baja a la lista para poder pulsarla igual.
  assert.deepEqual(secciones[0].filas, [{ titulo: "ping", comando: ".ping" }]);
});

test("si sólo hay respuestas rápidas, se quedan en la tarjeta", () => {
  const { tarjeta, secciones } = repartirBotones([rapida("a"), rapida("b")], null);
  assert.equal(tarjeta.length, 2);
  assert.deepEqual(secciones, []);
});

test("más de diez respuestas rápidas: las que sobran bajan a la lista", () => {
  const muchas = Array.from({ length: 13 }, (_, i) => rapida(`c${i}`));
  const { tarjeta, secciones } = repartirBotones(muchas, null);
  assert.equal(tarjeta.length, 10);
  assert.equal(secciones[0].filas.length, 3);
});

test("la lista nunca pasa de diez filas entre todas las secciones", () => {
  const filas = Array.from({ length: 8 }, (_, i) => ({ title: `t${i}`, id: `.t${i}` }));
  const { secciones } = repartirBotones(
    Array.from({ length: 5 }, (_, i) => rapida(`r${i}`)),
    { title: "Cat", sections: [{ title: "Todas", rows: filas }] },
  );
  const total = secciones.reduce((n, s) => n + s.filas.length, 0);
  assert.ok(total <= 10, `salieron ${total} filas`);
});

// ─── El payload que se manda de verdad ─────────────────────────────

test("la doble hoja mete todas las categorías en la tarjeta, con su `bottom_sheet`", () => {
  const selectorDe = (nombre, filas) => ({
    text: nombre,
    sections: [{ title: nombre, rows: filas.map((f) => ({ title: f, id: `.${f}` })) }],
  });
  const payload = armarPayload({
    cuerpo: "Menú",
    todoEnTarjeta: true,
    botones: [
      selectorDe("📁 Descargas", ["play", "ytmp3"]),
      selectorDe("🎴 Gacha", ["rw", "claim"]),
      selectorDe("⚔️ Anime", ["waifu"]),
      selectorDe("📌 Más opciones", ["allmenu", "perfil", "ping"]),
    ],
  });
  const nf = payload.interactiveMessage.nativeFlowMessage;
  assert.equal(nf.buttons.length, 4, "las cuatro entradas van dentro de la tarjeta");
  assert.ok(nf.buttons.every((b) => b.name === "single_select"), "solo selectores");
  const params = JSON.parse(nf.messageParamsJson);
  assert.ok(params.bottom_sheet, "y la hoja inferior encendida");
  assert.equal(params.bottom_sheet.in_thread_buttons_limit, 1, "una en el hilo, el resto al desplegar");
  assert.equal(params.has_multiple_buttons, true);
});

test("sin doble hoja, la tarjeta no lleva el selector suelto ni mezcla tipos", () => {
  const payload = armarPayload({
    cuerpo: "Menú",
    selector,
    botones: [rapida("ping"), enlace()],
  });
  const nombres = payload.interactiveMessage.nativeFlowMessage.buttons.map((b) => b.name);
  assert.ok(!nombres.includes("single_select"), "el selector no puede ir dentro de la tarjeta");
  assert.ok(!(nombres.includes("quick_reply") && nombres.some((n) => n.startsWith("cta_"))), "mezcla de tipos");

  const rev = revisarMensaje(payload);
  assert.equal(rev.pintaEn.web, "si", "WhatsApp Web tiene que pintarlo");
  assert.ok(seVeEnTodos(rev));
});
