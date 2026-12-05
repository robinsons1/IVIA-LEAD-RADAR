const express = require('express');
const { getClientIp, getUserLimits } = require('../../auth/security');
const { requireAuth, requireRole } = require('../../services/authService');
const { loadProgress } = require('../../storage/repositories/progressRepo');
const { recordAuditLog } = require('../../storage/repositories/auditLogsRepo');
const {
  runLeadPipeline,
  getJobStatus,
  requestStopJob
} = require('../../scraper/mapsScraper');
const { broadcastEvent, registerSseClient } = require('../sseHub');

const router = express.Router();

router.get('/api/scrape/stream', requireAuth, (req, res) => {
  registerSseClient(req, res, {
    type: 'init',
    job: getJobStatus(),
    progress: loadProgress()
  });
});

router.post('/api/scrape/start', requireRole('admin', 'operador'), (req, res) => {
  const status = getJobStatus();
  if (status.running) {
    const ownerName = status.startedBy?.fullName || status.startedBy?.username || 'otro usuario';
    return res.status(409).json({
      error: `Ya hay una búsqueda en curso iniciada por ${ownerName}. Espera a que finalice para cuidar la RAM del servidor.`,
      job: status
    });
  }

  const limits = getUserLimits(req.user);
  const {
    query = 'Odontólogos',
    location = 'Chapinero, Bogotá',
    maxResults = 15,
    auditWebsites = true,
    headless = true,
    resume = false
  } = req.body || {};

  const requestedLimit = Number(maxResults) || 15;
  if (requestedLimit < 1 || requestedLimit > limits.maxScrapeResults) {
    return res.status(400).json({
      error: `Tu perfil permite máximo ${limits.maxScrapeResults} prospectos por búsqueda para proteger la memoria del servidor.`
    });
  }

  const ipAddress = getClientIp(req);
  recordAuditLog({
    actor: req.user,
    action: 'SCRAPE_START',
    entityType: 'scrape',
    entityLabel: `${String(query).trim()} en ${String(location).trim()}`,
    changes: { maxResults: requestedLimit, auditWebsites: auditWebsites !== false },
    ipAddress
  });

  runLeadPipeline(
    {
      query,
      location,
      maxResults: requestedLimit,
      auditWebsites,
      headless,
      resume,
      actor: req.user,
      ipAddress
    },
    (event) => broadcastEvent(event)
  )
    .then((results) => {
      recordAuditLog({
        actor: req.user,
        action: 'SCRAPE_COMPLETE',
        entityType: 'scrape',
        entityLabel: `${String(query).trim()} en ${String(location).trim()}`,
        changes: {
          totalAnalizados: Array.isArray(results) ? results.length : 0,
          maxResults: requestedLimit
        },
        ipAddress
      });
    })
    .catch((err) => {
      broadcastEvent({
        type: 'log',
        level: 'error',
        message: `Error en la búsqueda: ${err.message}`,
        timestamp: new Date().toISOString()
      });
    });

  res.json({
    ok: true,
    message: `Búsqueda iniciada por ${req.user.fullName}: "${query} en ${location}" (máx. ${requestedLimit})`,
    job: getJobStatus()
  });
});

router.post('/api/scrape/stop', requireRole('admin', 'operador'), (req, res) => {
  const status = getJobStatus();
  if (!status.running) {
    return res.json({ ok: false, message: 'No hay ninguna búsqueda en curso.' });
  }

  if (req.user.role !== 'admin' && status.startedBy?.id && status.startedBy.id !== req.user.id) {
    return res.status(403).json({
      error: `Solo ${status.startedBy.fullName} o un administrador puede detener esta búsqueda.`
    });
  }

  const stopped = requestStopJob();
  if (stopped) {
    recordAuditLog({
      actor: req.user,
      action: 'SCRAPE_STOP',
      entityType: 'scrape',
      entityLabel: `${status.query} en ${status.location}`,
      changes: { processed: status.processed || 0 },
      ipAddress: getClientIp(req)
    });
  }

  res.json({
    ok: stopped,
    message: stopped
      ? 'Deteniendo búsqueda y guardando progreso...'
      : 'No hay ninguna búsqueda en curso.'
  });
});

module.exports = router;
