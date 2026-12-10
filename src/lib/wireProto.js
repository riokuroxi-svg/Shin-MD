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
//  wireProto.js — Leer y escribir protobuf a mano, sin dependencias
//
//  EL PROBLEMA
//
//  El protobuf de WhatsApp (WAProto) se genera automáticamente desde las
//  definiciones de WhatsApp Web. Cuando WhatsApp añade un campo nuevo, ese
//  campo NO EXISTE en la versión de WAProto que tenemos instalada, y pasa
//  algo peor que un error: `decode` lo descarta en silencio y el mensaje
//  llega vacío. Es lo que ocurre hoy con los stickers con sonido.
//
//  LA SOLUCIÓN
//
//  Protobuf en el cable es sorprendentemente simple: cada campo es
//  `clave` (número de campo << 3 | tipo) seguido de su valor. Si sabemos
//  el número de campo, no necesitamos la definición para nada.
//
//  Este módulo hace sólo eso: leer los campos de un buffer y construir
//  buffers nuevos. No sabe nada de stickers, ni de audio, ni de WhatsApp.
//  Es la pieza que sobrevive aunque WAProto cambie.
//
//  POR QUÉ NO USAR protobufjs PARA ESTO
//
//  Porque protobufjs necesita una definición y la definición es justo lo
//  que falta. Escribir el campo a mano es más corto que esperar a que
//  regeneren WAProto.
// ═══════════════════════════════════════════════════════════════════

/** Tipos de campo en el cable (los tres que usa WhatsApp). */
export const WIRE = Object.freeze({
  VARINT: 0, // enteros (bool, uint32, int64…)
  LEN: 2, // bytes y strings (y mensajes anidados)
  I32: 5, // 4 bytes fijos
  I64: 1, // 8 bytes fijos
});

const MAX_VARINT_BYTES = 10;

/**
 * Convierte un número (o BigInt) a bytes varint, en orden correcto.
 *
 * El detalle que se equivoca casi todo el mundo al escribir esto por
 * primera vez: los bytes salen del grupo MENOS significativo al más
 * significativo, y cada byte lleva el continuador en el bit alto si hay
 * más. Equivocarse aquí produce un buffer que parece válido pero que
 * ningún protobuf puede leer.
 */
export function codificarVarint(valor) {
  let x = typeof valor === "bigint" ? valor : BigInt(valor);
  if (x > 0xffffffffffffffffn) throw new RangeError("varint fuera de uint64");
  if (x < 0n) throw new RangeError("varint negativo: protobuf usa zigzag y esto no lo implementa");
  const out = [];
  let vueltas = 0;
  while (x > 0x7fn) {
    if (++vueltas > MAX_VARINT_BYTES) throw new RangeError("varint demasiado largo");
    out.push(Number((x & 0x7fn) | 0x80n));
    x >>= 7n;
  }
  out.push(Number(x));
  return Uint8Array.from(out);
}

/** Escritor incremental de mensajes protobuf. */
export class Escritor {
  #trozos = [];

  /** Campo entero (varint). */
  varint(campo, valor) {
    this.#trozos.push(codificarVarint((campo << 3) | WIRE.VARINT));
    this.#trozos.push(codificarVarint(valor));
    return this;
  }

  /** Campo de bytes o mensaje anidado (LEN). */
  bytes(campo, datos) {
    const b = datos instanceof Uint8Array ? datos : new Uint8Array(datos);
    this.#trozos.push(codificarVarint((campo << 3) | WIRE.LEN));
    this.#trozos.push(codificarVarint(b.length));
    this.#trozos.push(b);
    return this;
  }

  /**
   * Copia los campos de un mensaje ya codificado tal cual, sin entenderlos.
   *
   * Es la pieza que hace esto a prueba de futuro: no hace falta saber qué
   * campos tiene un StickerMessage para reenviarlos intactos.
   */
  copiarCampos(datos) {
    this.#trozos.push(datos instanceof Uint8Array ? datos : new Uint8Array(datos));
    return this;
  }

  /** Ensambla el resultado. */
  terminar() {
    let total = 0;
    for (const t of this.#trozos) total += t.length;
    const out = new Uint8Array(total);
    let pos = 0;
    for (const t of this.#trozos) {
      out.set(t, pos);
      pos += t.length;
    }
    return out;
  }
}

/** Lector de mensajes protobuf que no necesita definición. */
export class Lector {
  #b;
  #i = 0;

  constructor(bytes) {
    this.#b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  }

  get posicion() {
    return this.#i;
  }

  get terminado() {
    return this.#i >= this.#b.length;
  }

  varint() {
    let valor = 0n;
    let desplazamiento = 0n;
    let byte;
    let vueltas = 0;
    do {
      if (this.#i >= this.#b.length) throw new RangeError("varint truncado");
      if (++vueltas > MAX_VARINT_BYTES) throw new RangeError("varint demasiado largo");
      byte = this.#b[this.#i++];
      if (vueltas === 10 && byte > 1) throw new RangeError("varint fuera de uint64");
      valor |= BigInt(byte & 0x7f) << desplazamiento;
      desplazamiento += 7n;
    } while (byte & 0x80);
    return valor;
  }

  /** Lee la clave y devuelve `{ campo, tipo }`. */
  clave() {
    const t = Number(this.varint());
    const campo = t >>> 3;
    const tipo = t & 7;
    if (campo === 0) throw new RangeError("campo 0: el buffer no es protobuf válido");
    return { campo, tipo };
  }

  /** Lee un campo LEN y devuelve sus bytes (sin copiar cuando se puede). */
  bytes() {
    const n = Number(this.varint());
    if (n < 0 || this.#i + n > this.#b.length) throw new RangeError("campo LEN fuera del buffer");
    const trozo = this.#b.subarray(this.#i, this.#i + n);
    this.#i += n;
    return trozo;
  }

  saltar(tipo) {
    switch (tipo) {
      case WIRE.VARINT:
        this.varint();
        return;
      case WIRE.LEN:
        this.bytes();
        return;
      case WIRE.I32:
        this.#i += 4;
        break;
      case WIRE.I64:
        this.#i += 8;
        break;
      default:
        throw new RangeError(`tipo de campo desconocido: ${tipo}`);
    }
    if (this.#i > this.#b.length) throw new RangeError("campo fijo fuera del buffer");
  }

  /**
   * Recorre el mensaje y devuelve sus campos sin interpretarlos.
   *
   * @returns {Array<{campo:number, tipo:number, valor?:Uint8Array|bigint}>}
   */
  campos() {
    const lista = [];
    while (!this.terminado) {
      const inicio = this.posicion;
      const { campo, tipo } = this.clave();
      if (tipo === WIRE.LEN) lista.push({ campo, tipo, valor: this.bytes() });
      else if (tipo === WIRE.VARINT) lista.push({ campo, tipo, valor: this.varint() });
      else {
        this.saltar(tipo);
        lista.push({ campo, tipo, valor: null, crudo: this.#b.subarray(inicio, this.posicion) });
      }
    }
    return lista;
  }
}

/**
 * Atajo: ¿el buffer contiene este campo, en el primer nivel?
 *
 * Se usa como comprobación previa: si el mensaje que llega trae el campo
 * 134 en el primer nivel, es un sticker con sonido y hay que desenvolverlo
 * antes de que cualquier otra parte del bot lo vea.
 */
export function tieneCampo(bytes, numero) {
  try {
    for (const c of new Lector(bytes).campos()) if (c.campo === numero) return true;
    return false;
  } catch {
    return false;
  }
}

/** Devuelve el primer campo LEN con ese número, o null. */
export function primerCampo(bytes, numero) {
  try {
    for (const c of new Lector(bytes).campos()) {
      if (c.campo === numero && c.tipo === WIRE.LEN) return c.valor;
    }
    return null;
  } catch {
    return null;
  }
}
