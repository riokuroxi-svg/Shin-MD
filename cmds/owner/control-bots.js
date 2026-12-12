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
 * Control de sub-bots desde WhatsApp: encender/apagar la creación y fijar
 * cuántos se permiten. El estado se guarda en data/control-subbots.json.
 */

import { guardarControl } from '../../src/lib/control-subbots.js';

const estadoTexto = (control) => (control.enabled ? 'ACTIVADO' : 'DESACTIVADO');

export default [
  {
    name: 'desactivarbots',
    aliases: [],
    category: 'owner',
    description: 'Desactiva la creación de nuevos sub-bots.',
    usage: '.desactivarbots',
    ownerOnly: true,
    cooldown: 2,
    async handler(sock, ctx) {
      guardarControl({ enabled: false });
      return '⛔ *CREACIÓN DE SUBBOTS DESACTIVADA*\n\nNo se permiten nuevas conexiones.';
    },
  },
  {
    name: 'activarbots',
    aliases: [],
    category: 'owner',
    description: 'Vuelve a activar la creación de sub-bots.',
    usage: '.activarbots',
    ownerOnly: true,
    cooldown: 2,
    async handler(sock, ctx) {
      const control = guardarControl({ enabled: true });
      return `✅ *CREACIÓN DE SUBBOTS ACTIVADA*\n\nLímite actual: *${control.limit}* bots.`;
    },
  },
  {
    name: 'botlimit',
    aliases: ['limitesubbots'],
    category: 'owner',
    description: 'Fija el máximo de sub-bots permitidos (1 a 50).',
    usage: '.botlimit 5',
    ownerOnly: true,
    cooldown: 2,
    async handler(sock, ctx) {
      const valor = Number(String(ctx.arg || '').trim());
      if (!Number.isInteger(valor) || valor < 1 || valor > 50) {
        return `《✧》 Escribe un número entre *1* y *50*.\n> Ejemplo: \`${ctx.usedPrefix || '.'}botlimit 5\``;
      }
      const control = guardarControl({ limit: valor });
      return `✅ *LÍMITE DE SUBBOTS ACTUALIZADO*\n\nMáximo permitido: *${control.limit}* bots.\nEstado: *${estadoTexto(control)}*.`;
    },
  },
];
