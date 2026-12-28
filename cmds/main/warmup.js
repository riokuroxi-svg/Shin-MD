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
//  warmup.js — Ver el tope diario del warm-up (anti-ban)
//
//  Existe porque el tope diario era INVISIBLE: al alcanzarlo, el bot
//  simplemente dejaba de responder los comandos normales (.play sobre
//  todo) mientras .menu y .ping seguían contestando, y el único rastro
//  era una línea en el log. Esto lo pone a la vista en 3 segundos.
//
//  Solo lectura: no cambia nada. Los topes se ajustan en el .env
//  (WARMUP, WARMUP_START_MSGS, WARMUP_MAX_MSGS, WARMUP_DAYS).
//
//  priority: true → responde incluso con el tope alcanzado.
// ═══════════════════════════════════════════════════════════════════

import { enviarEstadoIntegrado, tabla, texto } from "../../src/lib/menu-kit/rich.js";
import { getVerifiedQuoted } from "../../src/lib/contextBuilder.js";
import { getDatabase } from "#db";

const SIN_TOPE = 1e9; // por encima de esto se considera WARMUP=off

function barra(usados, tope, ancho = 12) {
  if (!Number.isFinite(tope) || tope <= 0) return "";
  const llenos = Math.max(0, Math.min(ancho, Math.round((usados / tope) * ancho)));
  return "▰".repeat(llenos) + "▱".repeat(ancho - llenos);
}

function faltaParaReinicio() {
  // El contador diario se reinicia a las 00:00 UTC (checkReset usa
  // toISOString), no a medianoche local. Se informa tal cual para que
  // nadie espere a la hora equivocada.
  const ms = new Date().setUTCHours(24, 0, 0, 0) - Date.now();
  const h = Math.floor(ms / 3600000);
  const m = Math.round((ms % 3600000) / 60000);
  return `${h}h ${m}m`;
}

export default {
  name: "warmup",
  aliases: ["tope", "limite", "limit"],
  category: "main",
  description: "Muestra el tope diario de mensajes del warm-up anti-ban",
  usage: ".warmup",
  cooldown: 5,
  priority: true,
  ownerOnly: true,
  groupOnly: false,
  adminOnly: false,

  async handler(sock, ctx, engine) {
    const throttler = engine?.getThrottler?.();
    if (!throttler?.getStats) return "❌ El motor no expone el throttler.";

    // Botón del propio comando: quitar/restaurar el tope sin tocar el
    // .env. La intención se persiste en la BD (warmup_sin_limite) y
    // sobrevive reinicios; permanente de verdad: WARMUP=off en el .env.
    const accion = (ctx.args?.[0] || "").toLowerCase();
    if (accion === "off" || accion === "sintope" || accion === "quitar") {
      throttler.quitarLimite?.();
      try {
        getDatabase().settings.set("warmup_sin_limite", "1");
      } catch {}
    } else if (accion === "on" || accion === "limite" || accion === "restaurar") {
      throttler.restaurarLimite?.();
      try {
        getDatabase().settings.set("warmup_sin_limite", "0");
      } catch {}
    }

    const s = throttler.getStats();
    const cola = engine?.getSendQueue?.();
    const sinTope = s.dailyLimit >= SIN_TOPE;
    // Dos causas distintas dejan el tope desactivado y el mensaje debe
    // decir cuál es: el botón de .warmup (sinLimite, guardado en BD) o
    // el .env (WARMUP=off → envOff, topes en MAX desde el arranque).
    const porBoton = !!s.sinLimite;
    const porEnv = !!s.envOff;
    const causa =
      porBoton && porEnv
        ? "WARMUP=off + botón"
        : porBoton
          ? "botón .warmup"
          : porEnv
            ? "WARMUP=off"
            : null;

    const filas = [["Campo", "Valor"]];
    if (sinTope) {
      filas.push(["Tope diario", causa ? `DESACTIVADO (${causa})` : "DESACTIVADO"]);
      filas.push(["📤 Enviados hoy", String(s.msgsToday)]);
    } else {
      const restantes = Math.max(0, s.dailyLimit - s.msgsToday);
      filas.push(["Hoy", `${s.msgsToday} / ${s.dailyLimit} mensajes`]);
      filas.push(["✅ Te quedan", String(restantes)]);
      filas.push(["🎵 ≈ usos de .play", String(Math.floor(restantes / 3))]);
      if (restantes === 0) filas.push(["Estado", "🔴 TOPE ALCANZADO — solo .menu/.ping"]);
    }
    filas.push(["Día", `${s.day}${s.warmUpComplete ? " (warm-up completo)" : " del warm-up"}`]);
    if (!sinTope) filas.push(["Se reinicia en", `${faltaParaReinicio()} (00:00 UTC)`]);
    filas.push(["Total enviado", String(s.totalSent)]);
    if (cola) filas.push(["Cola", `${cola.length()} pendiente(s)`]);

    const subs = [texto("🛡️ *WARM-UP ANTI-BAN*"), tabla("Warm-up", filas)];
    if (!sinTope) subs.push(texto(barra(s.msgsToday, s.dailyLimit)));
    if (porBoton && porEnv) {
      subs.push(
        texto(
          "⚠️ *Advertencia:* el límite diario está DESACTIVADO por dos vías: `WARMUP=off` en el .env y el botón de .warmup (guardado entre reinicios). «Restaurar límite» solo quita el botón; para volver al tope hay que quitar `WARMUP=off` del .env.",
        ),
      );
    } else if (porBoton) {
      subs.push(
        texto(
          "⚠️ *Advertencia:* el límite diario está DESACTIVADO por el botón de .warmup y queda guardado entre reinicios. El bot puede pasarse del ritmo seguro de envío — toca «Restaurar límite» para volver al tope.",
        ),
      );
    } else if (porEnv) {
      subs.push(
        texto(
          "ℹ️ El tope diario está desactivado por `WARMUP=off` en el .env. El botón de este comando no puede restaurarlo: quita esa línea del .env y reinicia.",
        ),
      );
    }
    subs.push(
      texto(
        "> Las reacciones, borrados y ediciones no gastan cuota. Ajusta en el `.env`: `WARMUP_START_MSGS`, `WARMUP_MAX_MSGS`, `WARMUP_DAYS` o `WARMUP=off`.",
      ),
    );
    await enviarEstadoIntegrado(sock, ctx.chatId, subs, {
      cita: getVerifiedQuoted(),
      botones: [
        { id: "runtime", text: "⏱️ Runtime" },
        { id: "health", text: "🛡️ Salud" },
        { id: "ping", text: "⚡ Ping" },
        ...(porBoton
          ? [{ id: "warmup on", text: "🌡️ Restaurar límite" }]
          : porEnv
            ? []
            : [{ id: "warmup off", text: "🌡️ Quitar límite" }]),
      ],
    });
    return null;
  },
};
