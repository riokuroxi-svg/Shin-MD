/**
 * Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
 * La simulación completa de comportamiento como prueba permanente.
 * Copyright (C) 2026 riokuroxi-svg
 * SPDX-License-Identifier: AGPL-3.0-only
 * Parte de Shin-MD. Mantener este header es obligatorio por AGPL.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { simular } from "../sim/simular.js";

// Modelos en ambos layouts: Shin (../data/kanshi/modelos) o repo Kanshi (../../../models).
process.env.KANSHI_MODELOS = process.env.KANSHI_MODELOS
  || ["../data/kanshi/modelos", "../../../models"]
      .map((rel) => new URL(rel, import.meta.url).pathname)
      .find((p) => fs.existsSync(p))
  || new URL("../data/kanshi/modelos", import.meta.url).pathname;

test("simulación: un día de tráfico mixto se comporta apto", async () => {
  const r = await simular({ normales: 300, estafas: 10, spam: 6, adult: 3, repeticiones: 2 });
  assert.ok(r.ok, "aserciones fallidas: " + r.aserciones.filter(([, c]) => !c).map(([n]) => n).join("; "));
  assert.equal(r.sockRes.mensajesEnviadosAUsuarios, 0);
  assert.equal(r.resultados.normales.accionados, 0);
  r.kanshi.detener();
  fs.rmSync(r.raiz, { recursive: true, force: true });
});

test("simulación: soporta fallos de socket sin romperse ni hablar", async () => {
  const r = await simular({ normales: 100, estafas: 8, spam: 4, adult: 2, falloDeleteCada: 1 });
  assert.ok(r.ok, "falló con fallos inyectados: " + r.aserciones.filter(([, c]) => !c).map(([n]) => n).join("; "));
  assert.ok(r.sockRes.fallosInyectados >= 1, "los fallos inyectados debieron ocurrir");
  assert.equal(r.sockRes.mensajesEnviadosAUsuarios, 0);
  r.kanshi.detener();
  fs.rmSync(r.raiz, { recursive: true, force: true });
});
