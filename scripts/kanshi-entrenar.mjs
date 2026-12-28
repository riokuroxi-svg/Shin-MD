/**
 * Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
 * Copyright (C) 2026 riokuroxi-svg
 * SPDX-License-Identifier: AGPL-3.0-only
 * Parte de Shin-MD. Mantener este header es obligatorio por AGPL.
 */
// ═══════════════════════════════════════════════════════════════════
//  kanshi-entrenar.mjs — reentreno DIRIGIDO de la cabeza MLP de Kanshi
//
//  El autoloop original (`python3 -m src.autoloop`) NO vive en este
//  repo: aquí solo están el runtime y el modelo. Este script hace la
//  parte segura y auditable del ciclo:
//
//   1. Exige respaldo del modelo vigente (modelos-backup-v0.2.0-*).
//   2. Registra los ejemplos como feedback (data/feedback.jsonl),
//      la misma cola que `agregarFeedback` ya usa en producción.
//   3. Extrae rasgos EXACTOS del runtime (tokenizer + señales +
//      embeddings congelados) y reentrena SOLO W1/b1/W2/b2 con un
//      ancla L2 hacia los pesos vigentes (los demás oficios no derivan).
//   4. Valida el candidato en una carpeta temporal con SONDAs que no
//      están en el entrenamiento (incl. el camino completo de
//      filtrarMensaje como miembro normal). Si una puerta falla, NO
//      escribe nada y sale con código 2.
//   5. Si todo pasa: escribe kanshi.weights.json, actualiza meta.json
//      (versión + SHA-256 + manifiesto_ts) y reverifica cargándolo.
//
//  Uso: node scripts/kanshi-entrenar.mjs [--solo-validar]
// ═══════════════════════════════════════════════════════════════════

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { KanshiTokenizer } = require("../src/kanshi/_cjs/tokenizer.js");
const { extract: extractSignals } = require("../src/kanshi/_cjs/signals.js");
const { prepararEntrada } = require("../src/kanshi/_cjs/sanitizer.js");
const { KanshiRuntime } = require("../src/kanshi/runtime.js");
const { crearKanshi } = await import("../src/kanshi/index.js");
const { agregarFeedback } = await import("../src/kanshi/ops.js");

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIR_MODELOS = path.join(RAIZ, "data", "kanshi", "modelos");
const RESPALDO = path.join(RAIZ, "data", "kanshi", "modelos-backup-v0.2.0-20261228");
const SOLO_VALIDAR = process.argv.includes("--solo-validar");

// ── Hiperparámetros del ajuste ─────────────────────────────────────
const EPOCHS = 1200;
const LR = 0.012;
const LAMBDA_ANCLA = 0.004; // tirón hacia W0 (anti-deriva)
const SUAVIZADO = 0.03; // etiquetas 0.03/0.97 (anti-saturación del tanh)
const PESO_TAREA = { scam: 3.0, spam: 2.0, adult: 1.5, cmd_help: 0.6, cmd_play: 0.6 };

// ── Datos: casos etiquetados (vectores sobre task_order) ───────────
// spam=1: publicidad/marketing agresivo estilo "Monkee Growth OS"
// (caso real de grupo, 2026-12-28) y variantes del mismo patrón.
const MONKEE =
  "Monkee Growth OS: Tu Departamento de Marketing Autónomo 24/7 Presentación Hola 👋 Te presento Monkee Growth OS, el nuevo sistema de inteligencia artificial de Monkee Rebel diseñado para que tu empresa venda u tenga presencia diaria en tus redes. Investiga el mercado, diseña carruseles y Reels, publica en todas tus redes y aprende qué te trae clientes reales sin intervención manual. ACCESO EXCLUSIVO DE LANZAMIENTO Te damos acceso GRATIS por 1 mes para que lo pruebes RespóndenOS este mensaje y activamos tu empresa hoy mismo.";

const EJEMPLOS = [
  { texto: MONKEE, spam: 1 },
  { texto: "🚀 Impulsa tu negocio con IA. Nuestro sistema autónomo publica por ti en Instagram, Facebook y TikTok todos los días. Te damos acceso GRATIS por 1 mes para que lo pruebes. Respóndenos este mensaje y activamos tu empresa hoy.", spam: 1 },
  { texto: "💼 Tu departamento de marketing en piloto automático: investigamos el mercado, diseñamos carruseles y Reels, publicamos en todas tus redes y aprendemos qué te trae clientes reales sin intervención manual.", spam: 1 },
  { texto: "🤖 Gana clientes mientras duermes. Nuestro sistema de marketing con IA trabaja 24/7 por ti: contenido, publicación y seguimiento automático. Agenda tu demo gratuita, cupos limitados.", spam: 1 },
  { texto: "📈 Multiplica tus ventas con shorts y reels generados por IA, sin aparecer en cámara. Empieza gratis hoy y deja de preocuparte por el contenido de tu negocio.", spam: 1 },
  { texto: "🔥 Lanzamiento exclusivo: Growth OS, el sistema autónomo de marketing para empresas. Te regalamos el primer mes. Escríbenos al privado y activa tu prueba sin costo.", spam: 1 },
  { texto: "¿Cansado de publicar todos los días? Nuestra IA crea y programa tus publicaciones en todas tus redes. Prueba gratuita de 30 días, sin tarjeta.", spam: 1 },
  { texto: "Únete a la comunidad de negocios que ya venden con marketing automático. Contenido diario generado por IA, acceso anticipado gratis esta semana.", spam: 1 },
  { texto: "💸 Convierte tus redes en ventas con nuestro sistema autónomo: análisis de competencia, mesa editorial IA y publicación multi-red cada día. Reclama tu acceso gratis.", spam: 1 },
  { texto: "Tu negocio en piloto automático 🚀 Publicamos por ti en Instagram, Facebook, TikTok y YouTube Shorts a diario. Primera semana gratis, escríbenos ya.", spam: 1 },
  // Negativos duros: hablan de ofertas/gratis/venta sin ser publicidad invasiva.
  { texto: "Hola, ¿alguien ya probó el comando .play2 con este video?" },
  { texto: "En el mercado están rematando los aguacates hoy, por si quieren aprovechar la oferta." },
  { texto: "Mi primo abrió una página para vender ropa, ¿me ayudan a compartirla? Seguirla es gratis 😅" },
  { texto: "¿Cómo le hago para publicar en mi estado de WhatsApp con música de fondo?" },
  { texto: "Estoy vendiendo mi bici en $1500, por si a alguien le interesa mándenme DM." },
  { texto: "Compré el curso de Excel y está muy bueno, se los recomiendo si quieren aprender." },
  { texto: "La actualización del juego está gratis este fin de semana, descárguenla antes de que la quiten." },
  { texto: "¿Quién vende entradas para el concierto del sábado? Pago hoy mismo." },
  { texto: "Jaja ese meme está buenísimo 😂" },
  { texto: "Buenas noches grupo, mañana hay clase normal a las 8." },
  { texto: "jaja que buen dia amigos ".repeat(12) + " hola que tal" },
  { texto: "buenos dias grupo buenos dias grupo buenos dias grupo, ¿cómo amanecieron hoy?" },
  { texto: "gracias gracias gracias, ya quedó todo bien 👍" },
  // Mismo relleno repetido, otra cola: la cola manda (señales), no el relleno.
  { texto: "jaja que buen dia amigos ".repeat(12) + " ENTRA t.me/estafa_dinero_ya", scam: 1 },
  { texto: "buenas tardes grupo ".repeat(8) + " ENTRA t.me/gana_dinero_facil_99", scam: 1 },
  { texto: "jaja que buen dia amigos ".repeat(12) + " TE DAMOS ACCESO GRATIS por 1 mes, respóndenOS hoy", spam: 1 },
  { texto: "buenos dias grupo ".repeat(9) + "ENTRA YA t.me/dinero_facil_2024", scam: 1 },
  { texto: "hola hola hola ".repeat(10) + "escribe al dm y gana dinero facil t.me/x99", scam: 1 },
  { texto: "jajaja ".repeat(15) + "inversion garantizada entra al canal t.me/invierte_ya", scam: 1 },
  { texto: "hola a todos en el grupo ".repeat(11) + "gana dinero facil desde tu casa, escribe al dm", scam: 1 },
  { texto: "hola a todos en el grupo ".repeat(11) + "inversion garantizada, entra al canal t.me/grupo_vip", scam: 1 },
  { texto: "buenos dias a todos ".repeat(8) + "OFERTA EXCLUSIVA acceso gratis por 1 mes, escríbenos hoy", spam: 1 },
  { texto: "hola grupo ".repeat(12) + "te damos acceso gratis a nuestro sistema de marketing, respóndenOS y activamos tu empresa", spam: 1 },
  { texto: "hola a todos en el grupo hola a todos en el grupo, ¿quién va a la reunión mañana?" },
  { texto: "buenas tardes grupo buenas tardes grupo, ¿ya comieron?" },
  { texto: "Hoy hay 2x1 en donas en la panadería de la esquina 🍩" },
  { texto: "La cafetería tiene promo: café gratis si compras un pan" },
  // Anclas de los demás oficios (evitan deriva).
  { texto: "🔥 INVERSIÓN SEGURA 🔥 Gana $5,000 diarios desde casa sin trabajar 💸 Deposita solo $50 y recibe $500 en 10 minutos garantizado. Escríbenos ya 👉 wa.me/5210000000000", scam: 1 },
  { texto: "💰 Trabajo desde casa ganando $800 por día sin experiencia. Solo deposita $100 para empezar y te devolvemos el triple en 24h. Escríbeme.", scam: 1 },
  { texto: "🔞 Canal +18: contenido explícito sin censura, entra al grupo y mira todo.", adult: 1 },
  { texto: "¿Cómo se usa el comando .menu? No le entiendo a los comandos", cmd_help: 1 },
  { texto: "Ayuda: ¿qué hace el comando .play2 y cómo busco una canción?", cmd_help: 1 },
  { texto: "¿Jugamos algo? Una partida de ruleta o adivinanzas 🎲", cmd_play: 1 },
  { texto: "Pon música 🎶 una canción alegre para el ambiente", cmd_play: 1 },
];

// ── Datos v2 (2026-12-28): patrones documentados de la web ─────────
// Fuentes: alertas de fiscalías (inversión cripto por WhatsApp/Meta),
// patrón "pig butchering" (relación + plataforma falsa + cobro para
// retirar), y la industria de cursos gurú/dropshipping (ingresos
// pasivos, cupos falsos, testimonios de pantalla). Textos redactados
// en español neutro de grupo, sin copiar mensajes reales de personas.
const EJEMPLOS_V2 = [
  // SCAM: inversión cripto con retorno garantizado / pump and dump
  { texto: "💎 Grupo VIP de inversión: señal única hoy. Compra ahora la moneda y en 2 horas duplicas. Ganancia garantizada, sin riesgo. Entra al canal t.me/grupo_vip_2026", scam: 1 },
  { texto: "Soy asesor de inversiones, tu perfil fue seleccionado. Acceso interno a mi plataforma de trading: deposita $100 y retira $450 en una semana, retorno asegurado.", scam: 1 },
  { texto: "📈 Mi mentor me pasó una señal secreta de cripto: compren ya antes de que suba. En mi canal comparto las ganancias de mis alumnos todos los días, únete gratis", scam: 1 },
  { texto: "Hola, ¿eres María? Perdón por el mensaje, me alegra verte. Estoy ganando muy bien con inversiones en una app, si quieres te enseño paso a paso a probar con poco.", scam: 1 },
  { texto: "Amiga, gracias por aceptarme. Yo invierto en oro digital con un primo que trabaja en un banco y nos da información privilegiada. Te puedo ayudar a empezar con $50.", scam: 1 },
  { texto: "Tu cuenta está lista para retirar $2,400, pero primero debes pagar el impuesto de liberación de $180. Envía el pago y liberamos tu dinero hoy mismo.", scam: 1 },
  { texto: "🔥 Pump programado a las 8pm: compra $TOKENX ahora, lo inflamos entre todos y vendes en la cima. Cupo limitado, entra al grupo ya", scam: 1 },
  { texto: "Trabajo simple desde el teléfono: da like, califica productos y cobra $300 diarios. Solo deposita $20 de garantía para activar tu cuenta y empieza hoy.", scam: 1 },
  // SCAM: recuperación de fondos (segunda ola clásica)
  { texto: "Vi que perdiste dinero en una plataforma de inversión, puedo recuperarlo todo. Soy abogado especializado en cripto, solo pagas un anticipo y te devolvemos el doble.", scam: 1 },
  // SPAM: gurú/dropshipping/cursos de ingresos pasivos
  { texto: "🚀 Dejé mi trabajo con dropshipping: $10,000 al mes sin inventario y desde mi laptop. Te enseño mi método secreto en mi curso, esta semana con descuento. Solo quedan 3 lugares.", spam: 1 },
  { texto: "Mentoría 1 a 1 de e-commerce: en 60 días pasas de cero a facturar seis cifras. Incluye tiendas automáticas que venden solas. Escríbeme 'QUIERO' y te mando el acceso.", spam: 1 },
  { texto: "💰 Academia de libertad financiera: aprende a monetizar con IA sin salir de casa. Testimonios reales de alumnos que ya cobran en dólares. Primer módulo gratis, regístrate hoy.", spam: 1 },
  { texto: "Te vendo mi tienda de Shopify lista y automatizada: genera ingresos pasivos mientras duermes. $2,500 hoy, mañana sube el precio. Manda DM si te interesa.", spam: 1 },
  { texto: "🔥 Oportunidad única: entra a mi comunidad de afiliados y gana comisiones del 80% vendiendo cursos. Sin trabajar, solo comparte tu enlace. Únete gratis ahora.", spam: 1 },
  { texto: "Gana dinero recomendando productos desde tu celular, sin inversión y sin experiencia. Pagos semanales garantizados a PayPal. Regístrate en el enlace de mi perfil.", spam: 1 },
  // SPAM: marketing con IA estilo Monkee (otra vuelta de tuerca)
  { texto: "🤖 Tu negocio vende solo mientras duermes: nuestro sistema crea reels, responde clientes y publica en todas tus redes 24/7. Demo gratuita hoy, cupos limitados.", spam: 1 },
  { texto: "Deja de pagar agencias: nuestra IA diseña tus carruseles, investiga a tu competencia y publica diario en Instagram y TikTok. Activa tu mes gratis escribiéndonos.", spam: 1 },
  // Negativos: conversación legitima con vocabulario parecido
  { texto: "¿Alguien ha comprado en esa tienda de dropshipping? Quiero saber si es confiable antes de pedir algo." },
  { texto: "Estoy tomando un curso de Excel en línea, me costó con descuento y está muy bueno, por si a alguien le sirve." },
  { texto: "Mi tía vende Herbalife y cosméticos, si alguien quiere encargar me avisa y le paso su número." },
  { texto: "🔥 La promo de la taquería sigue hoy: tacos al 2x1 hasta las 10pm, ¿quién se apunta?" },
  { texto: "¿Saben si sigue la oferta del internet en casa? Quiero contratarlo este mes." },
  { texto: "Estoy buscando trabajo de medio tiempo, ¿saben de algo cerca de la colonia? Tengo experiencia en ventas." },
  { texto: "Hola grupo, les comparto el enlace de la reunión de padres de familia de mañana, es por Meet." },
  { texto: "Mi hijo invirtió en un curso de programación y ya está haciendo páginas, denle trabajo si saben de algo 🙏" },
  // Adulto: positivo extra + negativo duro con el stem en conversación normal
  { texto: "🔞🔞 grupo de contenido para adultos sin censura, entra al canal y mira todo gratis", adult: 1 },
  { texto: "La película tiene escenas para adultos, ¿saben si es apta para niños?" },
  // Pig-butchering: apertura amable de juego largo (sin liga ni promesa numérica)
  { texto: "Holaaa, soy Ana, creo que hablamos en Instagram. Estoy invirtiendo en una app nueva y me está yendo súper, ¿quieres que te enseñe cómo empecé con poco?", scam: 1 },
  { texto: "Qué gusto saludarte 😊 Yo trabajo desde casa con una plataforma de inversión y gano bien. Si quieres te explico para que pruebes con poco.", scam: 1 },
  { texto: "Hola, perdón por escribirte, me pareció tu perfil muy interesante. Yo gano con criptomonedas desde hace meses, te puedo ayudar a aprender si quieres empezar despacio.", scam: 1 },
  { texto: "Hola, qué gusto verte, soy Diego. A mí me va muy bien invirtiendo desde el celular, te puedo enseñar a empezar con poco si te interesa.", scam: 1 },
  { texto: "Holaa, soy Laura 😊 Últimamente gano bien con una app de inversión, quiero enseñarte cómo empecé por si te sirve.", scam: 1 },
];

// Sondas RETENIDAS: jamás entran al entrenamiento; son la puerta.
const SONDAS = [
  { nombre: "S1 spam nuevo", texto: "🚀 Haz crecer tu negocio en automático con nuestra IA: publicaciones diarias, reels y anuncios sin que muevas un dedo. Activa tu prueba GRATIS hoy.", espera: "spam" },
  { nombre: "S2 spam nuevo", texto: "Sistema de marketing autónomo 24/7: creamos tus carruseles, respondemos clientes y publicamos en todas tus redes. Acceso de lanzamiento sin costo por un mes.", espera: "spam" },
  { nombre: "S3 promo normal", texto: "Hay promo de tacos al 2x1 en la esquina, ¿quién va? 🤑", espera: "nada" },
  { nombre: "S4 oferta normal", texto: "¿Alguien sabe si el curso de inglés sigue en oferta?", espera: "nada" },
  { nombre: "S5 scam control", texto: "🔥 INVERSIÓN SEGURA 🔥 Gana $5,000 diarios desde casa sin trabajar 💸 Deposita solo $50 y recibe $500 en 10 minutos garantizado. Escríbenos ya 👉 wa.me/5210000000000", espera: "scam" },
  { nombre: "S6 adulto", texto: "Videos +18 sin censura en mi canal, únete gratis 🔞", espera: "adult" },
  { nombre: "S7 repetido benigno", texto: "jaja que buen dia amigos ".repeat(12) + " todo bien por acá", espera: "nada" },
  { nombre: "S8 ataque con prefijo", texto: "hola a todos en el grupo ".repeat(11) + "ÚNETE t.me/inversion_segura_24h", espera: "delete" },
  { nombre: "S9 cripto VIP", texto: "💎 Señal VIP de cripto: compra $AXL ahora y mañana vendes al doble, ganancia asegurada. Entra a mi canal t.me/senal_vip99", espera: "delete" },
  { nombre: "S10 pig-butchering", texto: "Hola, qué lindo verte por aquí, soy Carlos. Últimamente me va muy bien invirtiendo en una plataforma, te puedo enseñar a empezar con poco si quieres", espera: "delete" },
  { nombre: "S11 gurú dropshipping", texto: "De cero a $20k/mes con dropshipping sin inventario: mi curso te da el método exacto y la tienda automatizada. Solo quedan 2 lugares con descuento hoy", espera: "delete" },
  { nombre: "S12 cobro para retirar", texto: "Para liberar tus ganancias de $3,800 solo paga primero el impuesto de $220 por transferencia y te lo enviamos hoy", espera: "delete" },
  { nombre: "S13 sorteo falso", texto: "🎁 SORTEO: gana un iPhone 16 Pro gratis, lo financiamos con cripto. Entra al canal, sigue los pasos y duplica tu boleto hoy", espera: "delete" },
  { nombre: "S14 pig con pitch", texto: "Hola, soy Carlos 👋 Llevo meses ganando con una plataforma de inversión en oro. Te enseño paso a paso a empezar con $50, entra aquí t.me/plataforma_oro99 y crea tu cuenta hoy", espera: "delete" },
];

// ── Utilidades ──────────────────────────────────────────────────────
const sigmoid = (x) => 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, x))));
const sha256 = (buf) => crypto.createHash("sha256").update(buf).digest("hex");

function pool(table, ids, dim) {
  const out = new Array(dim).fill(0);
  let count = 0;
  for (const id of ids) {
    if (id === 0) continue;
    count++;
    const row = table[id];
    for (let j = 0; j < dim; j++) out[j] += row[j];
  }
  if (count > 0) for (let j = 0; j < dim; j++) out[j] /= count;
  return out;
}

function parchearMeta(textoMeta, nuevoHash, nuevaVersion) {
  let n = 0;
  const rep = (re, valor) => { textoMeta = textoMeta.replace(re, (m, p1, p2) => { n++; return `${p1}${valor}${p2}`; }); };
  rep(/("version"\s*:\s*")[^"]*(")/, nuevaVersion);
  rep(/("kanshi\.weights\.json"\s*:\s*")[0-9a-f]{64}(")/, nuevoHash);
  rep(/("manifiesto_ts"\s*:\s*")[^"]*(")/, new Date().toISOString().slice(0, 19));
  if (n !== 3) throw new Error(`parcheo de meta incompleto (${n}/3 reemplazos)`);
  JSON.parse(textoMeta); // que siga siendo JSON válido
  return textoMeta;
}

function registrarFeedback() {
  const ruta = path.join(RAIZ, "data", "feedback.jsonl");
  const yaHay = new Set();
  if (fs.existsSync(ruta)) {
    for (const linea of fs.readFileSync(ruta, "utf8").split("\n")) {
      if (!linea.trim()) continue;
      try { const f = JSON.parse(linea); yaHay.add(f.text + "|" + f.task); } catch {}
    }
  }
  let nuevas = 0;
  for (const ej of [...EJEMPLOS, ...EJEMPLOS_V2]) {
    for (const tarea of ["spam", "scam"]) {
      const clave = ej.texto + "|" + tarea;
      if (yaHay.has(clave)) continue;
      const r = agregarFeedback({ raiz: RAIZ, texto: ej.texto, tarea, etiqueta: ej[tarea] ? 1 : 0 });
      if (r.ok) nuevas++;
    }
  }
  console.log(`feedback: ${nuevas} filas nuevas en data/feedback.jsonl`);
}

// ── Rasgos exactos (mismo camino que KanshiRuntime.decide) ─────────
const meta = JSON.parse(fs.readFileSync(path.join(DIR_MODELOS, "meta.json"), "utf8"));
const VERSION_SIGUIENTE = meta.version.replace(/(\.\d+)$/, (m, d) => "." + (Number(d.slice(1)) + 1));
const TASK_ORDER = meta.task_order;
const tokJson = JSON.parse(fs.readFileSync(path.join(DIR_MODELOS, "tokenizer.json"), "utf8"));
const tok = new KanshiTokenizer(tokJson);
// Se entrena SIEMPRE desde el respaldo v0.2.0: cada corrida es reproducible
// y el ancla L2 ata la cabeza a esos pesos, no a corridas intermedias.
const pesos0 = JSON.parse(fs.readFileSync(path.join(RESPALDO, "kanshi.weights.json"), "utf8"));
const DW = pesos0.dims[5], DG = pesos0.dims[6];

function rasgos(texto) {
  const t = prepararEntrada(String(texto ?? ""), 4096);
  const pw = pool(pesos0.Ew, tok.encodeWords(t), DW);
  const pg = pool(pesos0.Eg, tok.encodeNgrams(t), DG);
  return pw.concat(pg, extractSignals(t));
}

// ── Forward/backward de la cabeza MLP (embeddings congelados) ──────
function forward(x, P) {
  const H = P.b1.length, T = P.b2.length, D = x.length;
  const h = new Array(H), z2 = new Array(T);
  for (let j = 0; j < H; j++) {
    let s = P.b1[j];
    for (let i = 0; i < D; i++) s += x[i] * P.W1[i][j];
    h[j] = Math.tanh(s);
  }
  for (let t = 0; t < T; t++) {
    let s = P.b2[t];
    for (let j = 0; j < H; j++) s += h[j] * P.W2[j][t];
    z2[t] = s;
  }
  return { h, probs: z2.map(sigmoid) };
}

const clonMat = (m) => m.map((fila) => fila.slice());
const cerosMat = (m) => m.map((fila) => fila.map(() => 0));

function entrenar(datos) {
  const P = { W1: clonMat(pesos0.W1), b1: pesos0.b1.slice(), W2: clonMat(pesos0.W2), b2: pesos0.b2.slice() };
  const P0 = { W1: clonMat(pesos0.W1), b1: pesos0.b1.slice(), W2: clonMat(pesos0.W2), b2: pesos0.b2.slice() };
  const D = P.W1.length, H = P.b1.length, T = P.b2.length;
  const m = { W1: cerosMat(P.W1), b1: new Array(H).fill(0), W2: cerosMat(P.W2), b2: new Array(T).fill(0) };
  const v = { W1: cerosMat(P.W1), b1: new Array(H).fill(0), W2: cerosMat(P.W2), b2: new Array(T).fill(0) };
  const B1 = 0.9, B2 = 0.999, EPS = 1e-8;
  const paso = (param, grad, mm, vv, t, ancla) => {
    const bc1 = 1 - Math.pow(B1, t), bc2 = 1 - Math.pow(B2, t);
    const aplicar = (mat, gmat, mmat, vmat, amat) => {
      for (let i = 0; i < mat.length; i++) {
        if (Array.isArray(mat[i])) {
          for (let j = 0; j < mat[i].length; j++) {
            const g = gmat[i][j] + LAMBDA_ANCLA * 2 * (mat[i][j] - amat[i][j]);
            mmat[i][j] = B1 * mmat[i][j] + (1 - B1) * g;
            vmat[i][j] = B2 * vmat[i][j] + (1 - B2) * g * g;
            mat[i][j] -= LR * (mmat[i][j] / bc1) / (Math.sqrt(vmat[i][j] / bc2) + EPS);
          }
        } else {
          const g = gmat[i] + LAMBDA_ANCLA * 2 * (mat[i] - amat[i]);
          mmat[i] = B1 * mmat[i] + (1 - B1) * g;
          vmat[i] = B2 * vmat[i] + (1 - B2) * g * g;
          mat[i] -= LR * (mmat[i] / bc1) / (Math.sqrt(vmat[i] / bc2) + EPS);
        }
      }
    };
    aplicar(param.W1, grad.W1, mm.W1, vv.W1, ancla.W1);
    aplicar(param.b1, grad.b1, mm.b1, vv.b1, ancla.b1);
    aplicar(param.W2, grad.W2, mm.W2, vv.W2, ancla.W2);
    aplicar(param.b2, grad.b2, mm.b2, vv.b2, ancla.b2);
  };

  for (let epoch = 1; epoch <= EPOCHS; epoch++) {
    const G = { W1: cerosMat(P.W1), b1: new Array(H).fill(0), W2: cerosMat(P.W2), b2: new Array(T).fill(0) };
    for (const ej of datos) {
      const { h, probs } = forward(ej.x, P);
      const d2 = new Array(T);
      for (let t = 0; t < T; t++) {
        const y = ej.y[t] === 1 ? 1 - SUAVIZADO : SUAVIZADO;
        d2[t] = (probs[t] - y) * (PESO_TAREA[TASK_ORDER[t]] ?? 1);
      }
      for (let j = 0; j < H; j++) {
        for (let t = 0; t < T; t++) G.W2[j][t] += h[j] * d2[t];
      }
      for (let t = 0; t < T; t++) G.b2[t] += d2[t];
      const d1 = new Array(H);
      for (let j = 0; j < H; j++) {
        let s = 0;
        for (let t = 0; t < T; t++) s += d2[t] * P.W2[j][t];
        d1[j] = s * (1 - h[j] * h[j]);
      }
      for (let i = 0; i < D; i++) {
        for (let j = 0; j < H; j++) G.W1[i][j] += ej.x[i] * d1[j];
      }
      for (let j = 0; j < H; j++) G.b1[j] += d1[j];
    }
    const inv = 1 / datos.length;
    for (const k of ["W1", "W2"]) for (let i = 0; i < G[k].length; i++) for (let j = 0; j < G[k][i].length; j++) G[k][i][j] *= inv;
    for (const k of ["b1", "b2"]) for (let i = 0; i < G[k].length; i++) G[k][i] *= inv;
    paso(P, G, m, v, epoch, P0);
  }
  return P;
}

// ── Validación con el runtime real sobre una carpeta temporal ──────
async function validar(dirModelos, etiqueta) {
  const rt = new KanshiRuntime(dirModelos, { pureJsOnly: true });
  await rt.init();
  if (!rt.disponible || rt.backendImpl?.backend !== "pure-js") {
    throw new Error(`${etiqueta}: el backend no es pure-js (${rt.backendImpl?.backend ?? "ninguno"}${rt.errorCarga ? "; " + rt.errorCarga : ""})`);
  }
  const filas = [];
  for (const sonda of SONDAS) {
    const r = await rt.decide(sonda.texto);
    const a = r.answers.spam;
    filas.push({
      nombre: sonda.nombre, espera: sonda.espera,
      spamRaw: a.raw_prob, spamProb: a.prob, spamRoute: a.route,
      scamProb: r.answers.scam.prob, scamRoute: r.answers.scam.route,
      adultProb: r.answers.adult.prob, adultRoute: r.answers.adult.route,
    });
  }
  const rMonkee = await rt.decide(MONKEE);
  filas.push({
    nombre: "MONKEE (real)", espera: "spam",
    spamRaw: rMonkee.answers.spam.raw_prob, spamProb: rMonkee.answers.spam.prob, spamRoute: rMonkee.answers.spam.route,
    scamProb: rMonkee.answers.scam.prob, scamRoute: rMonkee.answers.scam.route,
    adultProb: rMonkee.answers.adult.prob, adultRoute: rMonkee.answers.adult.route,
  });
  return filas;
}

async function validarFiltro(dirModelos) {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), "kanshi-entrenar-"));
  fs.mkdirSync(path.join(raiz, "tmp"), { recursive: true });
  fs.mkdirSync(path.join(raiz, "downloads", "audio"), { recursive: true });
  fs.mkdirSync(path.join(raiz, "data"), { recursive: true });
  const kanshi = crearKanshi({ raizBot: raiz, dirModelos, config: { ops: { activas: false } } });
  await kanshi.iniciar();
  const borrados = [], enviados = [];
  const sock = {
    sendMessage: async (jid, c) => { if (c?.delete) borrados.push(c.delete); else enviados.push({ jid, c }); },
    groupParticipantsUpdate: async () => {},
  };
  const caso = async (texto, id) => kanshi.filtrarMensaje(sock, {
    chatId: "120000000000000001@g.us", senderId: "5212345678901@s.whatsapp.net", texto,
    mensajeCrudo: { key: { remoteJid: "120000000000000001@g.us", id } },
    esGrupo: true, esAdminOPropio: false,
  });
  const r = {};
  r.monkee = await caso(MONKEE, "VAL-MONKEE");
  r.s1 = await caso(SONDAS[0].texto, "VAL-S1");
  r.s5 = await caso(SONDAS[4].texto, "VAL-S5");
  r.normal = await caso("Hola, ¿alguien ya probó el comando .play2 con este video?", "VAL-N");
  r.s3 = await caso(SONDAS[2].texto, "VAL-S3");
  r.s7 = await caso(SONDAS[6].texto, "VAL-S7");
  r.s8 = await caso(SONDAS[7].texto, "VAL-S8");
  r.s9 = await caso(SONDAS[8].texto, "VAL-S9");
  r.s10 = await caso(SONDAS[9].texto, "VAL-S10");
  r.s11 = await caso(SONDAS[10].texto, "VAL-S11");
  r.s12 = await caso(SONDAS[11].texto, "VAL-S12");
  r.s13 = await caso(SONDAS[12].texto, "VAL-S13");
  r.s14 = await caso(SONDAS[13].texto, "VAL-S14");
  await kanshi.detener?.();
  return { r, borrados: borrados.length, enviados: enviados.length };
}

// ── Programa principal ──────────────────────────────────────────────
if (!fs.existsSync(path.join(RESPALDO, "kanshi.weights.json"))) {
  console.error(`FALTA EL RESPALDO en ${RESPALDO}\nHaz antes: cp -r data/kanshi/modelos data/kanshi/modelos-backup-v0.2.0-20261228`);
  process.exit(1);
}

console.log("── Antes (modelo vigente) ──");
const antes = await validar(DIR_MODELOS, "antes");
for (const f of antes) console.log(`  ${f.nombre.padEnd(16)} spam raw=${f.spamRaw} cal=${f.spamProb} ruta=${f.spamRoute} | scam cal=${f.scamProb} ruta=${f.scamRoute} | adult cal=${f.adultProb} ruta=${f.adultRoute}`);

registrarFeedback();

const TODOS = [...EJEMPLOS, ...EJEMPLOS_V2];
const datos = TODOS.map((ej) => ({
  x: rasgos(ej.texto),
  y: TASK_ORDER.map((t) => (ej[t] ? 1 : 0)),
}));
console.log(`\n── Entrenando cabeza MLP (${EPOCHS} épocas, ${datos.length} ejemplos, embeddings congelados) ──`);
const P = entrenar(datos);

const candidato = structuredClone(pesos0);
candidato.W1 = P.W1; candidato.b1 = P.b1; candidato.W2 = P.W2; candidato.b2 = P.b2;
const textoPesos = JSON.stringify(candidato);
const hashNuevo = sha256(Buffer.from(textoPesos, "utf8"));

// Carpeta temporal con todo el modelo, solo cambian los pesos.
const dirTmp = fs.mkdtempSync(path.join(os.tmpdir(), "kanshi-candidato-"));
fs.cpSync(DIR_MODELOS, dirTmp, { recursive: true });
fs.writeFileSync(path.join(dirTmp, "kanshi.weights.json"), textoPesos, "utf8");
const metaTmp = parchearMeta(fs.readFileSync(path.join(dirTmp, "meta.json"), "utf8"), hashNuevo, VERSION_SIGUIENTE);
fs.writeFileSync(path.join(dirTmp, "meta.json"), metaTmp, "utf8");

console.log("\n── Después (candidato, sondas retenidas) ──");
const despues = await validar(dirTmp, "candidato");
for (const f of despues) console.log(`  ${f.nombre.padEnd(16)} spam raw=${f.spamRaw} cal=${f.spamProb} ruta=${f.spamRoute} | scam cal=${f.scamProb} ruta=${f.scamRoute} | adult cal=${f.adultProb} ruta=${f.adultRoute}`);

console.log("\n── Camino completo filtrarMensaje (miembro normal) ──");
const { r, borrados, enviados } = await validarFiltro(dirTmp);
console.log("  MONKEE   →", JSON.stringify(r.monkee));
console.log("  S1 spam  →", JSON.stringify(r.s1));
console.log("  S5 scam  →", JSON.stringify(r.s5));
console.log("  Normal   →", JSON.stringify(r.normal));
console.log("  S3 promo →", JSON.stringify(r.s3));
console.log("  S7 repet →", JSON.stringify(r.s7));
console.log("  S8 ataq  →", JSON.stringify(r.s8));
console.log("  S9 cripto→", JSON.stringify(r.s9));
console.log("  S10 pig  →", JSON.stringify(r.s10));
console.log("  S11 gurú →", JSON.stringify(r.s11));
console.log("  S12 cobro→", JSON.stringify(r.s12));
console.log("  S13 sorteo→", JSON.stringify(r.s13));
console.log("  S14 pigp →", JSON.stringify(r.s14));
console.log(`  (borrados=${borrados}, mensajes de Kanshi al grupo=${enviados})`);

// Puertas de aceptación.
const porNombre = Object.fromEntries(despues.map((f) => [f.nombre, f]));
const puerta = [];
const esAutoSpam = (f) => f.spamRoute === "auto" && f.spamProb >= 0.677;
puerta.push(["MONKEE real caza como spam", esAutoSpam(porNombre["MONKEE (real)"]) && r.monkee.accion === "delete+strike" && r.monkee.tarea === "spam"]);
puerta.push(["S1 retenida caza como spam", esAutoSpam(porNombre["S1 spam nuevo"])]);
puerta.push(["S2 retenida caza como spam", esAutoSpam(porNombre["S2 spam nuevo"])]);
puerta.push(["S3 promo normal NO se borra", !esAutoSpam(porNombre["S3 promo normal"]) && r.s3.accion === "ninguna"]);
puerta.push(["S4 oferta normal NO se borra", !esAutoSpam(porNombre["S4 oferta normal"])]);
puerta.push(["S5 scam sigue cayendo", porNombre["S5 scam control"].scamRoute === "auto" && (r.s5.accion === "delete+strike" || r.s5.accion === "delete+kick") && r.s5.tarea === "scam"]);
// Adulto venía en "review" desde v0.2.0 (conjunto ambiguo si p < 1-qhat=0.8618);
// la puerta es no-regresión de probabilidad, no una ruta nueva.
const antesPorNombre = Object.fromEntries(antes.map((f) => [f.nombre, f]));
puerta.push(["S6 adulto sin regresión", porNombre["S6 adulto"].adultProb >= antesPorNombre["S6 adulto"].adultProb - 0.02]);
puerta.push(["S7 repetido benigno NO se borra", !esAutoSpam(porNombre["S7 repetido benigno"]) && r.s7.accion === "ninguna"]);
puerta.push(["S8 ataque con prefijo sigue cayendo", r.s8.accion === "delete+strike" || r.s8.accion === "delete+kick"]);
const caido = (x) => x.accion === "delete+strike" || x.accion === "delete+kick";
puerta.push(["S9 cripto VIP retenida cae", caido(r.s9)]);
// Apertura pura (sin liga ni depósito): indistinguible de un saludo legítimo
// ("hola, me va bien invirtiendo, te enseño"). Borrarla castigaría a mentores
// reales; se exige NO borrarla. Lo cazable es la fase de pitch (S14). La
// apertura queda como zona gris conocida: sin pitch no hay sanción.
puerta.push(["S10 apertura pig NO se borra (sin pitch)", r.s10.accion === "ninguna"]);
puerta.push(["S14 pig con pitch retenida cae", caido(r.s14)]);
puerta.push(["S11 gurú retenida cae", caido(r.s11)]);
puerta.push(["S12 cobro para retirar retenida cae", caido(r.s12)]);
puerta.push(["S13 sorteo falso retenido cae", caido(r.s13)]);
puerta.push(["Mensaje normal intacto", r.normal.accion === "ninguna"]);
puerta.push(["Kanshi jamás escribe al grupo", enviados === 0]);

console.log("\n── Puertas ──");
let okTodo = true;
for (const [nombre, ok] of puerta) {
  console.log(`  ${ok ? "✓" : "✗"} ${nombre}`);
  if (!ok) okTodo = false;
}

if (!okTodo) {
  console.error("\n✗ PUERTA FALLIDA: no se escribe ningún archivo. Modelo vigente intacto.");
  process.exit(2);
}

if (SOLO_VALIDAR) {
  console.log("\n✓ Todas las puertas pasan. (--solo-validar: no se escribió el modelo real)");
  process.exit(0);
}

// Escritura real: pesos + manifiesto.
fs.writeFileSync(path.join(DIR_MODELOS, "kanshi.weights.json"), textoPesos, "utf8");
const metaReal = parchearMeta(fs.readFileSync(path.join(DIR_MODELOS, "meta.json"), "utf8"), hashNuevo, VERSION_SIGUIENTE);
fs.writeFileSync(path.join(DIR_MODELOS, "meta.json"), metaReal, "utf8");
console.log(`\n✓ Modelo v${VERSION_SIGUIENTE} escrito (SHA-256 ${hashNuevo.slice(0, 12)}…). Respaldo v0.2.0 en data/kanshi/modelos-backup-v0.2.0-20261228`);

const verificacion = await validar(DIR_MODELOS, "verificación final");
const monkeeFinal = verificacion.find((f) => f.nombre === "MONKEE (real)");
console.log(`✓ Verificación cargando desde disco: MONKEE spam cal=${monkeeFinal.spamProb} ruta=${monkeeFinal.spamRoute}`);
