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
//  patchStickerSonido.test.js — Que el parche no rompa nada de lo que ya va
//
//  El proto de prueba imita la interfaz de protobufjs (create/encode/decode
//  y un Writer con uint32/bytes/finish), que es todo lo que el parche usa.
//  La prueba que más importa es la 3: un mensaje normal tiene que salir
//  BYTE A BYTE igual que antes de instalar el parche.
// ═══════════════════════════════════════════════════════════════════

import test from "node:test";
import assert from "node:assert/strict";

import { Escritor, Lector, codificarVarint, primerCampo } from "../src/lib/wireProto.js";
import { extraerAudio } from "../src/lib/stickerSonido.js";
import {
  instalar,
  desinstalar,
  estaInstalado,
  prepararEnvio,
  pareceStickerSinSonido,
  MARCA,
} from "../src/lib/patchStickerSonido.js";

// ─── proto falso con la interfaz de protobufjs ──────────────────────

class FalsoWriter {
  #t = [];
  static create() {
    return new FalsoWriter();
  }
  uint32(n) {
    this.#t.push(codificarVarint(n));
    return this;
  }
  bytes(b) {
    this.#t.push(codificarVarint(b.length), b);
    return this;
  }
  finish() {
    let n = 0;
    for (const p of this.#t) n += p.length;
    const out = new Uint8Array(n);
    let i = 0;
    for (const p of this.#t) {
      out.set(p, i);
      i += p.length;
    }
    return out;
  }
}

function fakeProto() {
  const StickerMessage = {
    create: (o) => o,
    encode(m) {
      const w = FalsoWriter.create();
      if (m.mimetype) w.uint32((5 << 3) | 2).bytes(new TextEncoder().encode(m.mimetype));
      if (m.width) w.uint32((7 << 3) | 0).uint32(m.width);
      if (m.isAnimated) w.uint32((13 << 3) | 0).uint32(1);
      return w;
    },
  };

  const Message = {
    create: (o) => o,
    encode(mensaje, writer) {
      const w = writer || FalsoWriter.create();
      if (mensaje?.stickerMessage) {
        w.uint32((26 << 3) | 2).bytes(StickerMessage.encode(mensaje.stickerMessage).finish());
      }
      if (mensaje?.conversation) {
        w.uint32((1 << 3) | 2).bytes(new TextEncoder().encode(mensaje.conversation));
      }
      return w;
    },
    // Igual que rc14: sólo entiende el campo 26.
    decode(bytes) {
      const out = {};
      for (const c of new Lector(bytes).campos()) {
        if (c.campo !== 26) continue;
        for (const s of new Lector(c.valor).campos()) {
          if (s.campo === 5) out.stickerMessage = { mimetype: new TextDecoder().decode(s.valor) };
          if (s.campo === 7) (out.stickerMessage ||= {}).width = Number(s.valor);
        }
      }
      return out;
    },
  };

  // En WAProto real, StickerMessage cuelga de Message. Se replica eso.
  Message.StickerMessage = StickerMessage;
  return { Message, StickerMessage };
}

const audioFalso = () => new Escritor().bytes(2, new TextEncoder().encode("audio/ogg; codecs=opus")).varint(5, 5).terminar();

// ─── el parche no debe cambiar lo que ya funciona ───────────────────

test("un mensaje normal sale byte a byte igual que sin el parche", () => {
  const proto = fakeProto();
  const mensaje = { stickerMessage: { mimetype: "image/webp", width: 512 } };

  const antes = proto.Message.encode(mensaje).finish();
  instalar(proto);
  const despues = proto.Message.encode(mensaje).finish();

  assert.deepEqual(Array.from(despues), Array.from(antes), "sin marca, el envío no puede cambiar");
  desinstalar();
});

test("un mensaje de texto también queda intacto", () => {
  const proto = fakeProto();
  const mensaje = { conversation: "hola" };
  const antes = proto.Message.encode(mensaje).finish();
  instalar(proto);
  const despues = proto.Message.encode(mensaje).finish();
  assert.deepEqual(Array.from(despues), Array.from(antes));
  desinstalar();
});

test("un sticker normal que llega se decodifica igual que siempre", () => {
  const proto = fakeProto();
  const bytes = proto.Message.encode({ stickerMessage: { mimetype: "image/webp" } }).finish();
  const antes = proto.Message.decode(bytes);
  instalar(proto);
  const despues = proto.Message.decode(bytes);
  assert.deepEqual(despues, antes);
  desinstalar();
});

// ─── lo nuevo sí funciona ───────────────────────────────────────────

test("enviar con sonido: el mensaje sale con el campo 134", () => {
  const proto = fakeProto();
  instalar(proto);
  // Tal cual lo hace Baileys: primero arma el Message, luego se marca.
  const mensaje = prepararEnvio(
    { stickerMessage: { mimetype: "image/webp", width: 512 } },
    audioFalso(),
    { emoji: "🔊" },
  );
  const bytes = proto.Message.encode(mensaje).finish();

  assert.ok(primerCampo(bytes, 134), "tiene que aparecer el campo 134");
  assert.equal(primerCampo(bytes, 26), null, "el sticker ya no va en el primer nivel");
  desinstalar();
});

test("ida y vuelta: se envía con sonido y al recibirlo se ve el sticker y su audio", () => {
  const proto = fakeProto();
  instalar(proto);
  const audio = audioFalso();
  const mensaje = prepararEnvio(
    { stickerMessage: { mimetype: "image/webp", width: 320 } },
    audio,
    { emoji: "😀" },
  );

  // Lo que sale por el cable
  const bytes = proto.Message.encode(mensaje).finish();

  // Un rc14 sin parche vería un mensaje vacío. Con el parche, ve el sticker.
  const visto = proto.Message.decode(bytes);
  assert.equal(visto.stickerMessage?.mimetype, "image/webp");
  assert.equal(visto.stickerMessage?.width, 320);

  // Y el audio se puede sacar para guardarlo o reenviarlo.
  assert.deepEqual(Array.from(extraerAudio(bytes).audio), Array.from(audio));
  desinstalar();
});

test("la marca no se cuela en el protobuf de salida", () => {
  // Si [MARCA] terminara codificada, el mensaje llevaría basura.
  const proto = fakeProto();
  instalar(proto);
  const contenido = prepararEnvio({ stickerMessage: { mimetype: "image/webp" } }, audioFalso());
  const bytes = proto.Message.encode(contenido).finish();
  assert.equal(primerCampo(bytes, 0), null);
  // El objeto original no se muta: `delete` se hace sobre una copia.
  assert.ok(MARCA in contenido, "prepararEnvio no puede modificar el objeto que devolvió");
  desinstalar();
});

// ─── cuando algo va mal, el bot sigue funcionando ───────────────────

test("si la marca trae basura, se manda el sticker normal en vez de romper", () => {
  const proto = fakeProto();
  instalar(proto);
  // Caso realista: alguien llama a prepararEnvio pero el mensaje final no
  // lleva stickerMessage (una edición, un reenvío…).
  const roto = { [MARCA]: { audio: audioFalso() } };
  const bytes = proto.Message.encode(roto).finish();
  assert.ok(bytes instanceof Uint8Array, "no debe lanzar");
  desinstalar();
});

test("instalar dos veces no encadena el parche", () => {
  const proto = fakeProto();
  const originalDecode = proto.Message.decode;
  assert.equal(instalar(proto), true);
  const trasPrimera = proto.Message.decode;
  assert.equal(instalar(proto), true);
  assert.equal(proto.Message.decode, trasPrimera, "no puede envolverse a sí mismo");
  desinstalar();
  assert.equal(proto.Message.decode, originalDecode, "desinstalar devuelve la función de antes");
});

test("estaInstalado dice la verdad, y desinstalar es reversible", () => {
  const proto = fakeProto();
  assert.equal(estaInstalado(), false);
  instalar(proto);
  assert.equal(estaInstalado(), true);
  desinstalar();
  assert.equal(estaInstalado(), false);
  assert.equal(desinstalar(), false, "desinstalar dos veces no falla");
});

test("con un proto incompleto no se instala y no se lanza", () => {
  assert.equal(instalar(null), false);
  assert.equal(instalar({}), false);
  assert.equal(instalar({ Message: { decode: () => ({}) } }), false);
  assert.equal(estaInstalado(), false);
});

test("prepararEnvio se queja si falta el sticker o el audio", () => {
  assert.throws(() => prepararEnvio({}, audioFalso()), TypeError);
  assert.throws(() => prepararEnvio(null, audioFalso()), TypeError);
  assert.throws(() => prepararEnvio({ stickerMessage: {} }, null), TypeError);
  assert.throws(() => prepararEnvio({ stickerMessage: {} }, new Uint8Array(0)), TypeError);
});

test("pareceStickerSinSonido detecta el caso de audio perdido", () => {
  assert.equal(pareceStickerSinSonido({ stickerMessage: { isAnimated: false } }), true);
  assert.equal(pareceStickerSinSonido({ stickerMessage: { isAnimated: true } }), false);
  assert.equal(pareceStickerSinSonido({ conversation: "hola" }), false);
  assert.equal(pareceStickerSinSonido(null), false);
});
