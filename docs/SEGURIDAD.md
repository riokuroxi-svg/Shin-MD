# Seguridad del conector: qué avisos hay y cómo se comprueba

_Actualizado el 14-dic-2026_
_Conector: `@whiskeysockets/baileys@7.0.2` + `libsignal@6.0.1`_
_Comprobación: `node security/avisos-baileys.mjs` (sin red, sin dependencias)_

---

## 1. La pregunta que responde este documento

**¿La versión de Baileys que voy a ejecutar está por debajo de algún aviso de
seguridad publicado?** No «¿npm dice que todo está bien?», sino la pregunta de
verdad, contestada contra lo que hay en `package-lock.json`.

## 2. Por qué `npm audit` no sirve para esto

Tres motivos, y ninguno es un fallo del auditor:

1. **Los avisos de Baileys son avisos del repositorio.** Se publicaron en
   `WhiskeySockets/Baileys` → *Security advisories*, no en la base global de
   asesorías de GitHub que consulta `npm audit`. El auditor no los conoce y
   devuelve verde aunque la versión sea vulnerable.
2. **`baileys` entra como alias.** En `package.json` es
   `"baileys": "npm:@whiskeysockets/baileys@7.0.2"`. El nombre instalado no es
   el nombre publicado, y eso rompe el emparejamiento paquete↔aviso.
3. **`libsignal` va forzado por `overrides`.** El árbol resuelto no es el que
   el auditor espera; de hecho, hasta el 14-dic-2026 el `override` lo dejaba
   clavado en 6.0.0 mientras el paquete pedía `^6.0.1`.

Lo que sí ve `npm audit` hoy en este repositorio está resuelto: la cadena de
`cheerio` y `axios` quedó fijada a versiones parcheadas el 24-dic-2026, con
`npm audit --omit=dev` en **0 vulnerabilidades**. El detalle está en la
sección 7 al final de este documento.

## 3. Cómo se comprueba de verdad

`security/avisos-baileys.mjs` lee `package-lock.json`, saca las versiones
**resueltas** de `baileys` y `libsignal` y las compara contra una tabla con los
avisos publicados, su rango afectado y la versión que los parchea.

```bash
node security/avisos-baileys.mjs              # informe legible
node security/avisos-baileys.mjs --json       # para máquinas
node security/avisos-baileys.mjs --estricto   # sale != 0 si hay algo abierto
```

Detalles que importan:

- **Precedencia semver con prerelease.** `7.0.0-rc14` es *anterior* a `7.0.0`.
  Sin eso, una rc se colaría como «más nueva» y el auditor diría que sí a todo.
- **«No aplica» no es «cubierto».** Un aviso que empieza en 7.1.1 no afecta a
  la 7.0.2; el informe lo dice así en vez de fingir que el parche lo cubrió.
- **La tabla es manual y a propósito.** Se copia del campo *affected versions*
  de cada aviso publicado. Actualizarla es parte del mantenimiento; inventar
  rangos sería peor que no comprobar nada.

`test/avisos-baileys.test.js` vigila al vigilante: comprueba que con
`rc14 + libsignal 6.0.0` salen siete avisos abiertos, que con `7.0.2 + 6.0.1`
no sale ninguno, y que con `7.1.1` vuelve a morder el aviso de LID→PN. Y una
prueba final audita el lockfile real: si alguien baja la versión, la suite se
pone roja.

## 4. Estado actual

| Paquete | Versión | Avisos abiertos |
|---|---|---|
| `baileys` | 7.0.2 | ninguno de los que le aplican |
| `libsignal` | 6.0.1 | ninguno |

## 5. Cuando salga un aviso nuevo

1. Copiar el `GHSA-…` y su rango afectado a la tabla de
   `security/avisos-baileys.mjs`.
2. `node security/avisos-baileys.mjs --estricto` → debe salir en rojo.
3. Subir la versión en `package.json` (y el `override` si toca a libsignal).
4. `npm install` y revisar que los parches de [CONECTOR.md](CONECTOR.md) sigan
   aplicando: si un arreglo ya viene de fábrica, el script lo marca y se borra
   del `patch-baileys.cjs` con su prueba.
5. `npm test` completo y `node security/avisos-baileys.mjs --estricto` en verde.

## 6. Lo que este documento no promete

- No dice que el bot sea «seguro»: dice que las versiones instaladas no están
  por debajo de los avisos **conocidos y publicados** de Baileys y libsignal.
- No cubre el resto del árbol de dependencias.
- No sustituye la revisión de un aviso concreto: el rango dice si te toca, no
  si tu uso del conector lo hace explotable.

## 7. Cierre de los avisos de `npm audit` (24-dic-2026)

Autor: Roxi <riokuroxi@gmail.com>

El job `dependencias · sin avisos altos` (`npm audit --omit=dev --audit-level=high`) empezó a fallar por los avisos publicados en diciembre de 2026 sobre la cadena de `cheerio@1.2.0`:

| Paquete | Rango afectado | Aviso |
| --- | --- | --- |
| `domutils` | `<=4.0.2` | Agotamiento de CPU y desbordamiento de pila con documentos anidados (`GHSA-42h4-gpjh-8xhf` y otros cinco) |
| `htmlparser2` | `3.4.0 - 10.1.0` | Depende de `domutils` |
| `parse5` | `7.0.0 - 8.1.0` | Denegación de servicio por pares bajos mal formados (`GHSA-wp8c-jm64-5g84`) |
| `css-select` | `<=6.0.0` | Depende de `css-what` y `domutils` |
| `css-what` | `2.0.0 - 8.0.0` | Inyección de delimitadores CSS y desbordamiento de pila |
| `axios` | `1.0.0 - 1.21.1` | Omisión de `allowAbsoluteUrls` (`GHSA-26pv-57r2-4g6r`) |

Bajar `cheerio` a `0.22.0` (la sugerencia de `npm audit fix --force`) dejaba 7 avisos y rompía `cheerio.load`, así que no era una opción.

### Overrides aplicados en `package.json`

| Paquete | Valor | Motivo |
| --- | --- | --- |
| `axios` (directa y override `$axios`) | `^1.23.0` | Sin cambios de API |
| `parse5` | `^8.1.1` | Fuera del rango afectado |
| `parse5-parser-stream` | `^8.1.1` | Alineada con `parse5` 8.x |
| `parse5-htmlparser2-tree-adapter` | `^8.0.2` | Alineada con `parse5` 8.x |
| `htmlparser2` | `^12.0.0` | Usa `domutils` 4.x parcheado |
| `domutils` | `^4.1.2` | Fuera del rango afectado |
| `css-select` | `^7.0.0` | Fuera del rango afectado |
| `css-what` | `^8.1.0` | Fuera del rango afectado |
| `cheerio-select` | `2.1.0` | Fijación exacta del objetivo de la capa de compatibilidad |

### Capa de compatibilidad de `cheerio-select`

`cheerio-select@2.1.0` se fija de forma exacta en `overrides` y `scripts/patch-cheerio-select.cjs` (ejecutado en `postinstall`) adapta **los dos builds, ESM y CommonJS**, a la generación de dependencias fijada en `package.json`:

1. `_compileToken` → `_compileUnsafe` (nuevo punto de entrada de `css-select@7`).
2. `filters`, `pseudos` y `aliases`: tablas de extensión retiradas de `css-select`, provistas como objetos vacíos.
3. `DomUtils.isTag` (retirado en `domutils@4`): sustituido por `esTag`, comprobación equivalente sobre `node.type`, tanto en llamadas como en referencias `.filter(...)`.

**Por qué existe y por qué no basta con «actualizar cheerio»:** `cheerio@1.2.0` (23-ene-2026) y `cheerio-select@2.1.0` son las últimas versiones publicadas. Los avisos de la cadena siguen abiertos en upstream sin release: [cheerio#5852](https://github.com/cheeriojs/cheerio/issues/5852), [cheerio#5650](https://github.com/cheeriojs/cheerio/issues/5650), [cheerio-select#1305](https://github.com/cheeriojs/cheerio-select/issues/1305) y [cheerio-select#1307](https://github.com/cheeriojs/cheerio-select/issues/1307). El [PR #1210](https://github.com/cheeriojs/cheerio-select/pull/1210) (mergeado el 10-oct-2026) ya contiene **exactamente estos tres cambios** en `main`, pero todavía no se ha publicado. Esta capa es un **backport controlado de una corrección ya aceptada aguas arriba**, no un cambio improvisado ni un fork de `cheerio-select`.

**Controles y verificación:** es idempotente, valida la sintaxis de cada build en un archivo temporal con extensión `.mjs`/`.cjs` antes de reemplazarlo y falla con un mensaje explícito si upstream modifica las referencias esperadas (*fail-closed*). La prueba dedicada `test/cheerio-compat.test.js` comprueba tras `npm ci` la versión fijada, los dos builds, la idempotencia y el funcionamiento real de selectores en CommonJS y ESM; el CI añade `npm audit --omit=dev --audit-level=high` en 0 y la suite completa.

**Criterio de retirada:** cuando upstream publique una release con #1210 y las dependencias corregidas de #5852, se retiran el override exacto de `cheerio-select`, los overrides de la cadena HTML/CSS que dejen de ser necesarios y este script de `postinstall`.

### Resultado

`npm ci`, `npm audit --omit=dev` → **0 vulnerabilidades**; `npm test` → 733/736 (0 fallos); `eslint` → 0 errores; CI completo en `success` (run `51471881397`, todos los jobs en verde).
