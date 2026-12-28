/**
 * Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
 * Kanshi 監視 — bitácora auditable de decisiones y acciones internas.
 * Copyright (C) 2026 riokuroxi-svg
 * SPDX-License-Identifier: AGPL-3.0-only
 * Parte de Shin-MD. Mantener este header es obligatorio por AGPL.
 *
 * JSONL con rotación por tamaño. La bitácora jamás tumba el bot: si el disco
 * falla, se cuenta el fallo y se sigue. Lectura TOLERANTE: una línea corrupta
 * no ciega el resto (se salta y se cuenta).
 */
import fs from "node:fs";

export function crearBitacora(archivo, maxMb = 5) {
  let fallosEscritura = 0;
  let lineasCorruptas = 0;

  function log(dominio, accion, objetivo, prob, route, razon, ejecutado, dryRun = false, resultado = "", extra = null) {
    const entrada = {
      ts: new Date().toISOString(),
      dominio, accion, objetivo: String(objetivo),
      prob: Math.round(Number(prob) * 10000) / 10000,
      route, route_reason: razon, ejecutado: !!ejecutado, dry_run: !!dryRun, resultado,
    };
    if (extra) entrada.extra = extra;
    try {
      fs.appendFileSync(archivo, JSON.stringify(entrada) + "\n");
      rotar();
    } catch { fallosEscritura++; /* la bitácora jamás tumba el bot */ }
    return entrada;
  }

  function rotar() {
    try {
      const st = fs.statSync(archivo);
      if (st.size > maxMb * 1e6) {
        const old = archivo.replace(/\.jsonl$/, ".1.jsonl");
        try { fs.unlinkSync(old); } catch { /* no existía */ }
        fs.renameSync(archivo, old);
      }
    } catch { /* nada */ }
  }

  /** Lectura tolerante: cada línea se parsea por separado; las rotas se saltan. */
  function ultimas(n = 20) {
    try {
      const lineas = fs.readFileSync(archivo, "utf8").trim().split("\n");
      const out = [];
      for (const l of lineas.slice(-Math.max(n, 1) * 3)) {  // margen por si hay corruptas
        if (!l) continue;
        try { out.push(JSON.parse(l)); } catch { lineasCorruptas++; }
      }
      return out.slice(-n);
    } catch { return []; }
  }

  function estadisticas() {
    let tamanoBytes = 0;
    try { tamanoBytes = fs.statSync(archivo).size; } catch { /* no existe */ }
    return { tamanoBytes, fallosEscritura, lineasCorruptas };
  }

  return { log, ultimas, estadisticas, get archivo() { return archivo; } };
}
