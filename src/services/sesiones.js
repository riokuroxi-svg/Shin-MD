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
//  sesiones.js — Partidas que se olvidan solas
//
//  EL PROBLEMA
//
//  Los juegos con estado (pesca, minería, duelo, trivia en curso) guardan
//  una sesión por usuario. Si el usuario abandona a medias, esa sesión no
//  se libera nunca y se acumula una por jugador y por juego. En un bot con
//  gente entrando y saliendo, eso crece sin techo y no se nota hasta que la
//  memoria pesa.
//
//  Hay una trampa clásica aquí, y es fácil de caer en ella: poner la
//  caducidad en el MOTOR (un índice TTL de Mongo, por ejemplo). Funciona
//  mientras ese motor esté, y deja de funcionar en cuanto hay un respaldo o
//  un camino alternativo. La sesión sigue ahí y nadie lo sabe.
//
//  LA SOLUCIÓN
//
//  La caducidad va DENTRO del dato y se comprueba al leerlo. Así funciona
//  igual en SQLite, en memoria o en el backend que venga después, sin
//  depender de nada del motor.
//
//  Y tres detalles que marcan la diferencia:
//
//  · Se borra en cuanto se tropieza con una caducada. Si nadie la vuelve a
//    leer, no molesta; si alguien la lee, desaparece en ese momento.
//  · `renovar` separa «caducada» de «abandonada»: quien vuelve a los 30 s
//    a su partida la encuentra viva. Abandonar y tardar no son lo mismo.
//  · El barrido periódico es RED DE SEGURIDAD, no el mecanismo. Recorre
//    sólo las claves del prefijo y sólo borra lo que ya expiró.
// ═══════════════════════════════════════════════════════════════════

import log from "#logger";

/** Cuánto vive una partida de cada juego, en ms. */
export const TTL_POR_JUEGO = Object.freeze({
  pesca: 5 * 60_000,
  mineria: 10 * 60_000,
  duelo: 3 * 60_000,
  trivia: 2 * 60_000,
  carrera: 5 * 60_000,
  _defecto: 10 * 60_000,
});

const PREFIJO = "juego:";

const clave = (usuario, juego) => `${PREFIJO}${juego}:${usuario}`;
const ttlDe = (juego) => TTL_POR_JUEGO[juego] || TTL_POR_JUEGO._defecto;

/**
 * Abre (o reinicia) una partida.
 *
 * @param {object} bd    almacén con set/get/del/entradas
 * @param {string} usuario
 * @param {string} juego
 * @param {object} [datos]
 * @returns {Promise<object>} la sesión guardada
 */
export async function abrirSesion(bd, usuario, juego, datos = {}) {
  const ttl = ttlDe(juego);
  const ahora = Date.now();
  const sesion = {
    ...datos,
    usuario,
    juego,
    creada: datos.creada || ahora,
    expira: ahora + ttl,
  };
  await bd.set(clave(usuario, juego), sesion, ttl);
  return sesion;
}

/**
 * Lee una partida. Si estaba caducada, la borra y devuelve null: no hay
 * barrido que esperar para que deje de ocupar.
 *
 * @returns {Promise<object|null>}
 */
export async function leerSesion(bd, usuario, juego) {
  const k = clave(usuario, juego);
  const sesion = await bd.get(k);
  if (!sesion) return null;

  if (!sesion.expira || sesion.expira <= Date.now()) {
    await bd.del(k).catch(() => {});
    return null;
  }
  return sesion;
}

/**
 * Extiende una partida viva. Es lo que distingue «tardar» de «abandonar»:
 * quien sigue jugando renueva, y su sesión no se le va de las manos.
 *
 * @returns {Promise<object|null>} la sesión renovada, o null si ya no estaba
 */
export async function renovarSesion(bd, usuario, juego, datos = {}) {
  const actual = await leerSesion(bd, usuario, juego);
  if (!actual) return null;
  return abrirSesion(bd, usuario, juego, { ...actual, ...datos, creada: actual.creada });
}

/** Cierra una partida (el jugador terminó, o se rindió). */
export async function cerrarSesion(bd, usuario, juego) {
  await bd.del(clave(usuario, juego)).catch(() => {});
}

/** ¿Tiene este usuario una partida viva de ese juego? */
export async function tieneSesion(bd, usuario, juego) {
  return (await leerSesion(bd, usuario, juego)) !== null;
}

/**
 * Barrido de seguridad: borra lo que ya expiró.
 *
 * No es el mecanismo de caducidad (eso lo hace `leerSesion`), es la red para
 * las sesiones que nadie vuelve a leer. Borra SÓLO lo caducado: una partida
 * viva de otro usuario no se toca ni por asomo.
 *
 * @param {object} bd      almacén con `entradas(prefijo)` y `del(clave)`
 * @param {object} [op]
 * @param {boolean} [op.soloVivas=false]  si true, cuenta pero no borra
 * @returns {Promise<{revisadas: number, borradas: number, vivas: number}>}
 */
export async function barrerSesiones(bd, { soloVivas = false } = {}) {
  const ahora = Date.now();
  let revisadas = 0;
  let borradas = 0;
  let vivas = 0;

  for await (const [k, valor] of bd.entradas(PREFIJO)) {
    revisadas += 1;
    const caducada = !valor?.expira || valor.expira <= ahora;
    if (!caducada) {
      vivas += 1;
      continue;
    }
    if (soloVivas) continue;
    await bd.del(k).catch(() => {});
    borradas += 1;
  }

  if (borradas > 0 && typeof log?.debug === "function") {
    log.debug(`[sesiones] barrido: ${borradas} caducadas de ${revisadas} revisadas`);
  }
  return { revisadas, borradas, vivas };
}

/**
 * Programa el barrido y devuelve cómo pararlo.
 *
 * `unref()` es obligatorio: un temporizador vivo impide que el proceso
 * termine y en Termux eso se nota al cerrar con Ctrl+C.
 *
 * @param {object} bd
 * @param {number} [cadaMs]
 */
export function programarBarrido(bd, cadaMs = 10 * 60_000) {
  const timer = setInterval(() => {
    barrerSesiones(bd).catch((err) => {
      if (typeof log?.warn === "function") log.warn(`[sesiones] barrido falló: ${err?.message || err}`);
    });
  }, cadaMs);
  timer.unref?.();
  return () => clearInterval(timer);
}

/**
 * Almacén en memoria con la interfaz que espera este módulo.
 *
 * ¿POR QUÉ EXISTE ESTO Y NO SE USA `ginko-db`?
 *
 * Porque `ginko-db` tiene tablas tipadas (usuarios, chats, ajustes, packs)
 * y NO tiene un almacén de clave-valor genérico: no ofrece `set/get/del` de
 * nada que no sea una columna concreta. Meter las sesiones ahí obligaría a
 * añadir columnas y migraciones para datos que caducan en diez minutos.
 *
 * Así que se guardan en memoria del proceso, que es exactamente lo que son:
 * estado efímero. Si el bot se reinicia, las sesiones se pierden y no pasa
 * nada — la persona vuelve a buscar. Es honesto y no ensucia la base.
 *
 * Cuando haga falta que sobrevivan a un reinicio (favoritos, por ejemplo),
 * se le pasa a las funciones otro objeto con la misma interfaz de tres
 * métodos. Por eso las funciones reciben el almacén y no lo importan.
 *
 * @param {object} [op]
 * @param {number} [op.maxEntradas=500]  tope duro para que no crezca sin control
 */
export function almacenEnMemoria({ maxEntradas = 500 } = {}) {
  const mapa = new Map();
  return {
    async set(k, v) {
      mapa.set(k, v);
      // Si se pasa del tope, se tira lo más viejo: es caché, no archivo.
      while (mapa.size > maxEntradas) mapa.delete(mapa.keys().next().value);
    },
    async get(k) {
      return mapa.get(k) ?? null;
    },
    async del(k) {
      mapa.delete(k);
    },
    async *entradas(prefijo) {
      // Se copia antes de iterar: borrar mientras se recorre un Map es
      // legal, pero deja el recorrido en un estado difícil de razonar.
      for (const [k, v] of [...mapa]) if (k.startsWith(prefijo)) yield [k, v];
    },
    get tamano() {
      return mapa.size;
    },
  };
}

export const config = { PREFIJO, ttlDe };
