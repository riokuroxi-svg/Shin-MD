/**

· Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
· Copyright (C) 2026 riokuroxi-svg
· SPDX-License-Identifier: AGPL-3.0-only
·
· Este archivo está protegido. El uso de IA, traducción, refactorización o
· reescritura de código NO exime de las obligaciones de la licencia AGPL-3.0.
· Ver archivo NOTICE para más detalles.
  */
import db from '../../src/services/ginko-db.js';

/**
 * Rankings de humor para grupos: #gay, #feo y los #rank* solicitados.
 *
 * No son ataques ni datos reales: el porcentaje sale de una función hash
 * estable por usuario y día, para que el mismo integrante no cambie de
 * porcentaje cada vez que alguien repite el comando. Se eligen hasta cinco
 * miembros del grupo y se ordenan de mayor a menor.
 */

const RANKS = [
  { nombre: 'rankbromistas', titulo: 'RANKING BROMISTAS', emoji: '😂', tema: 'bromista' },
  { nombre: 'rankgay', titulo: 'RANKING GAY', emoji: '🌈', tema: 'gay' },
  { nombre: 'ranklindo', titulo: 'RANKING LINDO', emoji: '🌸', tema: 'lindo' },
  { nombre: 'rankcornudos', titulo: 'RANKING CORNUDOS', emoji: '🐂', tema: 'cornudo' },
  { nombre: 'ranknazis', titulo: 'RANKING NAZIS', emoji: '⚔️', tema: 'nazi' },
  { nombre: 'rankotaku', titulo: 'RANKING OTAKU', emoji: '🎌', tema: 'otaku' },
  { nombre: 'ranklesbianas', titulo: 'RANKING LESBIANAS', emoji: '🏳️‍🌈', tema: 'lesbiana' },
  { nombre: 'rankinfieles', titulo: 'RANKING INFIELES', emoji: '💔', tema: 'infiel' },
  { nombre: 'rankfieles', titulo: 'RANKING FIELES', emoji: '💍', tema: 'fiel' },
  { nombre: 'ranktherian', titulo: 'RANKING THERIAN', emoji: '🐾', tema: 'therian' },
];

function hash(texto) {
  let h = 2166136261;
  for (const ch of String(texto)) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function porcentaje(semilla) {
  return 1 + (hash(semilla) % 100);
}

function diaActual() {
  return new Date().toISOString().slice(0, 10);
}

function nombreDe(miembro, db) {
  const jid = typeof miembro === 'string' ? miembro : miembro?.id;
  return db?.getUser?.(jid)?.name || '@' + String(jid).split('@')[0];
}

function elegirMiembros(participants, cantidad, excluidos = []) {
  const lista = (participants || [])
    .map((p) => (typeof p === 'string' ? p : p?.id))
    .filter((jid) => jid && !excluidos.includes(jid));
  const unicos = [...new Set(lista)];
  for (let i = unicos.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [unicos[i], unicos[j]] = [unicos[j], unicos[i]];
  }
  return unicos.slice(0, cantidad);
}

function rankingTexto({ emoji, titulo, tema }, miembros, db) {
  const dia = diaActual();
  const filas = miembros.map((jid) => {
    const nombre = nombreDe(jid, db);
    const valor = porcentaje(`${dia}:${tema}:${jid}`);
    return { jid, nombre, valor };
  }).sort((a, b) => b.valor - a.valor);
  const medallas = ['🥇', '🥈', '🥉', '4️⃣', '5️⃣'];
  const cuerpo = filas.map((f, i) => `${medallas[i] || '▫️'} ${f.nombre} — *${f.valor}%*`).join('\n');
  return {
    texto: `${emoji} *${titulo}* ${emoji}\n\n${cuerpo}\n\n> _Ranking de humor, sin datos reales._`,
    menciones: filas.map((f) => f.jid),
  };
}

function comandoRank(rank) {
  return {
    name: rank.nombre,
    aliases: [],
    category: 'anime',
    description: `Ranking de humor: ${rank.titulo.toLowerCase()}.`,
    usage: `#${rank.nombre}`,
    cooldown: 5,
    groupOnly: true,
    async handler(sock, ctx) {
      const miembros = elegirMiembros(ctx.participants, 5, [ctx.msg?.sender]).filter(Boolean);
      if (miembros.length < 2) {
        return '《✧》 Necesito al menos dos miembros para armar el ranking.';
      }
      const { texto, menciones } = rankingTexto(rank, miembros, db);
      await sock.sendMessage(ctx.chatId, { text: texto, mentions: menciones }, { quoted: ctx.full });
      return null;
    },
  };
}

function comandoIndividual(nombre, titulo, emoji, comentario) {
  return {
    name: nombre,
    aliases: [],
    category: 'anime',
    description: `Calcula el porcentaje de ${titulo.toLowerCase()} de alguien.`,
    usage: `#${nombre} [@usuario]`,
    cooldown: 5,
    async handler(sock, ctx) {
      const objetivo = ctx.msg?.mentionedJid?.[0] || ctx.msg?.quoted?.sender || ctx.senderId;
      const valor = porcentaje(`${diaActual()}:${nombre}:${objetivo}`);
      const linea = comentario(valor);
      await sock.sendMessage(
        ctx.chatId,
        { text: `${emoji} *${titulo}*\n\n@${String(objetivo).split('@')[0]} es *${valor}%* ${titulo.toLowerCase()}.\n> ${linea}`, mentions: [objetivo] },
        { quoted: ctx.full }
      );
      return null;
    },
  };
}

export default [
  comandoIndividual('gay', 'GAY', '🌈', (v) => (v >= 80 ? 'No hay duda, salió del armario por la ventana.' : v >= 50 ? 'Más del lado arcoíris que del promedio.' : 'Hoy está neutro, pero quién sabe.')),
  comandoIndividual('feo', 'FEO', '🪞', (v) => (v >= 80 ? 'El espejo pidió vacaciones.' : v >= 50 ? 'La belleza es subjetiva, pero esto apunta alto.' : 'Está dentro del rango humano normal.')),
  ...RANKS.map(comandoRank),
];
