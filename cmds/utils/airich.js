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
//  airich.js — Verificación aislada de la tarjeta enriquecida (AIRich)
//
//  ETIQUETA: experimento aislado, NO producción estable ni parte del
//  menú por defecto. Manda UNA tarjeta `richResponseMessage` (texto +
//  tabla + bloque de código) con el kit propio (`enviarRich`) para
//  mirar en un teléfono real si ese cliente renderiza la capa rica de
//  Meta AI: tabla con bordes y código coloreado = sí; texto plano =
//  el cliente no la pinta y el kit ya cayó al respaldo.
//
//  Dentro de la tarjeta rica NO hay botones nativos: los submensajes
//  son bloques de contenido (el «Ver código» es interfaz del cliente).
//  Botones tocables = mensaje interactivo aparte, como siempre.
// ═══════════════════════════════════════════════════════════════════

import { enviarRich, tabla, codigo, texto } from "../../src/lib/menu-kit/rich.js";
import { getVerifiedQuoted } from "../../src/lib/contextBuilder.js";
import log from "#logger";

function dosDigitos(n) {
  return String(n).padStart(2, "0");
}

function tiempoEncendido() {
  const total = Math.floor(process.uptime());
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `${dosDigitos(h)}:${dosDigitos(m)}:${dosDigitos(s)}`;
}

export default {
  name: "airich",
  aliases: ["richresp"],
  category: "utils",
  description:
    "Experimento aislado: verifica si tu cuenta renderiza tarjetas AIRich (richResponseMessage); no es el menú principal",
  usage: ".airich",
  cooldown: 5,

  async handler(sock, ctx) {
    const subtarjetas = [
      texto(
        "🧪 *Verificación AIRich* — si ves esta tabla con bordes y el código coloreado, tu cuenta renderiza la capa rica de Meta AI:"
      ),
      tabla("Tabla", [
        ["Campo", "Valor"],
        ["Uptime", tiempoEncendido()],
        ["Node", process.version],
        ["Plataforma", process.platform],
        ["Memoria", `${Math.round(process.memoryUsage().rss / 1048576)} MB`],
      ]),
      codigo(
        "// Si este bloque se ve con colores, AIRich está activo\n" +
          "const veredicto = (renderiza) =>\n" +
          '  renderiza ? "✅ capa rica activa" : "❌ solo texto";\n' +
          "console.log(veredicto(true));",
        "js"
      ),
    ];

    const sello = {
      jid: globalThis.channelJid?.resolved
        ? globalThis.channelJid.id
        : "120363000000000000@newsletter",
      nombre: "Shin-MD · AIRich",
    };

    try {
      // `enviarRich` nunca lanza hacia fuera: si el cliente no pinta
      // la capa rica, él mismo manda el mismo contenido como texto.
      await enviarRich(sock, ctx.chatId, subtarjetas, {
        cita: getVerifiedQuoted(),
        sello,
      });
      return null;
    } catch (err) {
      log.warn("airich: la verificación no salió (" + (err?.message || err) + ")");
      return `⚠️ No pude mandar la tarjeta AIRich: ${err?.message || err}`;
    }
  },
};
