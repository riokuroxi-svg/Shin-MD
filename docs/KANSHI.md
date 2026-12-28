# Kanshi: el motor interno de decisiones y autogestión

Kanshi es una pieza **interna** del núcleo. No habla con los usuarios: no
responde mensajes, no manda menús, no avisa de nada en los chats. Decide por
dentro (filtro silencioso de mensajes y ciclo de operaciones) y deja bitácora
auditable de todo lo que hace. La única salida visible es el comando
`.kanshi`, y solo lo puede usar el dueño.

Su fuente de verdad vive en el repositorio
[`Kanshi`](https://github.com/riokuroxi-svg/Kanshi); lo que hay aquí es una
copia vendorizada para que el bot funcione sin dependencias externas.

## Dónde vive

| Pieza | Ruta | Qué es |
| --- | --- | --- |
| Motor (ESM) | `src/kanshi/` | `index.js` (orquestador), `strikes.js`, `ops.js`, `bitacora.js`, `metricas.js`, `autoloop.js` |
| Motor (CJS) | `src/kanshi/_cjs/` | Los 7 módulos del motor tal cual (tokenizer, signals, decision, runtime, context, phash, sanitizer). Van vendorizados con su `package.json` (`type: commonjs`) porque se requieren entre sí |
| Wrappers | `src/kanshi/*.js` (los mismos nombres) | Puentes ESM → CJS con `createRequire`; son los únicos que el código ESM del núcleo importa por nombre |
| Comando | `cmds/owner/kanshi.js` | `.kanshi` (solo el dueño): estado, métricas, bitácora, limpieza, prueba del motor, feedback, reentreno y autoloop |
| Modelos | `data/kanshi/modelos/` | `kanshi.quant.onnx`, `kanshi.onnx`, `kanshi.npz`, `kanshi.weights.json`, `tokenizer.json`, `meta.json` |
| Simuladores | `sim/` | Socket falso y escenarios para ejercitar el motor sin WhatsApp |
| Pruebas | `test/{kanshi,entornos,fuzz,simulacion}.test.js` | La regresión permanente de todo lo anterior |

Shin-MD es ESM (`"type": "module"`) y el motor es CommonJS. La convivencia se
resuelve sin tocar el motor: sus módulos viven en `_cjs/` y cada módulo tiene
un wrapper ESM del mismo nombre que lo carga con `createRequire` y re-exporta
sus símbolos.

## Cómo se engancha

Son dos enganches, y nada más:

1. **Al arrancar** (`boot/index.js`, tras crear el engine): se crea con
   `crearKanshi({ raizBot, dirModelos: "./data/kanshi/modelos", config })`, se
   inicia, se cuelga de `engine.getKanshi()` y se registra el apagado ordenado
   (`instalarApagado()`). La configuración que usa Shin es
   `{ filtros: { maxWarns: 3 }, ops: { dryRun: false } }` sobre los valores por
   defecto del motor.
2. **Al recibir mensajes** (`src/commands/router.js`, en `handle`, tras
   `serializeMessage` y **antes** de los middlewares): se llama a
   `kanshi.filtrarMensaje(sock, { chatId, senderId, texto, mensajeCrudo,
   esGrupo, esAdminOPropio })`. Si detecta spam o estafa, borra el mensaje y
   aplica un strike **silencioso**; al superar `maxWarns` en la ventana,
   expulsa. Nunca envía nada al usuario. Los casos dudosos quedan solo en la
   bitácora (ruta `review`).

El ciclo de operaciones corre solo cada 30 minutos por defecto: temporales
viejos, descargas antiguas, cuota de descargas con purga de lo más viejo,
respaldo rotativo de la base y de las carpetas de sub-bots, y rotación de
logs. Las carpetas `data/` y las sesiones están protegidas por candados duros
en el código: la limpieza nunca las toca.

## Modelos e integridad

Todos los archivos del manifiesto `files_sha256` de `meta.json` son
obligatorios: si falta alguno o no cuadra su hash, la verificación de
integridad falla y el runtime se degrada a la ruta `review` (no bloquea
nada). La inferencia es local y sin red: sin dependencias nuevas en Shin, el
backend que corre es el JS puro (no requiere `onnxruntime-node`, que no está
en `package.json`).

Garantía central: si el modelo falta o se corrompe, Kanshi sigue aplicando
las políticas internas (strikes, operaciones, bitácora) y lo registra. Jamás
tumbará el bot.

## El comando `.kanshi`

Solo el dueño (`ownerOnly`). Subcomandos: `estado`, `metricas`,
`bitacora [n]`, `limpiar`, `probar <texto>`, `reset @user`,
`feedback <si|no> <texto>`, `reentrenar`, `autoloop [on|off|estado]`,
`on`, `off`. Útil para mirar qué hizo el motor y por qué (cada decisión lleva
su probabilidad, su tarea y su ruta), y para marcar aciertos y fallos que
alimentan el reentreno.

## Pruebas y simuladores

- `test/kanshi.test.js` — el contrato básico: filtro silencioso, strikes,
  expulsión al límite, candados de operaciones, métricas.
- `test/entornos.test.js` — escenarios adversos: caídas, sub-bots, disco,
  relojes, sesiones corruptas, feedback.
- `test/fuzz.test.js` — entradas hostiles contra tokenizer, señales y runtime.
- `test/simulacion.test.js` — un día de tráfico mixto y fallos de socket
  inyectados, con la garantía de cero mensajes a usuarios.

Los mismos escenarios se pueden correr sueltos desde la raíz del repo:
`node sim/simular.js`, `node sim/entornos.js` (19/19 entornos verificados),
`node sim/laboratorio.js` y `node sim/simulacion_dias.js`. Todos resuelven
los modelos desde `data/kanshi/modelos/` (o desde `KANSHI_MODELOS` si se
define) y trabajan en directorios temporales que se borran al terminar.

## Actualizar la copia vendorizada

La copia no se edita a mano: se regenera desde el repo Kanshi, que es la
fuente de verdad (CJS en `integration/node/`, ESM en `integration/shin/src/`).

```bash
# en el repo Kanshi, ya actualizado:
node integration/shin/instalar.mjs /ruta/a/Shin-MD
```

Eso copia motor, wrappers, comando, pruebas, `sim/` y modelos. Después hay
que revisar que los dos enganches siguen en su sitio (`boot/index.js` y
`src/commands/router.js` cambian con el tiempo; las anclas son el mismo punto
de siempre) y volver a pasar la suite, el lint y el typecheck. Si algo se
arregla en el motor, primero se arregla allí y luego se recopia: nunca se
parchea la copia de Shin-MD directamente.

## Copia privada de respaldo

Este árbol se conserva además como copia privada en
[`riokuroxi-svg/Shin-MD-Kanshi`](https://github.com/riokuroxi-svg/Shin-MD-Kanshi):
un respaldo limpio y separado, sin releases, sin etiquetas y sin cambio
de versión. El repositorio Shin-MD original no se toca. Es una fotografía
para recuperar el estado integrado si hace falta; el trabajo diario
continúa en local sobre Shin-MD y Kanshi, y esa copia solo se actualiza
cuando se decide renovarla.
