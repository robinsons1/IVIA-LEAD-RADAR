const crypto = require('crypto');

const SESSION_COOKIE_NAME = 'crm_ivia_session';
const VALID_ROLES = ['admin', 'operador', 'visor'];
const USERNAME_REGEX = /^[a-zA-Z0-9._-]{3,32}$/;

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

module.exports = {
  SESSION_COOKIE_NAME,
  VALID_ROLES,
  USERNAME_REGEX,
  getSessionTtlMs,
  getClientIp,
  hashPassword,
  verifyPassword,
  hashToken,
  parseCookies,
  setSessionCookie,
  clearSessionCookie,
  formatPublicUser,
  getUserLimits
};
