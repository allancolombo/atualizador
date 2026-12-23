import crypto from 'node:crypto';

export const CHANNELS = ['test', 'beta', 'production'];

export function hashPassword(password) {
  if (String(password || '').length < 8) throw new Error('password_too_short');
  const salt = crypto.randomBytes(16).toString('hex');
  return `${salt}:${crypto.scryptSync(password, salt, 64).toString('hex')}`;
}

export function verifyPassword(password, stored) {
  try {
    const [salt, expectedHex] = String(stored).split(':');
    const actual = crypto.scryptSync(String(password), salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
  } catch { return false; }
}

export function ensureInitialAdmin(db, username, password) {
  if (!username || !password || db.prepare("SELECT 1 FROM app_user WHERE role='admin' LIMIT 1").get()) return;
  db.prepare("INSERT INTO app_user(username,name,password_hash,role) VALUES(?,?,?,'admin')")
    .run(username, 'Administrador', hashPassword(password));
}

export function userScopes(db, user) {
  if (user.role === 'admin') return { all: true, productIds: [], channels: CHANNELS };
  return {
    all: false,
    productIds: db.prepare('SELECT product_id FROM user_product WHERE user_id=?').all(user.id).map(x => x.product_id),
    channels: db.prepare('SELECT channel FROM user_channel WHERE user_id=?').all(user.id).map(x => x.channel)
  };
}

// Token da CI (gerado em "Token de API" no painel): vale só para os produtos e canais escolhidos na criação.
export function ciTokenAuth(db) {
  return (req, res, next) => {
    const value = (req.get('authorization') || '').replace(/^Bearer /, '');
    try {
      const hash = crypto.createHash('sha256').update(value).digest('hex');
      const user = db.prepare('SELECT id,username,name,role,active FROM app_user WHERE api_token_hash=?').get(hash);
      const productIds = db.prepare('SELECT product_id FROM api_token_product WHERE user_id=?').all(user?.id).map(item => item.product_id);
      const channels = db.prepare('SELECT channel FROM api_token_channel WHERE user_id=?').all(user?.id).map(item => item.channel);
      if (!value || !user?.active || !productIds.length || !channels.length) throw new Error();
      req.user = user;
      req.scopes = { all: false, productIds, channels };
      next();
    } catch { res.status(401).json({ error: 'invalid_api_token' }); }
  };
}

export function canAccess(scopes, productId, channel) {
  return scopes.all || (scopes.productIds.includes(Number(productId)) && (!channel || scopes.channels.includes(channel)));
}
