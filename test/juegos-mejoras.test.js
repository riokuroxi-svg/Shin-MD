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
import mathMod, { generarProblema, valorDeRespuesta, opcionesPara, GENERADORES } from "../cmds/economy/math.js";
import akinatorMod, { _mensajeErrorAkinator, _MAPA_RESPUESTAS_AKINATOR } from "../cmds/games/akinator.js";

test("math: cada nivel genera 4 opciones únicas con la correcta adentro", () => {
  for (const nivel of ["facil", "dificil"]) {
    for (let i = 0; i < 25; i++) {
      const p = generarProblema(nivel);
      assert.equal(p.opciones.length, 4, `${nivel}: deben ser 4 opciones`);
      assert.equal(new Set(p.opciones).size, 4, `${nivel}: opciones únicas (${p.opciones})`);
      assert.ok(p.opciones.includes(String(p.resultado)), `${nivel}: la correcta (${p.resultado}) debe estar entre ${p.opciones}`);
      assert.ok(p.problema.length > 3, `${nivel}: debe traer enunciado`);
    }
  }
});

test("math: la respuesta se acepta por número o por letra", () => {
  const juego = { opciones: ["10", "-3", "42", "7"], respuesta: "42" };
  assert.equal(valorDeRespuesta("42", juego), "42");
  assert.equal(valorDeRespuesta(" c ", juego), "42");
  assert.equal(valorDeRespuesta("A", juego), "10");
  assert.equal(valorDeRespuesta("hola", juego), null);
  assert.equal(valorDeRespuesta("", juego), null);
});

test("math: el comando conserva nombres, niveles y recompensas", () => {
  assert.deepEqual(mathMod.command, ["math", "mates"]);
  assert.equal(typeof mathMod.before, "function");
  assert.equal(typeof mathMod.run, "function");
});

test("akinator: el comando usa el wrapper (handler/before) y mapea el anti-bot con gracia", () => {
  assert.equal(typeof akinatorMod.handler, "function");
  assert.equal(typeof akinatorMod.before, "function");
  const antiBot = _mensajeErrorAkinator(Object.assign(new Error("challenge"), { code: "ANTI_BOT_CHALLENGE", retryAfter: 42 }));
  assert.match(antiBot, /anti-bot/);
  assert.match(antiBot, /42/);
  const sinDep = _mensajeErrorAkinator(new Error("Cannot find package 'akinator-client'"));
  assert.match(sinDep, /npm install/);
});

test("math: las respuestas trampa del tema aparecen entre las opciones", () => {
  const ops = opcionesPara(72, [70, 80, 110]);
  assert.equal(ops.length, 4);
  assert.equal(new Set(ops).size, 4);
  assert.ok(ops.includes("72"), "la correcta va adentro");
  assert.ok(ops.includes("70") && ops.includes("80") && ops.includes("110"), "las trampas preferidas van también");
});

test("math: la bolsa de generadores creció en todos los niveles", () => {
  for (const nivel of ["facil", "dificil"]) {
    assert.ok(GENERADORES[nivel].length >= 100, `${nivel} debe tener ~100 tipos (tiene ${GENERADORES[nivel].length})`);
  }
});

test("math: solo existen dos dificultades (facil y dificil), sin niveles viejos", () => {
  assert.deepEqual(Object.keys(GENERADORES).sort(), ["dificil", "facil"]);
  // Un nivel viejo cae con gracia al fácil, sin romper el comando.
  const p = generarProblema("imposible2");
  assert.ok(p.opciones.includes(String(p.resultado)));
});

test("akinator: el mapa de respuestas es el del protocolo (0..4)", () => {
  assert.equal(_MAPA_RESPUESTAS_AKINATOR["si"], 0);
  assert.equal(_MAPA_RESPUESTAS_AKINATOR["no"], 1);
  assert.equal(_MAPA_RESPUESTAS_AKINATOR["nose"], 2);
  assert.equal(_MAPA_RESPUESTAS_AKINATOR["psi"], 3);
  assert.equal(_MAPA_RESPUESTAS_AKINATOR["pno"], 4);
});
