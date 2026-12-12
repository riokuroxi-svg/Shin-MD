/**

· Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
· Copyright (C) 2026 riokuroxi-svg
· SPDX-License-Identifier: AGPL-3.0-only
·
· Este archivo está protegido. El uso de IA, traducción, refactorización o
· reescritura de código NO exime de las obligaciones de la licencia AGPL-3.0.
· Ver archivo NOTICE para más detalles.
  */
/**
 * Registro y sesiones de los juegos nuevos.
 *
 * Cada partida vive en memoria, con caducidad de 10 minutos, y se aísla por
 * chat y usuario. Así no se pisa una partida de dos personas distintas ni se
 * llena el disco de un servidor de 1 GB: nada de este módulo escribe archivos.
 */

import { poker, blackjack } from './cartas.js';
import { memoria, palabra, ahorcado, matematicas } from './clasicos.js';
import { batalla, laberinto, carrera, buscaminas } from './aventura.js';

export const JUEGOS = {
  poker: { ...poker, nombre: 'Poker', descripcion: 'Poker de descarte contra el bot.', uso: '.poker [1-5]' },
  blackjack: { ...blackjack, nombre: 'Blackjack', descripcion: 'Llega a 21 sin pasarte.', uso: '.blackjack [pedir|plantar]' },
  memoria: { ...memoria, nombre: 'Memoria', descripcion: 'Repite la secuencia que crece cada ronda.', uso: '.memoria [dígitos]' },
  palabra: { ...palabra, nombre: 'Palabra', descripcion: 'Adivina la palabra revuelta.', uso: '.palabra <respuesta>' },
  ahorcado: { ...ahorcado, nombre: 'Ahorcado', descripcion: 'Adivina la palabra letra a letra.', uso: '.ahorcado <letra|palabra>' },
  batalla: { ...batalla, nombre: 'Batalla', descripcion: 'Combate por turnos contra el bot.', uso: '.batalla <atacar|defender|curar>' },
  laberinto: { ...laberinto, nombre: 'Laberinto', descripcion: 'Escapa del laberinto moviéndote por el mapa.', uso: '.laberinto <norte|sur|este|oeste>' },
  matematicas: { ...matematicas, nombre: 'Matemáticas', descripcion: 'Cinco operaciones contra el reloj.', uso: '.matematicas <número>' },
  carrera: { ...carrera, nombre: 'Carrera', descripcion: 'Carrera de 100 metros contra el bot.', uso: '.carrera correr' },
  buscaminas: { ...buscaminas, nombre: 'Buscaminas', descripcion: 'Revela el campo sin pisar una mina.', uso: '.buscaminas <fila> <columna>' },
};

const sesiones = new Map();
const TTL_MS = 10 * 60 * 1000;
let barridos = 0;

function clave(juego, chatId, userId) {
  return `${juego}|${chatId}|${userId}`;
}

function limpiarVencidas() {
  const ahora = Date.now();
  for (const [k, s] of sesiones) {
    if (ahora > s.expira) sesiones.delete(k);
  }
}

export function iniciarJuego(juego, chatId, userId) {
  const def = JUEGOS[juego];
  if (!def) return null;
  if (++barridos % 50 === 0) limpiarVencidas();
  const resultado = def.iniciar();
  if (!resultado) return null;
  if (!resultado.fin) {
    sesiones.set(clave(juego, chatId, userId), { estado: resultado.estado, expira: Date.now() + TTL_MS });
  }
  return { texto: resultado.texto };
}

export function responderJuego(juego, chatId, userId, entrada) {
  const def = JUEGOS[juego];
  if (!def) return { texto: 'Ese juego no existe.', fin: true };
  const key = clave(juego, chatId, userId);
  const sesion = sesiones.get(key);
  if (!sesion || Date.now() > sesion.expira) {
    sesiones.delete(key);
    return { texto: `No tienes una partida de *${def.nombre}* activa. Empieza con \`${def.uso.split(' ')[0]}\`.`, fin: true };
  }
  const resultado = def.responder(sesion.estado, entrada);
  if (resultado.fin) sesiones.delete(key);
  else if (resultado.estado) {
    sesion.estado = resultado.estado;
    sesion.expira = Date.now() + TTL_MS;
  }
  return { texto: resultado.texto, fin: !!resultado.fin };
}

export function haySesion(juego, chatId, userId) {
  const s = sesiones.get(clave(juego, chatId, userId));
  return !!s && Date.now() <= s.expira;
}

export function borrarSesion(juego, chatId, userId) {
  return sesiones.delete(clave(juego, chatId, userId));
}

export function limpiarSesiones() {
  sesiones.clear();
}

export default { JUEGOS, iniciarJuego, responderJuego, haySesion, borrarSesion, limpiarSesiones };
