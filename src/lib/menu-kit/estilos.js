/**
 * Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
 * Copyright (C) 2026 riokuroxi-svg
 * SPDX-License-Identifier: AGPL-3.0-only
 * Parte de Shin-MD. Mantener este header es obligatorio por AGPL.
 */
// ═══════════════════════════════════════════════════════════════════
//  estilos.js — cómo se entrega el menú, y quién decide.
//
//  No es lo mismo que «la estética»: aquí sólo está el vehículo, la
//  forma del mensaje.
//
//    1  lista     La cara de la v3.5.0 en UNA sola burbuja, construida
//                 con el kit nuevo: la hoja inferior con todas las categorías
//                 y los extras al final, y la segunda hoja por
//                 categoría con su desborde paginado. Es el que viene
//                 puesto. En iPhone/Mac no se pinta (ver MENUS.md §2).
//    2  clasico   botones de respuesta, hasta tres. Se pinta en todos,
//                 pero no lleva desplegable: el catálogo va en el texto.
//
//  Quien decide es el dueño, con `.menu 1` o `.menu 2`. Quien escribe
//  al bot no elige nada: ve el mismo menú que el dueño dejó puesto.
//
//  Sigue en desarrollo: los dos funcionan y están probados, pero la
//  idea es tener más de dos y que el dueño los cambie sobre la marcha.
// ═══════════════════════════════════════════════════════════════════

/** Los estilos que hay hoy, por número, que es como se eligen. */
export const ESTILOS = {
  1: {
    id: 1,
    clave: "lista",
    nombre: "Menú Shin-MD (v3.5)",
    descripcion: "La cara del menú de la v3.5.0 en un solo mensaje: portada, cabeceras de bot y usuario, guía rápida y pie. Las categorías van todas en la hoja inferior, como siempre: al tocar una se abre su segunda hoja con los comandos listos para pulsar, con todos sus comandos dentro de la misma hoja, por tramos si es grande.",
    sePintaEn: "Android sí · WhatsApp Web pide abrir el teléfono · iPhone y Mac no (es el precio de la hoja dentro de la tarjeta)",
    recomendado: true,
  },
  2: {
    id: 2,
    clave: "clasico",
    nombre: "Menú de botones",
    descripcion: "La tarjeta con hasta tres botones rápidos y, debajo, el catálogo completo en texto. Sin desplegable: no hay lista que abrir.",
    sePintaEn: "Web, Android, iPhone y Mac",
    recomendado: false,
  },
};

/** El que se usa cuando nadie ha elegido. */
export const ESTILO_POR_DEFECTO = "lista";

/**
 * Las variantes de `.setmenu` (v1…v4) son la estética —banner, vídeo,
 * ficha compacta—, no el vehículo. Todas ellas se entregan como lista:
 * es la única forma que se pinta en todos los teléfonos.
 */
export const VARIANTE_A_ESTILO = { 1: "lista", 2: "lista", 3: "lista", 4: "lista" };

/**
 * Traduce lo que escribe el dueño a una clave de estilo.
 *
 * Acepta el número (`1`, `"1"`) y el nombre (`"lista"`). No adivina: si
 * no lo reconoce, devuelve `null` para que quien llama pueda decir qué
 * opciones hay, en vez de cambiar el menú a algo que nadie pidió.
 *
 * @param {string|number} valor
 * @returns {"lista"|"clasico"|null}
 */
export function estiloPorNumero(valor) {
  const v = String(valor ?? "").trim().toLowerCase();
  if (!v) return null;
  const porClave = Object.values(ESTILOS).find((e) => e.clave === v);
  if (porClave) return porClave.clave;
  const porNombre = Object.values(ESTILOS).find((e) => e.nombre.toLowerCase() === v);
  if (porNombre) return porNombre.clave;
  const n = Number(v);
  return ESTILOS[n] ? ESTILOS[n].clave : null;
}

/** El número de un estilo, para guardarlo en la base. */
export function numeroDeEstilo(clave) {
  const e = Object.values(ESTILOS).find((x) => x.clave === String(clave || "").trim().toLowerCase());
  return e ? e.id : ESTILOS[1].id;
}

/**
 * El estilo que está puesto ahora mismo.
 *
 * Orden: lo que diga el entorno (para no romper a quien ya lo tenía así),
 * después lo que guardó el dueño, y si no hay nada, el de por defecto.
 *
 * @param {{env?: object, ajustes?: object|null}} [op]
 * @returns {"lista"|"clasico"}
 */
export function estiloActual(op = {}) {
  const env = op.env || process.env || {};

  const delEntorno = estiloPorNumero(env.MENU_MODO);
  if (delEntorno) return delEntorno;
  if (String(env.MENU_LISTA || "").trim().toLowerCase() === "on") return "lista";
  if (["clasico", "buttons", "legacy"].includes(String(env.MENU_MODO || "").trim().toLowerCase())) return "clasico";

  const guardado = op.ajustes?.menu_estilo;
  if (guardado !== undefined && guardado !== null && String(guardado).trim() !== "") {
    const delGuardado = estiloPorNumero(guardado) || VARIANTE_A_ESTILO[Number(guardado)];
    if (delGuardado) return delGuardado;
  }

  return ESTILO_POR_DEFECTO;
}

/**
 * El texto que se le manda al dueño cuando pide ver o cambiar el menú.
 *
 * @param {string} prefijo
 * @param {string} [actual]
 * @returns {string}
 */
export function fichaEstilos(prefijo = ".", actual = ESTILO_POR_DEFECTO) {
  const lineas = ["🎨 *ESTILO DEL MENÚ*", ""];
  for (const e of Object.values(ESTILOS)) {
    const puesto = e.clave === actual ? " ← *puesto*" : "";
    lineas.push(`*${e.id}.* ${e.nombre}${puesto}${e.recomendado ? " _(recomendado)_" : ""}`);
    lineas.push(`> ${e.descripcion}`);
    lineas.push(`> _Se ve en: ${e.sePintaEn}_`);
    lineas.push("");
  }
  lineas.push(`Cámbialo con \`${prefijo}menu 1\` o \`${prefijo}menu 2\`.`);
  lineas.push("_En desarrollo: pronto habrá más._");
  return lineas.join("\n");
}

export default {
  ESTILOS,
  ESTILO_POR_DEFECTO,
  VARIANTE_A_ESTILO,
  estiloPorNumero,
  numeroDeEstilo,
  estiloActual,
  fichaEstilos,
};
