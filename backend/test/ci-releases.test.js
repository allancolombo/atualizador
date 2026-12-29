import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { ciTokenAuth } from '../src/auth.js';
import { openDatabase } from '../src/db.js';
import { ensureEsteiraSchema, promoverRelease, registerEsteiraRoutes } from '../src/esteira.js';

const TOKEN = 'ci_token-de-teste', ROTA = '/api/v1/ci/releases';

// O token do painel de agentes só envia no canal "test": é com esse alcance que a rota é testada.
async function montar(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'central-ci-')), db = openDatabase(path.join(dir, 'test.db')), app = express();
  ensureEsteiraSchema(db);
  app.use(express.json());
  db.prepare("INSERT INTO app_user(id,username,name,password_hash,role,api_token_hash) VALUES(1,'ci','CI','x','admin',?)").run(crypto.createHash('sha256').update(TOKEN).digest('hex'));
  db.exec(`INSERT INTO product(id,code,name) VALUES(1,'servidor','Servidor'),(2,'pdv','PDV');
    INSERT INTO api_token_product(user_id,product_id) VALUES(1,1);
    INSERT INTO api_token_channel(user_id,channel) VALUES(1,'test');
    INSERT INTO client(id,external_id,name,document) VALUES(1,'uuid-loja','Loja Sigilosa','11222333000181')`);
  const adminAuth = (_req, res) => res.status(401).json({ error: 'unauthorized' });
  registerEsteiraRoutes(app, { db, ciAuth: ciTokenAuth(db), adminAuth });
  const server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  t.after(() => { server.closeAllConnections(); server.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const pedir = (rota = ROTA, token = TOKEN, init = {}) => fetch(base + rota, { ...init, headers: token === null ? {} : { authorization: `Bearer ${token}` } });
  const release = (version, channel, { produto = 1, cliente = null, em = '2026-12-20 10:00:00', tipo = 'package' } = {}) => {
    const id = db.prepare("INSERT INTO release(product_id,version,channel,file_path,sha256,size_bytes,notes,technical_notes,artifact_type,published_at) VALUES(?,?,?,'servidor/arquivo.zip','x',1,'nota interna','nota técnica',?,?)").run(produto, version, channel, tipo, em).lastInsertRowid;
    db.prepare('INSERT INTO release_target(release_id,target_type,client_id) VALUES(?,?,?)').run(id, cliente ? 'client' : 'all', cliente);
    return id;
  };
  const versoes = async consulta => (await (await pedir(ROTA + (consulta || ''))).json()).versions;
  return { db, pedir, release, versoes };
}

test('token ausente, inválido, de usuário inativo ou revogado não lê as versões', async t => {
  const { db, pedir, release } = await montar(t);
  release('26.12.1', 'production');
  for (const token of [null, '', 'ci_outro']) {
    const r = await pedir(ROTA, token);
    assert.equal(r.status, 401);
    assert.deepEqual(await r.json(), { error: 'invalid_api_token' });
  }
  assert.equal((await pedir()).status, 200);
  db.prepare('UPDATE app_user SET active=0').run();
  assert.equal((await pedir()).status, 401);
  db.prepare('UPDATE app_user SET active=1,api_token_hash=NULL').run();
  assert.equal((await pedir()).status, 401);
});

test('token só do canal test vê se a versão chegou à produção, e quando', async t => {
  const { db, release, versoes } = await montar(t);
  release('26.12.1', 'test', { em: '2026-12-18 09:00:00' });
  release('26.12.1', 'production', { em: '2026-12-19 12:30:00' });
  release('26.12.2', 'test', { em: '2026-12-20 10:00:00' });
  assert.deepEqual(await versoes(), [
    { product: 'servidor', version: '26.12.2', releasedToCustomers: false, releasedAt: null, channels: [
      { channel: 'test', state: 'released', publishedAt: '2026-12-20T10:00:00Z', releasedAt: '2026-12-20T10:00:00Z' }] },
    { product: 'servidor', version: '26.12.1', releasedToCustomers: true, releasedAt: '2026-12-19T12:30:00Z', channels: [
      { channel: 'production', state: 'released', publishedAt: '2026-12-19T12:30:00Z', releasedAt: '2026-12-19T12:30:00Z' },
      { channel: 'test', state: 'released', publishedAt: '2026-12-18T09:00:00Z', releasedAt: '2026-12-18T09:00:00Z' }] },
  ]);
  const id = release('26.12.3', 'production', { cliente: 1, em: '2026-12-21 08:00:00' });
  let [v] = await versoes('?version=26.12.3');
  assert.deepEqual([v.releasedToCustomers, v.releasedAt, v.channels[0].state], [false, null, 'selected'], 'só para alguns clientes ainda não é liberada');
  promoverRelease(db, { releaseId: id, user: { id: 1, name: 'Allan' }, scopes: { all: true } });
  db.prepare("UPDATE release SET promoted_at='2026-12-22 15:00:00' WHERE id=?").run(id);
  [v] = await versoes('?version=26.12.3');
  assert.deepEqual([v.releasedToCustomers, v.releasedAt, v.channels[0].publishedAt], [true, '2026-12-22T15:00:00Z', '2026-12-21T08:00:00Z']);
  db.prepare('UPDATE release SET active=0 WHERE id=?').run(id);
  [v] = await versoes('?version=26.12.3');
  assert.deepEqual([v.releasedToCustomers, v.releasedAt, v.channels[0].state], [false, '2026-12-22T15:00:00Z', 'inactive'], 'retirada guarda a data');
  db.prepare('UPDATE release SET blocked=1 WHERE id=?').run(id);
  assert.equal((await versoes('?version=26.12.3'))[0].channels[0].state, 'blocked');
});

test('respeita o produto do token, os filtros e o limite, e ignora scripts SQL', async t => {
  const { pedir, release, versoes } = await montar(t);
  release('26.12.1', 'production');
  release('26.12.2', 'production', { em: '2026-12-21 10:00:00' });
  release('26.12.3', 'production', { tipo: 'sql' });
  release('9.9.9', 'production', { produto: 2 });
  assert.deepEqual((await versoes()).map(v => v.version), ['26.12.2', '26.12.1']);
  assert.deepEqual((await versoes('?product=servidor&limit=1')).map(v => v.version), ['26.12.2']);
  assert.deepEqual(await versoes('?version=26.12.9'), []);
  for (const produto of ['pdv', 'inexistente']) {
    const r = await pedir(`${ROTA}?product=${produto}`);
    assert.equal(r.status, 403);
    assert.deepEqual(await r.json(), { error: 'scope_denied' });
  }
});

test('não traz dados de clientes e o token não ganha escrita', async t => {
  const { db, pedir, release } = await montar(t);
  const id = release('26.12.1', 'production', { cliente: 1 });
  const antes = db.prepare('SELECT * FROM release').all();
  const r = await pedir();
  assert.equal(r.headers.get('cache-control'), 'no-store, private');
  assert.doesNotMatch(await r.text(), /Sigilosa|uuid-loja|11222333000181|nota|arquivo\.zip/);
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) assert.equal((await pedir(ROTA, TOKEN, { method })).status, 404);
  assert.equal((await pedir(`/api/v1/admin/releases/${id}/promote`, TOKEN, { method: 'POST' })).status, 401);
  assert.deepEqual(db.prepare('SELECT * FROM release').all(), antes);
  assert.deepEqual(db.prepare('SELECT target_type,client_id FROM release_target').all(), [{ target_type: 'client', client_id: 1 }]);
});
