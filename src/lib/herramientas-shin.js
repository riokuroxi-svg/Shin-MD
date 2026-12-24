/**
 * Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
 * Copyright (C) 2026 riokuroxi-svg
 * SPDX-License-Identifier: AGPL-3.0-only
 */
// ═══════════════════════════════════════════════════════════════════
//  herramientas-shin.js — núcleo de la caja de herramientas de Shin
//
//  Funciones puras, sin red, sin claves y sin `eval`. Los comandos solo
//  se encargan de presentar el resultado con botones nativos.
// ═══════════════════════════════════════════════════════════════════

import { createHash, randomInt } from "node:crypto";

/** Calculadora segura: analizador recursivo, nunca evalúa código. */
export function evaluarExpresion(entrada) {
  const texto = String(entrada || "").trim();
  if (!texto) throw new Error("escribe una cuenta, por ejemplo: 2 + 3 * 4");
  if (texto.length > 300) throw new Error("la cuenta es demasiado larga (máx. 300 caracteres)");

  const tokens = [];
  let i = 0;
  while (i < texto.length) {
    const c = texto[i];
    if (/\s/.test(c)) { i++; continue; }
    if (/[0-9.]/.test(c)) {
      const m = texto.slice(i).match(/^\d+(?:\.\d+)?/);
      if (!m) throw new Error(`número mal escrito cerca de «${texto.slice(i, i + 10)}»`);
      tokens.push({ tipo: "num", valor: Number(m[0]) });
      i += m[0].length;
      continue;
    }
    if (/[a-z]/i.test(c)) {
      const m = texto.slice(i).match(/^[a-z]+/i);
      tokens.push({ tipo: "id", valor: m[0].toLowerCase() });
      i += m[0].length;
      continue;
    }
    if ("+-*/^%(),".includes(c)) { tokens.push({ tipo: "op", valor: c }); i++; continue; }
    throw new Error(`carácter no permitido: «${c}»`);
  }

  let pos = 0;
  const actual = () => tokens[pos];
  const consumir = () => tokens[pos++];
  const esperar = (valor) => {
    const t = actual();
    if (!t || t.valor !== valor) throw new Error(`falta «${valor}» en la cuenta`);
    return consumir();
  };

  const CONSTANTES = { pi: Math.PI, e: Math.E };
  const FUNCIONES = {
    sqrt: { args: 1, fn: (x) => Math.sqrt(x) },
    abs: { args: 1, fn: (x) => Math.abs(x) },
    round: { args: 1, fn: (x) => Math.round(x) },
    floor: { args: 1, fn: (x) => Math.floor(x) },
    ceil: { args: 1, fn: (x) => Math.ceil(x) },
    log: { args: 1, fn: (x) => Math.log(x) },
    min: { args: 2, fn: (a, b) => Math.min(a, b) },
    max: { args: 2, fn: (a, b) => Math.max(a, b) },
    pow: { args: 2, fn: (a, b) => a ** b },
  };

  function expresion() {
    let v = termino();
    while (actual() && (actual().valor === "+" || actual().valor === "-")) {
      const op = consumir().valor;
      const d = termino();
      v = op === "+" ? v + d : v - d;
    }
    return v;
  }
  function termino() {
    let v = potencia();
    while (actual() && ["*", "/", "%"].includes(actual().valor)) {
      const op = consumir().valor;
      const d = potencia();
      if ((op === "/" || op === "%") && d === 0) throw new Error("no se puede dividir entre cero");
      v = op === "*" ? v * d : op === "/" ? v / d : v % d;
    }
    return v;
  }
  function potencia() {
    const base = unario();
    if (actual()?.valor === "^") { consumir(); return base ** potencia(); }
    return base;
  }
  function unario() {
    if (actual()?.valor === "+") { consumir(); return unario(); }
    if (actual()?.valor === "-") { consumir(); return -unario(); }
    return primario();
  }
  function primario() {
    const t = actual();
    if (!t) throw new Error("la cuenta quedó incompleta");
    if (t.tipo === "num") { consumir(); return t.valor; }
    if (t.tipo === "id") {
      consumir();
      if (t.valor in CONSTANTES) return CONSTANTES[t.valor];
      const f = FUNCIONES[t.valor];
      if (!f) throw new Error(`no conozco «${t.valor}»`);
      esperar("(");
      const args = [expresion()];
      for (let n = 1; n < f.args; n++) { esperar(","); args.push(expresion()); }
      esperar(")");
      return f.fn(...args);
    }
    if (t.valor === "(") {
      consumir();
      const v = expresion();
      esperar(")");
      return v;
    }
    throw new Error(`no esperaba «${t.valor}»`);
  }

  const resultado = expresion();
  if (pos !== tokens.length) throw new Error(`sobra «${tokens[pos].valor}» al final`);
  if (!Number.isFinite(resultado)) throw new Error("el resultado no es un número finito");
  return Number(resultado.toPrecision(12));
}

const ALFABETOS = {
  full: "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%&*+-_?",
  facil: "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789",
  pin: "0123456789",
};

/** Generador criptográfico: randomInt evita el sesgo de módulo. */
export function generarClave({ longitud = 20, modo = "full" } = {}) {
  const n = Number(longitud);
  if (!Number.isInteger(n) || n < 6 || n > 64) throw new Error("la longitud debe estar entre 6 y 64");
  const abc = ALFABETOS[modo] || ALFABETOS.full;
  let salida = "";
  for (let k = 0; k < n; k++) salida += abc[randomInt(0, abc.length)];
  return salida;
}

const TABLAS = {
  longitud: { base: "m", unidades: { mm: 0.001, cm: 0.01, m: 1, km: 1000, in: 0.0254, ft: 0.3048, mi: 1609.344 } },
  masa: { base: "kg", unidades: { mg: 1e-6, g: 0.001, kg: 1, oz: 0.028349523125, lb: 0.45359237, t: 1000 } },
  tiempo: { base: "s", unidades: { ms: 0.001, s: 1, min: 60, h: 3600, d: 86400, sem: 604800 } },
  datos: { base: "B", unidades: { b: 0.125, B: 1, KB: 1024, MB: 1024 ** 2, GB: 1024 ** 3, TB: 1024 ** 4 } },
  area: { base: "m2", unidades: { cm2: 1e-4, m2: 1, ha: 10000, km2: 1e6, ft2: 0.09290304 } },
};
const ALIAS_UNIDAD = {
  metro: "m", metros: "m", kilómetro: "km", kilometro: "km", centímetro: "cm", centimetro: "cm",
  pulgada: "in", pie: "ft", milla: "mi", gramo: "g", kilo: "kg", kilogramo: "kg",
  libra: "lb", onza: "oz", tonelada: "t", segundo: "s", minuto: "min", hora: "h", día: "d", dia: "d",
  byte: "B", bytes: "B", kb: "KB", mb: "MB", gb: "GB", tb: "TB", hectárea: "ha", hectarea: "ha",
  celsius: "C", fahrenheit: "F", kelvin: "K", "°c": "C", "°f": "F",
};

/** Convierte entre unidades de la misma familia. */
export function convertirUnidad(valor, desde, hasta) {
  const n = Number(valor);
  if (!Number.isFinite(n)) throw new Error("escribe un número válido");
  const d = ALIAS_UNIDAD[String(desde || "").toLowerCase()] || String(desde || "").trim();
  const h = ALIAS_UNIDAD[String(hasta || "").toLowerCase()] || String(hasta || "").trim();

  for (const [categoria, tabla] of Object.entries(TABLAS)) {
    if (d in tabla.unidades && h in tabla.unidades) {
      const base = n * tabla.unidades[d];
      const resultado = base / tabla.unidades[h];
      if (!Number.isFinite(resultado)) throw new Error("resultado fuera de rango");
      return { categoria, valor: Number(resultado.toPrecision(12)), desde: d, hasta: h };
    }
  }
  const temp = { C: (x) => x, F: (x) => (x - 32) * 5 / 9, K: (x) => x - 273.15 };
  const inv = { C: (x) => x, F: (x) => x * 9 / 5 + 32, K: (x) => x + 273.15 };
  const dT = String(desde || "").toUpperCase();
  const hT = String(hasta || "").toUpperCase();
  if (dT in temp && hT in inv) {
    const c = temp[dT](n);
    if (hT === "K" && c < -273.15) throw new Error("la temperatura no puede bajar de cero absoluto");
    return { categoria: "temperatura", valor: Number(inv[hT](c).toPrecision(12)), desde: dT, hasta: hT };
  }
  throw new Error("no sé convertir esas unidades (ej.: 10 km mi, 100 C F, 2 GB MB)");
}

/** Transformaciones de texto, sin depender de servicios externos. */
export function transformarTexto(texto, modo = "b64") {
  const s = String(texto ?? "");
  switch (String(modo || "b64").toLowerCase()) {
    case "b64": case "base64":
      return { titulo: "Base64", resultado: Buffer.from(s, "utf8").toString("base64") };
    case "unb64": case "decodificar": {
      if (!/^[A-Za-z0-9+/=\s]+$/.test(s)) throw new Error("eso no parece Base64");
      const buf = Buffer.from(s.replace(/\s+/g, ""), "base64");
      return { titulo: "Base64 decodificado", resultado: buf.toString("utf8") };
    }
    case "url":
      return { titulo: "URL codificada", resultado: encodeURIComponent(s) };
    case "unurl":
      try { return { titulo: "URL decodificada", resultado: decodeURIComponent(s) }; }
      catch { throw new Error("secuencia % inválida"); }
    case "hex":
      return { titulo: "Hexadecimal", resultado: Buffer.from(s, "utf8").toString("hex") };
    case "unhex": {
      const limpio = s.replace(/\s+/g, "");
      if (!/^[0-9a-fA-F]+$/.test(limpio) || limpio.length % 2) throw new Error("hex inválido (pares de 0-9, a-f)");
      return { titulo: "Hex decodificado", resultado: Buffer.from(limpio, "hex").toString("utf8") };
    }
    case "invertir":
      return { titulo: "Texto invertido", resultado: [...s].reverse().join("") };
    case "sha256":
      return { titulo: "SHA-256", resultado: createHash("sha256").update(s, "utf8").digest("hex") };
    case "stats": {
      const palabras = (s.trim().match(/\S+/g) || []).length;
      return {
        titulo: "Estadísticas",
        resultado: `caracteres: ${[...s].length}\nsin espacios: ${[...s.replace(/\s/g, "")].length}\npalabras: ${palabras}\nlíneas: ${s.split("\n").length}\nSHA-256: ${createHash("sha256").update(s, "utf8").digest("hex")}`,
      };
    }
    default:
      throw new Error("modo desconocido (b64, unb64, url, unurl, hex, unhex, invertir, sha256, stats)");
  }
}

/** Inspecciona una URL sin hacer ninguna petición de red. */
export function inspeccionarEnlace(entrada) {
  let u;
  try { u = new URL(String(entrada || "").trim()); }
  catch { return { valido: false, motivo: "no parece un enlace válido (debe llevar http:// o https://)" }; }
  if (!["http:", "https:"].includes(u.protocol)) return { valido: false, motivo: `protocolo no admitido: ${u.protocol}` };

  const host = u.hostname.toLowerCase();
  const ipPrivada = /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|0\.|::1|fc|fd|fe80)/i.test(host)
    || host === "localhost" || host.endsWith(".local") || host.endsWith(".internal");
  const credenciales = Boolean(u.username || u.password);
  const parametros = [...u.searchParams.keys()];
  const avisos = [];
  if (u.protocol !== "https:") avisos.push("no usa HTTPS");
  if (credenciales) avisos.push("lleva usuario/contraseña en el enlace: no lo compartas");
  if (ipPrivada) avisos.push("apunta a una dirección interna: no lo abras desde el bot");
  if (/[0-9a-f]{7,}/i.test(host.replace(/\./g, ""))) avisos.push("el dominio parece una IP disfrazada");

  return {
    valido: true,
    protocolo: u.protocol.slice(0, -1),
    host,
    puerto: u.port || (u.protocol === "https:" ? "443" : "80"),
    ruta: u.pathname || "/",
    parametros,
    credenciales,
    ipPrivada,
    avisos,
  };
}

export default { evaluarExpresion, generarClave, convertirUnidad, transformarTexto, inspeccionarEnlace };
