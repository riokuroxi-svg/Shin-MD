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
 * Los diez juegos nuevos, en un solo archivo. Cada uno es un comando
 * independiente para el menú, pero comparten el motor de src/lib/juegos.
 */

import { JUEGOS, iniciarJuego, responderJuego, haySesion } from '../../src/lib/juegos/index.js';

function comandoJuego(id, definicion) {
  return {
    name: id,
    aliases: [],
    category: 'games',
    description: definicion.descripcion,
    usage: definicion.uso,
    cooldown: 2,
    async handler(sock, ctx) {
      const entrada = String(ctx.arg || '').trim();
      const chat = ctx.chatId;
      const usuario = ctx.senderId;
      if (!entrada) {
        if (haySesion(id, chat, usuario)) {
          return `🎮 Ya tienes una partida de *${definicion.nombre}* en curso.\n> Responde con \`${definicion.uso}\`.`;
        }
        const inicio = iniciarJuego(id, chat, usuario);
        return inicio ? inicio.texto : 'No se pudo iniciar el juego.';
      }
      const resultado = responderJuego(id, chat, usuario, entrada);
      return resultado.texto;
    },
  };
}

export default Object.entries(JUEGOS).map(([id, definicion]) => comandoJuego(id, definicion));
