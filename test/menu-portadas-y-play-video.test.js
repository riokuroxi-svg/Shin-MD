/**
 * Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
 * Copyright (C) 2026 riokuroxi-svg
 * SPDX-License-Identifier: AGPL-3.0-only
 * Parte de Shin-MD. Mantener este header es obligatorio por AGPL.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { portadaPrincipalDelMenu, portadaDeCategoria } from "#menu-media";
import { extraerUrlVideoIzuka } from "#lib/play-fuentes";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RAIZ = path.resolve(__dirname, "..");

test("menu-media: portadaPrincipalDelMenu y portadaDeCategoria cargan las 4 imágenes HD de Waguri", () => {
  const principal = portadaPrincipalDelMenu();
  assert.ok(principal && Buffer.isBuffer(principal.buffer), "portada principal debe existir");
  assert.equal(principal.buffer[0], 0xff);
  assert.equal(principal.buffer[1], 0xd8);
  assert.match(principal.path, /waguri-main\.jpg$/);

  const anime = portadaDeCategoria("anime");
  const descargas = portadaDeCategoria("downloads");
  const juegos = portadaDeCategoria("games");
  const desconocida = portadaDeCategoria("inexistente");

  assert.match(anime.path, /waguri-pastel\.jpg$/);
  assert.match(descargas.path, /waguri-invierno\.jpg$/);
  assert.match(juegos.path, /waguri-pop\.jpg$/);
  assert.match(desconocida.path, /waguri-main\.jpg$/);

  const distintas = new Set([principal.path, anime.path, descargas.path, juegos.path]);
  assert.equal(distintas.size, 4, "deben usarse las 4 imágenes distintas entre menú principal y categorías");
});

test("cmds/main/menu.js: menú principal usa imagen normal HD (fotoLive: false), sin audio y submenús usan portadaDeCategoria", () => {
  const src = fs.readFileSync(path.join(RAIZ, "cmds/main/menu.js"), "utf8");
  assert.match(src, /fotoLive:\s*false/, "el menú principal no debe activar Foto Live por defecto");
  assert.doesNotMatch(src, /fotoLive:\s*!pideVideo/, "no debe reactivarse Foto Live en el menú principal");
  assert.doesNotMatch(src, /notaDeVoz:\s*true/, "el menú no debe enviar nota de voz por defecto");
  assert.match(src, /portadaDeCategoria\(matchedCat\)/, "submenús de categoría deben usar portadaDeCategoria");
});

test("play-fuentes: extraerUrlVideoIzuka prioriza itag muxed (22/18) y evita DASH video-only sin audio", () => {
  const respuestaNueva = {
    status: "True",
    result: {
      code: "0000",
      data: {
        title: "Video de prueba",
        medias: [
          { url: "None", quality: "1080p", locked: true, format: "1080p [.mp4]" },
          {
            url: "https://rr5.googlevideo.com/videoplayback?itag=136&mime=video%2Fmp4",
            quality: "720p",
            locked: false,
            format: "720p (25 MB) [.mp4]",
          },
          {
            url: "https://rr5.googlevideo.com/videoplayback?itag=135&mime=video%2Fmp4",
            quality: "480p",
            locked: false,
            format: "480p (13 MB) [.mp4]",
          },
          {
            url: "https://rr5.googlevideo.com/videoplayback?itag=18&mime=video%2Fmp4",
            quality: "360p",
            locked: false,
            format: "360p [.mp4]",
          },
          {
            url: "https://rr5.googlevideo.com/videoplayback?itag=140&mime=audio%2Fmp4",
            quality: "720p",
            locked: false,
            format: "3.29 MB [.m4a]",
          },
        ],
      },
    },
  };

  const elegido = extraerUrlVideoIzuka(respuestaNueva);
  assert.ok(elegido, "debe extraer URL del esquema nuevo result.data.medias");
  assert.match(elegido.url, /itag=18/, "debe elegir itag=18 (muxed con audio) y no itag=136 video-only");
  assert.equal(elegido.calidad, "360p");
  assert.equal(elegido.title, "Video de prueba");
});

test("play-fuentes: extraerUrlVideoIzuka conserva compatibilidad con formato antiguo y rechaza solo-audio", () => {
  const legado = extraerUrlVideoIzuka({
    result: { download_url: "https://cdn.example.com/video.mp4", title: "Demo" },
  });
  assert.equal(legado?.url, "https://cdn.example.com/video.mp4");
  assert.equal(legado?.calidad, "720p");

  const soloAudio = extraerUrlVideoIzuka({
    result: {
      data: {
        medias: [
          {
            url: "https://rr5.googlevideo.com/videoplayback?itag=140&mime=audio%2Fmp4",
            quality: "720p",
            locked: false,
            format: "3 MB [.m4a]",
          },
        ],
      },
    },
  });
  assert.equal(soloAudio, null, "no debe devolver pistas de solo audio como vídeo");
});
