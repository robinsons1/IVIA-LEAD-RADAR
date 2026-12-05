const path = require('path');
const express = require('express');
const { getClientIp } = require('../../auth/security');
const { requireRole } = require('../../services/authService');
const { loadLeads } = require('../../storage/repositories/leadsRepo');
const { recordAuditLog } = require('../../storage/repositories/auditLogsRepo');
const { exportLeadsToCsv, exportLeadsToExcel } = require('../../export/exporter');

const router = express.Router();

router.get('/api/export/xlsx', requireRole('admin', 'operador'), async (req, res) => {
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

router.get('/api/export/csv', requireRole('admin', 'operador'), (req, res) => {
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

module.exports = router;
