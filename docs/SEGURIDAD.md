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

Lo que sí ve `npm audit` hoy en este repositorio son seis avisos de
dependencias transitivas ajenas al conector (`cheerio`, `css-select`,
`css-what`, `cross-spawn`). Se dejan anotados en el reporte de la tarea: no se
tocan aquí porque cambiar `cheerio` o `cross-spawn` no tiene nada que ver con
Baileys y merece su propia revisión.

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
