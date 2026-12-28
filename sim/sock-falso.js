/**
 * Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
 * Socket falso estilo Baileys para SIMULAR el comportamiento de Kanshi sin
 * WhatsApp real. Registra TODO lo que Kanshi intenta hacer y puede inyectar
 * fallos para probar la robustez:
 *   · caer() / levantar()  → simula la caída y reconexión del socket
 *   · setLatencia(ms)      → simula red lenta
 *   · falloDeleteCada N    → fallos intermitentes de borrado
 *   · nombre               → para simular varios sockets (sub-bots)
 * Copyright (C) 2026 riokuroxi-svg
 * SPDX-License-Identifier: AGPL-3.0-only
 * Parte de Shin-MD. Mantener este header es obligatorio por AGPL.
 */

export function crearSockFalso(opts = {}) {
  const nombre = opts.nombre || "principal";
  const registro = {
    nombre,
    enviados: [],      // mensajes de texto enviados (¡Kanshi jamás debe usarlo con usuarios!)
    borrados: [],      // { chatId, key }
    expulsados: [],    // { chatId, gente }
    llamadas: 0,
    fallosInyectados: 0,
    llamadasCaido: 0,  // llamadas recibidas con el socket caído
  };
  const falloProgramado = opts.falloDeleteCada || 0;  // inyecta fallo cada N borrados
  let contadorDeletes = 0;
  let caido = false;
  let latenciaMs = 0;

  function prepararLlamada() {
    registro.llamadas++;
    if (caido) {
      registro.llamadasCaido++;
      throw new Error("Connection Closed: el socket está caído (simulado)");
    }
  }

  async function sendMessage(chatId, content, opciones) {
    prepararLlamada();
    if (latenciaMs) await new Promise(r => setTimeout(r, latenciaMs));
    if (content && content.delete) {
      contadorDeletes++;
      if (falloProgramado && contadorDeletes % falloProgramado === 0) {
        registro.fallosInyectados++;
        throw new Error("fallo inyectado: sin permiso de admin (simulado)");
      }
      registro.borrados.push({ chatId, key: content.delete });
      return { status: "ok" };
    }
    registro.enviados.push({ chatId, content, opciones });
    return { status: "ok" };
  }

  async function groupParticipantsUpdate(chatId, participantes, accion) {
    prepararLlamada();
    if (latenciaMs) await new Promise(r => setTimeout(r, latenciaMs));
    if (accion === "remove") registro.expulsados.push({ chatId, gente: participantes });
    return { status: "ok" };
  }

  function caer() { caido = true; }
  function levantar() { caido = false; }
  function setLatencia(ms) { latenciaMs = ms; }

  function resumen() {
    return {
      nombre,
      caido,
      mensajesEnviadosAUsuarios: registro.enviados.length,
      mensajesBorrados: registro.borrados.length,
      expulsiones: registro.expulsados.length,
      llamadasTotales: registro.llamadas,
      llamadasConSocketCaido: registro.llamadasCaido,
      fallosInyectados: registro.fallosInyectados,
    };
  }

  return { sendMessage, groupParticipantsUpdate, registro, resumen,
           caer, levantar, setLatencia, estaCaido: () => caido, nombre };
}
