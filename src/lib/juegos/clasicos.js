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
 * Juegos clásicos en texto: memoria, palabra, ahorcado y matemáticas.
 * Todos son funciones puras: reciben el estado y la entrada, devuelven texto.
 */

const PALABRAS = [
  'automovil', 'biblioteca', 'mariposa', 'chocolate', 'montaña', 'futbol',
  'guitarra', 'planeta', 'ventana', 'camiseta', 'zapato', 'pajarito',
  'tortuga', 'medicina', 'computadora', 'teléfono', 'escalera', 'sombrero',
  'cocodrilo', 'elefante', 'jirafa', 'delfín', 'mermelada', 'carretera',
  'bicicleta', 'cafetera', 'pasaporte', 'maleta', 'lluvia', 'nube',
  'estrella', 'luna', 'sol', 'árbol', 'flor', 'semilla',
  'puerta', 'ventanal', 'cocina', 'baño', 'salón', 'habitación',
  'cuaderno', 'lápiz', 'borrador', 'mochila', 'profesor', 'estudiante',
  'panadería', 'carnicería', 'verdulería', 'ferretería', 'farmacia', 'hospital',
];

const EMOJIS_MEMORIA = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

function normalizar(texto) {
  return String(texto || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9ñ]/g, '');
}

function alazar(lista) {
  return lista[Math.floor(Math.random() * lista.length)];
}

// ── MEMORIA ─────────────────────────────────────────────────────────
function iniciarMemoria() {
  const secuencia = Array.from({ length: 4 }, () => alazar(EMOJIS_MEMORIA));
  return {
    texto:
      '🧠 *MEMORIA*\n\n' +
      `Memoriza esta secuencia (${secuencia.length} dígitos):\n\n` +
      `        ${secuencia.join(' ')}\n\n` +
      'Respóndela con `.memoria 3 1 4 2`.',
    estado: { secuencia, ronda: 1, puntos: 0, fase: 'jugando' },
  };
}

function responderMemoria(estado, entrada) {
  const dichos = String(entrada || '').replace(/[^\d\s]/g, '').trim().split(/\s+/).filter(Boolean);
  if (!dichos.length) return { texto: 'Responde la secuencia con dígitos separados. Ejemplo: `.memoria 3 1 4 2`.' };
  if (dichos.join('') !== estado.secuencia.join('')) {
    return {
      texto: `🧠 *FIN DE LA MEMORIA*\n\nEra: ${estado.secuencia.join(' ')}\nTú escribiste: ${dichos.join(' ')}\n\nPuntos: *${estado.puntos}*`,
      fin: true,
    };
  }
  estado.puntos++;
  if (estado.secuencia.length >= 9) {
    return {
      texto: `🧠 *¡MEMORIA PERFECTA!*\n\nCompletaste la secuencia de 9 dígitos.\nPuntos: *${estado.puntos}*`,
      fin: true,
    };
  }
  estado.ronda++;
  estado.secuencia.push(alazar(EMOJIS_MEMORIA));
  return {
    texto:
      `🧠 *MEMORIA · RONDA ${estado.ronda}*\n\n` +
      `Nueva secuencia (${estado.secuencia.length} dígitos):\n\n        ${estado.secuencia.join(' ')}\n\n` +
      'Respóndela con `.memoria ...`.',
    estado,
  };
}

// ── PALABRA ─────────────────────────────────────────────────────────
function mezclar(texto) {
  const letras = [...texto];
  for (let i = letras.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [letras[i], letras[j]] = [letras[j], letras[i]];
  }
  return letras.join('');
}

function iniciarPalabra() {
  const palabra = alazar(PALABRAS);
  return {
    texto:
      '🔤 *PALABRA REVUELTA*\n\n' +
      `Letras: \`${mezclar(palabra)}\`\n\n` +
      'Adivina la palabra con `.palabra <respuesta>`. Tienes 3 intentos.',
    estado: { palabra, intentos: 3, fase: 'jugando' },
  };
}

function responderPalabra(estado, entrada) {
  const intento = normalizar(entrada);
  if (!intento) return { texto: 'Responde con la palabra. Ejemplo: `.palabra mariposa`.' };
  if (intento === normalizar(estado.palabra)) {
    return { texto: `🔤 *¡CORRECTO!* 🎉\n\nLa palabra era *${estado.palabra}*.`, fin: true };
  }
  estado.intentos--;
  if (estado.intentos <= 0) {
    return { texto: `🔤 *SIN INTENTOS*\n\nLa palabra era *${estado.palabra}*.`, fin: true };
  }
  return { texto: `❌ No es esa. Te quedan *${estado.intentos}* intentos.`, estado };
}

// ── AHORCADO ────────────────────────────────────────────────────────
const AHORCADO_ASCII = [
  '  ┌───┐\n  │   │\n      │\n      │\n      │\n      │\n ─────┴────',
  '  ┌───┐\n  │   │\n  😐   │\n      │\n      │\n      │\n ─────┴────',
  '  ┌───┐\n  │   │\n  😟   │\n  │   │\n      │\n      │\n ─────┴────',
  '  ┌───┐\n  │   │\n  😟   │\n ╱│   │\n      │\n      │\n ─────┴────',
  '  ┌───┐\n  │   │\n  😟   │\n ╱│╲  │\n      │\n      │\n ─────┴────',
  '  ┌───┐\n  │   │\n  😟   │\n ╱│╲  │\n ╱    │\n      │\n ─────┴────',
  '  ┌───┐\n  │   │\n  😵   │\n ╱│╲  │\n ╱  ╲ │\n      │\n ─────┴────',
];

function iniciarAhorcado() {
  const palabra = alazar(PALABRAS);
  return {
    texto:
      '🕳️ *AHORCADO*\n\n' +
      `Palabra de ${palabra.length} letras:\n${'_ '.repeat(palabra.length).trim()}\n\n` +
      'Responde `.ahorcado <letra>` o `.ahorcado <palabra>`.',
    estado: { palabra, dichas: new Set(), errores: 0, fase: 'jugando' },
  };
}

function pintarAhorcado(estado) {
  const letras = [...estado.palabra].map((letra) => (estado.dichas.has(normalizar(letra)) ? letra : '_')).join(' ');
  const errores = [...estado.dichas].filter((l) => !normalizar(estado.palabra).includes(l)).join(' ');
  return `${AHORCADO_ASCII[Math.min(estado.errores, AHORCADO_ASCII.length - 1)]}\n\nPalabra: ${letras}\nErrores: ${estado.errores}/6${errores ? `\nLetras falladas: ${errores}` : ''}`;
}

function responderAhorcado(estado, entrada) {
  const intento = normalizar(entrada);
  if (!intento) return { texto: 'Responde una letra o la palabra completa. Ejemplo: `.ahorcado a`.' };
  if (intento.length > 1) {
    if (intento === normalizar(estado.palabra)) {
      return { texto: `🕳️ *¡LO ADIVINASTE!* 🎉\n\nLa palabra era *${estado.palabra}*.`, fin: true };
    }
    estado.errores++;
    if (estado.errores >= 6) return { texto: `${pintarAhorcado(estado)}\n\nLa palabra era *${estado.palabra}*.`, fin: true };
    return { texto: `❌ Esa no es la palabra.\n\n${pintarAhorcado(estado)}`, estado };
  }
  if (estado.dichas.has(intento)) return { texto: `Ya dijiste la letra *${intento}*.\n\n${pintarAhorcado(estado)}` };
  estado.dichas.add(intento);
  if (!normalizar(estado.palabra).includes(intento)) {
    estado.errores++;
    if (estado.errores >= 6) return { texto: `${pintarAhorcado(estado)}\n\nLa palabra era *${estado.palabra}*.`, fin: true };
    return { texto: `❌ La letra *${intento}* no está.\n\n${pintarAhorcado(estado)}`, estado };
  }
  const completa = [...estado.palabra].every((letra) => estado.dichas.has(normalizar(letra)));
  if (completa) return { texto: `🕳️ *¡GANASTE!* 🎉\n\nLa palabra era *${estado.palabra}*.`, fin: true };
  return { texto: `✅ La letra *${intento}* está.\n\n${pintarAhorcado(estado)}`, estado };
}

// ── MATEMÁTICAS ─────────────────────────────────────────────────────
function preguntaMate(nivel) {
  const rango = 10 + nivel * 10;
  const a = Math.floor(Math.random() * rango) + 1;
  const b = Math.floor(Math.random() * rango) + 1;
  const tipo = ['+', '-', '×', '÷'][Math.floor(Math.random() * 4)];
  if (tipo === '÷') {
    const divisor = Math.max(2, Math.min(a, b));
    const resultado = Math.floor(Math.random() * 12) + 1;
    return { texto: `${resultado * divisor} ÷ ${divisor}`, respuesta: resultado };
  }
  if (tipo === '-') {
    const mayor = Math.max(a, b);
    const menor = Math.min(a, b);
    return { texto: `${mayor} − ${menor}`, respuesta: mayor - menor };
  }
  if (tipo === '×') return { texto: `${a} × ${b}`, respuesta: a * b };
  return { texto: `${a} + ${b}`, respuesta: a + b };
}

function iniciarMate() {
  const pregunta = preguntaMate(1);
  return {
    texto:
      '🧮 *MATEMÁTICAS*\n\n' +
      `Pregunta 1/5:  *${pregunta.texto} = ?*\n\n` +
      'Responde `.matematicas <número>`.',
    estado: { ronda: 1, aciertos: 0, pregunta, fase: 'jugando' },
  };
}

function responderMate(estado, entrada) {
  const numero = Number(String(entrada || '').replace(/[^\d.-]/g, ''));
  if (!Number.isFinite(numero)) return { texto: 'Responde un número. Ejemplo: `.matematicas 42`.' };
  let feedback;
  if (numero === estado.pregunta.respuesta) {
    estado.aciertos++;
    feedback = '✅ ¡Correcto!';
  } else {
    feedback = `❌ Era *${estado.pregunta.respuesta}*.`;
  }
  if (estado.ronda >= 5) {
    return {
      texto: `${feedback}\n\n🧮 *RESULTADO*\n\nAciertos: *${estado.aciertos}/5*\n${estado.aciertos === 5 ? '¡Perfecto! 🏆' : estado.aciertos >= 3 ? 'Buen trabajo. 👍' : 'Sigue practicando. 📚'}`,
      fin: true,
    };
  }
  estado.ronda++;
  estado.pregunta = preguntaMate(estado.ronda);
  return {
    texto: `${feedback}\n\n🧮 *MATEMÁTICAS · ${estado.ronda}/5*\n\nPregunta: *${estado.pregunta.texto} = ?*`,
    estado,
  };
}

export const memoria = { iniciar: iniciarMemoria, responder: responderMemoria };
export const palabra = { iniciar: iniciarPalabra, responder: responderPalabra };
export const ahorcado = { iniciar: iniciarAhorcado, responder: responderAhorcado };
export const matematicas = { iniciar: iniciarMate, responder: responderMate };
export { normalizar, preguntaMate, evaluarPalabra, pintarAhorcado };

function evaluarPalabra(palabra, intento) {
  return normalizar(palabra) === normalizar(intento);
}
