# Referencias: qué traen otros bots que Shin-MD no (todavía)

Barrida de los paquetes de referencia recibidos (`work/refs/`: Itsuki,
Hoshino, Anya y HSIN), leídos **sin ejecutar nada suyo**. Todos corren
sobre forks de Baileys (`nakano`, `hsnai`, `@itsliaaa`, `elaina`,
`shiroko`, `ourin`…), así que ninguna pieza suya se importa: las ideas
se reimplementan con el oficial 7.3.1 y el `menu-kit` propio, cada una
como sonda aislada antes de tocar el menú por defecto.

> **Etiqueta de estado (vale para esta nota y para los commits de
> diseño de menú):** el menú por defecto es la **v4 aprobada** (Waguri
> fija + oferta + doble hoja; cita diseñada de contacto
> `status@broadcast` «🪸 Shin-MD Official» validada en Android). Todo
> lo de `.menuvideo` (cabeceras animadas y citas `diseno-*`) es
> **experimento aislado, no listo para producción estable** — ver la
> sección correspondiente en `MENUS.md`.

## 1. HSIN y su `ButtonV2`: botones legacy (`buttonsMessage`)

Lo que se ve distinto en el menú de HSIN no es un tipo de botón nuevo
del catálogo nativo, sino el **formato antiguo** de WhatsApp:

- `ButtonV2` (`@shirokocode/shiroko-baileys`, `src/MessageBuilder/index.js`)
  arma un `buttonsMessage` con `headerType: 6`: la cabecera es un
  `locationMessage` (nombre = título, dirección = subtítulo) con la
  imagen como `jpegThumbnail` de 300×300, `viewOnce: true`, y botones
  apilados de ancho completo (`{buttonId, buttonText, type: 1}`).
- El desplegable de categorías va **dentro** de esa estructura como
  botón crudo con `nativeFlowInfo: {name: 'single_select', paramsJson}`
  (`hsin/plugins/general/menu.js:227-249`); el botón «Status» es un
  `quick_reply` normal vía `addButton()`.

**En Shin:** un `buttonsMessage` crudo está documentado como **error
400 en todos los clientes desde la 7.2.4** (`src/lib/menu-kit/reglas-render.js:69`),
verificado en su día con el estilo COSMOS de Anya. El fork lo puede
mandar porque su `generateWAMessageContent`/relay lo transforma y
añade el nodo biz por su cuenta. **Veredicto:** no adoptar tal cual;
si se quiere el aspecto legacy, primero una sonda aislada (p. ej. vía
`templateMessage`, que el kit ya sabe mandar con `modo: "plantilla"`).

## 2. Botones que Shin ya puede mandar y el menú no usa

El `menu-kit` ya traduce formas declarativas a todos estos tipos
(`src/lib/menu-kit/enviar-menu.js`, `botonDeclarativo`), además de los
clásicos que sí salen en la v4 (`quick_reply`, `cta_copy`, `cta_url`,
`single_select`):

| Declarativo | Nativo (`nativeFlowMessage`) | Qué hace en el teléfono |
|---|---|---|
| `{call}` | `cta_call` | Llama al número al tocar |
| `{location}` | `send_location` | Pide compartir la ubicación del usuario |
| `{reminder}` / `{cancelReminder}` | `cta_reminder` / `cta_cancel_reminder` | Recordatorio que avisa WhatsApp |
| `{address}` | `address_message` | Formulario de dirección |
| `{name, params}` | passthrough | Cualquier tipo nativo futuro, tal cual |
| `{icon}` en cualquier botón | `icon` (Flows) | `DEFAULT` ☰, `REVIEW` 👍, `DOCUMENT` 📄, `PROMOTION` 🏷️ |

Builders sueltos equivalentes en `src/commands/interactive.js`
(`ctaCall`, `ctaLocation`, `ctaReminder`, `ctaWebview` →
`open_webview`). **Veredicto:** no hace falta código nuevo para
usarlos (p. ej. botón de llamada al owner o de ubicación en el menú);
solo decidir dónde merecen la pena. Ojo: `single_select` sigue sin
pintarse en iPhone/Mac (motivo de que el kit refuerce la hoja con el
mensaje de lista aparte).

## 3. AIRich (Itsuki/Hoshino): tarjetas de respuesta IA

Shin **ya tiene** su versión: `src/lib/menu-kit/rich.js` arma
`botForwardedMessage → richResponseMessage` (campo 97 del proto
oficial, verificado codificando y decodificando) con submensajes de
texto, tabla, código coloreado y LaTeX, y cae a texto plano si el
cliente no lo pinta (`enviarRich`); la usa el kit de progreso. Lo
extra del fork es el empaquetado en dos fases (tarjeta pequeña +
`sendEdit` con HTML `GenAI…HtmlPrimitive` de Bloks, clase `AIRich`
de `nakano`) para menús/descargas estilo «tarjeta IA». Ojo con los
botones: dentro de la tarjeta rica **no hay botones nativos** — los
submensajes son bloques de contenido (el «Ver código» es interfaz
del propio cliente sobre el bloque), y `ProductMessage` tampoco
tiene campo de botones (se perderían al codificar; documentado en
`rich.js`). Botones tocables = mensaje interactivo aparte.
Comando de verificación: `.airich` (experimento aislado).

## 4. Annotations de canal en la media (nakano/hsnai)

El `prepareWAMessageMedia` de ambos forks añade **siempre**
`annotations` a la media subida: un polígono de vértices + el canal
de aviso del bot (`newsletter: {newsletterJid, serverMessageId: 0,
newsletterName: "… INFORMATION", contentType: "UPDATE"}`), pensado
para que el cliente muestre el enlace al canal sobre el vídeo/imagen.
Es lo que replica la sonda `.menuvideo giffork` (con el canal de
Shin; ver `MENUS.md`). **Veredicto:** feature opcional de owner
(mandar media con enlace a canal), no del menú; requiere el canal
real configurado.

## 5. Ya cubierto en Shin (no hay que agregarlo)

| Pieza de las referencias | En Shin |
|---|---|
| Álbumes (`albumMessage` padre + hijos) | `src/lib/album.js` + `src/lib/menu-kit/album.js` |
| Notas de vídeo (`ptvMessage`) | comando `ptv` |
| Eventos (`eventMessage`) | `cmds/events.js` / `evento.js` |
| Estados (publicar/ver, anti-estado) | `status.js`, `setstatus.js`, `antistatus.js` + cita `status@broadcast` de la v4 |
| Foto Live (padre `5` + hijo `6`) | `src/lib/menu-kit/fotolive.js` (y sonda en `.menuvideo fotolive`) |
| Citas diseñadas (contacto/ubicación/orden/encuesta/vivo/reenvío/canal) | sondas `diseno-*` en `.menuvideo`; la de contacto ya va en la v4 |
| Estilos de menú por dueño | `MENU_MODO` + `estilos.js` (repartido/plantilla/clásico) |
| Lista para iPhone (`listMessage` legacy) | `src/lib/menu-kit/lista.js` |

## 6. Funcionales fuera del menú (muestra)

Itsuki/Hoshino traen categorías enteras con otro enfoque (JPM de
mensajería a grupos, pushkontak masivo, stalker de perfiles, canvas
de estado falso, clanes/RPG, panel/VPS…). Shin ya cubre buena parte
de ese terreno con sus 299 comandos bajo otras categorías; no
merece la pena adoptar en bloque. Si algo concreto interesa, se
prueba igual que `.menuvideo`: comando aislado, sin tocar `menu`
por defecto, y se adopta solo si en vivo se ve que aporta.

## Resumen de candidatas (por costo/beneficio)

1. **Usar lo que ya hay:** botones `{call}`/`{location}`/`{reminder}`
   del kit en sitios concretos (menú de ayuda, contacto del owner).
2. **Sonda `buttonsMessage` legacy estilo HSIN** vía la ruta que el
   oficial sí acepta (`templateMessage`), aislada como `.menuvideo`.
3. **Annotations de canal** como comando de owner para media
   (requiere canal real).
4. **AIRich:** ya está en el kit (`rich.js` + `.airich` de
   verificación); el extra del fork sería solo el empaquetado
   HTML en dos fases.

## Dónde calza AIRich en comandos de Shin (candidatas)

AIRich brilla donde la salida es una **tabla de estado/métricas** (sin
botones: los bloques son contenido; los botones seguirían en un
interactivo aparte). Ordenadas por encaje:

1. **`.health`** (owner): RAM, uptime, yt-dlp/ffmpeg y errores recientes
   con circuit-breakers — hoy son líneas de texto (`health.js`); tal
   cual, tabla + bloque de código.
2. **`.kanshi estado` / `.kanshi metricas`** (owner): procesados,
   acciones, histProbs, ciclos ops — su tabla natural.
3. **`.ping` y `.runtime`**: latencia y estado en una tarjeta;
   `.runtime` es literalmente uptime + estado.
4. **`.infobot`**: información general del bot = tabla Campo/Valor.
5. **`.warmup`**: cuota anti-ban del día (tope, usados, restantes).
6. **Gacha — voto y ranking**: valor, votos e incremento diario del
   personaje votado (`vote.js` ya lleva `dailyIncrement`); una tabla
   de ranking es su formato obvio.
7. **Trivia/quiz**: marcador final como tabla (sin tocar el juego).

Implementados (2026-12-28): `.ping`, `.runtime`, `.warmup`,
`.kanshi estado`, `.kanshi metricas`, `.health` e `.infobot` ya
mandan su respuesta en UN solo mensaje integrado: cita diseñada
de estado arriba, los datos en el cuerpo y botones de navegación
en línea debajo (sin foto ni hoja de opciones). De esta lista
quedan pendientes
el voto/ranking del gacha y la trivia.

En todos: el respaldo a texto de `enviarRich` cubre clientes que no
pintan la capa rica y canales (`@newsletter` va directo a texto).
