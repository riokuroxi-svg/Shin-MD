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
import os from "node:os";
import path from "node:path";
import { evaluarMano, compararManos, valorBlackjack } from "../src/lib/juegos/cartas.js";
import { normalizar, preguntaMate } from "../src/lib/juegos/clasicos.js";
import { crearLaberinto, crearBuscaminas, sembrarMinas, pintarBuscaminas } from "../src/lib/juegos/aventura.js";
import { iniciarJuego, responderJuego, limpiarSesiones } from "../src/lib/juegos/index.js";
import { leerControl, guardarControl, puedeCrearSubbot } from "../src/lib/control-subbots.js";

const carta = (rango, palo = "♠") => ({ rango, palo });

test("poker: reconoce escalera de color y doble pareja", () => {
  const escalera = [carta("A", "♥"), carta("2", "♥"), carta("3", "♥"), carta("4", "♥"), carta("5", "♥")];
  const doble = [carta("A"), carta("A", "♥"), carta("K"), carta("K", "♥"), carta("2")];
  assert.equal(evaluarMano(escalera).nombre, "Escalera de color");
  assert.equal(evaluarMano(doble).nombre, "Doble pareja");
  assert.ok(compararManos(evaluarMano(escalera), evaluarMano(doble)) > 0);
});

test("blackjack: el as vale 11 o 1 según convenga", () => {
  assert.equal(valorBlackjack([carta("A"), carta("K")]), 21);
  assert.equal(valorBlackjack([carta("A"), carta("K"), carta("9")]), 20);
});

test("memoria: una respuesta incorrecta termina la partida", () => {
  limpiarSesiones();
  const inicio = iniciarJuego("memoria", "g1", "u1");
  assert.match(inicio.texto, /MEMORIA/);
  const fin = responderJuego("memoria", "g1", "u1", "9 9 9 9");
  assert.equal(fin.fin, true);
  assert.match(fin.texto, /FIN DE LA MEMORIA/);
});

test("palabra y ahorcado: normalizan acentos", () => {
  assert.equal(normalizar(" Mú-sica "), "musica");
});

test("matemáticas: la pregunta trae respuesta entera", () => {
  const p = preguntaMate(3);
  assert.ok(Number.isInteger(p.respuesta));
  assert.match(p.texto, /[+−×÷]/);
});

test("laberinto: el mapa tiene salida y no está vacío", () => {
  const grid = crearLaberinto();
  assert.equal(grid.length, 9);
  assert.equal(grid[1][1], true);
  assert.equal(grid[7][7], true);
});

test("buscaminas: sembrar minas respeta la celda segura", () => {
  const tablero = crearBuscaminas();
  sembrarMinas(tablero, 0, 0, 10);
  assert.equal(tablero[0][0].mina, false);
  assert.equal(tablero.flat().filter((c) => c.mina).length, 10);
  assert.match(pintarBuscaminas(tablero), /▪/);
});

test("sesiones: cada chat y usuario tiene su partida", () => {
  limpiarSesiones();
  iniciarJuego("ahorcado", "g1", "u1");
  const otra = responderJuego("ahorcado", "g1", "u2", "a");
  assert.match(otra.texto, /No tienes una partida/);
});

test("control de subbots: guarda y aplica el límite", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "shin-control-"));
  const ruta = path.join(dir, "control.json");
  process.env.CONTROL_SUBBOTS_PATH = ruta;
  try {
    assert.equal(leerControl().enabled, true);
    guardarControl({ limit: 5 });
    assert.equal(leerControl().limit, 5);
    assert.equal(puedeCrearSubbot(5).ok, false);
    guardarControl({ enabled: false });
    assert.equal(puedeCrearSubbot(0).ok, false);
  } finally {
    delete process.env.CONTROL_SUBBOTS_PATH;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
