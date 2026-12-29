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
//  router.js — Router de comandos
//  Pipeline: mensaje → middlewares before → serializar →
//            detectar prefijo/comando → cooldown → permisos → handler
//  Todo envío pasa por la cola anti-ban del engine.
// ═══════════════════════════════════════════════════════════════════

import log from "#logger";
import { loadCommands, reloadCommand } from "#commands";
import { serializeMessage } from "#serialize";
import { buildCommandContext } from "./context.js";
import createCooldown from "#cooldown";
import checkPermissions from "#permissions";
import { parseButtonResponse } from "#interactive";
import { mantenerEscribiendo, cerrarPresenciaTrasEnvio } from "#lib/menu-kit/presencia";
import db from "../services/ginko-db.js";

export const BOT_PREFIXES = process.env.BOT_PREFIX
  ? (process.env.BOT_PREFIX.includes(",") ? process.env.BOT_PREFIX.split(",").map(p => p.trim()) : [process.env.BOT_PREFIX.trim()])
  : [".", "/", "#", "!"];

export const BOT_PREFIX = BOT_PREFIXES[0] || ".";

let selfMode = { value: false, ts: 0 };
function isSelfMode(sock) {
  const now = Date.now();
  if (now - selfMode.ts < 30000) return selfMode.value;
  selfMode.ts = now;
  try {
    const botJid = sock?.user?.id;
    if (!botJid) { selfMode.value = false; return false; }
    const settings = db.getSettings(botJid) || {};
    selfMode.value = !!settings.self;
  } catch {
    selfMode.value = false;
  }
  return selfMode.value;
}

export function createRouter(engine, opts) {
  opts = opts || {};
  const cooldown = createCooldown(opts.cooldown);
  let commands = null;

  async function init() {
    commands = await loadCommands();
    log.success("Router listo — prefijos [" + BOT_PREFIXES.join(" ") + "], " + countUnique() + " comandos únicos");
  }

  function countUnique() {
    if (!commands) return 0;
    const seen = new Set();
    for (const [name, cmd] of commands) seen.add(cmd.name);
    return seen.size;
  }

  function getCommand(name) {
    if (!commands) return null;
    return commands.get(name) || null;
  }

  function commandList() {
    if (!commands) return [];
    const seen = new Set();
    const out = [];
    for (const [, cmd] of commands) {
      if (!seen.has(cmd.name)) { seen.add(cmd.name); out.push(cmd); }
    }
    return out;
  }

  async function reload(name) {
    if (!name) {
      commands = await loadCommands();
      return true;
    }
    return reloadCommand(name, commands);
  }

  /**
   * Ejecuta hooks before() registrados (antilink, antistatus, afk...)
   */
  async function runBefores(sock, ctx) {
    if (!commands?.befores?.length) return;
    // Un solo constructor de contexto para hooks y comandos (context.js).
    const { msg, groupMetadata, participants, isAdmins, isBotAdmins, isOwner } =
      await buildCommandContext(sock, ctx, engine, { commandName: ctx.commandName });

    for (const hook of commands.befores) {
      try {
        await hook.fn({ msg, sock, groupMetadata, participants, isAdmins, isBotAdmins, isOwner });
      } catch (err) {
        log.error(`Hook before (${hook.name}): ` + (err.message || err));
      }
    }
  }

  /**
   * Punto de entrada para cada mensaje entrante.
   */
  async function handle(sock, msg) {
    try {
      // Estados dentro de grupos (Baileys 7.2+). Llegan como un mensaje del
      // grupo marcado con `isGroupStatus`, así que el corte de
      // `status@broadcast` no los ve: el texto del estado se procesaría como
      // si alguien lo hubiera escrito.
      if (msg?.isGroupStatus || msg?.statusKind === "group") return;

      // Respuesta de botón (clic en un botón interactivo)
      const btnId = parseButtonResponse(msg);
      if (btnId) {
        const [btnCmdRaw, ...btnArgs] = String(btnId).trim().split(":");
        const btnArg = btnArgs.join(" ");
        const yaTienePrefijo = BOT_PREFIXES.some((p) => p && btnCmdRaw.startsWith(p));
        const textoVirtual =
          (yaTienePrefijo ? btnCmdRaw : BOT_PREFIX + btnCmdRaw) + (btnArg ? " " + btnArg : "");
        const virtualMsg = {
          ...msg,
          message: { conversation: textoVirtual },
        };
        return handle(sock, virtualMsg);
      }

      const ctx = serializeMessage(msg, sock);
      if (!ctx.text || ctx.chatId === "status@broadcast") return;

      // ── Filtro silencioso de Kanshi (ANTES del router de comandos) ──
      // Analiza el mensaje y, si detecta spam/scam, lo borra y aplica
      // strike SILENCIOSO; al superar maxWarns, expulsa. Nunca responde al
      // usuario. Los casos dudosos (ruta review) quedan solo en bitácora.
      // Si el motor no está disponible, no bloquea nada (degradación).
      try {
        const kanshi = engine?.getKanshi?.();
        if (kanshi) {
          await kanshi.filtrarMensaje(sock, {
            chatId: ctx.chatId,
            senderId: ctx.senderId,
            texto: ctx.text,
            mensajeCrudo: msg,
            esGrupo: ctx.isGroup,
            esAdminOPropio: ctx.fromMe || ctx.isOwner?.(engine.getOwnerJid?.()),
            grupoHabilitado: db.getChat(ctx.chatId)?.kanshi === 1,
          });
        }
      } catch (e) {
        log.warn("Kanshi filtro: " + (e?.message || e));
      }

      // Detectar prefijo
      let usedPrefix = "";
      for (const p of BOT_PREFIXES) {
        if (ctx.text.startsWith(p)) {
          usedPrefix = p;
          break;
        }
      }

      ctx.usedPrefix = usedPrefix;

      // Nombre tecleado por el usuario (normalizado). Se calcula aquí
      // porque los hooks `before` reciben `msg.command`: antilink lo usa
      // para no expulsar a quien invoca el comando de invitación.
      const typed = ctx.text.slice(usedPrefix.length).trim().split(/\s+/)[0] || "";
      ctx.commandName = typed.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

      // Log visual en terminal para todo mensaje recibido (estilo Ginko-MD)
      if (typeof opts.onMessage === "function") {
        try { opts.onMessage(ctx, usedPrefix); } catch {}
      }

      // ── Ejecutar middlewares 'before' (anti-link, anti-status, afk...) ──
      await runBefores(sock, ctx);

      // Si está en self mode (solo dueño), rechazar a cualquiera que no sea el owner
      const ownerJid = engine?.getOwnerJid?.();
      const isOwnerUser = ctx.isOwner ? ctx.isOwner(ownerJid) : false;
      if (isSelfMode(sock) && !isOwnerUser && !ctx.fromMe) return;

      // Si no tiene prefijo, no procesar como comando
      if (!usedPrefix) return;

      // Evitar responder a mensajes propios enviados por el bot que NO son del owner
      if (ctx.fromMe && !isSelfMode(sock) && !isOwnerUser) return;

      const raw = ctx.text.slice(usedPrefix.length).trim();
      if (!raw) return;

      const cmd = getCommand(ctx.commandName);
      if (!cmd) return;

      // Doble palomita azul: el usuario ve que el bot leyó su comando.
      // Solo en comandos reales (no en cada mensaje del grupo) para no
      // mandar tráfico de más. Nunca frena ni rompe el comando.
      if (!ctx.fromMe && process.env.READ_RECEIPTS !== "0" && typeof sock.readMessages === "function") {
        try { sock.readMessages([msg.key]).catch(() => {}); } catch {}
      }

      // Cooldown / antispam (el dueño nunca queda silenciado al probar comandos)
      if (cooldown.check({ senderId: ctx.senderId, cmd, text: ctx.text, isOwner: isOwnerUser })) return;

      // Permisos
      const denied = await checkPermissions(sock, ctx, cmd, engine);
      if (denied) {
        await sock.sendMessage(ctx.chatId, { text: denied }, { quoted: msg });
        return;
      }

      // Ejecutar
      const start = Date.now();
      const sendQueue = engine?.getSendQueue?.();
      const usePriority = !!(cmd.priority && sendQueue && typeof sendQueue.enterPriority === "function");
      if (usePriority) sendQueue.enterPriority();
      // El bug del bot «mudo»: la respuesta del handler vuelve como string y se
      // envía AQUÍ, después del handler. Sin nada que mantenga el teclado, un
      // comando lento termina y el chat se queda sin «escribiendo…» ni mensaje
      // hasta que la cola sirve el envío (con el tope del warm-up o el ritmo,
      // eso puede tardar minutos). La presencia se enciende con el handler y se
      // apaga cuando la respuesta ya salió (ver presencia.js).
      const pararPresencia = process.env.PRESENCE_TYPING !== "0" && typeof sock.sendPresenceUpdate === "function"
        ? mantenerEscribiendo(sock, ctx.chatId) : null;
      try {
        const result = await cmd.handler(sock, ctx, engine, commands);
        const ms = Date.now() - start;

        if (typeof opts.onCommand === "function") {
          try { opts.onCommand(ctx, cmd.name, ms); } catch {}
        } else if (ms > 1000) {
          log.gray("Comando " + cmd.name + " tardó " + ms + "ms");
        }

        if (typeof result === "string" && result.length > 0) {
          await sock.sendMessage(ctx.chatId, { text: result }, { quoted: msg });
        }
      } finally {
        await cerrarPresenciaTrasEnvio(sock, ctx.chatId, pararPresencia, engine);
        if (usePriority) sendQueue.exitPriority();
      }
    } catch (err) {
      log.error("Router: " + (err.message || err), err);
      try {
        await sock.sendMessage(msg.key.remoteJid, { text: "⚠️ Error interno al procesar el comando." }, { _priority: true });
      } catch {}
    }
  }

  return { init, handle, reload, getCommand, commandList, countUnique, PREFIX: BOT_PREFIX, PREFIXES: BOT_PREFIXES };
}

export default createRouter;
