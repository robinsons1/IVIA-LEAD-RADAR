const express = require('express');
const { getClientIp } = require('../../auth/security');
const { requireAuth, requireRole } = require('../../services/authService');
const {
  listTemplatesForUser,
  createTemplate,
  updateTemplate,
  deleteTemplate
} = require('../../storage/repositories/templatesRepo');

const router = express.Router();

router.get('/api/templates', requireAuth, (req, res) => {
  res.json({ ok: true, templates: listTemplatesForUser(req.user.id) });
});

router.post('/api/templates', requireRole('admin', 'operador'), (req, res) => {
  try {
    const tpl = createTemplate(req.body || {}, req.user, getClientIp(req));
    res.status(201).json({ ok: true, template: tpl });
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message });
  }
});

router.patch('/api/templates/:id', requireRole('admin', 'operador'), (req, res) => {
  try {
    const tpl = updateTemplate(req.params.id, req.body || {}, req.user, getClientIp(req));
    res.json({ ok: true, template: tpl });
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message });
  }
});

router.delete('/api/templates/:id', requireRole('admin', 'operador'), (req, res) => {
  try {
    deleteTemplate(req.params.id, req.user, getClientIp(req));
    res.json({ ok: true });
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message });
  }
});

module.exports = router;
