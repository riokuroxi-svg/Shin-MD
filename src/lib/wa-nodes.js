/**
 * Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
 * Copyright (C) 2026 riokuroxi-svg
 * SPDX-License-Identifier: AGPL-3.0-only
 * Parte de Shin-MD. Mantener este header es obligatorio por AGPL.
 */
// ═══════════════════════════════════════════════════════════════════
//  wa-nodes.js — El envoltorio binario de los mensajes interactivos
//
//  Un mensaje con botones no se dibuja solo porque el protobuf esté
//  bien: WhatsApp espera unos nodos binarios alrededor, los mismos que
//  emite el cliente oficial. Si faltan o sobran, el servidor ACEPTA el
//  mensaje y el teléfono lo tira sin pintar nada. Ni error, ni aviso.
//
//  ── QUÉ CAMBIÓ EN EL PROTOCOLO (diciembre 2026) ──────────────────
//  La librería (WhiskeySockets/Baileys, PR #3184 del 17-dic, ya en
//  7.2/7.3 con `getBizNodeForMessage`) unificó el nodo y **quitó dos
//  cosas** que aquí se mandaban desde el diseño:
//
//    · `<quality_control decision_id=… source_type="third_party">` y su
//      hijo `<decision_source value="df"/>` YA NO VAN. WA Web solo los
//      añade cuando el destinatario es un negocio alojado por Meta; si
//      los manda cualquiera, el receptor ve el aviso «servicio seguro
//      de Meta» y el cliente puede descartar la tarjeta.
//    · Los atributos `actual_actors`, `host_storage` y `privacy_mode_ts`
//      tampoco van: el nodo sale **vacío de atributos**.
//
//  La forma que espera hoy el servidor es exactamente esta:
//
//    interactivo  <biz><interactive type="native_flow" v="1">
//                        <native_flow v="9" name="mixed"/></interactive></biz>
//    lista        <biz><list type="product_list" v="2"/></biz>
//
//  `mixed` sirve para cualquier juego de botones: WA Web lo acepta en
//  `isValidNativeFlowName` y luego valida cada flow por su cuenta.
//
//  ── DE DÓNDE SALE ESTE NODO ──────────────────────────────────────
//  Orden de preferencia, en `nodosInteractivos()`:
//    1. el constructor de la librería instalada, si lo expone
//       (`getBizNodeForMessage` en 7.2+, `getBizBinaryNode` en algunos
//       forks). Es el que está al día con el servidor.
//    2. el nuestro, con la forma de arriba (esto es el parche propio:
//       sirve incluso con baileys 7.0.2, que no trae constructor).
//    3. `WA_NODO_BIZ=legacy` devuelve el nodo viejo (con quality_control)
//       para poder volver atrás sin tocar código si WhatsApp cambiara
//       otra vez.
//
//  NUNCA se mandan dos `<biz>`: si la librería ya añade el suyo al
//  relay, el nuestro se omite. Un stanza con dos nodos `biz` se acepta
//  y no se pinta, que es el peor fallo posible porque no deja rastro.
// ═══════════════════════════════════════════════════════════════════

import { randomBytes } from "node:crypto";
// Import estático y no dinámico: así la comprobación de «¿la librería trae su
// propio constructor de nodo?» es síncrona y no hay sorpresas en el arranque.
// 7.2+ exporta `getBizNodeForMessage`; algunos forks exportan `getBizBinaryNode`.
import * as baileys from "baileys";

/** Envoltorios donde vive el mensaje real. */
const ENVOLTORIOS = [
  "viewOnceMessage",
  "viewOnceMessageV2",
  "viewOnceMessageV2Extension",
  "ephemeralMessage",
  "documentWithCaptionMessage",
  "deviceSentMessage",
  "editedMessage",
];

/** ¿Es un chat de una sola persona? WhatsApp ya usa @lid además del del viejo. */
export function esPrivado(jid = "") {
  return typeof jid === "string" && (jid.endsWith("@s.whatsapp.net") || jid.endsWith("@lid"));
}

/** Baja por los envoltorios hasta el contenido de verdad. */
function desenvolver(contenido) {
  let actual = contenido;
  for (let i = 0; i < 8 && actual && typeof actual === "object"; i++) {
    let bajo = false;
    for (const k of ENVOLTORIOS) {
      if (actual[k]?.message) {
        actual = actual[k].message;
        bajo = true;
        break;
      }
    }
    if (!bajo) break;
  }
  return actual && typeof actual === "object" ? actual : null;
}

/** ¿Pidió el operador el nodo viejo? (`WA_NODO_BIZ=legacy`) */
function modoLegacy() {
  return String(process.env.WA_NODO_BIZ || "").trim().toLowerCase() === "legacy";
}

/**
 * El nodo `biz` con la forma que espera el servidor hoy.
 *
 * @param {object|null} [contenido] mensaje ya armado (proto). Sin él se
 *   devuelve el de interactivo, que es el caso del menú.
 * @returns {object|null} nodo listo para additionalNodes, o null si el
 *   contenido no es de los que llevan `biz` (texto, audio, etc.)
 */
export function nodoBiz(contenido = null) {
  const c = desenvolver(contenido);

  // Lista desplegable: el servidor busca `<biz><list …>`, no `interactive`.
  if (c?.listMessage) {
    return { tag: "biz", attrs: {}, content: [{ tag: "list", attrs: { type: "product_list", v: "2" } }] };
  }

  // Cualquier otro interactivo (botones, single_select, carrusel).
  if (c && !c.interactiveMessage) return null;

  if (modoLegacy()) return nodoBizLegacy();

  return {
    tag: "biz",
    attrs: {},
    content: [
      {
        tag: "interactive",
        attrs: { type: "native_flow", v: "1" },
        content: [{ tag: "native_flow", attrs: { v: "9", name: "mixed" } }],
      },
    ],
  };
}

/**
 * El nodo de antes de diciembre de 2026, con `quality_control`.
 * Solo se usa con `WA_NODO_BIZ=legacy`, para volver atrás sin desplegar.
 */
function nodoBizLegacy() {
  return {
    tag: "biz",
    attrs: {
      actual_actors: "2",
      host_storage: "2",
      privacy_mode_ts: Math.floor(Date.now() / 1000).toString(),
    },
    content: [
      {
        tag: "interactive",
        attrs: { type: "native_flow", v: "1" },
        content: [{ tag: "native_flow", attrs: { v: "9", name: "mixed" } }],
      },
      {
        tag: "quality_control",
        attrs: {
          decision_id: semillaDecision(),
          source_type: "third_party",
        },
        content: [{ tag: "decision_source", attrs: { value: "df" } }],
      },
    ],
  };
}

/** 20 bytes en hex (40 caracteres), como el decision_id del cliente oficial. */
function semillaDecision() {
  try {
    return randomBytes(20).toString("hex");
  } catch {
    return Math.random().toString(16).slice(2).padEnd(40, "0").slice(0, 40);
  }
}

/**
 * Nodos que acompañan a un mensaje interactivo o a una lista.
 *
 * @param {string} jid
 * @param {object} [op]
 * @param {boolean} [op.ai=true] poner el nodo `bot` en privados
 * @param {object} [op.contenido] mensaje ya armado; si viene y la librería
 *   expone su constructor, se usa el suyo
 * @param {Function} [op.constructorBiz] constructor de la librería (inyectable
 *   para probar sin depender del paquete instalado)
 * @returns {object[]} para pasar como `additionalNodes` a relayMessage
 */
export function nodosInteractivos(jid, { ai = true, contenido = null, constructorBiz = null } = {}) {
  let biz = null;

  // 1. El de la librería, si lo trae. Es el que está al día.
  const suyo = constructorBiz || constructorDeLaLibreria();
  if (typeof suyo === "function" && contenido) {
    try {
      const nodo = suyo(contenido);
      if (nodo && nodo.tag === "biz") biz = nodo;
    } catch {
      biz = null;
    }
  }

  // 2. El nuestro (parche propio), o 3. legacy si se pidió.
  if (!biz) biz = nodoBiz(contenido);

  const nodos = biz ? [biz] : [];
  if (esPrivado(jid) && ai) nodos.push({ tag: "bot", attrs: { biz_bot: "1" } });
  return nodos;
}

let _override = undefined;
/** ¿La librería instalada sabe construir el nodo? (7.2+: getBizNodeForMessage) */
function constructorDeLaLibreria() {
  if (_override !== undefined) return _override;
  // `getBizBinaryNode` es el nombre que usan algunos forks; los tipos de la
  // 7.3.1 no lo declaran porque el oficial ya no lo tiene, así que la lectura
  // va con conversión explícita en vez de dejar que el comprobador se queje.
  const compat = /** @type {Record<string, unknown>} */ (baileys);
  return compat?.getBizNodeForMessage || compat?.getBizBinaryNode || null;
}

/**
 * Fuerza (o anula) el constructor de la librería. Lo usan los respaldos y las
 * pruebas: con `null` se obliga a usar siempre el nodo propio.
 */
export function registrarConstructorBiz(fn) {
  // "auto" devuelve el control a la detección sobre la librería instalada.
  if (fn === "auto") _override = undefined;
  else _override = typeof fn === "function" ? fn : null;
  return _override;
}

/** Marca que baileys pone a las encuestas que manda él. */
export function nodosEncuesta() {
  return [{ tag: "meta", attrs: { polltype: "creation" } }];
}

/** Marca que baileys pone a los eventos que manda él (`eventMessage`). */
export function nodosEvento() {
  return [{ tag: "meta", attrs: { event_type: "creation" } }];
}

/** ¿El contenido es una encuesta de las que se crean? */
function esEncuesta(c) {
  return Boolean(c?.pollCreationMessage || c?.pollCreationMessageV2 || c?.pollCreationMessageV3);
}

/**
 * Los nodos que **la librería pondría sola** y que `relayMessage` NO pone.
 *
 * Esto es la trampa de la 7.3.x: `sendMessage` pasa por un camino que empuja
 * `<biz>`, `<meta polltype>` y `<meta event_type>` antes de cifrar; `relay`
 * manda la stanza tal cual, con lo que uno le dé en `additionalNodes` y nada
 * más. Si se arma el mensaje a mano y se relayea sin nodos, el servidor
 * acepta y el teléfono tira el mensaje sin pintarlo: ni error, ni aviso, ni
 * mensaje en el chat. Sólo el texto de al lado, si lo había.
 *
 * Devuelve `[]` para todo lo que no los necesita (texto, audio, imagen), así
 * que se puede llamar sin preguntar antes por el tipo.
 *
 * @param {string} jid
 * @param {object} contenido mensaje ya armado (`armado.message`)
 * @param {{ai?:boolean}} [op]
 * @returns {object[]} para `additionalNodes`
 */
export function nodosDeContenido(jid, contenido, { ai = true } = {}) {
  const c = desenvolver(contenido);
  if (!c) return [];
  // Un evento sin `event_type` no se registra como evento nuevo; una encuesta
  // sin `polltype` se entrega pero los votos no vuelven.
  if (c.eventMessage) return nodosEvento();
  if (esEncuesta(c)) return nodosEncuesta();
  // La lista va con `<biz><list …>` y nada más: es lo que manda la librería
  // por su cuenta y lo que el receptor espera para pintar el desplegable.
  if (c.listMessage) return nodosInteractivos(jid, { ai: false, contenido: c });
  // Las tarjetas llevan además `<bot biz_bot="1"/>`, como el resto del menú.
  if (c.interactiveMessage) return nodosInteractivos(jid, { ai, contenido: c });
  return [];
}

export default {
  nodosInteractivos,
  nodosDeContenido,
  nodosEncuesta,
  nodosEvento,
  esPrivado,
  nodoBiz,
  registrarConstructorBiz,
};
