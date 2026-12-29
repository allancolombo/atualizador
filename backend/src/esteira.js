// Esteira de teste automático das versões.
//
// 1. O cliente vira "testador automático" quando o servidor dele avisa no /updates/check (autoTester: true,
//    vem do parâmetro "disparar painel de testes" do ERP) ou quando alguém liga a flag na tela de clientes.
// 2. A cada minuto, os artefatos enviados pela CI que ainda não viraram release são conferidos: se existe
//    testador ativo para o produto, a release é criada só para esses clientes, obrigatória, com test_status
//    'testing'. Sem testador, o artefato fica pendente para a publicação manual de sempre.
// 3. O testador instala pelo caminho normal e avisa o Painel de Testes, que roda a bateria e devolve o
//    resultado em POST /api/v1/ci/releases/test-result. Reprovada fica bloqueada; aprovada espera a
//    liberação para todos (POST /api/v1/admin/releases/:id/promote).
import fs from 'node:fs';
import path from 'node:path';
import { canAccess, userScopes } from './auth.js';
import { buildUpdatePackageFromZip } from './release.js';

export const TEST_STATUSES = ['testing', 'approved', 'rejected', 'inconclusive'];
const STATUS_DO_PAINEL = { aprovado: 'approved', reprovado: 'rejected', inconclusivo: 'inconclusive', approved: 'approved', rejected: 'rejected', inconclusive: 'inconclusive' };
const PRAZO_TESTE_MS = 24 * 60 * 60 * 1000;

function ensureColumn(db, table, column, definition) {
  if (!db.prepare(`PRAGMA table_info(${table})`).all().some(item => item.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
}

export function ensureEsteiraSchema(db) {
  ensureColumn(db, 'client', 'auto_tester', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn(db, 'client', 'auto_tester_source', 'TEXT');
  ensureColumn(db, 'client', 'auto_tester_at', 'TEXT');
  ensureColumn(db, 'release', 'test_status', 'TEXT');
  ensureColumn(db, 'release', 'test_result', 'TEXT');
  ensureColumn(db, 'release', 'test_reported_at', 'TEXT');
  ensureColumn(db, 'release', 'ci_artifact_id', 'TEXT');
  ensureColumn(db, 'release', 'promoted_at', 'TEXT');
  ensureColumn(db, 'release', 'promoted_by', 'INTEGER');
}

// O servidor do cliente diz se é testador automático. Só muda quando o valor vem no corpo (true/false).
export function recordAutoTester(db, clientId, value, source = 'check') {
  if (typeof value !== 'boolean') return;
  const atual = db.prepare('SELECT auto_tester FROM client WHERE id=?').get(clientId);
  if (!atual || Boolean(atual.auto_tester) === value) return;
  db.prepare('UPDATE client SET auto_tester=?,auto_tester_source=?,auto_tester_at=CURRENT_TIMESTAMP,last_seen_at=last_seen_at WHERE id=?').run(value ? 1 : 0, source, clientId);
}

function testadoresDoProduto(db, productCode, channel) {
  return db.prepare(`SELECT DISTINCT c.id,c.name FROM client c JOIN terminal t ON t.client_id=c.id
    WHERE c.auto_tester=1 AND t.product_code=? AND t.channel=? ORDER BY c.name`).all(productCode, channel);
}

function notificarAdmins(db, { type, title, message, releaseId, productId, channel }) {
  const insert = db.prepare('INSERT INTO admin_notification(user_id,type,title,message,release_id) VALUES(?,?,?,?,?)');
  for (const admin of db.prepare(`SELECT * FROM app_user WHERE active=1 AND role='admin'`).all()) {
    const scopes = userScopes(db, admin);
    if (canAccess(scopes, productId, channel)) insert.run(admin.id, type, title, message, releaseId);
  }
}

// Artefato pendente da CI → release só para os testadores. Devolve o id da release criada ou null.
export async function publicarParaTestadores(db, artifact, { packagesPath, incomingPath, hashFile, now = Date.now() }) {
  const product = db.prepare('SELECT * FROM product WHERE code=? AND active=1').get(artifact.product_code);
  if (!product) return null;
  const testadores = testadoresDoProduto(db, product.code, artifact.channel);
  if (!testadores.length) return null;
  const safe = String(artifact.version).replace(/[^a-zA-Z0-9._-]/g, '');
  if (!safe) throw new Error('invalid_version');
  if (db.prepare('SELECT 1 FROM release WHERE product_id=? AND version=? AND channel=?').get(product.id, artifact.version, artifact.channel)) {
    // a versão já foi publicada à mão: o artefato não tem mais o que fazer aqui
    db.prepare('UPDATE ci_artifact SET consumed_at=CURRENT_TIMESTAMP WHERE id=?').run(artifact.id);
    return null;
  }
  const source = path.resolve(packagesPath, artifact.file_path);
  if (!source.startsWith(incomingPath + path.sep) || !fs.existsSync(source)) throw new Error('artifact_file_not_found');
  const folder = path.join(packagesPath, product.code);
  fs.mkdirSync(folder, { recursive: true });
  const name = `${safe}-${artifact.channel}.zip`, final = path.join(folder, name);
  if (fs.existsSync(final)) throw new Error('release_file_already_exists');
  const deadlineAt = new Date(now + PRAZO_TESTE_MS).toISOString();
  const nomes = testadores.map(t => t.name).join(', ');
  let releaseId = null;
  try {
    releaseId = db.transaction(() => {
      const r = db.prepare(`INSERT INTO release(product_id,version,channel,file_path,sha256,size_bytes,mandatory,notes,artifact_type,original_name,deadline_at,published_by,test_status,ci_artifact_id)
        VALUES(?,?,?,?,?,?,1,?,'package',?,?,?,'testing',?)`).run(product.id, artifact.version, artifact.channel, `${product.code}/${name}`, 'pending', 0,
        null, artifact.original_name, deadlineAt, artifact.user_id, artifact.id);
      for (const t of testadores) db.prepare("INSERT INTO release_target(release_id,target_type,client_id) VALUES(?,'client',?)").run(r.lastInsertRowid, t.id);
      return r.lastInsertRowid;
    })();
    const manifest = buildUpdatePackageFromZip(source, final, { product: product.code, channel: artifact.channel, version: artifact.version, releaseId });
    const size = fs.statSync(final).size, sha = await hashFile(final);
    db.transaction(() => {
      db.prepare('UPDATE release SET sha256=?,size_bytes=? WHERE id=?').run(sha, size, releaseId);
      db.prepare('INSERT INTO terminal_event(release_id,status,message) VALUES(?,?,?)').run(releaseId, 'published',
        `Versão ${artifact.version} liberada automaticamente para teste em: ${nomes} (${manifest.files.length} arquivo(s)).`);
      db.prepare('UPDATE ci_artifact SET consumed_at=CURRENT_TIMESTAMP WHERE id=?').run(artifact.id);
      notificarAdmins(db, { type: 'release_testing', title: `Versão ${artifact.version} em teste`, message: `${product.name} ${artifact.version} foi liberada para o testador automático (${nomes}).`, releaseId, productId: product.id, channel: artifact.channel });
    })();
  } catch (e) {
    if (fs.existsSync(final)) fs.unlinkSync(final);
    if (releaseId) db.prepare('DELETE FROM release WHERE id=?').run(releaseId);
    throw e;
  }
  fs.unlinkSync(source);
  return releaseId;
}

export async function processarArtefatosPendentes(db, opcoes) {
  const criadas = [];
  for (const artifact of db.prepare('SELECT * FROM ci_artifact WHERE consumed_at IS NULL ORDER BY created_at').all()) {
    try {
      const id = await publicarParaTestadores(db, artifact, opcoes);
      if (id) { criadas.push(id); console.log(`[esteira] ${artifact.product_code} ${artifact.version} liberada para teste (release ${id})`); }
    } catch (e) { console.error(`[esteira] artefato ${artifact.id} (${artifact.product_code} ${artifact.version}): ${e.message}`); }
  }
  return criadas;
}

export function startEsteiraWorker(db, opcoes, intervaloMs = Number(process.env.ESTEIRA_INTERVAL_MS || 60_000)) {
  let rodando = false;
  const ciclo = async () => {
    if (rodando) return;
    rodando = true;
    try { await processarArtefatosPendentes(db, opcoes); } finally { rodando = false; }
  };
  const timer = setInterval(ciclo, intervaloMs);
  timer.unref?.();
  setTimeout(ciclo, 5_000).unref?.();
  return timer;
}

const texto = (v, max) => (v === undefined || v === null ? null : String(v).trim().slice(0, max) || null);

// Corpo vindo do Painel de Testes. Guarda só o que serve para decidir: situação, contagens, falhas e links.
export function normalizarResultado(body) {
  const status = STATUS_DO_PAINEL[String(body?.status ?? '').toLowerCase()];
  if (!status) throw new Error('invalid_test_status');
  const environments = (Array.isArray(body.environments) ? body.environments : []).slice(0, 20).map(e => ({
    name: texto(e?.name, 120), status: texto(e?.status, 30), installed: e?.installed !== false, stage: texto(e?.stage, 30), message: texto(e?.message, 2000),
    execution: e?.execution ? { status: texto(e.execution.status, 30), total: Number(e.execution.total) || 0, failed: Number(e.execution.failed) || 0, link: texto(e.execution.link, 500) } : null,
  }));
  const failures = (Array.isArray(body.failures) ? body.failures : []).slice(0, 100).map(f => ({
    environment: texto(f?.environment, 120), spec: texto(f?.spec, 200), test: texto(f?.test, 300), error: texto(f?.error, 4000), link: texto(f?.link, 500),
  })).filter(f => f.spec || f.test || f.error);
  return { status, link: texto(body.link, 500), components: body.components && typeof body.components === 'object' ? body.components : {}, environments, failures };
}

export function registrarResultado(db, { product, version, scopes, body }) {
  const resultado = normalizarResultado(body);
  const release = db.prepare(`SELECT r.*,p.name product_name FROM release r JOIN product p ON p.id=r.product_id WHERE p.code=? AND r.version=?
    ORDER BY (r.test_status IS NOT NULL) DESC,r.published_at DESC,r.id DESC LIMIT 1`).get(product, version);
  if (!release) { const e = new Error('release_not_found'); e.status = 404; throw e; }
  if (!canAccess(scopes, release.product_id, release.channel)) { const e = new Error('scope_denied'); e.status = 403; throw e; }
  const reprovada = resultado.status === 'rejected';
  db.transaction(() => {
    db.prepare(`UPDATE release SET test_status=?,test_result=?,test_reported_at=CURRENT_TIMESTAMP${reprovada ? ',blocked=1' : ''} WHERE id=?`).run(resultado.status, JSON.stringify(resultado), release.id);
    const falhas = resultado.failures.length ? `: ${resultado.failures.slice(0, 3).map(f => f.test || f.spec).join('; ')}${resultado.failures.length > 3 ? '…' : ''}` : '';
    const msg = { approved: `Versão ${version} aprovada no teste automático. Aguardando liberação para todos.`,
      rejected: `Versão ${version} reprovada no teste automático e bloqueada${falhas}.`,
      inconclusive: `Teste automático da versão ${version} sem resultado.` }[resultado.status];
    db.prepare('INSERT INTO terminal_event(release_id,status,message) VALUES(?,?,?)').run(release.id, `test_${resultado.status}`, msg);
    notificarAdmins(db, { type: `release_test_${resultado.status}`, title: { approved: `Versão ${version} aprovada`, rejected: `Versão ${version} reprovada`, inconclusive: `Versão ${version} sem resultado` }[resultado.status],
      message: msg, releaseId: release.id, productId: release.product_id, channel: release.channel });
  })();
  return { releaseId: release.id, testStatus: resultado.status, blocked: reprovada || Boolean(release.blocked) };
}

// Aprovada → troca os destinos por "todos os clientes".
export function promoverRelease(db, { releaseId, user, scopes, force = false }) {
  const release = db.prepare('SELECT * FROM release WHERE id=?').get(releaseId);
  if (!release) { const e = new Error('release_not_found'); e.status = 404; throw e; }
  if (!canAccess(scopes, release.product_id, release.channel)) { const e = new Error('scope_denied'); e.status = 403; throw e; }
  if (release.blocked) throw new Error('release_blocked');
  if (release.test_status && release.test_status !== 'approved' && !force) throw new Error('release_not_approved');
  db.transaction(() => {
    db.prepare('DELETE FROM release_target WHERE release_id=?').run(release.id);
    db.prepare("INSERT INTO release_target(release_id,target_type) VALUES(?,'all')").run(release.id);
    db.prepare('UPDATE release SET promoted_at=CURRENT_TIMESTAMP,promoted_by=?,mandatory=0 WHERE id=?').run(user.id, release.id);
    db.prepare('INSERT INTO terminal_event(release_id,status,message) VALUES(?,?,?)').run(release.id, 'promoted', `Versão ${release.version} liberada para todos os clientes por ${user.name || user.username}.`);
  })();
  return { promoted: true, releaseId: release.id };
}

// O SQLite grava CURRENT_TIMESTAMP em UTC, sem fuso.
const dataIso = v => (v ? `${String(v).replace(' ', 'T')}Z` : null);

// Versões de pacote e a situação em cada canal, para quem usa o token da CI. Só leitura.
// O limite é o produto do token, não o canal: um token só de "test" precisa saber se a versão chegou a
// "production", e dar esse canal a ele abriria também o envio de pacotes de produção.
// Não devolve destinos, contagens, notas nem caminho do arquivo: nada que fale de clientes.
export function listarVersoes(db, { productIds, product, version, limit = 100 }) {
  const where = [`r.product_id IN (${productIds.map(() => '?').join(',') || 'NULL'})`, "r.artifact_type='package'"], args = [...productIds];
  if (product) { where.push('p.code=?'); args.push(product); }
  if (version) { where.push('r.version=?'); args.push(version); }
  const rows = db.prepare(`SELECT p.code product,r.version,r.channel,r.active,r.blocked,r.published_at,r.promoted_at,
    EXISTS(SELECT 1 FROM release_target rt WHERE rt.release_id=r.id AND rt.target_type='all') para_todos
    FROM release r JOIN product p ON p.id=r.product_id WHERE ${where.join(' AND ')} ORDER BY r.published_at DESC,r.id DESC`).all(...args);
  const versoes = new Map();
  for (const r of rows) {
    const chave = JSON.stringify([r.product, r.version]);
    if (!versoes.has(chave)) {
      if (versoes.size >= limit) continue;
      versoes.set(chave, { product: r.product, version: r.version, releasedToCustomers: false, releasedAt: null, channels: [] });
    }
    const item = versoes.get(chave);
    const canal = {
      channel: r.channel,
      state: r.blocked ? 'blocked' : !r.active ? 'inactive' : r.para_todos ? 'released' : 'selected',
      publishedAt: dataIso(r.published_at),
      releasedAt: r.para_todos ? dataIso(r.promoted_at || r.published_at) : null,
    };
    item.channels.push(canal);
    if (canal.channel === 'production') { item.releasedToCustomers = canal.state === 'released'; item.releasedAt = canal.releasedAt; }
  }
  return [...versoes.values()];
}

export function registerEsteiraRoutes(app, { db, ciAuth, adminAuth }) {
  const responder = (res, e) => res.status(e.status || 400).json({ error: e.message || 'internal_error' });
  app.get('/api/v1/ci/releases', ciAuth, (req, res) => {
    const product = texto(req.query.product, 60), version = texto(req.query.version, 60);
    const produto = product && db.prepare('SELECT id FROM product WHERE code=?').get(product);
    if (product && !(produto && canAccess(req.scopes, produto.id))) return res.status(403).json({ error: 'scope_denied' });
    const limit = Math.min(Math.max(Math.trunc(Number(req.query.limit)) || 100, 1), 500);
    res.set('Cache-Control', 'no-store, private').json({ versions: listarVersoes(db, { productIds: req.scopes.productIds, product, version, limit }) });
  });
  app.post('/api/v1/ci/releases/test-result', ciAuth, (req, res) => {
    try {
      const product = texto(req.body?.product, 60), version = texto(req.body?.version, 60);
      if (!product || !version) throw new Error('product_and_version_required');
      res.json(registrarResultado(db, { product, version, scopes: req.scopes, body: req.body }));
    } catch (e) { responder(res, e); }
  });
  app.post('/api/v1/admin/releases/:id/promote', adminAuth, (req, res) => {
    try { res.json(promoverRelease(db, { releaseId: req.params.id, user: req.user, scopes: req.scopes, force: req.body?.force === true })); }
    catch (e) { responder(res, e); }
  });
}
