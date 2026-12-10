/**

· Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
· Copyright (C) 2026 riokuroxi-svg
· SPDX-License-Identifier: AGPL-3.0-only
·
· Este archivo está protegido. El uso de IA, traducción, refactorización o
· reescritura de código NO exime de las obligaciones de la licencia AGPL-3.0.
· Ver archivo NOTICE para más detalles.
  */
import test, { afterEach } from "node:test";
import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { proto } from "baileys";
import { enviar, sacarSonido } from "../cmds/stickers/stiksound.js";
import { instalar, desinstalar, prepararEnvio, recogerAudio, vaciarBuzon } from "../src/lib/patchStickerSonido.js";
import { esStickerConSonido, extraerAudio, desenvolver } from "../src/lib/stickerSonido.js";

const huella = Buffer.alloc(32, 7);
const sticker = {
  url: "https://mmg.whatsapp.net/sticker", directPath: "/sticker",
  fileSha256: huella, fileEncSha256: Buffer.alloc(32, 8), mediaKey: Buffer.alloc(32, 9),
  mimetype: "image/webp", width: 512, height: 512, fileLength: 1024,
};
const audio = {
  url: "https://mmg.whatsapp.net/audio", directPath: "/audio",
  mediaKey: Buffer.alloc(32, 10), fileSha256: Buffer.alloc(32, 11),
  mimetype: "audio/ogg; codecs=opus", seconds: 3,
};
const bytesAudio = () => proto.Message.AudioMessage.encode(audio).finish();
afterEach(() => { desinstalar(); vaciarBuzon(); });

function contexto() {
  const enviados = [], relays = [];
  return {
    enviados, relays,
    msg: {
      chatId: "1203630@g.us", quoted: { id: "CITA", msg: { fileSha256: huella } },
      full: { key: { id: "COMANDO", remoteJid: "1203630@g.us", participant: "123@s.whatsapp.net" }, message: { conversation: ".sks" } },
      react: async () => {}, reply: async (texto) => texto,
    },
    sock: {
      user: { id: "123@s.whatsapp.net" }, waUploadToServer: async () => {},
      sendMessage: async (...args) => enviados.push(args),
      relayMessage: async (...args) => relays.push(args),
    },
  };
}

test("el proto real mantiene mensajes normales byte por byte", () => {
  const mensaje = proto.Message.create({ stickerMessage: sticker });
  const antes = proto.Message.encode(mensaje).finish();
  assert.equal(instalar(proto), true);
  assert.deepEqual(proto.Message.encode(mensaje).finish(), antes);
  assert.deepEqual(proto.Message.decode(antes).stickerMessage.fileSha256, huella);
});

test("el proto real recupera audio por huella aunque la URL aparezca primero", () => {
  instalar(proto);
  const mensaje = prepararEnvio(proto.Message.create({ stickerMessage: sticker }), bytesAudio());
  const crudo = proto.Message.encode(mensaje).finish();
  assert.ok(esStickerConSonido(crudo));
  const leido = proto.Message.decode(crudo);
  assert.equal(leido.stickerMessage.width, 512);
  assert.deepEqual(Buffer.from(recogerAudio(huella.toString("hex")).audio), bytesAudio());
});

test("la subida del sticker y el audio precede al relay y conserva referencias y cita", async () => {
  instalar(proto);
  const c = contexto(), subidas = [];
  await enviar({ ...c, sticker: { buffer: Buffer.from("WEBP"), animado: false }, preparado: { buffer: Buffer.from("OggS"), segundos: 3 }, sonido: { nombre: "sonido" } }, {
    prepararMedio: async (contenido, opciones) => {
      assert.equal(opciones.upload, c.sock.waUploadToServer);
      subidas.push(contenido);
      return contenido.audio ? { audioMessage: { ...audio } } : { stickerMessage: { ...sticker } };
    },
  });
  assert.equal(subidas.length, 2);
  assert.ok(subidas[0].audio); assert.ok(subidas[1].sticker);
  assert.equal(c.relays.length, 1);
  const crudo = proto.Message.encode(c.relays[0][1]).finish();
  assert.ok(esStickerConSonido(crudo));
  const normal = proto.Message.decode(desenvolver(crudo));
  assert.equal(normal.stickerMessage.directPath, "/sticker");
  assert.deepEqual(Buffer.from(normal.stickerMessage.mediaKey), sticker.mediaKey);
  assert.equal(normal.stickerMessage.contextInfo.stanzaId, "COMANDO");
  assert.equal(proto.Message.AudioMessage.decode(extraerAudio(crudo).audio).directPath, "/audio");
});

test("sacar sonido descarga y descifra el medio: no envía el protobuf como audio", async () => {
  instalar(proto);
  proto.Message.decode(proto.Message.encode(prepararEnvio({ stickerMessage: sticker }, bytesAudio())).finish());
  const c = contexto(), ogg = Buffer.from("OggS-audio-descifrado");
  await sacarSonido(c, {
    descargarMedio: async (referencia, tipo) => {
      assert.equal(tipo, "audio"); assert.equal(referencia.directPath, "/audio");
      assert.deepEqual(referencia.mediaKey, audio.mediaKey);
      return Readable.from([ogg]);
    },
  });
  assert.equal(c.enviados.length, 1);
  assert.deepEqual(c.enviados[0][1].audio, ogg);
  assert.notDeepEqual(c.enviados[0][1].audio, bytesAudio());
});

test("el contexto exterior sobrevive al desenvolverse", () => {
  instalar(proto);
  const mensaje = prepararEnvio({ stickerMessage: sticker, messageContextInfo: { messageSecret: Buffer.alloc(32, 4) } }, bytesAudio());
  const leido = proto.Message.decode(proto.Message.encode(mensaje).finish());
  assert.deepEqual(Buffer.from(leido.messageContextInfo.messageSecret), Buffer.alloc(32, 4));
});
