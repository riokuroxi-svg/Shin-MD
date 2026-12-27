/**
 * Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
 * Copyright (C) 2026 riokuroxi-svg
 * SPDX-License-Identifier: AGPL-3.0-only
 * Parte de Shin-MD. Mantener este header es obligatorio por AGPL.
 */
// ═══════════════════════════════════════════════════════════════════
//  reglas-render.js — qué se pinta y en qué teléfono
//
//  POR QUÉ EXISTE
//  El síntoma era: «a veces los mensajes con botones no se muestran y
//  sale el aviso de actualizar WhatsApp». No era aleatorio ni era la
//  conexión: cada tipo de mensaje interactivo tiene sus clientes, y
//  varios NO se pintan en algunos. WhatsApp no avisa de nada cuando
//  descarta un mensaje: simplemente no aparece.
//
//  La tabla de abajo es la de la documentación oficial de la librería
//  (baileys.wiki/messaging/interactive-messages, «Where each type
//  renders»), copiada a código para poder comprobarla sin abrir un
//  teléfono. Si Meta cambia un cliente, se cambia aquí y las pruebas
//  dicen qué se rompe.
//
//  LO QUE HAY QUE RETENER
//    · `list` (lista desplegable) se pinta en TODOS los clientes.
//    · `single_select` NO se pinta en iPhone y en WhatsApp Web pide
//      abrir el teléfono.
//    · Mezclar botones de respuesta rápida con botones de enlace en el
//      mismo mensaje hace que WhatsApp Web lo descarte.
//    · `templateMessage` no se pinta en ningún cliente.
//    · Un `buttonsMessage` crudo se rechaza con error 400.
//
//  Uso:
//    revisarMensaje(contenido)  → { tipo, problemas[], pintaEn }
//    resumenRevision(rev)       → una línea para el registro
//
//  No decide qué mandar: informa. La decisión de qué formato usar está
//  en `enviar-menu.js` y en `menu-lista.js`.
// ═══════════════════════════════════════════════════════════════════

/** Los clientes que nos importan, en el orden en que se informan. */
export const CLIENTES = Object.freeze(["web", "android", "iphone", "mac"]);

/** Nombres legibles para el registro. */
export const NOMBRE_CLIENTE = Object.freeze({
  web: "WhatsApp Web/Windows",
  android: "Android",
  iphone: "iPhone",
  mac: "WhatsApp para Mac",
});

/**
 * Tabla oficial: qué pinta cada tipo en cada cliente.
 *
 *   "si"       se pinta
 *   "no"       no se pinta (y no avisa)
 *   "parcial"  se pinta con peros (ver `nota`)
 *   "error"    el servidor lo rechaza
 */
export const TABLA_RENDER = Object.freeze({
  quick_reply: { web: "si", android: "si", iphone: "si", mac: "si" },
  cta_url: { web: "si", android: "si", iphone: "si", mac: "si" },
  cta_call: { web: "parcial", android: "si", iphone: "si", mac: "si", nota: "en Web abre un diálogo en vez de llamar" },
  cta_copy: { web: "si", android: "si", iphone: "si", mac: "no", nota: "en Mac se oculta el botón de copiar" },
  single_select: { web: "parcial", android: "si", iphone: "no", mac: "no", nota: "en Web pide abrir el teléfono" },
  send_location: { web: "parcial", android: "no", iphone: "no", mac: "no", nota: "en Web pide abrir el teléfono" },
  lista: { web: "si", android: "si", iphone: "si", mac: "si" },
  carrusel: { web: "si", android: "si", iphone: "si", mac: "parcial", nota: "en Mac sale un marcador de «no se puede mostrar»" },
  plantilla: { web: "no", android: "no", iphone: "no", mac: "no", nota: "solo lo pintan los remitentes oficiales de la API de WhatsApp Business" },
  buttonsMessage_crudo: { web: "error", android: "error", iphone: "error", mac: "error", nota: "rechazado con error 400 desde la versión 7.2.4" },
});

/** Límites de Meta que hacen que el cliente descarte el mensaje. */
export const LIMITES = Object.freeze({
  respuestasRapidas: 10,
  botonesDeAccion: 3,
  filasDeLista: 10,
  tituloDeFila: 24,
  descripcionDeFila: 72,
  textoDeBoton: 20,
});

const TEXTO_PLANO = ["conversation", "extendedTextMessage"];
const ENVOLTORIOS = [
  "ephemeralMessage",
  "viewOnceMessage",
  "viewOnceMessageV2",
  "viewOnceMessageV2Extension",
  "documentWithCaptionMessage",
  "deviceSentMessage",
  "editedMessage",
];

/** Baja por los envoltorios hasta el contenido de verdad. */
function desenvolver(contenido, profundidad = 0) {
  if (!contenido || typeof contenido !== "object" || profundidad > 8) return contenido;
  for (const k of ENVOLTORIOS) {
    if (contenido[k]?.message) return desenvolver(contenido[k].message, profundidad + 1);
  }
  return contenido;
}

/** ¿De qué tipo es este mensaje, para la tabla? */
export function tipoDeMensaje(contenido) {
  const c = desenvolver(contenido);
  if (!c || typeof c !== "object") return null;
  if (c.listMessage) return "lista";
  if (c.templateMessage) return "plantilla";
  if (c.buttonsMessage) return "buttonsMessage_crudo";
  if (c.interactiveMessage) {
    if (c.interactiveMessage.carouselMessage) return "carrusel";
    return "interactivo";
  }
  if (TEXTO_PLANO.some((k) => typeof c[k] === "string" || c[k]?.text)) return "texto";
  return null;
}

/** Los nombres de botón de un `nativeFlowMessage`, en orden. */
export function botonesDe(contenido) {
  const c = desenvolver(contenido);
  const lista = c?.interactiveMessage?.nativeFlowMessage?.buttons;
  return Array.isArray(lista) ? lista.map((b) => String(b?.name || "")) : [];
}

const ES_ACCION = new Set(["cta_url", "cta_call", "cta_copy", "cta_catalog", "cta_reminder", "cta_cancel_reminder", "address_message"]);

/**
 * Revisa un mensaje ya armado y dice qué problemas de pintado tiene.
 *
 * @param {object} contenido contenido del mensaje (lo que va en `sendMessage`)
 * @param {object} [op]
 * @param {boolean} [op.enGrupo] en grupos todos los dispositivos reciben lo mismo
 * @returns {{tipo:string|null, pintaEn:object, problemas:Array<{codigo:string,gravedad:string,mensaje:string}>}}
 */
export function revisarMensaje(contenido, { enGrupo = false } = {}) {
  const tipo = tipoDeMensaje(contenido);
  const problemas = [];
  const anotar = (codigo, gravedad, mensaje) => problemas.push({ codigo, gravedad, mensaje });

  if (!tipo || tipo === "texto") {
    return { tipo, pintaEn: Object.fromEntries(CLIENTES.map((c) => [c, "si"])), problemas };
  }

  const c = desenvolver(contenido);

  if (tipo === "buttonsMessage_crudo") {
    anotar("buttons_crudo", "error", "un buttonsMessage crudo se rechaza con error 400 en todos los clientes");
  }

  if (tipo === "plantilla") {
    anotar("plantilla", "error", "templateMessage no se pinta en ningún cliente: solo lo pintan remitentes oficiales de la API de Business");
  }

  if (tipo === "interactivo") {
    const nombres = botonesDe(contenido);
    const rapidas = nombres.filter((n) => n === "quick_reply");
    const acciones = nombres.filter((n) => ES_ACCION.has(n));
    const selectores = nombres.filter((n) => n === "single_select");
    const otros = nombres.filter((n) => !["quick_reply", "single_select", ...ES_ACCION].includes(n));

    if (rapidas.length && (acciones.length || selectores.length)) {
      anotar(
        "mezcla",
        "error",
        `mezcla respuestas rápidas con botones de acción (${[...acciones, ...selectores].join(", ")}): WhatsApp Web descarta el mensaje entero`
      );
    }
    if (rapidas.length > LIMITES.respuestasRapidas) {
      anotar("demasiadas_rapidas", "error", `${rapidas.length} respuestas rápidas; el máximo es ${LIMITES.respuestasRapidas}`);
    }
    if (acciones.length > LIMITES.botonesDeAccion) {
      anotar("demasiadas_acciones", "error", `${acciones.length} botones de acción; el máximo es ${LIMITES.botonesDeAccion}`);
    }
    if (selectores.length) {
      anotar(
        "single_select",
        "aviso",
        "single_select no se pinta en iPhone y en WhatsApp Web pide abrir el teléfono; para menús, `list` se pinta en todos"
      );
    }
    if (otros.length) {
      anotar("flujos", "aviso", `flujos nativos (${otros.join(", ")}): dependen de que Meta los tenga habilitados para la cuenta`);
    }
    if (nombres.includes("cta_copy") && enGrupo) {
      anotar("copia_en_grupo", "aviso", "en grupos todos los dispositivos reciben lo mismo: el botón de copiar se oculta en Mac");
    }
  }

  if (tipo === "lista") {
    const secciones = c?.listMessage?.sections || [];
    const filas = secciones.reduce((n, s) => n + (s.rows?.length || 0), 0);
    if (filas > LIMITES.filasDeLista) {
      anotar("filas", "error", `${filas} filas en la lista; el máximo es ${LIMITES.filasDeLista}`);
    }
    if (!filas) anotar("lista_vacia", "error", "la lista no tiene ninguna fila: no hay nada que elegir");
    for (const s of secciones) {
      for (const r of s.rows || []) {
        if ([...(r.title || "")].length > LIMITES.tituloDeFila) {
          anotar("titulo_fila", "error", `fila «${r.title}»: más de ${LIMITES.tituloDeFila} caracteres`);
        }
        if (r.description && [...r.description].length > LIMITES.descripcionDeFila) {
          anotar("descripcion_fila", "error", `fila «${r.title}»: descripción de más de ${LIMITES.descripcionDeFila} caracteres`);
        }
      }
    }
    if ([...(c?.listMessage?.buttonText || "")].length > LIMITES.textoDeBoton) {
      anotar("texto_boton", "error", `el texto del botón pasa de ${LIMITES.textoDeBoton} caracteres`);
    }
  }

  if (tipo === "carrusel") {
    anotar("carrusel_mac", "aviso", "en WhatsApp para Mac el carrusel sale como «no se puede mostrar»");
  }

  // Lo que se pinta en cada cliente, deducido de la tabla y de los problemas.
  const base = tipo === "interactivo" ? "interactivo" : tipo;
  const pintaEn = {};
  for (const cliente of CLIENTES) {
    if (tipo === "interactivo") {
      // Un interactivo se pinta si TODOS sus botones se pintan ahí.
      const botones = botonesDe(contenido);
      const estados = botones.map((n) => (TABLA_RENDER[n] || { [cliente]: "parcial" })[cliente] || "parcial");
      const malo = estados.includes("no") || estados.includes("error");
      const regular = estados.includes("parcial");
      pintaEn[cliente] = malo ? "no" : regular ? "parcial" : "si";
    } else {
      pintaEn[cliente] = TABLA_RENDER[base]?.[cliente] || "parcial";
    }
    if (problemas.some((p) => p.gravedad === "error" && (p.codigo === "mezcla" || p.codigo === "buttons_crudo"))) {
      pintaEn[cliente] = cliente === "web" ? "no" : pintaEn[cliente];
    }
  }

  return { tipo, pintaEn, problemas };
}

/** Una línea para el registro: tipo, dónde se pinta y qué falla. */
export function resumenRevision(rev) {
  if (!rev?.tipo) return "mensaje sin tipo reconocible";
  const donde = CLIENTES.filter((c) => rev.pintaEn[c] !== "si")
    .map((c) => `${NOMBRE_CLIENTE[c]}: ${rev.pintaEn[c]}`)
    .join(", ");
  const fallos = (rev.problemas || []).map((p) => `${p.gravedad === "error" ? "✗" : "!"} ${p.mensaje}`);
  return [`tipo: ${rev.tipo}`, donde ? `no se pinta igual en: ${donde}` : "se pinta en todos", ...fallos].join(" · ");
}

/** ¿Este mensaje se va a ver en todos los clientes tal cual? */
export function seVeEnTodos(rev) {
  return Boolean(rev) && !(rev.problemas || []).some((p) => p.gravedad === "error") && CLIENTES.every((c) => rev.pintaEn[c] === "si");
}

export default { revisarMensaje, resumenRevision, seVeEnTodos, tipoDeMensaje, botonesDe, TABLA_RENDER, LIMITES, CLIENTES };
