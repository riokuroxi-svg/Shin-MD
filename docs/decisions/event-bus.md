# ¿Conviene un event bus en Shin-MD?

**Decisión: no, por ahora.** El bot ya tiene los dos puntos de extensión que
necesita y los problemas reales que tiene son de otra forma. Abajo el porqué,
con las referencias del código de hoy.

## Lo que ya existe

| Punto | Archivo | Qué cubre |
|---|---|---|
| Envío único | `src/core/socket.js` → `s.sendMessage` | Todo mensaje pasa por aquí: wa-guard, cola de ritmo, `_priority`, reparación de tarjetas |
| Fin de comando | `src/commands/router.js` → `opts.onCommand` | Ya conectado en `boot/index.js:434` (`logCommand`) |
| Errores | `src/lib/diagnostics.js` | `installPassiveErrorRecorder()` escucha `uncaughtException` y `unhandledRejection` |
| Circuit breaker | `src/lib/apiBreaker.js` | Estado por API, consultable con `getBreakerStatus()` |
| Procesos | `src/lib/procesos.js` | Semáforo de yt-dlp con `estadoProcesos()` (nuevo) |

Cualquier cosa que "necesite enterarse" de un envío o de un comando ya tiene
dónde engancharse sin bus: son tres líneas en `socket.js` o un `onCommand`
más en el `createRouter` de `boot/index.js`.

## Por qué un bus genérico no encaja

**1. Los problemas reales son de ida y vuelta, no de aviso.**
El bug de concurrencia de Spotify no se arreglaba con un evento
`descarga:iniciada`: había que *esperar* el turno y saber cuándo termina. Eso
es un semáforo (`await conProceso(...)`), no un `emit`. Con eventos, el orden
de descarga dejaría de ser determinista y el antiban —que decide a qué ritmo
sale cada mensaje— perdería la secuencia que hoy garantiza la cola.

**2. Un bus en un proceso único con Baileys invita a intercalados.**
`messages.upsert` procesa los mensajes en orden y el router espera al handler
(`await cmd.handler(...)`, `router.js:204`). Si los efectos secundarios
(contadores, XP, presencia, auditoría) pasan a un bus asíncrono, dejan de
estar dentro de ese `await` y compiten con el siguiente mensaje. En un bot de
WhatsApp eso se paga caro: dos respuestas cruzadas, presencia que se apaga
mientras otro comando escribe.

**3. El bus no elimina acoplamiento: lo esconde.**
Cambiar `import { economy } from '#lib/economy'` por `emit('comando:ok')` hace
que el fallo ya no sea un error de importación visible sino un silencio: si
nadie escucha, no pasa nada y nadie se entera. Sin tipos y sin contrato, en
JS eso es una fuente de bugs lentos.

**4. Ya hay un intento de esto que funcionó sin bus.**
`diagnostics.js` guarda un anillo de errores y `procesos.js` guarda estado del
semáforo: los dos exponen `get*()` y los comandos `.health`/`.statsbot` leen
de ahí. Ese patrón (módulo dueño del estado + función de consulta) cubre el
90 % de lo que se suele pedir a un bus y es rastreable con un `grep`.

## Cuándo sí valdría la pena

Solo si aparece **un segundo consumidor real** de un mismo hecho y ese hecho
ocurre en muchos sitios. Por ejemplo: si se quisiera mandar métricas a un
panel externo *y* a un archivo *y* al log, todo desde el envío. Incluso ahí,
la forma sana es un registro de hooks con nombre y contrato síncrono
(`registrarHook('mensaje:enviado', fn)`), no un `EventEmitter` abierto a
cualquier nombre y cualquier payload.

Mientras no exista ese segundo consumidor, la regla es: **módulo dueño del
estado, función de consulta, y el router como sitio único de efectos tras un
comando**. Es más código predecible y se puede probar con la suite actual.

## Si algún día se hace, mínimos

1. Nombres cerrados (`comando:fin`, `mensaje:enviado`, `descarga:fin`), nada
   de strings libres.
2. Síncrono en la emisión de lo que importa al ritmo; lo pesado a
   `setImmediate`, con la advertencia de que puede llegar tarde.
3. Un `try/catch` por listener: un suscriptor roto no debe tumbar el envío.
4. Test que falle si un evento se emite sin nadie escuchando en producción.
