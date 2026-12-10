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
//  stickerSonido.test.js — Que el sticker suene sin perder nada
//
//  CLAVE DEL TEST: el «proto doble» de abajo imita a WAProto rc14 de
//  verdad — conoce un puñado de campos y DESCARTA lo que no conoce, que
//  es exactamente lo que hace el protobuf real. Si el ida y vuelta
//  funciona contra este doble, funciona contra el real.
// ═══════════════════════════════════════════════════════════════════

import test from "node:test";
import assert from "node:assert/strict";

import { Escritor, Lector, codificarVarint, tieneCampo, primerCampo, WIRE } from "../src/lib/wireProto.js";
import {
  envolver,
  desenvolver,
  esStickerConSonido,
  extraerAudio,
  esAndamioNecesario,
  describir,
  CAMPO_ENVOLTORIO,
  CAMPO_MENSAJE,
  CAMPO_AUDIO,
} from "../src/lib/stickerSonido.js";

// ─── utilidades de prueba ───────────────────────────────────────────

const b = (...n) => Uint8Array.from(n);
const igual = (a, c) => assert.deepEqual(Array.from(a), Array.from(c));

/**
 * Proto doble que imita a WAProto 7.0.0-rc14.
 * Conoce: Message { 26 stickerMessage }, StickerMessage { 5 mimetype, 7 width, 13 isAnimated }.
 * Todo lo demás lo tira, igual que el de verdad.
 */
function protoDoble() {
  const CAMPOS_MESSAGE = new Set([26]);
  const CAMPOS_STICKER = new Set([5, 7, 13]);

  function decodificarSticker(bytes) {
    const out = {};
    for (const c of new Lector(bytes).campos()) {
      if (!CAMPOS_STICKER.has(c.campo)) continue; // ← el descarte, igual que rc14
      if (c.campo === 5) out.mimetype = new TextDecoder().decode(c.valor);
      else if (c.campo === 7) out.width = Number(c.valor);
      else if (c.campo === 13) out.isAnimated = Boolean(c.valor);
    }
    return out;
  }

  return {
    Message: {
      decode(bytes) {
        const out = {};
        for (const c of new Lector(bytes).campos()) {
          if (!CAMPOS_MESSAGE.has(c.campo)) continue; // ← el campo 134 muere aquí
          if (c.campo === 26) out.stickerMessage = decodificarSticker(c.valor);
        }
        return out;
      },
    },
  };
}

function stickerDePrueba({ mimetype = "image/webp", width = 512, isAnimated = true } = {}) {
  return new Escritor()
    .bytes(5, new TextEncoder().encode(mimetype))
    .varint(7, width)
    .varint(13, isAnimated ? 1 : 0)
    .bytes(14, b(1, 2, 3, 4)) // un campo que el doble no conoce: no debe romper nada
    .terminar();
}

function audioDePrueba(segundos = 5) {
  return new Escritor()
    .bytes(1, new TextEncoder().encode("https://mmg.whatsapp.net/a"))
    .bytes(2, new TextEncoder().encode("audio/ogg; codecs=opus"))
    .varint(5, segundos)
    .terminar();
}

function mensajeDePrueba(sticker = stickerDePrueba()) {
  return new Escritor().bytes(26, sticker).terminar();
}

// ─── wireProto: lo básico tiene que estar bien ──────────────────────

test("varint: los casos de siempre y los que se equivocan al escribir a mano", () => {
  igual(codificarVarint(0), b(0x00));
  igual(codificarVarint(1), b(0x01));
  igual(codificarVarint(127), b(0x7f));
  igual(codificarVarint(128), b(0x80, 0x01)); // el que rompe si se invierten los bytes
  igual(codificarVarint(300), b(0xac, 0x02));
  igual(codificarVarint(16383), b(0xff, 0x7f));
  igual(codificarVarint(16384), b(0x80, 0x80, 0x01));
  igual(codificarVarint(1n << 40n), b(0x80, 0x80, 0x80, 0x80, 0x80, 0x20));
});

test("varint: ida y vuelta con números grandes", () => {
  for (const n of [0, 1, 127, 128, 255, 4096, 1_000_000, Number.MAX_SAFE_INTEGER, 1n << 60n]) {
    const ida = codificarVarint(n);
    const vuelta = new Lector(ida).varint();
    assert.equal(vuelta, typeof n === "bigint" ? n : BigInt(n));
  }
});

test("escritor y lector: un mensaje anidado vuelve igual", () => {
  const dentro = new Escritor().varint(1, 7).bytes(2, b(9, 9)).terminar();
  const fuera = new Escritor().bytes(3, dentro).varint(4, 1).terminar();

  const campos = new Lector(fuera).campos();
  assert.equal(campos.length, 2);
  assert.equal(campos[0].campo, 3);
  igual(campos[0].valor, dentro);
  assert.equal(campos[1].campo, 4);
  assert.equal(campos[1].valor, 1n);
});

test("el lector rechaza lo que no es protobuf en vez de leer basura", () => {
  assert.throws(() => new Lector(b(0x00)).campos(), RangeError); // campo 0 no existe
  assert.throws(() => new Lector(b(0x12, 0x7f)).campos(), RangeError); // LEN más largo que el buffer
});

test("tieneCampo y primerCampo no revientan con datos malos", () => {
  assert.equal(tieneCampo(null, 134), false);
  assert.equal(tieneCampo(b(0xff), 134), false);
  assert.equal(primerCampo(b(0xff), 134), null);
});

// ─── el problema real ───────────────────────────────────────────────

test("rc14 pierde el sticker entero: así se rompe hoy", () => {
  const proto = protoDoble();
  const normal = mensajeDePrueba();
  const conSonido = envolver(normal, audioDePrueba());

  // El normal se ve bien…
  assert.equal(proto.Message.decode(normal).stickerMessage?.mimetype, "image/webp");
  // …y el que tiene sonido llega VACÍO. Esto es el fallo que se reporta.
  assert.deepEqual(proto.Message.decode(conSonido), {});
});

test("esStickerConSonido sólo dice que sí cuando de verdad lo es", () => {
  const normal = mensajeDePrueba();
  assert.equal(esStickerConSonido(normal), false);
  assert.equal(esStickerConSonido(envolver(normal, audioDePrueba())), true);
  assert.equal(esStickerConSonido(null), false);
  assert.equal(esStickerConSonido(b()), false);
});

test("desenvolver rescata el sticker: el bot ya sabe que le mandaron uno", () => {
  const proto = protoDoble();
  const conSonido = envolver(mensajeDePrueba(), audioDePrueba());

  const rescatado = proto.Message.decode(desenvolver(conSonido));
  assert.equal(rescatado.stickerMessage?.mimetype, "image/webp");
  assert.equal(rescatado.stickerMessage?.width, 512);
  assert.equal(rescatado.stickerMessage?.isAnimated, true);
});

test("desenvolver NO deja el audio donde el proto espera otra cosa", () => {
  // El campo 26 de StickerMessage en rc14 es `firstFrameSidecar`, no audio.
  // Si se colara, el cliente leería un Ogg como miniatura.
  const limpio = new Lector(primerCampo(desenvolver(envolver(mensajeDePrueba(), audioDePrueba())), 26)).campos();
  const numeros = limpio.map((c) => c.campo);
  assert.ok(!numeros.includes(CAMPO_AUDIO), `el audio no puede quedarse dentro: ${numeros}`);
  assert.ok(numeros.includes(5), "el mimetype del sticker debe seguir ahí");
  assert.ok(numeros.includes(14), "los campos que no conocemos viajan intactos");
});

test("desenvolver no toca un mensaje normal (no rompe nada de lo que ya funciona)", () => {
  const normal = mensajeDePrueba();
  igual(desenvolver(normal), normal);
});

test("el emoji del sticker se recupera y se conserva al enviar", () => {
  const conSonido = envolver(mensajeDePrueba(), audioDePrueba(), { emoji: "🎵" });
  const datos = extraerAudio(conSonido);
  assert.equal(datos.emoji, "🎵");
  assert.ok(datos.audio.length > 0);
});

test("el audio sale intacto: mismos bytes que entraron", () => {
  const audio = audioDePrueba(12);
  const datos = extraerAudio(envolver(mensajeDePrueba(), audio));
  igual(datos.audio, audio);
});

test("extraerAudio devuelve null si no hay audio, sin lanzar", () => {
  assert.equal(extraerAudio(mensajeDePrueba()), null);
  assert.equal(extraerAudio(null), null);
  assert.equal(extraerAudio(b(0x12, 0x00)), null);
});

test("envolver se queja si falta algo, en vez de mandar un mensaje roto", () => {
  assert.throws(() => envolver(null, audioDePrueba()), TypeError);
  assert.throws(() => envolver(mensajeDePrueba(), null), TypeError);
  assert.throws(() => envolver(new Escritor().bytes(1, b(1)).terminar(), audioDePrueba()), TypeError);
});

// ─── el andamio sabe cuándo ya no hace falta ────────────────────────

test("esAndamioNecesario: true con rc14, false con un proto que ya lo conoce", () => {
  const rc14 = protoDoble();
  assert.equal(esAndamioNecesario(rc14), true, "con rc14 hace falta el andamio");

  // Un proto hipotético que ya entiende el 134.
  const futuro = {
    Message: {
      decode: (bytes) => {
        const c = primerCampo(bytes, CAMPO_ENVOLTORIO);
        return c ? { soundStickerMessage: { mensaje: c } } : {};
      },
    },
  };
  assert.equal(esAndamioNecesario(futuro), false, "cuando WAProto lo traiga, se puede borrar");
});

test("describir da un resumen útil para el comando y para el log", () => {
  const r = describir(envolver(mensajeDePrueba(), audioDePrueba(7), { emoji: "🔊" }));
  assert.equal(r.tieneAudio, true);
  assert.equal(r.emoji, "🔊");
  assert.equal(r.mimetype, "audio/ogg; codecs=opus");
  assert.ok(r.bytesAudio > 0);
  assert.equal(describir(mensajeDePrueba()), null);
});

// ─── ida y vuelta completa, tal como ocurre en producción ───────────

test("ciclo completo: enviar → llegar → desenvolver → responder → reenviar", () => {
  const proto = protoDoble();
  const original = stickerDePrueba({ mimetype: "image/webp", width: 320, isAnimated: true });
  const audio = audioDePrueba(9);

  // 1. Sale con sonido.
  const enviado = envolver(new Escritor().bytes(26, original).terminar(), audio, { emoji: "😀" });

  // 2. El otro lado lo recibe. rc14 lo ve vacío…
  assert.deepEqual(proto.Message.decode(enviado), {});

  // 3. …pero Shin-MD lo desenvuelve ANTES de decodificar.
  const visto = proto.Message.decode(desenvolver(enviado));
  assert.equal(visto.stickerMessage.mimetype, "image/webp");
  assert.equal(visto.stickerMessage.width, 320);
  assert.equal(visto.stickerMessage.isAnimated, true);

  // 4. Guardar el sonido de ese sticker.
  const sacado = extraerAudio(enviado);
  igual(sacado.audio, audio);
  assert.equal(sacado.emoji, "😀");

  // 5. Y reenviarlo tal cual, con el mismo audio.
  const reenviado = envolver(new Escritor().bytes(26, original).terminar(), sacado.audio, { emoji: sacado.emoji });
  igual(extraerAudio(reenviado).audio, audio);
});
