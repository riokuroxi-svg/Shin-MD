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

test("rc14 + libsignal 6.0.0: los siete avisos que sí le tocan están abiertos", () => {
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
  ]) {
    assert.ok(lista.includes(id), `${id} debía salir abierto con rc14/6.0.0`);
  }
  // El de LID→PN se publicó contra 7.1.1–7.2.1: rc14 es anterior.
  assert.ok(!lista.includes("GHSA-gr39-hf76-ppfv"));
  assert.equal(lista.length, 7);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("7.0.2 + libsignal 6.0.1: no queda ningún aviso abierto", () => {
  const dir = repoCon({ baileys: "7.0.2", libsignal: "6.0.1" });
  const informe = auditar(dir);
  assert.deepEqual(abiertos(informe), []);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("7.1.1 + libsignal 7.0.0: el aviso nuevo sí muerde hasta 7.2.1", () => {
  const dir = repoCon({ baileys: "7.1.1", libsignal: "7.0.0" });
  assert.deepEqual(abiertos(auditar(dir)), ["GHSA-gr39-hf76-ppfv"]);

  fs.rmSync(dir, { recursive: true, force: true });
  const dir2 = repoCon({ baileys: "7.2.1", libsignal: "7.0.1" });
  assert.deepEqual(abiertos(auditar(dir2)), ["GHSA-gr39-hf76-ppfv"]);
  fs.rmSync(dir2, { recursive: true, force: true });
});

test("el lockfile real del repositorio está limpio", () => {
  // Este es el que mira la suite: si alguien baja la versión, se ve aquí.
  const informe = auditar();
  assert.deepEqual(abiertos(informe), [], "hay avisos de seguridad abiertos en el lockfile");
  assert.ok(informe.versiones.baileys, "no se encontró baileys en el lockfile");
  assert.ok(informe.versiones.libsignal, "no se encontró libsignal en el lockfile");
});
