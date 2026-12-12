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
 * Juegos de aventura en texto: batalla, laberinto, carrera y buscaminas.
 * La lógica es pura y se puede probar sin WhatsApp.
 */

function alazar(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

// ── BATALLA ─────────────────────────────────────────────────────────
function iniciarBatalla() {
  const estado = { hp: 100, botHp: 100, pociones: 2, defendiendo: false, fase: 'jugando' };
  return {
    texto:
      '⚔️ *BATALLA*\n\n' +
      `Tú: ❤️ ${estado.hp}   Bot: ❤️ ${estado.botHp}\n` +
      `Pociones: 🧪 ${estado.pociones}\n\n` +
      'Acciones: `.batalla atacar`, `.batalla defender`, `.batalla curar`.',
    estado,
  };
}

function golpeBot(estado) {
  const base = alazar(8, 16);
  const daño = estado.defendiendo ? Math.ceil(base / 2) : base;
  estado.defendiendo = false;
  estado.hp = Math.max(0, estado.hp - daño);
  return daño;
}

function resultadoBatalla(estado) {
  if (estado.botHp <= 0) return { texto: '⚔️ *¡VICTORIA!*\n\nDerrotaste al bot. 🏆', fin: true };
  if (estado.hp <= 0) return { texto: '⚔️ *DERROTA*\n\nEl bot te venció. 😵', fin: true };
  return null;
}

function responderBatalla(estado, entrada) {
  const accion = String(entrada || '').trim().toLowerCase();
  if (!accion) return { texto: 'Usa `.batalla atacar`, `.batalla defender` o `.batalla curar`.' };
  if (['atacar', 'attack', 'golpear'].includes(accion)) {
    if (Math.random() < 0.72) {
      const daño = alazar(12, 22);
      estado.botHp = Math.max(0, estado.botHp - daño);
      const recibe = golpeBot(estado);
      const fin = resultadoBatalla(estado);
      if (fin) return fin;
      return {
        texto: `⚔️ Le diste *${daño}* de daño y recibiste *${recibe}*.\n\nTú: ❤️ ${estado.hp}   Bot: ❤️ ${estado.botHp}`,
        estado,
      };
    }
    const recibe = golpeBot(estado);
    const fin = resultadoBatalla(estado);
    if (fin) return fin;
    return { texto: `💫 Fallaste el golpe y recibiste *${recibe}*.\n\nTú: ❤️ ${estado.hp}   Bot: ❤️ ${estado.botHp}`, estado };
  }
  if (['defender', 'defensa', 'proteger'].includes(accion)) {
    estado.defendiendo = true;
    const recibe = golpeBot(estado);
    const fin = resultadoBatalla(estado);
    if (fin) return fin;
    return { texto: `🛡️ Te cubriste y solo recibiste *${recibe}*.\n\nTú: ❤️ ${estado.hp}   Bot: ❤️ ${estado.botHp}`, estado };
  }
  if (['curar', 'heal', 'pocion', 'poción'].includes(accion)) {
    if (estado.pociones <= 0) return { texto: '🧪 No te quedan pociones.', estado };
    estado.pociones--;
    estado.hp = Math.min(100, estado.hp + 25);
    const recibe = golpeBot(estado);
    const fin = resultadoBatalla(estado);
    if (fin) return fin;
    return { texto: `🧪 Recuperaste 25 de vida y recibiste *${recibe}*.\n\nTú: ❤️ ${estado.hp}   Bot: ❤️ ${estado.botHp}\nPociones: ${estado.pociones}`, estado };
  }
  return { texto: 'Acción no válida. Usa `.batalla atacar`, `.batalla defender` o `.batalla curar`.' };
}

// ── LABERINTO ───────────────────────────────────────────────────────
function crearLaberinto(tam = 9) {
  const grid = Array.from({ length: tam }, () => Array(tam).fill(false));
  const visitar = (x, y) => {
    grid[y][x] = true;
    const direcciones = [[2, 0], [-2, 0], [0, 2], [0, -2]].sort(() => Math.random() - 0.5);
    for (const [dx, dy] of direcciones) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx > 0 && nx < tam - 1 && ny > 0 && ny < tam - 1 && !grid[ny][nx]) {
        grid[y + dy / 2][x + dx / 2] = true;
        visitar(nx, ny);
      }
    }
  };
  visitar(1, 1);
  grid[tam - 2][tam - 2] = true;
  return grid;
}

function pintarLaberinto(estado) {
  const { grid, x, y, salida } = estado;
  return grid.map((fila, fy) =>
    fila.map((celda, fx) => {
      if (fx === x && fy === y) return '🙂';
      if (fx === salida.x && fy === salida.y) return '🚪';
      return celda ? '·' : '▓';
    }).join('')
  ).join('\n');
}

function iniciarLaberinto() {
  const grid = crearLaberinto();
  const estado = { grid, x: 1, y: 1, salida: { x: grid.length - 2, y: grid.length - 2 }, fase: 'jugando' };
  return {
    texto:
      '🗺️ *LABERINTO*\n\n' +
      `${pintarLaberinto(estado)}\n\n` +
      'Muévete con `.laberinto norte|sur|este|oeste` (o n/s/e/o).',
    estado,
  };
}

function responderLaberinto(estado, entrada) {
  const movimiento = String(entrada || '').trim().toLowerCase();
  const delta = {
    n: [0, -1], norte: [0, -1], s: [0, 1], sur: [0, 1],
    e: [1, 0], este: [1, 0], o: [-1, 0], oeste: [-1, 0],
  }[movimiento];
  if (!delta) return { texto: 'Usa `.laberinto norte`, `sur`, `este` u `oeste`.' };
  const nx = estado.x + delta[0];
  const ny = estado.y + delta[1];
  if (ny < 0 || ny >= estado.grid.length || nx < 0 || nx >= estado.grid.length || !estado.grid[ny][nx]) {
    return { texto: `🧱 Hay una pared ahí.\n\n${pintarLaberinto(estado)}`, estado };
  }
  estado.x = nx;
  estado.y = ny;
  if (nx === estado.salida.x && ny === estado.salida.y) {
    return { texto: `🗺️ *¡ENCONTRASTE LA SALIDA!* 🎉\n\n${pintarLaberinto(estado)}`, fin: true };
  }
  return { texto: `🗺️ Te moviste.\n\n${pintarLaberinto(estado)}`, estado };
}

// ── CARRERA ─────────────────────────────────────────────────────────
function barra(posicion, meta) {
  const total = 12;
  const llenos = Math.max(0, Math.min(total, Math.round((posicion / meta) * total)));
  return '▮'.repeat(llenos) + '▯'.repeat(total - llenos);
}

function iniciarCarrera() {
  const estado = { pos: 0, botPos: 0, meta: 100, turno: 0, fase: 'jugando' };
  return {
    texto:
      '🏁 *CARRERA A 100 METROS*\n\n' +
      `Tú:   ${barra(0, 100)} 0 m\nBot:  ${barra(0, 100)} 0 m\n\n` +
      'Avanza con `.carrera correr`.',
    estado,
  };
}

function responderCarrera(estado, entrada) {
  const accion = String(entrada || '').trim().toLowerCase();
  if (!['correr', 'run', 'avanzar'].includes(accion)) return { texto: 'Usa `.carrera correr` para avanzar.' };
  estado.turno++;
  let avance = alazar(6, 18);
  let evento = '';
  const azar = Math.random();
  if (azar < 0.18) { avance += 10; evento = ' ¡Impulso! 🔥'; }
  else if (azar < 0.3) { avance = Math.max(2, avance - 5); evento = ' Tropezaste. 🪢'; }
  estado.pos = Math.min(estado.meta, estado.pos + avance);
  estado.botPos = Math.min(estado.meta, estado.botPos + alazar(6, 16));
  const texto =
    `🏁 *CARRERA · TURNO ${estado.turno}*\n\n` +
    `Tú:   ${barra(estado.pos, estado.meta)} ${estado.pos} m${evento}\n` +
    `Bot:  ${barra(estado.botPos, estado.meta)} ${estado.botPos} m\n`;
  if (estado.pos >= estado.meta) return { texto: texto + '\n🏆 ¡Ganaste la carrera!', fin: true };
  if (estado.botPos >= estado.meta) return { texto: texto + '\n😢 El bot llegó primero.', fin: true };
  return { texto: texto + '\nSigue con `.carrera correr`.', estado };
}

// ── BUSCAMINAS ──────────────────────────────────────────────────────
function crearBuscaminas(filas = 8, columnas = 8, minas = 10) {
  return Array.from({ length: filas }, () =>
    Array.from({ length: columnas }, () => ({ mina: false, revelada: false, marca: false, numero: 0 }))
  );
}

function sembrarMinas(tablero, filaSegura, columnaSegura, cantidad) {
  const filas = tablero.length;
  const columnas = tablero[0].length;
  let puestas = 0;
  while (puestas < cantidad) {
    const f = alazar(0, filas - 1);
    const c = alazar(0, columnas - 1);
    if (tablero[f][c].mina) continue;
    if (Math.abs(f - filaSegura) <= 1 && Math.abs(c - columnaSegura) <= 1) continue;
    tablero[f][c].mina = true;
    puestas++;
  }
  for (let f = 0; f < filas; f++) {
    for (let c = 0; c < columnas; c++) {
      if (tablero[f][c].mina) continue;
      let n = 0;
      for (let df = -1; df <= 1; df++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (tablero[f + df]?.[c + dc]?.mina) n++;
        }
      }
      tablero[f][c].numero = n;
    }
  }
}

function pintarBuscaminas(tablero, mostrarMinas = false) {
  const columnas = tablero[0].length;
  const letras = 'ABCDEFGH';
  let texto = '   ' + letras.slice(0, columnas).split('').join(' ') + '\n';
  tablero.forEach((fila, f) => {
    const celdas = fila.map((celda) => {
      if (celda.revelada) {
        if (celda.mina) return '💣';
        return celda.numero ? String(celda.numero) : '·';
      }
      if (celda.marca) return '🚩';
      if (mostrarMinas && celda.mina) return '💣';
      return '▪';
    }).join(' ');
    texto += `${String(f + 1).padStart(2)} ${celdas}\n`;
  });
  return texto;
}

function revelar(tablero, f, c) {
  const celda = tablero[f]?.[c];
  if (!celda || celda.revelada || celda.marca) return;
  celda.revelada = true;
  if (celda.numero !== 0) return;
  for (let df = -1; df <= 1; df++) {
    for (let dc = -1; dc <= 1; dc++) {
      if (df || dc) revelar(tablero, f + df, c + dc);
    }
  }
}

function iniciarBuscaminas() {
  return {
    texto:
      '💣 *BUSCAMINAS*\n\n' +
      `${pintarBuscaminas(crearBuscaminas())}\n` +
      'Revela con `.buscaminas 3 4` (fila columna). Marca con `.buscaminas b 3 4`.',
    estado: { tablero: crearBuscaminas(), minas: 10, sembrado: false, fase: 'jugando' },
  };
}

function responderBuscaminas(estado, entrada) {
  const partes = String(entrada || '').trim().toLowerCase().split(/[\s,]+/).filter(Boolean);
  if (!partes.length) return { texto: 'Usa `.buscaminas 3 4` para revelar o `.buscaminas b 3 4` para marcar.' };
  let marcar = false;
  if (['b', 'bandera', 'flag', 'marca'].includes(partes[0])) { marcar = true; partes.shift(); }
  const fila = Number(partes[0]) - 1;
  const columna = Number(partes[1]) - 1;
  if (!Number.isInteger(fila) || !Number.isInteger(columna) || fila < 0 || columna < 0 || fila >= estado.tablero.length || columna >= estado.tablero[0].length) {
    return { texto: 'Coordenadas no válidas. Ejemplo: `.buscaminas 3 4`.' };
  }
  const celda = estado.tablero[fila][columna];
  if (marcar) {
    if (!celda.revelada) celda.marca = !celda.marca;
    return { texto: `🚩 Marcas actualizadas.\n\n${pintarBuscaminas(estado.tablero)}`, estado };
  }
  if (!estado.sembrado) {
    sembrarMinas(estado.tablero, fila, columna, estado.minas);
    estado.sembrado = true;
  }
  if (celda.mina) {
    return { texto: `💣 *BOOM*\n\nPisaste una mina.\n\n${pintarBuscaminas(estado.tablero, true)}`, fin: true };
  }
  revelar(estado.tablero, fila, columna);
  const total = estado.tablero.length * estado.tablero[0].length;
  const reveladas = estado.tablero.flat().filter((c) => c.revelada).length;
  if (reveladas === total - estado.minas) {
    return { texto: `🏆 *¡DESBLOQUEASTE EL CAMPO!*\n\n${pintarBuscaminas(estado.tablero)}`, fin: true };
  }
  return { texto: `${pintarBuscaminas(estado.tablero)}\nReveladas: ${reveladas}/${total - estado.minas}`, estado };
}

export const batalla = { iniciar: iniciarBatalla, responder: responderBatalla };
export const laberinto = { iniciar: iniciarLaberinto, responder: responderLaberinto };
export const carrera = { iniciar: iniciarCarrera, responder: responderCarrera };
export const buscaminas = { iniciar: iniciarBuscaminas, responder: responderBuscaminas };
export { crearLaberinto, crearBuscaminas, sembrarMinas, pintarBuscaminas, barra };
