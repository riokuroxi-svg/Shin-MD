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
//  fotolive.js — Foto Live / Motion Photo nativa de WhatsApp
//
//  Hace pasar un vídeo literalmente como una foto con insignia «LIVE»:
//    1. Envía el fotograma de portada como `imageMessage` marcado con
//       `contextInfo.pairedMediaType = MOTION_PHOTO_PARENT (5)`.
//    2. Envía el vídeo enlazado como hijo silencioso marcado con
//       `contextInfo.pairedMediaType = MOTION_PHOTO_CHILD (6)` y
//       `messageContextInfo.messageAssociation = {
//         associationType: MOTION_PHOTO (12),
//         parentMessageKey: fotoMsg.key,
//       }`.
//
//  WhatsApp fusiona ambos mensajes en una sola burbuja de imagen:
//  sin botón ▶ de vídeo ni etiqueta de descarga; al mantener pulsada
//  o abrir la imagen se reproduce el vídeo nativamente.
//
//  Todo usa enums nativos del WAProto oficial de Baileys 7.0.0-rc14.
// ═══════════════════════════════════════════════════════════════════

import { generateWAMessageFromContent, prepareWAMessageMedia, proto } from "baileys";
import { datosDelVideo } from "./menu-media.js";

export const PAIRED_MOTION_PARENT = proto.ContextInfo?.PairedMediaType?.MOTION_PHOTO_PARENT ?? 5;
export const PAIRED_MOTION_CHILD = proto.ContextInfo?.PairedMediaType?.MOTION_PHOTO_CHILD ?? 6;
export const ASSOC_MOTION_PHOTO = proto.MessageAssociation?.AssociationType?.MOTION_PHOTO ?? 12;

/**
 * Marca un `imageMessage` (suelto o en `interactiveMessage.header`)
 * como padre de una Foto Live (`pairedMediaType = MOTION_PHOTO_PARENT`).
 *
 * @param {object} imageMessage
 * @param {object|null} [contextInfo]
 * @returns {object}
 */
export function marcarImagenFotoLive(imageMessage, contextInfo = null) {
  return {
    ...imageMessage,
    contextInfo: {
      ...(imageMessage?.contextInfo || {}),
      ...(contextInfo || {}),
      pairedMediaType: PAIRED_MOTION_PARENT,
      statusSourceType: 0,
    },
  };
}

/**
 * Construye el payload del vídeo hijo (`MOTION_PHOTO_CHILD`) enlazado a
 * un mensaje padre (imagen normal o `interactiveMessage` con portada).
 * Incluye `motionPhotoPresentationOffsetMs` del esquema WAProto.
 *
 * @param {object} op
 * @param {object} op.videoMessage
 * @param {object|null} [op.parentMessageKey]
 * @param {boolean} [op.envolverAsociado=false] Envuelve en `associatedChildMessage`
 * @param {number}  [op.offsetMs=0]             Offset de presentación (ms)
 * @returns {object}
 */
export function armarVideoHijoFotoLive({
  videoMessage,
  parentMessageKey = null,
  envolverAsociado = false,
  offsetMs = 0,
} = {}) {
  const videoMarcado = {
    ...videoMessage,
    motionPhotoPresentationOffsetMs: Number.isFinite(offsetMs) ? offsetMs : 0,
    contextInfo: {
      ...(videoMessage?.contextInfo || {}),
      pairedMediaType: PAIRED_MOTION_CHILD,
      statusSourceType: 0,
    },
  };

  const messageContextInfo = {
    messageAssociation: {
      associationType: ASSOC_MOTION_PHOTO,
      ...(parentMessageKey ? { parentMessageKey } : {}),
    },
  };

  if (envolverAsociado) {
    return {
      associatedChildMessage: {
        message: { videoMessage: videoMarcado },
      },
      messageContextInfo,
    };
  }

  return {
    videoMessage: videoMarcado,
    messageContextInfo,
  };
}

/**
 * Construye los dos payloads (foto padre + vídeo hijo) sin enviar nada.
 * Función pura pensada para probarse contra `proto.Message.encode`.
 *
 * @param {object} op
 * @param {object} op.imageMessage
 * @param {object} op.videoMessage
 * @param {string} [op.caption]
 * @param {object} [op.parentMessageKey]
 * @param {object} [op.contextInfo]
 * @param {boolean} [op.envolverAsociado=false]
 * @returns {{fotoPayload: object, videoPayload: object}}
 */
export function armarFotoLive({
  imageMessage,
  videoMessage,
  caption = "",
  parentMessageKey = null,
  contextInfo = null,
  envolverAsociado = false,
} = {}) {
  const fotoPayload = {
    imageMessage: {
      ...marcarImagenFotoLive(imageMessage, contextInfo),
      ...(caption ? { caption } : {}),
    },
  };

  const videoPayload = armarVideoHijoFotoLive({
    videoMessage,
    parentMessageKey,
    envolverAsociado,
  });

  return { fotoPayload, videoPayload };
}

/**
 * Sube un vídeo MP4 para usarlo como hijo de Foto Live.
 *
 * @param {object} sock
 * @param {object} op
 * @param {Buffer} op.video
 * @param {Buffer|null} [op.miniatura]
 * @param {object|null} [op.datosVideo]
 * @returns {Promise<object|null>}
 */
export async function prepararVideoFotoLive(sock, { video, miniatura = null, datosVideo = null } = {}) {
  if (!Buffer.isBuffer(video) || video.length === 0) return null;
  const datos = datosVideo || datosDelVideo(video) || {};
  const media = await prepareWAMessageMedia(
    {
      video,
      mimetype: "video/mp4",
      ...(datos.seconds ? { seconds: datos.seconds } : {}),
      ...(datos.width && datos.height ? { width: datos.width, height: datos.height } : {}),
      ...(Buffer.isBuffer(miniatura) && miniatura.length > 0 ? { jpegThumbnail: miniatura } : {}),
    },
    { upload: sock.waUploadToServer },
  );
  return media?.videoMessage || null;
}

/**
 * Envía el vídeo hijo (`MOTION_PHOTO_CHILD`) asociado a `parentMessageKey`.
 *
 * @param {object} sock
 * @param {string} jid
 * @param {object} op
 * @param {object} op.videoMessage
 * @param {object} op.parentMessageKey
 * @param {boolean} [op.envolverAsociado=false]
 * @returns {Promise<object>}
 */
export async function enviarVideoHijoFotoLive(
  sock,
  jid,
  { videoMessage, parentMessageKey, envolverAsociado = false } = {},
) {
  const videoPayload = armarVideoHijoFotoLive({
    videoMessage,
    parentMessageKey,
    envolverAsociado,
  });
  const videoMsg = generateWAMessageFromContent(jid, videoPayload, {
    userJid: sock.user?.id || sock.user?.jid,
  });
  await sock.relayMessage(jid, videoMsg.message, {
    messageId: videoMsg.key.id,
  });
  return videoMsg;
}

/**
 * Envía un vídeo como Foto Live (Motion Photo) nativa de WhatsApp.
 *
 * @param {object} sock
 * @param {string} jid
 * @param {object} op
 * @param {Buffer} op.imagen           Portada JPEG/PNG en buena resolución
 * @param {Buffer} op.video            Buffer MP4 (H.264)
 * @param {string} [op.caption]        Texto al pie de la foto
 * @param {object} [op.cita]           Mensaje citado (WAMessage)
 * @param {Buffer} [op.miniatura]      Miniatura JPEG opcional para el vídeo
 * @param {object} [op.datosVideo]     { seconds, width, height } opcional
 * @param {object} [op.contextInfo]    ContextInfo extra (menciones, etc.)
 * @returns {Promise<{foto: object, video: object}>}
 */
export async function enviarFotoLive(sock, jid, op = {}) {
  const {
    imagen,
    video,
    caption = "",
    cita = null,
    miniatura = null,
    datosVideo = null,
    contextInfo = null,
  } = op;

  if (!Buffer.isBuffer(imagen) || imagen.length === 0) {
    throw new Error("fotolive: falta la imagen de portada");
  }
  if (!Buffer.isBuffer(video) || video.length === 0) {
    throw new Error("fotolive: falta el vídeo");
  }

  const datos = datosVideo || datosDelVideo(video) || {};
  const thumb = Buffer.isBuffer(miniatura) && miniatura.length > 0 ? miniatura : imagen;

  const [imgMedia, vidMedia] = await Promise.all([
    prepareWAMessageMedia(
      { image: imagen, mimetype: "image/jpeg" },
      { upload: sock.waUploadToServer },
    ),
    prepareWAMessageMedia(
      {
        video,
        mimetype: "video/mp4",
        ...(datos.seconds ? { seconds: datos.seconds } : {}),
        ...(datos.width && datos.height ? { width: datos.width, height: datos.height } : {}),
        jpegThumbnail: thumb,
      },
      { upload: sock.waUploadToServer },
    ),
  ]);

  if (!imgMedia?.imageMessage || !vidMedia?.videoMessage) {
    throw new Error("fotolive: no se pudo subir la imagen o el vídeo");
  }

  const { fotoPayload } = armarFotoLive({
    imageMessage: imgMedia.imageMessage,
    videoMessage: vidMedia.videoMessage,
    caption,
    contextInfo,
  });

  const fotoMsg = generateWAMessageFromContent(jid, fotoPayload, {
    userJid: sock.user?.id || sock.user?.jid,
    quoted: cita?.message && cita?.key ? cita : undefined,
  });

  await sock.relayMessage(jid, fotoMsg.message, {
    messageId: fotoMsg.key.id,
  });

  const { videoPayload } = armarFotoLive({
    imageMessage: imgMedia.imageMessage,
    videoMessage: vidMedia.videoMessage,
    parentMessageKey: fotoMsg.key,
  });

  const videoMsg = generateWAMessageFromContent(jid, videoPayload, {
    userJid: sock.user?.id || sock.user?.jid,
  });

  await sock.relayMessage(jid, videoMsg.message, {
    messageId: videoMsg.key.id,
  });

  return { foto: fotoMsg, video: videoMsg };
}

export default {
  PAIRED_MOTION_PARENT,
  PAIRED_MOTION_CHILD,
  ASSOC_MOTION_PHOTO,
  marcarImagenFotoLive,
  armarVideoHijoFotoLive,
  prepararVideoFotoLive,
  enviarVideoHijoFotoLive,
  armarFotoLive,
  enviarFotoLive,
};
