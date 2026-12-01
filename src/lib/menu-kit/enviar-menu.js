/**
 * Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
 * Copyright (C) 2026 riokuroxi-svg
 * SPDX-License-Identifier: AGPL-3.0-only
 * Parte de Shin-MD. Mantener este header es obligatorio por AGPL.
 */
// ═══════════════════════════════════════════════════════════════════
//  enviar-menu.js — EL menú. Uno solo, en un solo sitio.
//
//  Reemplaza las cinco rutas que había (v1 imagen, v2 texto, v3 vídeo,
//  v4 dashboard, v5 tarjeta) y las copias de `menu-card.js`.
//
//  UNA sola burbuja:
//     vídeo en bucle (gifPlayback) + texto + botones nativos + oferta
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
//     MENU_VIDEO_PATH / MENU_AUDIO_PATH       assets propios
// ═══════════════════════════════════════════════════════════════════

import { randomBytes } from "node:crypto";
import { generateWAMessageFromContent, prepareWAMessageMedia, proto } from "baileys";
import { nodosInteractivos } from "#lib/wa-nodes";
import log from "#logger";
import {
  datosDelVideo,
  videoDelMenu,
  miniaturaDelMenu,
  portadaPrincipalDelMenu,
  portadaLiveDelMenu,
  portadaDelMenu,
  audioDelMenu,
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
  if (["clasico", "clásico", "buttons", "legacy"].includes(v)) return "clasico";
  if (["plantilla", "template", "compatible"].includes(v)) return "plantilla";
  if (["fotolive", "livephoto", "live"].includes(v)) return "fotolive";
  return "moderno";
}

/**
 * Controla si el vídeo de cabecera viaja como GIF animado en bucle
 * (`gifPlayback: true`) — efecto «imagen en movimiento» sin botón ▶
 * ni descarga manual. Activo por defecto; apágalo con `MENU_GIF=off`.
 */
export function gifActivo() {
  const v = String(process.env.MENU_GIF || "").trim().toLowerCase();
  if (["off", "0", "false", "no"].includes(v)) return false;
  return true;
}

/**
 * Controla si la tarjeta interactiva principal empareja el vídeo MP4
 * como Foto Live (Motion Photo `pairedMediaType: 5/6` + `associationType: 12`).
 * Activo por defecto cuando el llamador pide `fotoLive: true`; apágalo
 * globalmente con `MENU_FOTOLIVE=off`.
 */
export function fotoLiveActivo() {
  const v = String(process.env.MENU_FOTOLIVE || "").trim().toLowerCase();
  if (["off", "0", "false", "no"].includes(v)) return false;
  return true;
}

/**
 * Tipo de cabecera preferida para la tarjeta interactiva:
 *   - "imagen" (defecto): portada HD nítida sin círculo «GIF» ni botón ▶
 *   - "video"  (MENU_MEDIA=video): vídeo en bucle (`gifPlayback: true`)
 */
export function mediaMenu() {
  const v = String(process.env.MENU_MEDIA || "").trim().toLowerCase();
  if (["video", "vídeo", "gif"].includes(v)) return "video";
  return "imagen";
}

function conViewOnce() {
  return String(process.env.MENU_VIEWONCE || "").trim() === "1";
}

/* ── La cabecera de vídeo ─────────────────────────────────────────── */

/**
 * Prepara el vídeo como cabecera animada.
 * Devuelve `videoMessage` con medidas, gifPlayback y miniatura real, o null.
 */
async function prepararVideo(sock) {
  const video = videoDelMenu();
  if (!video) return null;

  try {
    const datos = video.datos || datosDelVideo(video.buffer) || {};
    const miniatura = miniaturaDelMenu() || portadaLiveDelMenu()?.buffer || null;
    const comoGif = gifActivo();

    const media = await prepareWAMessageMedia(
      {
        video: video.buffer,
        // gifPlayback:true + miniatura JPEG real de un fotograma visible
        // hace que WhatsApp lo trate como GIF animado en bucle silencioso,
        // evitando el recuadro blanco + botón ▶ + descarga manual.
        // Para volver a vídeo normal con ▶: MENU_GIF=off.
        gifPlayback: comoGif,
        ...(comoGif ? { gifAttribution: proto.Message.VideoMessage.Attribution.NONE } : {}),
        mimetype: "video/mp4",
        // Sin estos tres, el teléfono pinta la tarjeta como archivo.
        ...(datos.seconds ? { seconds: datos.seconds } : {}),
        ...(datos.width && datos.height ? { width: datos.width, height: datos.height } : {}),
        ...(miniatura ? { jpegThumbnail: miniatura } : {}),
      },
      { upload: sock.waUploadToServer },
    );
    return media?.videoMessage || null;
  } catch (err) {
    log.warn("menu: no se pudo preparar el vídeo (" + (err.message || err) + ")");
    return null;
  }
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

/* ── La tarjeta del menú ──────────────────────────────────────────── */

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
    oferta: ofertaOp = undefined,
    media: mediaOp = null,
    imagen: imagenCustom = null,
    fotoLive = false,
    viewOnce = undefined,
    asociado = false,
  } = op;

  const citar = cita ? { quoted: cita } : undefined;

  // Si viene un selector, entra como primer botón (lista desplegable).
  const lista = selector ? [{ text: selector.title || "📂 Categorías", sections: selector.sections }, ...botones] : botones;
  const armados = armarBotones(lista);

  // ── Sin botones o apagados: texto con las opciones escritas ──
  if (!armados.length || String(process.env.MENU_BOTONES || "") === "off") {
    return sock.sendMessage(jid, { text: textoDeRespaldo(cuerpo, armados, prefijo) }, citar);
  }

  // ── Canales: no admiten botones de ninguna forma ──
  if (typeof jid === "string" && jid.endsWith("@newsletter")) {
    return sock.sendMessage(jid, { text: textoDeRespaldo(cuerpo, armados, prefijo) }, citar);
  }

  const modo = modoMenu();

  // ── Modo clásico: lo manda la librería (ella pone su nodo biz) ──
  if (modo === "clasico") {
    const soloRapidos = armados.every((b) => b.name === "quick_reply");
    if (soloRapidos) {
      const clasicos = armados.map((b) => {
        const p = JSON.parse(b.buttonParamsJson);
        return { text: p.display_text, id: String(p.id) };
      });
      await sock.sendMessage(jid, { text: cuerpo, footer: pie || undefined, buttons: clasicos }, citar);
      if (notaDeVoz && String(process.env.MENU_AUDIO || "") !== "off") await mandarNotaDeVoz(sock, jid, citar);
      return true;
    }
    // Con listas o enlaces el clásico perdería opciones: sigue el moderno.
  }

  try {
    const tipoMedia = mediaOp || mediaMenu();
    const usarFotoLive = Boolean(fotoLive && tipoMedia === "imagen" && fotoLiveActivo());
    let videoMessage = null;
    let imageMessage = null;
    let videoLiveMessage = null;

    if (tipoMedia === "video") {
      videoMessage = await prepararVideo(sock);
      imageMessage = videoMessage ? null : await prepararPortada(sock, imagenCustom);
    } else if (usarFotoLive) {
      const vidFuente = videoDelMenu();
      const mini = miniaturaDelMenu() || portadaLiveDelMenu()?.buffer || null;
      const [portadaSubida, videoHijoSubido] = await Promise.all([
        prepararPortada(sock, imagenCustom),
        vidFuente
          ? prepararVideoFotoLive(sock, {
              video: vidFuente.buffer,
              miniatura: mini,
              datosVideo: vidFuente.datos,
            }).catch((err) => {
              log.warn("menu: no se pudo preparar el vídeo Foto Live (" + (err.message || err) + ")");
              return null;
            })
          : Promise.resolve(null),
      ]);
      imageMessage = portadaSubida;
      videoLiveMessage = imageMessage ? videoHijoSubido : null;
      if (imageMessage && videoLiveMessage) {
        imageMessage = marcarImagenFotoLive(imageMessage);
      }
      if (!imageMessage) {
        videoMessage = await prepararVideo(sock);
      }
    } else {
      imageMessage = await prepararPortada(sock, imagenCustom);
      videoMessage = imageMessage ? null : await prepararVideo(sock);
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
          ...(videoMessage ? { videoMessage } : {}),
          ...(imageMessage ? { imageMessage } : {}),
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

    const armado = generateWAMessageFromContent(jid, contenido, {
      userJid: sock.user?.id,
      quoted: cita || undefined,
    });

    await sock.relayMessage(jid, armado.message, {
      messageId: armado.key.id,
      // UN solo <biz> completo. Sin él, el teléfono tira el mensaje sin avisar.
      additionalNodes: nodosInteractivos(jid, { ai: true }),
    });

    // Vídeo hijo Foto Live: aislado en try/catch para que, si falla, la
    // tarjeta interactiva principal (portada HD + botones + 🏷️) siga intacta.
    if (videoLiveMessage) {
      try {
        await enviarVideoHijoFotoLive(sock, jid, {
          videoMessage: videoLiveMessage,
          parentMessageKey: armado.key,
          envolverAsociado: Boolean(asociado),
        });
      } catch (err) {
        log.warn("menu: vídeo hijo Foto Live no salió (" + (err.message || err) + ")");
      }
    }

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
}) {
  const lista = selector ? [{ text: selector.title || "Categorías", sections: selector.sections }, ...botones] : botones;
  const armados = armarBotones(lista);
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
  const armado = generateWAMessageFromContent(jid, payload, {
    userJid: sock.user?.id,
    quoted: cita || undefined,
  });

  await sock.relayMessage(jid, armado.message, {
    messageId: armado.key.id,
    additionalNodes: nodosInteractivos(jid, { ai: true }),
  });

  return armado;
}

export default {
  enviarMenu,
  mandarNotaDeVoz,
  armarPayload,
  armarCarrusel,
  enviarCarrusel,
  armarBotones,
  textoDeRespaldo,
  gifActivo,
  fotoLiveActivo,
  modoMenu,
  mediaMenu,
};
