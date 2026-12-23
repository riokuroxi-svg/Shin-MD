/**

· Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
· Copyright (C) 2026 riokuroxi-svg
· SPDX-License-Identifier: AGPL-3.0-only
·
· Este archivo está protegido. El uso de IA, traducción, refactorización o
· reescritura de código NO exime de las obligaciones de la licencia AGPL-3.0.
· Ver archivo NOTICE para más detalles.
  */
import fs from "fs";
import path from "path";
import { fileURLToPath, pathToFileURL } from "node:url";
import log from "#logger";
import { buildCommandContext, downloadMediaFromObject } from "./context.js";

// Re-export: el resto del bot (router, tests) lo importa desde "#commands".
// El original sigue viviendo en context.js, donde no crea ciclos.
export { downloadMediaFromObject };

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CMDS_DIR = path.resolve(__dirname, "../../cmds");

function scanFiles(dir) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!entry.name.startsWith("_")) results.push(...scanFiles(full));
    } else if (entry.isFile() && entry.name.endsWith(".js") && !entry.name.startsWith("_")) {
      results.push(full);
    }
  }
  return results;
}

export function wrapGinkoCmd(gk) {
  const names = Array.isArray(gk.command) ? gk.command : [gk.command];
  const mainName = names[0] || "cmd";
  return {
    name: mainName,
    aliases: names.slice(1),
    menuNames: Array.isArray(gk.menuNames) ? gk.menuNames : undefined,
    category: gk.category || "utils",
    description: gk.description || "",
    cooldown: 3,
    adminOnly: !!(gk.adminOnly || gk.isAdmin),
    botAdmin: !!(gk.botAdmin || gk.isBotAdmin),
    ownerOnly: !!(gk.ownerOnly || gk.isOwner),
    groupOnly: !!(gk.groupOnly || gk.isGroup),
    priority: !!gk.priority,
    handler: async (sock, ctx, engine) => {
      // Mismo contexto exacto que reciben los hooks `before` (context.js).
      // Antes esta función construía su propia copia, más rica que la de
      // los hooks; esa divergencia ya no puede volver a ocurrir.
      const { msg, groupMetadata, participants, isAdmins, isBotAdmins, isOwner } =
        await buildCommandContext(sock, ctx, engine, { commandName: ctx.commandName || mainName });

      try {
        await gk.run({
          msg,
          sock,
          usedPrefix: ctx.usedPrefix || ".",
          text: ctx.arg || "",
          command: mainName,
          args: ctx.args || [],
          groupMetadata,
          participants,
          isAdmins,
          isBotAdmins,
          isOwner,
        });
      } catch (err) {
        log.error("Ginko cmd '" + mainName + "': " + (err.message || err));
        try {
          await sock.sendMessage(ctx.chatId, { text: "⚠️ " + (err.message || "Error") }, { quoted: ctx.full });
        } catch {}
      }
    },
  };
}

function registrarDefinicion(shinCmd, nombre, filePath, commands, contadores) {
  const rel = path.relative(CMDS_DIR, filePath);
  const prev = commands.get(nombre);
  if (prev) {
    contadores.duplicados++;
    if (contadores.duplicados <= 10) {
      log.warn("Duplicado: '" + nombre + "' (" + rel + ") reemplaza a " + (prev.file || "?"));
    }
  }
  const base = { ...shinCmd, name: nombre, file: rel };
  commands.set(nombre, base);
  if (Array.isArray(shinCmd.aliases)) {
    for (const alias of shinCmd.aliases) {
      if (alias) commands.set(String(alias).toLowerCase(), base);
    }
  }
  // `menuNames` permite que un solo comando con muchos alias (reacciones,
  // juegos de cartas) aparezca en el menú como si fueran comandos propios,
  // sin duplicar ni una línea de lógica. Cada nombre se registra como una
  // vista del mismo handler.
  if (Array.isArray(shinCmd.menuNames)) {
    for (const menuName of shinCmd.menuNames) {
      const nombreMenu = String(menuName || "").toLowerCase().trim();
      if (!nombreMenu || nombreMenu === nombre) continue;
      const existente = commands.get(nombreMenu);
      if (existente && existente.file && existente.file !== rel) {
        contadores.duplicados++;
        log.warn("menuNames: '" + nombreMenu + "' ya existe en " + existente.file + "; no se duplica desde " + rel);
        continue;
      }
      commands.set(nombreMenu, { ...base, name: nombreMenu, aliases: [], menuNames: undefined });
    }
  }
}

function registrarModulo(cmd, filePath, commands, contadores) {
  const definiciones = Array.isArray(cmd) ? cmd : [cmd];
  let registrados = 0;
  definiciones.forEach((definicion, indice) => {
    if (!definicion) return;
    let shinCmd;
    if (typeof definicion.handler === "function") {
      shinCmd = { ...definicion };
      contadores.shin++;
    } else if (definicion.command && typeof definicion.run === "function") {
      shinCmd = wrapGinkoCmd(definicion);
      contadores.ginko++;
    } else {
      return;
    }
    const baseName = shinCmd.name || path.basename(filePath, ".js");
    const nombre = definiciones.length > 1 && !shinCmd.name
      ? baseName + "#" + (indice + 1)
      : String(baseName).toLowerCase();
    registrarDefinicion(shinCmd, nombre, filePath, commands, contadores);
    registrados++;
  });
  return registrados;
}

export async function loadCommands() {
  const commands = new Map();
  const befores = [];
  if (!fs.existsSync(CMDS_DIR)) return commands;

  const files = scanFiles(CMDS_DIR);
  const contadores = { shin: 0, ginko: 0, duplicados: 0 };

  for (const filePath of files) {
    try {
      const mod = await import(pathToFileURL(filePath).href + "?t=" + Date.now());
      const cmd = mod.default || mod;

      if (typeof mod.before === "function") {
        befores.push({ name: path.basename(filePath, ".js"), fn: mod.before });
      }

      if (!cmd) continue;
      registrarModulo(cmd, filePath, commands, contadores);
    } catch (err) {
      log.error("Carga: " + path.relative(CMDS_DIR, filePath) + ": " + (err.message || err));
    }
  }

  // El Map lleva los hooks pegados como propiedad. Se tipa explícito
  // porque "un Map con una propiedad extra" no existe en el sistema de
  // tipos; lo limpio sería devolver { commands, befores }.
  /** @type {any} */ (commands).befores = befores;
  const unique = contadores.shin + contadores.ginko - contadores.duplicados;
  log.success(unique + " comandos únicos (" + contadores.shin + " Shin, " + contadores.ginko + " Ginko) · " + commands.size + " entradas con aliases" + (contadores.duplicados ? " · " + contadores.duplicados + " duplicados" : "") + (befores.length ? " · " + befores.length + " hooks before" : ""));
  return commands;
}

export async function reloadCommand(name, commands) {
  const current = commands.get(name);
  if (!current) return false;
  try {
    const mod = await import(pathToFileURL(path.join(CMDS_DIR, current.file)).href + "?t=" + Date.now());
    const cmd = mod.default || mod;
    if (!cmd || (!cmd.handler && !(cmd.command && cmd.run) && !Array.isArray(cmd))) return false;
    const contadores = { shin: 0, ginko: 0, duplicados: 0 };
    registrarModulo(cmd, path.join(CMDS_DIR, current.file), commands, contadores);
    log.success("Recargado: " + name);
    return true;
  } catch (err) {
    log.error("Recarga " + name + ": " + (err.message || err));
    return false;
  }
}

export default { loadCommands, reloadCommand, downloadMediaFromObject, CMDS_DIR };
