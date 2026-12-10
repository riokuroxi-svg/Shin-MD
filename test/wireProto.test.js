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
import { Escritor, Lector, codificarVarint } from "../src/lib/wireProto.js";
import { envolver, desenvolver } from "../src/lib/stickerSonido.js";

test("los campos fixed32/fixed64 conservan su clave al copiarse", () => {
  const fijos = Uint8Array.from([0x0d, 1, 2, 3, 4, 0x11, 1, 2, 3, 4, 5, 6, 7, 8]);
  const copia = new Escritor();
  for (const c of new Lector(fijos).campos()) copia.copiarCampos(c.crudo);
  assert.deepEqual(copia.terminar(), fijos);
});

test("el ida y vuelta del sticker conserva campos fijos desconocidos", () => {
  const fijos = Uint8Array.from([0x0d, 1, 2, 3, 4, 0x11, 1, 2, 3, 4, 5, 6, 7, 8]);
  const mensaje = new Escritor().copiarCampos(fijos).bytes(26, new Escritor().varint(7, 512).terminar()).terminar();
  assert.deepEqual(desenvolver(envolver(mensaje, Uint8Array.of(1))), mensaje);
});

test("uint64 máximo es válido y los varints desbordados se rechazan", () => {
  assert.equal(new Lector(codificarVarint(0xffffffffffffffffn)).varint(), 0xffffffffffffffffn);
  assert.throws(() => codificarVarint(1n << 64n), RangeError);
  assert.throws(() => new Lector(Uint8Array.from([...Array(9).fill(255), 2])).varint(), RangeError);
});
