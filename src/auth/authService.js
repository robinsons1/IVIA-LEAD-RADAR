const crypto = require('crypto');
const { getDb, runTransaction, recordAuditLog } = require('../storage/sqlite');

const SESSION_COOKIE_NAME = 'crm_ivia_session';
const VALID_ROLES = ['admin', 'operador', 'visor'];
const USERNAME_REGEX = /^[a-zA-Z0-9._-]{3,32}$/;

const loginAttempts = new Map();
const ipLoginAttempts = new Map();
const MAX_LOGIN_ATTEMPTS = 7;
const MAX_IP_LOGIN_ATTEMPTS = 20;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;

function getSessionTtlMs() {
  const hours = Number(process.env.SESSION_TTL_HOURS) || 168;
  return Math.max(1, hours) * 60 * 60 * 1000;
}

function getOperatorMaxScrape() {
  const val = Number(process.env.OPERATOR_MAX_SCRAPE_RESULTS);
  return Number.isFinite(val) && val > 0 ? Math.min(100, Math.floor(val)) : 20;
}

function getAdminMaxScrape() {
  const val = Number(process.env.ADMIN_MAX_SCRAPE_RESULTS);
  return Number.isFinite(val) && val > 0 ? Math.min(200, Math.floor(val)) : 100;
}

function getClientIp(req) {
  if (!req) return 'unknown';
  const cfIp = req.headers?.['cf-connecting-ip'];
  if (typeof cfIp === 'string' && cfIp.trim()) {
    return cfIp.trim();
  }
  const xff = req.headers?.['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || req.ip || 'unknown';
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, hashHex] = storedHash.split(':');
  if (!salt || !hashHex) return false;
  try {
    const derived = crypto.scryptSync(String(password), salt, 64);
    const storedBuf = Buffer.from(hashHex, 'hex');
    if (derived.length !== storedBuf.length) return false;
    return crypto.timingSafeEqual(derived, storedBuf);
  } catch (_) {
    return false;
  }
}

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

function parseCookies(req) {
  const header = req?.headers?.cookie;
  const cookies = {};
  if (!header) return cookies;
  const parts = header.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      cookies[key] = decodeURIComponent(val);
    } catch (_) {
      cookies[key] = val;
    }
  }
  return cookies;
}

function shouldUseSecureCookie(req) {
  if (process.env.COOKIE_SECURE === 'true') return true;
  if (process.env.COOKIE_SECURE === 'false') return false;
  const proto = String(req?.headers?.['x-forwarded-proto'] || '').toLowerCase();
  return Boolean(req?.secure || proto === 'https');
}

function setSessionCookie(res, req, token, expiresAtIso) {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Expires=${new Date(expiresAtIso).toUTCString()}`
  ];
  if (shouldUseSecureCookie(req)) {
    parts.push('Secure');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(res, req) {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT'
  ];
  if (shouldUseSecureCookie(req)) {
    parts.push('Secure');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function formatPublicUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    username: row.username,
    fullName: row.full_name,
    role: row.role,
    isActive: Boolean(row.is_active),
    createdBy: row.created_by || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastLoginAt: row.last_login_at || null,
    lastSeenAt: row.last_seen_at || row.last_login_at || null
  };
}

const lastSeenTouchCache = new Map();
const lastAccessLogCache = new Map();

function touchUserLastSeen(userId, options = {}) {
  if (!userId) return null;
  const uid = String(userId);
  const minIntervalMs = Number(options.minIntervalMs) || 0;
  const nowMs = Date.now();
  const prevMs = lastSeenTouchCache.get(uid) || 0;

  if (minIntervalMs > 0 && prevMs && nowMs - prevMs < minIntervalMs) {
    return new Date(prevMs).toISOString();
  }

  const nowIso = new Date(nowMs).toISOString();
  const db = getDb();
  db.prepare('UPDATE users SET last_seen_at = ? WHERE id = ?').run(nowIso, uid);
  lastSeenTouchCache.set(uid, nowMs);
  return nowIso;
}

function recordCrmAccessIfDue(user, ipAddress = null, options = {}) {
  if (!user || !user.id) return false;
  const uid = String(user.id);
  const minIntervalMs = Number(options.minIntervalMs) || 30 * 60 * 1000;
  const nowMs = Date.now();

  let prevMs = lastAccessLogCache.get(uid) || 0;
  if (!prevMs) {
    const db = getDb();
    const row = db
      .prepare(
        `SELECT created_at
         FROM audit_logs
         WHERE user_id = ? AND action IN ('CRM_ACCESS', 'LOGIN')
         ORDER BY id DESC
         LIMIT 1`
      )
      .get(uid);
    if (row?.created_at) {
      const parsed = Date.parse(row.created_at);
      if (Number.isFinite(parsed)) {
        prevMs = parsed;
        lastAccessLogCache.set(uid, parsed);
      }
    }
  }

  if (prevMs && nowMs - prevMs < minIntervalMs) {
    return false;
  }

  recordAuditLog({
    actor: user,
    action: 'CRM_ACCESS',
    entityType: 'session',
    entityId: uid,
    entityLabel: `${user.fullName} (@${user.username})`,
    changes: { detalle: 'Abrió el CRM' },
    ipAddress
  });
  lastAccessLogCache.set(uid, nowMs);
  return true;
}

function getUserLimits(user) {
  const role = user?.role || 'visor';
  const isAdmin = role === 'admin';
  const canEdit = role === 'admin' || role === 'operador';
  const canScrape = role === 'admin' || role === 'operador';
  const maxScrapeResults = isAdmin
    ? getAdminMaxScrape()
    : role === 'operador'
    ? getOperatorMaxScrape()
    : 0;
  return {
    maxScrapeResults,
    canScrape,
    canEdit,
    canDelete: isAdmin,
    canExport: canEdit,
    isAdmin,
    forceHeadless: process.env.FORCE_HEADLESS === 'true'
  };
}

function ensureInitialAdmin() {
  const db = getDb();
  const row = db.prepare('SELECT COUNT(*) AS cnt FROM users').get();
  if ((row?.cnt || 0) > 0) return;

  const username = (process.env.ADMIN_USERNAME || 'robinson').trim();
  const fullName = (process.env.ADMIN_FULL_NAME || 'Robinson Segura').trim();
  const rawPassword = process.env.ADMIN_PASSWORD || 'IngversiaAdmin2026!';

  if (!process.env.ADMIN_PASSWORD) {
    console.warn(
      '[AUTH] ⚠️ ADMIN_PASSWORD no está definido en .env. Usando clave inicial temporal para "robinson"; cámbiala apenas ingreses.'
    );
  }

  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  const passwordHash = hashPassword(rawPassword);

  runTransaction(db, () => {
    db.prepare(`
      INSERT INTO users (
        id, username, full_name, role, password_hash, is_active, created_by, created_at, updated_at
      ) VALUES (?, ?, ?, 'admin', ?, 1, 'sistema', ?, ?)
    `).run(id, username, fullName, passwordHash, now, now);

    recordAuditLog({
      actor: { id, username, fullName },
      action: 'USER_CREATE',
      entityType: 'user',
      entityId: id,
      entityLabel: `${fullName} (@${username})`,
      changes: { role: 'admin', initialSeed: true },
      ipAddress: '127.0.0.1'
    });
  });

  console.log(`[AUTH] Usuario administrador inicial creado: @${username}`);
}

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
    lastSeenTouchCache.set(String(row.id), Date.now());
    lastAccessLogCache.set(String(row.id), Date.now());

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

function listUsers() {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM users ORDER BY created_at ASC')
    .all();
  return rows.map(formatPublicUser);
}

function listUsersWithActivity() {
  const users = listUsers();
  if (users.length === 0) return [];

  const db = getDb();
  const countRows = db
    .prepare(
      `SELECT user_id, action, COUNT(*) AS cnt
       FROM audit_logs
       WHERE user_id IS NOT NULL
       GROUP BY user_id, action`
    )
    .all();

  const countsByUser = new Map();
  for (const row of countRows) {
    const uid = String(row.user_id);
    if (!countsByUser.has(uid)) countsByUser.set(uid, {});
    countsByUser.get(uid)[row.action] = Number(row.cnt) || 0;
  }

  const latestRows = db
    .prepare(
      `SELECT a.user_id, a.action, a.entity_label, a.created_at
       FROM audit_logs a
       INNER JOIN (
         SELECT user_id, MAX(id) AS max_id
         FROM audit_logs
         WHERE user_id IS NOT NULL
         GROUP BY user_id
       ) latest ON a.id = latest.max_id`
    )
    .all();

  const latestByUser = new Map();
  for (const row of latestRows) {
    latestByUser.set(String(row.user_id), {
      action: row.action,
      entityLabel: row.entity_label || '',
      createdAt: row.created_at
    });
  }

  return users.map((user) => {
    const counts = countsByUser.get(String(user.id)) || {};
    const totalActions = Object.values(counts).reduce((acc, n) => acc + (Number(n) || 0), 0);
    return {
      ...user,
      activity: {
        totalActions,
        crmVisits: (counts.CRM_ACCESS || 0) + (counts.LOGIN || 0),
        messagesSent: counts.LEAD_CONTACT_RECORDED || 0,
        crmUpdates: (counts.LEAD_UPDATE_CRM || 0) + (counts.LEAD_EDIT_INFO || 0),
        reaudits: counts.LEAD_REAUDIT || 0,
        searches: counts.SCRAPE_START || 0,
        leadsCreated: counts.LEAD_CREATE || 0,
        exports: (counts.EXPORT_XLSX || 0) + (counts.EXPORT_CSV || 0),
        lastAction: latestByUser.get(String(user.id)) || null
      }
    };
  });
}

function createUser({ username, fullName, password, role = 'operador' }, actor, ipAddress = null) {
  const db = getDb();
  const cleanUser = String(username || '').trim();
  const cleanName = String(fullName || '').trim();
  const cleanRole = String(role || 'operador').trim().toLowerCase();

  if (!USERNAME_REGEX.test(cleanUser)) {
    throw Object.assign(
      new Error('El usuario debe tener entre 3 y 32 caracteres (letras, números, punto, guion o guion bajo).'),
      { status: 400 }
    );
  }
  if (cleanName.length < 2) {
    throw Object.assign(new Error('Ingresa el nombre completo del perfil.'), { status: 400 });
  }
  if (!password || String(password).length < 6) {
    throw Object.assign(new Error('La contraseña debe tener al menos 6 caracteres.'), { status: 400 });
  }
  if (!VALID_ROLES.includes(cleanRole)) {
    throw Object.assign(new Error('Rol inválido. Usa admin, operador o visor.'), { status: 400 });
  }

  const existing = db.prepare('SELECT id FROM users WHERE username = ? COLLATE NOCASE').get(cleanUser);
  if (existing) {
    throw Object.assign(new Error(`El usuario "@${cleanUser}" ya existe.`), { status: 409 });
  }

  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  const passwordHash = hashPassword(password);

  runTransaction(db, () => {
    db.prepare(`
      INSERT INTO users (
        id, username, full_name, role, password_hash, is_active, created_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?)
    `).run(id, cleanUser, cleanName, cleanRole, passwordHash, actor?.username || 'admin', now, now);

    recordAuditLog({
      actor,
      action: 'USER_CREATE',
      entityType: 'user',
      entityId: id,
      entityLabel: `${cleanName} (@${cleanUser})`,
      changes: { role: cleanRole, isActive: true },
      ipAddress
    });
  });

  const created = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  return formatPublicUser(created);
}

function updateUser(id, updates, actor, ipAddress = null) {
  const db = getDb();
  const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(String(id));
  if (!existing) {
    throw Object.assign(new Error('Perfil no encontrado.'), { status: 404 });
  }

  const nextFullName =
    typeof updates.fullName === 'string' && updates.fullName.trim().length >= 2
      ? updates.fullName.trim()
      : existing.full_name;
  const nextRole =
    typeof updates.role === 'string'
      ? updates.role.trim().toLowerCase()
      : existing.role;
  const nextActive =
    typeof updates.isActive === 'boolean' ? (updates.isActive ? 1 : 0) : existing.is_active;

  if (!VALID_ROLES.includes(nextRole)) {
    throw Object.assign(new Error('Rol inválido.'), { status: 400 });
  }

  if (existing.id === actor?.id && nextActive === 0) {
    throw Object.assign(new Error('No puedes desactivar tu propio usuario administrador.'), { status: 400 });
  }

  const activeAdminCount =
    db.prepare("SELECT COUNT(*) AS cnt FROM users WHERE role = 'admin' AND is_active = 1").get()?.cnt || 0;
  const wasActiveAdmin = existing.role === 'admin' && existing.is_active === 1;
  const willBeActiveAdmin = nextRole === 'admin' && nextActive === 1;
  if (wasActiveAdmin && !willBeActiveAdmin && activeAdminCount <= 1) {
    throw Object.assign(new Error('Debe quedar al menos un administrador activo en el sistema.'), { status: 400 });
  }

  const hasNewPassword = typeof updates.password === 'string' && updates.password.length > 0;
  if (hasNewPassword && updates.password.length < 6) {
    throw Object.assign(new Error('La nueva contraseña debe tener al menos 6 caracteres.'), { status: 400 });
  }

  const now = new Date().toISOString();
  const nextPasswordHash = hasNewPassword ? hashPassword(updates.password) : existing.password_hash;
  const changes = {};
  if (nextFullName !== existing.full_name) {
    changes.fullName = { before: existing.full_name, after: nextFullName };
  }
  if (nextRole !== existing.role) {
    changes.role = { before: existing.role, after: nextRole };
  }
  if (nextActive !== existing.is_active) {
    changes.isActive = { before: Boolean(existing.is_active), after: Boolean(nextActive) };
  }
  if (hasNewPassword) {
    changes.passwordReset = true;
  }

  runTransaction(db, () => {
    db.prepare(`
      UPDATE users
      SET full_name = ?, role = ?, password_hash = ?, is_active = ?, updated_at = ?
      WHERE id = ?
    `).run(nextFullName, nextRole, nextPasswordHash, nextActive, now, existing.id);

    if (nextActive === 0 || hasNewPassword || nextRole !== existing.role) {
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(existing.id);
    }

    if (Object.keys(changes).length > 0) {
      const action =
        nextActive !== existing.is_active
          ? nextActive === 1
            ? 'USER_ENABLE'
            : 'USER_DISABLE'
          : 'USER_UPDATE';
      recordAuditLog({
        actor,
        action,
        entityType: 'user',
        entityId: existing.id,
        entityLabel: `${nextFullName} (@${existing.username})`,
        changes,
        ipAddress
      });
    }
  });

  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(existing.id);
  return formatPublicUser(updated);
}

function getPrimaryAdminUser() {
  const db = getDb();
  const row = db
    .prepare("SELECT * FROM users WHERE role = 'admin' AND is_active = 1 ORDER BY created_at ASC LIMIT 1")
    .get();
  return formatPublicUser(row);
}

function changeOwnPassword(
  userId,
  currentPassword,
  newPassword,
  actor,
  ipAddress = null,
  currentSessionTokenHash = null
) {
  const db = getDb();
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(String(userId));
  if (!row) {
    throw Object.assign(new Error('Usuario no encontrado.'), { status: 404 });
  }
  if (!verifyPassword(currentPassword, row.password_hash)) {
    throw Object.assign(new Error('La contraseña actual es incorrecta.'), { status: 400 });
  }
  if (!newPassword || String(newPassword).length < 6) {
    throw Object.assign(new Error('La nueva contraseña debe tener al menos 6 caracteres.'), { status: 400 });
  }

  const now = new Date().toISOString();
  const nextHash = hashPassword(newPassword);
  runTransaction(db, () => {
    db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(nextHash, now, row.id);
    if (currentSessionTokenHash) {
      db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').run(
        row.id,
        currentSessionTokenHash
      );
    } else {
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(row.id);
    }
    recordAuditLog({
      actor,
      action: 'PASSWORD_CHANGE',
      entityType: 'user',
      entityId: row.id,
      entityLabel: `${row.full_name} (@${row.username})`,
      changes: { selfService: true },
      ipAddress
    });
  });
}

module.exports = {
  SESSION_COOKIE_NAME,
  VALID_ROLES,
  getClientIp,
  getUserLimits,
  ensureInitialAdmin,
  getPrimaryAdminUser,
  authenticateUser,
  getSessionFromRequest,
  touchUserLastSeen,
  recordCrmAccessIfDue,
  revokeSessionFromRequest,
  setSessionCookie,
  clearSessionCookie,
  requireAuth,
  requireRole,
  listUsers,
  listUsersWithActivity,
  createUser,
  updateUser,
  changeOwnPassword
};
