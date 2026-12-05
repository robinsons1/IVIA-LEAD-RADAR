const crypto = require('crypto');
const cors = require('cors');

function applyCorsIfConfigured(app) {
  const allowedOrigins = (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  if (allowedOrigins.length > 0) {
    app.use(
      cors({
        origin(origin, cb) {
          if (!origin || allowedOrigins.includes(origin)) return cb(null, true);
          return cb(new Error('Origen no permitido por CORS'));
        },
        credentials: true
      })
    );
  }
}

// Cabeceras defensivas HTTP (OWASP A05)
function securityHeadersMiddleware(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com data:",
      "img-src 'self' data: https:",
      "connect-src 'self'",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'"
    ].join('; ')
  );
  const proto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  if (req.secure || proto === 'https') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
}

// Validación CSRF Origin/Referer en rutas mutadoras /api/*
function csrfOriginMiddleware(req, res, next) {
  if (!['POST', 'PATCH', 'PUT', 'DELETE'].includes(req.method)) return next();
  if (req.path === '/internal/snapshot') return next();

  const expectedHost = req.get('host');
  const origin = req.get('origin');
  const referer = req.get('referer');

  if (origin) {
    try {
      if (new URL(origin).host !== expectedHost) {
        return res.status(403).json({ error: 'Solicitud bloqueada por validación de origen (CSRF).' });
      }
    } catch (_) {
      return res.status(403).json({ error: 'Origen inválido.' });
    }
  } else if (referer) {
    try {
      if (new URL(referer).host !== expectedHost) {
        return res.status(403).json({ error: 'Referrer inválido (CSRF).' });
      }
    } catch (_) {
      return res.status(403).json({ error: 'Referrer inválido.' });
    }
  }
  next();
}

function isPrivateOrTailscaleAddress(rawIp) {
  const ip = String(rawIp || '').replace(/^::ffff:/, '').trim();
  if (!ip) return false;
  if (ip === '127.0.0.1' || ip === '::1' || ip === 'localhost') return true;
  if (ip.startsWith('10.') || ip.startsWith('192.168.')) return true;
  const parts = ip.split('.').map(Number);
  if (parts.length === 4 && parts.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)) {
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true;
  }
  return false;
}

function timingSafeEqualsStr(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

module.exports = {
  applyCorsIfConfigured,
  securityHeadersMiddleware,
  csrfOriginMiddleware,
  isPrivateOrTailscaleAddress,
  timingSafeEqualsStr
};
