/**
 * Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
 * Copyright (C) 2026 riokuroxi-svg
 * SPDX-License-Identifier: AGPL-3.0-only
 *
 * Este archivo está protegido. El uso de IA, traducción, refactorización o
 * reescritura de código NO exime de las obligaciones de la licencia AGPL-3.0.
 * Ver archivo NOTICE para más detalles.
 */
// ═══════════════════════════════════════════════════════════════════
//  avisos-baileys.test.js — el auditor de avisos tiene que saber
//  distinguir una versión parcheada de una vulnerable.
//
//  Un verificador que siempre dice "verde" es peor que no tener
//  verificador: da permiso para publicar. Aquí se comprueba contra
//  versiones reales del lockfile (rc14, 7.0.2, 7.1.1) y contra la
//  precedencia de prerelease, que es justo donde `npm audit` se pierde.
// ═══════════════════════════════════════════════════════════════════

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { auditar, comparar } from "../security/avisos-baileys.mjs";

/** Repo de mentira con el lockfile mínimo que lee el auditor. */
function repoCon(versiones) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "shin-avisos-"));
  const packages = {};
  for (const [paquete, version] of Object.entries(versiones)) {
    packages[`node_modules/${paquete}`] = { version };
  }
  fs.writeFileSync(
    path.join(dir, "package-lock.json"),
    JSON.stringify({ lockfileVersion: 3, packages }, null, 2),
    "utf8",
  );
  return dir;
}

const abiertos = (informe) => informe.filas.filter((f) => f.estado === "ABIERTO").map((f) => f.id);

test("semver: el prerelease va antes que la versión final", () => {
  assert.equal(comparar("7.0.0-rc12", "7.0.0-rc14"), -1);
  assert.equal(comparar("7.0.0-rc14", "7.0.0"), -1);
  assert.equal(comparar("7.0.0", "7.0.1"), -1);
  assert.equal(comparar("7.0.1", "7.0.2"), -1);
  assert.equal(comparar("6.0.0", "6.0.1"), -1);
  assert.equal(comparar("7.2.2", "7.2.2"), 0);
  assert.equal(comparar("7.10.0", "7.9.0"), 1, "no se compara como texto");
});

  const deLa731 = [
    "GHSA-x2pr-g2wh-m7pq",
    "GHSA-pp2h-42hr-fw78",
    "GHSA-9xf3-r85r-v86j",
    "GHSA-mxpf-29q3-gxf6",
    "GHSA-7jgx-6q7c-cxq7",
    "GHSA-jh5r-fcvq-7393",
  ];

test("rc14 + libsignal 6.0.0: los trece avisos que sí le tocan están abiertos", () => {
  const dir = repoCon({ baileys: "7.0.0-rc14", libsignal: "6.0.0" });
  const informe = auditar(dir);
  const lista = abiertos(informe);

  for (const id of [
    "GHSA-xq6x-f65q-gm4j",
    "GHSA-mchp-4q3r-rw7m",
    "GHSA-mpch-h3qj-2v56",
    "GHSA-j837-5w38-8ccf",
    "GHSA-cwvh-p3gm-x27q",
    "GHSA-6v5f-rv4q-qmqr",
    "GHSA-26m9-5cgg-jg63",
    ...deLa731,
  ]) {
    assert.ok(lista.includes(id), `${id} debía salir abierto con rc14/6.0.0`);
  }
  // El de LID→PN se publicó contra 7.1.1–7.2.1: rc14 es anterior.
  assert.ok(!lista.includes("GHSA-gr39-hf76-ppfv"));
  assert.equal(lista.length, 13);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("7.0.2 + libsignal 6.0.1: los seis avisos que publicó la 7.3.1 sí le tocan", () => {
  // La 7.0.2 ya no tenía los avisos de 2026, pero sí los seis que se
  // publicaron con la 7.3.1 (todos afectan a <= 7.3.0). Es la versión con la
  // que arrancamos, así que esto no es un ejercicio: estuvo expuesta.
  const dir = repoCon({ baileys: "7.0.2", libsignal: "6.0.1" });
  assert.deepEqual(abiertos(auditar(dir)).sort(), [...deLa731].sort());
  fs.rmSync(dir, { recursive: true, force: true });
});

test("7.1.1 y 7.2.1: el aviso de LID→PN muerde y los seis de la 7.3.1 también", () => {
  const esperado = ["GHSA-gr39-hf76-ppfv", ...deLa731].sort();

  const dir = repoCon({ baileys: "7.1.1", libsignal: "7.0.0" });
  assert.deepEqual(abiertos(auditar(dir)).sort(), esperado);
  fs.rmSync(dir, { recursive: true, force: true });

  const dir2 = repoCon({ baileys: "7.2.1", libsignal: "7.0.1" });
  assert.deepEqual(abiertos(auditar(dir2)).sort(), esperado);
  fs.rmSync(dir2, { recursive: true, force: true });
});

test("7.3.1: no queda ninguno abierto", () => {
  const dir = repoCon({ baileys: "7.3.1", libsignal: "7.0.1" });
  assert.deepEqual(abiertos(auditar(dir)), []);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("el lockfile real del repositorio está limpio", () => {
  // Este es el que mira la suite: si alguien baja la versión, se ve aquí.
  const informe = auditar();
  assert.deepEqual(abiertos(informe), [], "hay avisos de seguridad abiertos en el lockfile");
  assert.ok(informe.versiones.baileys, "no se encontró baileys en el lockfile");
  assert.ok(informe.versiones.libsignal, "no se encontró libsignal en el lockfile");
});
