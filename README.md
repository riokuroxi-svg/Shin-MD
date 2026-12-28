<div align="center">

<img src="docs/assets/pastel/hero.svg" alt="Shin-MD — bot de WhatsApp con anti-ban propio" width="100%">

<br>

<img src="docs/assets/pastel/insignia-pruebas.svg" alt="841/841 pruebas" height="52">
<img src="docs/assets/pastel/insignia-comandos.svg" alt="216 comandos" height="52">
<img src="docs/assets/pastel/insignia-node.svg" alt="Node 22.5 o superior" height="52">
<img src="docs/assets/pastel/insignia-baileys.svg" alt="Baileys 7" height="52">
<img src="docs/assets/pastel/insignia-licencia.svg" alt="Licencia AGPL-3.0-only" height="52">
<img src="docs/assets/pastel/insignia-termux.svg" alt="Termux (probado en simulación)" height="52">

<br><br>

<!-- Sin badge de CI a propósito: el repositorio es privado y shields.io no
     puede leer el estado del workflow de forma anónima. Las pruebas corren
     solas en cada push (.github/workflows/test.yml). -->

**El bot de WhatsApp que sobrevive a los cortes de red, no pierde tu sesión
y reduce el riesgo de bloqueo.**

216 comandos · anti-ban nativo · Node ≥ 22.5 · sin servicios de terceros en medio.

_Reducir el riesgo no es eliminarlo: eso lo decide WhatsApp, no el bot. Lo que sí está en nuestra mano está contado en [el anti-ban por dentro](#el-anti-ban-por-dentro)._

[🌐 Página del proyecto](docs/web/index.html) ·
[⚡ Instalar](#instalación-en-un-comando) ·
[🧩 Comandos](#los-comandos) ·
[🛡️ Anti-ban](#el-anti-ban-por-dentro) ·
[📚 Guías](#las-guías) · [🪪 Identidades](#identidades-lid) ·
[🔌 El conector](#el-conector) ·
[📜 Licencia](#licencia-y-marca) ·
[🧪 Shin-Lab](https://github.com/riokuroxi-svg/Shin-Lab) ·
[☕ Apoyar el proyecto](#apoyar-el-proyecto)

</div>

> **Línea de producción.** Este repositorio es la copia limpia y lista para
> producción de Shin-MD, con Kanshi integrado en el núcleo (`src/kanshi/`)
> y entrenado (modelo v0.2.4). El detalle de la integración y del reentreno
> está en [docs/KANSHI.md](docs/KANSHI.md).

## Última versión: cierre de la línea Node/Baileys

**Shin-MD v5.0.0 es la última versión de esta línea.** No es un abandono: es el
techo que encontré.

Después de todas las versiones publicadas, llegué al límite de lo que se puede
exprimir en **Node.js + JavaScript con Baileys**. El anti-ban, la cola de envíos,
el menú v4, el motor Kanshi y los 216 comandos están estabilizados, documentados
y con sus pruebas. Lo que queda por delante en esta arquitectura, o no cabe, o
pasa por reescribir el núcleo en otro lenguaje. Ese trabajo no es una versión más
de Shin-MD: es otro proyecto.

- **Lo que sí habrá:** mantenimiento. Arreglaré errores reales, revisaré reportes
  y mantendré en pie las instalaciones existentes. El instalador de una línea
  sigue funcionando y las pequeñas correcciones pueden llegar por `main`.
- **Lo que no habrá:** nuevas versiones de funciones, nuevas release ni comandos
  nuevos. La v5.0.0 cierra la línea.
- **A dónde va el desarrollo:** voy a dedicar el 100% de mi atención a
  [**Shin-MD-Go**](https://github.com/riokuroxi-svg/Shin-MD-Go), el siguiente
  núcleo, escrito en Go.

Gracias a quienes instalaron, reportaron y acompañaron el proyecto. Shin-MD queda
ahí, encendido y cuidado.

— Roxi (`riokuroxi-svg`)

## Esta línea: qué trae sobre el original

- **Menú v4** en un solo mensaje (portada + oferta, doble hoja con
  todos los comandos de la categoría; sin cortes ni rangos confusos).
- **Comandos de estado en un solo mensaje** (`.ping`, `.runtime`,
  `.health`, `.infobot`, `.warmup`, `.kanshi estado|metricas`): cita de
  estado arriba, datos en el cuerpo (tablas AIRich) y botones en línea
  debajo — sin foto de portada, sin oferta y sin botón «Menú».
- **Warm-up anti-ban con quite persistente**: «Quitar límite» guarda la
  intención en la BD y sobrevive reinicios y al reset diario; `.warmup`
  lo advierte en pantalla mientras esté desactivado.
- **Kanshi entrenado**: el motor caza estafas de inversión/cripto,
  publicidad de marketing con IA estilo gurú y ataques con relleno,
  entrenado con patrones documentados de la web (ver
  [docs/KANSHI.md](docs/KANSHI.md), «Reentreno»).
- **`.dato`** (dato curioso con botón de nuevo dato) en lugar del viejo
  `.fax`, que mezclaba el estado del bot: el estado vive en `.health`.
- El menú por defecto es la portada v4; no hay experimentos de menú en el
  árbol.

Esta versión (v5.0.0) es la última de la línea: cierra el ciclo de Node.js y
Baileys antes de pasar el desarrollo a Shin-MD-Go.

<!-- Sección de apoyo bien visible, primera cosa después de la navegación -->
<div align="center" id="apoyar-el-proyecto">

**Shin-MD es y seguirá siendo gratis, sin publicidad ni funciones de pago.**<br>
Si te sirve y quieres ayudar a mantener el desarrollo (hosting, tiempo, APIs),
puedes invitarme un café:

<br>

<a href="https://ko-fi.com/kuroxisvg" target="_blank" rel="noopener noreferrer">
  <img src="https://storage.ko-fi.com/cdn/kofi5.png?v=3" alt="Invítame un café en Ko-fi" height="60">
</a>

</div>

<img src="docs/assets/pastel/aviso.svg" alt="Usa un número secundario" width="100%">

> **Usa un chip aparte, no tu número de siempre.** WhatsApp puede sancionar las
> cuentas que automatizan mensajes; este bot reduce el riesgo, no lo elimina. Un
> chip barato cuesta menos que tu cuenta personal.

<h2 id="lo-que-lo-hace-distinto">Lo que lo hace distinto</h2>

<img src="docs/assets/secciones/escritorio-neon.jpg" alt="Escritorio neón de Shin-MD" width="100%">

<img src="docs/assets/pastel/banner-01.svg" alt="01 · Lo que lo hace distinto" width="100%">

<img src="docs/assets/pastel/razones.svg" alt="Seis razones medibles" width="100%">

Y si quieres comprobarlo en vez de creértelo, cada razón tiene su archivo:

| Lo que promete | Dónde está para leerlo |
|---|---|
| anti-ban (jitter, perfil, calentamiento) | `src/core/engine/throttler.js` |
| cola con prioridad y reintentos | `src/network/queue.js` |
| sesión en SQLite, sin `creds.json` corrupto | `src/core/auth.js` y `src/storage/database.js` |
| el bot se reinicia solo si se cae | `scripts/supervisor.mjs` y `scripts/vigia.mjs` |
| cada afirmación con su prueba | `test/` (una prueba por cosa que se dice) |
| capas separadas: motor por un lado, comandos por otro | `src/` y `cmds/` |
| autogestión interna silenciosa (motor Kanshi) | `src/kanshi/` y [docs/KANSHI.md](docs/KANSHI.md) |

Eso es también la base para tus propios proyectos: no hace falta entenderlo
todo de golpe. Se empieza por un comando y se va bajando. El camino, con
ejemplos que funcionan tal cual, está en **[docs/DESARROLLO.md](docs/DESARROLLO.md)**.

<h2 id="el-anti-ban-por-dentro">El anti-ban por dentro</h2>

<img src="docs/assets/pastel/banner-02.svg" alt="02 · El anti-ban por dentro" width="100%">

Nada de «espero un `Math.random()`». Esto es lo que hace que el bot parezca una
persona y se proteja solo:

<img src="docs/assets/pastel/anti-ban-curva.svg" alt="Curva del jitter gaussiano y calentamiento diario 20 a 500" width="100%">

<img src="docs/assets/pastel/anti-ban-tabla.svg" alt="Tabla: las ocho piezas del anti-ban" width="100%">

**Lo que esto consigue y lo que no.** Estas piezas están en el código y se pueden
leer: riesgo medido por el watchdog (a 80 se pausa la cola de envíos, a 95 se
reconecta), jitter gaussiano entre mensajes, calentamiento diario, límite por
comando y sesión que no se borra por un corte de red. Ninguna de ellas puede
prometer que WhatsApp no suspenda una cuenta: eso lo decide WhatsApp con
señales que el bot no ve. Lo que sí se puede decir es que el bot no se
comporta como un robot que dispara mil mensajes por minuto. **Usa un número
secundario.**

<details>
<summary><b>Huella de Shin-MD (marcador de obras derivadas)</b></summary>

El motor anti-ban tiene una combinación de parámetros propia:

`shinJitter` gaussiano σ 0.25 · base **1200 ms** (400–5000, +25 ms por carácter)
· perfil nuevo **1500 ms** / veterano **700 ms** · penalización **×1.5** a
contactos nuevos · calentamiento **20→500** mensajes/día en **7 días**

Si ves esos parámetros exactos en otro bot, es una obra derivada de Shin-MD y
debe cumplir la atribución de la Sección 7 del `NOTICE`.

</details>

<h2 id="los-comandos">Los 216 comandos</h2>

<img src="docs/assets/secciones/programando.jpg" alt="Programando con Shin-MD" width="100%">

<img src="docs/assets/pastel/banner-03.svg" alt="03 · Los 216 comandos" width="100%">

Escribe `.menu` dentro de WhatsApp para abrir la tarjeta con imagen y opciones
por categoría. El menú principal usa una imagen fija y no envía audio
automáticamente; `MENU_AUDIO=on` activa la nota de voz. Con `MENU_MODO=lista`
se usa el menú de listas clásicas: cuando hay más opciones de las que caben,
las flechas permiten cambiar de página. También puedes escribir `.menu grupo`
o `.menu media` para abrir esas categorías directamente.

Las opciones `.menu botones` y `.menu carrusel` permiten probar otros formatos;
su presentación depende de la versión de WhatsApp. `.play` y `.play2` cuentan
con fuentes alternativas de descarga, aunque su disponibilidad puede cambiar.
El comando de dueño `.resetsignal` intenta renovar las llaves del grupo actual;
`.resetsignal full` también elimina sesiones individuales de Signal, por lo que
debe usarse solo si es necesario y tras respaldar la sesión. Estas funciones
necesitan pruebas en WhatsApp real: las pruebas automáticas no garantizan cómo
se mostrarán en todos los clientes.

<img src="docs/assets/pastel/comandos.svg" alt="Los 216 comandos repartidos en 18 categorías" width="100%">

<img src="docs/assets/pastel/categorias.svg" alt="Las 18 categorías con sus comandos" width="100%">

**216 comandos únicos · 763 nombres en total (547 alias) · 18 categorías.** Nombres de
ejemplo: `.play` (y sus alias `yt`, `mp3`, `musica`), `.sticker` (`s`),
`.daily` (`diario`, `recompensa`), `.w` (`work`, `trabajar`), `.x` para Twitter,
`.ig` para Instagram y `.menu` (`ayuda`, `h`).

🔑 *`.instagram`, `.twitter` y `.imagen` funcionan solos; si quieres un plan B
cuando el método directo falla, se les puede configurar una API de respaldo en
el `.env` (`GINKO_API_URL`, `DELIRIUS_API_URL`…). Sin ella el comando lo dice y
el resto del bot no se entera. `.pinterest` está fuera de servicio: su API
gratuita cerró.*

<details>
<summary><b>Ver la lista completa de comandos (se genera del propio bot)</b></summary>

La página **[docs/web/index.html](docs/web/index.html)** lleva el catálogo con su
buscador, filtros por categoría y descripción. Para regenerarla cuando añadas
comandos:

```bash
npm run docs:web
```

</details>

### Stickers con sonido (experimental)

Responde a un sticker con `.sks buscar vine boom` y luego `.sks 1`, o usa
`.sks <enlace de MyInstants>`. `.sks sonido` recupera el audio de un sticker
recibido y `.sks estado` comprueba si el parche está instalado.

Requiere **ffmpeg con libopus** (`pkg install ffmpeg` en Termux). El audio se
convierte a Ogg/Opus mono a 48 kHz y se limita a 20 segundos. La búsqueda
depende de MyInstants. El soporte usa un campo no documentado de WhatsApp:
puede cambiar y requiere clientes actualizados. Las pruebas de protocolo y
conversión no sustituyen comprobar envío y reproducción en teléfonos reales.

En v3.9.2 el respaldo `data/shin.db.json` deja de versionarse. El instalador
nuevo conserva los datos al actualizar desde v3.9.1. Si hay ediciones de
código, las muestra y se detiene; `shin update --forzar` las guarda en
`backups/cambios-propios-*`, con parches separados del índice y del árbol de
trabajo e instrucciones en `RECUPERAR.txt`. Los cambios sólo de permisos se
respaldan y reparan automáticamente. **No uses `git reset --hard` para resolver
el bloqueo del respaldo JSON**: vuelve a ejecutar el comando de instalación
de esta versión, que descarga el instalador corregido.

<h2 id="lo-que-puede-mandar">Lo que el bot puede mandar</h2>

<img src="docs/assets/secciones/angel-mono.jpg" alt="Lo que el bot puede mandar" width="100%">

Todo esto sale del mismo Baileys que ya está en `package.json`: no hay forks,
ni paquetes de botones, ni nada que instalar aparte. Cada pieza tiene su
archivo y su prueba:

| Formato | Cómo se ve en el chat | Dónde está | Prueba |
|---|---|---|---|
| **Tarjeta con vídeo en bucle** | la cabecera se mueve sola, como un GIF, y debajo van el texto y los botones | `src/lib/menu-kit/enviar-menu.js` | `test/menu-kit.test.js` |
| **Botones nativos** | hasta 3 a la vista; el resto, en la hoja «ver todo». Enlaces, copiar, llamar, respuestas rápidas | `src/lib/menu-kit/enviar-menu.js` | `test/menu-kit.test.js` |
| **Lista desplegable** | el selector de categorías con filas, descripciones y una etiqueta «TOP» | `menuSections` en `cmds/main/menu.js` | `test/menu-kit.test.js` |
| **Oferta con código** | la tarjeta de oferta por tiempo limitado con su botón de copiar | `tarjetaOferta()` | `test/menu-kit.test.js` |
| **Nota de voz** | el menú puede acompañarse de un audio grabado, citado sobre la tarjeta | `mandarNotaDeVoz()` | `test/warmup-quota.test.js` |
| **Tarjeta enriquecida** | texto + tablas + bloques de código con colores + fórmulas, todo en una burbuja | `src/lib/menu-kit/rich.js` | `test/rich.test.js` |
| **«Pensando…»** | el aviso aparece, la presencia queda en «escribiendo…», y al llegar la respuesta el aviso desaparece | `src/lib/menu-kit/presencia.js` | `test/presencia.test.js` |
| **Progreso nativo** | la tarjeta del asistente con sus pasos («buscando…», «resumiendo…»), del propio protocolo | `src/lib/menu-kit/progreso.js` | `test/progreso.test.js` |
| **Ficha de producto** | imagen, nombre y precio como una tarjeta de catálogo | `armarProducto()` en `rich.js` | `test/album-producto.test.js` |
| **Álbum** | varias fotos y vídeos en una sola burbuja | `src/lib/menu-kit/album.js` | `test/album-producto.test.js` |
| **Sello del canal** | el nombre de tu canal sobre la burbuja, como en los bots con más diseño | `sello` en `enviarRich()` | `test/album-producto.test.js` |

### Tres caras para el menú

El mismo menú, tres temas. Se elige con `MENU_TEMA` y los dibuja
`tools/arte_marca.py` (formas y curvas, nada de imágenes generadas):

<img src="assets/brand/menu-neon.png" alt="Tema neón" width="100%">
<img src="assets/brand/menu-pastel.png" alt="Tema pastel" width="100%">
<img src="assets/brand/menu-noche-ciudad.png" alt="Tema noche ciudad" width="100%">

### La tarjeta enriquecida (texto, tablas y código)

WhatsApp ya trae el formato en el propio protocolo (`richResponseMessage`),
y aquí se usa sin librerías externas:

```js
import { enviarRich, texto, tabla, codigo } from "#menu-kit/rich";

await enviarRich(sock, jid, [
  texto("Reporte de .menu"),
  tabla("Categorías", [["info", "12"], ["downloads", "31"]]),
  codigo("sock.sendMessage(jid, { text: 'hola' })", "js"),
]);
```

Si el teléfono del usuario no pinta ese formato, sale el mismo contenido como
texto con monoespaciado. Nunca se queda en blanco.

### El aviso de «pensando…»

No hay ninguna API secreta: son tres cosas de WhatsApp que casi nadie combina.
Se muestra «escribiendo…», se manda un aviso corto y se borra cuando el
resultado está listo:

```js
import { conAviso } from "#menu-kit/presencia";

await conAviso(sock, jid, () => pensarLaRespuesta(), {
  aviso: "_pensando…_",
  responder: (r) => sock.sendMessage(jid, { text: r }),
});
```

Lo que **no** se hace: fabricar certificados de Meta. El formato nativo de
progreso los exige, y sin ellos el teléfono muestra «actualiza WhatsApp».
Con estas tres piezas el efecto funciona en cualquier cliente.

<h2 id="panel-local">Panel local</h2>

<img src="docs/assets/pastel/banner-04.svg" alt="04 · Panel local" width="100%">

<img src="docs/assets/pastel/panel.svg" alt="Panel en 127.0.0.1:3000 con /health y /metrics" width="100%">

<h2 id="instalación-en-un-comando">Instalación en un comando</h2>

<img src="docs/assets/pastel/banner-05.svg" alt="05 · Instalación en un comando" width="100%">

<img src="docs/assets/pastel/subbanner-1.svg" alt="Termux (Android)" width="100%">

**Android (Termux).** Instala Termux desde [F-Droid](https://f-droid.org/packages/com.termux/)
o las compilaciones oficiales de GitHub; Google Play mantiene una rama
experimental distinta. Pega esto:

```sh
curl -fsSL https://raw.githubusercontent.com/riokuroxi-svg/Shin-MD/v5.0.0/shin.sh | sh
```

Este comando instala **la etiqueta publicada v4.0.0**: no incluye cambios
posteriores que ya estén en `main`. Para instalar el código más reciente de
`main` —que puede contener cambios todavía no publicados como versión— usa:

```sh
curl -fsSL https://raw.githubusercontent.com/riokuroxi-svg/Shin-MD/main/shin.sh | SHIN_VERSION=main sh
```

La etiqueta fija es reproducible; `main` cambia con el tiempo. En ambos casos
se comprueba que el instalador coincida con su SHA-256 descargado del mismo
origen, lo que detecta discrepancias, pero no autentica por sí solo el origen.
No vuelvas a ejecutar el comando de la etiqueta sobre una instalación más nueva
si no quieres regresar a esa versión anterior.

Una línea, y el bot queda arrancado. El comando de la etiqueta descarga el instalador de
**esa misma versión**, comprueba su huella SHA-256 y solo entonces lo ejecuta,
en modo autónomo: mira qué falta (Node, git, dependencias), instala o actualiza
lo que haga falta **sin duplicar nada**, deja el comando `shin` en el `PATH` y
arranca el bot. No hay `npm start` que escribir, ni `cd`, ni `pkg update`.

Es `| sh` a propósito, no `| bash`: el arranque está escrito en POSIX puro y se
prueba con dash (Debian), ash de busybox (Alpine) y bash (macOS). Si el primer
espejo no responde, prueba el segundo; si la red se corta a medias, reintenta
con espera creciente en vez de empezar de cero.

Si ya lo tenías instalado, volver a pegar ese mismo comando **no duplica**:
reconoce la instalación, mira si hay algo nuevo y, si no lo hay, arranca y ya.
Tus datos (`.env`, `Sessions/`, `data/`) no se tocan nunca.

Después de la primera vez, el bot se arranca con una palabra:

```bash
shin
```

| Escribes | Pasa |
|---|---|
| `shin` | arranca el bot (panel + bot) |
| `shin --code` | arranca pidiendo el código de vinculación (no hay QR) |
| `shin update` | actualiza y arranca |
| `shin repair` | reconstruye dependencias y arranca |
| `shin doctor` | foto del estado, para pegar si pides ayuda |
| `shin service` | lo deja como servicio de systemd (VPS) |
| `shin verify` · `shin uninstall` | comprobar · desinstalar guardando tus datos |

El lanzador son veinte líneas de shell que apuntan a `install.sh`; se puede leer
entero con `cat "$(command -v shin)"`.

**Si falta Node o git, intenta prepararlos con permiso.** En Termux usa
`pkg` como usuario normal, **nunca con sudo/root**; Homebrew tampoco usa root.
Los gestores de Linux (`apt`/`dnf`/`apk`/`pacman`) sí necesitan privilegios.
Con terminal pregunta; sin terminal no instala paquetes salvo autorización
explícita: `curl … | SHIN_PERMITIR_PAQUETAS=1 sh`. `--yes` por sí solo no
concede ese permiso sin terminal. En Linux con glibc o macOS puede descargar
Node oficial verificado en `~/.local/opt`, pero **Git sigue siendo necesario**.
`curl … | SHIN_NO_INSTALAR=1 sh` impide instalar herramientas adicionales
(no impide clonar el proyecto ni ejecutar `npm ci`). El instalador avisa si no
encuentra `ffmpeg`, `ffprobe` o `yt-dlp`: el bot puede arrancar, pero ciertas
conversiones y descargas locales pueden necesitar estas herramientas. Con
permiso intenta instalar los extras en Termux; si no, puedes instalarlos con
`pkg install ffmpeg yt-dlp` (`ffprobe` viene con `ffmpeg`).

Antes de instalar herramientas en Termux, v4.0.0 pide permiso para ejecutar
`pkg update` y una **actualización completa de sus paquetes**. Esto evita
instalar Node nuevo sobre libc++/OpenSSL antiguos. La salida es visible,
se conservan las configuraciones locales y no se autorizan eliminaciones.
Si rechazas la actualización o falla, no continúa instalando paquetes.
`SHIN_NO_INSTALAR=1` también impide esta actualización.

La corrección se probó con el bootstrap extraído del APK oficial de Termux y
paquetes Android reales, tanto desde cero como reproduciendo Node instalado
pero roto por bibliotecas antiguas. La ejecución fue x86_64 sobre Linux con
Bionic/AOSP; **no equivale a validación en un teléfono Android físico**.

<details>
<summary><b>Modo auditor: mirarlo antes de ejecutarlo</b></summary>

El comando de arriba ejecuta lo que baja. Quien prefiera leerlo primero, o
comprobarlo a mano, hace lo de siempre — con la diferencia de que ahora la
huella cubre también el arranque:

```bash
pkg update -y && pkg install -y curl
curl -fsSL https://raw.githubusercontent.com/riokuroxi-svg/Shin-MD/v5.0.0/install.sh -o install.sh
curl -fsSL https://raw.githubusercontent.com/riokuroxi-svg/Shin-MD/v5.0.0/shin.sh -o shin.sh
curl -fsSL https://raw.githubusercontent.com/riokuroxi-svg/Shin-MD/v5.0.0/SHA256SUMS -o SHA256SUMS
sha256sum -c SHA256SUMS && bash install.sh --version v5.0.0 --go
```

La última línea solo ejecuta si las huellas coinciden: instala una versión
concreta, no lo que haya en `main` ese día. `--go` arranca el bot al terminar;
sin él, el instalador se queda en «instalado» y se arranca luego con `shin`.

¿Solo quieres saber si el archivo es el bueno, sin instalar nada?

```sh
curl -fsSL https://raw.githubusercontent.com/riokuroxi-svg/Shin-MD/v5.0.0/shin.sh | sh -s -- --dry-run
```

</details>

Antes de arrancarlo, para que Android no lo mate mientras duerme:

1. Notificación de Termux → **Acquire wakelock**.
2. Ajustes → Batería → Termux → **Sin restricciones**.
3. Android 14 o más: Opciones de desarrollador → **Desactivar restricciones de procesos hijos**.

En el primer arranque, `shin` te pide el número ahí mismo y luego enseña un
código de 8 caracteres en su propio panel. En WhatsApp: **Dispositivos
vinculados → Vincular con número de teléfono** y lo escribes ahí. No hay QR: en
la pantalla de un móvil no cabe y, partido, no hay quien lo escanee.

Si no hay terminal donde preguntar —un servicio, un contenedor, un `nohup`— el
bot **no arranca a ciegas**: se detiene y te dice la orden exacta
(`PAIRING_NUMBER=521… shin`, o `shin --code 521…`). Antes seguía adelante y
acababa pidiendo un QR que nadie podía escanear desde el mismo teléfono.

> **Nada de esto hay que memorizarlo.** Está paso a paso, con lo que debes ver
> en pantalla en cada momento y qué hacer cuando algo falla, en
> **[docs/INSTALACION.md](docs/INSTALACION.md)**.

**Un solo comando.** `shin` levanta el bot y dibuja el panel:

```
╭ SHIN-MD 3.5.1 ──────────────────────────────────────╮
│ ● ACTIVO  12 grupos  ↑ 2h 15m  ⟳ 1  pid 4242        │
│ mem 151M · cola 3 · riesgo 23 · disco 19.9G · bat 39│
│ web http://127.0.0.1:3000                           │
╰─────────────────────────────────────────────────────╯
 01:56:37  bot arrancado
 ✓ Bot listo ✓
 mensaje de 52155…
```

El panel se queda clavado arriba y lo que va diciendo el bot sale debajo. Si
escribes `.restart`, si el bot se cae, si lo reinicias con la tecla `r`: el
panel no se mueve, solo cambia el estado (`REINICIANDO · espera un momento`).
Y como se redibuja cada segundo, ni un `clear` se lo lleva por delante.

Teclas: `r` reiniciar, `q` o `Ctrl+C` salir. La dirección del panel local está
siempre en la cabecera, así que no se pierde al limpiar la pantalla.

**Sin terminal no hay panel, y está bien.** En un VPS, con systemd, pm2 o
`nohup`, `npm start` escribe líneas normales: el panel solo se dibuja cuando
hay una terminal de verdad. Ver [`docs/VPS.md`](docs/VPS.md).

**Cuando un mensaje sale como «no compatible con tu versión».** Ese cartel no
lo pone el bot: lo pone tu WhatsApp cuando no entiende un tipo de mensaje. Como
el envío sí funciona, no da ningún error y quedas a ciegas. Hay un comando que
lo mide: `.compat`, en privado, manda cuatro mensajes numerados —texto, botones,
hoja inferior y álbum— y el que salga mal es el culpable.

**Una foto del estado, sin arrancar nada.** `npm run panel` dibuja dos cajas:
una con el bot y otra con el teléfono donde corre. `npm run panel:vivir` la
refresca cada dos segundos. Es de solo lectura: no manda nada, no expone nada
hacia fuera y solo habla con `127.0.0.1`.

<img src="docs/assets/pastel/subbanner-2.svg" alt="Servidor o VPS" width="100%">

**Servidor o VPS.** El mismo comando, sin preparar nada antes:

```sh
curl -fsSL https://raw.githubusercontent.com/riokuroxi-svg/Shin-MD/v5.0.0/shin.sh | sh
```

Si falta Node o git, el instalador lo resuelve: con el gestor de paquetes del
sistema si hay terminal y te deja preguntarte, o **sin root** descargando Node
oficial en `~/.local/opt` con su huella comprobada. En un contenedor o en un
`ssh -T` (sin terminal) no toca el sistema: va directo a la vía sin root.

Para que sobreviva a un reinicio del servidor, hay una orden y no hay que
escribir unidades a mano:

```sh
shin service              # unidad de systemd + arranque automático
shin service --print      # verla antes, sin escribir nada
```

Queda `systemctl status shin-md` y `journalctl -u shin-md -f` para ver qué dice.
En un servicio de usuario (sin root) avisa de lo único que falta:

```sh
sudo loginctl enable-linger $USER
```

Sin terminal de verdad no hay panel: el bot escribe líneas normales, que es
justo lo que quieres en un servidor. Si prefieres pm2, sigue funcionando igual
(`pm2 start index.js --name shin-md`). Detalle en **[docs/VPS.md](docs/VPS.md)**.

**Cuando algo no va.** Antes de tocar nada, pide la foto:

```sh
shin doctor
```

Dice plataforma, versiones, de dónde salió Node, si los parches del conector
están puestos, cuánto ocupa la sesión, espacio libre, si el bot corre y si hay
servicio. No lee secretos (del `.env` solo cuenta las claves) y no cambia nada.
Es el texto que hay que pegar cuando se pide ayuda.

**Ya instalado.** Un solo archivo manda sobre todo:

| Quiero… | Comando |
|---|---|
| arrancar el bot | `shin` |
| actualizar conservando mi sesión | `shin update` |
| arreglar una instalación rota | `shin repair` |
| saber si todo está bien | `shin verify` |
| ver qué pasa cuando algo falla | `shin doctor` |
| que arranque solo tras un reinicio | `shin service` |
| actualizar, arrancar o reparar sin el lanzador | `bash ~/Shin-MD/install.sh --update` · `--go` · `--repair` |
| desinstalar y guardar mis datos | `shin uninstall` |

`shin` es un archivo de veinte líneas que el instalador deja en `$PREFIX/bin`
(en Android) o en `~/.local/bin`, apuntando a la instalación de verdad: si
mueves la carpeta, vuelve a ejecutar `install.sh` y se reescribe solo.

**Por qué el comando de una línea no es un `curl | bash` a ciegas.** `shin.sh`
no descarga y ejecuta: descarga el instalador y su `SHA256SUMS`, calcula la
huella y compara. Si no coincide —porque el archivo llegó cortado o porque
alguien lo cambió— **no ejecuta nada** y lo dice. Lo único que ese esquema no
puede comprobar es `shin.sh` mismo, que es de donde cuelga la cadena: por eso
existe el modo auditor de arriba, y por eso el archivo va fijado a una etiqueta
y no a `main`.

### Las guías

El README es el resumen. Lo que de verdad hace falta para **hacer** algo está en
`docs/`, en texto que se puede copiar:

**[📑 El índice completo está en `docs/INDICE.md`](docs/INDICE.md)**: una tabla
que responde «¿dónde está lo que busco?» sin abrir nada más.

Lo que hay, en corto:

| Quiero… | Documento |
|---|---|
| **instalarlo** y sacarlo adelante | [INSTALACION](docs/INSTALACION.md) · [en el teléfono](docs/TERMUX.md) · [en un servidor](docs/VPS.md) |
| **entender** cómo está hecho | [MAPA](docs/MAPA.md) · [DESARROLLO](docs/DESARROLLO.md) · [CONECTOR](docs/CONECTOR.md) · [LID](docs/LID.md) |
| **publicar** mi propia versión | [FORK](docs/FORK.md) · [PROCEDENCIA](docs/PROCEDENCIA.md) |

Lo que ya no cambia —auditorías, planes e investigaciones de una fecha— está en
[`docs/historico/`](docs/historico/), con un aviso en cada uno: se guarda como
registro y **no se mantiene al día**. Un documento que describe el pasado y se
actualiza a medias se vuelve mentira; ahí se asume que es pasado.


<h2 id="cómo-está-hecho">Cómo está hecho</h2>

<img src="docs/assets/secciones/ciudad-glitch.jpg" alt="Ciudad glitch: cómo está hecho Shin-MD" width="100%">

<img src="docs/assets/pastel/banner-06.svg" alt="06 · Cómo está hecho" width="100%">

<img src="docs/assets/pastel/estructura.svg" alt="Estructura de carpetas y comandos npm" width="100%">

Los comandos que se usan de verdad, tal cual:

```bash
npm start              # arranca el bot y dibuja el panel
npm test               # las pruebas automatizadas (90 archivos)
npm run lint           # 0 errores, o no entra
npm run typecheck      # tipos con JSDoc
npm run docs:web       # regenera docs/web/index.html desde el propio bot
npm run docs:pastel    # regenera las imágenes de este README
npm run publicar       # saca una versión: firma, suite, docs, commit, etiqueta, push y release
```

`npm run publicar` es la excepción de la lista: no es para tocar el código, es
**el único comando que hace falta para publicar**. Sube la versión en
`package.json` y `docs/assets/datos.json`, firma el instalador, pasa la suite
—si algo está en rojo, se detiene ahí y no deja nada a medias—, regenera la web
y las imágenes con los números reales de esa corrida, hace el commit, crea la
etiqueta, sube la rama y la etiqueta por separado y publica la release con las
notas que genera GitHub. Al terminar imprime la línea de instalación ya
apuntando a la versión nueva.

La release no depende de tener `gh` instalado: si no lo encuentra y hay un
token en `GH_TOKEN` (o `GITHUB_TOKEN`), la crea por la API y sube los tres
adjuntos igual. El token se lee del entorno y no se escribe en ningún archivo.
Y no hay versión escrita a mano en la documentación: `scripts/versiones.mjs`
las cuadra todas con `package.json` antes de la suite, porque la 3.7.1 llegó a
publicarse con su propio `shin.sh --help` mandando a la 3.7.0.

```bash
npm run publicar                  # sube el parche: 3.7.0 → 3.7.1
npm run publicar -- minor         # sube el menor:   3.7.0 → 3.8.0
npm run publicar -- 4.0.0         # esa versión, tal cual
npm run publicar -- --seco        # enseña el plan y no toca nada
```

Nada de eso hace falta para usarlo: se instala con un comando y se arranca con
`npm start`. Están aquí porque **el que quiera tocarlo tiene derecho a saber
dónde está cada cosa**. Si es tu caso, empieza por
**[docs/DESARROLLO.md](docs/DESARROLLO.md)**: cómo se carga un comando, dónde se
guarda un dato, qué puedes cambiar sin romper nada y las cinco reglas que este
proyecto no se salta. Y si lo que quieres es el plano —qué hay en cada carpeta,
el viaje de un mensaje, para qué está cada dependencia, qué se retiró y por qué—
**[docs/MAPA.md](docs/MAPA.md)**, que se regenera con `npm run mapa` y falla en
la suite si se queda viejo.

<details>
<summary><b>Regenerar los gráficos del README (trazo vectorial, sin fuentes externas)</b></summary>

Las imágenes de arriba se generan solas y leen los números reales del bot
(`docs/assets/datos.json` si está; si no, los valores de respaldo del script),
así que nunca enseñan una cifra vieja. No usan fuentes de terceros ni peticiones
a internet: el texto va convertido a **trazado vectorial**, y así se dibuja
idéntico en cualquier móvil o navegador.

```bash
npm run docs:pastel        # o directamente: python3 tools/build_pastel.py
```

La primera vez hace falta `python3 -m pip install fonttools cairosvg pillow`
(y `fonts-noto-cjk` en Debian/Ubuntu para el kanji 反魂).

</details>

<h2 id="el-conector">El conector</h2>

El bot habla con WhatsApp a través de Baileys, y Baileys no está en su mejor
momento: la última versión es de julio y el proyecto lleva meses sin publicar,
con 46 arreglos esperando en la cola. En vez de esperar, el `npm install` aplica
un juego de parches propios —idempotentes, verificados y con su issue de
origen— que cubren lo que duele de verdad:

- **Vinculación**: QR que caduca, código que el teléfono rechaza por un nonce
  mal puesto y reconexión que manda el nodo equivocado.
- **Reconexiones**: los estados llegan como `<status>` y sin ack el servidor
  corta el stream cada ~50 minutos.
- **Multimedia**: una URL caducada ya no deja el archivo sin descargar; se pide
  el reenvío.
- **Memoria**: una fuga de `AsyncLocalStorage` por socket que crecía en cada
  reconexión.

Lo que no se puede arreglar (y por qué) también está escrito, con las 1 662
incidencias revisadas y su estado. Informe completo en
**[docs/CONECTOR.md](docs/CONECTOR.md)** · detalle de LID en
**[docs/LID.md](docs/LID.md)**.

```bash
node scripts/patch-baileys.cjs --check   # ¿no falta ningún parche?
```

<h2 id="identidades-lid">Identidades: LID y teléfono</h2>

WhatsApp puede mandar al mismo usuario de dos formas: con su teléfono
(`521…@s.whatsapp.net`) o con un identificador interno, el **LID**
(`123…@lid`). Son **la misma persona**. Si el bot los tratara como dos, cada
usuario tendría dos carteras, el dueño dejaría de ser dueño y el admin de un
grupo dejaría de ser admin porque "no coincide el número".

Este bot los une:

- La llave de la economía es el **teléfono** siempre que se conozca, así los
  datos que ya estaban guardados siguen cuadrando.
- La pareja LID ↔ teléfono se aprende de donde venga (mensajes, metadatos del
  grupo, avisos del conector) y se guarda en SQLite: **sobrevive a reinicios y
  cambios de sesión**.
- El conector (Baileys 7) también guarda esas parejas en su propia sesión, así
  que «¿de quién es este LID?» se contesta **sin salir a internet**.
- Si alguien escribió cuando solo se conocía su LID, sus monedas se **fusionan**
  con la cuenta del teléfono en cuanto la pareja se aprende.
- Los permisos (dueño, admins) comparan las dos caras y la regla mexicana
  `521 = 52`, no cadenas de texto.

Lo que **no** se puede hacer, y conviene decirlo: saber el teléfono de un LID
que nadie vio nunca. Se contesta con lo aprendido por el conector y por el
tráfico; la consulta inversa (teléfono → LID) sí existe, pero sale a internet y
solo se usa cuando se pide a propósito con `.lid`.

Pruébalo en el teléfono con `.lid`: muestra tu llave, tu teléfono, tu LID, lo
que sabe el conector y si el bot ya conoce la pareja. En un grupo y en privado debes ver **la misma
llave**. Detalle técnico en **[docs/LID.md](docs/LID.md)**.

<h2 id="el-laboratorio">El laboratorio</h2>

<img src="docs/assets/pastel/banner-07.svg" alt="07 · El laboratorio" width="100%">

<img src="docs/assets/pastel/laboratorio.svg" alt="Experimentos de Shin-Lab" width="100%">

Todo lo experimental vive en [**Shin-Lab**](https://github.com/riokuroxi-svg/Shin-Lab).
**Nada migra a este repositorio sin estar probado.**

Los experimentos aislados (como `.airich`, la verificación de las tarjetas
ricas) **no son el menú por defecto**; el menú de todos los días sigue siendo
`.menu` (v4). El experimento de cabecera animada (`.menuvideo`) no se incluye
en esta versión.

<h2 id="licencia-y-marca">Licencia y marca</h2>

<img src="docs/assets/pastel/banner-08.svg" alt="08 · Licencia y marca" width="100%">

<img src="docs/assets/pastel/licencia-tabla.svg" alt="Tabla de licencias por capa" width="100%">

<img src="docs/assets/pastel/licencia-reglas.svg" alt="Las cuatro reglas de la licencia" width="100%">

En corto, y por escrito:

- El núcleo es **AGPL-3.0-only**: úsalo, modifícalo y redistribúyelo, pero todo
  derivado sigue siendo AGPL (con su código disponible).
- **La marca no se hereda**: un fork es legítimo, llamarse Shin-MD o usar 反魂 no.
- **La atribución no se borra**: `LICENSE`, `NOTICE` y los encabezados SPDX
  siguen ahí. Puedes **añadir** tu propio copyright; quitar el original no.
- El bot lo comprueba al arrancar: si alguien borra `LICENSE` o `NOTICE`, no
  arranca.

El texto completo de la licencia está en **[LICENSE](LICENSE)** y las condiciones
de marca en **[NOTICE](NOTICE)**. Si tu idea es publicar tu propia versión, la
guía con los pasos exactos es **[docs/FORK.md](docs/FORK.md)**.

<h2 id="créditos">Créditos</h2>

<img src="docs/assets/pastel/banner-09.svg" alt="09 · Créditos" width="100%">

<img src="docs/assets/pastel/creditos.svg" alt="Creador, librería, laboratorio y licencia" width="100%">

<div align="center">

<img src="docs/assets/pastel/pie.svg" alt="Shin-MD · hecho para quedarse encendido" width="100%">

</div>

## Estado y limitaciones (honesto)

- **Reentreno de Kanshi**: el camino soportado es el JS dirigido
  (`node scripts/kanshi-entrenar.mjs`, con respaldo local y sondas
  retenidas). El pipeline de autoloop Python no se publica en esta
  versión: el runtime del bot es JS puro y no lo necesita para operar.
- **Embeddings congelados**: las palabras fuera del vocabulario
  original del modelo no tienen vector propio; los n-gramas y las 23
  señales compensan, pero el vocabulario no crece con el reentreno JS.
- **Pig-butchering**: la apertura amable sin liga ni depósito es zona
  gris deliberada (no se borra); la fase de pitch/depósito sí cae.
- **Adulto**: la calibración histórica dejaba casi todo en «review»
  silencioso; el reentreno v0.2.3 lo acercó sin cambiar umbrales.
- **Backend único**: se retiraron los binarios ONNX/NPZ obsoletos; el
  motor corre con el backend JS puro (`kanshi.weights.json`).
- **APIs opcionales**: sin claves en `.env`, `.instagram`, `.twitter`
  e `.imagen` responden avisando en vez de descargar.
- **Red**: WhatsApp corta la conexión de vez en cuando (códigos 408);
  el bot reconecta solo con su watchdog.

## License

This project is licensed under the GNU Affero General Public License v3.0 (AGPL-3.0-only). See the LICENSE and NOTICE files for details.
