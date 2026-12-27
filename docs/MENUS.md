# Los menús: qué se pinta, dónde, y cómo se cambia

Un menú de WhatsApp no se ve igual en todos los teléfonos, y cuando un cliente
no sabe dibujar un mensaje **no avisa**: el mensaje simplemente no aparece.
Esta página es la referencia para no volver a caer en eso.

---

## 1. Lo que hay hoy

| número | nombre | cómo se ve | se pinta en |
|---|---|---|---|
| **1** | Menú de doble hoja | una sola burbuja: portada, etiqueta de la oferta, el texto del menú y **todas las categorías dentro**. WhatsApp enseña una en el hilo y el resto en la hoja que sube desde abajo; al tocar una categoría se abre su **segunda hoja nativa** con los comandos listos para pulsar, sin mandar otro mensaje | Android sí · Web pide abrir el teléfono · iPhone y Mac no |
| **2** | Menú de botones | el menú completo con hasta tres botones de respuesta. Sin desplegable: los comandos van escritos en el texto | Web, Android, iPhone y Mac |

El **1** es el que viene puesto. Se cambia con el comando del dueño:

```
.menu 1        deja el menú de doble hoja (una sola burbuja)
.menu 2        deja los botones clásicos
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
un `listMessage` es siempre un mensaje aparte. El estilo **1** escogió una sola
burbuja (es lo que se veía en las capturas del bot de antes); el **2** deja los
botones, que se pintan en todos. Si algún día hace falta, el respaldo automático
del estilo 1 vuelve a mandar el texto y la lista aparte cuando la tarjeta no
sale.

### La doble hoja, y por qué se rompió una vez

El estilo 1 manda **todo dentro de la tarjeta** (`todoEnTarjeta: true` en
`enviarMenu`) y deja que `paramsHoja` escriba el `bottom_sheet`. Con
`in_thread_buttons_limit: 1`, WhatsApp enseña una entrada en el hilo y abre las
demás en la hoja. Como cada entrada es un `single_select`, tocarla abre su
propia hoja con los comandos: eso es la doble hoja.

En la 4.0.0 se hacía así, y dejó de funcionar. **La culpa no era de la hoja**:
esa tarjeta llevaba en el mismo mensaje un enlace (`cta_url`), una respuesta
rápida (`quick_reply`) y los selectores, que es justo lo que hace que WhatsApp
Web descarte el mensaje entero. Ahora van **sólo selectores**; los extras (todos
los comandos, perfil, ping) viajan en su propia hoja «📌 Más opciones».

Límites que sí son duros:

- **diez filas por hoja**: se mandan nueve comandos y, si la categoría tiene
  más, una fila «📜 Ver los N» que abre la categoría entera en su mensaje;
- el nombre de cada entrada y el título de cada fila van recortados, porque Meta
  corta por caracteres y no por palabras.

---

## 3. Cómo se arma un menú

`src/lib/menu-kit/enviar-menu.js` separa las dos cosas antes de enviar:

- la **tarjeta** se queda con un solo tipo de botón (rápidas o acciones);
- el **selector** y los botones que no caben bajan a una **lista aparte**, que se
  manda justo debajo;
- una lista nunca pasa de 10 filas entre todas sus secciones (tope de Meta).

El resultado es el flujo de siempre: menú completo arriba, desplegable debajo,
y al elegir una categoría, su hoja con los comandos.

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
