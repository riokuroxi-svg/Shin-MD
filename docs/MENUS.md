# Los menús: qué se pinta, dónde, y cómo se cambia

Un menú de WhatsApp no se ve igual en todos los teléfonos, y cuando un cliente
no sabe dibujar un mensaje **no avisa**: el mensaje simplemente no aparece.
Esta página es la referencia para no volver a caer en eso.

---

## 1. Lo que hay hoy

| número | nombre | cómo se ve | se pinta en |
|---|---|---|---|
| **1** | Menú Shin-MD (v3.5) | un solo mensaje con la cara del menú clásico: portada Waguri, etiqueta de oferta, cabeceras y guía rápida; la hoja inferior lleva **todas las categorías** (se desplaza) con los extras al final, y al tocar una se abre su **segunda hoja** con los comandos listos para pulsar | Android sí · Web pide abrir el teléfono · iPhone y Mac no |
| **2** | Menú de botones | el menú completo con hasta tres botones de respuesta. Sin desplegable: los comandos van escritos en el texto | Web, Android, iPhone y Mac |

El **1** es el que viene puesto. Se cambia con el comando del dueño:

```
.menu 1        deja el menú v3.5 (una sola burbuja, doble hoja)
.menu 2        deja los botones clásicos con el catálogo en texto
.menu estilos  enseña las opciones y cuál está puesta
```

Sólo el dueño puede cambiarlo: a los demás el bot les responde que no. La
elección se guarda en la base (`g_settings.menu_estilo`) y se lee en cada
envío, así que sobrevive a los reinicios y a las actualizaciones.

Si el número no existe, **no cambia nada**: contesta con las opciones.

---

## 2. La tabla que manda

Cada tipo de mensaje interactivo se pinta en unos clientes y en otros no. Esta
tabla es la de la librería, y está copiada en código en
`src/lib/menu-kit/reglas-render.js`, que es lo que se usa para comprobar antes
de enviar.

| forma del mensaje | Web | Android | iPhone | Mac |
|---|---|---|---|---|
| `listMessage` (lista desplegable) | **sí** | **sí** | **sí** | **sí** |
| `quick_reply` solo (hasta 10) | sí | sí | sí | sí |
| botones de acción solos (hasta 3) | sí | sí | sí | sí |
| `quick_reply` **mezclado** con acciones | **no** | sí | sí | sí |
| `single_select` (selector dentro de la tarjeta) | pide abrir el teléfono | sí | **no** | **no** |
| `carouselMessage` | sí | sí | sí | marcador |
| `templateMessage` | no | no | no | no |
| `buttonsMessage` crudo | error 400 | 400 | 400 | 400 |

**Las dos reglas de oro:**

1. **No mezclar** respuestas rápidas con botones de acción en el mismo mensaje.
2. Si quieres que el menú se vea **en todos los teléfonos**, la lista va como
   `listMessage` en su propio mensaje. Si quieres **una sola burbuja** con la
   portada y la etiqueta de la oferta, el desplegable va dentro como
   `single_select` y entonces iPhone y Mac no lo pintan.

Esa es la elección de fondo, y no hay forma de tener las dos cosas a la vez:
un `listMessage` es siempre un mensaje aparte. El estilo **1** (el de la cara
v3.5.0) escoge **una sola burbuja** con la doble hoja dentro —como el menú de
todas las capturas— y paga el precio de la tabla: en iPhone y Mac no se pinta.
El **2** deja los botones rápidos, que se pintan en todos, con el catálogo
completo en texto. Y el estilo 1 trae respaldo: si la tarjeta no sale, manda
el texto y la lista aparte; y si la lista tampoco sale, el catálogo entero en
texto. Ningún comando se pierde en silencio en ninguno de los dos.

### La doble hoja, y por qué se rompió dos veces

Se llamó «doble hoja» a meter **todo dentro de la tarjeta**
(`todoEnTarjeta: true` en `enviarMenu`): un `single_select` por categoría
dentro del `bottom_sheet` y, al tocarlo, su segunda hoja nativa con los
comandos. Se rompió dos veces, por dos causas distintas:

1. **La mezcla (4.0.0).** Esa tarjeta llevaba en el mismo mensaje un enlace
   (`cta_url`), una respuesta rápida (`quick_reply`) y los selectores, que
   es justo lo que hace que WhatsApp Web descarte el mensaje entero.
2. **El exceso de botones (4.1.x).** Ya sin mezcla, la tarjeta mandaba
   **18 botones** `single_select` (17 categorías + «Más opciones») en la
   hoja inferior. La regla de agrupamiento de WhatsApp —la misma que
   Baileys comprueba en su código— admite **hasta 10 respuestas rápidas o
   hasta 3 botones de acción por mensaje**, y el cliente descarta el
   exceso en silencio: las últimas categorías (y todos sus comandos) no
   aparecían, sin error ni aviso. Sumado al tope de nueve comandos por
   hoja, «la segunda hoja no cargaba algunos comandos».

Por eso el estilo 1 conserva la doble hoja tal como se veía antes —todas
las categorías en la hoja inferior, que en el cliente se desplaza—, y el
arreglo va donde estaba el daño: en la **segunda** hoja. Antes mandaba
todos los comandos de la categoría y el cliente cortaba el exceso en
silencio; ahora manda nueve y, si hay más, una fila «📜 Ver los N» que
abre la categoría entera paginada. Partir el menú en dos mensajes
(tarjeta + lista aparte) también se probó en laboratorio y se descartó:
se ve como si se mandara dos veces y en algunos clientes la lista ni
abre su hoja.

Límites que sí son duros:

- **diez filas por lista**: las categorías y los comandos se paginan
  («Página siguiente →»), así que todo es alcanzable sin rebasar el tope;
- el nombre de cada entrada y el título de cada fila van recortados, porque Meta
  corta por caracteres y no por palabras.

---

## 3. Cómo se arma un menú

`src/lib/menu-kit/enviar-menu.js` separa las dos cosas antes de enviar:

- la **tarjeta** se queda con un solo tipo de botón (rápidas o acciones);
- el **selector** y los botones que no caben bajan a una **lista aparte**, que se
  manda justo debajo;
- una lista nunca pasa de 10 filas entre todas sus secciones (tope de Meta).

El resultado es el flujo de siempre: portada arriba, la hoja inferior con
las categorías y, al elegir una, su segunda hoja con los comandos. El menú
lista también a sí mismo (`.menu`) y `.menucat`: son comandos reales y
excluirlos de los listados era parte de la confusión.

### Prueba aislada de cabecera animada (`.menuvideo`)

> **Etiqueta: experimento aislado, no producción estable.** Todo esta
> sección (`.menuvideo` con sus modos `foto|video|gif|gifplano|suelto|giffork|fotolive`
> y las citas `diseno-*`) es una sonda para medir diseños en vivo en un
> teléfono real. No forma parte del menú por defecto: el menú de todos
> los días sigue siendo la v4 aprobada (Waguri fija + oferta + doble
> hoja, con la cita diseñada de contacto `status@broadcast`
> «🪸 Shin-MD Official» ya validada en Android), y `.menu` no depende
> de nada de lo que sigue aquí abajo. Si algún modo se adopta, pasa al
> kit con su propia prueba; tal cual, no se sube a producción.

Hay bots de referencia cuyo menú se ve «con movimiento»: la cabecera no es
una foto sino un vídeo (o un MP4 marcado como GIF). Antes de tocar el menú
principal, eso se prueba aparte, en un solo comando que no cambia ningún
estilo:

```
.menuvideo            a secas: manda el GIF de prueba
.menuvideo foto       imagen fija (control: lo mismo que el menú de hoy)
.menuvideo video      MP4 en la cabecera, sin marcar como GIF
.menuvideo gif        GIF de referencia: gifPlayback + viewOnceMessage
.menuvideo gifplano   GIF directo sin envoltorio (control previo)
.menuvideo suelto     MP4 suelto con gifPlayback (control) — **experimento, no listo para producción**
.menuvideo giffork    réplica exacta del fork (annotations; el biz lo pone el kit)
.menuvideo fotolive   foto «LIVE» (padre) + vídeo hijo asociado
.menuvideo diseno      cita diseñada de contacto (como el menú de arriba)
.menuvideo diseno-ubicacion|orden|encuesta|vivo|reenvio|canal
```

`.menu` no se entera de nada de esto: sigue mandando la portada Waguri fija
con su oferta y su doble hoja. La prueba usa el kit propio con tres piezas
opt-in que sólo se activan si el llamante pasa vídeo: `prepararVideoCabecera()`
en `enviar-menu.js` (sube el MP4 a `header.videoMessage`; por defecto con
`seconds`/`width`/`height` leídos del propio archivo —sin eso el teléfono
pinta la tarjeta como ARCHIVO descargable— y, con `estiloReferencia`, con
la llamada mínima de los forks, sin `seconds` ni `gifAttribution`), `videoDelMenu()` en
`menu-media.js` (`MENU_VIDEO_PATH` o `assets/video/menu-demo.mp4`, un clip
H.264; el de laboratorio es un loop de ~6 s a 640×360 recortado del
vídeo que dé el dueño, sin audio, porque la cabecera GIF la vuelve a
comprimir WhatsApp con límite de frames: a 736×414 y 8 s se quedaba en
un frame fijo, y un edit con tramos blancos casi planos se ve congelado
aunque avance. El referente que sí repite (Itsuki) usa justo eso,
640×360 de ~7 s subido tal cual; Hoshino sube un 1440p de ~26 s sin
tocar. No hay parámetro secreto de loop en ninguno: es un clip corto
pensado para repetirse) y el marcado Foto Live que ya
existía en `fotolive.js` (padre `pairedMediaType=5`, hijo `6` con
`associationType=12`). La prueba fuerza `modo: "moderno"` para no medir el
formato que haya puesto `MENU_MODO`. El modo `gif` va envuelto en
`viewOnceMessage` y con el prepare mínimo de los forks
(`{video, gifPlayback:true}`, sin `seconds`, sin `gifAttribution` y sin
`streamingSidecar` —el `encryptedStream` del fork es anterior a esa pieza,
con sidecar el cliente reproduce en streaming y se queda en el último frame—),
igual que
Itsuki/Hoshino: medido en vivo, sin envoltorio Android dejaba la cabecera en
el frame fijo aunque el MP4 avanzara. `gifplano` (directo, con `seconds`) y
`suelto` (el MP4 como mensaje normal) quedan como controles en el mismo
chat. De todos ellos, **`suelto` queda etiquetado como experimento
no listo para producción estable**: es solo el control que aísla si el
bucle falla en el MP4 suelto o en la cabecera interactiva, y nada de él
migra al menú por defecto. `giffork` es la réplica exacta del caso animado del fork (sus
`annotations` con el canal de Shin y `messageContextInfo` vacío; el nodo
biz se lo pasa el kit porque el relay oficial no lo añade solo como el del
fork) para aislar la única diferencia de campos que quedaba frente al
oficial; si también se congela, la siguiente variable es la versión de WA
(el fork pincha 1033105955 y Shin pide la última). Ojo: aquel prepare genera el `jpegThumbnail` del MP4 con ffmpeg, así
que el servidor necesita ffmpeg en el PATH, como los referentes (en el
laboratorio se añade el estático de `work/.tools/ffmpeg-static`). La
tarjeta tampoco cuelga del mensaje real del usuario:
cita la cotización diseñada de `getVerifiedQuoted()` (contacto
«🪸 Shin-MD» desde `status@broadcast`), que es el diseño de respuesta
de esos bots; si se pinta mal en un cliente, se quita de la prueba sin
tocar el comando.

Cómo lo hacen los bots de referencia (leído, sin ejecutar nada suyo; todos
corren sobre forks de Baileys —`nakano`, `@itsliaaa`, `elaina`, `shiroko`…—,
así que ninguna pieza suya se importa: las ideas se reimplementaron con el
oficial 7.3.1 y el `menu-kit` propio):

| bot | cabecera | botones / hoja | audio | veredicto para Shin-MD |
|---|---|---|---|---|
| Itsuki / Hoshino | estilos por `case` en un archivo enorme; los de vídeo suben el clip con `prepareWAMessageMedia({video, gifPlayback:true})` y lo meten en `header.videoMessage` (con fallback a imagen si no hay clip); un estilo aparte es **Foto Live** de verdad: imagen con `pairedMediaType=5` + vídeo hijo `6` asociado | `bottom_sheet` + oferta, carruseles, y en varias variantes la tarjeta va envuelta en `viewOnceMessage` | sistema de audio de menú propio, con nota de voz tras la tarjeta en varias variantes | **adoptada la idea**; su `viewOnceMessage` se probó también en el modo `gif` de referencia, porque sin envoltorio la cabecera se quedaba en un frame en Android — en iPhone queda por validar antes de llevarlo al menú principal |
| HSIN | miniatura pequeña (300×300 con sharp) como cabecera vía el builder `ButtonV2` de su fork | `single_select` crudo con secciones de 10 filas (el fork lo pinta a su manera) + botón rápido; «ver todo» y categoría salen como texto paginado | — | la miniatura ligera ya la cubre el kit; el resto no aporta nada sobre lo que hay |
| Anya | 4 estilos elegibles por el dueño (`setmenu` en base): imagen subida como cabecera con miniatura 300×200, imagen+caption clásico, preview de enlace con cotización falsa de tipo orden, y uno con una ubicación como cabecera | del interactivo con lista al `buttonsMessage` **crudo** del estilo 4 (con el oficial 7.3.1 eso es error 400) | nota de voz `menu.aac` (`ptt`) después del menú, con cooldown | rechazados el `buttonsMessage` crudo y las cotizaciones falsas de ubicación/orden (cosméticas y frágiles); el audio tras la tarjeta ya existe aquí con `notaDeVoz` |

En vivo hay que mirarlo en cada teléfono antes de promover nada: que el
protobuf sea válido (lo comprueban `test/menu-video-cabecera.test.js` y
`test/menu-fotolive.test.js`) no garantiza que cada cliente pinte la
cabecera animada. Si una variante no se pinta en un cliente, se queda como
prueba y el menú principal no se ha movido.


---

## 4. Si un menú no aparece

1. Mirar el registro. Si el mensaje tiene una forma que algún cliente descarta,
   queda una línea:
   `[menu] este mensaje no se verá igual en todos los teléfonos — …`
2. Esa línea dice el tipo de mensaje y los problemas. Los códigos están en
   `reglas-render.js`: `mezcla`, `single_select`, `plantilla`, `buttons_crudo`,
   `demasiadas_rapidas`, `demasiadas_acciones`, `filas`, `lista_vacia`,
   `carrusel_mac`, `copia_en_grupo`.
3. Con eso se sabe si el problema es nuestro (una forma mal armada) o del
   cliente (un tipo que ese teléfono no pinta).

Para comprobarlo sin enviar nada:

```bash
node --test test/reglas-render.test.js test/estilos-menu.test.js
```

### El nodo que va al lado (y que no se ve)

Una lista o una tarjeta no basta con que estén bien armadas por dentro: viajan
con un nodo `<biz>` pegado al lado, y desde el cambio de protocolo del
17-dic-2026 el receptor **tira el mensaje si falta**. Ni error, ni aviso: el
texto de alrededor llega y el botón no. Es el fallo más silencioso que hay.

Esto se rompió de verdad en la 4.1.0: la lista del menú se manda con
`relayMessage`, que **no** añade el nodo solo (el que lo añade es `sendMessage`,
y el menú no puede usarlo porque necesita su propio `messageSecret`). El
protobuf estaba perfecto y el desplegable no salía.

La regla, entonces:

- todo lo que se mande con `relayMessage` y lleve lista, tarjeta, evento o
  encuesta pasa `additionalNodes: nodosDeContenido(jid, armado.message)`
  (de `src/lib/wa-nodes.js`), que elige la forma mirando el contenido;
- nunca se escribe un `<biz>` a mano en otro sitio: dos `<biz>` en la misma
  stanza se aceptan y no se pintan;
- lo que no es interactivo (texto, audio, imagen) devuelve `[]` y no cambia.

Para comprobarlo:

```bash
node --test test/menu-lista.test.js
```

---

## 5. Añadir un estilo nuevo

El registro está en `src/lib/menu-kit/estilos.js`. Un estilo nuevo son tres
cosas:

1. **una entrada** en `ESTILOS`, con número, clave, nombre, descripción y en qué
   clientes se pinta;
2. **su forma de armado** en `enviar-menu.js` (o su propio módulo al lado, como
   `menu-lista.js`);
3. **su prueba**, que compruebe que el payload pasa por `revisarMensaje()` sin
   avisos en los clientes donde dice que se pinta.

Lo que **no** hace falta tocar: el comando `.menu`, el guardado en la base ni
el router. Los estilos se eligen por número, así que un estilo nuevo es
`.menu 3` en cuanto su entrada existe.

Candidatos anotados, con lo que falta para cada uno:

| estilo | qué se vería | qué falta |
|---|---|---|
| `carrusel` | tarjetas deslizables por categoría | armar las tarjetas y un respaldo en texto para Mac |
| `tarjeta` | una tarjeta con oferta y enlace al canal | avisar de que Web no muestra la oferta como tarjeta |
| `formulario` | formulario de dos o tres pasos | montar `form` y leer las respuestas con `getInteractiveResponse` |

---

## 6. Lo que no se toca

- **`gifted-btns` no se instala.** Está ofuscado, usa `eval` y se autocomprueba:
  es exactamente la forma de un paquete que hace algo que no quieres.
- **No mandar dos nodos `biz`.** Un stanza con dos se acepta y no se pinta.
  `src/lib/wa-nodes.js` se asegura de que haya uno solo.
- **No volver a `templateMessage`** para compatibilidad: no se pinta en ningún
  cliente desde diciembre.
