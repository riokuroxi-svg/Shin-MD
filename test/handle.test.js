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
//  handle.test.js — Que el alias sea estable, legible y no reversible fácil
// ═══════════════════════════════════════════════════════════════════

import test from "node:test";
import assert from "node:assert/strict";

import {
  calcularHandle,
  configurarSal,
  esHandle,
  normalizarHandle,
  asegurarHandle,
  jidDiscreto,
  config,
} from "../src/lib/handle.js";

const JID = "5215512345678@s.whatsapp.net";

test("el mismo JID da siempre el mismo alias", () => {
  assert.equal(calcularHandle(JID), calcularHandle(JID));
});

test("el alias tiene la forma esperada y sólo usa el alfabeto sin ambigüedades", () => {
  const h = calcularHandle(JID);
  assert.match(h, /^S-[0-9A-HJKMNP-TV-Z]{10}$/);
  assert.ok(!/[ILOU]/.test(h.slice(2)), `no debe tener I, L, O ni U: ${h}`);
});

test("dos JID distintos dan alias distintos", () => {
  const a = calcularHandle("5215512345678@s.whatsapp.net");
  const b = calcularHandle("5215512345679@s.whatsapp.net");
  assert.notEqual(a, b);
});

test("cambiar la sal cambia todos los alias (no se pueden correlacionar entre bots)", () => {
  configurarSal("instalacion-a");
  const a = calcularHandle(JID);
  configurarSal("instalacion-b");
  const b = calcularHandle(JID);
  assert.notEqual(a, b, "con sales distintas el alias no puede coincidir");
  configurarSal("shin-md");
});

test("el alias no contiene el número ni se puede adivinar por fuerza bruta barata", () => {
  const h = calcularHandle(JID);
  assert.ok(!h.includes("5215512345678"));
  // Los últimos 4 dígitos son el espacio de búsqueda más obvio: no deben salir.
  assert.ok(!h.slice(2).includes("5678"), `el alias no filtra el final del número: ${h}`);
});

test("acepta lo que escribe un humano: minúsculas, sin prefijo, con espacios", () => {
  const h = calcularHandle(JID);
  const desnudo = h.slice(2).toLowerCase();
  assert.equal(normalizarHandle(` ${desnudo} `), h);
  assert.equal(normalizarHandle(h.toLowerCase()), h);
  assert.equal(normalizarHandle(h.slice(2)), h);
});

test("esHandle distingue un alias de un número y rechaza morralla", () => {
  assert.ok(esHandle(calcularHandle(JID)));
  assert.ok(esHandle(calcularHandle(JID).toLowerCase()));
  assert.ok(!esHandle("5215512345678"));
  assert.ok(!esHandle("S-CORTO"));
  assert.ok(!esHandle(""));
  assert.ok(!esHandle(null));
  // La I no está en el alfabeto: un alias que la lleve no es válido.
  assert.ok(!esHandle("S-IIIIIIIIII"));
});

test("un intento mayor da otro alias: así se resuelve una colisión", () => {
  assert.notEqual(calcularHandle(JID, 0), calcularHandle(JID, 1));
});

test("asegurarHandle devuelve el que ya existía y no duplica", async () => {
  const filas = [];
  const almacen = {
    porJid: async (jid) => filas.find((f) => f.jid === jid) || null,
    porHandle: async (h) => filas.find((f) => f.handle === h) || null,
    guardar: async (fila) => filas.push(fila),
  };

  const primero = await asegurarHandle(almacen, JID);
  const segundo = await asegurarHandle(almacen, JID);

  assert.equal(primero, segundo, "el alias de un usuario no puede cambiar entre llamadas");
  assert.equal(filas.length, 1, "no puede haber dos filas para el mismo JID");
});

test("si hay colisión de verdad, se asigna un alias libre a la segunda persona", async () => {
  // Se fuerza la colisión: el almacén dice que el alias 0 ya es de otro.
  const h0 = calcularHandle(JID, 0);
  const filas = [{ jid: "otro@s.whatsapp.net", handle: h0 }];
  const almacen = {
    porJid: async (jid) => filas.find((f) => f.jid === jid) || null,
    porHandle: async (h) => filas.find((f) => f.handle === h) || null,
    guardar: async (fila) => filas.push(fila),
  };

  const h = await asegurarHandle(almacen, JID);
  assert.notEqual(h, h0, "no puede reutilizar el alias de otra persona");
  assert.ok(esHandle(h));
  assert.equal(filas.filter((f) => f.jid === JID).length, 1);
});

test("jidDiscreto no enseña más de lo necesario", () => {
  assert.equal(jidDiscreto(JID), "…5678");
  assert.equal(jidDiscreto("abc@lid"), "…");
  assert.equal(jidDiscreto(""), "…");
});

test("sin identidad se queja en vez de inventarse un alias", () => {
  assert.throws(() => calcularHandle(""), TypeError);
  assert.throws(() => calcularHandle(null), TypeError);
  assert.throws(() => configurarSal("  "), TypeError);
});

test("el alfabeto es el de Crockford: 32 símbolos y sin los ambiguos", () => {
  assert.equal(config.ALFABETO.length, 32);
  for (const c of "ILOU") assert.ok(!config.ALFABETO.includes(c), `no debe incluir ${c}`);
  assert.equal(config.LARGO, 10);
});
