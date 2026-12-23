/**
 * SPDX-License-Identifier: AGPL-3.0-only
 * Licencia del repositorio: ver LICENSE y NOTICE.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { activosDeConns, conexionesDe, sesionSubbotExiste, sesionSubbotRegistrada } from '../src/lib/control-subbots.js';

test('cuenta conexiones de Map y Array sin duplicar identidades', () => {
  const uno = { user: { id: '52111:2@s.whatsapp.net' } };
  const repetido = { user: { id: '52111:3@s.whatsapp.net' } };
  const dos = { userId: '52222' };
  assert.equal(activosDeConns([uno, repetido, dos, null]), 2);
  assert.equal(activosDeConns(new Map([['uno', uno], ['dos', dos]])), 2);
  assert.equal(activosDeConns(null), 0);
  assert.deepEqual(conexionesDe({}), []);
});

test('distingue sesiones SQLite y JSON registradas de sesiones incompletas', (t) => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'subbots-funciones-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const legacy = path.join(base, 'legacy');
  const actual = path.join(base, 'actual');
  const corrupta = path.join(base, 'corrupta');
  for (const dir of [legacy, actual, corrupta]) fs.mkdirSync(dir);
  assert.equal(sesionSubbotExiste(legacy), false);
  assert.equal(sesionSubbotRegistrada(legacy), false);
  fs.writeFileSync(path.join(legacy, 'creds.json'), '{"registered":true}');
  assert.equal(sesionSubbotExiste(legacy), true);
  assert.equal(sesionSubbotRegistrada(legacy), true);
  const db = new DatabaseSync(path.join(actual, 'auth.db'));
  db.exec('CREATE TABLE creds (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
  db.prepare('INSERT INTO creds VALUES (?, ?)').run('__creds__', '{"registered":false}');
  assert.equal(sesionSubbotExiste(actual), true);
  assert.equal(sesionSubbotRegistrada(actual), false);
  db.prepare('UPDATE creds SET value = ? WHERE key = ?').run('{"registered":true}', '__creds__');
  assert.equal(sesionSubbotRegistrada(actual), true);
  db.close();
  fs.writeFileSync(path.join(corrupta, 'auth.db'), 'no es sqlite');
  fs.writeFileSync(path.join(corrupta, 'creds.json'), '{"registered":true}');
  assert.equal(sesionSubbotRegistrada(corrupta), false, 'no usar respaldo antiguo si la base existe pero falla');
});

test('el sub-bot entrega mensajes válidos al router y evita ecos sin bloquear al dueño', async () => {
  const { atenderMensajeSubbot } = await import('../src/lib/entrada-subbot.js');
  const llamadas = [];
  const sock = {};
  const opciones = { sock, router: { handle: async (s, m) => llamadas.push([s, m]) }, enviados: new Set(['salida']), bootTime: 1_000_000 };
  const base = { key: { id: 'usuario', remoteJid: 'chat', fromMe: true }, messageTimestamp: 1000, message: { ephemeralMessage: { message: { viewOnceMessage: { message: { conversation: '.ping' } } } } } };
  assert.equal(await atenderMensajeSubbot(base, opciones), true);
  assert.equal(llamadas.length, 1);
  assert.equal(llamadas[0][0], sock);
  assert.deepEqual(llamadas[0][1].message, { conversation: '.ping' });
  assert.ok(base.message.ephemeralMessage, 'conserva el objeto original');
  assert.equal(await atenderMensajeSubbot({ ...base, key: { ...base.key, id: 'salida' } }, opciones), false);
  assert.equal(await atenderMensajeSubbot({ ...base, key: { ...base.key, remoteJid: 'status@broadcast' } }, opciones), false);
  assert.equal(await atenderMensajeSubbot({ ...base, messageTimestamp: 1 }, opciones), false);
  assert.equal(llamadas.length, 1);
  await assert.rejects(atenderMensajeSubbot(base, { ...opciones, router: null }), /Router no disponible/);
});

test('restaura solo sesiones vinculadas, respeta cupo y agrupa llamadas concurrentes', async (t) => {
  const { restaurarSubbots } = await import('../cmds/socket/subs.js');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'subbots-restaurar-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  for (const id of ['11111111', '22222222', '33333333']) {
    const carpeta = path.join(base, id);
    fs.mkdirSync(carpeta);
    fs.writeFileSync(path.join(carpeta, 'creds.json'), '{"registered":true}');
  }
  const sinVincular = path.join(base, '00000000');
  fs.mkdirSync(sinVincular);
  fs.writeFileSync(path.join(sinVincular, 'creds.json'), '{"registered":false}');
  const pendientes = new Set();
  const iniciados = [];
  let liberar;
  const espera = new Promise((resolve) => { liberar = resolve; });
  const opciones = {
    raiz: base, pendientes, control: { enabled: true, limit: 2 },
    conexiones: new Map([['principal', { user: { id: '11111111:1@s.whatsapp.net' } }]]),
    iniciar: async (...args) => { iniciados.push(args); await espera; },
  };
  const primera = restaurarSubbots({}, opciones);
  const segunda = restaurarSubbots({}, opciones);
  assert.equal(primera, segunda);
  liberar();
  assert.equal(await primera, 1);
  assert.equal(iniciados.length, 1);
  assert.equal(iniciados[0][4], '22222222');
  assert.equal(iniciados[0][7], true, 'conserva el nombre de la carpeta de sesión');
  assert.ok(pendientes.has('22222222'));
});


test('el alias qr llega al contexto del comando sin abrir una conexión', async () => {
  const { wrapGinkoCmd } = await import('../src/commands/loader.js');
  const { serializeMessage } = await import('../src/serialize.js');
  const { createEngine } = await import('../src/core/engine.js');
  let recibido;
  const comando = wrapGinkoCmd({ command: ['code', 'qr'], run: async (datos) => { recibido = datos; } });
  const sock = { user: { id: '521234567890@s.whatsapp.net' }, sendMessage: async () => ({}) };
  const ctx = serializeMessage({ key: { remoteJid: '521234567890@s.whatsapp.net', id: 'test-qr' }, message: { conversation: '.qr' } }, sock);
  ctx.commandName = 'qr';
  ctx.usedPrefix = '.';
  await comando.handler(sock, ctx, createEngine());
  assert.equal(recibido?.msg?.command, 'qr');
});
