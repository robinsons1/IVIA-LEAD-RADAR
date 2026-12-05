const express = require('express');
const { getClientIp } = require('../../auth/security');
const { requireRole } = require('../../services/authService');
const { listUsersWithActivity } = require('../../services/userActivityService');
const { createUser, updateUser } = require('../../services/userAdminService');
const { listAuditLogs } = require('../../storage/repositories/auditLogsRepo');

const router = express.Router();

router.get('/api/admin/users', requireRole('admin'), (req, res) => {
  res.json({ ok: true, users: listUsersWithActivity() });
});

router.post('/api/admin/users', requireRole('admin'), (req, res) => {
  try {
    const user = createUser(req.body || {}, req.user, getClientIp(req));
    res.status(201).json({ ok: true, user });
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message });
  }
});

router.patch('/api/admin/users/:id', requireRole('admin'), (req, res) => {
  try {
    const user = updateUser(req.params.id, req.body || {}, req.user, getClientIp(req));
    res.json({ ok: true, user });
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message });
  }
});

router.get('/api/admin/audit-logs', requireRole('admin'), (req, res) => {
  const { userId = '', action = '', entityId = '', search = '', since = '', limit = '120', offset = '0' } = req.query;
  const result = listAuditLogs({
    userId,
    action,
    entityId,
    search,
    since,
    limit: Number(limit) || 120,
    offset: Number(offset) || 0
  });
  res.json({ ok: true, total: result.total, logs: result.logs });
});

module.exports = router;
