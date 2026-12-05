const crypto = require('crypto');
const { getDb, runTransaction } = require('../storage/connection');
const { recordAuditLog } = require('../storage/repositories/auditLogsRepo');
const {
  SESSION_COOKIE_NAME,
  getSessionTtlMs,
  getClientIp,
  verifyPassword,
  hashToken,
  parseCookies,
  formatPublicUser
} = require('../auth/security');
const { markUserActivityNow, touchUserLastSeen } = require('./userActivityService');

const loginAttempts = new Map();
const ipLoginAttempts = new Map();
const MAX_LOGIN_ATTEMPTS = 7;
const MAX_IP_LOGIN_ATTEMPTS = 20;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;

function pruneExpiredSessions() {
  const db = getDb();
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(new Date().toISOString());
}

function pruneLoginAttempts(now = Date.now()) {
  if (loginAttempts.size > 500) {
    for (const [k, v] of loginAttempts.entries()) {
      if (now - v.firstAttemptAt > LOGIN_WINDOW_MS) loginAttempts.delete(k);
    }
  }
  if (ipLoginAttempts.size > 500) {
    for (const [k, v] of ipLoginAttempts.entries()) {
      if (now - v.firstAttemptAt > LOGIN_WINDOW_MS) ipLoginAttempts.delete(k);
    }
  }
}

function checkBucketLimit(map, key, maxAttempts, now) {
  const entry = map.get(key);
  if (!entry) return { allowed: true };
  if (now - entry.firstAttemptAt > LOGIN_WINDOW_MS) {
    map.delete(key);
    return { allowed: true };
  }
  if (entry.count >= maxAttempts) {
    const retryAfterSec = Math.ceil((LOGIN_WINDOW_MS - (now - entry.firstAttemptAt)) / 1000);
    return { allowed: false, retryAfterSec };
  }
  return { allowed: true };
}

function incrementBucket(map, key, now) {
  const entry = map.get(key);
  if (!entry || now - entry.firstAttemptAt > LOGIN_WINDOW_MS) {
    map.set(key, { count: 1, firstAttemptAt: now });
  } else {
    entry.count += 1;
  }
}

function checkLoginRateLimit(ip, username) {
  const now = Date.now();
  pruneLoginAttempts(now);
  const ipCheck = checkBucketLimit(ipLoginAttempts, String(ip), MAX_IP_LOGIN_ATTEMPTS, now);
  if (!ipCheck.allowed) return ipCheck;

  const key = `${ip}|${String(username || '').toLowerCase()}`;
  return checkBucketLimit(loginAttempts, key, MAX_LOGIN_ATTEMPTS, now);
}

function recordFailedLoginAttempt(ip, username) {
  const now = Date.now();
  pruneLoginAttempts(now);
  const key = `${ip}|${String(username || '').toLowerCase()}`;
  incrementBucket(loginAttempts, key, now);
  incrementBucket(ipLoginAttempts, String(ip), now);
}

function clearFailedLoginAttempts(ip, username) {
  const key = `${ip}|${String(username || '').toLowerCase()}`;
  loginAttempts.delete(key);
}

function authenticateUser(username, password, req) {
  const db = getDb();
  const ip = getClientIp(req);
  const cleanUser = String(username || '').trim();

  const rate = checkLoginRateLimit(ip, cleanUser);
  if (!rate.allowed) {
    return {
      ok: false,
      status: 429,
      error: `Demasiados intentos fallidos. Intenta nuevamente en ${Math.ceil(rate.retryAfterSec / 60)} minuto(s).`
    };
  }

  const row = db
    .prepare('SELECT * FROM users WHERE username = ? COLLATE NOCASE')
    .get(cleanUser);

  if (!row || !verifyPassword(password, row.password_hash)) {
    recordFailedLoginAttempt(ip, cleanUser);
    return { ok: false, status: 401, error: 'Usuario o contraseña incorrectos.' };
  }

  if (!row.is_active) {
    return {
      ok: false,
      status: 403,
      error: 'Tu perfil está desactivado. Contacta al administrador.'
    };
  }

  clearFailedLoginAttempts(ip, cleanUser);
  pruneExpiredSessions();

  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(token);
  const now = new Date().toISOString();
  const expiresAt = new Date(Date.now() + getSessionTtlMs()).toISOString();
  const userAgent = String(req?.headers?.['user-agent'] || '').slice(0, 240);

  runTransaction(db, () => {
    db.prepare(`
      INSERT INTO sessions (token_hash, user_id, expires_at, ip_address, user_agent, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(tokenHash, row.id, expiresAt, ip, userAgent, now);

    db.prepare('UPDATE users SET last_login_at = ?, last_seen_at = ?, updated_at = ? WHERE id = ?').run(
      now,
      now,
      now,
      row.id
    );
    markUserActivityNow(row.id);

    recordAuditLog({
      actor: { id: row.id, username: row.username, fullName: row.full_name },
      action: 'LOGIN',
      entityType: 'session',
      entityId: row.id,
      entityLabel: `${row.full_name} (@${row.username})`,
      changes: { role: row.role },
      ipAddress: ip
    });
  });

  const user = formatPublicUser({ ...row, last_login_at: now, last_seen_at: now });
  return { ok: true, token, expiresAt, user };
}

function getSessionFromRequest(req) {
  const cookies = parseCookies(req);
  const token = cookies[SESSION_COOKIE_NAME];
  if (!token) return null;

  const db = getDb();
  const tokenHash = hashToken(token);
  const row = db
    .prepare(`
      SELECT
        s.token_hash,
        s.expires_at,
        u.id,
        u.username,
        u.full_name,
        u.role,
        u.is_active,
        u.created_by,
        u.created_at,
        u.updated_at,
        u.last_login_at,
        u.last_seen_at
      FROM sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ?
    `)
    .get(tokenHash);

  if (!row) return null;

  if (!row.is_active || new Date(row.expires_at).getTime() <= Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    return null;
  }

  return {
    tokenHash,
    user: formatPublicUser(row)
  };
}

function revokeSessionFromRequest(req) {
  const session = getSessionFromRequest(req);
  if (!session) return false;
  const db = getDb();
  const ip = getClientIp(req);
  runTransaction(db, () => {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(session.tokenHash);
    recordAuditLog({
      actor: session.user,
      action: 'LOGOUT',
      entityType: 'session',
      entityId: session.user.id,
      entityLabel: `${session.user.fullName} (@${session.user.username})`,
      changes: null,
      ipAddress: ip
    });
  });
  return true;
}

function requireAuth(req, res, next) {
  const session = getSessionFromRequest(req);
  if (!session) {
    return res.status(401).json({ error: 'Sesión requerida o expirada. Inicia sesión.' });
  }
  const lastSeenAt = touchUserLastSeen(session.user.id, { minIntervalMs: 60 * 1000 });
  req.user = lastSeenAt ? { ...session.user, lastSeenAt } : session.user;
  req.sessionTokenHash = session.tokenHash;
  next();
}

function requireRole(...roles) {
  return (req, res, next) => {
    const checkRole = () => {
      if (!roles.includes(req.user.role)) {
        return res.status(403).json({
          error: 'No tienes permisos suficientes para realizar esta acción.'
        });
      }
      next();
    };

    if (!req.user) {
      return requireAuth(req, res, checkRole);
    }
    return checkRole();
  };
}

module.exports = {
  authenticateUser,
  getSessionFromRequest,
  revokeSessionFromRequest,
  requireAuth,
  requireRole
};
