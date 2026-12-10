/**

· Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
· Copyright (C) 2026 riokuroxi-svg
· SPDX-License-Identifier: AGPL-3.0-only
·
· Este archivo está protegido. El uso de IA, traducción, refactorización o
· reescritura de código NO exime de las obligaciones de la licencia AGPL-3.0.
· Ver archivo NOTICE para más detalles.
  */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const raiz = path.resolve(import.meta.dirname, "..");
const instalador = fs.readFileSync(path.join(raiz, "install.sh"), "utf8")
  .split("# ───────────────────────── argumentos ─────────────────────────")[0];
const arranque = fs.readFileSync(path.join(raiz, "shin.sh"), "utf8")
  .split("# ─────────────────────── argumentos ───────────────────────")[0];

// Se cargan las funciones reales, sin ejecutar el despachador de acciones.
// Los gestores se sustituyen por funciones: nunca se modifica el sistema.
function ejecutar(codigo, { bootstrap = false } = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "shin-permisos-"));
  try {
    const r = spawnSync("bash", ["-c", `${bootstrap ? arranque : instalador}\n${codigo}`], {
      cwd: tmp,
      encoding: "utf8",
      timeout: 10_000,
      env: { ...process.env, HOME: tmp, SHIN_NO_INSTALAR: "0", SHIN_PERMITIR_PAQUETAS: "0", NO_COLOR: "1" },
    });
    return { status: r.status, salida: `${r.stdout || ""}${r.stderr || ""}` };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

for (const gestor of ["pkg", "brew"]) {
  test(`${gestor}: usuario normal sin sudo puede instalar con autorización explícita`, () => {
    const r = ejecutar(`
GESTOR=${gestor}; SUDO=""; PEDIR_CONFIRMACION=1
SHIN_PERMITIR_PAQUETAS=1
id() { echo 10123; }
puedo_instalar_sistema && pedir_permiso git
`);
    assert.equal(r.status, 0, r.salida);
  });
  test(`${gestor}: root no se usa aunque se autoricen paquetes`, () => {
    const r = ejecutar(`
GESTOR=${gestor}; SUDO=""; SHIN_PERMITIR_PAQUETAS=1
id() { echo 0; }
if puedo_instalar_sistema; then exit 80; fi
`);
    assert.equal(r.status, 0, r.salida);
  });
}

for (const plataforma of ["termux", "alpine", "macos"]) {
  test(`${plataforma}: SHIN_NO_INSTALAR bloquea también la preparación de Node`, () => {
    const r = ejecutar(`
PLATAFORMA=${plataforma}; GESTOR=pkg; SUDO=""; ARQ_SIS=x86_64
SHIN_NO_INSTALAR=1; PEDIR_CONFIRMACION=0
node_sirve() { return 1; }
hay() { return 1; }
instalar_paquete_sistema() { echo NO_DEBIA_INSTALAR; return 1; }
asegurar_node
`);
    assert.notEqual(r.status, 0);
    assert.doesNotMatch(r.salida, /NO_DEBIA_INSTALAR/);
  });
}

test("los extras de Termux respetan SHIN_NO_INSTALAR", () => {
  const r = ejecutar(`
TERMUX_VERSION=0.118.3; SHIN_NO_INSTALAR=1; GESTOR=pkg; SUDO=""
hay() { [ "$1" = pkg ]; }
pkg() { echo NO_DEBIA_INSTALAR; }
extras_termux
`);
  assert.equal(r.status, 0, r.salida);
  assert.doesNotMatch(r.salida, /NO_DEBIA_INSTALAR/);
});

test("un fallo de pkg conserva el código y muestra el motivo real", () => {
  const r = ejecutar(`
GESTOR=pkg; SUDO=""; SHIN_PERMITIR_PAQUETAS=1
id() { echo 10123; }
pkg() { echo 'E: repositorio no disponible' >&2; return 42; }
instalar_paquete_sistema git
`);
  assert.equal(r.status, 42, r.salida);
  assert.match(r.salida, /repositorio no disponible/);
});

test("el arranque no sobrescribe Termux con la distribución Linux anfitriona", () => {
  const r = ejecutar(`
TERMUX_VERSION=0.118.3; PREFIX=/data/data/com.termux/files/usr
detectar_entorno
printf 'TERMUX=%s ENTORNO=%s\\n' "$TERMUX" "$ENTORNO"
`, { bootstrap: true });
  assert.equal(r.status, 0, r.salida);
  assert.match(r.salida, /TERMUX=1 ENTORNO=Termux/);
});

test("Git fallido termina con instrucciones, no con un cierre silencioso", () => {
  const r = ejecutar(`
GESTOR=pkg; SUDO=""; SHIN_PERMITIR_PAQUETAS=1; PEDIR_CONFIRMACION=0
hay() { [ "$1" != git ]; }
id() { echo 10123; }
pkg() { echo 'E: paquete git inaccesible' >&2; return 42; }
if ! asegurar_git; then echo INSTRUCCIONES_MANUALES; fi
`);
  assert.equal(r.status, 0, r.salida);
  assert.match(r.salida, /INSTRUCCIONES_MANUALES/);
  assert.match(r.salida, /paquete git inaccesible/);
});

for (const gestor of ["pkg", "brew", "apt", "apk"]) {
  test(`${gestor}: prohibición explícita gana a --yes y a la autorización`, () => {
    const r = ejecutar(`
GESTOR=${gestor}; SUDO=sudo; PEDIR_CONFIRMACION=0
SHIN_NO_INSTALAR=1; SHIN_PERMITIR_PAQUETAS=1
if puedo_instalar_sistema; then exit 80; fi
if pedir_permiso git; then exit 81; fi
if instalar_paquete_sistema git; then exit 82; fi
`);
    assert.equal(r.status, 0, r.salida);
  });
}

test("Alpine sin terminal ni autorización tampoco instala Node mediante apk", () => {
  const r = ejecutar(`
PLATAFORMA=alpine; GESTOR=apk; SUDO=""; ARQ_SIS=x86_64
SHIN_NO_INSTALAR=0; PEDIR_CONFIRMACION=0
node_sirve() { return 1; }
hay() { return 1; }
id() { echo 0; }
instalar_paquete_sistema() { echo NO_DEBIA_INSTALAR; return 1; }
asegurar_node
`);
  assert.notEqual(r.status, 0);
  assert.doesNotMatch(r.salida, /NO_DEBIA_INSTALAR/);
});

function bootstrapMinimo({ downloader = false, bash = false, variables = {}, args = [] } = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "shin-arranque-minimo-"));
  try {
    const bin = path.join(tmp, "bin");
    fs.mkdirSync(bin);
    for (const orden of ["uname", "sed", "head", "grep", "mktemp", "mkdir", "rm", "cut", "sha256sum", ...(downloader ? ["curl"] : []), ...(bash ? ["bash"] : [])]) {
      const r = spawnSync("sh", ["-c", `command -v ${orden}`], { encoding: "utf8" });
      assert.equal(r.status, 0);
      fs.symlinkSync(r.stdout.trim(), path.join(bin, orden));
    }
    fs.writeFileSync(path.join(bin, "id"), "#!/bin/sh\necho 10123\n", { mode: 0o755 });
    fs.writeFileSync(path.join(bin, "pkg"), `#!/bin/sh\necho INVOCACION_PKG\nexit 42\n`, { mode: 0o755 });
    fs.writeFileSync(path.join(tmp, "install.sh"), "echo NO_EJECUTAR\n");
    const hash = spawnSync("sha256sum", [path.join(tmp, "install.sh")], { encoding: "utf8" }).stdout.split(" ")[0];
    fs.writeFileSync(path.join(tmp, "SHA256SUMS"), `${hash}  install.sh\n`);
    const sh = spawnSync("sh", ["-c", "command -v sh"], { encoding: "utf8" }).stdout.trim();
    const r = spawnSync(sh, [path.join(raiz, "shin.sh"), ...args], {
      cwd: tmp, encoding: "utf8", timeout: 10_000,
      env: { ...process.env, HOME: tmp, PATH: bin, PREFIX: tmp, TERMUX_VERSION: "0.118.3", SHIN_BASE_URL: `file://${tmp}`, SHIN_NO_INSTALAR: "0", SHIN_PERMITIR_PAQUETAS: "0", ...variables },
    });
    return { status: r.status, salida: `${r.stdout || ""}${r.stderr || ""}` };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

for (const [caso, opciones] of [
  ["SHIN_NO_INSTALAR", { variables: { SHIN_NO_INSTALAR: "1", SHIN_PERMITIR_PAQUETAS: "1" } }],
  ["--dry-run", { variables: { SHIN_PERMITIR_PAQUETAS: "1" }, args: ["--dry-run"] }],
  ["sin autorización ni terminal", {}],
]) {
  test(`el arranque sin curl respeta ${caso}`, () => {
    const r = bootstrapMinimo(opciones);
    assert.notEqual(r.status, 0, r.salida);
    assert.doesNotMatch(r.salida, /INVOCACION_PKG/);
    assert.match(r.salida, /Hace falta curl/);
  });
}

test("el arranque sin bash explica la dependencia sin ejecutar el instalador", () => {
  const r = bootstrapMinimo({ downloader: true });
  assert.notEqual(r.status, 0, r.salida);
  assert.match(r.salida, /necesita bash/);
  assert.doesNotMatch(r.salida, /NO_EJECUTAR|INVOCACION_PKG/);
});

for (const vacio of [false, true]) {
  test(`el verificador ${vacio ? "rechaza un archivo sin pruebas" : "cuenta las pruebas también en Node 26"}`, () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "shin-runner-"));
    try {
      fs.mkdirSync(path.join(tmp, "test"));
      fs.writeFileSync(path.join(tmp, "test", "caso.test.js"), vacio ? "// sin pruebas\n" :
        "const { test } = require('node:test'); test('caso mínimo', () => {});\n");
      const r = spawnSync(process.execPath, [path.join(raiz, "scripts", "run-tests.mjs")], {
        cwd: tmp, encoding: "utf8", timeout: 10_000, env: process.env,
      });
      if (vacio) assert.notEqual(r.status, 0, r.stdout);
      else {
        assert.equal(r.status, 0, r.stdout);
        assert.match(r.stdout, /1\/1 pruebas/);
        // Un archivo con pruebas omitidas no está vacío ni ha fallado.
        fs.writeFileSync(path.join(tmp, "test", "caso.test.js"),
          "const { test } = require('node:test'); test('opcional', { skip: 'sin herramienta' }, () => {});\n");
        const omitida = spawnSync(process.execPath, [path.join(raiz, "scripts", "run-tests.mjs")], {
          cwd: tmp, encoding: "utf8", timeout: 10_000, env: process.env,
        });
        assert.equal(omitida.status, 0, omitida.stdout);
        assert.match(omitida.stdout, /0\/1 pruebas/);
        assert.match(omitida.stdout, /1 omitidas/);
      }
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
}

// Un bootstrap antiguo puede instalar Node sin actualizar sus bibliotecas.
test("pkg actualiza el entorno completo una sola vez antes de instalar herramientas", () => {
  const r = ejecutar(`
GESTOR=pkg; SUDO=""; SHIN_PERMITIR_PAQUETAS=1; PEDIR_CONFIRMACION=0
id() { echo 10123; }
pkg() { printf 'PKG:%s\\n' "$*" >> "$HOME/llamadas"; }
instalar_paquete_sistema git
instalar_paquete_sistema nodejs-lts npm
cat "$HOME/llamadas"
`);
  assert.equal(r.status, 0, r.salida);
  const llamadas = r.salida.split("\n").filter((l) => l.startsWith("PKG:"));
  assert.equal(llamadas[0], "PKG:update");
  assert.match(llamadas[1], /^PKG:upgrade -y .*--force-confold.*--no-remove$/);
  assert.deepEqual(llamadas.slice(2), ["PKG:install -y git", "PKG:install -y nodejs-lts npm"]);
});

for (const fase of ["update", "upgrade"]) {
  test(`si pkg ${fase} falla, no instala paquetes ni reintenta la actualización dentro del mismo proceso`, () => {
    const r = ejecutar(`
GESTOR=pkg; SUDO=""; SHIN_PERMITIR_PAQUETAS=1; PEDIR_CONFIRMACION=0
id() { echo 10123; }
pkg() { echo "PKG:$*"; [ "$1" != ${fase} ] || return 42; }
if instalar_paquete_sistema nodejs-lts npm; then exit 80; fi
if instalar_paquete_sistema nodejs npm; then exit 81; fi
`);
    assert.equal(r.status, 0, r.salida);
    assert.doesNotMatch(r.salida, /PKG:install/);
    assert.equal((r.salida.match(new RegExp(`PKG:${fase}`, "g")) || []).length, 1);
  });
}

test("rechazar la actualización de Termux no instala paquetes", () => {
  const r = ejecutar(`
GESTOR=pkg; SUDO=""; SHIN_PERMITIR_PAQUETAS=1
id() { echo 10123; }
pedir_permiso() { return 1; }
pkg() { echo NO_DEBIA_EJECUTAR; }
if instalar_paquete_sistema git; then exit 80; fi
`);
  assert.equal(r.status, 0, r.salida);
  assert.doesNotMatch(r.salida, /NO_DEBIA_EJECUTAR/);
});

test("el error real del cargador de Node se muestra cuando el entorno sigue roto", () => {
  const r = ejecutar(`
PLATAFORMA=termux; GESTOR=pkg; SUDO=""; SHIN_NO_INSTALAR=1
hay() { [ "$1" = node ] || [ "$1" = npm ]; }
node() { echo 'CANNOT LINK EXECUTABLE node: cannot locate symbol __hash_memory' >&2; return 1; }
asegurar_node
`);
  assert.notEqual(r.status, 0);
  assert.match(r.salida, /CANNOT LINK EXECUTABLE node: cannot locate symbol __hash_memory/);
  assert.match(r.salida, /pkg update && pkg upgrade/);
});

test("un Node sano con npm presente no actualiza Termux innecesariamente", () => {
  const r = ejecutar(`
PLATAFORMA=termux; GESTOR=pkg; SUDO=""; SHIN_PERMITIR_PAQUETAS=1
node_sirve() { return 0; }
hay() { return 0; }
comprobar_npm_minimo() { return 0; }
pkg() { echo NO_DEBIA_EJECUTAR; }
asegurar_node
`);
  assert.equal(r.status, 0, r.salida);
  assert.doesNotMatch(r.salida, /NO_DEBIA_EJECUTAR/);
});

test("si actualizar las bibliotecas repara Node Current, no intenta sustituirlo por LTS", () => {
  const r = ejecutar(`
PLATAFORMA=termux; GESTOR=pkg; SUDO=""; SHIN_PERMITIR_PAQUETAS=1
id() { echo 10123; }
node_sirve() { [ "$TERMUX_PAQUETES_ESTADO" = listo ]; }
hay() { return 0; }
node() { echo 26.13.1; }
comprobar_npm_minimo() { return 0; }
pkg() { echo "PKG:$*"; [ "$1" != install ]; }
asegurar_node
`);
  assert.equal(r.status, 0, r.salida);
  assert.match(r.salida, /PKG:upgrade/);
  assert.doesNotMatch(r.salida, /PKG:install|instalando nodejs-lts/);
});
