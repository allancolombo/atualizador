// Banco preparado: o suporte monta a loja na máquina dele e manda o banco para a
// central; o instalador restaura esse banco no lugar de criar um vazio.
//
// A chave de instalação é a mesma em todas as lojas, então o envio nunca vale
// sozinho: entra como "pending" e só um administrador libera. Quem baixa é a
// api-goopedir (loja já autenticada por client ID e secret), por link temporário.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';

const MAX_SIZE = 4 * 1024 * 1024 * 1024;
const PENDING_KEEP = 3;
const LINK_HOURS = 3;
const digits = value => String(value || '').replace(/\D/g, '');
const text = (value, max = 200) => String(value ?? '').trim().slice(0, max) || null;
const hashToken = token => crypto.createHash('sha256').update(token).digest('hex');

export function ensureInstallationDatabaseSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS installation_database(
      id TEXT PRIMARY KEY, document TEXT NOT NULL, client_name TEXT, tenant_id TEXT, database_name TEXT,
      schema_version INTEGER NOT NULL DEFAULT 0, computer_name TEXT, original_name TEXT NOT NULL, storage_key TEXT NOT NULL UNIQUE,
      size_bytes INTEGER NOT NULL, sha256 TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','released','replaced','deleted')),
      uploaded_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, uploaded_ip TEXT, released_at TEXT, released_by INTEGER, last_download_at TEXT,
      FOREIGN KEY(released_by) REFERENCES app_user(id));
    CREATE INDEX IF NOT EXISTS idx_installation_database_document ON installation_database(document,status);
    CREATE TABLE IF NOT EXISTS installation_database_link(
      token_hash TEXT PRIMARY KEY, database_id TEXT NOT NULL, expires_at TEXT NOT NULL,
      FOREIGN KEY(database_id) REFERENCES installation_database(id) ON DELETE CASCADE);
  `);
}

export function registerInstallationDatabaseRoutes(app, { db, adminAuth, installationAuth, integrationAuth, storagePath, publicUrl }) {
  const folder = path.join(storagePath, 'installation-databases'), temporary = path.join(storagePath, 'temporary');
  fs.mkdirSync(folder, { recursive: true });
  fs.mkdirSync(temporary, { recursive: true });
  const upload = multer({ dest: temporary, limits: { fileSize: MAX_SIZE, files: 1 } });
  const adminOnly = (req, res, next) => req.user.role === 'admin' ? next() : res.status(403).json({ error: 'admin_required' });
  const fullPath = row => path.join(storagePath, row.storage_key);
  const find = id => db.prepare("SELECT * FROM installation_database WHERE id=? AND status<>'deleted'").get(id);
  const discard = row => {
    db.prepare("UPDATE installation_database SET status='deleted' WHERE id=?").run(row.id);
    fs.rmSync(fullPath(row), { force: true });
  };
  const send = (res, row) => {
    if (!fs.existsSync(fullPath(row))) return res.status(404).json({ error: 'file_missing' });
    res.set('Content-Disposition', `attachment; filename="${encodeURIComponent(row.original_name)}"`);
    res.set('Cache-Control', 'private, no-store');
    res.type('application/zip').sendFile(fullPath(row));
  };

  app.post('/api/v1/client-files/installation-database', installationAuth, upload.single('file'), async (req, res) => {
    const file = req.file;
    try {
      if (!file) throw new Error('file_required');
      const document = digits(req.body.document);
      if (![11, 14].includes(document.length)) throw new Error('invalid_document');
      if (path.extname(file.originalname).toLowerCase() !== '.zip') throw new Error('invalid_file_extension');
      const sha256 = await hashFile(file.path), id = crypto.randomUUID(), storageKey = `installation-databases/${id}.zip`;
      fs.renameSync(file.path, path.join(storagePath, storageKey));
      db.prepare(`INSERT INTO installation_database(id,document,client_name,tenant_id,database_name,schema_version,computer_name,original_name,storage_key,size_bytes,sha256,uploaded_ip) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`)
        .run(id, document, text(req.body.clientName), text(req.body.tenantId), text(req.body.databaseName, 64), Number(req.body.schemaVersion) || 0, text(req.body.computerName), path.basename(file.originalname), storageKey, file.size, sha256, req.ip);
      db.prepare("SELECT * FROM installation_database WHERE document=? AND status='pending' ORDER BY uploaded_at DESC,rowid DESC LIMIT -1 OFFSET ?").all(document, PENDING_KEEP).forEach(discard);
      res.status(201).json({ id, status: 'pending', sha256, sizeBytes: file.size });
    } catch (e) {
      if (file?.path) fs.rmSync(file.path, { force: true });
      res.status(400).json({ error: e.message });
    }
  });

  app.get('/api/v1/admin/installation-databases', adminAuth, (_req, res) => res.json(db.prepare(`SELECT d.id,d.document,coalesce(l.name,d.client_name) client_name,d.tenant_id,d.database_name,d.schema_version,d.computer_name,d.original_name,d.size_bytes,d.status,d.uploaded_at,d.released_at,d.last_download_at,u.name released_by_name FROM installation_database d LEFT JOIN license_company l ON l.document=d.document LEFT JOIN app_user u ON u.id=d.released_by WHERE d.status<>'deleted' ORDER BY d.uploaded_at DESC LIMIT 300`).all()));
  app.post('/api/v1/admin/installation-databases/:id/release', adminAuth, adminOnly, (req, res) => {
    const row = find(req.params.id);
    if (!row) return res.status(404).json({ error: 'database_not_found' });
    db.transaction(() => {
      db.prepare("UPDATE installation_database SET status='replaced' WHERE document=? AND status='released' AND id<>?").run(row.document, row.id);
      db.prepare("UPDATE installation_database SET status='released',released_at=CURRENT_TIMESTAMP,released_by=? WHERE id=?").run(req.user.id, row.id);
    })();
    res.json({ released: true });
  });
  app.delete('/api/v1/admin/installation-databases/:id', adminAuth, adminOnly, (req, res) => {
    const row = find(req.params.id);
    if (!row) return res.status(404).json({ error: 'database_not_found' });
    discard(row);
    res.json({ deleted: true });
  });

  const released = document => db.prepare("SELECT * FROM installation_database WHERE document=? AND status='released' ORDER BY released_at DESC LIMIT 1").get(digits(document));
  const view = row => ({ id: row.id, date: `${row.uploaded_at.replace(' ', 'T')}Z`, schemaVersion: row.schema_version, sizeBytes: row.size_bytes, sha256: row.sha256, tenantId: row.tenant_id, databaseName: row.database_name });
  app.post('/api/v1/integrations/installation-database', integrationAuth, (req, res) => {
    const row = released(req.body?.document);
    res.json({ database: row ? view(row) : null });
  });
  app.post('/api/v1/integrations/installation-database/link', integrationAuth, (req, res) => {
    const row = released(req.body?.document);
    if (!row) return res.status(404).json({ error: 'database_not_found' });
    const token = crypto.randomBytes(32).toString('base64url');
    db.prepare("DELETE FROM installation_database_link WHERE expires_at<=datetime('now')").run();
    db.prepare("INSERT INTO installation_database_link(token_hash,database_id,expires_at) VALUES(?,?,datetime('now',?))").run(hashToken(token), row.id, `+${LINK_HOURS} hours`);
    res.json({ database: view(row), url: `${publicUrl}/api/v1/install/database/${token}` });
  });
  // Vale por algumas horas e aceita Range: o instalador continua um download que caiu.
  app.get('/api/v1/install/database/:token', (req, res) => {
    const row = db.prepare("SELECT d.* FROM installation_database_link k JOIN installation_database d ON d.id=k.database_id WHERE k.token_hash=? AND k.expires_at>datetime('now') AND d.status='released'").get(hashToken(req.params.token));
    if (!row) return res.status(404).json({ error: 'link_expired' });
    if (req.method === 'GET') db.prepare('UPDATE installation_database SET last_download_at=CURRENT_TIMESTAMP WHERE id=?').run(row.id);
    send(res, row);
  });
}

function hashFile(file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    fs.createReadStream(file).on('error', reject).on('data', data => hash.update(data)).on('end', () => resolve(hash.digest('hex')));
  });
}
