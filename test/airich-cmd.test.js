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
//  airich-cmd.test.js — La sonda `.airich` (experimento aislado)
//
//  Comprueba que el comando arma una tarjeta `richResponseMessage`
//  (tabla + código) que sobrevive al proto oficial y se manda por
//  relay con su nodo biz. No se toca el menú por defecto.
// ═══════════════════════════════════════════════════════════════════

import { test } from "node:test";
import assert from "node:assert/strict";
import { proto } from "baileys";
import airichCmd from "../cmds/utils/airich.js";
import { SUB } from "../src/lib/menu-kit/rich.js";

function viaje(mensaje) {
  return proto.Message.decode(proto.Message.encode(proto.Message.fromObject(mensaje)).finish());
}

test("comando .airich: manda la tarjeta rica con tabla y código por relay", async () => {
  const enviados = [];
  const sock = {
    user: { id: "5210000000000:1@s.whatsapp.net" },
    relayMessage: async (jid, message, opts) => {
      enviados.push({ jid, message, opts });
    },
    sendMessage: async (jid, payload) => {
      enviados.push({ jid, message: payload, opts: null });
      return { key: { id: "RESPALDO-1" } };
    },
  };

  const resp = await airichCmd.handler(sock, {
    chatId: "5219999999999@s.whatsapp.net",
    usedPrefix: ".",
  });
  assert.equal(resp, null, "el handler ya mandó la tarjeta");
  assert.equal(enviados.length, 1);

  assert.equal(enviados[0].jid, "5219999999999@s.whatsapp.net");

  const dec = viaje(enviados[0].message);
  const rich = dec.botForwardedMessage?.message?.richResponseMessage;
  assert.ok(rich, "debe traer richResponseMessage (campo 97 del proto)");
  const tipos = (rich.submessages || []).map((s) => s.messageType);
  assert.ok(tipos.includes(SUB.TABLA), "incluye el submensaje de tabla");
  assert.ok(tipos.includes(SUB.CODIGO), "incluye el submensaje de código");
  const tablaMsg = rich.submessages.find((s) => s.messageType === SUB.TABLA);
  assert.equal(tablaMsg.tableMetadata.title, "Tabla");
  assert.ok(tablaMsg.tableMetadata.rows.length >= 4, "las 4 filas de la verificación");
});
