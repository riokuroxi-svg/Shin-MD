/**

· Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
· Copyright (C) 2026 riokuroxi-svg
· SPDX-License-Identifier: AGPL-3.0-only
·
· Este archivo está protegido. El uso de IA, traducción, refactorización o
· reescritura de código NO exime de las obligaciones de la licencia AGPL-3.0.
· Ver archivo NOTICE para más detalles.
  */
// ═══════════════════════════════════════════════════════════════════
//  dato.js — Dato curioso aleatorio, con botones.
//
//  Solo el dato. Antes este comando (`.fax`) mezclaba la frase del
//  momento y el estado del bot (uptime, RAM, riesgo): eso ya lo
//  responden `.health`, `.runtime` y `.ping`, así que aquí no va.
//  Si los botones fallan, se manda lo mismo en texto plano.
// ═══════════════════════════════════════════════════════════════════

import { sendInteractive, quickReply, ctaUrl } from "#interactive";
import { pickRandom, randomInt } from "#lib/random";

const DATOS = [
  "El pulpo tiene 3 corazones y sangre azul.",
  "La miel no caduca. Se han encontrado tarros de 3000 años todavía comestibles.",
  "Un rayo es 5 veces más caliente que la superficie del sol.",
  "Los flamencos nacen blancos. Se vuelven rosados por su dieta.",
  "Los plátanos son bayas, pero las fresas no.",
  'El WiFi no significa "Wireless Fidelity". Es solo un nombre comercial.',
  "Los delfines duermen con un ojo abierto.",
  "La Torre Eiffel crece 15 cm en verano por la dilatación térmica.",
  "Un día en Venus dura más que un año en Venus.",
  "Las vacas tienen mejores amigas y se estresan cuando las separan.",
  "El sonido viaja 4.3 veces más rápido en el agua que en el aire.",
  "Un astronauta no puede eructar en el espacio (sin gravedad).",
  "Las nutrias se sujetan de la mano al dormir para no separarse.",
  "En Júpiter y Saturno podrían llover diamantes.",
  "Tu nariz puede distinguir más de 1 billón de olores.",
];

export default {
  name: "dato",
  aliases: ["datocurioso", "datos", "facts"],
  category: "fun",
  description: "Dato curioso aleatorio con botones",
  usage: ".dato",
  cooldown: 5,
  ownerOnly: false,
  groupOnly: false,
  adminOnly: false,

  async handler(sock, ctx) {
    const dato = pickRandom(DATOS);
    const num = randomInt(1, 9999);

    const body = `🎲 *Dato random #${num}*\n${dato}`;

    try {
      await sendInteractive(sock, ctx.chatId, {
        body,
        footer: "反魂 Shin-MD — No es un bot, es infraestructura.",
        buttons: [
          quickReply("🎲 Nuevo dato", "dato"),
          ctaUrl("🌐 GitHub", "https://github.com/riokuroxi-svg/Shin-MD"),
        ],
        quoted: ctx.full,
      });
    } catch {
      const text =
        `┏━━ SHIN-MD — DATO ━━┓\n\n` + `🎲 *Dato random #${num}*\n${dato}\n\n` + `> 反魂 Shin-MD`;
      await sock.sendMessage(ctx.chatId, { text }, { quoted: ctx.full });
    }
  },
};
