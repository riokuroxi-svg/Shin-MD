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
//  descargaSegura.test.js — Los cuatro fallos, cada uno con su caso
//
//  Se levanta un servidor local que imita lo que hacen las APIs reales
//  cuando fallan. Nada de red: si el test necesita internet, no es un test.
// ═══════════════════════════════════════════════════════════════════

import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { promises as fsp } from "node:fs";

import {
  descargar,
  ErrorDescarga,
  limpiarTemporalesPropios,
  borrarTemporal,
} from "../src/lib/descargaSegura.js";

// Un PNG mínimo válido (1x1 transparente) para que los magic bytes funcionen.
const PNG_1x1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

// Relleno para superar MIN_BYTES sin depender de un binario grande.
const PNG_GRANDE = Buffer.concat([PNG_1x1, Buffer.alloc(4096, 0)]);

let servidor;
let base;

test.before(async () => {
  servidor = http.createServer((req, res) => {
    const url = req.url || "/";

    // 200 con HTML: el caso «la API caducó y contestó su página de error».
    if (url === "/html") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end("<!doctype html><h1>Enlace caducado</h1><p>Vuelve a intentarlo.</p>");
      return;
    }

    // 200 pero vacío: alojamiento que contesta y no manda nada.
    if (url === "/vacio") {
      res.writeHead(200, { "content-type": "image/png" });
      res.end(Buffer.alloc(0));
      return;
    }

    // 404 con cuerpo: el estado ya lo delata.
    if (url === "/404") {
      res.writeHead(404, { "content-type": "text/plain" });
      res.end("no existe");
      return;
    }

    // Anuncia un tamaño enorme: no se debe bajar ni un byte.
    if (url === "/enorme") {
      res.writeHead(200, {
        "content-type": "image/png",
        "content-length": String(500 * 1024 * 1024),
      });
      // `writeHead` sólo encola: las cabeceras salen con el primer write/end.
      // Sin flushHeaders, el cliente no ve nada y el test se colgaría por un
      // motivo que no tiene nada que ver con lo que se está probando.
      res.flushHeaders();
      return;
    }

    // Chunked mentiroso: no anuncia nada y manda de más.
    if (url === "/goteo") {
      res.writeHead(200, { "content-type": "image/png" });
      res.flushHeaders();
      const trozo = Buffer.alloc(64 * 1024, 0);
      let enviado = 0;
      const timer = setInterval(() => {
        enviado += trozo.length;
        if (enviado > 5 * 1024 * 1024 || res.destroyed) {
          clearInterval(timer);
          res.end();
          return;
        }
        res.write(trozo);
      }, 1);
      res.on("close", () => clearInterval(timer));
      return;
    }

    // Respuesta que tarda: el reloj tiene que cortar.
    if (url === "/lento") {
      setTimeout(() => {
        if (!res.destroyed) {
          res.writeHead(200, { "content-type": "image/png" });
          res.end(PNG_GRANDE);
        }
      }, 5000);
      return;
    }

    if (url === "/redireccion") {
      res.writeHead(302, { location: "http://localhost:1/privado" }); res.end(); return;
    }
    if (url === "/sin-firma") {
      res.writeHead(200, { "content-type": "application/octet-stream" });
      res.end(Buffer.alloc(4096, 65)); return;
    }

    // El caso bueno.
    if (url === "/bien") {
      res.writeHead(200, { "content-type": "image/png", "content-length": String(PNG_GRANDE.length) });
      res.end(PNG_GRANDE);
      return;
    }

    res.writeHead(500);
    res.end();
  });

  await new Promise((ok) => servidor.listen(0, "127.0.0.1", ok));
  base = `http://127.0.0.1:${servidor.address().port}`;
});

test.after(async () => {
  await limpiarTemporalesPropios();
  // Sin esto, una conexión a medio abrir deja `close()` esperando para siempre.
  servidor.closeAllConnections?.();
  await new Promise((ok) => servidor.close(ok));
});

test("un archivo de verdad se descarga y se reconoce por sus bytes", async () => {
  const r = await descargar(`${base}/bien`);
  assert.equal(r.tipo, "png");
  assert.ok(r.bytes >= PNG_GRANDE.length);
  const datos = await fsp.readFile(r.ruta);
  assert.equal(datos.length, PNG_GRANDE.length);
  assert.deepEqual(datos.subarray(0, 8), PNG_1x1.subarray(0, 8), "los primeros bytes son PNG");
  await borrarTemporal(r.ruta);
});

test("HTML con estado 200 se rechaza: es un error disfrazado, no un archivo", async () => {
  await assert.rejects(
    () => descargar(`${base}/html`),
    (err) => {
      assert.ok(err instanceof ErrorDescarga);
      assert.equal(err.paso, "tipo");
      // Se informa la cabecera tal cual: «text/html» dice más que «html».
      assert.equal(err.extra.tipo, "text/html");
      assert.match(err.resumen, /text\/html/);
      return true;
    },
  );
});

test("una respuesta vacía no pasa por archivo", async () => {
  await assert.rejects(
    () => descargar(`${base}/vacio`),
    (err) => {
      assert.equal(err.paso, "tamano");
      assert.equal(err.extra.demasiadoGrande, false);
      return true;
    },
  );
});

test("un 404 se detecta por el estado, sin escribir nada", async () => {
  await assert.rejects(
    () => descargar(`${base}/404`),
    (err) => {
      assert.equal(err.paso, "estado");
      assert.equal(err.extra.status, 404);
      return true;
    },
  );
});

test("si anuncia 500 MB no se baja ni un byte", async () => {
  const t0 = Date.now();
  await assert.rejects(
    () => descargar(`${base}/enorme`, { maxBytes: 10 * 1024 * 1024 }),
    (err) => {
      assert.equal(err.paso, "tamano");
      assert.equal(err.extra.demasiadoGrande, true);
      return true;
    },
  );
  assert.ok(Date.now() - t0 < 2000, "tiene que cortar antes de descargar");
});

test("si no anuncia el tamaño, el tope se aplica en vuelo", async () => {
  await assert.rejects(
    () => descargar(`${base}/goteo`, { maxBytes: 256 * 1024 }),
    (err) => {
      assert.equal(err.paso, "tamano");
      return true;
    },
  );
});

test("una descarga colgada se corta por reloj y se explica", async () => {
  await assert.rejects(
    () => descargar(`${base}/lento`, { timeoutMs: 300 }),
    (err) => {
      assert.equal(err.paso, "tiempo");
      assert.match(err.resumen, /tardó demasiado/);
      return true;
    },
  );
});

test("si se piden extensiones concretas, se respetan", async () => {
  await assert.rejects(
    () => descargar(`${base}/bien`, { permitidos: ["mp3", "mp4"] }),
    (err) => {
      assert.equal(err.paso, "tipo");
      assert.deepEqual(err.extra.esperados, ["mp3", "mp4"]);
      return true;
    },
  );
});

test("un enlace que no es http(s) no llega ni a la red", async () => {
  await assert.rejects(
    () => descargar("file:///etc/passwd"),
    (err) => {
      assert.equal(err.paso, "red");
      return true;
    },
  );
});

test("un fallo no deja temporales tirados", async () => {
  for (const ruta of ["/html", "/vacio", "/404"]) {
    await descargar(`${base}${ruta}`).catch(() => {});
  }
  const { rutaTemporalBase } = await import("../src/lib/descargaSegura.js");
  const quedan = await fsp.readdir(rutaTemporalBase).catch(() => []);
  assert.equal(quedan.length, 0, `no debería quedar nada: ${quedan.join(", ")}`);
});

test("una lista de formatos permitidos rechaza archivos sin firma reconocible", async () => {
  await assert.rejects(descargar(`${base}/sin-firma`, { permitidos: ["mp3"] }), (e) => e.paso === "tipo");
});

test("la lista blanca se comprueba antes de seguir cada redirección", async () => {
  const comprobadas = [];
  await assert.rejects(descargar(`${base}/redireccion`, {
    validarUrl: (url) => { comprobadas.push(url); return url.startsWith(base + "/"); },
  }), (e) => e.paso === "red");
  assert.deepEqual(comprobadas, [`${base}/redireccion`, "http://localhost:1/privado"]);
});
