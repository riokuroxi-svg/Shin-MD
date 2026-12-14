# Historial de desarrollo — Shin-MD

Formato: cada versión agrupa los cambios por área. Las fechas en UTC.

## Sin publicar — estabilización de envío y APIs

### El bot ya no se queda «escribiendo…» sin contestar

Síntoma reportado: el chat mostraba el teclado encendido y el mensaje nunca
llegaba. La causa era de plazo, no de red: la respuesta del handler vuelve como
texto y el router la envía **después** del handler, cuando la cola anti-ban
puede estar retenida (tope diario del warm-up, presupuesto de ritmo o una
reconexión en curso).

- `src/lib/menu-kit/presencia.js`: nueva `cerrarPresenciaTrasEnvio`, que
  mantiene la presencia hasta que la cola no tiene trabajo pendiente, con techo
  de tiempo.
- `src/commands/router.js`: el comando enciende el teclado al empezar y lo
  cierra con la respuesta ya entregada.

### Spotify sin depender de APIs caídas

- `cmds/downloads/spotify.js`: ya no pide búsqueda ni MP3 a `my.izuka-api.xyz`
  ni a `api.nexray.eu.cc` (las dos están caídas). El título de un enlace sale
  del oEmbed público de Spotify y el audio de yt-dlp local, igual que `.play`.

### Facebook: enlaces `/share/` y bloqueo por IP

- `cmds/downloads/facebook.js`: nuevo `resolveShare` (sigue la redirección de
  `/share/` y `fb.watch` hasta el id del reel) y `tryApi` (respaldo por APIs
  públicas cuando Facebook contesta 403 al scraper).

### `global.APIs` ya no revienta el comando

- `cmds/downloads/twitter.js`, `imagen.js`, `instagram.js`: las URLs de las
  APIs de respaldo se leen con optional chaining. Antes, si el `.env` no tenía
  una de las fuentes, el comando moría con `TypeError` al primer uso.

## v4.0.0 — 2026-12-10

Versión mayor centrada en el blindaje legal AGPL-3.0-only, la evidencia
criptográfica del repositorio y mejoras de resiliencia integradas de la
línea de desarrollo del proyecto.

### Blindaje legal (AGPL-3.0-only)

- `NOTICE` reescrito con el texto completo de avisos: copyright, obras
  derivadas (Sección 5), transformaciones automatizadas, interacción en
  red (Sección 13) e implementaciones independientes.
- Cabecera legal nueva (`SPDX-License-Identifier: AGPL-3.0-only` + aviso
  de que el uso de IA no exime de la licencia) inyectada en los **403**
  archivos `.js` del proyecto (`src/`, `cmds/`, `test/`, `boot/`,
  `scripts/`, raíz), reemplazando la cabecera anterior. Verificado con
  `node --check` en todos ellos y con `test/licencia.test.js`.
- `README.md`: sección `## License` añadida al final.
- `package.json`: licencia confirmada como `AGPL-3.0-only`.
- Estructura de carpetas del plan completada: `evidence/`, `releases/`,
  `architecture/`, `security/`, `patches/`, `development-history/`,
  `commands/`, `lib/` (con `.gitkeep`).

### Evidencia criptográfica

- Nuevo `scripts/generate-evidence.js`: genera `evidence/GIT_LOG.txt`
  (últimos 50 commits) y `evidence/SHA256SUMS` (SHA-256 de
  `package.json`, `NOTICE`, `index.js` y `src/lib/lid.js`, con marca
  UTC al inicio). Nota: el plan citaba `src/index.js` y `lib/libid.js`;
  en la estructura real de Shin-MD los equivalentes son `index.js`
  (entry point) y `src/lib/lid.js`, documentado en el propio script.
- `evidence/` queda versionado en el repositorio.

### Mejoras integradas de la línea de desarrollo

- **`src/services/anti-crash.js`** — catálogo de cortes de red
  ampliado con la evolución propia del proyecto (`ECONNABORTED`,
  `ERR_STREAM_PREMATURE_CLOSE`, `UND_ERR_HEADERS_TIMEOUT`,
  `UND_ERR_BODY_TIMEOUT`, `WS_ERR_EXPECTED_FIN`, textos `terminated` y
  `Stream was destroyed`), tomada de ado-bot donde esta misma pieza
  maduró. Menos ruido en el log, fallos reales más visibles.
- **`src/lib/wa-guard.js`** (nuevo) + enganche en
  `src/core/socket.js` — última puerta antes de que un mensaje salga:
  degrada a texto los tipos que los clientes viejos no pintan
  («Recibiste un mensaje que no es compatible con tu versión de
  WhatsApp»), repara tarjetas interactivas (`messageVersion`, cabecera
  sin media, botones rotos) y asegura `messageContextInfo` en relays.
  Se apaga con `WA_SAFE_MODE=0`; tipos puntuales se permiten con
  `WA_ALLOW_TIPOS`. Recuperado de la línea Levi-MD (misma base
  Shin-MD, AGPL-3.0). Los nodos `additionalNodes` NO se tocan:
  `menu-kit/nucleo.js` ya gestiona `quality_control` y el nodo `bot`
  de forma intencional.
- **Parche 9 de Baileys** (`scripts/patch-baileys.cjs`) — cifrado
  único en reenvíos (WhiskeySockets/Baileys #2898): el retry cifraba
  dos veces al dispositivo que lo pidió y el fan-out repetía ese
  cifrado. `messages-send.js` entra en los archivos gestionados por el
  almacén atómico; `--check` ahora reports «los 9 parches».
  `test/conector-parches.test.js`, `test/cable.test.js` y
  `test/instalador.test.js` actualizados a los nuevos conteos.

### Downloader: fin de los CDNs de terceros

- `src/services/downloader.js`: eliminados los tres proveedores
  externos muertos de `getAudioUrl` — **Izuka** (`status:false` en su
  endpoint de descarga), **Nexray** (`403` de su backend) y
  **SoundCloud progressive** (la API ya solo devuelve transcodings
  HLS, que el propio filtro rechaza). Verificado en vivo el
  2026-12-10: los tres fallaban en todos los entornos (local y CI),
  lo que dejaba `test/fixes-and-media.test.js` en rojo.
- Nuevo camino de resolución: **búsqueda YouTube (`searchYouTube`) +
  yt-dlp local**, usando las piezas que ya existían en el proyecto.
  Sin yt-dlp instalado se falla limpio con el error amigable, sin
  llamadas a terceros.
- `test/fixes-and-media.test.js` reescrito para ser **determinista
  offline**: valida consulta vacía y fallo limpio con `YTDLP_PATH`
  forzado a un binario inexistente (verde en cualquier máquina).

### Análisis de repos de referencia (sin copia de código ajeno)

| Repo | Licencia | Resultado del análisis |
|---|---|---|
| TheMystic-Bot-MD | **sin licencia** | Solo ideas/patrones (suite anti-*, carga de plugins). **Ningún código copiado**: sin licencia no hay permiso de uso. |
| Tomate-ofc-bot (propio) | MIT | Sin funcionalidades perdidas que reincorporar: utilidades equivalentes en `src/lib/random.js`, sub-bots en `cmds/socket/subs.js`. Plugins de juegos (`pokemon`, `arcade`, `minijuegos`) quedan como candidatos futuros (requieren adaptación al loader de Shin-MD). |
| Levi-MD (referencia) | AGPL-3.0 | Comparación estructural (mismo árbol base). Recuperados `wa-guard` y el parche de retry (arquitectura de la línea Shin-MD). Sin push a ese repositorio. |
| ado-bot (colaborador) | AGPL-3.0 | Integrada la evolución del catálogo anti-crash. Handlers y vigilantes de temporizadores evaluados: Shin-MD ya cubre reentrada y limpieza con `watchdog`, `memory-monitor` y `temp-cleaner`. |

### Cambios de versión

- `3.9.5` → **`4.0.0`** (mayor: licencia y blindaje).
- Sincronizados: `README.md`, `shin.sh` (default
  `SHIN_VERSION=v4.0.0`), `docs/INSTALACION.md`, `docs/TERMUX.md`,
  `docs/MAPA.md`, `docs/assets/datos.json`, user-agent de
  `src/lib/gacha-shared.js` (`Shin-MD/4.0.0`).
- `SHA256SUMS` (huellas de `install.sh` y `shin.sh`) regenerado con
  `npm run firma`.

### Validación

- `node --check` sobre los 403 `.js`: sin errores.
- `node scripts/versiones.mjs --check`: documentación en v4.0.0.
- `node scripts/patch-baileys.cjs --check`: los 9 parches aplicados.
- Suite completa ejecutada en el entorno de desarrollo (Node 20);
  los fallos preexistentes de entorno (Node 20 < 22 requerido) se
  mantienen sin cambios respecto a la línea base tomada antes de
  tocar código. El CI ejecuta en Node 22/24.
