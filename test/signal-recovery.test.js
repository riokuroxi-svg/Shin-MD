/**

· Shin-MD - https://github.com/riokuroxi-svg/Shin-MD
· Copyright (C) 2026 riokuroxi-svg
· SPDX-License-Identifier: AGPL-3.0-only
·
· Este archivo está protegido. El uso de IA, traducción, refactorización o
· reescritura de código NO exime de las obligaciones de la licencia AGPL-3.0.
· Ver archivo NOTICE para más detalles.
  */
import { test } from "node:test";
import assert from "node:assert/strict";

import { DatabaseSync } from "../src/storage/sqlite-compat.js";
import { purgarLlavesSignal } from "../src/core/auth.js";
import { esErrorDeSesionSignal } from "../src/core/socket.js";
import resetsignal from "../cmds/owner/resetsignal.js";

function crearDbAuthMock() {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE creds (id INTEGER PRIMARY KEY CHECK (id = 1), data TEXT NOT NULL);
    CREATE TABLE signal_keys (category TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY (category, id));
  `);
  db.prepare("INSERT INTO creds (id, data) VALUES (1, ?)").run('{"me":{"id":"5210000000000@s.whatsapp.net"}}');
  const ins = db.prepare("INSERT INTO signal_keys (category, id, data) VALUES (?, ?, ?)");
  ins.run("pre-key", "1", '{"key":1}');
  ins.run("identity-key", "5210000000001", '{"id":1}');
  ins.run("app-state-sync-key", "AAAA", '{"keyData":"abc"}');
  ins.run("lid-mapping", "12345", '{"pn":"5210000000001"}');
  ins.run("session", "12345_1.0", '{"sess":1}');
  ins.run("sender-key", "111111@g.us::12345_1::0", '{"sk":1}');
  ins.run("sender-key-memory", "111111@g.us", '{"12345@lid":true}');
  ins.run("sender-key", "222222@g.us::12345_1::0", '{"sk":2}');
  ins.run("sender-key-memory", "222222@g.us", '{"12345@lid":true}');
  return db;
}

test("purgarLlavesSignal(chatJid) borra SOLO sender-key de ese grupo y conserva creds/pre-key/otros grupos", () => {
  const db = crearDbAuthMock();
  const res = purgarLlavesSignal(db, { chatJid: "111111@g.us" });

  assert.equal(res.senderKeys, 2);
  assert.equal(res.sessions, 0);
  assert.equal(res.total, 2);
  assert.equal(res.alcance, "111111@g.us");

  // creds, pre-key, identity-key, app-state, lid-mapping, session y el otro grupo siguen intactos
  assert.equal(db.prepare("SELECT count(*) AS n FROM creds").get().n, 1);
  assert.equal(db.prepare("SELECT count(*) AS n FROM signal_keys WHERE category = 'pre-key'").get().n, 1);
  assert.equal(db.prepare("SELECT count(*) AS n FROM signal_keys WHERE category = 'identity-key'").get().n, 1);
  assert.equal(db.prepare("SELECT count(*) AS n FROM signal_keys WHERE category = 'app-state-sync-key'").get().n, 1);
  assert.equal(db.prepare("SELECT count(*) AS n FROM signal_keys WHERE category = 'session'").get().n, 1);
  assert.equal(
    db.prepare("SELECT count(*) AS n FROM signal_keys WHERE id LIKE '222222@g.us%'").get().n,
    2,
  );
  assert.equal(
    db.prepare("SELECT count(*) AS n FROM signal_keys WHERE id LIKE '111111@g.us%'").get().n,
    0,
  );
});

test("purgarLlavesSignal({ includeSessions: true }) purga sender-keys y sesiones 1:1 sin tocar creds ni pre-key", () => {
  const db = crearDbAuthMock();
  const res = purgarLlavesSignal(db, { includeSessions: true });

  assert.equal(res.senderKeys, 4);
  assert.equal(res.sessions, 1);
  assert.equal(res.total, 5);
  assert.equal(db.prepare("SELECT count(*) AS n FROM creds").get().n, 1);
  assert.equal(db.prepare("SELECT count(*) AS n FROM signal_keys WHERE category = 'pre-key'").get().n, 1);
  assert.equal(db.prepare("SELECT count(*) AS n FROM signal_keys WHERE category = 'app-state-sync-key'").get().n, 1);
  assert.equal(db.prepare("SELECT count(*) AS n FROM signal_keys WHERE category = 'session'").get().n, 0);
});

test("esErrorDeSesionSignal identifica errores de Signal y descarta errores comunes", () => {
  assert.equal(esErrorDeSesionSignal(new Error("Bad MAC Error")), true);
  assert.equal(esErrorDeSesionSignal(new Error("No Signal session found")), true);
  assert.equal(esErrorDeSesionSignal(new Error("failed to encrypt pkmsg")), true);
  assert.equal(esErrorDeSesionSignal({ output: { statusCode: 500 } }), false);
  assert.equal(esErrorDeSesionSignal({ message: "Bad MAC", output: { statusCode: 500 } }), true);
  assert.equal(esErrorDeSesionSignal(new Error("Connection closed 408")), false);
  assert.equal(esErrorDeSesionSignal(null), false);
});

test("comando .resetsignal es ownerOnly y llama resetSignalKeys con el alcance correcto", async () => {
  assert.equal(resetsignal.ownerOnly, true);
  assert.equal(resetsignal.category, "owner");

  const calls = [];
  let preKeysCalled = 0;
  const sock = {
    resetSignalKeys(opts) {
      calls.push(opts);
      return { senderKeys: 2, sessions: opts.includeSessions ? 3 : 0, total: 2, alcance: opts.chatJid || "todos" };
    },
    async uploadPreKeysToServerIfRequired() {
      preKeysCalled++;
    },
  };

  const r1 = await resetsignal.handler(sock, { arg: "", isGroup: true, chatId: "999@g.us" });
  assert.deepEqual(calls[0], { chatJid: "999@g.us", includeSessions: false });
  assert.ok(r1.includes("este grupo"));
  assert.ok(r1.includes("Credenciales"));

  const r2 = await resetsignal.handler(sock, { arg: "full", isGroup: true, chatId: "999@g.us" });
  assert.deepEqual(calls[1], { chatJid: "", includeSessions: true });
  assert.ok(r2.includes("Sesiones 1:1 purgadas › 3"));
  assert.equal(preKeysCalled, 2);
});
