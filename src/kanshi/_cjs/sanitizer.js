/**
 * Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
 * Copyright (C) 2026 riokuroxi-svg
 * SPDX-License-Identifier: AGPL-3.0-only
 * Parte de Shin-MD. Mantener este header es obligatorio por AGPL.
 */
/**
 * Sanitizador de entrada + expansión de acortadores — computación pura.
 * Port JS de la referencia del motor Kanshi. Capa de PRE-PROCESO antes de tokenizar.
 *
 *   sanizar(texto): limpieza de SEGURIDAD (control chars, invisibles,
 *     whitespace, tope anti-DoS).
 *   expandirAcortadores(texto): tlm→telegram, wpp→whatsapp, btc→bitcoin...
 *   prepararEntrada(texto): sanizar + expandir.
 *
 * La expansión respeta bordes de palabra y solo abreviaciones de 2+ caracteres.
 */
'use strict';

const MAX_LEN = 4000;

// control chars + invisibles (se preservan espacio/tab/newline normalizados)
const CONTROL_RE = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f‍⁠﻿]/g;
const WS_RE = /[ \t\r\f\v]+/g;
const MULTI_NL_RE = /\n{3,}/g;

const ACORTADOS = {
  tlm: 'telegram', tlg: 'telegram', tlgrm: 'telegram',
  wpp: 'whatsapp', wapp: 'whatsapp', wa: 'whatsapp',
  whats: 'whatsapp', wats: 'whatsapp',
  btc: 'bitcoin', btct: 'bitcoin',
  usd: 'dolares', dlr: 'dolares', usdt: 'dolares',
  dm: 'directo', mp: 'mercadopago', mpp: 'mercadopago',
  grp: 'grupo', grupo: 'grupo',
  xq: 'porque', pq: 'porque', xke: 'que', k: 'que',
  st: 'esta', nt: 'nota', rec: 'recibe', sig: 'sigue',
  bn: 'buen', bns: 'buenos', tb: 'tambien', tbk: 'tambien',
  dng: 'dinero', gto: 'geto', inv: 'inversion', invs: 'inversion',
  sigfn: 'sigue', cta: 'cuenta',
};

// palabras completas (bordes \b). Orden por longitud descendente para que
// "tlgrm" se matche antes que "tlm"/"tlg".
const ACORTADO_KEYS = Object.keys(ACORTADOS).sort((a, b) => b.length - a.length);
const ACORTADO_RE = new RegExp(
  '\\b(' + ACORTADO_KEYS.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')\\b',
  'gi');

function normalizarNFKD(text) {
  // NFKD básico: desarrolla algunos invisibles compuestos. Sin dep de unicode.
  return text.normalize ? text.normalize('NFKD') : text;
}

function sanizar(texto, maxLen = MAX_LEN) {
  let text = normalizarNFKD(String(texto));
  text = text.replace(CONTROL_RE, '');
  text = text.replace(WS_RE, ' ');
  text = text.replace(MULTI_NL_RE, '\n\n');
  text = text.trim();
  if (maxLen && text.length > maxLen) text = text.slice(0, maxLen);
  return text;
}

function expandirAcortadores(texto) {
  return texto.replace(ACORTADO_RE, (m) => ACORTADOS[m.toLowerCase()]);
}

function prepararEntrada(texto, maxLen = MAX_LEN) {
  return expandirAcortadores(sanizar(texto, maxLen));
}

module.exports = { sanizar, expandirAcortadores, prepararEntrada, MAX_LEN };
