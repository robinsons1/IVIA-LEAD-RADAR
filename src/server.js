const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const cors = require('cors');
const {
  DATA_DIR,
  loadLeads,
  loadLeadById,
  upsertLead,
  updateLeadCrm,
  updateLeadFull,
  rescoreAndMigrateLeads,
  deleteLead,
  clearLeads,
  loadProgress,
  recordAuditLog,
  listAuditLogs,
  createWalSnapshot
} = require('./storage/db');
const {
  getDb,
  backfillUnassignedHistoryToAdmin,
  listTemplatesForUser,
  createTemplate,
  updateTemplate,
  deleteTemplate
} = require('./storage/sqlite');
const {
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
} = require('./auth/authService');
const {
  getColombiaTodayStr,
  nextBusinessDay,
  isBusinessDay,
  getNonBusinessReason,
  getColombianHolidaysList,
  getNextColombianHoliday
} = require('../public/js/colombiaCalendar');
const {
  runLeadPipeline,
  getJobStatus,
  requestStopJob
} = require('./scraper/mapsScraper');
const { auditBusinessWebsite } = require('./scraper/websiteAuditor');
const { scoreAndBuildPitch } = require('./scraper/leadScorer');
const { exportLeadsToCsv, exportLeadsToExcel } = require('./export/exporter');

const app = express();
const PORT = process.env.PORT || 3000;

app.disable('x-powered-by');
app.set('trust proxy', 1);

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

// Cabeceras defensivas HTTP (OWASP A05)
app.use((req, res, next) => {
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
});

// Validación CSRF Origin/Referer en rutas mutadoras /api/*
app.use('/api', (req, res, next) => {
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
});

app.use(express.json({ limit: '2mb' }));
app.use(express.static(path.join(__dirname, '../public')));

// Clientes SSE conectados para recibir progreso y cambios en tiempo real
const sseClients = new Set();

function broadcastEvent(payload) {
  const data = `data: ${JSON.stringify(payload)}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(data);
    } catch (_) {
      sseClients.delete(res);
    }
  }
}

function isPrivateOrTailscaleAddress(rawIp) {
  const ip = String(rawIp || '').replace(/^::ffff:/, '').trim();
  if (!ip) return false;
  if (ip === '127.0.0.1' || ip === '::1' || ip === 'localhost') return true;
  if (ip.startsWith('10.') || ip.startsWith('192.168.')) return true;
  const parts = ip.split('.').map(Number);
  if (parts.length === 4 && parts.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)) {
    // 172.16.0.0/12 (Docker bridge)
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    // 100.64.0.0/10 (Tailscale CGNAT)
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

function computeStats(leads) {
  const today = getColombiaTodayStr();
  const todayIsBiz = isBusinessDay(today);
  const nextBiz = nextBusinessDay(today, true);
  const activeFollowUpLeads = leads.filter(
    (l) =>
      l.nextFollowUpAt &&
      ['contactado', 'interesado', 'propuesta'].includes(l.crmStatus)
  );
  return {
    total: leads.length,
    highPriority: leads.filter((l) => l.priority === 'ALTA').length,
    dueFollowUp: todayIsBiz
      ? activeFollowUpLeads.filter((l) => nextBusinessDay(l.nextFollowUpAt, true) <= today).length
      : 0,
    nextBusinessDayFollowUp: !todayIsBiz
      ? activeFollowUpLeads.filter((l) => nextBusinessDay(l.nextFollowUpAt, true) <= nextBiz).length
      : 0,
    noWebsite: leads.filter((l) => l.primaryOpportunity === 'NO_WEBSITE').length,
    socialOnly: leads.filter((l) => l.primaryOpportunity === 'SOCIAL_ONLY').length,
    brokenOrInsecure: leads.filter(
      (l) =>
        l.primaryOpportunity === 'BROKEN_WEB' ||
        l.primaryOpportunity === 'NO_SSL' ||
        (l.audit &&
          (l.audit.urlType === 'CUSTOM_DOMAIN' || l.audit.urlType === 'FREE_BUILDER') &&
          (!l.audit.reachable || !l.audit.hasValidSsl))
    ).length,
    genericEmail: leads.filter(
      (l) =>
        l.primaryOpportunity === 'GENERIC_EMAIL' ||
        ((l.audit?.genericEmails?.length || 0) > 0 &&
          (l.audit?.corporateEmails?.length || 0) === 0)
    ).length,
    withWhatsappMobile: leads.filter((l) => l.isWhatsappMobile).length,
    contacted: leads.filter((l) => l.crmStatus && l.crmStatus !== 'nuevo').length,
    withAuditChanges: leads.filter((l) => Boolean(l.lastAuditChange)).length,
    unreadAuditChanges: leads.filter((l) => Boolean(l.hasUnreadAuditChange)).length
  };
}

function initializeApp() {
  getDb();
  ensureInitialAdmin();
  rescoreAndMigrateLeads({ onlyIfNeeded: true });
  const primaryAdmin = getPrimaryAdminUser();
  if (primaryAdmin) {
    backfillUnassignedHistoryToAdmin(primaryAdmin);
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// RUTAS PÚBLICAS (HEALTH, AUTH, SNAPSHOT INTERNO)
// ══════════════════════════════════════════════════════════════════════════════

app.get('/api/health', (req, res) => {
  try {
    getDb();
    res.json({
      ok: true,
      service: 'ivia-crm-radar',
      uptimeSec: Math.floor(process.uptime())
    });
  } catch (err) {
    console.error('[HEALTH] Error:', err.message);
    res.status(500).json({ ok: false, error: 'Error interno del servidor' });
  }
});

app.post('/api/auth/login', (req, res) => {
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

app.post('/api/auth/logout', (req, res) => {
  revokeSessionFromRequest(req);
  clearSessionCookie(res, req);
  res.json({ ok: true });
});

app.get('/api/auth/me', (req, res) => {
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

app.post('/api/auth/change-password', requireAuth, (req, res) => {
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

// Snapshot WAL-safe local para backups automáticos (solo red interna / Tailscale + token)
app.post('/api/internal/snapshot', (req, res) => {
  const expectedToken = process.env.INTERNAL_SNAPSHOT_TOKEN || '';
  if (!expectedToken) {
    return res.status(503).json({ error: 'INTERNAL_SNAPSHOT_TOKEN no configurado en el servidor.' });
  }

  if (req.headers['cf-connecting-ip']) {
    return res.status(403).json({ error: 'Endpoint interno no disponible desde internet.' });
  }

  const remoteAddr = req.socket?.remoteAddress || req.ip;
  if (!isPrivateOrTailscaleAddress(remoteAddr)) {
    return res.status(403).json({ error: 'Acceso permitido solo desde red interna o Tailscale.' });
  }

  const providedToken = req.headers['x-snapshot-token'] || '';
  if (!timingSafeEqualsStr(providedToken, expectedToken)) {
    return res.status(403).json({ error: 'Token de snapshot inválido.' });
  }

  try {
    const snapshotsDir = path.join(DATA_DIR, 'snapshots');
    if (!fs.existsSync(snapshotsDir)) fs.mkdirSync(snapshotsDir, { recursive: true });

    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(
      now.getHours()
    )}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
    const targetFile = path.join(snapshotsDir, `crm_radar_${stamp}.sqlite`);

    const info = createWalSnapshot(targetFile);

    // Retención local en snapshots/ de 7 días (evita crecimiento infinito)
    const cutoffMs = Date.now() - 7 * 24 * 60 * 60 * 1000;
    for (const entry of fs.readdirSync(snapshotsDir)) {
      if (!entry.startsWith('crm_radar_') || !entry.endsWith('.sqlite')) continue;
      const full = path.join(snapshotsDir, entry);
      if (full === info.file) continue;
      try {
        const st = fs.statSync(full);
        if (st.mtimeMs < cutoffMs) fs.unlinkSync(full);
      } catch (_) {}
    }

    res.json({
      ok: true,
      filename: path.basename(info.file),
      file: info.file,
      sizeBytes: info.sizeBytes,
      integrity: info.integrity
    });
  } catch (err) {
    console.error('[SNAPSHOT] Error:', err.message);
    res.status(500).json({ error: 'Error interno al generar snapshot.' });
  }
});

// ══════════════════════════════════════════════════════════════════════════════
// RUTAS PROTEGIDAS DEL CRM Y PROSPECCIÓN
// ══════════════════════════════════════════════════════════════════════════════

// Stream SSE en tiempo real
app.get('/api/scrape/stream', requireAuth, (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  res.write(
    `data: ${JSON.stringify({
      type: 'init',
      job: getJobStatus(),
      progress: loadProgress()
    })}\n\n`
  );

  sseClients.add(res);
  const keepaliveTimer = setInterval(() => {
    try {
      res.write(': keepalive\n\n');
    } catch (_) {
      clearInterval(keepaliveTimer);
      sseClients.delete(res);
    }
  }, 25000);

  req.on('close', () => {
    clearInterval(keepaliveTimer);
    sseClients.delete(res);
  });
});

// Obtener todos los prospectos y métricas
app.get('/api/leads', requireAuth, (req, res) => {
  const leads = loadLeads();
  res.json({
    leads,
    stats: computeStats(leads),
    job: getJobStatus(),
    progress: loadProgress()
  });
});

// Historial de actividad de un prospecto específico
app.get('/api/leads/:id/activity', requireAuth, (req, res) => {
  const existing = loadLeadById(req.params.id);
  if (!existing) {
    return res.status(404).json({ error: 'Prospecto no encontrado' });
  }
  const result = listAuditLogs({ entityId: req.params.id, limit: 50, offset: 0 });
  res.json({ ok: true, logs: result.logs });
});

// Calendario oficial de festivos de Colombia y días hábiles
app.get('/api/holidays', requireAuth, (req, res) => {
  const today = getColombiaTodayStr();
  const defaultYear = Number(today.slice(0, 4));
  const parsedYear = Number(req.query.year);
  const year =
    Number.isInteger(parsedYear) && parsedYear >= 1900 && parsedYear <= 2200
      ? parsedYear
      : defaultYear;

  res.json({
    year,
    today,
    isTodayBusinessDay: isBusinessDay(today),
    todayNonBusinessReason: getNonBusinessReason(today),
    nextBusinessDay: nextBusinessDay(today, true),
    nextHoliday: getNextColombianHoliday(today),
    holidays: getColombianHolidaysList(year)
  });
});

// Iniciar extracción en Google Maps + Auditoría IVIA (máx 1 a la vez para proteger RAM)
app.post('/api/scrape/start', requireRole('admin', 'operador'), (req, res) => {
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

  // Lanzar en segundo plano y transmitir eventos por SSE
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

// Detener extracción activa (solo quien la lanzó o admin)
app.post('/api/scrape/stop', requireRole('admin', 'operador'), (req, res) => {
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

// Auditoría rápida individual de cualquier negocio o sitio web manual
app.post('/api/audit-single', requireRole('admin', 'operador'), async (req, res) => {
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

// Actualizar estado CRM, notas o mensaje personalizado de un prospecto
app.patch('/api/leads/:id', requireRole('admin', 'operador'), (req, res) => {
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

// Re-auditar en vivo un prospecto existente (sin perder CRM ni historial)
app.post('/api/leads/:id/reaudit', requireRole('admin', 'operador'), async (req, res) => {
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

// Recalcular score, cadencias y campos de seguimiento sobre la base local (solo admin)
app.post('/api/leads/rescore', requireRole('admin'), (req, res) => {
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

// Eliminar un prospecto (solo admin)
app.delete('/api/leads/:id', requireRole('admin'), (req, res) => {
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

// Limpiar todos los prospectos (solo admin)
app.delete('/api/leads', requireRole('admin'), (req, res) => {
  clearLeads({
    actor: req.user,
    ipAddress: getClientIp(req)
  });
  broadcastEvent({ type: 'leads_cleared' });
  res.json({ ok: true });
});

// Descargar Excel (.xlsx)
app.get('/api/export/xlsx', requireRole('admin', 'operador'), async (req, res) => {
  try {
    const leads = loadLeads();
    const filePath = await exportLeadsToExcel(leads);
    recordAuditLog({
      actor: req.user,
      action: 'EXPORT_XLSX',
      entityType: 'export',
      entityLabel: path.basename(filePath),
      changes: { exportedLeads: leads.length },
      ipAddress: getClientIp(req)
    });
    res.download(filePath, path.basename(filePath));
  } catch (err) {
    console.error('[EXPORT-XLSX] Error:', err.message);
    res.status(500).json({ error: 'Error interno al exportar Excel.' });
  }
});

// Descargar CSV (.csv)
app.get('/api/export/csv', requireRole('admin', 'operador'), (req, res) => {
  try {
    const leads = loadLeads();
    const filePath = exportLeadsToCsv(leads);
    recordAuditLog({
      actor: req.user,
      action: 'EXPORT_CSV',
      entityType: 'export',
      entityLabel: path.basename(filePath),
      changes: { exportedLeads: leads.length },
      ipAddress: getClientIp(req)
    });
    res.download(filePath, path.basename(filePath));
  } catch (err) {
    console.error('[EXPORT-CSV] Error:', err.message);
    res.status(500).json({ error: 'Error interno al exportar CSV.' });
  }
});

// ══════════════════════════════════════════════════════════════════════════════
// MENSAJES PERSONALIZADOS POR USUARIO ("MIS MENSAJES")
// ══════════════════════════════════════════════════════════════════════════════

app.get('/api/templates', requireAuth, (req, res) => {
  res.json({ ok: true, templates: listTemplatesForUser(req.user.id) });
});

app.post('/api/templates', requireRole('admin', 'operador'), (req, res) => {
  try {
    const tpl = createTemplate(req.body || {}, req.user, getClientIp(req));
    res.status(201).json({ ok: true, template: tpl });
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message });
  }
});

app.patch('/api/templates/:id', requireRole('admin', 'operador'), (req, res) => {
  try {
    const tpl = updateTemplate(req.params.id, req.body || {}, req.user, getClientIp(req));
    res.json({ ok: true, template: tpl });
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message });
  }
});

app.delete('/api/templates/:id', requireRole('admin', 'operador'), (req, res) => {
  try {
    deleteTemplate(req.params.id, req.user, getClientIp(req));
    res.json({ ok: true });
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message });
  }
});

// ══════════════════════════════════════════════════════════════════════════════
// PANEL DE ADMINISTRACIÓN: PERFILES Y BITÁCORA DE AUDITORÍA
// ══════════════════════════════════════════════════════════════════════════════

app.get('/api/admin/users', requireRole('admin'), (req, res) => {
  res.json({ ok: true, users: listUsersWithActivity() });
});

app.post('/api/admin/users', requireRole('admin'), (req, res) => {
  try {
    const user = createUser(req.body || {}, req.user, getClientIp(req));
    res.status(201).json({ ok: true, user });
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message });
  }
});

app.patch('/api/admin/users/:id', requireRole('admin'), (req, res) => {
  try {
    const user = updateUser(req.params.id, req.body || {}, req.user, getClientIp(req));
    res.json({ ok: true, user });
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message });
  }
});

app.get('/api/admin/audit-logs', requireRole('admin'), (req, res) => {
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

if (require.main === module) {
  initializeApp();
  app.listen(PORT, () => {
    console.log('\n══════════════════════════════════════════════════════════════');
    console.log(' 🚀 IVIA LEAD RADAR — CRM MULTIUSUARIO & MOTOR DE PROSPECCIÓN');
    console.log(` 🌐 Escuchando en puerto: ${PORT}`);
    console.log('══════════════════════════════════════════════════════════════\n');
  });
}

module.exports = app;
module.exports.initializeApp = initializeApp;
