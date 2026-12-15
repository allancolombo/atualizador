import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import AdmZip from 'adm-zip';
import { openDatabase } from '../src/db.js';
import { ensureEsteiraSchema, processarArtefatosPendentes, promoverRelease, recordAutoTester, registrarResultado } from '../src/esteira.js';

const hashFile = async file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

function montar(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'central-esteira-'));
  const db = openDatabase(path.join(dir, 'test.db'));
  ensureEsteiraSchema(db);
  t.after(() => { db.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  const packagesPath = path.join(dir, 'packages'), incomingPath = path.join(packagesPath, '.incoming');
  fs.mkdirSync(incomingPath, { recursive: true });
  const productId = db.prepare("INSERT INTO product(code,name) VALUES('servidor','Servidor')").run().lastInsertRowid;
  const userId = db.prepare("INSERT INTO app_user(username,name,password_hash,role) VALUES('ci','CI','x','admin')").run().lastInsertRowid;
  const cliente = (ext, nome) => {
    const id = db.prepare('INSERT INTO client(external_id,name) VALUES(?,?)').run(ext, nome).lastInsertRowid;
    db.prepare("INSERT INTO terminal(external_id,client_id,name,product_code,channel) VALUES(?,?,?,'servidor','production')").run('t-' + ext, id, 'T ' + nome);
    return id;
  };
  const artefato = version => {
    const id = crypto.randomUUID(), rel = `.incoming/${id}.zip`, zip = new AdmZip();
    zip.addFile('goopedir.exe', Buffer.from('exe ' + version));
    zip.writeZip(path.join(packagesPath, rel));
    db.prepare("INSERT INTO ci_artifact(id,user_id,product_code,version,channel,file_path,original_name,sha256,size_bytes) VALUES(?,?,'servidor',?,'production',?,'pacote.zip','x',1)").run(id, userId, version, rel);
    return id;
  };
  const opcoes = { packagesPath, incomingPath, hashFile };
  const scopes = { all: true, productIds: [productId], channels: ['production'] };
  return { db, opcoes, scopes, cliente, artefato, userId };
}

test('sem testador o artefato fica pendente para a publicação manual', async t => {
  const { db, opcoes, cliente, artefato } = montar(t);
  cliente('a', 'Cliente real');
  const id = artefato('26.12.4');
  assert.deepEqual(await processarArtefatosPendentes(db, opcoes), []);
  assert.equal(db.prepare('SELECT consumed_at FROM ci_artifact WHERE id=?').get(id).consumed_at, null);
});

test('com testador cria release só para ele, aprova e libera para todos', async t => {
  const { db, opcoes, scopes, cliente, artefato, userId } = montar(t);
  cliente('a', 'Cliente real');
  const testador = cliente('b', 'Testador');
  recordAutoTester(db, testador, true);
  artefato('26.12.4');
  const [releaseId] = await processarArtefatosPendentes(db, opcoes);
  assert.ok(releaseId);
  const r = db.prepare('SELECT * FROM release WHERE id=?').get(releaseId);
  assert.equal(r.test_status, 'testing');
  assert.equal(r.mandatory, 1);
  assert.notEqual(r.sha256, 'pending');
  assert.deepEqual(db.prepare('SELECT target_type,client_id FROM release_target WHERE release_id=?').all(releaseId), [{ target_type: 'client', client_id: testador }]);
  assert.deepEqual(await processarArtefatosPendentes(db, opcoes), [], 'artefato consumido não gera outra release');

  assert.throws(() => promoverRelease(db, { releaseId, user: { id: userId, name: 'Allan' }, scopes }), /release_not_approved/);
  const res = registrarResultado(db, { product: 'servidor', version: '26.12.4', scopes, body: { status: 'aprovado', link: 'http://painel/#versoes/26.12.4' } });
  assert.equal(res.testStatus, 'approved');
  promoverRelease(db, { releaseId, user: { id: userId, name: 'Allan' }, scopes });
  assert.deepEqual(db.prepare('SELECT target_type FROM release_target WHERE release_id=?').all(releaseId), [{ target_type: 'all' }]);
});

test('reprovada bloqueia e guarda as falhas', async t => {
  const { db, opcoes, scopes, cliente, artefato } = montar(t);
  recordAutoTester(db, cliente('b', 'Testador'), true);
  artefato('26.12.5');
  const [releaseId] = await processarArtefatosPendentes(db, opcoes);
  const res = registrarResultado(db, { product: 'servidor', version: '26.12.5', scopes, body: {
    status: 'reprovado', failures: [{ environment: 'VM', spec: 'caixa/fechamento.spec.ts', test: 'fecha o caixa', error: 'Timeout 30000ms' }] } });
  assert.equal(res.blocked, true);
  const r = db.prepare('SELECT blocked,test_status,test_result FROM release WHERE id=?').get(releaseId);
  assert.equal(r.blocked, 1);
  assert.equal(JSON.parse(r.test_result).failures[0].error, 'Timeout 30000ms');
  assert.throws(() => registrarResultado(db, { product: 'servidor', version: '26.12.5', scopes, body: { status: 'talvez' } }), /invalid_test_status/);
});
