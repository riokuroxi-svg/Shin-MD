/**
 * Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
 * Copyright (C) 2026 riokuroxi-svg
 * SPDX-License-Identifier: AGPL-3.0-only
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  evaluarExpresion, generarClave, convertirUnidad, transformarTexto, inspeccionarEnlace,
} from "../src/lib/herramientas-shin.js";

test("la calculadora respeta prioridades, paréntesis y potencias", () => {
  assert.equal(evaluarExpresion("2 + 3 * (4 - 1)"), 11);
  assert.equal(evaluarExpresion("2 ^ 3 ^ 2"), 512);
  assert.equal(evaluarExpresion("-3 + 5"), 2);
  assert.equal(evaluarExpresion("sqrt(144) + max(3, 9) / 3"), 15);
  assert.equal(evaluarExpresion("pi * 0"), 0);
});

test("la calculadora nunca ejecuta código ni acepta entradas enormes", () => {
  for (const mal of ["process.exit(1)", "1;2", "constructor", "1 / 0", "__proto__", "a".repeat(400)]) {
    assert.throws(() => evaluarExpresion(mal));
  }
});

test("las claves tienen la longitud y el alfabeto pedidos", () => {
  const pin = generarClave({ longitud: 12, modo: "pin" });
  assert.match(pin, /^\d{12}$/);
  const facil = generarClave({ longitud: 24, modo: "facil" });
  assert.equal(facil.length, 24);
  assert.doesNotMatch(facil, /[0O1lI]/, "evita caracteres ambiguos");
  assert.notEqual(generarClave({ longitud: 20 }), generarClave({ longitud: 20 }));
  assert.throws(() => generarClave({ longitud: 3 }));
  assert.throws(() => generarClave({ longitud: 100 }));
});

test("las conversiones cubren las seis familias", () => {
  assert.equal(convertirUnidad(100, "C", "F").valor, 212);
  assert.equal(convertirUnidad(1, "km", "m").valor, 1000);
  assert.equal(convertirUnidad(1, "lb", "kg").valor, 0.45359237);
  assert.equal(convertirUnidad(2, "h", "min").valor, 120);
  assert.equal(convertirUnidad(1, "GB", "MB").valor, 1024);
  assert.equal(convertirUnidad(1, "ha", "m2").valor, 10000);
  assert.throws(() => convertirUnidad(1, "km", "kg"));
  assert.equal(convertirUnidad(0, "C", "K").valor, 273.15);
  assert.throws(() => convertirUnidad(-300, "C", "K"));
});

test("las transformaciones de texto son reversibles y locales", () => {
  const b64 = transformarTexto("hola shin", "b64").resultado;
  assert.equal(b64, "aG9sYSBzaGlu");
  assert.equal(transformarTexto(b64, "unb64").resultado, "hola shin");
  const hex = transformarTexto("shin", "hex").resultado;
  assert.equal(transformarTexto(hex, "unhex").resultado, "shin");
  assert.equal(transformarTexto("a b", "url").resultado, "a%20b");
  assert.equal(transformarTexto("a%20b", "unurl").resultado, "a b");
  assert.equal(transformarTexto("shin", "invertir").resultado, "nihs");
  assert.match(transformarTexto("hola", "stats").resultado, /palabras: 1/);
  assert.throws(() => transformarTexto("zz", "unhex"));
});

test("el inspector de enlaces avisa sin hacer peticiones de red", () => {
  const ok = inspeccionarEnlace("https://ejemplo.com/ruta?a=1&b=2");
  assert.equal(ok.valido, true);
  assert.equal(ok.host, "ejemplo.com");
  assert.deepEqual(ok.parametros, ["a", "b"]);
  assert.deepEqual(ok.avisos, []);

  const riesgo = inspeccionarEnlace("http://user:pass@127.0.0.1:8080/admin");
  assert.equal(riesgo.credenciales, true);
  assert.equal(riesgo.ipPrivada, true);
  assert.ok(riesgo.avisos.length >= 3);

  assert.equal(inspeccionarEnlace("javascript:alert(1)").valido, false);
  assert.equal(inspeccionarEnlace("no es un enlace").valido, false);
});
