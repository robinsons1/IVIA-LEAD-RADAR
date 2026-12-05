const fs = require('fs');
const path = require('path');
const express = require('express');
const { DATA_DIR, createWalSnapshot, getDb } = require('../../storage/connection');
const { requireAuth } = require('../../services/authService');
const {
  getColombiaTodayStr,
  nextBusinessDay,
  isBusinessDay,
  getNonBusinessReason,
  getColombianHolidaysList,
  getNextColombianHoliday
} = require('../../../public/js/colombiaCalendar');
const {
  isPrivateOrTailscaleAddress,
  timingSafeEqualsStr
} = require('../middleware/security');

const router = express.Router();

router.get('/api/health', (req, res) => {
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

// Snapshot WAL-safe local para backups automáticos (solo red interna / Tailscale + token)
router.post('/api/internal/snapshot', (req, res) => {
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

// Calendario oficial de festivos de Colombia y días hábiles
router.get('/api/holidays', requireAuth, (req, res) => {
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

module.exports = router;
