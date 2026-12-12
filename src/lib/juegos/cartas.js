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
 * Juegos de cartas en texto: poker de descarte y blackjack.
 * La lógica es pura (sin WhatsApp) para poder probarla con node --test.
 */

const PALOS = ['♠', '♥', '♦', '♣'];
const RANGOS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const VALOR_RANGO = { A: 14, K: 13, Q: 12, J: 11, 10: 10, 9: 9, 8: 8, 7: 7, 6: 6, 5: 5, 4: 4, 3: 3, 2: 2 };

function barajar() {
  const mazo = [];
  for (const palo of PALOS) for (const rango of RANGOS) mazo.push({ rango, palo });
  for (let i = mazo.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [mazo[i], mazo[j]] = [mazo[j], mazo[i]];
  }
  return mazo;
}

function cartaTexto(carta) {
  return `${carta.rango}${carta.palo}`;
}

function evaluarMano(cartas) {
  const rangos = cartas.map((c) => VALOR_RANGO[c.rango]).sort((a, b) => b - a);
  const conteo = {};
  for (const r of rangos) conteo[r] = (conteo[r] || 0) + 1;
  const grupos = Object.entries(conteo)
    .map(([r, n]) => ({ r: Number(r), n }))
    .sort((a, b) => b.n - a.n || b.r - a.r);
  const color = cartas.every((c) => c.palo === cartas[0].palo);
  const unicos = [...new Set(rangos)];
  let escalera = unicos.length === 5 && unicos[0] - unicos[4] === 4;
  if (!escalera && unicos.length === 5 && unicos.join(',') === '14,5,4,3,2') escalera = true;

  let categoria = 0;
  let nombre = 'Carta alta';
  if (escalera && color) { categoria = 9; nombre = 'Escalera de color'; }
  else if (grupos[0].n === 4) { categoria = 8; nombre = 'Póker'; }
  else if (grupos[0].n === 3 && grupos[1]?.n === 2) { categoria = 7; nombre = 'Full house'; }
  else if (color) { categoria = 6; nombre = 'Color'; }
  else if (escalera) { categoria = 5; nombre = 'Escalera'; }
  else if (grupos[0].n === 3) { categoria = 4; nombre = 'Trío'; }
  else if (grupos[0].n === 2 && grupos[1]?.n === 2) { categoria = 3; nombre = 'Doble pareja'; }
  else if (grupos[0].n === 2) { categoria = 2; nombre = 'Pareja'; }

  const desempate = rangos.join(',');
  return { categoria, nombre, desempate, clave: `${categoria}|${grupos.map((g) => `${g.n}x${g.r}`).join('|')}|${desempate}` };
}

function compararManos(a, b) {
  if (a.categoria !== b.categoria) return a.categoria - b.categoria;
  const ga = a.clave.split('|')[1].split(',').map((x) => x.split('x').map(Number));
  const gb = b.clave.split('|')[1].split(',').map((x) => x.split('x').map(Number));
  for (let i = 0; i < Math.max(ga.length, gb.length); i++) {
    const xa = ga[i] || [0, 0];
    const xb = gb[i] || [0, 0];
    if (xa[0] !== xb[0]) return xa[0] - xb[0];
    if (xa[1] !== xb[1]) return xa[1] - xb[1];
  }
  return 0;
}

function mostrarMano(cartas) {
  return cartas.map((c, i) => `${i + 1}〕 ${cartaTexto(c)}`).join('   ');
}

function iniciarPoker() {
  const mazo = barajar();
  const mano = mazo.slice(0, 5);
  const bot = mazo.slice(5, 10);
  return {
    texto:
      '🃏 *POKER DE DESCARTE*\n\n' +
      `Tus cartas:\n${mostrarMano(mano)}\n\n` +
      'Responde `.poker 1 3 5` para descartar esas posiciones (o `.poker 0` para quedártelas).',
    estado: { mano, bot, mazo: mazo.slice(10), fase: 'descarte' },
  };
}

function responderPoker(estado, entrada) {
  if (estado.fase !== 'descarte') return { texto: 'La partida ya terminó.', fin: true };
  const limpio = String(entrada || '').trim();
  if (!limpio) return { texto: 'Responde `.poker 1 3 5` con las posiciones a descartar, o `.poker 0` para quedarte las cinco.' };
  if (limpio === '0') {
    return resolverPoker(estado.mano, estado.bot);
  }
  const posiciones = [...new Set(limpio.split(/[\s,]+/).map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 5))];
  if (!posiciones.length) return { texto: 'No entendí las posiciones. Ejemplo: `.poker 1 3 5`.' };
  const mano = estado.mano.map((c, i) => (posiciones.includes(i + 1) ? null : c));
  for (let i = 0; i < mano.length; i++) {
    if (!mano[i]) mano[i] = estado.mazo.pop() || estado.bot.pop();
  }
  return resolverPoker(mano, estado.bot);
}

function resolverPoker(mano, bot) {
  const mia = evaluarMano(mano);
  const suya = evaluarMano(bot);
  const diff = compararManos(mia, suya);
  const resultado = diff > 0 ? '¡Ganaste! 🎉' : diff < 0 ? 'Ganó el bot. 😅' : 'Empate. 🤝';
  return {
    texto:
      '🃏 *RESULTADO DEL POKER*\n\n' +
      `Tú: ${mano.map(cartaTexto).join(' ')} → *${mia.nombre}*\n` +
      `Bot: ${bot.map(cartaTexto).join(' ')} → *${suya.nombre}*\n\n` +
      resultado,
    fin: true,
  };
}

function valorBlackjack(cartas) {
  let total = 0;
  let ases = 0;
  for (const c of cartas) {
    if (c.rango === 'A') { ases++; total += 11; }
    else if (['K', 'Q', 'J'].includes(c.rango)) total += 10;
    else total += Number(c.rango);
  }
  while (total > 21 && ases > 0) { total -= 10; ases--; }
  return total;
}

function iniciarBlackjack() {
  const mazo = barajar();
  const jugador = [mazo.pop(), mazo.pop()];
  const crupier = [mazo.pop(), mazo.pop()];
  const estado = { mazo, jugador, crupier, fase: 'jugando' };
  const bj = valorBlackjack(jugador) === 21;
  return {
    texto:
      '🂡 *BLACKJACK*\n\n' +
      `Tú: ${jugador.map(cartaTexto).join(' ')} (${valorBlackjack(jugador)})\n` +
      `Crupier: ${cartaTexto(crupier[0])} 🂠\n\n` +
      (bj ? '¡Blackjack natural! 🎉' : 'Responde `.blackjack pedir` o `.blackjack plantar`.'),
    estado: bj ? { ...estado, fase: 'terminada' } : estado,
    fin: bj,
  };
}

function responderBlackjack(estado, entrada) {
  if (estado.fase === 'terminada') return { texto: 'La partida ya terminó. Usa `.blackjack` para jugar otra vez.', fin: true };
  const accion = String(entrada || '').trim().toLowerCase();
  if (!accion) return { texto: 'Responde `.blackjack pedir` para otra carta o `.blackjack plantar` para quedarte.' };
  if (['pedir', 'hit', 'carta'].includes(accion)) {
    estado.jugador.push(estado.mazo.pop());
    const total = valorBlackjack(estado.jugador);
    if (total > 21) {
      return {
        texto: `🂡 *TE PASASTE*\n\nTú: ${estado.jugador.map(cartaTexto).join(' ')} (${total})\n\nGanó el crupier. 😅`,
        fin: true,
      };
    }
    if (total === 21) return plantarBlackjack(estado);
    return {
      texto: `🂡 *BLACKJACK*\n\nTú: ${estado.jugador.map(cartaTexto).join(' ')} (${total})\nCrupier: ${cartaTexto(estado.crupier[0])} 🂠\n\n\`.blackjack pedir\` o \`.blackjack plantar\`.`,
      estado,
    };
  }
  if (['plantar', 'stand', 'quedarse', 'quedarte'].includes(accion)) return plantarBlackjack(estado);
  return { texto: 'Acción no válida. Usa `.blackjack pedir` o `.blackjack plantar`.' };
}

function plantarBlackjack(estado) {
  while (valorBlackjack(estado.crupier) < 17) estado.crupier.push(estado.mazo.pop());
  const tuyo = valorBlackjack(estado.jugador);
  const suyo = valorBlackjack(estado.crupier);
  let resultado;
  if (suyo > 21) resultado = 'El crupier se pasó. ¡Ganaste! 🎉';
  else if (tuyo > suyo) resultado = '¡Ganaste! 🎉';
  else if (tuyo < suyo) resultado = 'Ganó el crupier. 😅';
  else resultado = 'Empate. 🤝';
  return {
    texto:
      '🂡 *RESULTADO*\n\n' +
      `Tú: ${estado.jugador.map(cartaTexto).join(' ')} (${tuyo})\n` +
      `Crupier: ${estado.crupier.map(cartaTexto).join(' ')} (${suyo})\n\n${resultado}`,
    fin: true,
  };
}

export const poker = { iniciar: iniciarPoker, responder: responderPoker };
export const blackjack = { iniciar: iniciarBlackjack, responder: responderBlackjack };
export { evaluarMano, compararManos, valorBlackjack, barajar };
