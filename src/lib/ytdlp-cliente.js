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
//  ytdlp-cliente.js — Qué "player_client" de YouTube usa yt-dlp.
//
//  Por defecto NO se fuerza ninguno: desde IP de datacenter (VPS) los
//  clientes fijos (android, web, web_embedded) caen en el bloqueo
//  PO-token de YouTube y el cliente por defecto de yt-dlp es el que pasa
//  (probado en vivo el 2026-10-02). Si YouTube vuelve a cambiar, se puede
//  forzar una lista con YTDLP_PLAYER_CLIENTS=android,web en el .env.
// ═══════════════════════════════════════════════════════════════════

import fs from "node:fs";
import path from "node:path";

/**
 * Argumentos de yt-dlp para elegir cliente de YouTube.
 * @param {string} [cliente] lista de clientes ("android,web"), "default"
 *   o vacío. Sin valor se usa YTDLP_PLAYER_CLIENTS del entorno.
 * @returns {string[]} cookies si existen; añade --extractor-args cuando se fuerza cliente
 */
export function argsClienteYtdlp(cliente) {
  const elegido = String(cliente ?? process.env.YTDLP_PLAYER_CLIENTS ?? "").trim();
  const base = [];
  // Cookies centrales: si existe cookies.txt, todos los descargadores lo usan.
  try {
    const cookiesPath = path.join(process.cwd(), "cookies.txt");
    if (fs.existsSync(cookiesPath)) base.push("--cookies", cookiesPath, "--js-runtimes", "node");
  } catch {}
  if (!elegido || elegido === "default") return base;
  return [...base, "--extractor-args", `youtube:player_client=${elegido}`];
}

export default { argsClienteYtdlp };
