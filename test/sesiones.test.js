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
//  sesiones.test.js — Que no se pierda nada vivo ni quede nada muerto
//
//  No se usan esperas reales: el reloj se controla a mano escribiendo
//  `expira` en el almacén. Un test que duerme 10 minutos no se ejecuta.
// ═══════════════════════════════════════════════════════════════════

import test from "node:test";
import assert from "node:assert/strict";

import {
  abrirSesion,
  leerSesion,
  renovarSesion,
  cerrarSesion,
  tieneSesion,
  barrerSesiones,
  programarBarrido,
  TTL_POR_JUEGO,
} from "../src/services/sesiones.js";

/** Almacén en memoria con la misma forma que espera el módulo. */
function almacenFalso() {
  const mapa = new Map();
  return {
    mapa,
    set: async (k, v) => void mapa.set(k, v),
    get: async (k) => mapa.get(k) ?? null,
    del: async (k) => void mapa.delete(k),
    async *entradas(prefijo) {
      for (const [k, v] of [...mapa]) if (k.startsWith(prefijo)) yield [k, v];
    },
  };
}

/** Envejece una sesión: la deja caducada sin esperar. */
function caducar(bd, usuario, juego) {
  const k = `juego:${juego}:${usuario}`;
  const s = bd.mapa.get(k);
  bd.mapa.set(k, { ...s, expira: Date.now() - 1 });
}

test("abrir guarda la sesión con su caducidad", async () => {
  const bd = almacenFalso();
  const s = await abrirSesion(bd, "u1", "pesca", { pez: "trucha" });
  assert.equal(s.pez, "trucha");
  assert.equal(s.juego, "pesca");
  assert.ok(s.expira > Date.now(), "tiene que caducar en el futuro");
  assert.equal(bd.mapa.size, 1);
});

test("leer devuelve la sesión viva", async () => {
  const bd = almacenFalso();
  await abrirSesion(bd, "u1", "pesca", { pez: "trucha" });
  const leida = await leerSesion(bd, "u1", "pesca");
  assert.equal(leida.pez, "trucha");
});

test("una sesión caducada desaparece al leerla, no antes", async () => {
  const bd = almacenFalso();
  await abrirSesion(bd, "u1", "pesca");
  assert.equal(bd.mapa.size, 1, "mientras no se lea, sigue ahí");

  caducar(bd, "u1", "pesca");
  assert.equal(await leerSesion(bd, "u1", "pesca"), null);
  assert.equal(bd.mapa.size, 0, "al leerla caducada, se borra en ese momento");
});

test("una partida caducada ya no se puede renovar", async () => {
  const bd = almacenFalso();
  await abrirSesion(bd, "u1", "mineria", { picado: 3 });
  caducar(bd, "u1", "mineria");

  assert.equal(await renovarSesion(bd, "u1", "mineria"), null, "hay que volver a abrirla");
  assert.equal(bd.mapa.size, 0, "y la caducada se borró al intentarlo");
});

test("renovar mantiene viva una partida en curso", async () => {
  const bd = almacenFalso();
  const viva = await abrirSesion(bd, "u1", "mineria", { picado: 3 });

  // Se fuerza que quede poco margen, para comprobar que renovar lo estira.
  const k = "juego:mineria:u1";
  bd.mapa.set(k, { ...viva, expira: Date.now() + 50 });

  const renovada = await renovarSesion(bd, "u1", "mineria", { picado: 4 });
  assert.ok(renovada, "una partida viva sí se renueva");
  assert.equal(renovada.picado, 4, "los datos nuevos se aplican");
  assert.equal(renovada.creada, viva.creada, "la fecha de apertura no cambia");
  assert.ok(renovada.expira > Date.now() + 1000, "la caducidad se corre hacia delante");
});

test("cerrar borra la sesión", async () => {
  const bd = almacenFalso();
  await abrirSesion(bd, "u1", "duelo");
  await cerrarSesion(bd, "u1", "duelo");
  assert.equal(bd.mapa.size, 0);
  assert.equal(await tieneSesion(bd, "u1", "duelo"), false);
});

test("cada juego tiene su propio TTL y los desconocidos usan el de defecto", () => {
  assert.equal(TTL_POR_JUEGO.pesca, 5 * 60_000);
  assert.equal(TTL_POR_JUEGO.duelo, 3 * 60_000);
  assert.equal(TTL_POR_JUEGO._defecto, 10 * 60_000);
});

test("dos usuarios del mismo juego no se pisan", async () => {
  const bd = almacenFalso();
  await abrirSesion(bd, "u1", "trivia", { pregunta: 1 });
  await abrirSesion(bd, "u2", "trivia", { pregunta: 9 });

  assert.equal((await leerSesion(bd, "u1", "trivia")).pregunta, 1);
  assert.equal((await leerSesion(bd, "u2", "trivia")).pregunta, 9);
});

test("un mismo usuario puede tener partidas de juegos distintos a la vez", async () => {
  const bd = almacenFalso();
  await abrirSesion(bd, "u1", "pesca", { a: 1 });
  await abrirSesion(bd, "u1", "mineria", { a: 2 });
  assert.equal(bd.mapa.size, 2);
  assert.equal((await leerSesion(bd, "u1", "pesca")).a, 1);
  assert.equal((await leerSesion(bd, "u1", "mineria")).a, 2);
});

test("el barrido borra lo caducado y NO toca lo vivo", async () => {
  const bd = almacenFalso();
  await abrirSesion(bd, "vivo1", "pesca");
  await abrirSesion(bd, "vivo2", "trivia");
  await abrirSesion(bd, "muerto1", "pesca");
  await abrirSesion(bd, "muerto2", "duelo");
  caducar(bd, "muerto1", "pesca");
  caducar(bd, "muerto2", "duelo");

  const r = await barrerSesiones(bd);

  assert.deepEqual(r, { revisadas: 4, borradas: 2, vivas: 2 });
  assert.equal(bd.mapa.size, 2, "sólo sobreviven los vivos");
  assert.ok(bd.mapa.has("juego:pesca:vivo1"));
  assert.ok(bd.mapa.has("juego:trivia:vivo2"));
});

test("el barrido ignora lo que no es una sesión", async () => {
  const bd = almacenFalso();
  bd.mapa.set("economia:u1", { monedas: 500 });
  bd.mapa.set("perfil:u1", { nombre: "Ana" });
  await abrirSesion(bd, "u1", "pesca");

  const r = await barrerSesiones(bd);
  assert.equal(r.revisadas, 1, "sólo mira el prefijo de sesiones");
  assert.equal(bd.mapa.size, 3, "no borra datos que no son sesiones");
});

test("modo sólo-consultar cuenta pero no borra", async () => {
  const bd = almacenFalso();
  await abrirSesion(bd, "m", "pesca");
  caducar(bd, "m", "pesca");

  const r = await barrerSesiones(bd, { soloVivas: true });
  assert.equal(r.borradas, 0);
  assert.equal(r.revisadas, 1);
  assert.equal(bd.mapa.size, 1, "no borró nada");
});

test("el barrido programado se puede parar y no impide salir", async () => {
  const bd = almacenFalso();
  const parar = programarBarrido(bd, 50);
  assert.equal(typeof parar, "function");
  parar();
});
