/**

· Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
· Copyright (C) 2026 riokuroxi-svg
· SPDX-License-Identifier: AGPL-3.0-only
·
· Este archivo está protegido. El uso de IA, traducción, refactorización o
· reescritura de código NO exime de las obligaciones de la licencia AGPL-3.0.
· Ver archivo NOTICE para más detalles.
  */

import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const correr = (script) => {
  try {
    return { salida: execFileSync("node", [script], { encoding: "utf8" }), ok: true };
  } catch (e) {
    return { salida: (e.stdout || "") + (e.stderr || ""), ok: false };
  }
};

test("ninguna escritura apunta a una columna que no existe", () => {
  const { salida, ok } = correr("scripts/auditar-db.mjs");
  assert.ok(ok, "el auditor de base de datos encontró problemas:\n" + salida);
  assert.match(salida, /Ninguna escritura apunta a una columna inexistente/);
});

test("todos los comandos cargan, no se pisan y hablan español", () => {
  const { salida } = correr("scripts/auditar-comandos.mjs");
  const m = salida.match(/Comandos revisados: (\d+) · cargan: (\d+)/);
  assert.ok(m && Number(m[1]) >= 217 && m[1] === m[2], "algún comando no carga:\n" + salida);
  assert.ok(!salida.includes("── no carga"), "hay comandos rotos:\n" + salida);
  assert.ok(!salida.includes("── nombre repetido"), "dos comandos con el mismo nombre: el segundo no se ejecuta\n" + salida);
  assert.ok(!salida.includes("── mensaje en inglés"), "quedan mensajes en inglés:\n" + salida);
  assert.ok(!salida.includes("── sin run/handler"), salida);
  assert.ok(!salida.includes("── envío sin await"), "un envío sin await se puede perder:\n" + salida);
});

test("las maquetas no tienen promesas olvidadas sin explicación", () => {
  const { salida } = correr("scripts/auditar-html.mjs");
  const m = salida.match(/SIN HACER: (\d+)/);
  const sinHacer = m ? Number(m[1]) : 0;
  assert.ok(sinHacer === 0, "hay promesas de las maquetas sin hacer ni justificar:\n" + salida);
});
