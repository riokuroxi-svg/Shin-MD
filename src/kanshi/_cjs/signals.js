/**
 * Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
 * Copyright (C) 2026 riokuroxi-svg
 * SPDX-License-Identifier: AGPL-3.0-only
 * Parte de Shin-MD. Mantener este header es obligatorio por AGPL.
 */
/**
 * Canales de señal de Kanshi — réplica EXACTA de la referencia del motor Kanshi (spec kanshi-signals-v2).
 * 23 features en [0,1], mismo orden. Sin dependencias.
 */
'use strict';
const { normalize, words, deleet } = require('./tokenizer');

const URL_RE = /(https?:\/\/|www\.|\bt\.me\/|chat\.whatsapp\.com|bit\.ly|tinyurl)/i;
const TG_RE = /(t\.me\/|telegram)/i;
const MONEY_SYM = /[$€£]/g;
const PERCENT_RE = /\d+\s*%/;
const MONEY_AMT = /(\$\s*\d+|\d+\s*(pesos|usd|dlls|dolares|mxn|euros))/i;
const PHONE_RE = /\d{7,}/;
const REPEAT_RE = /(.)\1{3,}/;
const FLOOD_RE = /\b(\w+)\b(.*\b\1\b){3,}/i;
const NEGATION_RE = /\b(no es|no son|no era|no fue|nunca|jamas|sin estafa|ni estafa|no quiero|no busco)\b/;
const EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F000}-\u{1F0FF}]/gu;

const PROMISE = ['garantiz', 'ganancia', 'ganar', 'gana dinero', 'rendimiento', 'multiplica', 'duplica', 'triplica', 'beneficio'];
const IMPERATIVE = ['unete', 'entra al grupo', 'entra al canal', 'escribe al dm', 'manda dm',
  'pide informacion', 'registrate', 'inscribete', 'aprovecha', 'escribeme al'];
const GROUP = ['grupo', 'canal', 'comunidad'];
const CRYPTO = ['cripto', 'crypto', 'bitcoin', 'usdt', 'binance', 'inversion', 'invertir', 'inverti', 'invierte', 'invert'];
const ADULT = ['porno', 'xxx', '+18', 'onlyfans', 'desnud', 'sexo', 'explicito', 'explicita', 'nsfw'];
const SPAM = ['oferta', 'descuento', 'promo', 'gratis', 'regalo', 'compra', 'remate', 'baratisimo'];
const HELP = ['ayuda', 'menu', 'comando', 'help', 'tutorial'];
const PLAY = ['jugar', 'juguemos', 'dado', 'ruleta', 'musica', 'cancion', 'apostamos'];

function hasAny(low, stems, lowd = '') { return stems.some(s => low.includes(s) || (lowd && lowd.includes(s))) ? 1.0 : 0.0; }
function deleetLow(low) {
  return low.split(' ').map(w => { const d = deleet(w); return d ? d : w; }).join(' ');
}
function countMatches(re, s) { const m = s.match(re); return m ? m.length : 0; }

function extract(text) {
  const low = normalize(text);
  const lowd = deleetLow(low);
  const ws = words(text);

  let letters = 0, upper = 0;
  for (const c of text) {
    if (c.toLowerCase() !== c.toUpperCase()) { // es letra
      letters++;
      if (c === c.toUpperCase()) upper++;
    }
  }
  const shout = letters ? upper / letters : 0.0;
  const shoutR = Math.round(shout * 10000) / 10000;

  // regex de evasión sobre CRUDO + NORMALIZADO + DELEET (idéntico a Python)
  const doble = [text, low, lowd];
  const rx = (re) => doble.some(t => { re.lastIndex = 0; return re.test(t); }) ? 1.0 : 0.0;
  const countMax = (re) => Math.max(...doble.map(t => { re.lastIndex = 0; return countMatches(re, t); }));
  return [
    rx(URL_RE),                                                     // 0
    rx(TG_RE),                                                      // 1
    Math.min(countMax(MONEY_SYM), 3) / 3.0,                         // 2
    rx(PERCENT_RE),                                                 // 3
    shoutR,                                                          // 4
    Math.min((text.match(/!/g) || []).length + (text.match(/¡/g) || []).length, 5) / 5.0, // 5
    Math.min(countMatches(EMOJI_RE, text), 5) / 5.0,                // 6
    rx(MONEY_AMT),                                                   // 7
    hasAny(low, PROMISE, lowd),                                           // 8
    hasAny(low, IMPERATIVE, lowd),                                        // 9
    hasAny(low, GROUP, lowd),                                             // 10
    hasAny(low, CRYPTO, lowd),                                            // 11
    hasAny(low, ADULT, lowd),                                             // 12
    hasAny(low, SPAM, lowd),                                              // 13
    hasAny(low, HELP, lowd),                                              // 14
    hasAny(low, PLAY, lowd),                                              // 15
    doble.some(t => t.includes('?') || t.includes('¿')) ? 1.0 : 0.0, // 16
    Math.min(low.length, 280) / 280.0,                               // 17 (normalizado)
    Math.min(ws.length, 40) / 40.0,                                 // 18
    (REPEAT_RE.test(low) || (lowd !== low && /[0-9]/.test(low))) ? 1.0 : 0.0, // 19
    rx(PHONE_RE),                                                    // 20
    FLOOD_RE.test(low) ? 1.0 : 0.0,                                 // 21
    (NEGATION_RE.test(low) || NEGATION_RE.test(lowd)) ? 1.0 : 0.0,   // 22
  ];
}

module.exports = { extract, N_SIGNALS: 23 };
