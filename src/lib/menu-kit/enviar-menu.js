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
//  enviar-menu.js — EL menú. Uno solo, en un solo sitio.
//
//  Reemplaza las cinco rutas que había (v1 imagen, v2 texto, v3 vídeo,
//  v4 dashboard, v5 tarjeta) y las copias de `menu-card.js`.
//
//  UNA sola burbuja:
//     imagen + texto + botones nativos + oferta
//     y, si el dueño lo pide, la nota de voz del menú.
//
//  NUNCA deja sin respuesta:
//     si el envío nativo falla, sale el texto con las opciones escritas,
//     con los ids CON prefijo para que se puedan teclear.
//
//  Interruptores (sin tocar código):
//     MENU_MODO=moderno|plantilla|clasico     formato de los botones
//     MENU_BOTONES=off                        todo a texto
//     MENU_AUDIO=off                          sin nota de voz
//     MENU_AUDIO_PATH                         audio propio
// ═══════════════════════════════════════════════════════════════════

import { randomBytes } from "node:crypto";
import { generateWAMessageFromContent, prepareWAMessageMedia, proto } from "baileys";
import { nodosDeContenido } from "#lib/wa-nodes";
import log from "#logger";
import { revisarMensaje, resumenRevision, seVeEnTodos, LIMITES } from "./reglas-render.js";
import { estiloActual } from "./estilos.js";
import { enviarLista } from "#menu-kit/lista";
import {
  portadaPrincipalDelMenu,
  portadaDelMenu,
  audioDelMenu,
  datosDelVideo,
  tarjetaOferta,
} from "./menu-media.js";
import {
  marcarImagenFotoLive,
  prepararVideoFotoLive,
  enviarVideoHijoFotoLive,
} from "./fotolive.js";

/* ── Botones declarativos ──────────────────────────────────────────── */

/**
 * Traduce un botón declarativo al tipo nativo que WhatsApp entiende.
 *   { id }             → quick_reply         (manda ese texto como si se escribiera)
 *   { copy }           → cta_copy            (copia al portapapeles)
 *   { url }            → cta_url             (abre enlace / webview)
 *   { call }           → cta_call            (marca un número)
 *   { sections }       → single_select       (lista desplegable / 2.ª hoja nativa)
 *   { reminder }       → cta_reminder        (recordatorio)
 *   { cancelReminder } → cta_cancel_reminder (cancelar recordatorio)
 *   { address }        → address_message     (formulario de dirección)
 *   { location }       → send_location       (compartir ubicación nativa)
 *   { name, params }   → passthrough nativo
 *
 * `icon` opcional (WhatsApp Flows/NativeFlow):
 *   "DEFAULT" (☰), "REVIEW" (👍), "DOCUMENT" (📄), "PROMOTION" (🏷️)
 */
export function botonDeclarativo(b = {}) {
  const texto = b.text || "Opción";
  const icon = b.icon ? String(b.icon).toUpperCase() : undefined;

  if (b.id) {
    return { name: "quick_reply", buttonParamsJson: JSON.stringify({ display_text: texto, id: b.id, icon }) };
  }
  if (b.copy) {
    return { name: "cta_copy", buttonParamsJson: JSON.stringify({ display_text: texto, copy_code: b.copy, icon }) };
  }
  if (b.url) {
    return {
      name: "cta_url",
      buttonParamsJson: JSON.stringify({
        display_text: texto,
        url: b.url,
        merchant_url: b.url,
        ...(b.webview ? { webview_interaction: true } : {}),
        icon,
      }),
    };
  }
  if (b.call) {
    return { name: "cta_call", buttonParamsJson: JSON.stringify({ display_text: texto, phone_number: b.call, icon }) };
  }
  if (b.sections) {
    return { name: "single_select", buttonParamsJson: JSON.stringify({ title: texto, sections: b.sections, icon }) };
  }
  if (b.reminder) {
    return {
      name: "cta_reminder",
      buttonParamsJson: JSON.stringify({ display_text: texto, id: String(b.reminder), icon }),
    };
  }
  if (b.cancelReminder) {
    return {
      name: "cta_cancel_reminder",
      buttonParamsJson: JSON.stringify({ display_text: texto, id: String(b.cancelReminder), icon }),
    };
  }
  if (b.address) {
    return {
      name: "address_message",
      buttonParamsJson: JSON.stringify({ display_text: texto, id: String(b.address), icon }),
    };
  }
  if (b.location) {
    return {
      name: "send_location",
      buttonParamsJson: JSON.stringify(typeof b.location === "object" ? b.location : {}),
    };
  }
  if (b.name && typeof b.name === "string") {
    return {
      name: b.name,
      buttonParamsJson: typeof b.params === "string" ? b.params : JSON.stringify(b.params || {}),
    };
  }
  return null;
}

export function armarBotones(lista = []) {
  return lista.map(botonDeclarativo).filter(Boolean);
}

/**
 * WhatsApp dibuja hasta 3 botones sin desplegar; con `bottom_sheet` +
 * `has_multiple_buttons: true` abre la hoja inferior con iconos nativos
 * (↗️ para enlaces `cta_url`, 👍 para botones `quick_reply`) sin tope de
 * 10 filas.
 *
 * `limited_time_offer` dibuja la etiqueta con icono 🏷️ debajo de la
 * portada (requiere `url` válida; si trae `expira`, WhatsApp pinta
 * automáticamente «Finaliza hoy a la(s) ...» en la zona horaria del
 * usuario).
 */
export function paramsHoja(
  botones = [],
  { titulo = "Por favor selecciona el menú", abrir = "☰ Ver opciones", limiteEnHilo = 1, oferta = null } = {},
) {
  const necesitaHoja = botones.length > 3;
  if (!necesitaHoja && !oferta) return undefined;
  const params = {};
  if (necesitaHoja) {
    params.bottom_sheet = {
      in_thread_buttons_limit: Number.isFinite(limiteEnHilo) ? Math.max(0, Math.min(3, Math.trunc(limiteEnHilo))) : 1,
      divider_indices: botones.map((_, i) => i),
      list_title: titulo,
      button_title: abrir,
    };
    params.has_multiple_buttons = true;
  }
  if (oferta) {
    params.limited_time_offer = {
      text: oferta.texto || "Dashboard",
      url: oferta.url || "https://whatsapp.com/channel/0029VbDVFpSGJP89hfZUe522",
      copy_code: oferta.codigo || "SHIN-MD",
      ...(oferta.expira ? { expiration_time: oferta.expira } : {}),
    };
  }
  return JSON.stringify(params);
}

/* ── Respaldo en texto ────────────────────────────────────────────── */

/**
 * Escribe los botones como líneas para que se puedan teclear.
 * Los ids salen CON prefijo: copiar «allmenu» no ejecuta nada.
 */
export function textoDeRespaldo(cuerpo, botones = [], prefijo = ".") {
  const conPrefijo = (id) => {
    const s = String(id ?? "").trim();
    if (!s) return s;
    return s.startsWith(prefijo) ? s : `${prefijo}${s}`;
  };
  const muchosSelectores = botones.filter((b) => b.name === "single_select").length > 3;
  const lineas = [];
  for (const b of botones) {
    let p = {};
    try {
      p = JSON.parse(b.buttonParamsJson || "{}");
    } catch {
      p = {};
    }
    if (b.name === "single_select") {
      if (muchosSelectores) {
        const ids = [];
        for (const s of p.sections || []) {
          for (const r of s.rows || []) ids.push(conPrefijo(r.id));
        }
        lineas.push(`▸ ${p.title || "Opciones"}: ${ids.join(" · ")}`);
      } else {
        lineas.push(`▸ ${p.title || "Opciones"}:`);
        for (const s of p.sections || []) {
          for (const r of s.rows || []) lineas.push(`   • ${r.title} → ${conPrefijo(r.id)}`);
        }
      }
    } else if (p.url) {
      lineas.push(`▸ ${p.display_text}: ${p.url}`);
    } else if (p.id) {
      lineas.push(`▸ ${p.display_text} → ${conPrefijo(p.id)}`);
    } else if (p.copy_code) {
      lineas.push(`▸ ${p.display_text}: ${p.copy_code}`);
    } else {
      lineas.push(`▸ ${p.display_text || "Opción"}`);
    }
  }
  return lineas.length ? `${cuerpo}\n\n${lineas.join("\n")}` : cuerpo;
}

/* ── Modos ────────────────────────────────────────────────────────── */

export function modoMenu() {
  const v = String(process.env.MENU_MODO || "").trim().toLowerCase();
  if (["plantilla", "template", "compatible"].includes(v)) return "plantilla";
  if (["fotolive", "livephoto", "live"].includes(v)) return "fotolive";
  // El resto lo decide el dueño (`.menu 1` / `.menu 2`).
  return estiloActual();
}

function conViewOnce() {
  return String(process.env.MENU_VIEWONCE || "").trim() === "1";
}

/**
 * Prepara la portada HD como cabecera de imagen nítida (sin badge GIF ni Foto Live).
 * Si se pasa `imagenCustom` (Buffer), se usa esa; si el usuario definió `MENU_TEMA`,
 * prioriza la portada temática; si no, usa `portadaPrincipalDelMenu()`
 * (`assets/brand/waguri-main.jpg`) con respaldo a la portada temática.
 */
async function prepararPortada(sock, imagenCustom = null) {
  if (Buffer.isBuffer(imagenCustom) && imagenCustom.length > 0) {
    try {
      const esJpeg = imagenCustom[0] === 0xff && imagenCustom[1] === 0xd8;
      const media = await prepareWAMessageMedia(
        { image: imagenCustom, mimetype: esJpeg ? "image/jpeg" : "image/png" },
        { upload: sock.waUploadToServer },
      );
      return media?.imageMessage || null;
    } catch (err) {
      log.warn("menu: no se pudo preparar la imagen personalizada (" + (err.message || err) + ")");
    }
  }

  const temaPedido = String(process.env.MENU_TEMA || "").trim();
  const fuente = temaPedido
    ? (portadaDelMenu() || portadaPrincipalDelMenu())
    : (portadaPrincipalDelMenu() || portadaDelMenu());
  if (!fuente) return null;

  try {
    const esJpeg = fuente.buffer[0] === 0xff && fuente.buffer[1] === 0xd8;
    const media = await prepareWAMessageMedia(
      { image: fuente.buffer, mimetype: esJpeg ? "image/jpeg" : "image/png" },
      { upload: sock.waUploadToServer },
    );
    return media?.imageMessage || null;
  } catch (err) {
    log.warn("menu: no se pudo preparar la portada (" + (err.message || err) + ")");
    return null;
  }
}


/**
 * Sube un MP4 para usarlo como cabecera (`header.videoMessage`) de la
 * tarjeta interactiva.
 *
 * Es opt-in a propósito: si nadie pasa `op.video`, el menú sigue como
 * siempre (portada fija). Con `comoGif` el mismo MP4 se marca
 * `gifPlayback: true`, que es la variante que varios bots ponen como
 * «GIF» del menú. Sin `seconds`/`width`/`height` el teléfono pinta la
 * tarjeta como ARCHIVO descargable en vez de vídeo, así que se leen de
 * las cajas del propio MP4 (`datosDelVideo`).
 *
 * @param {object} sock
 * @param {Buffer} video
 * @param {object} [op]
 * @param {boolean} [op.comoGif=false]
 * @param {Buffer|null} [op.miniatura]
 * @param {object|null} [op.datosVideo]
 * @param {boolean} [op.estiloReferencia=false] construcción de los forks
 *   de referencia (`nakano`/`hsnai`): prepare mínimo, sin `seconds` ni
 *   `gifAttribution`, igual que su llamada `({video, gifPlayback:true})`
 * @returns {Promise<object|null>}
 */
export async function prepararVideoCabecera(
  sock,
  video,
  { comoGif = false, miniatura = null, datosVideo = null, estiloReferencia = false } = {},
) {
  if (!Buffer.isBuffer(video) || video.length === 0) return null;
  const datos = datosVideo || datosDelVideo(video) || {};
  const hayMiniatura = Buffer.isBuffer(miniatura) && miniatura.length > 0;
  const dimensiones = datos.width && datos.height ? { width: datos.width, height: datos.height } : {};
  // Construcción de los forks de referencia: la llamada es mínima
  // (`{video, gifPlayback}`) y el prepare pone mimetype y miniatura.
  // El oficial además calcularía `seconds` para el vídeo; el fork no,
  // así que abajo se quita para dejar el mismo juego de campos.
  const entrada =
    estiloReferencia === true
      ? {
          video,
          gifPlayback: comoGif === true,
          ...dimensiones,
          ...(hayMiniatura ? { jpegThumbnail: miniatura } : {}),
        }
      : {
          video,
          gifPlayback: comoGif === true,
          ...(comoGif === true && proto?.Message?.VideoMessage?.Attribution
            ? { gifAttribution: proto.Message.VideoMessage.Attribution.NONE }
            : {}),
          mimetype: "video/mp4",
          ...(datos.seconds ? { seconds: datos.seconds } : {}),
          ...dimensiones,
          ...(hayMiniatura ? { jpegThumbnail: miniatura } : {}),
        };
  const media = await prepareWAMessageMedia(entrada, { upload: sock.waUploadToServer });
  const videoMessage = media?.videoMessage || null;
  if (videoMessage && estiloReferencia === true) {
    // Tampoco el `streamingSidecar`: el `encryptedStream` del fork es
    // anterior a esa pieza y nunca lo produce. Con sidecar, Android
    // reproduce la cabecera en streaming una vez y se queda en el
    // último frame; sin él, la trata como GIF y la repite. (Si la
    // prueba en vivo lo desmiente, se quita esta línea.)
    delete videoMessage.seconds;
    delete videoMessage.gifAttribution;
    delete videoMessage.streamingSidecar;
  }
  return videoMessage;
}

/* ── Lo que no se va a pintar, dicho en el registro ───────────────────
 * WhatsApp no avisa cuando descarta un mensaje interactivo: el mensaje
 * simplemente no aparece. Este aviso es lo único que deja rastro.
 */
const yaAvisado = new Set();

/**
 * Comprueba el mensaje antes de mandarlo y deja constancia si algún
 * cliente no lo va a pintar. Nunca lanza.
 */
export function avisarRender(contenido, op = {}) {
  let revision = null;
  try {
    revision = revisarMensaje(contenido, op);
    const seVe = seVeEnTodos(revision);
    if (!seVe) {
      const firma = `${revision.tipo}:${revision.problemas.map((p) => p.codigo).sort().join(",")}:${op.enGrupo ? "grupo" : "privado"}`;
      if (!yaAvisado.has(firma)) {
        yaAvisado.add(firma);
        log.warn(`[menu] este mensaje no se verá igual en todos los teléfonos — ${resumenRevision(revision)}`);
      }
    }
    return { revision, seVe };
  } catch (error) {
    log.debug?.(`[menu] no se pudo revisar el mensaje antes de enviarlo: ${error?.message || error}`);
    return { revision, seVe: true };
  }
}

/** Solo para pruebas: olvida los avisos ya dados. */
export function olvidarAvisosDeRender() {
  yaAvisado.clear();
}

/* ── La tarjeta del menú ──────────────────────────────────────────── */

/* ── Qué botón va en la tarjeta y qué botón va a la lista ───────────── */

/** ¿Este botón declarativo es una respuesta rápida? */
function esRapida(b) {
  if (!b || typeof b !== "object") return false;
  if (b.sections) return false;
  if (b.url || b.call || b.copy || b.reminder || b.cancelReminder) return false;
  return Boolean(b.id);
}

/**
 * Reparte los botones entre la tarjeta y la lista, porque **no se pueden
 * mezclar en un mismo mensaje**: WhatsApp Web descarta el mensaje entero
 * cuando lleva respuestas rápidas junto a botones de acción, y el selector
 * `single_select` no se pinta en iPhone ni en Mac.
 *
 * @param {Array<object>} botones
 * @param {{title?:string, sections?:object[]}} [selector]
 * @returns {{tarjeta:Array<object>, secciones:Array<object>}}
 */
export function repartirBotones(botones = [], selector = null) {
  const lista = Array.isArray(botones) ? botones.filter(Boolean) : [];
  const rapidas = lista.filter(esRapida);
  const acciones = lista.filter((b) => !esRapida(b));

  let tarjeta;
  let sobran;
  if (rapidas.length && acciones.length) {
    tarjeta = acciones.slice(0, LIMITES.botonesDeAccion);
    sobran = [...acciones.slice(LIMITES.botonesDeAccion), ...rapidas];
  } else if (rapidas.length) {
    tarjeta = rapidas.slice(0, LIMITES.respuestasRapidas);
    sobran = rapidas.slice(LIMITES.respuestasRapidas);
  } else {
    tarjeta = acciones.slice(0, LIMITES.botonesDeAccion);
    sobran = acciones.slice(LIMITES.botonesDeAccion);
  }

  const secciones = [];
  if (selector && Array.isArray(selector.sections) && selector.sections.length) {
    // Las secciones del selector vienen con la forma de `single_select`
    // (`title` / `rows` con `id`). Se pasan a la forma de `enviarLista`.
    for (const s of selector.sections) {
      const filas = (s.rows || s.filas || []).map((r) => ({
        titulo: r.title ?? r.titulo ?? "",
        descripcion: r.description ?? r.descripcion,
        comando: String(r.id ?? r.comando ?? ""),
      }));
      if (filas.length) secciones.push({ titulo: s.title || s.titulo || "Opciones", filas });
    }
  }
  const filas = sobran
    .filter((b) => b.id)
    .map((b) => ({ titulo: b.text || b.id, comando: String(b.id) }));
  if (filas.length) secciones.push({ titulo: "Comandos", filas });

  // Nunca más de diez filas entre todas las secciones: es el tope de Meta.
  let quedan = LIMITES.filasDeLista;
  const recortadas = [];
  for (const s of secciones) {
    if (quedan <= 0) break;
    const f = (s.filas || s.rows || []).slice(0, quedan);
    quedan -= f.length;
    if (f.length) recortadas.push({ ...s, filas: f });
  }

  return { tarjeta, secciones: recortadas };
}

/**
 * Manda el menú. Una sola función para todo el bot.
 *
 * @param {object} sock
 * @param {string} jid
 * @param {object} op
 * @param {string} op.cuerpo        texto principal
 * @param {string} [op.pie]         línea pequeña
 * @param {Array}  [op.botones]     declarativos
 * @param {object} [op.cita]        mensaje a citar
 * @param {string} [op.prefijo]
 * @param {{title:string, sections:object[]}} [op.selector]  lista desplegable
 * @param {boolean} [op.notaDeVoz]  mandar el audio después
 * @param {Buffer}  [op.video]      MP4 opt-in para la cabecera animada (vídeo/GIF)
 * @param {boolean} [op.comoGif]    marcar ese MP4 con `gifPlayback: true`
 * @param {Buffer}  [op.miniaturaVideo]  JPEG para la miniatura del vídeo
 * @param {boolean} [op.fotoLive]   con `video`: portada padre + vídeo hijo (Motion Photo)
 * @param {string}  [op.modo]       fuerza el formato sin tocar `MENU_MODO` (pruebas)
 * @returns {Promise<object|null>}
 */
export async function enviarMenu(sock, jid, op = {}) {
  const {
    cuerpo = "",
    pie = "",
    botones = [],
    cita = null,
    prefijo = ".",
    selector = null,
    notaDeVoz = false,
    tituloHoja = "Por favor selecciona el menú",
    botonHoja = "☰ Ver opciones",
    limiteEnHilo = 1,
    todoEnTarjeta = false,
    oferta: ofertaOp = undefined,
    imagen: imagenCustom = null,
    viewOnce = undefined,
    video = null,
    comoGif = false,
    videoEstiloReferencia = false,
    miniaturaVideo = null,
    fotoLive = false,
    modo: modoForzado = null,
  } = op;

  const citar = cita ? { quoted: cita } : undefined;

  // Dos formas de armar el menú, y las dos son a propósito:
  //
  //  · repartido (por defecto): los botones de acción en la tarjeta y el
  //    selector en su propia lista, aparte. Mezclar respuestas rápidas con
  //    botones de acción en un mismo mensaje hace que WhatsApp Web lo
  //    descarte entero y que el iPhone no pinte nada.
  //
  //  · `todoEnTarjeta`: TODO dentro de la tarjeta, que es lo que necesita la
  //    **doble hoja**. Con más de tres botones, `paramsHoja` escribe el
  //    `bottom_sheet`, y WhatsApp enseña uno o dos en el hilo y el resto en la
  //    hoja que sube desde abajo. Cada entrada puede ser a su vez un
  //    `single_select`, y entonces al tocarla se abre la SEGUNDA hoja nativa
  //    (los comandos de esa categoría) sin mandar otro mensaje.
  //
  //    Aquí sí se pueden mezclar tipos sin miedo, porque no se usa la hoja
  //    clásica ni se deja el selector suelto: o va todo dentro, o no va.
  const { tarjeta, secciones } = todoEnTarjeta
    ? { tarjeta: (botones || []).filter(Boolean), secciones: [] }
    : repartirBotones(botones, selector);
  const armados = armarBotones(tarjeta);

  /** La hoja desplegable: la primera hoja del menú, debajo de la tarjeta. */
  const mandarHoja = async () => {
    if (!secciones.length) return null;
    try {
      return await enviarLista(
        sock,
        jid,
        {
          titulo: selector?.title || tituloHoja || "Menú",
          texto: `*${tituloHoja || "Por favor selecciona el menú"}*`,
          pie: pie || undefined,
          textoBoton: selector?.buttonText || botonHoja || "☰ Ver opciones",
          secciones,
        },
        { cita },
      );
    } catch (err) {
      log.warn("menu: la lista no salió (" + (err?.message || err) + ")");
      return null;
    }
  };

  // ── Sin botones o apagados: texto con las opciones escritas ──
  if (!armados.length || String(process.env.MENU_BOTONES || "") === "off") {
    if (secciones.length) {
      const hoja = await mandarHoja();
      if (hoja) return hoja;
    }
    return sock.sendMessage(jid, { text: textoDeRespaldo(cuerpo, armados, prefijo) }, citar);
  }

  // ── Canales: no admiten botones de ninguna forma ──
  if (typeof jid === "string" && jid.endsWith("@newsletter")) {
    return sock.sendMessage(jid, { text: textoDeRespaldo(cuerpo, armados, prefijo) }, citar);
  }

  const modo = modoForzado || modoMenu();

  // ── Modo clásico: lo manda la librería (ella pone su nodo biz) ──
  if (modo === "clasico") {
    const soloRapidos = armados.every((b) => b.name === "quick_reply");
    if (soloRapidos) {
      const clasicos = armados.map((b) => {
        const p = JSON.parse(b.buttonParamsJson);
        return { text: p.display_text, id: String(p.id) };
      });
      await sock.sendMessage(jid, { text: cuerpo, footer: pie || undefined, buttons: clasicos }, citar);
      await mandarHoja();
      if (notaDeVoz && String(process.env.MENU_AUDIO || "") !== "off") await mandarNotaDeVoz(sock, jid, citar);
      return true;
    }
    // Con listas o enlaces el clásico perdería opciones: sigue el moderno.
  }

  try {
    // Cabecera animada (opt-in): sin `video`, esto es exactamente la
    // portada fija de siempre. Con `video` y sin Foto Live, la cabecera
    // pasa a ser el MP4 (con `gifPlayback` si lo piden). Con Foto Live,
    // la portada va marcada como padre y el MP4 se manda después como
    // hijo asociado — la prueba vive en `.menuvideo`, no en `.menu`.
    const hayVideo = Buffer.isBuffer(video) && video.length > 0;
    const quiereFotoLive = fotoLive === true && hayVideo;
    let imageMessage = null;
    let videoMessage = null;
    let videoHijoFotoLive = null;

    if (quiereFotoLive) {
      try {
        videoHijoFotoLive = await prepararVideoFotoLive(sock, {
          video,
          miniatura:
            Buffer.isBuffer(miniaturaVideo) && miniaturaVideo.length > 0
              ? miniaturaVideo
              : Buffer.isBuffer(imagenCustom) && imagenCustom.length > 0
                ? imagenCustom
                : null,
          datosVideo: datosDelVideo(video),
        });
      } catch (err) {
        log.warn("menu: no se pudo preparar el vídeo Foto Live (" + (err.message || err) + ")");
        videoHijoFotoLive = null;
      }
      imageMessage = await prepararPortada(sock, imagenCustom);
      if (videoHijoFotoLive && imageMessage) {
        imageMessage = marcarImagenFotoLive(imageMessage);
      } else {
        videoHijoFotoLive = null;
      }
    } else if (hayVideo) {
      try {
        videoMessage = await prepararVideoCabecera(sock, video, {
          comoGif: comoGif === true,
          estiloReferencia: videoEstiloReferencia === true,
          miniatura: miniaturaVideo,
        });
      } catch (err) {
        log.warn("menu: no se pudo preparar la cabecera de vídeo (" + (err.message || err) + ")");
        videoMessage = null;
      }
      if (!videoMessage) imageMessage = await prepararPortada(sock, imagenCustom);
    } else {
      imageMessage = await prepararPortada(sock, imagenCustom);
    }

    const oferta = ofertaOp === null ? null : tarjetaOferta(ofertaOp || {});

    const interactivo = {
      messageContextInfo: {
        deviceListMetadata: {},
        deviceListMetadataVersion: 2,
        // Sin este secreto el teléfono no resuelve el toque del botón.
        messageSecret: randomBytes(32),
      },
      interactiveMessage: proto.Message.InteractiveMessage.fromObject({
        body: proto.Message.InteractiveMessage.Body.fromObject({ text: cuerpo }),
        ...(pie ? { footer: proto.Message.InteractiveMessage.Footer.fromObject({ text: pie }) } : {}),
        header: proto.Message.InteractiveMessage.Header.fromObject({
          title: "",
          subtitle: "",
          hasMediaAttachment: !!(videoMessage || imageMessage),
          ...(videoMessage ? { videoMessage } : imageMessage ? { imageMessage } : {}),
        }),
        nativeFlowMessage: proto.Message.InteractiveMessage.NativeFlowMessage.fromObject({
          buttons: armados.map((b) => ({ name: b.name, buttonParamsJson: b.buttonParamsJson })),
          messageParamsJson:
            paramsHoja(armados, {
              titulo: tituloHoja || pie || "Menú",
              abrir: botonHoja || "☰ Ver opciones",
              limiteEnHilo,
              oferta,
            }) || undefined,
          messageVersion: 1,
        }),
      }),
    };

    const usarViewOnce = typeof viewOnce === "boolean" ? viewOnce : conViewOnce();
    let contenido = usarViewOnce ? { viewOnceMessage: { message: interactivo } } : interactivo;

    if (modo === "plantilla" && !usarViewOnce) {
      contenido = {
        messageContextInfo: {
          deviceListMetadata: {},
          deviceListMetadataVersion: 2,
          messageSecret: randomBytes(32),
        },
        templateMessage: {
          interactiveMessageTemplate: interactivo.interactiveMessage,
          templateId: "MENU-" + Date.now(),
        },
      };
    }

    avisarRender(contenido, { enGrupo: String(jid || "").endsWith("@g.us") });

    const armado = generateWAMessageFromContent(jid, contenido, {
      userJid: sock.user?.id,
      quoted: cita || undefined,
    });

    await sock.relayMessage(jid, armado.message, {
      messageId: armado.key.id,
      // UN solo <biz> completo, sacado del propio mensaje: sin él, el
      // teléfono tira la tarjeta sin avisar.
      additionalNodes: nodosDeContenido(jid, armado.message),
    });

    // Foto Live: el vídeo hijo va pegado a la tarjeta recién mandada,
    // antes de cualquier otro mensaje, para que WhatsApp lo funda con
    // la portada en una sola burbuja «LIVE».
    if (videoHijoFotoLive) {
      try {
        await enviarVideoHijoFotoLive(sock, jid, {
          videoMessage: videoHijoFotoLive,
          parentMessageKey: armado.key,
        });
      } catch (err) {
        log.warn("menu: el vídeo hijo Foto Live no salió (" + (err.message || err) + ")");
      }
    }

    // La lista va justo debajo de la tarjeta: es la primera hoja del menú.
    await mandarHoja();

    if (notaDeVoz && String(process.env.MENU_AUDIO || "") !== "off") {
      await mandarNotaDeVoz(sock, jid, citar);
    }

    return armado;
  } catch (err) {
    log.warn("menu: el envío nativo falló, se manda el texto (" + (err.message || err) + ")");
    try {
      return await sock.sendMessage(jid, { text: textoDeRespaldo(cuerpo, armados, prefijo) }, citar);
    } catch {
      return null;
    }
  }
}

/**
 * Nota de voz del menú.
 * Va DESPUÉS de la tarjeta y citada sobre ella, como en los bots de
 * referencia: así el audio queda «colgando» de la tarjeta y no suelto.
 * Si el asset no está o el envío falla, no rompe nada.
 */
export async function mandarNotaDeVoz(sock, jid, citar = undefined) {
  const audio = audioDelMenu();
  if (!audio) return false;
  try {
    await sock.sendMessage(
      jid,
      { audio: audio.buffer, mimetype: "audio/ogg; codecs=opus", ptt: true },
      citar,
    );
    return true;
  } catch (err) {
    log.warn("menu: la nota de voz no se pudo enviar (" + (err.message || err) + ")");
    return false;
  }
}

/**
 * Arma el contenido SIN enviarlo. Para las pruebas offline: se puede
 * comprobar el payload completo sin abrir WhatsApp.
 */
export function armarPayload({
  cuerpo = "",
  pie = "",
  botones = [],
  selector = null,
  videoMessage = null,
  imageMessage = null,
  fotoLive = false,
  todoEnTarjeta = false,
}) {
  // Igual que en `enviarMenu`: o todo dentro de la tarjeta (doble hoja), o el
  // selector en su lista aparte.
  const armados = armarBotones(
    todoEnTarjeta ? (botones || []).filter(Boolean) : repartirBotones(botones, selector).tarjeta,
  );
  const imagenFinal = imageMessage ? (fotoLive ? marcarImagenFotoLive(imageMessage) : imageMessage) : null;
  return {
    messageContextInfo: {
      deviceListMetadata: {},
      deviceListMetadataVersion: 2,
      messageSecret: randomBytes(32),
    },
    interactiveMessage: {
      body: { text: cuerpo },
      ...(pie ? { footer: { text: pie } } : {}),
      header: {
        title: "",
        hasMediaAttachment: !!(videoMessage || imagenFinal),
        ...(videoMessage ? { videoMessage } : {}),
        ...(imagenFinal ? { imageMessage: imagenFinal } : {}),
      },
      nativeFlowMessage: {
        buttons: armados,
        messageParamsJson: paramsHoja(armados, { titulo: pie || "Menú", oferta: tarjetaOferta() }),
        messageVersion: 1,
      },
    },
  };
}

/**
 * Arma un carrusel deslizable (`carouselMessage`) sin enviarlo.
 * Cada tarjeta debe traer `{ cuerpo, pie?, imageMessage?, videoMessage?, botones? }`.
 */
export function armarCarrusel({ cuerpo = "", pie = "", tarjetas = [] } = {}) {
  const cards = (tarjetas || []).map((t) => {
    const botones = armarBotones(t.botones || []);
    return {
      header: {
        title: t.titulo || "",
        subtitle: t.subtitulo || "",
        hasMediaAttachment: !!(t.imageMessage || t.videoMessage),
        ...(t.imageMessage ? { imageMessage: t.imageMessage } : {}),
        ...(t.videoMessage ? { videoMessage: t.videoMessage } : {}),
      },
      body: { text: t.cuerpo || "" },
      ...(t.pie ? { footer: { text: t.pie } } : {}),
      nativeFlowMessage: {
        buttons: botones.map((b) => ({ name: b.name, buttonParamsJson: b.buttonParamsJson })),
        messageVersion: 1,
      },
    };
  });

  return {
    messageContextInfo: {
      deviceListMetadata: {},
      deviceListMetadataVersion: 2,
      messageSecret: randomBytes(32),
    },
    interactiveMessage: proto.Message.InteractiveMessage.fromObject({
      header: { hasMediaAttachment: false },
      body: { text: cuerpo },
      ...(pie ? { footer: { text: pie } } : {}),
      carouselMessage: {
        cards,
        messageVersion: 1,
        carouselCardType: 1,
      },
    }),
  };
}

/**
 * Envía un carrusel deslizable de tarjetas interactivas (`carouselMessage`).
 * Si alguna tarjeta trae `imagen: Buffer`, se sube automáticamente antes
 * de construir el mensaje.
 */
export async function enviarCarrusel(sock, jid, { cuerpo = "", pie = "", tarjetas = [], cita = null } = {}) {
  if (!Array.isArray(tarjetas) || tarjetas.length === 0) return null;

  const preparadas = await Promise.all(
    tarjetas.map(async (t) => {
      let imageMessage = t.imageMessage || null;
      if (!imageMessage && Buffer.isBuffer(t.imagen) && t.imagen.length > 0) {
        const esJpeg = t.imagen[0] === 0xff && t.imagen[1] === 0xd8;
        const subida = await prepareWAMessageMedia(
          { image: t.imagen, mimetype: esJpeg ? "image/jpeg" : "image/png" },
          { upload: sock.waUploadToServer },
        );
        imageMessage = subida?.imageMessage || null;
      }
      return { ...t, imageMessage };
    }),
  );

  const payload = armarCarrusel({ cuerpo, pie, tarjetas: preparadas });
  avisarRender(payload, { enGrupo: String(jid || "").endsWith("@g.us") });
  const armado = generateWAMessageFromContent(jid, payload, {
    userJid: sock.user?.id,
    quoted: cita || undefined,
  });

  await sock.relayMessage(jid, armado.message, {
    messageId: armado.key.id,
    additionalNodes: nodosDeContenido(jid, armado.message),
  });

  return armado;
}

export default {
  enviarMenu,
  prepararVideoCabecera,
  repartirBotones,
  avisarRender,
  mandarNotaDeVoz,
  armarPayload,
  armarCarrusel,
  enviarCarrusel,
  armarBotones,
  textoDeRespaldo,
  modoMenu,
};
