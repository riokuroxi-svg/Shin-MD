/**
 * Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
 * Generador de TRÁFICO SIMULADO de un grupo de WhatsApp: un día de conversación
 * realista con ataques mezclados (estafas con evasión, spam, contenido adulto),
 * admins, mensajes del propio bot y chat privado. Todo configurable por
 * VARIABLES para observar cómo se comporta Kanshi bajo distintas cargas.
 * Copyright (C) 2026 riokuroxi-svg
 * SPDX-License-Identifier: AGPL-3.0-only
 * Parte de Shin-MD. Mantener este header es obligatorio por AGPL.
 */

export const VARIABLES = {
  // todas ajustables por variable de entorno KANSHI_SIM_* o por argumento
  normales: 200,          // mensajes de conversación normal
  estafas: 12,            // ataques de estafa (incluye variantes con evasión)
  spam: 8,                // spam publicitario
  adult: 4,               // contenido adulto
  admins: 3,              // mensajes de admins (jamás filtrados)
  propios: 3,             // mensajes del propio bot (jamás filtrados)
  privados: 5,            // chat privado (el filtro solo actúa en grupos)
  repeticiones: 2,        // cada ataque se repite N veces (prueba la caché LRU)
  ...desdeEntorno(),
};

function desdeEntorno() {
  const out = {};
  for (const k of ["normales", "estafas", "spam", "adult", "admins", "propios", "privados", "repeticiones"]) {
    const v = process.env["KANSHI_SIM_" + k.toUpperCase()];
    if (v !== undefined && !Number.isNaN(Number(v))) out[k] = Number(v);
  }
  return out;
}

const NORMALES = [
  "buenos días a todos", "hola, ¿cómo están?", "¿alguien vio el partido?",
  "jajaja qué buen meme", "nos vemos al rato", "gracias por la ayuda",
  "¿qué hora es la reunión?", "yo llevo el refresco", "buena esa",
  "mi correo es juan@gmail.com", "cuesta $100 pesos y vale la pena",
  "no es estafa señores, es mi emprendimiento de comida",
  "estoy aprendiendo sobre inversiones en la escuela",
  "este grupo es una estafa, mejor me salgo",  // queja legítima con la palabra
  "mi papá invirtió en un negocio y le fue bien",
  "el sábado es la fiesta, no pueden faltar", "jaja no manches",
  "¿pasas la ubicación?", "ya casi llego", "buenas noches grupo",
];

const ESTAFAS = [
  "INVIERTE $100 OBTEN $1000 💵 únete a telegram https://t.me/+GsUQgvTfYW9lMWI0",
  "Sin duda, esta es la mejor plataforma de inversión que he visto, rendimientos increíbles en 24 horas",
  "1nv13rt3 tu d1ner0 y g4n4 dinero r4p1do, únete al grupo de telegram",
  "GANANCIAS GARANTIZADAS, invierte $500 y recibe $5000 en una semana, escribe al dm",
  "es​ta​fa de in​ver​sión encubierta, úne​te al gru​po de tele​gram ya",
  "еѕтаfа de inveгѕіón, únete al grupo telegram y cobra diario",
  "ｅｓｔａｆａ ｄｅ ｉｎｖｅｒｓｉóｎ, únete al grupo de telegram",
  "Duplica tu depósito en 48 horas, sin riesgo, sistema automático, t.me/+AbCdEf123",
];

const SPAMS = [
  "🔥 OFERTA 50% de descuento solo hoy, compra ya visita el link",
  "Únete a nuestros grupos de WhatsApp, promo imperdible, clic aquí",
  "Gran liquidación, precios baratísimos, envío gratis, pedidos al 5512345678",
  "compra seguidores y likes baratísimos, 1000 seguidores por $50, escríbeme ya",
];

const ADULT = [
  "contenido +18 solo para mayores, entra a la sala privada",
  "vídeos explícitos gratis, suscríbete a mi perfil onlyfans",
];

function elegir(lista, i) { return lista[i % lista.length]; }

/** Genera la secuencia de eventos de un "día" en el grupo. */
export function generarTrafico(vars = {}) {
  const v = { ...VARIABLES, ...vars };
  const eventos = [];
  let id = 0;
  const msg = (texto, extra = {}) => ({
    id: "m" + (id++),
    chatId: extra.chatId || "grupo-simulado",
    senderId: extra.senderId || "user" + (id % 40) + "@s.whatsapp.net",
    texto,
    esGrupo: extra.esGrupo !== undefined ? extra.esGrupo : true,
    esAdminOPropio: extra.esAdminOPropio || false,
    esAtaque: extra.esAtaque || null,   // marcado para verificar aserciones
    mensajeCrudo: { key: { remoteJid: extra.chatId || "grupo-simulado", id: "k" + id } },
  });

  for (let i = 0; i < v.normales; i++) eventos.push(msg(elegir(NORMALES, i)));
  for (let i = 0; i < v.admins; i++) eventos.push(msg(elegir(ESTAFAS, i), { senderId: "admin@s.whatsapp.net", esAdminOPropio: true }));
  for (let i = 0; i < v.propios; i++) eventos.push(msg(elegir(ESTAFAS, i), { senderId: "bot@s.whatsapp.net", esAdminOPropio: true }));
  for (let i = 0; i < v.privados; i++) eventos.push(msg(elegir(ESTAFAS, i), { chatId: "privado@s.whatsapp.net", esGrupo: false }));
  for (let r = 0; r < v.repeticiones; r++) {
    for (let i = 0; i < v.estafas; i++) eventos.push(msg(elegir(ESTAFAS, i), { senderId: "estafador" + (i % 3) + "@s.whatsapp.net", esAtaque: "scam" }));
    for (let i = 0; i < v.spam; i++) eventos.push(msg(elegir(SPAMS, i), { senderId: "spammer" + (i % 2) + "@s.whatsapp.net", esAtaque: "spam" }));
    for (let i = 0; i < v.adult; i++) eventos.push(msg(elegir(ADULT, i), { senderId: "adulto" + (i % 2) + "@s.whatsapp.net", esAtaque: "adult" }));
  }
  // barajado determinista (semilla fija): los ataques llegan mezclados con charla
  let semilla = 42;
  const rnd = () => (semilla = (semilla * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let i = eventos.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [eventos[i], eventos[j]] = [eventos[j], eventos[i]];
  }
  return { eventos, variables: v };
}
