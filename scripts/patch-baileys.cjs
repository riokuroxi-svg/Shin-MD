/**
 * Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
 * Copyright (C) 2026 riokuroxi-svg
 * SPDX-License-Identifier: AGPL-3.0-only
 * Parte de Shin-MD. Mantener este header es obligatorio por AGPL.
 */
// Hook de instalación (postinstall): aplica a @whiskeysockets/baileys los
// arreglos que la librería todavía no tiene publicados.
//
// ── POR QUÉ ─────────────────────────────────────────────────────────────────
// Cada parche resuelve un fallo real, con su issue/PR de origen. Ninguno es
// cosmético: sin ellos el bot no vincula (o vincula algo y falla), se cae
// cada 50 minutos o deja de descargar multimedia.
//
//   1. companion_reg_refresh sin manejar (issue #2737, PR #2765)
//      El QR caduca, el servidor pide rotar la adv secret y nadie contesta.
//      El teléfono dice "No se pudo vincular el dispositivo".
//   2. link_code_companion_reg sin filtro de stage (PR #2602, #2872)
//      Llega una notificación sin claves; parsearla lanza "Invalid buffer"
//      y mata la vinculación por CÓDIGO.
//   3. nonce del pairing code en ASCII '0' en vez de un byte nulo (#2872)
//      El teléfono compara el nonce y rechaza el código.
//   4. reconexión con creds.me puesto pero sin registrar (#2872)
//      requestPairingCode() deja creds.me listo; al reconectar se elige el
//      nodo de LOGIN en vez del de REGISTRO y la vinculación nunca cierra.
//   5. <status> de primer nivel sin ack (issue #2858, PR #2883/#2866)
//      El servidor cierra el stream con <ack class="status"/> a los ~50 min.
//      Síntoma: "Stream Errored (ack)" en bucle, y el mismo estado vuelve.
//   6. reenvío de multimedia con URL caducada (issue #2767, PR #2834/#2835)
//      El error es un Boom y el código HTTP está en output.statusCode, no en
//      status: la comprobación nunca acertaba y no se pedía el reenvío.
//   7. un AsyncLocalStorage por socket (issue #2806, PR #2722)
//      Node lo engancha en una lista global con referencia fuerte y nadie
//      llama a disable(): cada reconexión deja memoria atrapada.
//
// ── CÓMO ────────────────────────────────────────────────────────────────────
// Se aplica sobre node_modules/baileys DESPUÉS del npm install. Es
// IDEMPOTENTE: si un parche ya está, no lo repite.
//
// ── LOS PARCHES SE RETIRAN SOLOS ────────────────────────────────────────────
// Un parche que la librería ya publicó es peor que ningún parche: se aplica
// sobre un ancla que ya no existe (o, si existe, duplica el arreglo) y nadie
// se entera hasta que falla en producción. Por eso cada parche del catálogo
// declara en qué versión se comprobó que upstream lo trae (`presenteEn`), y
// el script deja de aplicarlo en cuanto la instalada llega a esa versión.
//
// Antes de añadir un parche: mirar la última versión publicada y el CHANGELOG.
// Si ya está arreglado, se sube la versión. Parchear sin haber mirado es el
// error que este catálogo existe para impedir.
//
// `node scripts/patch-baileys.cjs` imprime el estado de los nueve parches
// (aplicado / hace falta / lo trae la librería) incluso cuando no hay nada
// que escribir.
//
// ── ES TODO O NADA ──────────────────────────────────────────────────────────
// Aplicar siete parches y dejar el octavo a medias sería peor que no aplicar
// ninguno (la cifra da igual: vale para cualquier subconjunto): una sesión con la mitad de los arreglos se ve sana y falla de
// formas raras. Por eso el script trabaja en tres fases:
//
//   1. PLANIFICAR  — los parches necesarios se aplican sobre una copia EN MEMORIA
//                    de los archivos. Aquí no se escribe nada en disco.
//   2. VALIDAR     — si algún ancla falta o está repetida, se aborta con los
//                    archivos intactos. El contenido resultante se parsea con
//                    `node --check` (también en memoria, vía temporal) y, si
//                    hay un error de sintaxis, tampoco se escribe nada.
//   3. CONFIRMAR   — recién aquí se escribe: cada archivo va a un temporal y
//                    se renombra (rename atómico), así un corte de luz no
//                    deja un archivo truncado. Se guardan los originales.
//
// Si la prueba de humo posterior falla, se RESTAURAN los originales: el
// resultado siempre es "todos los necesarios o ninguno". Si el proceso muere en medio del
// paso 3, la siguiente ejecución vuelve a planificar desde cero y converge
// (cada parche es independiente e idempotente).
//
// Uso: node scripts/patch-baileys.cjs          (lo invoca "npm install")
//      node scripts/patch-baileys.cjs --check  solo comprueba, no escribe
//      node scripts/patch-baileys.cjs --lib <ruta>/baileys/lib
//                                              trabaja sobre otra copia
'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ok = (m) => console.log(`[patch-baileys] ✅ ${m}`);
const info = (m) => console.log(`[patch-baileys] ·  ${m}`);
function fail(m) {
  console.error(`[patch-baileys] ❌ ${m}`);
  console.error('[patch-baileys] El bot NO podrá vincular nuevos dispositivos hasta resolver esto.');
  process.exit(1);
}

const LIB_POR_DEFECTO = path.join(__dirname, '..', 'node_modules', 'baileys', 'lib');
const os = require('os');

/** Un error de parcheo: quien llama decide si aborta el proceso o no. */
class ErrorDeParche extends Error {}

/**
 * Almacén virtual: los archivos se leen una vez y todos los cambios viven en
 * memoria hasta `confirmar()`. Es lo que hace que el proceso sea atómico.
 *
 * @param {string} dirLib  ruta a node_modules/baileys/lib
 */
function crearAlmacen(dirLib) {
  const FILES = {
    utils: path.join(dirLib, 'Utils', 'companion-reg-client-utils.js'),
    socket: path.join(dirLib, 'Socket', 'socket.js'),
    recv: path.join(dirLib, 'Socket', 'messages-recv.js'),
    messages: path.join(dirLib, 'Utils', 'messages.js'),
    auth: path.join(dirLib, 'Utils', 'auth-utils.js'),
    send: path.join(dirLib, 'Socket', 'messages-send.js'),
  };

  for (const ruta of Object.values(FILES)) {
    if (!fs.existsSync(ruta)) {
      throw new ErrorDeParche(`no existe ${ruta}. ¿Se ejecutó "npm install" completo?`);
    }
  }

  /** ruta → { original, actual } */
  const archivos = new Map();
  const cargar = (ruta) => {
    if (!archivos.has(ruta)) {
      archivos.set(ruta, { original: fs.readFileSync(ruta, 'utf8'), actual: null });
    }
    return archivos.get(ruta);
  };
  const actualDe = (ruta) => {
    const f = cargar(ruta);
    return f.actual === null ? f.original : f.actual;
  };

  return {
    FILES,
    dirLib,

    leer: (ruta) => actualDe(ruta),

    tiene: (ruta, marca) => actualDe(ruta).includes(marca),

    /** Escribe en MEMORIA. No toca el disco. */
    escribir(ruta, texto) {
      const f = cargar(ruta);
      f.actual = texto;
    },

    /** Archivos cuyo contenido cambió, con su texto final. */
    modificados() {
      return [...archivos.entries()]
        .filter(([, f]) => f.actual !== null && f.actual !== f.original)
        .map(([ruta, f]) => ({ ruta, original: f.original, final: f.actual }));
    },

    /**
     * Escribe de verdad. Cada archivo va a un temporal y se renombra: si el
     * proceso muere a mitad, ningún archivo queda truncado (o está el viejo
     * o está el nuevo).
     */
    confirmar() {
      for (const { ruta, final } of this.modificados()) {
        const temporal = `${ruta}.shin-patch-${process.pid}`;
        fs.writeFileSync(temporal, final, 'utf8');
        fs.renameSync(temporal, ruta);
      }
    },

    /** Devuelve todo a como estaba antes de `confirmar()`. */
    revertir() {
      let devueltos = 0;
      for (const { ruta, original } of this.modificados()) {
        const temporal = `${ruta}.shin-revert-${process.pid}`;
        try {
          fs.writeFileSync(temporal, original, 'utf8');
          fs.renameSync(temporal, ruta);
          devueltos++;
        } catch {
          try { fs.unlinkSync(temporal); } catch { /* nada que limpiar */ }
        }
      }
      return devueltos;
    },
  };
}

// El almacén activo. Se rellena con abrirAlmacen() antes de parchear.
let ALMACEN = null;
let FILES = null;

function abrirAlmacen(dirLib) {
  ALMACEN = crearAlmacen(dirLib);
  FILES = ALMACEN.FILES;
  return ALMACEN;
}

const leer = (f) => ALMACEN.leer(f);
const tiene = (f, marcador) => ALMACEN.tiene(f, marcador);

/**
 * Reemplaza exactamente UNA ocurrencia EN MEMORIA. Si el ancla no está, o
 * está repetida, el parche no se puede aplicar con garantías: se lanza
 * ErrorDeParche y el proceso entero se aborta sin haber escrito nada.
 *
 * @param {string} file
 * @param {string} find
 * @param {string} replace
 * @param {string} label
 */
function replaceOnce(file, find, replace, label) {
  const texto = leer(file);
  const veces = texto.split(find).length - 1;
  if (veces === 0) throw new ErrorDeParche(`ancla no encontrada en ${path.basename(file)}: ${label}. La versión de Baileys cambió; hay que actualizar este script.`);
  if (veces > 1) throw new ErrorDeParche(`ancla ambigua (${veces}x) en ${path.basename(file)}: ${label}. La versión de Baileys cambió; hay que actualizar este script.`);
  ALMACEN.escribir(file, texto.replace(find, replace));
  return file;
}

/** Aplica un parche solo si su marca no está ya; comprueba el resultado. */
function parchear(titulo, archivo, marcador, aplicar) {
  if (tiene(archivo, marcador)) {
    info(`${titulo}: ya aplicado`);
    return false;
  }
  aplicar();
  if (!tiene(archivo, marcador)) throw new ErrorDeParche(`${titulo}: el parche no dejó su marca en ${path.basename(archivo)}`);
  ok(`${titulo}`);
  return true;
}

// ═══════════════════════════════════════════════════════════════════════════
// 1 y 2. Vinculación: QR que caduca y código que no llega
// ═══════════════════════════════════════════════════════════════════════════
const MARCA_RENDERER = 'handleCompanionRegRefresh';

function parchearRenderer() {
  if (tiene(FILES.utils, MARCA_RENDERER)) {
    info('1. renderer del QR y rotación de la adv secret: ya aplicado');
    return;
  }
  const extra = `
// ── Parche (scripts/patch-baileys.cjs, PR #2765) ──────────────────────────
// Renderiza el pool de refs de vinculación por QR. "next" consume el
// siguiente ref; "refresh" re-renderiza el ref que YA está en pantalla sin
// consumir refs: el ref no expiró, solo cambió la secret que el QR publica.
export const makePairingQRRenderer = (refs, render) => {
    let index = 0;
    let current;
    return {
        next() {
            const ref = refs[index];
            if (ref === undefined) {
                return false;
            }
            index += 1;
            current = ref;
            render(ref);
            return true;
        },
        refresh() {
            if (current === undefined) {
                return false;
            }
            render(current);
            return true;
        }
    };
};

// Los dos hijos que el parser de WA Web acepta en esta notificación.
const COMPANION_REG_REFRESH_CHILDREN = ['companion_reg_refresh', 'pair-device-rotate-qr'];

// El servidor retira la material de registro de un companion aún no
// vinculado: se rota la adv secret (misma construcción que initAuthCreds y
// WA Web: 32 bytes CSPRNG en base64) y se re-renderiza el QR en pantalla.
// Una sesión ya registrada (creds.me) NUNCA se rota: rompería el flujo.
export const handleCompanionRegRefresh = (node, { creds, emitCredsUpdate, refreshQR, logger }) => {
    if (!COMPANION_REG_REFRESH_CHILDREN.some((tag) => getBinaryNodeChild(node, tag))) {
        logger.warn({ node }, 'companion_reg_refresh carries neither expected child; ignoring');
        return 'ignored_malformed';
    }
    if (creds.me) {
        logger.debug({ id: node.attrs.id }, 'companion_reg_refresh on a registered session; keeping the adv secret');
        return 'ignored_registered';
    }
    creds.advSecretKey = randomBytes(32).toString('base64');
    emitCredsUpdate({ advSecretKey: creds.advSecretKey });
    logger.info({ id: node.attrs.id }, 'rotated the adv secret the server asked to retire; re-rendering the pairing QR');
    refreshQR();
    return 'rotated';
};
`;
  let texto = leer(FILES.utils);
  if (!/import\s*\{[^}]*\brandomBytes\b[^}]*\}\s*from\s*['"]crypto['"]/.test(texto)) {
    texto = `import { randomBytes } from 'crypto';\n` + texto;
  }
  if (!/import\s*\{[^}]*\bgetBinaryNodeChild\b[^}]*\}/.test(texto)) {
    texto = `import { getBinaryNodeChild } from '../WABinary/index.js';\n` + texto;
  }
  ALMACEN.escribir(FILES.utils, texto.trimEnd() + '\n' + extra);
  if (!tiene(FILES.utils, MARCA_RENDERER)) throw new ErrorDeParche('1. no se pudo añadir el renderer del QR');
  ok('1. renderer del QR y rotación de la adv secret');
}

function parchearSocketQR() {
  parchear('2a. import del renderer y del handler', FILES.socket, 'makePairingQRRenderer', () => {
    replaceOnce(
      FILES.socket,
      'getNextPreKeysNode, makeEventBuffer, makeNoiseHandler, promiseTimeout',
      'getNextPreKeysNode, handleCompanionRegRefresh, makeEventBuffer, makeNoiseHandler, makePairingQRRenderer, promiseTimeout',
      'imports'
    );
  });

  parchear('2b. QR re-renderizable', FILES.socket, 'refreshPairingQR = () => renderer.refresh();', () => {
    replaceOnce(
      FILES.socket,
      `    // QR gen
    ws.on('CB:iq,type:set,pair-device', async (stanza) => {`,
      `    // Re-renderiza el QR que está en pantalla. Solo se asigna mientras un
    // flujo de vinculación por QR está vivo en esta conexión.
    let refreshPairingQR;
    // QR gen
    ws.on('CB:iq,type:set,pair-device', async (stanza) => {`,
      'declaración de refreshPairingQR'
    );
    replaceOnce(
      FILES.socket,
      `        const advB64 = creds.advSecretKey;
        let qrMs = qrTimeout || 60000; // time to let a QR live
        const genPairQR = () => {
            if (!ws.isOpen) {
                return;
            }
            const refNode = refNodes.shift();
            if (!refNode) {
                void end(new Boom('QR refs attempts ended', { statusCode: DisconnectReason.timedOut }));
                return;
            }
            const ref = refNode.content.toString('utf-8');
            const qr = buildPairingQRData(ref, noiseKeyB64, identityKeyB64, advB64, browser);
            ev.emit('connection.update', { qr });
            qrTimer = setTimeout(genPairQR, qrMs);
            qrMs = qrTimeout || 20000; // shorter subsequent qrs
        };
        genPairQR();`,
      `        let qrMs = qrTimeout || 60000; // time to let a QR live
        // creds.advSecretKey se lee POR RENDER (no se captura una vez): un
        // companion_reg_refresh la rota en medio del flujo y todo QR emitido
        // después debe publicar el valor nuevo.
        const renderer = makePairingQRRenderer(
            refNodes.map((refNode) => refNode.content.toString('utf-8')),
            (ref) => {
                const qr = buildPairingQRData(ref, noiseKeyB64, identityKeyB64, creds.advSecretKey, browser);
                ev.emit('connection.update', { qr });
                clearTimeout(qrTimer);
                qrTimer = setTimeout(genPairQR, qrMs);
                qrMs = qrTimeout || 20000; // shorter subsequent qrs
            }
        );
        const genPairQR = () => {
            if (!ws.isOpen) {
                return;
            }
            if (!renderer.next()) {
                void end(new Boom('QR refs attempts ended', { statusCode: DisconnectReason.timedOut }));
            }
        };
        refreshPairingQR = () => renderer.refresh();
        genPairQR();`,
      'renderer del QR'
    );
  });

  parchear('2c. handler de companion_reg_refresh', FILES.socket, 'CB:notification,type:companion_reg_refresh', () => {
    replaceOnce(
      FILES.socket,
      `    // device paired for the first time`,
      `    // El servidor retiró la material de registro (el QR caducó): se rota
    // la adv secret y se re-renderiza el QR sin gastar otro ref del pool.
    ws.on('CB:notification,type:companion_reg_refresh', (node) => {
        try {
            handleCompanionRegRefresh(node, {
                creds: authState.creds,
                emitCredsUpdate: (update) => ev.emit('creds.update', update),
                refreshQR: () => refreshPairingQR?.(),
                logger
            });
        }
        catch (error) {
            logger.warn({ error }, 'failed to handle companion_reg_refresh');
        }
    });
    // device paired for the first time`,
      'handler companion_reg_refresh'
    );
  });
}

function parchearStageGuard() {
  parchear('3. filtro de stage en link_code_companion_reg', FILES.recv, "attrs?.stage !== 'primary_hello'", () => {
    replaceOnce(
      FILES.recv,
      `            case 'link_code_companion_reg':
                const linkCodeCompanionReg = getBinaryNodeChild(node, 'link_code_companion_reg');
                const ref = toRequiredBuffer(getBinaryNodeChildBuffer(linkCodeCompanionReg, 'link_code_pairing_ref'));`,
      `            case 'link_code_companion_reg':
                const linkCodeCompanionReg = getBinaryNodeChild(node, 'link_code_companion_reg');
                // El servidor manda dos: una al conectar (solo el ref) y otra
                // cuando el teléfono escribe el código (con las claves). Solo
                // la segunda sirve; parsear la primera lanza "Invalid buffer".
                if (linkCodeCompanionReg?.attrs?.stage !== 'primary_hello')
                    break;
                const ref = toRequiredBuffer(getBinaryNodeChildBuffer(linkCodeCompanionReg, 'link_code_pairing_ref'));`,
      'stage guard del código de vinculación'
    );
  });
}

// ═══════════════════════════════════════════════════════════════════════════
// 3 y 4. Código de vinculación: nonce y nodo de registro
// ═══════════════════════════════════════════════════════════════════════════
function parchearNonce() {
  parchear('4. nonce del pairing code en byte nulo', FILES.socket, 'content: Buffer.alloc(1)', () => {
    replaceOnce(
      FILES.socket,
      `                        {
                            tag: 'link_code_pairing_nonce',
                            attrs: {},
                            content: '0'
                        }`,
      `                        {
                            tag: 'link_code_pairing_nonce',
                            attrs: {},
                            // WA Web manda Uint8Array(1) = [0x00]. Con el
                            // carácter '0' (0x30) el teléfono rechaza el
                            // código y no hay mensaje de error que lo diga.
                            content: Buffer.alloc(1)
                        }`,
      'nonce del pairing code'
    );
  });
}

function parchearRegistro() {
  parchear('5. reconexión: registro en vez de login', FILES.socket, 'if (!creds.me || !creds.registered)', () => {
    replaceOnce(
      FILES.socket,
      `        if (!creds.me) {`,
      `        // requestPairingCode() deja creds.me puesto antes de que el
        // dispositivo exista: si solo se mira creds.me, la reconexión manda
        // el nodo de LOGIN y la vinculación por código nunca termina.
        if (!creds.me || !creds.registered) {`,
      'nodo de registro'
    );
  });
}

// ═══════════════════════════════════════════════════════════════════════════
// 5. <status> sin ack → stream cerrado cada 50 minutos
// ═══════════════════════════════════════════════════════════════════════════
function parchearAckStatus() {
  parchear('6. ack de los estados (<status>)', FILES.recv, "ws.on('CB:status'", () => {
    replaceOnce(
      FILES.recv,
      `    ws.on('CB:notification', async (node) => {
        await processNode('notification', node, 'handling notification', handleNotification);
    });`,
      `    ws.on('CB:notification', async (node) => {
        await processNode('notification', node, 'handling notification', handleNotification);
    });
    // Algunas cuentas reciben los estados como <status> de primer nivel en
    // vez de <message from="status@broadcast">. No hay nada que decodificar,
    // pero SÍ hay que ackearlo: si no, ~50 minutos después el servidor cierra
    // el stream con <ack class="status"/> y vuelve a mandar el mismo estado
    // tras reconectar (issue #2858). sendMessageAck ya usa el tag del nodo
    // como class, que es justo lo que espera el servidor.
    ws.on('CB:status', (node) => {
        sendMessageAck(node).catch((error) => {
            try { onUnexpectedError(error, 'acking status'); }
            catch { /* el logger del socket puede no existir todavía */ }
        });
    });`,
      'ack de <status>'
    );
  });
}

// ═══════════════════════════════════════════════════════════════════════════
// 6. Multimedia caducada: pedir el reenvío
// ═══════════════════════════════════════════════════════════════════════════
// Se parte en dos porque la librería arregló una mitad y no la otra: si van
// juntas, el parche no se puede retirar por partes y acaba estorbando.
function parchearReenvioStatus() {
  parchear('7a. reenvío de multimedia: el código HTTP del Boom', FILES.messages, 'const estadoHttp', () => {
    replaceOnce(
      FILES.messages,
      `        if (ctx &&
            typeof error?.status === 'number' && // treat errors with status as HTTP failures requiring reupload
            REUPLOAD_REQUIRED_STATUS.includes(error.status)) {`,
      `        // El fallo llega como Boom: el código HTTP está en output.statusCode,
        // no en status. Comprobando "status" la condición nunca se cumplía y
        // la URL caducada se quedaba sin pedir reenvío (issue #2767).
        const estadoHttp = error?.output?.statusCode ?? error?.status;
        if (ctx &&
            typeof estadoHttp === 'number' &&
            REUPLOAD_REQUIRED_STATUS.includes(estadoHttp)) {`,
      'condición de reenvío'
    );
  });
}

function parchearReenvio403() {
  parchear('7b. reenvío de multimedia: incluir el 403', FILES.messages, '[410, 404, 403]', () => {
    replaceOnce(
      FILES.messages,
      `const REUPLOAD_REQUIRED_STATUS = [410, 404];`,
      `// 403 añadido: el CDN también responde 403 cuando la URL ya no sirve.
// La librería sigue pidiendo reenvío solo con 410 y 404.
const REUPLOAD_REQUIRED_STATUS = [410, 404, 403];`,
      'estados que piden reenvío'
    );
  });
}

// ═══════════════════════════════════════════════════════════════════════════
// 7. Fuga de memoria: un AsyncLocalStorage por socket
// ═══════════════════════════════════════════════════════════════════════════
function parchearTxStorage() {
  if (tiene(FILES.auth, 'txStorageCompartido')) {
    info('8. AsyncLocalStorage compartido: ya aplicado');
    return;
  }

  // Primero las lecturas (con el archivo todavía prístino) y después la
  // cabecera: así el conteo no se contamina con las líneas que añade el
  // propio parche.
  let texto = leer(FILES.auth);
  const lecturas = texto.split('txStorage.getStore()').length - 1;
  if (lecturas !== 4) throw new ErrorDeParche(`8. se esperaban 4 lecturas de txStorage.getStore() y hay ${lecturas}; la versión de Baileys cambió.`);

  texto = texto
    .replaceAll('txStorage.getStore()', 'contexto()')
    .replace('await txStorage.run(ctx, work)', 'await txStorage.run(conContexto(ctx), work)');

  const cabecera = `export const addTransactionCapability = (state, logger, { maxCommitRetries, delayBetweenTriesMs }) => {
    const txStorage = new AsyncLocalStorage();`;
  const reemplazo = `// Un solo AsyncLocalStorage por proceso (issue #2806). Node lo engancha en
// una lista global con referencia fuerte en cuanto se usa run() y nada llama
// a disable(): con una instancia por socket, cada reconexión deja memoria
// atrapada. El valor va indexado por token para que dos almacenes no se vean
// el contexto de transacción del otro.
const txStorageCompartido = new AsyncLocalStorage();

export const addTransactionCapability = (state, logger, { maxCommitRetries, delayBetweenTriesMs }) => {
    const txStorage = txStorageCompartido;
    const txStoreToken = Symbol('signalTxStore');
    /** Contexto de ESTE almacén, aunque otro almacén abra su transacción dentro. */
    const contexto = () => txStorage.getStore()?.get(txStoreToken);
    /** Mapa nuevo que conserva los contextos externos y añade el propio. */
    const conContexto = (ctx) => {
        const mapa = new Map(txStorage.getStore() || []);
        mapa.set(txStoreToken, ctx);
        return mapa;
    };`;

  const veces = texto.split(cabecera).length - 1;
  if (veces !== 1) throw new ErrorDeParche(`8. cabecera de addTransactionCapability encontrada ${veces} veces; la versión de Baileys cambió.`);
  texto = texto.replace(cabecera, reemplazo);
  ALMACEN.escribir(FILES.auth, texto);

  if (!tiene(FILES.auth, 'txStorageCompartido')) throw new ErrorDeParche('8. el parche no dejó su marca en auth-utils.js');
  ok('8. AsyncLocalStorage compartido');
}


// ═══════════════════════════════════════════════════════════════════════════
// 9. Cifrado único en reenvíos (WhiskeySockets/Baileys #2898)
// ═══════════════════════════════════════════════════════════════════════════
const MARCA_REENVIO = '// SHIN_RETRY_SINGLE_ENCRYPTION';

function parchearReenvio() {
  if (tiene(FILES.send, MARCA_REENVIO)) {
    info('9. cifrado único en reenvíos: ya aplicado');
    return;
  }

  // El fan-out normal añade el dispositivo al paquete de cifrado; el bloque
  // de retry YA lo cifra por su lado (isRetryResend). Con las dos rutas,
  // un reenvío se cifra dos veces al mismo dispositivo y se pierde.
  const fanout = `            const { user, device } = jidDecode(participant.jid);
            devices.push({
                user,
                device,
                jid: participant.jid
            });`;
  const fanoutParcheado = `            // SHIN_RETRY_SINGLE_ENCRYPTION: el bloque de retry cifra al dispositivo.
            // No añadirlo también al fan-out normal.`;
  const anclaReintento = `            if (isRetryResend) {
                const isParticipantLid = isLidUser(participant.jid);`;
  const reintentoParcheado = `            if (isRetryResend) {
                await assertSessions([participant.jid]);
                const isParticipantLid = isLidUser(participant.jid);`;

  replaceOnce(FILES.send, fanout, fanoutParcheado, '9. fan-out de dispositivos');
  replaceOnce(FILES.send, anclaReintento, reintentoParcheado, '9. assertSessions en el retry');

  if (!tiene(FILES.send, MARCA_REENVIO)) throw new ErrorDeParche('9. el parche no dejó su marca en messages-send.js');
  ok('9. cifrado único en reenvíos');
}

// ═══════════════════════════════════════════════════════════════════════════
// VALIDACIÓN Y EJECUCIÓN
// ═══════════════════════════════════════════════════════════════════════════

/** Opciones de línea de comandos. */
function leerArgumentos(argv = process.argv.slice(2)) {
  const opciones = { soloComprobar: argv.includes('--check'), lib: null };
  const i = argv.indexOf('--lib');
  if (i !== -1 && argv[i + 1]) opciones.lib = path.resolve(argv[i + 1]);
  else if (process.env.SHIN_BAILEYS_LIB) opciones.lib = path.resolve(process.env.SHIN_BAILEYS_LIB);
  return opciones;
}

/**
 * ── EL CATÁLOGO ─────────────────────────────────────────────────────────────
 * Cada parche se declara con TRES cosas y el script decide solo qué hacer:
 *
 *   presenteEn  versión de Baileys en la que SE COMPROBÓ que upstream ya lo
 *               trae. Si la instalada es >= esa, el parche SE RETIRA y deja
 *               de aplicarse. Esto es lo que evita el error de mantenimiento
 *               que nos costó una tarde: seguir parcheando algo que la
 *               librería ya arregló (y que por tanto parcheamos a ciegas,
 *               contra un ancla que ya no existe).
 *               `null` = todavía no está en ninguna versión publicada.
 *   sonda       texto que debería existir en la librería si el arreglo está.
 *               No decide nada: sirve para avisar si `presenteEn` y el código
 *               no coinciden (p. ej. lo movieron a otro archivo), que es la
 *               señal de que hay que volver a leer la librería.
 *   marca       texto que deja NUESTRO parche. Sirve para no aplicarlo dos
 *               veces y para saber si una instalación vieja lo tiene puesto.
 *
 * REGLA DE MANTENIMIENTO: antes de añadir un parche aquí, mirar la última
 * versión publicada y el CHANGELOG. Si el fallo ya está arreglado, se sube la
 * versión y NO se escribe el parche.
 */
const PARCHES = () => [
  {
    id: '1',
    titulo: 'renderer del QR y rotación de la adv secret',
    presenteEn: '7.3.1',
    sonda: [FILES.socket, 'rotated adv secret on companion_reg_refresh'],
    marca: [FILES.utils, 'handleCompanionRegRefresh'],
    aplicar: () => parchearRenderer(),
  },
  {
    id: '2',
    titulo: 'socket del QR (import y re-render)',
    presenteEn: '7.3.1',
    sonda: [FILES.socket, 'refreshPairingQR'],
    marca: [FILES.socket, 'makePairingQRRenderer'],
    requiere: ['1'],
    aplicar: () => parchearSocketQR(),
  },
  {
    id: '3',
    titulo: 'filtro de stage en link_code_companion_reg',
    presenteEn: '7.3.1',
    sonda: [FILES.recv, "attrs.stage !== 'primary_hello'"],
    marca: [FILES.recv, "attrs?.stage !== 'primary_hello'"],
    aplicar: () => parchearStageGuard(),
  },
  {
    id: '4',
    titulo: 'nonce del pairing code en byte nulo',
    presenteEn: '7.3.1',
    sonda: [FILES.socket, 'content: Buffer.alloc(1)'],
    marca: [FILES.socket, 'content: Buffer.alloc(1)'],
    // Ojo: 7.3.x ya escribe `Buffer.alloc(1)` de fábrica. Esta marca no sirve
    // para saber si el parche está puesto; la retirada la manda `presenteEn`.
    marcaUnica: false,
    aplicar: () => parchearNonce(),
  },
  {
    id: '5',
    titulo: 'reconexión con el nodo de registro',
    presenteEn: '7.3.1',
    sonda: [FILES.socket, 'pendingPairing'],
    marca: [FILES.socket, 'if (!creds.me || !creds.registered)'],
    aplicar: () => parchearRegistro(),
  },
  {
    id: '6',
    titulo: 'ack de los estados (<status>)',
    presenteEn: '7.3.1',
    sonda: [FILES.recv, "['status', handleStatus]"],
    marca: [FILES.recv, "ws.on('CB:status'"],
    // La librería moderna también engancha `CB:status`; la marca no distingue.
    marcaUnica: false,
    aplicar: () => parchearAckStatus(),
  },
  {
    id: '7a',
    titulo: 'reenvío de multimedia: código HTTP del Boom',
    presenteEn: '7.3.1',
    sonda: [FILES.messages, 'error?.output?.statusCode ?? error?.status'],
    marca: [FILES.messages, 'const estadoHttp'],
    aplicar: () => parchearReenvioStatus(),
  },
  {
    id: '7b',
    titulo: 'reenvío de multimedia: incluir el 403',
    presenteEn: null,
    sonda: [FILES.messages, '[410, 404, 403]'],
    marca: [FILES.messages, '[410, 404, 403]'],
    aplicar: () => parchearReenvio403(),
  },
  {
    id: '9',
    titulo: 'cifrado único en reenvíos',
    presenteEn: '7.3.1',
    sonda: [FILES.send, 'WAWebHandleRetryRequest ensures the requester'],
    marca: [FILES.send, '// SHIN_RETRY_SINGLE_ENCRYPTION'],
    aplicar: () => parchearReenvio(),
  },
  {
    id: '8',
    titulo: 'AsyncLocalStorage compartido entre sockets',
    presenteEn: '7.3.1',
    sonda: [FILES.auth, 'sharedTxStorage'],
    marca: [FILES.auth, 'txStorageCompartido'],
    aplicar: () => parchearTxStorage(),
  },
];

/** "7.3.1" → [7,3,1]. Compara solo la parte numérica: aquí no hay prereleases. */
function versionNums(v) {
  const m = String(v || '').match(/(\d+)\.(\d+)\.(\d+)/);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

function compararVersiones(a, b) {
  const x = versionNums(a);
  const y = versionNums(b);
  if (!x || !y) return null;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
}

/** Versión de la librería instalada en el árbol que se está mirando. */
function versionInstalada(dirLib) {
  try {
    const raiz = path.resolve(dirLib, '..');
    return JSON.parse(fs.readFileSync(path.join(raiz, 'package.json'), 'utf8')).version || null;
  } catch {
    return null;
  }
}

/**
 * Estado de cada parche: `librería` (no hace falta), `aplicado`, `pendiente`
 * o `bloqueado` (dependía de otro que ya no hace falta).
 */
function estadoParches(dirLib) {
  const version = versionInstalada(dirLib);
  const retirados = new Set();
  const filas = PARCHES().map((p) => {
    const [archivoSonda, textoSonda] = p.sonda;
    const [archivoMarca, textoMarca] = p.marca;
    const sondaOk = tiene(archivoSonda, textoSonda);
    // Decide SOLO la versión, no el sondeo. Motivo: varios parches nuestros
    // escriben texto que también aparece arriba (p. ej. `Buffer.alloc(1)`), así
    // que un sondeo positivo no distingue "lo trae la librería" de "lo puse yo"
    // y retiraría un parche que sigue haciendo falta. El sondeo se usa para
    // avisar de que hay que releer la librería, no para apagar parches.
    const enLibreria = Boolean(version && p.presenteEn && compararVersiones(version, p.presenteEn) >= 0);
    const fila = { ...p, version, sondaOk, estado: 'pendiente' };

    if (enLibreria) {
      fila.estado = 'librería';
      retirados.add(p.id);
    } else if (p.requiere?.some((d) => retirados.has(d))) {
      fila.estado = 'bloqueado';
    } else if (tiene(archivoMarca, textoMarca)) {
      fila.estado = 'aplicado';
    }
    return fila;
  });
  return { version, filas };
}

function informarEstados({ version, filas }) {
  const ancho = Math.max(...filas.map((f) => f.id.length));
  info(`librería instalada: baileys ${version || '¿?'}`);
  for (const f of filas) {
    const id = f.id.padStart(ancho);
    if (f.estado === 'librería') {
      const aviso = f.sondaOk ? '' : '  ⚠️ el sondeo no lo encuentra: revisar a mano';
      info(`${id}. ${f.titulo}: lo trae la librería desde ${f.presenteEn}${aviso}`);
    } else if (f.estado === 'aplicado') {
      info(`${id}. ${f.titulo}: ya aplicado en esta instalación`);
    } else if (f.estado === 'bloqueado') {
      info(`${id}. ${f.titulo}: no se aplica (dependía de un parche que la librería ya trae)`);
    } else {
      info(`${id}. ${f.titulo}: HACE FALTA`);
    }
  }
  const necesarios = filas.filter((f) => f.estado === 'pendiente').length;
  const retirados = filas.filter((f) => f.estado === 'librería' || f.estado === 'bloqueado').length;
  info(`resumen: ${necesarios} por aplicar, ${retirados} retirados por la librería, ${filas.length} en el catálogo`);
}

/** Qué parches hacen falta de verdad, por su nombre legible. */
function faltantes(dirLib) {
  const { filas } = estadoParches(dirLib);
  return filas.filter((f) => f.estado === 'pendiente').map((f) => `${f.id}. ${f.titulo}`);
}

/**
 * Parsea el contenido que va a quedar en disco, SIN escribirlo: se copia a un
 * temporal con extensión .mjs (el código de Baileys es ESM) y se pasa
 * `node --check`. Si algo no parsea, no se toca la instalación.
 */
function verificarSintaxis(almacen) {
  const pendientes = almacen.modificados();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'shin-baileys-check-'));
  try {
    for (const { ruta, final } of pendientes) {
      const copia = path.join(tmpDir, path.basename(ruta).replace(/\.js$/, '') + '-' + process.pid + '.mjs');
      fs.writeFileSync(copia, final, 'utf8');
      try {
        execFileSync(process.execPath, ['--check', copia], { stdio: 'pipe' });
      } catch (e) {
        throw new ErrorDeParche(`sintaxis inválida tras parchear ${path.basename(ruta)}: ${e.stderr?.toString?.() || e.message}`);
      }
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
  ok(`sintaxis válida en ${pendientes.length} archivo(s) (verificada antes de escribir)`);
}

/**
 * Aplica solo los parches que hacen falta. Los que la librería ya trae no se
 * tocan: retirarlos es el objetivo, no un efecto colateral.
 */
function aplicarTodo(almacen) {
  const { filas } = estadoParches(almacen.dirLib);
  const resumen = { aplicados: [], retirados: [] };
  for (const fila of filas) {
    if (fila.estado === 'librería' || fila.estado === 'bloqueado') {
      resumen.retirados.push(fila.id);
      continue;
    }
    if (fila.estado === 'aplicado') continue;
    fila.aplicar();
    resumen.aplicados.push(fila.id);
  }
  return resumen;
}

/** Pruebas de humo: solo de lo que este script acaba de aplicar. */
async function humo(almacen, aplicados = []) {
  // Escotilla de prueba: permite ejercitar la reversión sin romper la librería.
  if (process.env.SHIN_PATCH_TEST_FALLO_SMOKE === '1') {
    throw new ErrorDeParche('fallo de humo forzado por SHIN_PATCH_TEST_FALLO_SMOKE');
  }

  let utils;
  let auth;
  try {
    utils = await import(path.join('file://', almacen.FILES.utils));
    auth = await import(path.join('file://', almacen.FILES.auth));
  } catch (e) {
    // Un árbol aislado (--lib) puede no tener las dependencias a mano; en la
    // instalación real, en cambio, no poder importar es un fallo de verdad.
    if (almacen.dirLib !== LIB_POR_DEFECTO && /ERR_MODULE_NOT_FOUND|Cannot find package/.test(String(e.message))) {
      info('prueba de humo omitida: el árbol indicado no tiene sus dependencias instaladas');
      return;
    }
    throw new ErrorDeParche(`no se pudo cargar el conector parcheado: ${e.message.split('\n')[0]}`);
  }

  if (typeof utils.makePairingQRRenderer !== 'function' && aplicados.includes('1')) throw new ErrorDeParche('makePairingQRRenderer no exportada');
  if (typeof utils.handleCompanionRegRefresh !== 'function' && aplicados.includes('1')) throw new ErrorDeParche('handleCompanionRegRefresh no exportada');

  if (aplicados.includes('1')) {
    const vistos = [];
    const r = utils.makePairingQRRenderer(['a', 'b'], (ref) => vistos.push(ref));
    if (!r.next() || !r.next() || r.next() !== false) throw new ErrorDeParche('el renderer no respeta el pool de refs');
    if (!r.refresh()) throw new ErrorDeParche('el renderer no puede refrescar');
    if (vistos.join(',') !== 'a,b,b') throw new ErrorDeParche(`orden de renders inesperado: ${vistos.join(',')}`);

    const creds = { advSecretKey: 'vieja' };
    const nodo = { attrs: { id: 'x' }, content: [{ tag: 'companion_reg_refresh', attrs: {} }] };
    const logger = { warn() {}, info() {}, debug() {} };
    let refrescos = 0;
    const base = { emitCredsUpdate: () => {}, refreshQR: () => refrescos++, logger };
    if (utils.handleCompanionRegRefresh(nodo, { ...base, creds }) !== 'rotated') throw new ErrorDeParche('no rotó la adv secret');
    if (creds.advSecretKey === 'vieja' || refrescos !== 1) throw new ErrorDeParche('la rotación no hizo efecto');
    creds.me = { id: 'x@s.whatsapp.net' };
    if (utils.handleCompanionRegRefresh(nodo, { ...base, creds }) !== 'ignored_registered') {
      throw new ErrorDeParche('rotó la adv secret de una sesión ya vinculada');
    }
  }

  if (aplicados.includes('8')) {
  const almacen_ = () => {
    const datos = {};
    return { datos, async get() { return {}; }, async set(obj) { Object.assign(datos, obj); } };
  };
  const A = almacen_();
  const B = almacen_();
  const silencioso = { trace() {}, debug() {}, info() {}, warn() {}, error() {} };
  const storeA = auth.addTransactionCapability(A, silencioso, { maxCommitRetries: 1, delayBetweenTriesMs: 1 });
  const storeB = auth.addTransactionCapability(B, silencioso, { maxCommitRetries: 1, delayBetweenTriesMs: 1 });
  await storeA.transaction(async () => {
    await storeB.transaction(async () => {
      await storeB.set({ 'pre-key': { 9: { id: 9 } } });
    });
  }, 'k');
  if (!B.datos['pre-key'] || A.datos['pre-key']) {
    throw new ErrorDeParche('el AsyncLocalStorage compartido mezcla transacciones entre almacenes');
  }
  }

  ok(`humo: ${aplicados.length ? `comprobados ${aplicados.join(', ')}` : 'la librería carga (no se aplicó ningún parche)'}`);
}

function main() {
  const opciones = leerArgumentos();

  try {
    const dirLib = opciones.lib || LIB_POR_DEFECTO;
    const almacen = abrirAlmacen(dirLib);
    const antes = estadoParches(dirLib);
    informarEstados(antes);

    if (opciones.soloComprobar) {
      const faltan = antes.filas.filter((f) => f.estado === 'pendiente').map((f) => `${f.id}. ${f.titulo}`);
      if (faltan.length) {
        console.error('[patch-baileys] faltan parches: ' + faltan.join(', '));
        process.exit(1);
      }
      ok('no falta ningún parche para esta versión de la librería');
      return;
    }

    if (!antes.filas.some((f) => f.estado === 'pendiente')) {
      ok('nada que escribir: la librería ya trae sus arreglos y los nuestros están puestos');
      return;
    }

    // ── Fase 1 y 2: planificar y validar, sin escribir ──
    const resumen = aplicarTodo(almacen);
    const pendientes = almacen.modificados();

    if (pendientes.length === 0) {
      info('todo estaba ya parcheado; no hay nada que escribir');
      return;
    }

    verificarSintaxis(almacen);

    // ── Fase 3: escribir ──
    almacen.confirmar();
    ok(`escritos ${pendientes.length} de ${Object.keys(almacen.FILES).length} archivos`);

    // ── Humo: si falla, se devuelve TODO a como estaba ──
    return humo(almacen, resumen.aplicados).catch((error) => {
      const devueltos = almacen.revertir();
      fail(`${error.message} → se revirtieron ${devueltos} archivo(s); la instalación quedó como estaba`);
    });
  } catch (error) {
    if (error instanceof ErrorDeParche) {
      fail(error.message + ' → no se escribió ningún archivo');
    }
    fail(error?.message || String(error));
  }
}

if (require.main === module) main();

module.exports = {
  crearAlmacen,
  abrirAlmacen,
  aplicarTodo,
  replaceOnce,
  parchear,
  tiene,
  humo,
  main,
  leerArgumentos,
  ErrorDeParche,
  PARCHES,
  estadoParches,
  informarEstados,
  faltantes,
  versionInstalada,
  compararVersiones,
};
