const express = require('express');
const {
  getClientIp,
  getUserLimits,
  setSessionCookie,
  clearSessionCookie
} = require('../../auth/security');
const {
  authenticateUser,
  getSessionFromRequest,
  revokeSessionFromRequest,
  requireAuth
} = require('../../services/authService');
const {
  touchUserLastSeen,
  recordCrmAccessIfDue
} = require('../../services/userActivityService');
const { changeOwnPassword } = require('../../services/userAdminService');

const router = express.Router();

router.post('/api/auth/login', (req, res) => {
  const { username = '', password = '' } = req.body || {};
  if (!String(username).trim() || !String(password)) {
    return res.status(400).json({ error: 'Ingresa tu usuario y contraseña.' });
  }

  const result = authenticateUser(username, password, req);
  if (!result.ok) {
    return res.status(result.status).json({ error: result.error });
  }

  setSessionCookie(res, req, result.token, result.expiresAt);
  return res.json({
    ok: true,
    user: result.user,
    limits: getUserLimits(result.user)
  });
});

router.post('/api/auth/logout', (req, res) => {
  revokeSessionFromRequest(req);
  clearSessionCookie(res, req);
  res.json({ ok: true });
});

router.get('/api/auth/me', (req, res) => {
  const session = getSessionFromRequest(req);
  if (!session) {
    return res.status(401).json({ error: 'No autenticado.' });
  }
  const lastSeenAt = touchUserLastSeen(session.user.id, { minIntervalMs: 0 });
  recordCrmAccessIfDue(session.user, getClientIp(req));
  return res.json({
    ok: true,
    user: {
      ...session.user,
      lastSeenAt: lastSeenAt || session.user.lastSeenAt
    },
    limits: getUserLimits(session.user)
  });
});

router.post('/api/auth/change-password', requireAuth, (req, res) => {
  try {
    const { currentPassword = '', newPassword = '' } = req.body || {};
    changeOwnPassword(
      req.user.id,
      currentPassword,
      newPassword,
      req.user,
      getClientIp(req),
      req.sessionTokenHash
    );
    res.json({ ok: true, message: 'Contraseña actualizada correctamente.' });
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message });
  }
});

module.exports = router;
