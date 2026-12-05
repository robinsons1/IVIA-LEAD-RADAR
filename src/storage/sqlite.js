const connection = require('./connection');
const { recordAuditLog, listAuditLogs } = require('./repositories/auditLogsRepo');
const { backfillUnassignedHistoryToAdmin } = require('./backfill');
const {
  listTemplatesForUser,
  createTemplate,
  updateTemplate,
  deleteTemplate
} = require('./repositories/templatesRepo');

module.exports = {
  ...connection,
  recordAuditLog,
  listAuditLogs,
  backfillUnassignedHistoryToAdmin,
  listTemplatesForUser,
  createTemplate,
  updateTemplate,
  deleteTemplate
};
