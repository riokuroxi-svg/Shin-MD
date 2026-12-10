/**

· Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
· Copyright (C) 2026 riokuroxi-svg
· SPDX-License-Identifier: AGPL-3.0-only
·
· Este archivo está protegido. El uso de IA, traducción, refactorización o
· reescritura de código NO exime de las obligaciones de la licencia AGPL-3.0.
· Ver archivo NOTICE para más detalles.
  */
// Transferir monedas a otro usuario
import { getUserCoins, updateUserCoins } from "#economy"; import { getDatabase } from "#db";
export default {
  // "pay" y "givecoins" son de cmds/economy/givecoins.js
  name: "transfer", aliases: ["transferir", "enviarcoins"], category: "economy", description: "Transferir monedas 💸", cooldown: 5,
  async handler(sock, ctx) {
    if(!ctx.arg||!ctx.mentions?.length) return "💸 .transfer @user <cant>";
    const currency=getDatabase().settings.get("currency")||"🪙";
    const parts=ctx.arg.trim().split(/\s+/); const amount=parseInt(parts[parts.length-1]);
    if(isNaN(amount)||amount<=0) return '❌ Cantidad inválida.';
    const target=ctx.mentions[0];
    if(target===ctx.senderId) return '❌ No puedes transferirte a ti mismo.';
    if((getUserCoins(ctx.senderId).coins||0)<amount) return `❌ No tienes suficiente.`;
    // updateUserCoins crea la fila si no existe; un UPDATE a pelo no haría nada
    // y las monedas desaparecerían por el camino.
    updateUserCoins(ctx.senderId,-amount);
    updateUserCoins(target,amount);
    return `💸 Transferido ¥${amount.toLocaleString()} ${currency} a @${target.split('@')[0]}`;
  }
};