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
//  myinstants.test.js — Sin red: se inyecta un `fetch` de mentira
// ═══════════════════════════════════════════════════════════════════

import test from "node:test";
import assert from "node:assert/strict";

import {
  buscar,
  esUrlMyInstants,
  interpretarEnlace,
  primero,
  ErrorMyInstants,
} from "../src/services/myinstants.js";

/** Respuesta falsa con la misma forma que la de `fetch`. */
function respuesta(cuerpo, { status = 200, tipo = "application/json" } = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (k) => (k.toLowerCase() === "content-type" ? tipo : null) },
    json: async () => {
      if (typeof cuerpo === "string") throw new SyntaxError("JSON inválido");
      return cuerpo;
    },
  };
}

const API_OK = {
  count: 10,
  next: null,
  previous: null,
  results: [
    {
      name: "Vine Boom",
      slug: "vine-boom-sound-70972",
      sound: "https://www.myinstants.com/media/sounds/vine-boom.mp3",
      description: "boom",
      image: null,
      tags: "",
    },
    {
      name: "Sus",
      slug: "sus",
      sound: "https://www.myinstants.com/media/sounds/sus.mp3",
      description: "",
      image: null,
      tags: "",
    },
  ],
};

// ─── lista blanca de hosts ──────────────────────────────────────────

test("acepta myinstants.com por https y rechaza el resto", () => {
  assert.ok(esUrlMyInstants("https://www.myinstants.com/media/sounds/x.mp3"));
  assert.ok(esUrlMyInstants("https://myinstants.com/media/sounds/x.mp3"));
  assert.ok(esUrlMyInstants("https://es.myinstants.com/x")); // subdominio de idioma
});

test("rechaza el truco de dominios que sólo terminan igual", () => {
  // Este es el fallo clásico: endsWith sin el punto delante.
  assert.ok(!esUrlMyInstants("https://evilmyinstants.com/media/sounds/x.mp3"));
  assert.ok(!esUrlMyInstants("https://myinstants.com.evil.io/x.mp3"));
});

test("rechaza http: y esquemas raros", () => {
  assert.ok(!esUrlMyInstants("http://www.myinstants.com/media/sounds/x.mp3"));
  assert.ok(!esUrlMyInstants("file:///etc/passwd"));
  assert.ok(!esUrlMyInstants("javascript:alert(1)"));
  assert.ok(!esUrlMyInstants("no es una url"));
  assert.ok(!esUrlMyInstants(null));
});

// ─── interpretar el enlace que pega el usuario ──────────────────────

test("un enlace directo al MP3 se acepta tal cual", () => {
  const r = interpretarEnlace("https://www.myinstants.com/media/sounds/vine-boom.mp3");
  assert.equal(r.directo, "https://www.myinstants.com/media/sounds/vine-boom.mp3");
});

test("un enlace de la PÁGINA se detecta y se dice que hay que resolverlo", () => {
  // Este es el enlace que copia el usuario desde el navegador. Si se
  // descargara, bajaría HTML creyendo que es audio.
  const r = interpretarEnlace("https://www.myinstants.com/en/instant/vine-boom-sound-70972/");
  assert.equal(r.requiereResolucion, true);
  assert.equal(r.slug, "vine-boom-sound-70972");
});

test("un enlace de MyInstants que no es ni sonido ni página se explica, no se ignora", () => {
  assert.throws(
    () => interpretarEnlace("https://www.myinstants.com/en/trending/"),
    (e) => e instanceof ErrorMyInstants && e.paso === "enlace",
  );
});

test("un enlace de otro sitio se rechaza sin intentar bajarlo", () => {
  assert.throws(() => interpretarEnlace("https://example.com/x.mp3"), ErrorMyInstants);
});

// ─── búsqueda ───────────────────────────────────────────────────────

test("buscar devuelve nombre, URL directa y página", async () => {
  const r = await buscar("vine", { fetchImpl: async () => respuesta(API_OK) });
  assert.equal(r.length, 2);
  assert.equal(r[0].nombre, "Vine Boom");
  assert.equal(r[0].url, "https://www.myinstants.com/media/sounds/vine-boom.mp3");
  assert.equal(r[0].pagina, "https://www.myinstants.com/en/instant/vine-boom-sound-70972/");
});

test("buscar respeta el límite pedido", async () => {
  const r = await buscar("vine", { limite: 1, fetchImpl: async () => respuesta(API_OK) });
  assert.equal(r.length, 1);
});

test("buscar descarta resultados cuya URL no es de MyInstants", async () => {
  const conBasura = {
    results: [
      { name: "bueno", slug: "b", sound: "https://www.myinstants.com/media/sounds/b.mp3" },
      { name: "malo", slug: "m", sound: "https://evil.example/x.mp3" },
      { name: "sin url", slug: "s" },
    ],
  };
  const r = await buscar("x", { fetchImpl: async () => respuesta(conBasura) });
  assert.equal(r.length, 1, "sólo sobrevive el que tiene URL válida");
  assert.equal(r[0].nombre, "bueno");
});

test("buscar exige que se escriba algo", async () => {
  await assert.rejects(() => buscar("   "), (e) => e.paso === "entrada");
  await assert.rejects(() => buscar(""), (e) => e.paso === "entrada");
});

test("buscar codifica la consulta (espacios, acentos, símbolos)", async () => {
  let urlVista = "";
  await buscar("omae wa mou shindeiru", {
    fetchImpl: async (u) => {
      urlVista = u;
      return respuesta(API_OK);
    },
  });
  assert.ok(urlVista.includes("name=omae%20wa%20mou%20shindeiru"), urlVista);
  assert.ok(!urlVista.includes(" "), "no puede haber espacios crudos en la URL");
});

test("buscar distingue red caída, estado HTTP y respuesta no-JSON", async () => {
  await assert.rejects(
    () => buscar("x", { fetchImpl: async () => { throw new TypeError("fetch failed"); } }),
    (e) => e.paso === "red",
  );
  await assert.rejects(
    () => buscar("x", { fetchImpl: async () => respuesta({}, { status: 503 }) }),
    (e) => e.paso === "estado" && e.message.includes("503"),
  );
  // Un portal cautivo devuelve 200 con HTML: hay que detectarlo por cabecera.
  await assert.rejects(
    () => buscar("x", { fetchImpl: async () => respuesta("<html>", { tipo: "text/html" }) }),
    (e) => e.paso === "tipo",
  );
  await assert.rejects(
    () => buscar("x", { fetchImpl: async () => respuesta("no es json") }),
    (e) => e.paso === "json",
  );
});

test("buscar aguanta una respuesta sin `results` sin reventar", async () => {
  const r = await buscar("x", { fetchImpl: async () => respuesta({ count: 0 }) });
  assert.deepEqual(r, []);
});

test("primero devuelve el mejor resultado o avisa de que no hay nada", async () => {
  const uno = await primero("vine", { fetchImpl: async () => respuesta(API_OK) });
  assert.equal(uno.nombre, "Vine Boom");

  await assert.rejects(
    () => primero("zzz", { fetchImpl: async () => respuesta({ results: [] }) }),
    (e) => e.paso === "vacio",
  );
});

test("rechaza puertos arbitrarios y credenciales incrustadas en URLs", () => {
  for (const url of ["https://www.myinstants.com:8443/media/sounds/a.mp3", "https://usuario:clave@www.myinstants.com/media/sounds/a.mp3"]) {
    assert.equal(esUrlMyInstants(url), false);
  }
});
