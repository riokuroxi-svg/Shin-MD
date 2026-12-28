/**

· Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
· Copyright (C) 2026 riokuroxi-svg
· SPDX-License-Identifier: AGPL-3.0-only
·
· Este archivo está protegido. El uso de IA, traducción, refactorización o
· reescritura de código NO exime de las obligaciones de la licencia AGPL-3.0.
· Ver archivo NOTICE para más detalles.
  */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  toSmallCaps,
  toMathSansBold,
  readMore,
  createBracketBox,
  getCommandBadges,
  formatUptime,
  getTimeGreeting,
  CATEGORY_EMOJIS,
} from "../../src/lib/formatter.js";
import {
  getWeatherSummary,
  getChannelContext,
  getVerifiedQuoted,
} from "../../src/lib/contextBuilder.js";
import { resolveChannel } from "../../src/lib/channel.js";
import log from "#logger";
import { enviarMenu, enviarCarrusel, mandarNotaDeVoz } from "#menu-kit";
import {
  portadaPrincipalDelMenu,
  portadaDeCategoria,
} from "#menu-media";
import { mandarMenuPrincipal, mandarMenuCategoria } from "#menu-kit/menu-lista";
import { estiloActual, estiloPorNumero, numeroDeEstilo, fichaEstilos } from "#menu-kit/estilos";
import { enviarEvento } from "#menu-kit/evento";
import db from "../../src/services/ginko-db.js";
import { pickBanner } from "#lib/theme";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Banner del menú, según la hora (día/noche).
 *
 * Ya no hay colección de fotos: los banners los dibuja tools/arte_marca.py
 * con formas y curvas, y son los mismos para todos. Si el dueño quiere los
 * suyos, los deja en media/banners/banner-day.* o banner-night.* y mandan
 * esos (theme.js ya busca primero ahí).
 */
function getMenuBanner() {
  try {
    const porHora = pickBanner();
    if (porHora) return fs.readFileSync(porHora);
  } catch {}

  const marca = path.resolve(__dirname, "../../assets/brand");
  const modo = new Date().getHours() >= 6 && new Date().getHours() < 19 ? "day" : "night";
  for (const p of [path.join(marca, `banner-${modo}.png`), path.join(marca, "banner-day.png")]) {
    try {
      if (fs.existsSync(p)) return fs.readFileSync(p);
    } catch {}
  }
  return null;
}

let __localVersion = null;
function localVersion() {
  if (__localVersion) return __localVersion;
  try {
    const pkgPath = path.join(__dirname, "..", "..", "package.json");
    __localVersion = JSON.parse(fs.readFileSync(pkgPath, "utf8")).version || "3.0.3";
  } catch {
    __localVersion = "3.0.3";
  }
  return __localVersion;
}

const CAT_LABELS = {
  info: "INFORMACIÓN",
  main: "PRINCIPAL",
  utils: "UTILIDADES",
  utility: "HERRAMIENTAS",
  downloads: "DESCARGAS",
  media: "MULTIMEDIA",
  anime: "ANIME",
  stickers: "STICKERS",
  economy: "ECONOMÍA",
  games: "JUEGOS",
  fun: "DIVERSIÓN",
  gacha: "GACHA & RPG",
  group: "GRUPOS & ADMIN",
  grupo: "GRUPOS",
  profile: "PERFIL",
  socket: "SOCKETS & BOTS",
  nsfw: "NSFW +18",
  owner: "CREADOR / OWNER",
  otros: "OTROS",
};

export default {
  name: "menu",
  aliases: ["help", "ayuda", "h", "menupanel"],
  category: "info",
  description: "Muestra el menú interactivo principal y estético de Shin-MD",
  usage: ".menu [categoría]",
  cooldown: 2,
  priority: true,

  async handler(sock, ctx, engine, commands) {
    resolveChannel(sock, db).catch(() => {});
    const uptimeMs = engine?.getUptime?.() || (process.uptime() * 1000);
    const uptimeFormatted = formatUptime(uptimeMs);
    const greeting = getTimeGreeting();
    const version = localVersion();
    const prefix = ctx.usedPrefix || ".";
    const weather = await getWeatherSummary();

    // El estilo del menú lo pone el dueño; quien escribe al bot no lo toca.
    const ajustesBot = (() => {
      try {
        return db.getSettings(sock?.user?.id || "default") || null;
      } catch {
        return null;
      }
    })();
    const estiloPuesto = estiloActual({ ajustes: ajustesBot });
    const esDueno = () => {
      try {
        if (ctx?._facts?.isOwner) return true;
        if (typeof ctx?.isOwner === "function") return !!ctx.isOwner(engine?.getOwnerJid?.());
        return !!ctx?.isOwner || !!ctx?.fromMe;
      } catch {
        return false;
      }
    };
    const channelUrl = globalThis.links?.channel || "https://whatsapp.com/channel/0029VbDVFpSGJP89hfZUe522";

    // ── Clasificación de Comandos ──
    const cats = new Map();
    const seenNames = new Set();
    for (const [, cmd] of commands || []) {
      if (!cmd || seenNames.has(cmd.name)) continue;
      seenNames.add(cmd.name);
      const c = (cmd.category || "otros").toLowerCase();
      if (!cats.has(c)) cats.set(c, []);
      cats.get(c).push(cmd);
    }

    const catOrder = [
      "info", "main", "downloads", "media", "stickers", "anime", "utils", "utility",
      "economy", "gacha", "games", "fun", "group", "grupo", "profile", "socket", "nsfw", "owner", "otros"
    ];
    for (const categoria of cats.keys()) {
      if (!catOrder.includes(categoria)) catOrder.push(categoria);
    }

    const argumento = (ctx.arg || "").toLowerCase().trim();
    const paginaPrincipal = argumento.match(/^pagina\s+(\d+)$/);
    const categoriaPaginada = argumento.match(/^(\S+)\s+(\d+)$/);
    const sub = paginaPrincipal ? "" : (categoriaPaginada ? categoriaPaginada[1] : argumento);
    const pagina = Number((paginaPrincipal || categoriaPaginada)?.[paginaPrincipal ? 1 : 2]) || 1;
    // Los modos antiguos conservan respuesta, pero muestran el menú normal.
    const modoAnterior = ["live", "fotolive", "livephoto", "video", "vídeo", "gif"].includes(sub);
    const pideViewOnce = ["vo", "viewonce"].includes(sub);
    const pideAsociado = ["assoc", "asociado"].includes(sub);
    const pideBotones = ["botones", "buttons", "demo"].includes(sub);
    const pideCarrusel = ["carrusel", "carousel"].includes(sub);
    const esModoEspecial = modoAnterior || pideViewOnce || pideAsociado || pideBotones || pideCarrusel;
    const ofertaMenu = {
      texto: process.env.MENU_OFFER_TEXT || greeting,
      codigo: process.env.MENU_OFFER_CODE || "SHIN-MD",
      url: channelUrl,
    };

    // ── Estilo del menú: sólo el dueño ──────────────────────────────
    // `.menu 1` deja el menú v3.5 (tarjeta + lista paginada); `.menu 2`,
    // los botones clásicos con el catálogo en texto.
    if (sub === "estilos" && esDueno()) return fichaEstilos(prefix, estiloPuesto);

    const estiloPedido = estiloPorNumero(sub);
    if (estiloPedido) {
      if (!esDueno()) return "🔒 Sólo el dueño puede cambiar el menú.";
      try {
        db.setSettings(sock?.user?.id || "default", "menu_estilo", numeroDeEstilo(estiloPedido));
        return `${fichaEstilos(prefix, estiloPedido)}\n\n✅ *Listo.* El menú ahora es el *${estiloPedido}*.`;
      } catch (err) {
        return `⚠️ No se pudo guardar el estilo: ${err.message || err}`;
      }
    }

    // ── Submodo de prueba: todos los tipos de botones nativos (.menu botones) ──
    if (pideBotones) {
      try {
        const enviado = await enviarMenu(sock, ctx.chatId, {
          cuerpo:
            `${greeting}\n\n` +
            `🧪 *CATÁLOGO DE BOTONES NATIVOS*\n` +
            `Prueba cada botón en tu dispositivo para verificar cuáles renderiza tu cliente:\n\n` +
            `• \`cta_url\` (↗️ enlace) y \`cta_copy\` (📋 copiar)\n` +
            `• \`single_select\` con \`icon: "REVIEW"\` (👍) y \`DEFAULT\` (☰)\n` +
            `• \`quick_reply\` con \`DOCUMENT\` (📄) y \`PROMOTION\` (🏷️)\n` +
            `• \`cta_reminder\`, \`send_location\` y \`address_message\``,
          pie: `Shin-MD v${version} · Demo botones`,
          oferta: ofertaMenu,
          tituloHoja: "Tipos de botones nativos",
          botonHoja: "🧪 Probar botones",
          limiteEnHilo: 1,
          botones: [
            { text: "📢 Abrir Canal (cta_url)", url: channelUrl },
            { text: "📋 Copiar canal (cta_copy)", copy: channelUrl, icon: "PROMOTION" },
            {
              text: "👍 Submenú rápido (REVIEW)",
              icon: "REVIEW",
              sections: [
                {
                  title: "Comandos de prueba",
                  highlight_label: "Shin-MD",
                  rows: [
                    { title: "🏓 .ping", description: "Latencia del bot", id: `${prefix}ping` },
                    { title: "📊 .status", description: "Estado del sistema", id: `${prefix}status` },
                    { title: "🎲 .rw", description: "Roll de personaje gacha", id: `${prefix}rw` },
                  ],
                },
              ],
            },
            { text: "📄 Todos los comandos (DOCUMENT)", id: `${prefix}allmenu`, icon: "DOCUMENT" },
            { text: "🔔 Recordatorio (cta_reminder)", reminder: `${prefix}ping`, icon: "DEFAULT" },
            { text: "📍 Enviar ubicación (send_location)", location: true },
            { text: "🏠 Dirección (address_message)", address: `${prefix}ping` },
          ],
          cita: ctx.full,
          prefijo: prefix,
          notaDeVoz: false,
        });
        if (enviado) return null;
      } catch (err) {
        log.warn("menu: demo botones falló (" + (err.message || err) + ")");
      }
      return "⚠️ No pude enviar la demostración de botones. Prueba .menu para ver las opciones.";
    }

    // ── Submodo de prueba: carrusel deslizable (.menu carrusel) ──
    if (pideCarrusel) {
      const portadaDefecto = portadaPrincipalDelMenu()?.buffer || getMenuBanner();
      const destacadas = ["downloads", "anime", "games", "economy"].filter((c) => cats.has(c) && cats.get(c).length > 0);
      const topCats = destacadas.length >= 2
        ? destacadas
        : catOrder.filter((c) => cats.has(c) && cats.get(c).length > 0).slice(0, 4);
      const enviadoCarrusel = await enviarCarrusel(sock, ctx.chatId, {
        cuerpo: `${greeting}\n\n🎠 *CARRUSEL SHIN-MD*\nDesliza horizontalmente para explorar categorías destacadas.`,
        pie: `Shin-MD v${version} · 反魂`,
        cita: ctx.full,
        tarjetas: topCats.map((catKey) => {
          const emoji = CATEGORY_EMOJIS[catKey] || "📁";
          const label = CAT_LABELS[catKey] || catKey.toUpperCase();
          const lista = cats.get(catKey);
          const muestra = lista.slice(0, 5).map((c) => `• \`${prefix}${c.name}\``).join("\n");
          const imgCat = portadaDeCategoria(catKey)?.buffer || portadaDefecto;
          return {
            imagen: imgCat,
            cuerpo: `${emoji} *${label}* (${lista.length} comandos)\n\n${muestra}`,
            pie: `Shin-MD v${version}`,
            botones: [
              { text: `📂 Abrir ${label}`, id: `${prefix}menu ${catKey}`, icon: "REVIEW" },
              { text: "📢 Canal Oficial", url: channelUrl },
            ],
          };
        }),
      });
      if (enviadoCarrusel) return null;
    }

    // ── Submenú específico si se pasa argumento (.menu descargas) ──
    if (sub && !esModoEspecial) {
      const matchedCat = Object.keys(CAT_LABELS).find(c => c === sub || sub.startsWith(c) || c.startsWith(sub)) || sub;
      // `.menu menu` / `.menu menucat`: ahora el propio menú se lista,
      // así que si no hay categoría con ese nombre se muestra ese
      // comando solo, en vez de decir que la categoría no existe.
      const porNombre = (cats.get(matchedCat) || []).length
        ? null
        : [...cats.values()].flat().find((c) => c.name === sub) || null;
      const list = cats.get(matchedCat) || (porNombre ? [porNombre] : []);

      if (list.length === 0) {
        return `❌ La categoría *${sub}* no existe o está vacía.\n\n💡 *Categorías disponibles:*\n> ${catOrder.filter(c => cats.has(c)).join(", ")}`;
      }

      // Con MENU_MODO=lista (o MENU_LISTA=on), el submenú sale como
      // lista desplegable clásica.
      const modoLista = Boolean(categoriaPaginada) || estiloPuesto === "lista";
      if (modoLista) {
        const enviado = await mandarMenuCategoria(sock, ctx.chatId, {
          categoria: { id: matchedCat, titulo: CAT_LABELS[matchedCat] || matchedCat, emoji: CATEGORY_EMOJIS[matchedCat] || "📁" },
          comandos: list.map(c => ({ nombre: c.name, descripcion: c.description || "" })),
          pagina,
          texto: `${greeting}\n\n*${CAT_LABELS[matchedCat] || matchedCat}* · ${list.length} comandos`,
          pie: `Shin-MD v${version} · 反魂`,
          prefijo: prefix,
        }, { cita: ctx.full });
        if (enviado) return null;
      }

      const emoji = CATEGORY_EMOJIS[matchedCat] || "📁";
      const catTitle = CAT_LABELS[matchedCat] || matchedCat.toUpperCase();
      const lines = list.map(c => `\`${prefix}${c.name}\`${getCommandBadges(c)} — ${c.description || "Sin descripción"}`);
      const text = `${greeting}\n\n` + createBracketBox(catTitle, lines, emoji);
      const imagenCat = portadaDeCategoria(matchedCat)?.buffer || null;

      // Tarjeta interactiva con portada HD específica de la categoría + etiqueta 🏷️ + botones rápidos de retorno
      try {
        const enviadoCat = await enviarMenu(sock, ctx.chatId, {
          cuerpo: text,
          pie: `Shin-MD v${version} · 反魂`,
          oferta: ofertaMenu,
          imagen: imagenCat,
          fotoLive: false,
          botones: [
            { text: "📂 Volver al Menú Principal", id: `${prefix}menu` },
            { text: "📜 Ver todos los comandos", id: `${prefix}allmenu` },
          ],
          cita: ctx.full,
          prefijo: prefix,
          notaDeVoz: false,
        });
        if (enviadoCat) return null;
      } catch (err) {
        log.warn("menu: submenú interactivo falló, usando imagen/texto (" + (err.message || err) + ")");
      }

      const fallbackText = text + `\n_Shin-MD v${version} · AGPL-3.0_`;
      const banner = imagenCat || getMenuBanner();
      if (banner) {
        await sock.sendMessage(ctx.chatId, { image: banner, caption: fallbackText }, { quoted: ctx.full });
        return null;
      }
      return fallbackText;
    }

    // ── Ficha de Usuario y Estado del Bot ──
    const esOwner = typeof ctx.isOwner === "function" ? ctx.isOwner(engine?.getOwnerJid?.()) : Boolean(ctx.isOwner);
    const userRole = esOwner ? "👑 Creador / Owner" : (ctx.isAdmin ? "🛡️ Administrador" : "👤 Usuario");
    // Hay gente que se pone el nombre en vertical (un salto de línea entre
    // letra y letra, «-\n𝙂\n𝙞\n𝙣…»). En una línea del menú eso rompe la caja
    // y deja el mensaje hecho un desastre: se aplana a una sola línea.
    const pushName = String(ctx.pushName || "Usuario").replace(/\s+/g, " ").trim() || "Usuario";
    const senderNumber = (ctx.senderId || "").split("@")[0].split(":")[0];

    let headerText = `${greeting}\n\n`;
    headerText += `      *${pushName}*\n\n`;
    headerText += `╭┈┈⫹⫺ *INFORMACIÓN SHIN-MD* ⫹⫺┈┈╮\n`;
    headerText += `│ ◈ *Nombre* : *SHIN-MD*\n`;
    headerText += `│ ◈ *Versión* : *${version}*\n`;
    headerText += `│ ◈ *Motor* : \`Baileys Multi-Device\`\n`;
    headerText += `│ ◈ *Uptime* : *${uptimeFormatted}*\n`;
    headerText += `│ ◈ *Clima* : ${weather}\n`;
    headerText += `│ ◈ *Comandos* : *${seenNames.size} únicos*\n`;
    headerText += `╰┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈╯\n\n`;

    headerText += `╭┈┈⫹⫺ *INFORMACIÓN USUARIO* ⫹⫺┈┈╮\n`;
    headerText += `│ ◈ *Nombre* : *${pushName}*\n`;
    headerText += `│ ◈ *Rango* : *${userRole}*\n`;
    headerText += `│ ◈ *Número* : +${senderNumber}\n`;
    headerText += `│ ◈ *Prefijo* : \`${prefix}\`\n`;
    headerText += `╰┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈╯\n\n`;

    // ── Construcción de Lista de Categorías (respaldo en texto) ──
    let fullCategoriesList = "";

    for (const catKey of catOrder) {
      const list = cats.get(catKey);
      if (!list || list.length === 0) continue;
      const emoji = CATEGORY_EMOJIS[catKey] || "📁";
      const label = CAT_LABELS[catKey] || catKey.toUpperCase();
      const cmdLines = list.map(c => `\`${prefix}${c.name}\`${getCommandBadges(c)}`);
      fullCategoriesList += createBracketBox(label, cmdLines, emoji);
    }

    const channelCtx = getChannelContext({ mentionedJid: [ctx.senderId] });

    // ── Tarjeta de evento (MENU_EVENTO=on) ────────────────────────
    // Va antes del menú y sale pequeña, cerrada, con la firma dentro:
    //   Buenas Noches 🌙
    //   Finaliza hoy a la(s) 2:57 p.m.
    //   Creado por Roxi-svg
    // Apagada por defecto: son dos mensajes por cada `.menu`.
    if (String(process.env.MENU_EVENTO || "").toLowerCase() === "on") {
      const fin = new Date();
      fin.setHours(23, 59, 0, 0);
      await enviarEvento(sock, ctx.chatId, {
        nombre: `${greeting}`,
        descripcion: `Finaliza hoy a la(s) ${fin.toLocaleTimeString("es-MX", { hour: "numeric", minute: "2-digit", hour12: true })}`,
        fin,
      }, { cita: ctx.full }).catch(() => {});
    }

    // ── MENÚ v3.5 (el de por defecto) ─────────────────────────────
    // Un solo mensaje, como en la v3.5.0, construido con el kit nuevo:
    //
    //   · La primera hoja enseña una entrada y el resto en su hoja
    //     inferior (`bottom_sheet`, título «Por favor selecciona el
    //     menú» como siempre); al tocar una categoría se abre su
    //     SEGUNDA hoja nativa con los comandos listos para pulsar.
    //   · La hoja inferior lleva TODAS las categorías, como en la
    //     versión anterior (en el cliente se desplaza y se ven todas),
    //     con los extras al final. Cada categoría trae TODOS sus
    //     comandos dentro de su hoja (por tramos de nueve por sección).
    //
    // Y la etiqueta de oferta 🏷️ con la portada Waguri de siempre,
    // como en la versión anterior: sin ellas el menú se veía pobre.
    if (paginaPrincipal || estiloPuesto === "lista") {
      const todas = catOrder.filter((c) => cats.has(c) && cats.get(c).length > 0);

      // Navegar las páginas de la lista de respaldo (`.menu pagina N`):
      // en ese caso no hace falta repetir la tarjeta, solo la lista.
      if (paginaPrincipal) {
        const listaOk = await mandarMenuPrincipal(sock, ctx.chatId, {
          pagina,
          categorias: todas.map((c) => ({ id: c, titulo: CAT_LABELS[c] || c, comandos: cats.get(c).length, emoji: CATEGORY_EMOJIS[c] || "📁" })),
          texto: `*Elige una categoría*\n> ${todas.length} categorías · ${userRole}`,
          pie: `Shin-MD v${version} · 反魂`,
          prefijo: prefix,
        }, { cita: ctx.full });
        if (listaOk) return null;
      }

      const textoMenu = headerText +
        `╭──〔 📌 *GUÍA RÁPIDA* 〕──⬣\n` +
        `│ 🅞 Dueño • 🅟 Premium • 🅐 Admin\n` +
        `│ 🅖 Grupos • 🅛 Límite\n` +
        `╰─────────────────────────⬣\n\n` +
        `_Toca ☰ Ver categorías y elige una: se abre su hoja con los comandos._\n\n` +
        `📢 *Canal:* ${channelUrl}`;

      const recortar = (texto, max = 60) => {
        const limpio = String(texto || "").replace(/\s+/g, " ").trim();
        return limpio.length <= max ? limpio : limpio.slice(0, max - 1).trimEnd() + "…";
      };

      // La hoja completa, como en la versión anterior que ya estaba
      // trabajada: «Todos los comandos» arriba, una entrada por
      // categoría (todas, sin esconder ninguna detrás de un «más») y
      // los extras al final. En el cliente la hoja se desplaza, así
      // que todas se ven. La segunda hoja manda TODOS los comandos
      // de la categoría, pero por tramos de nueve por sección: una
      // sola sección muy larga la corta el cliente en silencio (por
      // eso antes «no cargaba algunos»); con tramos se ve todo
      // dentro de la misma hoja, sin fila de desborde ni salto a la
      // lista paginada.
      const botonesHoja = [
        { text: "📜 Todos los comandos", id: `${prefix}allmenu`, icon: "DOCUMENT" },
        ...todas.map((c) => {
          const emoji = CATEGORY_EMOJIS[c] || "📁";
          const label = CAT_LABELS[c] || c.toUpperCase();
          const lista = cats.get(c);
          const todasLasFilas = lista.map((cmd) => {
            const nombre = String(cmd.name || "").replace(/:/g, "");
            return {
              title: `${prefix}${nombre}`,
              description: recortar(cmd.description || `Ejecutar ${prefix}${nombre}`),
              id: `${prefix}${nombre}`,
            };
          });
          const secciones = [];
          for (let k = 0; k < todasLasFilas.length; k += 9) {
            const trozo = todasLasFilas.slice(k, k + 9);
            secciones.push({
              // Sin rangos tipo «10–18»: se leían como conteo desde
              // abajo y confundían. Cada tramo solo repite el nombre.
              title: k === 0 ? `${emoji} ${label} (${lista.length})` : `${emoji} ${label}`,
              ...(k === 0 ? { highlight_label: `Shin-MD v${version}` } : {}),
              rows: trozo,
            });
          }
          return {
            text: `${emoji} ${label} Menú`,
            icon: "REVIEW",
            sections: secciones,
          }
        }),
        { text: "📋 Copiar canal oficial", copy: channelUrl, icon: "PROMOTION" },
        { text: "👤 Mi perfil", id: `${prefix}perfil`, icon: "DEFAULT" },
        { text: "📊 Estado del bot", id: `${prefix}status`, icon: "DEFAULT" },
        { text: "🏓 Ping", id: `${prefix}ping`, icon: "DEFAULT" },
      ];

      let enviado = null;
      try {
        enviado = await enviarMenu(sock, ctx.chatId, {
          cuerpo: textoMenu,
          pie: "Shin-MD • Bot de WhatsApp Profesional\ngithub.com/riokuroxi-svg/Shin-MD",
          // La portada de siempre (la Waguri HD) y su etiqueta de
          // oferta 🏷️: en laboratorio se probó sin ellas y el menú se
          // veía pobre. Vuelven tal cual estaban en la versión anterior.
          imagen: portadaPrincipalDelMenu()?.buffer || getMenuBanner(),
          oferta: ofertaMenu,
          botones: botonesHoja,
          todoEnTarjeta: true,
          tituloHoja: "Por favor selecciona el menú",
          botonHoja: "☰ Ver categorías",
          limiteEnHilo: 1,
          cita: ctx.full,
          prefijo: prefix,
          notaDeVoz: String(process.env.MENU_AUDIO || "").trim().toLowerCase() === "on",
        });
      } catch (err) {
        log.warn("menu: la tarjeta no salió (" + (err.message || err) + ")");
        await sock.sendMessage(ctx.chatId, {
          text: "⚠️ No pude dibujar la tarjeta del menú, te lo mando en texto.",
        }, { quoted: ctx.full }).catch(() => {});
      }
      if (enviado) return null;

      // Si la tarjeta no salió: el texto y, debajo, la lista aparte.
      try {
        await sock.sendMessage(ctx.chatId, { text: textoMenu }, { quoted: ctx.full });
      } catch (err) {
        log.warn("menu: el texto del menú no salió (" + (err.message || err) + ")");
      }
      const listaOk = await mandarMenuPrincipal(sock, ctx.chatId, {
        pagina,
        categorias: todas.map((c) => ({ id: c, titulo: CAT_LABELS[c] || c, comandos: cats.get(c).length, emoji: CATEGORY_EMOJIS[c] || "📁" })),
        texto: `*Elige una categoría*\n> ${todas.length} categorías · ${userRole}`,
        pie: `Shin-MD v${version} · 反魂`,
        prefijo: prefix,
      }, { cita: ctx.full });
      if (listaOk) return null;

      // Sin tarjeta ni lista: el catálogo completo en texto, para que
      // ningún comando se pierda en silencio.
      await sock.sendMessage(
        ctx.chatId,
        {
          text:
            headerText +
            readMore +
            fullCategoriesList +
            `\n📢 *Canal Oficial:* ${channelUrl}\n_Shin-MD v${version} · Desarrollado por riokuroxi-svg_`,
          contextInfo: channelCtx,
        },
        { quoted: ctx.full },
      );
      return null;
    }

    // ── MENÚ DE BOTONES (estilo 2, el clásico) ────────────────────
    // Tarjeta con la portada y hasta tres botones rápidos —el único
    // grupo que se pinta en todos los clientes sin mezclar tipos— y
    // el catálogo completo en texto debajo. Antes esta rama metía un
    // `single_select` por categoría (con TODOS sus comandos) en la
    // hoja inferior: el kit reparte a una lista de diez filas y el
    // resto se perdía en silencio, así que categorías enteras no
    // aparecían aunque el envío «saliera bien».
    {
      let enviado = null;
      try {
        enviado = await enviarMenu(sock, ctx.chatId, {
          cuerpo:
            headerText +
            `╭──〔 📌 *GUÍA RÁPIDA* 〕──⬣\n` +
            `│ 🅞 Dueño • 🅟 Premium • 🅐 Admin\n` +
            `│ 🅖 Grupos • 🅛 Límite\n` +
            `╰─────────────────────────⬣\n\n` +
            `_Este menú lleva el catálogo completo en el mensaje de abajo._\n\n` +
            `📢 *Canal:* ${channelUrl}`,
          pie: "Shin-MD • Bot de WhatsApp Profesional\ngithub.com/riokuroxi-svg/Shin-MD",
          imagen: portadaPrincipalDelMenu()?.buffer || getMenuBanner(),
          oferta: ofertaMenu,
          botones: [
            { text: "🗂️ Categorías (.menucat)", id: `${prefix}menucat` },
            { text: "📜 Ver Todo (.allmenu)", id: `${prefix}allmenu` },
            { text: "🏓 Ping", id: `${prefix}ping` },
          ],
          tituloHoja: "Por favor selecciona el menú",
          botonHoja: "☰ Ver categorías",
          limiteEnHilo: 1,
          fotoLive: false,
          viewOnce: pideViewOnce ? true : undefined,
          asociado: pideAsociado,
          cita: ctx.full,
          prefijo: prefix,
          notaDeVoz: String(process.env.MENU_AUDIO || "").trim().toLowerCase() === "on",
        });
      } catch (err) {
        // Antes, un fallo del kit se quedaba en un log y el handler
        // devolvía null SIN MANDAR NADA: el .menu se quedaba en visto y
        // el teléfono no recibía ni el menú ni el aviso. Ahora se avisa
        // en el propio chat y se sigue al texto de abajo.
        log.warn("menu: la tarjeta no salió (" + (err.message || err) + ")");
        await sock.sendMessage(ctx.chatId, {
          text: "⚠️ No pude dibujar la tarjeta del menú, te lo mando en texto.",
        }, { quoted: ctx.full }).catch(() => {});
        enviado = null;
      }
      if (enviado) {
        // El catálogo completo va en texto: es la promesa de este
        // estilo y garantiza que no falte ningún comando.
        await sock.sendMessage(
          ctx.chatId,
          {
            text:
              readMore +
              fullCategoriesList +
              `\n📢 *Canal Oficial:* ${channelUrl}\n_Shin-MD v${version} · Desarrollado por riokuroxi-svg_`,
            contextInfo: channelCtx,
          },
          { quoted: ctx.full },
        );
        return null;
      }
      // si el kit devolvió null (sin botones), sigue el texto de abajo
    }

    // La rama de variantes 1/2/3 ya no existe: si el kit no pudo mandar
    // la tarjeta (MENU_BOTONES=off, sin assets…), sale el texto completo.
    await sock.sendMessage(
      ctx.chatId,
      {
        text:
          headerText +
          readMore +
          fullCategoriesList +
          `\n📢 *Canal Oficial:* ${channelUrl}\n_Shin-MD v${version} · Desarrollado por riokuroxi-svg_`,
        contextInfo: channelCtx,
      },
      { quoted: ctx.full },
    );

    return null;
  },
};
