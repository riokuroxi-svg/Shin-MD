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
      if (!cmd || seenNames.has(cmd.name) || cmd.name === "menu") continue;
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

    const recortarDesc = (texto, max = 48) => {
      const limpio = String(texto || "").replace(/\s+/g, " ").trim();
      if (limpio.length <= max) return limpio;
      const corte = limpio.slice(0, max);
      const ultEspacio = corte.lastIndexOf(" ");
      const base = (ultEspacio > 18 ? corte.slice(0, ultEspacio) : corte)
        .replace(/[\s([,.:;—-]+$/g, "")
        .trim();
      return base ? `${base}…` : `${corte.trim()}…`;
    };

    // ── Estilo del menú: sólo el dueño ──────────────────────────────
    // `.menu 1` deja el desplegable de dos hojas; `.menu 2`, los botones
    // clásicos. En desarrollo: pronto habrá más de dos.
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
      const list = cats.get(matchedCat) || [];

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

    // ── MENÚ CON 👍 (menú de toda la vida) ────────────────────────
    // Con MENU_MODO=lista el menú principal sale como lista desplegable:
    // una fila por categoría, el 👍 delante y el comando escrito al lado.
    // Es el formato de las capturas, el que no dispara avisos de
    // «actualiza WhatsApp» y el que funciona en cualquier cliente.
    if (paginaPrincipal || estiloPuesto === "lista") {
      // ── UNA sola burbuja, con DOBLE HOJA ──────────────────────────
      // Antes esto eran dos mensajes: la portada en texto (o con el texto
      // de pie de foto) y, debajo, la lista suelta. Se veía como si el
      // menú se mandara dos veces, y el pie de foto de una imagen se corta
      // a 1024 caracteres — con estas cajas, a media caja.
      //
      // Ahora sale en una tarjeta con la portada, la etiqueta de la oferta
      // (`limited_time_offer`) y **todas las categorías dentro**: WhatsApp
      // enseña una en el hilo y el resto en la hoja que sube desde abajo
      // (`bottom_sheet`). Cada categoría es a su vez un `single_select`, así
      // que al tocarla se abre su SEGUNDA hoja nativa con los comandos ya
      // listos para pulsar, sin mandar otro mensaje. Es el formato de la
      // 4.0.0, que se había perdido.
      //
      // Lo que se quedó viejo en la 4.0.0 no fue la hoja: era la mezcla. Esa
      // tarjeta llevaba un enlace, una respuesta rápida y los selectores en el
      // mismo mensaje, y con eso WhatsApp Web descarta el mensaje entero. Aquí
      // van SOLO selectores, y los extras (todos los comandos, perfil, ping)
      // en su propia hoja.
      const textoMenu = headerText +
        `╭──〔 📌 *GUÍA RÁPIDA* 〕──⬣\n` +
        `│ 🅞 Dueño • 🅟 Premium • 🅐 Admin\n` +
        `│ 🅖 Grupos • 🅛 Límite\n` +
        `╰─────────────────────────⬣\n\n` +
        `_Toca ☰ Ver categorías y elige una: se abre su hoja con los comandos._\n\n` +
        `📢 *Canal:* ${channelUrl}`;

      // Las categorías con comandos: la tarjeta las lleva todas dentro y, si la
      // tarjeta no sale, el respaldo de abajo las manda como lista aparte.
      const todas = catOrder.filter((c) => cats.has(c));

      // Una entrada por categoría. La hoja nativa admite diez filas por
      // sección: se mandan nueve comandos y, si hay más, una fila que abre la
      // categoría entera en su propio mensaje.
      const botonesHoja = todas
        .filter((c) => cats.get(c).length > 0)
        .map((c) => {
          const emoji = CATEGORY_EMOJIS[c] || "📁";
          const label = CAT_LABELS[c] || c.toUpperCase();
          const lista = cats.get(c);
          const filasCat = lista.slice(0, 9).map((cmd) => {
            const nombreLimpio = String(cmd.name || "").replace(/:/g, "");
            return {
              title: `${prefix}${nombreLimpio}`,
              description: recortarDesc(cmd.description || `Ejecutar ${prefix}${nombreLimpio}`, 60),
              id: `${prefix}${nombreLimpio}`,
            };
          });
          if (lista.length > 9) {
            filasCat.push({
              title: `📜 Ver los ${lista.length}`,
              description: "la categoría entera",
              id: `${prefix}menu ${c}`,
            });
          }
          return {
            text: `${emoji} ${label}`,
            icon: "REVIEW",
            sections: [{ title: `${emoji} ${label} (${lista.length})`, rows: filasCat }],
          };
        });

      // Los extras, en su propia hoja: así no hay ni un enlace ni una respuesta
      // rápida suelta en la tarjeta.
      if (botonesHoja.length) {
        botonesHoja.push({
          text: "📌 Más opciones",
          icon: "DEFAULT",
          sections: [
            {
              title: "Más opciones",
              rows: [
                { title: "📜 Todos los comandos", description: "la lista entera", id: `${prefix}allmenu` },
                { title: "👤 Mi perfil", description: "tu ficha y tu nivel", id: `${prefix}perfil` },
                { title: "🏓 Ping", description: "ver si responde", id: `${prefix}ping` },
              ],
            },
          ],
        });
      }

      let enviado = null;
      try {
        enviado = await enviarMenu(sock, ctx.chatId, {
          cuerpo: textoMenu,
          pie: `Shin-MD v${version} · 反魂`,
          imagen: portadaPrincipalDelMenu()?.buffer || getMenuBanner(),
          oferta: ofertaMenu,
          tituloHoja: "Por favor selecciona el menú",
          botonHoja: "☰ Ver categorías",
          limiteEnHilo: 1,
          botones: botonesHoja,
          todoEnTarjeta: true,
          cita: ctx.full,
          prefijo: prefix,
          notaDeVoz: String(process.env.MENU_AUDIO || "").trim().toLowerCase() === "on",
        });
      } catch (err) {
        log.warn("menu: la tarjeta de la lista no salió (" + (err.message || err) + ")");
      }

      if (enviado) return null;

      // Si la tarjeta no salió (MENU_BOTONES=off, sin assets…), lo de antes:
      // el texto y, debajo, la lista como mensaje aparte.
      try {
        await sock.sendMessage(ctx.chatId, { text: textoMenu }, { quoted: ctx.full });
      } catch (err) {
        log.warn("menu: el texto del menú no salió (" + (err.message || err) + ")");
      }
      const listaAparte = await mandarMenuPrincipal(sock, ctx.chatId, {
        pagina,
        categorias: todas.map((c) => ({ id: c, titulo: CAT_LABELS[c] || c, comandos: cats.get(c).length, emoji: CATEGORY_EMOJIS[c] || "📁" })),
        texto: `*Elige una categoría*\n> ${todas.length} categorías · ${userRole}`,
        pie: `Shin-MD v${version} · 反魂`,
        prefijo: prefix,
      }, { cita: ctx.full });
      if (listaAparte) return null;
    }

    // ── MENÚ ÚNICO (menu-kit) ─────────────────────────────────────
    // Una sola burbuja: portada HD normal (`assets/brand/waguri-main.jpg`)
    // con etiqueta
    // `🏷️ limited_time_offer` + hoja inferior nativa (`bottom_sheet`)
    // con `icon: "REVIEW"` (👍) y 2.ª hoja nativa (`single_select`) por
    // categoría con todos sus comandos listos para pulsar.
    // Se puede cambiar con MENU_MODO=clasico o MENU_BOTONES=off.
    {
      const botonesHoja = [
        { text: "📢 Visitar Canal Oficial", url: channelUrl },
        { text: "📜 Todos los comandos", id: `${prefix}allmenu`, icon: "DOCUMENT" },
        ...catOrder
          .filter((catKey) => cats.has(catKey) && cats.get(catKey).length > 0)
          .map((catKey) => {
            const emoji = CATEGORY_EMOJIS[catKey] || "📁";
            const label = CAT_LABELS[catKey] || catKey.toUpperCase();
            const listaCmds = cats.get(catKey);
            return {
              text: `${emoji} ${label} Menú`,
              icon: "REVIEW",
              sections: [
                {
                  title: `${emoji} ${label} (${listaCmds.length})`,
                  highlight_label: `Shin-MD v${version}`,
                  rows: listaCmds.map((c) => {
                    const nombreLimpio = String(c.name || "").replace(/:/g, "");
                    return {
                      title: `${prefix}${nombreLimpio}`,
                      description: recortarDesc(c.description || `Ejecutar ${prefix}${nombreLimpio}`),
                      id: `${prefix}${nombreLimpio}`,
                    };
                  }),
                },
              ],
            };
          }),
        { text: "📋 Copiar canal oficial", copy: channelUrl, icon: "PROMOTION" },
        { text: "👤 Mi perfil", id: `${prefix}perfil`, icon: "DEFAULT" },
        { text: "📊 Estado del bot", id: `${prefix}status`, icon: "DEFAULT" },
        { text: "🏓 Ping", id: `${prefix}ping`, icon: "DEFAULT" },
      ];

      let enviado = null;
      try {
        enviado = await enviarMenu(sock, ctx.chatId, {
          cuerpo: headerText +
            `╭──〔 📌 *GUÍA RÁPIDA* 〕──⬣\n` +
            `│ 🅞 Dueño • 🅟 Premium • 🅐 Admin\n` +
            `│ 🅖 Grupos • 🅛 Límite\n` +
            `╰─────────────────────────⬣\n\n` +
            `_Toca el botón de abajo y elige una categoría._\n\n` +
            `📢 *Canal:* ${channelUrl}`,
          pie: `Shin-MD v${version} • 反魂`,
          botones: botonesHoja,
          tituloHoja: "Por favor selecciona el menú",
          botonHoja: "☰ Ver categorías",
          limiteEnHilo: 1,
          oferta: ofertaMenu,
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
      if (enviado) return null;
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
