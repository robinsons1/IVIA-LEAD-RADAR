const express = require('express');
const { getClientIp } = require('../../auth/security');
const { requireAuth, requireRole } = require('../../services/authService');
const { loadLeads, loadLeadById } = require('../../storage/repositories/leadsRepo');
const { loadProgress } = require('../../storage/repositories/progressRepo');
const { listAuditLogs } = require('../../storage/repositories/auditLogsRepo');
const {
  upsertLead,
  updateLeadCrm,
  updateLeadFull,
  rescoreAndMigrateLeads,
  deleteLead,
  clearLeads
} = require('../../services/leadService');
const { auditBusinessWebsite } = require('../../domain/auditor/websiteAuditor');
const { scoreAndBuildPitch } = require('../../domain/scoring/leadScorer');
const { computeStats } = require('../../domain/leadStats');
const { getJobStatus } = require('../../scraper/mapsScraper');
const { broadcastEvent } = require('../sseHub');

const router = express.Router();

router.get('/api/leads', requireAuth, (req, res) => {
  const leads = loadLeads();
  res.json({
    leads,
    stats: computeStats(leads),
    job: getJobStatus(),
    progress: loadProgress()
  });
});

router.get('/api/leads/:id/activity', requireAuth, (req, res) => {
  const existing = loadLeadById(req.params.id);
  if (!existing) {
    return res.status(404).json({ error: 'Prospecto no encontrado' });
  }
  const result = listAuditLogs({ entityId: req.params.id, limit: 50, offset: 0 });
  res.json({ ok: true, logs: result.logs });
});

router.post('/api/audit-single', requireRole('admin', 'operador'), async (req, res) => {
  try {
    const {
      name = 'Empresa Prospecto',
      category = 'Empresa',
      city = 'Bogotá',
      phone = '',
      website = ''
    } = req.body || {};

    const audit = await auditBusinessWebsite(website);
    const rawLead = {
      name: name.trim() || website || 'Empresa Auditada',
      category: category.trim() || 'Servicios',
      searchQuery: 'Auditoría Manual',
      city: city.trim() || 'Colombia',
      address: city.trim() || 'Colombia',
      phone: phone.trim(),
      website: website.trim(),
      rating: 4.5,
      reviewsCount: 10,
      mapsUrl: ''
    };

    const scored = scoreAndBuildPitch(rawLead, audit);
    const { lead, isNew, auditChange } = upsertLead(
      { ...rawLead, ...scored, audit },
      {
        source: 'manual',
        markUnread: true,
        actor: req.user,
        ipAddress: getClientIp(req)
      }
    );
    broadcastEvent({
      type: 'lead',
      lead,
      isNew,
      auditChange: auditChange || null,
      job: getJobStatus()
    });

    res.json({ ok: true, lead, auditChange: auditChange || null });
  } catch (err) {
    console.error('[AUDIT-SINGLE] Error:', err.message);
    res.status(500).json({ error: 'Error interno al auditar el negocio.' });
  }
});

router.post('/api/leads/rescore', requireRole('admin'), (req, res) => {
  try {
    const result = rescoreAndMigrateLeads({
      actor: req.user,
      ipAddress: getClientIp(req)
    });
    res.json({ ok: true, total: result.total, stats: computeStats(result.leads), leads: result.leads });
  } catch (err) {
    console.error('[RESCORE] Error:', err.message);
    res.status(500).json({ error: 'Error interno al recalcular prospectos.' });
  }
});

router.patch('/api/leads/:id', requireRole('admin', 'operador'), (req, res) => {
  const updated = updateLeadCrm(req.params.id, req.body || {}, {
    actor: req.user,
    ipAddress: getClientIp(req)
  });
  if (!updated) {
    return res.status(404).json({ error: 'Prospecto no encontrado' });
  }
  broadcastEvent({
    type: 'lead',
    lead: updated,
    isNew: false,
    auditChange: null,
    job: getJobStatus()
  });
  res.json({ ok: true, lead: updated });
});

router.post('/api/leads/:id/reaudit', requireRole('admin', 'operador'), async (req, res) => {
  try {
    const existing = loadLeadById(req.params.id);
    if (!existing) {
      return res.status(404).json({ error: 'Prospecto no encontrado' });
    }

    const prevHistoryLen = Array.isArray(existing.auditHistory) ? existing.auditHistory.length : 0;
    const freshAudit = await auditBusinessWebsite(existing.website || '');
    const scored = scoreAndBuildPitch(existing, freshAudit);
    const updated = updateLeadFull(
      existing.id,
      {
        ...scored,
        audit: freshAudit
      },
      {
        source: 'reaudit',
        markUnread: false,
        actor: req.user,
        ipAddress: getClientIp(req)
      }
    );

    const newHistoryLen = Array.isArray(updated.auditHistory) ? updated.auditHistory.length : 0;
    const auditChange = newHistoryLen > prevHistoryLen ? updated.lastAuditChange : null;

    broadcastEvent({
      type: 'lead',
      lead: updated,
      isNew: false,
      auditChange: auditChange || null,
      job: getJobStatus()
    });
    res.json({ ok: true, lead: updated, auditChange: auditChange || null });
  } catch (err) {
    console.error('[REAUDIT] Error:', err.message);
    res.status(500).json({ error: 'Error interno al re-auditar el sitio.' });
  }
});

router.delete('/api/leads/:id', requireRole('admin'), (req, res) => {
  const deleted = deleteLead(req.params.id, {
    actor: req.user,
    ipAddress: getClientIp(req)
  });
  if (!deleted) {
    return res.status(404).json({ error: 'Prospecto no encontrado' });
  }
  broadcastEvent({ type: 'lead_deleted', id: req.params.id });
  res.json({ ok: true });
});

router.delete('/api/leads', requireRole('admin'), (req, res) => {
  clearLeads({
    actor: req.user,
    ipAddress: getClientIp(req)
  });
  broadcastEvent({ type: 'leads_cleared' });
  res.json({ ok: true });
});

module.exports = router;
