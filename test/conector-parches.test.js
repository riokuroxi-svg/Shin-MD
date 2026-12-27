/**
 * Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
 * Copyright (C) 2026 riokuroxi-svg
 * SPDX-License-Identifier: AGPL-3.0-only
 * Parte de Shin-MD. Mantener este header es obligatorio por AGPL.
 */
// ═══════════════════════════════════════════════════════════════════
//  conector-parches.test.js — El conector queda en el estado que
//  el bot espera.
//
//  `scripts/patch-baileys.cjs` aplica a Baileys los arreglos que la
//  librería todavía no publica. Esto vigila tres cosas:
//
//   1. Que en la copia instalada no falte ningún parche PARA SU VERSIÓN, y
//      que no quede puesto ninguno que la librería ya traiga (el error de
//      mantenimiento que el catálogo existe para impedir).
//   2. Que el script sea idempotente y que se niegue a escribir a
//      medias cuando el ancla no está (versión nueva de Baileys).
//   3. Que los arreglos que se pueden ejercitar sin red funcionen de
//      verdad: el ack de los estados, el reenvío de multimedia y el
//      aislamiento de transacciones.
// ═══════════════════════════════════════════════════════════════════

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

import { downloadMediaMessage, buildAckStanza } from "baileys";
import { addTransactionCapability } from "baileys/lib/Utils/auth-utils.js";

const require = createRequire(import.meta.url);
const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const script = path.join(raiz, "scripts", "patch-baileys.cjs");
const lib = path.join(raiz, "node_modules", "baileys", "lib");

const ARCHIVOS = {
  utils: path.join(lib, "Utils", "companion-reg-client-utils.js"),
  socket: path.join(lib, "Socket", "socket.js"),
  recv: path.join(lib, "Socket", "messages-recv.js"),
  messages: path.join(lib, "Utils", "messages.js"),
  auth: path.join(lib, "Utils", "auth-utils.js"),
};

const leer = (f) => fs.readFileSync(f, "utf8");
const hash = (f) => crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex");

// ─── Estado de la copia instalada ──────────────────────────────────

test("en la copia instalada no falta ningún parche para su versión", () => {
  const r = spawnSync(process.execPath, [script, "--check"], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr || r.stdout);
  assert.match(r.stdout, /no falta ningún parche/);
  assert.match(r.stdout, /retirados por la librería/);
});

test("cada parche activo deja su marca, y ninguno se queda donde la librería ya lo trae", () => {
  const { abrirAlmacen, estadoParches } = require(script);
  abrirAlmacen(lib);
  const { version, filas } = estadoParches(lib);

  const activos = filas.filter((f) => f.estado === "aplicado" || f.estado === "pendiente");
  assert.ok(activos.length >= 1, `con baileys ${version} el catálogo no debería estar vacío`);

  for (const f of activos) {
    const [archivo, marca] = f.marca;
    assert.ok(leer(archivo).includes(marca), `falta "${marca}" (parche ${f.id}) en ${path.basename(archivo)}`);
    const check = spawnSync(process.execPath, ["--check", archivo], { encoding: "utf8" });
    assert.equal(check.status, 0, `${path.basename(archivo)}: ${check.stderr}`);
  }

  // Ni un parche retirado puede seguir puesto: sería aplicar dos veces el
  // mismo arreglo, que es el fallo que este catálogo existe para evitar.
  // Sólo se comprueban las marcas que únicamente puede escribir este script;
  // en los parches con `marcaUnica: false` el texto es también de la librería
  // y la ausencia no probaría nada.
  for (const f of filas.filter((x) => x.estado === "librería" || x.estado === "bloqueado")) {
    if (f.marcaUnica === false) continue;
    const [archivo, marca] = f.marca;
    assert.ok(!leer(archivo).includes(marca), `el parche ${f.id} ya no debe estar en ${path.basename(archivo)}`);
  }
});

test("volver a ejecutarlo no cambia ni un byte (idempotencia)", () => {
  const antes = Object.fromEntries(Object.entries(ARCHIVOS).map(([k, f]) => [k, hash(f)]));
  const r = spawnSync(process.execPath, [script], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr || r.stdout);
  const despues = Object.fromEntries(Object.entries(ARCHIVOS).map(([k, f]) => [k, hash(f)]));
  assert.deepEqual(despues, antes);
  assert.match(r.stdout, /ya aplicado/);
});

// ─── Atomicidad del instalador ─────────────────────────────────────
//
// El riesgo real no es que un parche suelto se equivoque, sino que el
// instalador aplique seis, falle en el séptimo y deje el conector a medias:
// eso se ve sano y falla de formas raras. Estas pruebas montan un árbol
// prístino de Baileys en un temporal y comprueban que el resultado siempre es
// "los ocho o ninguno".

const PAQUETE = "@whiskeysockets/baileys@7.0.0-rc14";

/**
 * Versión de Baileys que instala este repositorio. Los árboles de prueba se
 * bajan de esa versión: si el pin cambia, las pruebas cambian con él.
 */
function versionPinneada() {
  const pkg = JSON.parse(fs.readFileSync(path.join(raiz, "package.json"), "utf8"));
  const m = /@whiskeysockets\/baileys@(.+)$/.exec(pkg.dependencies?.baileys || "");
  return m ? m[1] : null;
}

/** Baja la versión fijada en package.json y la deja en un temporal. */
function arbolDeLaVersionFijada() {
  const version = versionPinneada();
  return version ? arbolPristino(`@whiskeysockets/baileys@${version}`) : null;
}

/** Baja el tarball de Baileys y lo descomprime en un temporal. */
function arbolPristino(paquete = PAQUETE) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "shin-baileys-"));
  const packDir = path.join(dir, "pack");
  fs.mkdirSync(packDir);

  const intentos = [
    ["npm", ["pack", "--offline", "--pack-destination", packDir, paquete]],
    ["npm", ["pack", "--pack-destination", packDir, paquete]],
  ];
  let tgz = null;
  for (const [cmd, args] of intentos) {
    const r = spawnSync(cmd, args, { encoding: "utf8", cwd: dir });
    if (r.status === 0) {
      tgz = fs.readdirSync(packDir).find((f) => f.endsWith(".tgz"));
      if (tgz) break;
    }
  }
  if (!tgz) {
    fs.rmSync(dir, { recursive: true, force: true });
    return null;
  }

  const r = spawnSync("tar", ["xzf", path.join(packDir, tgz), "-C", dir], { encoding: "utf8" });
  if (r.status !== 0) {
    fs.rmSync(dir, { recursive: true, force: true });
    return null;
  }
  return { dir, lib: path.join(dir, "package", "lib") };
}

/** Huella de los cinco archivos que toca el instalador. */
function huellas(lib) {
  const rutas = {
    utils: path.join(lib, "Utils", "companion-reg-client-utils.js"),
    socket: path.join(lib, "Socket", "socket.js"),
    recv: path.join(lib, "Socket", "messages-recv.js"),
    messages: path.join(lib, "Utils", "messages.js"),
    auth: path.join(lib, "Utils", "auth-utils.js"),
    send: path.join(lib, "Socket", "messages-send.js"),
  };
  return Object.fromEntries(Object.entries(rutas).map(([k, f]) => [k, hash(f)]));
}

function correrInstalador(args, env = {}) {
  return spawnSync(process.execPath, [script, ...args], {
    encoding: "utf8",
    env: { ...process.env, ...env },
  });
}

test("si un parche falla, NINGUNO queda escrito (todo o nada)", (t) => {
  const arbol = arbolPristino();
  if (!arbol) return t.skip("no hay tarball de Baileys disponible");

  try {
    // El parche 8 es el último de la fila: con el diseño anterior, los siete
    // primeros ya estarían en disco cuando este fallara.
    const auth = path.join(arbol.lib, "Utils", "auth-utils.js");
    const original = fs.readFileSync(auth, "utf8");
    const roto = original.replace(
      "const txStorage = new AsyncLocalStorage();",
      "const txStorage = new AsyncLocalStorageQueYaNoSeLlamaAsi();"
    );
    assert.notEqual(roto, original, "el ancla del parche 8 debe existir en el árbol prístino");
    fs.writeFileSync(auth, roto, "utf8");

    const antes = huellas(arbol.lib);
    const r = correrInstalador(["--lib", arbol.lib]);

    assert.equal(r.status, 1, "el install debía fallar");
    assert.match(r.stderr, /no se escribió ningún archivo/);
    assert.deepEqual(huellas(arbol.lib), antes, "ninguno de los seis archivos puede cambiar");
  } finally {
    fs.rmSync(arbol.dir, { recursive: true, force: true });
  }
});

test("un parche que rompería la sintaxis tampoco escribe nada", (t) => {
  const arbol = arbolPristino();
  if (!arbol) return t.skip("no hay tarball de Baileys disponible");

  try {
    // Los anclas siguen ahí, pero el archivo no parsea: la fase de validación
    // corre ANTES de escribir, así que la instalación debe quedar intacta.
    const socket = path.join(arbol.lib, "Socket", "socket.js");
    fs.appendFileSync(socket, "\nfunction (\n", "utf8");

    const antes = huellas(arbol.lib);
    const r = correrInstalador(["--lib", arbol.lib]);

    assert.equal(r.status, 1);
    assert.match(r.stderr, /sintaxis inválida/);
    assert.deepEqual(huellas(arbol.lib), antes);
  } finally {
    fs.rmSync(arbol.dir, { recursive: true, force: true });
  }
});

test("si la prueba de humo falla después de escribir, se revierte todo", (t) => {
  const arbol = arbolPristino();
  if (!arbol) return t.skip("no hay tarball de Baileys disponible");

  try {
    // Árbol aislado: no puede importar sus dependencias, así que el humo se
    // omite por diseño. Se fuerza un fallo para ejercitar la reversión.
    const antes = huellas(arbol.lib);
    const r = correrInstalador(["--lib", arbol.lib], { SHIN_PATCH_TEST_FALLO_SMOKE: "1" });

    assert.equal(r.status, 1, "debía fallar");
    assert.match(r.stderr, /se revirtieron 6 archivo/);
    assert.deepEqual(huellas(arbol.lib), antes, "la instalación debe quedar byte a byte como estaba");
  } finally {
    fs.rmSync(arbol.dir, { recursive: true, force: true });
  }
});

test("en un árbol prístino antiguo aplica los ocho parches y la segunda pasada no toca nada", (t) => {
  const arbol = arbolPristino();
  if (!arbol) return t.skip("no hay tarball de Baileys disponible");

  try {
    const antes = huellas(arbol.lib);

    const r1 = correrInstalador(["--lib", arbol.lib]);
    assert.equal(r1.status, 0, r1.stderr || r1.stdout);
    assert.match(r1.stdout, /escritos 6 de 6 archivos/);

    const despues = huellas(arbol.lib);
    for (const k of Object.keys(antes)) {
      assert.notEqual(despues[k], antes[k], `${k} debía cambiar`);
    }

    // --check reconoce el estado…
    const check = correrInstalador(["--check", "--lib", arbol.lib]);
    assert.equal(check.status, 0, check.stderr);
    assert.match(check.stdout, /no falta ningún parche/);

    // …y una segunda aplicación no escribe ni un byte.
    const r2 = correrInstalador(["--lib", arbol.lib]);
    assert.equal(r2.status, 0);
    assert.match(r2.stdout, /nada que escribir/);
    assert.deepEqual(huellas(arbol.lib), despues);
  } finally {
    fs.rmSync(arbol.dir, { recursive: true, force: true });
  }
});

// ─── Retirada automática: no parchear lo que la librería ya trae ───
//
// Este bloque existe por un error concreto de mantenimiento: se escribieron
// siete parches para fallos que la versión publicada ya traía arreglados, y
// se descubrió al aplicar el instalador sobre la versión nueva y verlo
// abortar. La prueba fija el comportamiento que lo impide.

test("sobre la versión fijada, el instalador no toca lo que la librería ya trae", (t) => {
  const arbol = arbolDeLaVersionFijada();
  if (!arbol) return t.skip("no hay tarball de Baileys disponible");

  try {
    const antes = huellas(arbol.lib);
    const r = correrInstalador(["--lib", arbol.lib]);
    assert.equal(r.status, 0, r.stderr || r.stdout);

    // El informe dice, parche a parche, qué pasa con cada uno.
    assert.match(r.stdout, /resumen: 1 por aplicar, 9 retirados por la librería, 10 en el catálogo/);
    assert.match(r.stdout, /lo trae la librería desde/);

    // Y sólo se escribe el archivo del parche que sigue haciendo falta.
    assert.match(r.stdout, /escritos 1 de 6 archivos/);
    const despues = huellas(arbol.lib);
    assert.equal(despues.socket, antes.socket, "socket.js no debe tocarse con una versión que ya trae esos arreglos");
    assert.equal(despues.recv, antes.recv, "messages-recv.js tampoco");
    assert.equal(despues.auth, antes.auth, "auth-utils.js tampoco");
    assert.equal(despues.utils, antes.utils, "companion-reg-client-utils.js tampoco");
    assert.equal(despues.send, antes.send, "messages-send.js tampoco");
    assert.notEqual(despues.messages, antes.messages, "messages.js sí: el 403 sigue sin estar arriba");
  } finally {
    fs.rmSync(arbol.dir, { recursive: true, force: true });
  }
});

test("una versión futura retira todavía más parches, sin romper el install", (t) => {
  const arbol = arbolDeLaVersionFijada();
  if (!arbol) return t.skip("no hay tarball de Baileys disponible");

  try {
    // Se simula la próxima publicación subiendo el número de versión en el
    // árbol. No hace falta que el código cambie: lo que se prueba es que el
    // instalador se adapta a la versión en vez de exigir sus anclas.
    const pkg = path.join(arbol.dir, "package", "package.json");
    const datos = JSON.parse(fs.readFileSync(pkg, "utf8"));
    datos.version = "9.0.0";
    fs.writeFileSync(pkg, JSON.stringify(datos, null, 2), "utf8");

    const r = correrInstalador(["--lib", arbol.lib]);
    assert.equal(r.status, 0, r.stderr || r.stdout);
    assert.match(r.stdout, /librería instalada: baileys 9\.0\.0/);
    assert.match(r.stdout, /9 retirados por la librería/);

    const check = correrInstalador(["--check", "--lib", arbol.lib]);
    assert.equal(check.status, 0, check.stderr);
  } finally {
    fs.rmSync(arbol.dir, { recursive: true, force: true });
  }
});

test("si la versión dice que ya está arreglado pero el sondeo no lo encuentra, avisa", (t) => {
  const arbol = arbolDeLaVersionFijada();
  if (!arbol) return t.skip("no hay tarball de Baileys disponible");

  try {
    // Se borra del árbol la implementación que el catálogo espera encontrar:
    // la versión sigue diciendo 7.3.1, así que el parche se retira igual, pero
    // el informe tiene que avisar de que hay que releer la librería.
    const socket = path.join(arbol.lib, "Socket", "socket.js");
    const original = fs.readFileSync(socket, "utf8");
    fs.writeFileSync(socket, original.replace(/rotated adv secret on companion_reg_refresh/g, "x"), "utf8");

    const r = correrInstalador(["--lib", arbol.lib]);
    assert.equal(r.status, 0, r.stderr || r.stdout);
    assert.match(r.stdout, /el sondeo no lo encuentra: revisar/);
  } finally {
    fs.rmSync(arbol.dir, { recursive: true, force: true });
  }
});

// ─── El reemplazo, en pequeño ──────────────────────────────────────

test("replaceOnce trabaja en memoria: nunca toca el disco por su cuenta", (t) => {
  const { abrirAlmacen, replaceOnce, ErrorDeParche } = require(script);
  const arbol = arbolPristino();
  if (!arbol) return t.skip("no hay tarball de Baileys disponible");

  try {
    const almacen = abrirAlmacen(arbol.lib);
    const ruta = almacen.FILES.socket;
    const enDisco = fs.readFileSync(ruta, "utf8");

    // Ancla que no existe: lanza y no escribe.
    assert.throws(
      () => replaceOnce(ruta, "ESTA_CADENA_NO_EXISTE_EN_BAILEYS", "x", "prueba"),
      (e) => e instanceof ErrorDeParche && /ancla no encontrada/.test(e.message)
    );
    assert.equal(fs.readFileSync(ruta, "utf8"), enDisco, "el archivo del disco no se toca");

    // Ancla repetida: tampoco adivina cuál reemplazar.
    assert.throws(() => replaceOnce(ruta, "ws.on(", "x", "ambigua"), /ancla ambigua/);
    assert.equal(fs.readFileSync(ruta, "utf8"), enDisco);

    // Ancla real: el cambio queda EN MEMORIA hasta confirmar().
    const ancla = "getNextPreKeysNode, makeEventBuffer, makeNoiseHandler, promiseTimeout";
    assert.ok(enDisco.includes(ancla), "el árbol prístino debe traer el ancla");
    replaceOnce(ruta, ancla, ancla + ", marcaDePrueba", "prueba");
    assert.equal(fs.readFileSync(ruta, "utf8"), enDisco, "seguimos sin escribir en disco");
    assert.ok(almacen.leer(ruta).includes("marcaDePrueba"), "el cambio vive en memoria");
    assert.equal(almacen.modificados().length, 1);
  } finally {
    fs.rmSync(arbol.dir, { recursive: true, force: true });
  }
});

// ─── Ack de los estados ────────────────────────────────────────────

test("un <status> se ackea con class=status, que es lo que espera el servidor", () => {
  const stanza = buildAckStanza(
    { tag: "status", attrs: { id: "3A2069ED", from: "5215574370309@s.whatsapp.net", type: "media" } },
    undefined,
    "5215500000000:4@s.whatsapp.net"
  );
  assert.equal(stanza.tag, "ack");
  assert.equal(stanza.attrs.id, "3A2069ED");
  assert.equal(stanza.attrs.to, "5215574370309@s.whatsapp.net");
  assert.equal(stanza.attrs.class, "status");
  assert.equal(stanza.attrs.type, "media");
});

// ─── Reenvío de multimedia caducada ────────────────────────────────

// Baileys >= 7.0.2 sólo descarga desde hosts de multimedia de WhatsApp: si la
// `url` del mensaje apunta a otro sitio se rechaza antes de hacer la petición
// (GHSA-j837-5w38-8ccf y GHSA-cwvh-p3gm-x27q). Por eso un servidor local ya no
// sirve para ejercitar el reenvío: se intercepta `fetch` y se simula la
// respuesta del host real, que es lo único que cambia en la prueba.
const MEDIA_URL = "https://mmg.whatsapp.net/v/t62.7118-24/1/media.enc";

/** Intercepta la descarga y devuelve el estado pedido, contando las visitas. */
function interceptarDescarga(estado) {
  const visitas = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url) => {
    visitas.push(String(url));
    return new Response("no", { status: estado });
  };
  return {
    visitas,
    cerrar: () => {
      globalThis.fetch = original;
    },
  };
}

function mensajeConImagen(url) {
  return {
    key: { remoteJid: "120363000000000000@g.us", id: "M1", fromMe: false },
    message: {
      imageMessage: {
        url,
        mediaKey: crypto.randomBytes(32),
        mimetype: "image/jpeg",
        fileEncSha256: crypto.randomBytes(32),
        fileSha256: crypto.randomBytes(32),
        fileLength: 3,
      },
    },
  };
}

for (const estado of [404, 410, 403]) {
  test(`con la URL caducada (${estado}) se pide el reenvío en vez de fallar`, async () => {
    const srv = interceptarDescarga(estado);
    try {
      let pedidos = 0;
      const ctx = {
        logger: { info() {}, warn() {}, error() {}, debug() {}, trace() {} },
        reuploadRequest: async () => {
          pedidos++;
          throw new Error("reenvío pedido");
        },
      };

      await assert.rejects(
        () => downloadMediaMessage(mensajeConImagen(MEDIA_URL), "buffer", {}, ctx),
        /reenvío pedido/
      );
      assert.equal(pedidos, 1, "debía pedir el reenvío de la multimedia");
      assert.equal(srv.visitas.length, 1);
    } finally {
      srv.cerrar();
    }
  });
}

test("un error que no es de URL caducada no pide reenvío", async () => {
  const srv = interceptarDescarga(500);
  try {
    let pedidos = 0;
    const ctx = {
      logger: { info() {}, warn() {}, error() {}, debug() {}, trace() {} },
      reuploadRequest: async () => {
        pedidos++;
        return mensajeConImagen(MEDIA_URL);
      },
    };

    await assert.rejects(() => downloadMediaMessage(mensajeConImagen(MEDIA_URL), "buffer", {}, ctx));
    assert.equal(pedidos, 0);
  } finally {
    srv.cerrar();
  }
});

// ─── Transacciones de la sesión ────────────────────────────────────

function almacenDePrueba() {
  const datos = {};
  return {
    datos,
    async get() {
      return {};
    },
    async set(obj) {
      Object.assign(datos, obj);
    },
  };
}

const loggerMudo = { trace() {}, debug() {}, info() {}, warn() {}, error() {} };

test("dos almacenes no comparten la transacción (aislamiento del AsyncLocalStorage)", async () => {
  const A = almacenDePrueba();
  const B = almacenDePrueba();
  const storeA = addTransactionCapability(A, loggerMudo, { maxCommitRetries: 1, delayBetweenTriesMs: 1 });
  const storeB = addTransactionCapability(B, loggerMudo, { maxCommitRetries: 1, delayBetweenTriesMs: 1 });

  await storeA.transaction(async () => {
    // B abre su propia transacción DENTRO de la de A.
    await storeB.transaction(async () => {
      await storeB.set({ session: { "1.1": { de: "B" } } });
    }, "kb");
    await storeA.set({ session: { "2.2": { de: "A" } } });
  }, "ka");

  assert.deepEqual(Object.keys(B.datos.session), ["1.1"], "B guarda lo suyo en su almacén");
  assert.deepEqual(Object.keys(A.datos.session), ["2.2"], "A no se queda con lo de B");
});

test("la transacción anidada del MISMO almacén sigue reutilizando el contexto", async () => {
  const A = almacenDePrueba();
  const store = addTransactionCapability(A, loggerMudo, { maxCommitRetries: 1, delayBetweenTriesMs: 1 });

  await store.transaction(async () => {
    await store.set({ session: { "1.1": { x: 1 } } });
    await store.transaction(async () => {
      await store.set({ session: { "2.2": { y: 2 } } });
    }, "k2");
  }, "k1");

  // Si la anidada no reutilizara el contexto, el segundo set iría por el
  // camino sin transacción y el primero se perdería al commitear.
  assert.deepEqual(Object.keys(A.datos.session).sort(), ["1.1", "2.2"]);
});
