const { addBusinessDays, nextBusinessDay } = require('../../public/js/colombiaCalendar');
const {
  ROOT_DIR,
  DATA_DIR,
  OUTPUT_DIR,
  LEGACY_LEADS_FILE,
  LEGACY_PROGRESS_FILE,
  ensureDirs,
  createWalSnapshot
} = require('./connection');
const { LOG_FILE, logMessage } = require('./logger');
const { normalizeColombianPhone } = require('../domain/phone');
const { computeAuditChange } = require('../domain/auditDiff');
const { getCustomDomainDedupKey } = require('../domain/leadDedup');
const { getLeadsCount, loadLeads, loadLeadById, saveLeads } = require('./repositories/leadsRepo');
const { loadProgress, saveProgress } = require('./repositories/progressRepo');
const { recordAuditLog, listAuditLogs } = require('./repositories/auditLogsRepo');
const {
  FOLLOWUP_BUSINESS_DAYS,
  MAX_AUTO_FOLLOWUP_TOUCHES,
  FOLLOWUP_RULE_VERSION,
  toLocalDateString,
  getDefaultFollowUpBusinessDays,
  upsertLead,
  updateLeadCrm,
  updateLeadFull,
  rescoreAndMigrateLeads,
  deduplicateStoredLeads,
  deleteLead,
  clearLeads
} = require('../services/leadService');

module.exports = {
  ROOT_DIR,
  DATA_DIR,
  OUTPUT_DIR,
  LEADS_FILE: LEGACY_LEADS_FILE,
  PROGRESS_FILE: LEGACY_PROGRESS_FILE,
  LOG_FILE,
  ensureDirs,
  logMessage,
  normalizeColombianPhone,
  toLocalDateString,
  FOLLOWUP_BUSINESS_DAYS,
  MAX_AUTO_FOLLOWUP_TOUCHES,
  FOLLOWUP_RULE_VERSION,
  getDefaultFollowUpBusinessDays,
  getDefaultFollowUpDays: getDefaultFollowUpBusinessDays,
  addBusinessDays,
  nextBusinessDay,
  getLeadsCount,
  loadLeads,
  loadLeadById,
  saveLeads,
  computeAuditChange,
  upsertLead,
  updateLeadCrm,
  updateLeadFull,
  rescoreAndMigrateLeads,
  deduplicateStoredLeads,
  getCustomDomainDedupKey,
  deleteLead,
  clearLeads,
  loadProgress,
  saveProgress,
  recordAuditLog,
  listAuditLogs,
  createWalSnapshot
};
