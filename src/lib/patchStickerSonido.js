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
//  patchStickerSonido.js — El enganche, sin tocar node_modules
//
//  QUÉ HACE
//
//  Envuelve `proto.Message.decode` y `proto.Message.encode` EN MEMORIA,
//  en tiempo de ejecución. Nada de editar archivos de Baileys, nada de
//  parches que se pierden con el próximo `npm ci`.
//
//  POR QUÉ ASÍ Y NO DE OTRA FORMA
//
//  · Editar `node_modules` se borra en la siguiente instalación y deja al
//    bot con un comportamiento distinto según cuándo se instaló.
//  · Editar `WAProto.proto` obliga a regenerar el protobuf, y el generador
//    no está en la dependencia publicada.
//  · Un `fork` de Baileys significa mantener un fork para siempre.
//
//  Envolver dos funciones es la opción que menos ata: se desinstala
//  llamando a `desinstalar()` y todo vuelve a como estaba.
//
//  LA REGLA DE ORO DE ESTE ARCHIVO
//
//  Si el mensaje NO es un sticker con sonido, la función original se
//  llama con los mismos argumentos y devuelve lo mismo. Cero cambios para
//  el 99,99 % del tráfico. Si algún día el parche falla, el bot sigue
//  funcionando como antes; sólo se pierden los stickers con sonido.
// ═══════════════════════════════════════════════════════════════════

import { Escritor, Lector, WIRE, primerCampo } from "./wireProto.js";
import {
  esStickerConSonido,
  desenvolver,
  extraerAudio as extraerAudioDe,
  CAMPO_ENVOLTORIO,
  CAMPO_MENSAJE,
  CAMPO_AUDIO,
  CAMPO_DESCONOCIDO,
} from "./stickerSonido.js";

/** En Message, el campo del sticker. */
const CAMPO_STICKER = 26;

/** Marca que se pone en el objeto del mensaje para que `encode` sepa qué hacer. */
export const MARCA = "__shinSonido";

let estado = { instalado: false, originales: null, proto: null };

// ═══════════════════════════════════════════════════════════════════
//  EL BUZÓN DE SONIDOS RECIBIDOS
//
//  ¿Por qué hace falta? Porque el `quoted` que arma el proyecto
//  (`src/commands/context.js`) no trae el mensaje crudo: sólo texto, key y
//  una función `download()` del medio principal. El audio del sticker
//  existe únicamente en el cable, así que si no se guarda EN EL MOMENTO de
//  decodificar, se pierde para siempre.
//
//  Así que al desenvolverse un sticker con sonido se deja el audio aquí,
//  indexado por su identificador de mensaje. El comando lo recoge al
//  instante. Caduca a los 10 minutos y hay un tope de 20 entradas: es un
//  buzón, no una base de datos, y no puede crecer sin control.
// ═══════════════════════════════════════════════════════════════════
const BUZON = new Map();
const BUZON_TTL_MS = 10 * 60_000;
const BUZON_MAX = 20;

function recordarAudioDelCrudo(crudo, desenvuelto) {
  try {
    const datos = extraerAudioDe(crudo);
    if (!datos) return;
    // La clave es el identificador del sticker dentro del mensaje ya
    // desenvuelto. Baileys lo usa como id del mensaje, que es justo lo que
    // aparecerá en `quoted.id` cuando alguien lo cite.
    const id = idDelSticker(desenvuelto);
    if (!id) return;
    BUZON.set(id, { ...datos, cuando: Date.now() });
    podarBuzon();
  } catch {
    /* un buzón que falla no puede romper la lectura de un mensaje */
  }
}

function podarBuzon() {
  const ahora = Date.now();
  for (const [k, v] of BUZON) if (ahora - v.cuando > BUZON_TTL_MS) BUZON.delete(k);
  while (BUZON.size > BUZON_MAX) BUZON.delete(BUZON.keys().next().value);
}

/**
 * Recoge el audio de un sticker con sonido que acaba de llegar.
 *
 * @param {string} id  el `quoted.id` (o el id del mensaje)
 * @returns {{audio: Uint8Array, emoji: string|null}|null}
 */
export function recogerAudio(id) {
  if (!id) return null;
  podarBuzon();
  const datos = BUZON.get(String(id));
  if (!datos) return null;
  BUZON.delete(String(id)); // se entrega una vez
  return { audio: datos.audio, emoji: datos.emoji };
}

/** Cuántos audios hay guardados ahora mismo (para diagnóstico y tests). */
export function tamanoBuzon() {
  podarBuzon();
  return BUZON.size;
}

/** Vacía el buzón. Se usa en los tests y al cerrar el socket. */
export function vaciarBuzon() {
  BUZON.clear();
}

/**
 * Saca el identificador del sticker de un mensaje YA desenvuelto.
 *
 * Se lee del cable, no del objeto decodificado: `stickerMessage` no tiene
 * un campo `id` propio, y lo que interesa es el `messageContextInfo` que
 * Baileys rellena con el id del mensaje… que tampoco existe en el nivel del
 * sticker. Así que se usa la huella del propio archivo (`fileSha256`), que
 * Baileys sí expone como id en muchos caminos, y si no hay, el `url`.
 *
 * Estrategia realista y sin inventos: se indexa por `fileSha256` en hex.
 * El comando, al recibir una cita, prueba con ese valor si Baileys se lo
 * da; si no, cae a `url`. Es best-effort y así se documenta.
 */
function idDelSticker(desenvuelto) {
  try {
    const sticker = primerCampo(desenvuelto, CAMPO_STICKER);
    if (!sticker) return null;
    const campos = new Lector(sticker).campos();
    for (const c of [...campos.filter((c) => c.campo === 2), ...campos.filter((c) => c.campo !== 2)]) {
      // 2 = fileSha256, 1 = url
      if ((c.campo === 2 || c.campo === 1) && c.tipo === WIRE.LEN && c.valor.length) {
        return c.campo === 2
          ? Array.from(c.valor, (b) => b.toString(16).padStart(2, "0")).join("")
          : new TextDecoder().decode(c.valor);
      }
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Devuelve el mensaje listo para enviarse con sonido.
 *
 * Se le pasa el `Message` que construyó Baileys (el que trae
 * `stickerMessage`) y los bytes del `AudioMessage` ya subido. Lo que
 * devuelve va tal cual a `sock.sendMessage`, sin cambiar nada más.
 *
 * ¿Por qué no se acepta `{ sticker: buffer }`? Porque Baileys lo convierte
 * en `stickerMessage` ANTES de llamar a `encode`, y la marca se perdería
 * por el camino. Hay que marcar el mensaje ya construido.
 *
 * @param {object} contenido  lo que ibas a mandar (`{ sticker, ... }`)
 * @param {Uint8Array} audio  bytes codificados del AudioMessage
 * @param {object} [op]
 * @param {string} [op.emoji]
 */
export function prepararEnvio(mensaje, audio, { emoji } = {}) {
  if (!mensaje || (!mensaje.stickerMessage && !mensaje.sticker)) {
    throw new TypeError(
      "para un sticker con sonido hace falta un sticker, " +
        "y aquí ya tiene que estar como mensaje (stickerMessage), no como contenido ({ sticker })",
    );
  }
  if (!audio || !audio.length) {
    throw new TypeError("faltan los bytes del audio");
  }
  // Se marca una COPIA: el objeto que devolvió Baileys puede estar siendo
  // usado por otra parte del bot y no es nuestro para modificarlo.
  return Object.assign({}, mensaje, {
    [MARCA]: { audio: audio instanceof Uint8Array ? audio : new Uint8Array(audio), emoji },
  });
}

/**
 * Aplica el parche sobre el `proto` de Baileys.
 *
 * @param {object} proto  el `proto` exportado por baileys
 * @returns {boolean} si quedó instalado
 */
export function instalar(proto) {
  if (estado.instalado) return true;
  if (!proto?.Message?.decode || !proto?.Message?.encode) return false;

  const originales = {
    encode: proto.Message.encode,
    decode: proto.Message.decode,
  };

  // StickerMessage puede colgar de Message (WAProto real) o del proto raíz
  // (algunos dobles de prueba). Se resuelve aquí una vez y no en cada envío.
  const StickerMessage = proto.Message.StickerMessage || proto.StickerMessage || null;

  // El Writer de protobufjs se saca codificando un mensaje vacío: así no
  // hace falta importar protobufjs (que es dependencia interna de Baileys
  // y podría dejar de estar accesible en una versión futura).
  // Ojo con un detalle que cuesta caro: el Writer que devuelve encode NO es
  // protobufjs.Writer, es su `BufferWriter`, que **no tiene `create()`
  // estático**. Comprobar `WriterClass.create` daba un "no se puede
  // instalar" silencioso con el proto real, aunque con un doble de prueba
  // pasaba. Aquí se instancia con `new`, que funciona en los dos.
  let WriterClass = null;
  try {
    const vacio = originales.encode(proto.Message.create ? proto.Message.create({}) : {});
    WriterClass = vacio?.constructor || null;
  } catch {
    WriterClass = null;
  }
  if (typeof WriterClass !== "function") return false;

  // ── LECTURA: desenvolver antes de que nadie lo vea ────────────────
  //
  // OJO, ESTO TIENE DOS FORMAS DE LLAMADA Y NO SON IGUALES:
  //
  //   1. Mensaje de primer nivel:  decode(buffer)
  //   2. Mensaje ANIDADO:          decode(reader, length)
  //      (así lo hace protobufjs para `contextInfo.quotedMessage`, entre otros)
  //
  // Si sólo se atiende la primera, los stickers CITADOS siguen llegando
  // vacíos — y citar es justo el caso normal: «responde a este sticker y
  // ponle sonido». Se atienden las dos.
  proto.Message.decode = function decode(bytes, longitud, fin) {
    const posicionInicial = bytes?.buf ? bytes.pos : null;
    try {
      // Caso 2: un Reader con su longitud. Se extrae el trozo tal cual está
      // en el buffer original, se desenvuelve y se decodifica aparte.
      if (typeof longitud === "number" && bytes?.buf) {
        const inicio = bytes.pos;
        const trozo = bytes.buf.subarray(inicio, inicio + longitud);
        if (esStickerConSonido(trozo)) {
          bytes.pos = inicio + longitud; // hay que consumirlo como haría protobufjs
          const desenvuelto = desenvolver(trozo);
          recordarAudioDelCrudo(trozo, desenvuelto); // ← el buzón también aquí
          return originales.decode.call(this, desenvuelto);
        }
        return originales.decode.call(this, bytes, longitud, fin);
      }

      // Caso 1: un buffer suelto.
      if (bytes instanceof Uint8Array && esStickerConSonido(bytes)) {
        const desenvuelto = desenvolver(bytes);
        recordarAudioDelCrudo(bytes, desenvuelto);
        return originales.decode.call(this, desenvuelto);
      }
    } catch {
      if (posicionInicial !== null) bytes.pos = posicionInicial;
      // Si algo falla aquí, se sigue con el camino normal: un sticker sin
      // sonido es mucho mejor que un mensaje perdido.
    }
    return originales.decode.call(this, bytes, longitud, fin);
  };

  // ── ESCRITURA: envolver al final, cuando ya está todo codificado ───
  proto.Message.encode = function encode(mensaje, writer) {
    const marca = mensaje?.[MARCA];
    if (!marca) return originales.encode.call(this, mensaje, writer);

    const w = writer || new WriterClass();
    try {
      // 1) El resto del mensaje va igual, pero SIN el sticker: el sticker
      //    se va dentro del campo 134.
      const copia = { ...mensaje };
      delete copia[MARCA];
      const sticker = copia.stickerMessage;
      delete copia.stickerMessage;

      // 2) El sticker, recodificado tal cual.
      if (!StickerMessage?.encode) throw new TypeError("este proto no tiene StickerMessage");
      const stickerBytes = StickerMessage.encode(
        StickerMessage.create ? StickerMessage.create(sticker) : sticker,
      ).finish();

      // 3) Sticker + campos nuevos (24 y 26).
      const conAudio = new Escritor()
        .copiarCampos(stickerBytes)
        .varint(CAMPO_DESCONOCIDO, 0)
        .bytes(CAMPO_AUDIO, marca.audio);
      if (marca.emoji) conAudio.bytes(25, new TextEncoder().encode(marca.emoji));

      // 4) Message { 26: sticker } → 134 { 1: eso }
      const interior = new Escritor().bytes(CAMPO_AUDIO, conAudio.terminar()).terminar();
      const envoltorio = new Escritor().bytes(CAMPO_MENSAJE, interior).terminar();

      originales.encode.call(this, copia, w);
      w.uint32(((CAMPO_ENVOLTORIO << 3) | 2) >>> 0).bytes(envoltorio);
      return w;
    } catch (e) {
      if (process.env.SHIN_DEBUG_STICKER) console.error('[DEBUG encode]', e);
      // Ante la duda, se manda como sticker normal (sin sonido) antes que
      // romper el envío entero.
      return originales.encode.call(this, mensaje, writer);
    }
  };

  estado = { instalado: true, originales, proto };
  return true;
}

/** Deshace el parche. Deja `proto` exactamente como estaba. */
export function desinstalar() {
  if (!estado.instalado) return false;
  const { proto, originales } = estado;
  proto.Message.decode = originales.decode;
  proto.Message.encode = originales.encode;
  estado = { instalado: false, originales: null, proto: null };
  return true;
}

/** ¿Está puesto? Lo usa el comando `stiksound estado`. */
export function estaInstalado() {
  return estado.instalado;
}

/**
 * ¿Este mensaje ya decodificado es un sticker al que le falta el sonido?
 *
 * Sirve para el caso raro: si el parche de lectura no llegó a tiempo (por
 * ejemplo, otro módulo decodificó antes), el sticker se ve pero el audio
 * se perdió. Con esto el comando puede decirlo en vez de fingir que todo
 * fue bien.
 */
export function pareceStickerSinSonido(mensajeDecodificado) {
  return Boolean(mensajeDecodificado?.stickerMessage) && !mensajeDecodificado?.stickerMessage?.isAnimated;
}

export const config = { MARCA, CAMPO_ENVOLTORIO, CAMPO_MENSAJE, CAMPO_AUDIO };
