import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { openDatabase } from '../src/db.js';
import { crmTokenAuth } from '../src/crm-sync.js';
import { registerInstallationDatabaseRoutes } from '../src/installation-database.js';
import { registerPortalRoutes } from '../src/portal.js';

const CRM = 'token-de-integracao-com-24-letras', DOC = '11222333000181';

async function setup(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'central-banco-')), storagePath = path.join(directory, 'storage');
  const db = openDatabase(path.join(directory, 'test.db')), app = express();
  app.use(express.json());
  db.prepare("INSERT INTO app_user(id,username,name,password_hash,role) VALUES(1,'a','Admin','x','admin')").run();
  const adminAuth = (req, _res, next) => { req.user = { id: 1, role: req.get('x-role') || 'admin' }; next(); };
  const installationAuth = (req, res, next) => req.get('authorization') === 'Bearer loja' ? next() : res.status(401).json({ error: 'x' });
  const server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  registerPortalRoutes(app, { db, adminAuth, installationAuth, storagePath });
  registerInstallationDatabaseRoutes(app, { db, adminAuth, installationAuth, integrationAuth: crmTokenAuth({ CRM_SYNC_TOKEN: CRM }), storagePath, publicUrl: base });
  t.after(() => { server.closeAllConnections(); server.close(); db.close(); fs.rmSync(directory, { recursive: true, force: true }); });
  const post = (route, body, token) => fetch(base + route, { method: 'POST', headers: { authorization: `Bearer ${token}`, ...(body instanceof FormData ? {} : { 'content-type': 'application/json' }) }, body: body instanceof FormData ? body : JSON.stringify(body) });
  const form = (fields, content, name = 'banco.zip') => { const f = new FormData(); Object.entries(fields).forEach(([k, v]) => f.append(k, v)); f.append('file', new Blob([content]), name); return f; };
  return { db, base, post, form, storagePath };
}

test('banco preparado só chega ao instalador depois de liberado', async t => {
  const { base, post, form, db } = await setup(t);
  assert.equal((await post('/api/v1/client-files/installation-database', form({ document: DOC }, 'zip'), 'errado')).status, 401);
  assert.equal((await post('/api/v1/client-files/installation-database', form({ document: '123' }, 'zip'), 'loja')).status, 400);
  const sent = await (await post('/api/v1/client-files/installation-database', form({ document: '11.222.333/0001-81', schemaVersion: '236', tenantId: 't1' }, 'conteudo'), 'loja')).json();
  assert.equal(sent.status, 'pending');
  const lookup = async () => (await (await post('/api/v1/integrations/installation-database', { document: DOC }, CRM)).json()).database;
  assert.equal(await lookup(), null);
  assert.equal((await post('/api/v1/integrations/installation-database/link', { document: DOC }, CRM)).status, 404);
  assert.equal((await post('/api/v1/integrations/installation-database', { document: DOC }, 'loja')).status, 401);
  assert.equal((await fetch(`${base}/api/v1/admin/installation-databases/${sent.id}/release`, { method: 'POST', headers: { 'x-role': 'user' } })).status, 403);

  await post(`/api/v1/admin/installation-databases/${sent.id}/release`, {}, 'x');
  assert.equal((await lookup()).schemaVersion, 236);
  const { url } = await (await post('/api/v1/integrations/installation-database/link', { document: DOC }, CRM)).json();
  assert.equal(await (await fetch(url)).text(), 'conteudo');
  const part = await fetch(url, { headers: { range: 'bytes=3-' } });
  assert.equal(part.status, 206);
  assert.equal(await part.text(), 'teudo');

  const second = await (await post('/api/v1/client-files/installation-database', form({ document: DOC }, 'novo'), 'loja')).json();
  assert.equal((await lookup()).id, sent.id, 'envio novo não troca o liberado');
  await post(`/api/v1/admin/installation-databases/${second.id}/release`, {}, 'x');
  assert.equal((await lookup()).id, second.id);
  assert.equal((await fetch(url)).status, 404, 'link do banco substituído deixa de valer');
  const fresh = await (await post('/api/v1/integrations/installation-database/link', { document: DOC }, CRM)).json();
  db.prepare("UPDATE installation_database_link SET expires_at=datetime('now','-1 minute')").run();
  assert.equal((await fetch(fresh.url)).status, 404);
});

test('backup do terminal confere o CNPJ e guarda só os mais novos', async t => {
  process.env.CLIENT_BACKUP_KEEP = '2';
  t.after(() => delete process.env.CLIENT_BACKUP_KEEP);
  const { db, post, form, storagePath } = await setup(t);
  db.prepare("INSERT INTO client(id,external_id,name,document) VALUES(1,'c1','Loja','11.222.333/0001-81')").run();
  db.prepare("INSERT INTO terminal(external_id,client_id,name,product_code) VALUES('t1',1,'PC','servidor')").run();
  const upload = (content, clientDocument) => post('/api/v1/client-files/uploads', form({ terminalId: 't1', category: 'system_backup', referenceDate: '2026-12-22', clientDocument }, content), 'loja');
  assert.equal((await upload('x', '99999999000199')).status, 409);
  for (const n of ['1', '2', '3']) assert.equal((await upload(n, DOC)).status, 201);
  const rows = db.prepare("SELECT status,storage_key FROM client_file ORDER BY rowid").all();
  assert.deepEqual(rows.map(r => r.status), ['deleted', 'available', 'available']);
  assert.deepEqual(rows.map(r => fs.existsSync(path.join(storagePath, r.storage_key))), [false, true, true]);
  assert.deepEqual(fs.readdirSync(path.join(storagePath, 'temporary')), []);
});
