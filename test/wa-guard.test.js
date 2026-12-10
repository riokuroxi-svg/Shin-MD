/**

· Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
· Copyright (C) 2026 riokuroxi-svg
· SPDX-License-Identifier: AGPL-3.0-only
·
· Este archivo está protegido. El uso de IA, traducción, refactorización o
· reescritura de código NO exime de las obligaciones de la licencia AGPL-3.0.
· Ver archivo NOTICE para más detalles.
  */
// ═══════════════════════════════════════════════════════════════════════════
//  wa-guard.test.js — El guardián de compatibilidad hace lo que promete:
//  degrada lo que los clientes viejos no pintan, repara los interactivos
//  y deja intacto lo normal.
// ═══════════════════════════════════════════════════════════════════════════

import { test } from "node:test";
import assert from "node:assert/strict";

import {
  normalizarContenido,
  tiposRiesgososEn,
  textoDeRescate,
  repararInteractivo,
  asegurarContexto,
  instalarGuardia,
  estadoGuardia,
} from "#lib/wa-guard";

test("degrada un tipo riesgoso a texto con el contenido de rescate", () => {
  const contenido = { eventMessage: { name: "Cena", description: "A las 8", startTime: 1765400000 } };
  const { content, degradado } = normalizarContenido(contenido);
  assert.equal(degradado, "eventMessage");
  assert.equal(typeof content.text, "string");
  assert.match(content.text, /Cena/);
  assert.equal(content.eventMessage, undefined);
});

test("los tipos permitidos a mano NO se degradan", () => {
  const contenido = { eventMessage: { name: "Cena" } };
  const { content, degradado } = normalizarContenido(contenido, { permitidos: new Set(["eventMessage"]) });
  assert.equal(degradado, null);
  assert.deepEqual(content, contenido);
});

test("un mensaje normal sale idéntico (copia, no mutación)", () => {
  const original = { conversation: "hola" };
  const { content, degradado } = normalizarContenido(original);
  assert.equal(degradado, null);
  assert.deepEqual(content, original);
  assert.notEqual(content, original, "debe ser copia: el llamador no debe ver mutaciones");
});

test("WA_SAFE_MODE=0 desactiva el guardián", () => {
  const anterior = process.env.WA_SAFE_MODE;
  process.env.WA_SAFE_MODE = "0";
  try {
    const contenido = { albumMessage: { messages: [] } };
    const { content, degradado } = normalizarContenido(contenido);
    assert.equal(degradado, null);
    assert.equal(content, contenido);
  } finally {
    if (anterior === undefined) delete process.env.WA_SAFE_MODE;
    else process.env.WA_SAFE_MODE = anterior;
  }
});

test("tiposRiesgososEn detecta envoltorios viewOnce/ephemeral", () => {
  const contenido = { viewOnceMessage: { message: { buttonsMessage: { contentText: "x" } } } };
  assert.deepEqual(tiposRiesgososEn(contenido), ["buttonsMessage"]);
  assert.match(textoDeRescate(contenido), /x/);
});

test("repararInteractivo completa messageVersion y quita cabeceras vacías", () => {
  const reparado = repararInteractivo({
    nativeFlowMessage: { buttons: [{ name: "cta_url", buttonParamsJson: '{"display_text":"Ir"}' }, { name: "roto" }] },
    header: { hasMediaAttachment: true },
  });
  assert.equal(reparado.nativeFlowMessage.messageVersion, 1);
  assert.equal(reparado.header.hasMediaAttachment, false, "sin media declarada no debe mentir");
  assert.equal(reparado.nativeFlowMessage.buttons.length, 2, "el botón con nombre se conserva");
  assert.equal(reparado.nativeFlowMessage.buttons[1].buttonParamsJson, "{}", "sin params se completa");
  assert.equal(repararInteractivo({ nativeFlowMessage: { buttons: [{ buttonParamsJson: "{}" }] } }).nativeFlowMessage.buttons.length, 0, "sin name queda fuera");
});

test("asegurarContexto añade messageSecret a interactivos y encuestas", () => {
  const msg = asegurarContexto({ interactiveMessage: {} });
  assert.ok(msg.messageContextInfo?.messageSecret instanceof Uint8Array);
  assert.equal(asegurarContexto({ conversation: "x" }).messageContextInfo, undefined);
});

test("instalarGuardia es idempotente y normaliza antes de enviar", async () => {
  const llamadas = [];
  const sock = {
    sendMessage: async (jid, content) => {
      llamadas.push({ jid, content });
      return { key: { id: "1" } };
    },
  };
  const primero = instalarGuardia(sock);
  assert.equal(primero, sock);
  assert.equal(instalarGuardia(sock), sock, "segunda llamada no debe reenvolver");

  await sock.sendMessage("x@s.whatsapp.net", { albumMessage: { messages: [] } });
  assert.equal(llamadas.length, 1);
  assert.equal(typeof llamadas[0].content.text, "string", "el album debe salir como texto");
  assert.equal(llamadas[0].content.albumMessage, undefined);
});

test("estadoGuardia refleja lo degradado", () => {
  const antes = estadoGuardia().degradados.eventMessage || 0;
  normalizarContenido({ eventMessage: { name: "x" } });
  assert.ok((estadoGuardia().degradados.eventMessage || 0) > antes);
  assert.equal(typeof estadoGuardia().modoSeguro, "boolean");
});
