const {
  toColombiaDateStr,
  getColombiaTodayStr,
  addCalendarDaysYmd,
  isBusinessDay,
  getNonBusinessReason,
  nextBusinessDay,
  addBusinessDays,
  countBusinessDaysBetween,
  getSkippedNonBusinessDays,
  getNextColombianHoliday,
  formatShortDateCO
} = window.ColombiaCalendar;

let allLeads = [];
let activeFilter = 'ALL';
let currentModalLead = null;
let currentStage = 1;
let userEditedFollowUpDate = false;
let currentUser = null;
let userLimits = null;
let sseSource = null;
let adminUsersCache = [];
let myTemplates = [];
let filterMineOnly = false;
let initialSmartFilterApplied = false;

const els = {
  // Login & Sesión
  loginScreen: document.getElementById('login-screen'),
  appShell: document.getElementById('app-shell'),
  loginForm: document.getElementById('login-form'),
  loginUsername: document.getElementById('login-username'),
  loginPassword: document.getElementById('login-password'),
  loginError: document.getElementById('login-error'),
  btnLoginSubmit: document.getElementById('btn-login-submit'),
  // Sidebar & Vistas
  sidebar: document.getElementById('sidebar'),
  sidebarBackdrop: document.getElementById('sidebar-backdrop'),
  btnMobileMenu: document.getElementById('btn-mobile-menu'),
  viewTitle: document.getElementById('view-title'),
  viewSubtitle: document.getElementById('view-subtitle'),
  navLeads: document.getElementById('nav-leads'),
  navSearch: document.getElementById('nav-search'),
  navTemplates: document.getElementById('nav-templates'),
  navHelp: document.getElementById('nav-help'),
  navAdmin: document.getElementById('nav-admin'),
  navDueBadge: document.getElementById('nav-due-badge'),
  navSearchDot: document.getElementById('nav-search-dot'),
  mobileNavLeads: document.getElementById('mobile-nav-leads'),
  mobileNavSearch: document.getElementById('mobile-nav-search'),
  mobileNavTemplates: document.getElementById('mobile-nav-templates'),
  mobileNavHelp: document.getElementById('mobile-nav-help'),
  mobileNavAdmin: document.getElementById('mobile-nav-admin'),
  mobileDueBadge: document.getElementById('mobile-due-badge'),
  mobileSearchDot: document.getElementById('mobile-search-dot'),
  viewLeads: document.getElementById('view-leads'),
  viewSearch: document.getElementById('view-search'),
  viewTemplates: document.getElementById('view-templates'),
  viewHelp: document.getElementById('view-help'),
  viewAdmin: document.getElementById('view-admin'),
  userAvatarInitials: document.getElementById('user-avatar-initials'),
  userSessionName: document.getElementById('user-session-name'),
  userSessionRole: document.getElementById('user-session-role'),
  btnOpenPassword: document.getElementById('btn-open-password'),
  btnLogout: document.getElementById('btn-logout'),
  btnExportXlsx: document.getElementById('btn-export-xlsx'),
  btnExportCsv: document.getElementById('btn-export-csv'),
  scrapePanel: document.getElementById('scrape-panel'),
  optionHeadlessWrap: document.getElementById('option-headless-wrap'),
  engineStatusPill: document.getElementById('engine-status-pill'),
  btnSearchSingleCard: document.getElementById('btn-search-single-card'),

  scrapeForm: document.getElementById('scrape-form'),
  inputQuery: document.getElementById('input-query'),
  inputLocation: document.getElementById('input-location'),
  inputLimit: document.getElementById('input-limit'),
  inputAudit: document.getElementById('input-audit'),
  inputHeadless: document.getElementById('input-headless'),
  btnStart: document.getElementById('btn-start-scrape'),
  btnStop: document.getElementById('btn-stop-scrape'),
  statusDot: document.getElementById('engine-status-dot'),
  statusText: document.getElementById('engine-status-text'),
  consoleLogs: document.getElementById('console-logs'),
  consoleLabel: document.getElementById('console-progress-label'),
  progressBar: document.getElementById('scrape-progress-bar'),
  btnToggleConsole: document.getElementById('btn-toggle-console'),
  leadsTbody: document.getElementById('leads-tbody'),
  resultsCounter: document.getElementById('results-counter'),
  filterSearch: document.getElementById('filter-search'),
  filterCrm: document.getElementById('filter-crm'),
  filterSort: document.getElementById('filter-sort'),
  btnFilterMine: document.getElementById('btn-filter-mine'),
  btnResetFilters: document.getElementById('btn-reset-filters'),
  btnClearAll: document.getElementById('btn-clear-all'),
  smartFocusBanner: document.getElementById('smart-focus-banner'),
  smartFocusText: document.getElementById('smart-focus-text'),
  btnFocusDue: document.getElementById('btn-focus-due'),
  btnFocusNew: document.getElementById('btn-focus-new'),
  btnFocusAll: document.getElementById('btn-focus-all'),
  pipeAll: document.getElementById('pipe-all'),
  pipeNuevo: document.getElementById('pipe-nuevo'),
  pipeContactado: document.getElementById('pipe-contactado'),
  pipeInteresado: document.getElementById('pipe-interesado'),
  pipePropuesta: document.getElementById('pipe-propuesta'),
  pipeCliente: document.getElementById('pipe-cliente'),
  // Stats & Filter Pills
  statTotal: document.getElementById('stat-total'),
  statDueFollowUp: document.getElementById('stat-due-followup'),
  badgeDueFollowUp: document.getElementById('badge-due-followup'),
  subDueFollowUp: document.getElementById('sub-due-followup'),
  kpiCardDue: document.getElementById('kpi-card-due'),
  statPriorityHot: document.getElementById('stat-priority-hot'),
  statWhatsapp: document.getElementById('stat-whatsapp'),
  pillCountAll: document.getElementById('pill-count-all'),
  pillCountDue: document.getElementById('pill-count-due'),
  pillCountNoweb: document.getElementById('pill-count-noweb'),
  pillCountSocial: document.getElementById('pill-count-social'),
  pillCountBroken: document.getElementById('pill-count-broken'),
  pillCountGmail: document.getElementById('pill-count-gmail'),
  pillCountWhatsapp: document.getElementById('pill-count-whatsapp'),
  pillCountChanges: document.getElementById('pill-count-changes'),
  // Modal Pitch / Detalle / Edición
  pitchModal: document.getElementById('pitch-modal'),
  modalPitchBody: document.getElementById('modal-pitch-body'),
  btnCloseModal: document.getElementById('btn-close-modal'),
  btnToggleEditLead: document.getElementById('btn-toggle-edit-lead'),
  btnReauditLead: document.getElementById('btn-reaudit-lead'),
  modalLeadName: document.getElementById('modal-lead-name'),
  modalLeadCategory: document.getElementById('modal-lead-category'),
  modalLeadSub: document.getElementById('modal-lead-sub'),
  modalLeadInfoCard: document.getElementById('modal-lead-info-card'),
  modalEditLeadPanel: document.getElementById('modal-edit-lead-panel'),
  editLeadName: document.getElementById('edit-lead-name'),
  editLeadCategory: document.getElementById('edit-lead-category'),
  editLeadPhone: document.getElementById('edit-lead-phone'),
  editLeadWebsite: document.getElementById('edit-lead-website'),
  editLeadCity: document.getElementById('edit-lead-city'),
  editLeadAddress: document.getElementById('edit-lead-address'),
  editLeadMapsUrl: document.getElementById('edit-lead-maps-url'),
  btnCancelEditLead: document.getElementById('btn-cancel-edit-lead'),
  btnSaveBusinessData: document.getElementById('btn-save-business-data'),
  modalAuditGrid: document.getElementById('modal-audit-grid'),
  modalPainTags: document.getElementById('modal-pain-tags'),
  modalAuditHistory: document.getElementById('modal-audit-history'),
  modalLeadActivity: document.getElementById('modal-lead-activity'),
  modalPitchSection: document.getElementById('modal-pitch-section'),
  modalCustomTemplatesBar: document.getElementById('modal-custom-templates-bar'),
  modalCustomTemplatesChips: document.getElementById('modal-custom-templates-chips'),
  btnManageTemplatesFromModal: document.getElementById('btn-manage-templates-from-modal'),
  modalPitchPersonalization: document.getElementById('modal-pitch-personalization'),
  modalPitchTextarea: document.getElementById('modal-pitch-textarea'),
  modalFollowUpDate: document.getElementById('modal-followup-date'),
  modalFollowUpHint: document.getElementById('modal-followup-hint'),
  btnGcalReminder: document.getElementById('btn-gcal-reminder'),
  modalContactHistory: document.getElementById('modal-contact-history'),
  modalNotesInput: document.getElementById('modal-notes-input'),
  modalCrmSelect: document.getElementById('modal-crm-select'),
  btnCopyPitch: document.getElementById('btn-copy-pitch'),
  btnSendEmailModal: document.getElementById('btn-send-email-modal'),
  btnSaveLeadModal: document.getElementById('btn-save-lead-modal'),
  btnSendWhatsappModal: document.getElementById('btn-send-whatsapp-modal'),
  // Toast notifications
  toastStack: document.getElementById('toast-stack'),
  // Modal Single Audit
  singleModal: document.getElementById('single-audit-modal'),
  btnOpenSingle: document.getElementById('btn-open-single-audit'),
  btnCloseSingle: document.getElementById('btn-close-single-modal'),
  singleForm: document.getElementById('single-audit-form'),
  // Vista Admin
  adminTabUsers: document.getElementById('admin-tab-users'),
  adminTabLogs: document.getElementById('admin-tab-logs'),
  createUserForm: document.getElementById('create-user-form'),
  newUserFullname: document.getElementById('new-user-fullname'),
  newUserUsername: document.getElementById('new-user-username'),
  newUserPassword: document.getElementById('new-user-password'),
  newUserRole: document.getElementById('new-user-role'),
  adminUsersTbody: document.getElementById('admin-users-tbody'),
  auditFilterUser: document.getElementById('audit-filter-user'),
  auditFilterPeriod: document.getElementById('audit-filter-period'),
  auditFilterAction: document.getElementById('audit-filter-action'),
  auditFilterSearch: document.getElementById('audit-filter-search'),
  btnRefreshAuditLogs: document.getElementById('btn-refresh-audit-logs'),
  adminAuditSummary: document.getElementById('admin-audit-summary'),
  adminAuditTbody: document.getElementById('admin-audit-tbody'),
  // Modal Password
  passwordModal: document.getElementById('password-modal'),
  btnClosePasswordModal: document.getElementById('btn-close-password-modal'),
  passwordForm: document.getElementById('password-form'),
  pwdCurrent: document.getElementById('pwd-current'),
  pwdNew: document.getElementById('pwd-new'),
  pwdConfirm: document.getElementById('pwd-confirm'),
  // Vista Mis Mensajes (Plantillas)
  templateForm: document.getElementById('template-form'),
  tplFormHeading: document.getElementById('tpl-form-heading'),
  tplId: document.getElementById('tpl-id'),
  tplTitle: document.getElementById('tpl-title'),
  tplCategory: document.getElementById('tpl-category'),
  tplBody: document.getElementById('tpl-body'),
  tplSharedWrap: document.getElementById('tpl-shared-wrap'),
  tplShared: document.getElementById('tpl-shared'),
  btnCancelTpl: document.getElementById('btn-cancel-tpl'),
  btnSaveTpl: document.getElementById('btn-save-tpl'),
  templatesCounter: document.getElementById('templates-counter'),
  templatesList: document.getElementById('templates-list')
};

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function safeHttpUrl(rawUrl) {
  const str = String(rawUrl || '').trim();
  if (!str) return '';
  const candidate = /^https?:\/\//i.test(str) ? str : `https://${str}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href;
    }
  } catch (_) {}
  return '';
}

function toLocalDateStr(dateInput = new Date(), addDays = 0) {
  const baseYmd = toColombiaDateStr(dateInput);
  if (!baseYmd) return '';
  return addDays ? addCalendarDaysYmd(baseYmd, addDays) || '' : baseYmd;
}

function getLocalTodayStr() {
  return getColombiaTodayStr();
}

function formatShortDate(dateStr) {
  return formatShortDateCO(dateStr);
}

function getBrowserGreeting() {
  const h = new Date().getHours();
  if (h >= 5 && h < 12) return 'buenos días';
  if (h >= 12 && h < 19) return 'buenas tardes';
  return 'buenas noches';
}

function adaptGreeting(text) {
  if (!text) return '';
  const g = getBrowserGreeting();
  return String(text)
    .replace(/^Hola,\s+(?:buenos días|buenas tardes|buenas noches)\./i, `Hola, ${g}.`)
    .replace(/^Hola de nuevo,\s+(?:buenos días|buenas tardes|buenas noches)\./i, `Hola de nuevo, ${g}.`);
}

function isLeadDueFollowUp(lead, todayStr = getColombiaTodayStr()) {
  if (!isBusinessDay(todayStr)) return false;
  return Boolean(
    lead.nextFollowUpAt &&
      nextBusinessDay(lead.nextFollowUpAt, true) <= todayStr &&
      ['contactado', 'interesado', 'propuesta'].includes(lead.crmStatus)
  );
}

function isLeadPendingNextBusinessDay(lead, todayStr = getColombiaTodayStr()) {
  if (isBusinessDay(todayStr)) return false;
  const nextBiz = nextBusinessDay(todayStr, true);
  return Boolean(
    lead.nextFollowUpAt &&
      nextBusinessDay(lead.nextFollowUpAt, true) <= nextBiz &&
      ['contactado', 'interesado', 'propuesta'].includes(lead.crmStatus)
  );
}

function isLeadBrokenOrInsecure(lead) {
  return (
    lead.primaryOpportunity === 'BROKEN_WEB' ||
    lead.primaryOpportunity === 'NO_SSL' ||
    Boolean(
      lead.audit &&
        (lead.audit.urlType === 'CUSTOM_DOMAIN' || lead.audit.urlType === 'FREE_BUILDER') &&
        (!lead.audit.reachable || !lead.audit.hasValidSsl)
    )
  );
}

function isLeadGenericEmailOnly(lead) {
  return (
    lead.primaryOpportunity === 'GENERIC_EMAIL' ||
    ((lead.audit?.genericEmails?.length || 0) > 0 &&
      (lead.audit?.corporateEmails?.length || 0) === 0)
  );
}

function showToast({ title, message, variant = 'info', leadId = null }) {
  if (!els.toastStack) return;
  const toast = document.createElement('div');
  toast.className = `toast-item ${variant}`;
  toast.innerHTML = `
    <div class="toast-content">
      <div class="toast-title">${escapeHtml(title)}</div>
      <div class="toast-message">${escapeHtml(message)}</div>
    </div>
    <button type="button" class="toast-close" aria-label="Cerrar">&times;</button>
  `;

  let timer = setTimeout(() => toast.remove(), 7000);
  toast.addEventListener('click', (e) => {
    if (e.target.closest('.toast-close')) {
      clearTimeout(timer);
      toast.remove();
      return;
    }
    if (leadId) {
      clearTimeout(timer);
      toast.remove();
      openPitchModal(leadId, { focusSection: 'top' });
    }
  });

  els.toastStack.appendChild(toast);
  while (els.toastStack.children.length > 4) {
    els.toastStack.firstElementChild.remove();
  }
}

function appendConsoleLog(level, message) {
  const div = document.createElement('div');
  div.className = `log-entry ${level || 'info'}`;
  const time = new Date().toLocaleTimeString('es-CO', { hour12: false });
  div.textContent = `[${time}] ${message}`;
  els.consoleLogs.appendChild(div);
  els.consoleLogs.scrollTop = els.consoleLogs.scrollHeight;
}

function updateJobStatusUI(job) {
  if (!job) return;
  if (job.running) {
    const ownerName = job.startedBy?.fullName || job.startedBy?.username || 'Usuario';
    const canStop =
      currentUser?.role === 'admin' ||
      (job.startedBy?.id && job.startedBy.id === currentUser?.id);

    els.engineStatusPill?.classList.remove('hidden');
    els.navSearchDot?.classList.remove('hidden');
    els.mobileSearchDot?.classList.remove('hidden');
    els.statusDot?.classList.add('running');
    if (els.statusText) {
      els.statusText.textContent = `Buscando (${ownerName}): ${job.processed || 0}/${job.foundCount || job.totalTarget}`;
    }
    els.btnStart?.classList.add('hidden');
    if (els.btnStart) els.btnStart.disabled = true;
    els.btnStop?.classList.toggle('hidden', !canStop);

    const total = job.foundCount || job.totalTarget || 1;
    const pct = Math.min(100, Math.round(((job.processed || 0) / total) * 100));
    if (els.progressBar) els.progressBar.style.width = `${pct}%`;
    if (els.consoleLabel) {
      els.consoleLabel.textContent = `Buscando "${job.query} en ${job.location}" (${ownerName}) · ${job.processed || 0} de ${total} revisados (${pct}%)`;
    }
  } else {
    els.engineStatusPill?.classList.add('hidden');
    els.navSearchDot?.classList.add('hidden');
    els.mobileSearchDot?.classList.add('hidden');
    els.statusDot?.classList.remove('running');
    if (els.statusText) els.statusText.textContent = 'Listo';
    els.btnStart?.classList.remove('hidden');
    if (els.btnStart) els.btnStart.disabled = false;
    els.btnStop?.classList.add('hidden');
    if (els.consoleLabel && (!els.progressBar || els.progressBar.style.width === '0%')) {
      els.consoleLabel.textContent = 'Listo para buscar nuevos clientes';
    }
  }
}

function renderStats() {
  const today = getColombiaTodayStr();
  const todayIsBiz = isBusinessDay(today);
  const dueCount = allLeads.filter((l) => isLeadDueFollowUp(l, today)).length;
  const noWebCount = allLeads.filter((l) => l.primaryOpportunity === 'NO_WEBSITE').length;
  const socialCount = allLeads.filter((l) => l.primaryOpportunity === 'SOCIAL_ONLY').length;
  const brokenCount = allLeads.filter((l) => isLeadBrokenOrInsecure(l)).length;
  const gmailCount = allLeads.filter((l) => isLeadGenericEmailOnly(l)).length;
  const whatsappCount = allLeads.filter((l) => l.isWhatsappMobile).length;
  const changedCount = allLeads.filter((l) => Boolean(l.lastAuditChange)).length;

  if (els.statTotal) els.statTotal.textContent = allLeads.length;
  if (els.statDueFollowUp) els.statDueFollowUp.textContent = dueCount;
  if (els.statPriorityHot) els.statPriorityHot.textContent = noWebCount;
  if (els.statWhatsapp) els.statWhatsapp.textContent = whatsappCount;

  if (els.navDueBadge) {
    els.navDueBadge.textContent = dueCount;
    els.navDueBadge.classList.toggle('hidden', dueCount === 0);
  }
  if (els.mobileDueBadge) {
    els.mobileDueBadge.textContent = dueCount;
    els.mobileDueBadge.classList.toggle('hidden', dueCount === 0);
  }

  if (els.kpiCardDue && els.badgeDueFollowUp) {
    if (!todayIsBiz) {
      els.kpiCardDue.classList.remove('has-due');
      els.badgeDueFollowUp.className = 'kpi-badge slate';
      els.badgeDueFollowUp.textContent = 'Día no hábil';
    } else if (dueCount > 0) {
      els.kpiCardDue.classList.add('has-due');
      els.badgeDueFollowUp.className = 'kpi-badge amber';
      els.badgeDueFollowUp.textContent = 'Pendientes';
    } else {
      els.kpiCardDue.classList.remove('has-due');
      els.badgeDueFollowUp.className = 'kpi-badge emerald';
      els.badgeDueFollowUp.textContent = 'Al día';
    }
  }

  if (els.subDueFollowUp) {
    if (!todayIsBiz) {
      const rawReason = getNonBusinessReason(today) || 'Día no hábil';
      const formattedReason = rawReason.startsWith('Festivo')
        ? `f${rawReason.slice(1)}`
        : rawReason.toLowerCase();
      const nextBiz = nextBusinessDay(today, true);
      const pendingNextBiz = allLeads.filter((l) => isLeadPendingNextBusinessDay(l, today)).length;
      els.subDueFollowUp.textContent =
        pendingNextBiz > 0
          ? `Hoy es ${formattedReason} · ${pendingNextBiz} ${pendingNextBiz === 1 ? 'pasa' : 'pasan'} al ${formatShortDateCO(nextBiz)}`
          : `Hoy es ${formattedReason} · Próx. hábil: ${formatShortDateCO(nextBiz)}`;
    } else {
      const nextHoliday = getNextColombianHoliday(today);
      els.subDueFollowUp.textContent = nextHoliday
        ? `L-V hábiles CO · Próx. festivo: ${formatShortDateCO(nextHoliday.date)}`
        : 'Recordatorios en días hábiles CO';
    }
  }

  if (els.pillCountAll) els.pillCountAll.textContent = allLeads.length;
  if (els.pillCountDue) els.pillCountDue.textContent = dueCount;
  if (els.pillCountNoweb) els.pillCountNoweb.textContent = noWebCount;
  if (els.pillCountSocial) els.pillCountSocial.textContent = socialCount;
  if (els.pillCountBroken) els.pillCountBroken.textContent = brokenCount;
  if (els.pillCountGmail) els.pillCountGmail.textContent = gmailCount;
  if (els.pillCountWhatsapp) els.pillCountWhatsapp.textContent = whatsappCount;
  if (els.pillCountChanges) els.pillCountChanges.textContent = changedCount;

  // Embudo CRM
  const crmCounts = {
    nuevo: 0,
    contactado: 0,
    interesado: 0,
    propuesta: 0,
    cliente: 0
  };
  for (const l of allLeads) {
    const st = l.crmStatus || 'nuevo';
    if (st in crmCounts) crmCounts[st] += 1;
  }
  if (els.pipeAll) els.pipeAll.textContent = allLeads.length;
  if (els.pipeNuevo) els.pipeNuevo.textContent = crmCounts.nuevo;
  if (els.pipeContactado) els.pipeContactado.textContent = crmCounts.contactado;
  if (els.pipeInteresado) els.pipeInteresado.textContent = crmCounts.interesado;
  if (els.pipePropuesta) els.pipePropuesta.textContent = crmCounts.propuesta;
  if (els.pipeCliente) els.pipeCliente.textContent = crmCounts.cliente;

  const currentCrmVal = els.filterCrm?.value || 'ALL';
  document.querySelectorAll('.pipeline-step').forEach((step) => {
    step.classList.toggle('active', step.dataset.crm === currentCrmVal);
  });

  const hasAnyFilter =
    activeFilter !== 'ALL' ||
    currentCrmVal !== 'ALL' ||
    filterMineOnly ||
    Boolean((els.filterSearch?.value || '').trim());
  els.btnResetFilters?.classList.toggle('hidden', !hasAnyFilter);
}

function getFilteredLeads() {
  const search = (els.filterSearch.value || '').trim().toLowerCase();
  const crmFilter = els.filterCrm.value;
  const sortBy = els.filterSort.value;
  const today = getLocalTodayStr();

  const filtered = allLeads.filter((lead) => {
    if (activeFilter === 'DUE_FOLLOWUP' && !isLeadDueFollowUp(lead, today)) return false;
    if (activeFilter === 'NO_WEBSITE' && lead.primaryOpportunity !== 'NO_WEBSITE') return false;
    if (activeFilter === 'SOCIAL_ONLY' && lead.primaryOpportunity !== 'SOCIAL_ONLY') return false;
    if (activeFilter === 'BROKEN_OR_INSECURE' && !isLeadBrokenOrInsecure(lead)) return false;
    if (activeFilter === 'GENERIC_EMAIL' && !isLeadGenericEmailOnly(lead)) return false;
    if (activeFilter === 'WHATSAPP_MOBILE' && !lead.isWhatsappMobile) return false;
    if (activeFilter === 'AUDIT_CHANGED' && !lead.lastAuditChange) return false;

    if (crmFilter !== 'ALL' && (lead.crmStatus || 'nuevo') !== crmFilter) return false;

    if (filterMineOnly && currentUser?.id) {
      const touchedByMe =
        lead.updatedBy?.id === currentUser.id ||
        (Array.isArray(lead.contactHistory) &&
          lead.contactHistory.some((c) => c.userId === currentUser.id));
      if (!touchedByMe) return false;
    }

    if (search) {
      const haystack = [
        lead.name,
        lead.cleanName,
        lead.category,
        lead.city,
        lead.address,
        lead.phone,
        lead.website,
        lead.primaryLabel,
        lead.notes,
        lead.lastAuditChange?.summary,
        ...(lead.audit?.allEmails || [])
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(search)) return false;
    }

    return true;
  });

  filtered.sort((a, b) => {
    if (sortBy === 'last_contact_asc' || sortBy === 'last_contact_desc') {
      const aHas = Boolean(a.lastContactedAt);
      const bHas = Boolean(b.lastContactedAt);
      if (aHas !== bHas) return aHas ? -1 : 1;
      if (aHas && bHas) {
        const diff =
          sortBy === 'last_contact_asc'
            ? new Date(a.lastContactedAt).getTime() - new Date(b.lastContactedAt).getTime()
            : new Date(b.lastContactedAt).getTime() - new Date(a.lastContactedAt).getTime();
        if (diff !== 0) return diff;
      }
      return (b.score || 0) - (a.score || 0);
    }
    if (sortBy === 'audit_change') {
      const aHas = a.lastAuditChange ? 1 : 0;
      const bHas = b.lastAuditChange ? 1 : 0;
      if (aHas !== bHas) return bHas - aHas;
      const aUnread = a.hasUnreadAuditChange ? 1 : 0;
      const bUnread = b.hasUnreadAuditChange ? 1 : 0;
      if (aUnread !== bUnread) return bUnread - aUnread;
      if (aHas && bHas) {
        return new Date(b.lastAuditChange.date || 0) - new Date(a.lastAuditChange.date || 0);
      }
      return (b.score || 0) - (a.score || 0);
    }
    if (sortBy === 'followup_due') {
      const aDue = isLeadDueFollowUp(a, today) ? 1 : 0;
      const bDue = isLeadDueFollowUp(b, today) ? 1 : 0;
      if (aDue !== bDue) return bDue - aDue;
      if (a.nextFollowUpAt && b.nextFollowUpAt) {
        return a.nextFollowUpAt.localeCompare(b.nextFollowUpAt);
      }
      if (a.nextFollowUpAt) return -1;
      if (b.nextFollowUpAt) return 1;
      return (b.score || 0) - (a.score || 0);
    }
    if (sortBy === 'reviews_desc') return (b.reviewsCount || 0) - (a.reviewsCount || 0);
    if (sortBy === 'recent') return new Date(b.createdAt || 0) - new Date(a.createdAt || 0);
    return (b.score || 0) - (a.score || 0);
  });

  return filtered;
}

function buildFollowUpBadgeHtml(lead) {
  const count = lead.followUpCount || 0;
  const today = getColombiaTodayStr();
  const lastContactHtml = lead.lastContactedAt
    ? `<div class="last-contact-meta">Últ. contacto: ${escapeHtml(
        formatShortDateCO(lead.lastContactedAt)
      )}</div>`
    : '';

  if (
    lead.nextFollowUpAt &&
    ['contactado', 'interesado', 'propuesta'].includes(lead.crmStatus)
  ) {
    const dueDate = nextBusinessDay(lead.nextFollowUpAt, true);
    if (!dueDate) return lastContactHtml;

    if (!isBusinessDay(today)) {
      const nextBiz = nextBusinessDay(today, true);
      if (dueDate <= nextBiz) {
        return `<div class="followup-pill upcoming">Recordatorio · pasa al ${escapeHtml(
          formatShortDateCO(nextBiz)
        )}</div>${lastContactHtml}`;
      }
      const bizLeft = (countBusinessDaysBetween(nextBiz, dueDate) || 0) + 1;
      return `<div class="followup-pill upcoming">Recordatorio · en ${bizLeft}d ${
        bizLeft === 1 ? 'hábil' : 'hábiles'
      } (${escapeHtml(formatShortDateCO(dueDate))})</div>${lastContactHtml}`;
    }

    if (dueDate < today) {
      const bizOverdue = Math.max(1, Math.abs(countBusinessDaysBetween(today, dueDate) || 0));
      return `<div class="followup-pill overdue">⚠️ Vencido ${bizOverdue}d ${
        bizOverdue === 1 ? 'hábil' : 'hábiles'
      } · Recordatorio 72h</div>${lastContactHtml}`;
    }

    if (dueDate === today) {
      return `<div class="followup-pill due-today">⏰ Hoy toca Recordatorio (72h hábiles)</div>${lastContactHtml}`;
    }

    const bizLeft = countBusinessDaysBetween(today, dueDate) || 0;
    return `<div class="followup-pill upcoming">Recordatorio · en ${bizLeft}d ${
      bizLeft === 1 ? 'hábil' : 'hábiles'
    } (${escapeHtml(formatShortDateCO(dueDate))})</div>${lastContactHtml}`;
  }

  if (count >= 2 && lead.crmStatus === 'contactado') {
    return `<div class="followup-pill done">✓ Ciclo completo (2/2)</div>${lastContactHtml}`;
  }

  if (count === 1 && lead.crmStatus === 'contactado') {
    return `<div class="followup-pill done">✓ Contacto 1 · sin alerta</div>${lastContactHtml}`;
  }

  return lastContactHtml;
}

function renderTable() {
  renderStats();
  const list = getFilteredLeads();
  const today = getLocalTodayStr();
  els.resultsCounter.textContent = `Mostrando ${list.length} de ${allLeads.length} prospectos`;

  if (list.length === 0) {
    let emptyMsg = 'No hay prospectos que coincidan con este filtro.';
    if (activeFilter === 'DUE_FOLLOWUP' && !isBusinessDay(today)) {
      const rawReason = getNonBusinessReason(today) || 'día no hábil';
      const formattedReason = rawReason.startsWith('Festivo')
        ? `f${rawReason.slice(1)}`
        : rawReason.toLowerCase();
      const nextBiz = nextBusinessDay(today, true);
      const pendingNextBiz = allLeads.filter((l) => isLeadPendingNextBusinessDay(l, today)).length;
      emptyMsg = `Hoy es ${formattedReason} en Colombia: no hay alertas activas hoy.${
        pendingNextBiz > 0
          ? ` ${pendingNextBiz} ${
              pendingNextBiz === 1 ? 'seguimiento pasa' : 'seguimientos pasan'
            } automáticamente al próximo día hábil (${escapeHtml(formatShortDateCO(nextBiz))}).`
          : ''
      }`;
    }
    els.leadsTbody.innerHTML = `
      <tr>
        <td colspan="6" class="empty-state">
          ${emptyMsg}
        </td>
      </tr>
    `;
    return;
  }

  els.leadsTbody.innerHTML = list
    .map((lead) => {
      const emails = lead.audit?.allEmails || [];
      const websiteDisplay = safeHttpUrl(lead.audit?.normalizedUrl || lead.website);
      const painTags = lead.painTags || [];
      const visibleTags = painTags.slice(0, 2);
      const extraTagsCount = Math.max(0, painTags.length - visibleTags.length);
      const tagsHtml =
        visibleTags.map((t) => `<span class="sub-tag">${escapeHtml(t)}</span>`).join('') +
        (extraTagsCount > 0 ? `<span class="sub-tag sub-tag-more">+${extraTagsCount}</span>` : '');

      const isDue = isLeadDueFollowUp(lead, today);
      const actionBtnClass = isDue ? 'btn-followup' : 'btn-whatsapp';
      const actionBtnText = isDue ? '🔔 Recordatorio 72h' : '💬 Pitch / WA';

      const lastChange = lead.lastAuditChange;
      let changePillHtml = '';
      let changeInlineHtml = '';
      if (lastChange) {
        const delta = Number(lastChange.scoreDelta) || 0;
        const deltaLabel = delta > 0 ? `+${delta}` : delta < 0 ? `${delta}` : lastChange.kind === 'worsened' ? '↑' : '↓';
        const icon = lastChange.kind === 'worsened' ? '🔺' : lastChange.kind === 'improved' ? '🔻' : '🔄';
        const unreadCls = lead.hasUnreadAuditChange ? 'unread' : '';
        changePillHtml = `<div class="change-pill ${escapeHtml(lastChange.kind)} ${unreadCls}" title="${escapeHtml(lastChange.summary)}">${icon} ${escapeHtml(deltaLabel)}</div>`;
        if (lead.hasUnreadAuditChange) {
          changeInlineHtml = `<div class="change-inline-badge ${escapeHtml(lastChange.kind)}" title="${escapeHtml(lastChange.summary)}">${
            lastChange.kind === 'worsened' ? '🔔 Empeoró · Ver cambio' : '🔔 Cambio detectado'
          }</div>`;
        }
      }

      return `
        <tr data-id="${escapeHtml(lead.id)}">
          <td>
            <div class="score-pill ${escapeHtml(lead.priority || 'MEDIA')}">
              <span class="num">${lead.score || 0}</span>
              <span class="lbl">${escapeHtml(lead.priority || 'MEDIA')}</span>
            </div>
            ${changePillHtml}
          </td>
          <td>
            <div class="biz-title biz-title-link" data-action="open-detail" data-id="${escapeHtml(lead.id)}" title="Ver ficha completa y editar">${escapeHtml(lead.name)}</div>
            <div class="biz-meta">
              <span>${escapeHtml(lead.category || 'Negocio')}</span>
              <span>·</span>
              <span class="stars-chip">★ ${lead.rating || '—'} (${lead.reviewsCount || 0})</span>
              <span>·</span>
              <span>${escapeHtml(lead.city || '')}</span>
              ${
                (lead.branches?.length || 0) > 0
                  ? `<span>·</span><span title="Sedes consolidadas bajo el mismo dominio">🏢 ${
                      1 + lead.branches.length
                    } sedes</span>`
                  : ''
              }
              ${
                lead.mapsUrl
                  ? `<a href="${escapeHtml(safeHttpUrl(lead.mapsUrl))}" target="_blank" rel="noopener noreferrer" style="color:#2563eb;text-decoration:none;font-weight:600;">Maps ↗</a>`
                  : ''
              }
            </div>
          </td>
          <td>
            <span class="pain-badge-main ${escapeHtml(lead.primaryOpportunity)}">
              ${escapeHtml(lead.primaryLabel)}
            </span>
            <div class="plan-suggestion-inline" title="${escapeHtml(lead.recommendedPlan)}">${escapeHtml(lead.recommendedPlan)}</div>
            <div class="sub-tags">${tagsHtml}</div>
            ${changeInlineHtml}
          </td>
          <td>
            <div class="contact-list">
              ${
                lead.phone
                  ? `<span class="phone-tag ${lead.isWhatsappMobile ? 'mobile' : ''}">
                      ${lead.isWhatsappMobile ? '📱 ' : '☎️ '}${escapeHtml(lead.phone)}
                    </span>`
                  : '<span style="color:#94a3b8;">Sin teléfono</span>'
              }
              ${
                emails.length > 0
                  ? `<span class="contact-truncate" title="${escapeHtml(emails[0])}" style="color:#2563eb;font-weight:600;">✉️ ${escapeHtml(emails[0])}</span>`
                  : ''
              }
              ${
                websiteDisplay
                  ? `<a href="${escapeHtml(websiteDisplay)}" target="_blank" rel="noopener noreferrer" class="contact-truncate" title="${escapeHtml(websiteDisplay)}" style="color:#64748b;font-size:0.74rem;">🌐 ${escapeHtml(
                      lead.audit?.hostname || websiteDisplay
                    )}</a>`
                  : '<span style="color:#dc2626;font-size:0.73rem;font-weight:700;">❌ Sin sitio web</span>'
              }
            </div>
          </td>
          <td>
            <select class="crm-select-inline" data-action="crm-change" data-id="${escapeHtml(lead.id)}" ${
              userLimits?.canEdit ? '' : 'disabled'
            }>
              <option value="nuevo" ${lead.crmStatus === 'nuevo' ? 'selected' : ''}>🆕 Nuevo</option>
              <option value="contactado" ${lead.crmStatus === 'contactado' ? 'selected' : ''}>📤 Contactado</option>
              <option value="interesado" ${lead.crmStatus === 'interesado' ? 'selected' : ''}>🔥 Interesado</option>
              <option value="propuesta" ${lead.crmStatus === 'propuesta' ? 'selected' : ''}>📋 Propuesta</option>
              <option value="cliente" ${lead.crmStatus === 'cliente' ? 'selected' : ''}>✅ Cliente</option>
              <option value="descartado" ${lead.crmStatus === 'descartado' ? 'selected' : ''}>❌ Descartado</option>
            </select>
            ${buildFollowUpBadgeHtml(lead)}
            ${
              lead.updatedBy?.fullName
                ? `<div class="lead-updated-by">Últ. cambio: ${escapeHtml(lead.updatedBy.fullName)}</div>`
                : ''
            }
          </td>
          <td style="text-align:right;">
            <div class="action-group">
              <button type="button" class="btn ${actionBtnClass} btn-sm" data-action="open-pitch" data-id="${escapeHtml(lead.id)}">
                ${actionBtnText}
              </button>
              <div class="action-subrow">
                <button type="button" class="btn btn-outline btn-sm btn-edit-row" data-action="open-detail" data-id="${escapeHtml(lead.id)}" title="Ver toda la información y editar datos">
                  ${userLimits?.canEdit ? '✏️ Ver / Editar' : '👁️ Ver Ficha'}
                </button>
                ${
                  userLimits?.canDelete
                    ? `<button type="button" class="btn btn-ghost-danger btn-sm btn-del-row" data-action="delete-lead" data-id="${escapeHtml(lead.id)}" title="Eliminar">
                        &times;
                      </button>`
                    : ''
                }
              </div>
            </div>
          </td>
        </tr>
      `;
    })
    .join('');
}

function handleUnauthorized() {
  if (sseSource) {
    sseSource.close();
    sseSource = null;
  }
  currentUser = null;
  userLimits = null;
  allLeads = [];
  filterMineOnly = false;
  initialSmartFilterApplied = false;
  els.btnFilterMine?.classList.remove('btn-mine-active');
  els.smartFocusBanner?.classList.add('hidden');
  if (els.appShell) els.appShell.classList.add('hidden');
  if (els.loginScreen) els.loginScreen.classList.remove('hidden');
}

function applySmartDefaultFilter() {
  if (initialSmartFilterApplied) return;
  initialSmartFilterApplied = true;

  const today = getColombiaTodayStr();
  const todayIsBiz = isBusinessDay(today);
  const dueCount = allLeads.filter((l) => isLeadDueFollowUp(l, today)).length;
  const nuevoCount = allLeads.filter((l) => (l.crmStatus || 'nuevo') === 'nuevo').length;

  if (todayIsBiz && dueCount > 0) {
    if (els.filterCrm) els.filterCrm.value = 'ALL';
    if (els.filterSort) els.filterSort.value = 'followup_due';
    setActiveFilter('DUE_FOLLOWUP');
    if (els.smartFocusBanner && els.smartFocusText) {
      els.smartFocusBanner.classList.remove('hidden');
      els.smartFocusBanner.classList.add('due');
      els.smartFocusText.textContent = `⏰ Tienes ${dueCount} seguimiento${
        dueCount === 1 ? '' : 's'
      } para hoy — atiende primero estos recordatorios.`;
    }
    return;
  }

  if (nuevoCount > 0) {
    if (els.filterCrm) els.filterCrm.value = 'nuevo';
    if (els.filterSort) els.filterSort.value = 'score_desc';
    setActiveFilter('ALL');
    if (els.smartFocusBanner && els.smartFocusText) {
      els.smartFocusBanner.classList.remove('hidden', 'due');
      els.smartFocusText.textContent = `🆕 Mostrando ${nuevoCount} prospecto${
        nuevoCount === 1 ? '' : 's'
      } nuevos sin contactar ordenados por mayor oportunidad.`;
    }
    return;
  }

  els.smartFocusBanner?.classList.add('hidden');
}

async function apiFetch(url, options = {}) {
  const res = await fetch(url, {
    credentials: 'same-origin',
    ...options
  });
  if (res.status === 401) {
    handleUnauthorized();
  }
  return res;
}

async function fetchInitialLeads() {
  try {
    const res = await apiFetch('/api/leads');
    if (!res.ok) return;
    const data = await res.json();
    allLeads = data.leads || [];
    updateJobStatusUI(data.job);
    applySmartDefaultFilter();
    renderTable();
  } catch (err) {
    appendConsoleLog('error', `Error cargando base de datos local: ${err.message}`);
  }
}

function connectSse() {
  if (sseSource) {
    sseSource.close();
    sseSource = null;
  }
  const es = new EventSource('/api/scrape/stream');
  sseSource = es;
  es.onmessage = (evt) => {
    try {
      const payload = JSON.parse(evt.data);
      if (payload.type === 'init' || payload.type === 'status') {
        updateJobStatusUI(payload.job);
      } else if (payload.type === 'log') {
        appendConsoleLog(payload.level, payload.message);
      } else if (payload.type === 'lead' && payload.lead) {
        updateJobStatusUI(payload.job);
        const idx = allLeads.findIndex((l) => l.id === payload.lead.id);
        if (idx >= 0) {
          allLeads[idx] = payload.lead;
        } else {
          allLeads.unshift(payload.lead);
        }
        renderTable();

        if (payload.auditChange) {
          const isHot = payload.auditChange.kind === 'worsened';
          showToast({
            title: isHot ? '🔔 Oportunidad aumentó' : '🔄 Cambio en auditoría',
            message: `${payload.lead.name}: ${payload.auditChange.summary}`,
            variant: isHot ? 'warn' : 'info',
            leadId: payload.lead.id
          });
        }
      } else if (payload.type === 'lead_deleted' && payload.id) {
        allLeads = allLeads.filter((l) => l.id !== payload.id);
        renderTable();
      } else if (payload.type === 'leads_cleared') {
        allLeads = [];
        renderTable();
      }
    } catch (_) {}
  };
}

function getStagePitchText(lead, stage) {
  const cadence = lead.pitches?.cadence || {};
  const map = {
    1: cadence.stage1 || lead.pitches?.whatsappDirect || '',
    2: cadence.stage2 || ''
  };
  return adaptGreeting(map[stage] || map[1] || '');
}

function renderTemplateVariables(body, lead) {
  const saludo = getBrowserGreeting();
  const negocio = lead?.cleanName || lead?.name || 'su negocio';
  const ciudad = String(lead?.city || 'Bogotá').split(',')[0].trim() || 'Bogotá';
  const rubro = lead?.category || 'su sector';
  const web = lead?.audit?.normalizedUrl || lead?.website || 'sin página web';
  const plan = lead?.recommendedPlan || 'Plan Pro Empresa ($149.000/mes)';
  const miNombre = currentUser?.fullName || 'Equipo IVIA';

  const pers = lead?.pitches?.personalization || {};
  const reviewsCount = Math.max(0, Math.round(Number(lead?.reviewsCount) || 0));
  const ratingNum = Number(lead?.rating) || 0;
  const zona = pers.localZone || ciudad;
  const calificacion = pers.ratingStr || (ratingNum > 0 ? ratingNum.toFixed(1) : 'sin calificación');
  const resenas =
    pers.reviewsLabel ||
    (reviewsCount === 0 ? 'sin reseñas' : reviewsCount === 1 ? '1 reseña' : `${reviewsCount} reseñas`);
  const perfilMaps =
    pers.mapsPhrase ||
    (reviewsCount === 0
      ? 'todavía no tienen reseñas registradas en Google Maps'
      : `tienen ${calificacion}★ con ${resenas} en Google Maps`);
  const hallazgo = pers.findingShort || lead?.primaryLabel || 'mejorar su presencia web';

  return String(body || '')
    .replace(/\{saludo\}/gi, saludo)
    .replace(/\{negocio\}/gi, negocio)
    .replace(/\{ciudad\}/gi, ciudad)
    .replace(/\{zona\}/gi, zona)
    .replace(/\{rubro\}/gi, rubro)
    .replace(/\{calificacion\}/gi, calificacion)
    .replace(/\{resenas\}/gi, resenas)
    .replace(/\{perfil_maps\}/gi, perfilMaps)
    .replace(/\{hallazgo\}/gi, hallazgo)
    .replace(/\{web\}/gi, web)
    .replace(/\{plan\}/gi, plan)
    .replace(/\{mi_nombre\}/gi, miNombre);
}

function renderPitchPersonalizationBar(lead) {
  if (!els.modalPitchPersonalization) return;
  if (!lead) {
    els.modalPitchPersonalization.classList.add('hidden');
    els.modalPitchPersonalization.innerHTML = '';
    return;
  }

  const pers = lead.pitches?.personalization || {};
  const reviewsCount = Math.max(0, Math.round(Number(lead.reviewsCount) || 0));
  const ratingNum = Number(lead.rating) || 0;
  const tierLabel =
    pers.tierLabel ||
    (reviewsCount === 0
      ? 'Sin reseñas en Maps'
      : `${ratingNum > 0 ? `${ratingNum.toFixed(1)}★ · ` : ''}${
          reviewsCount === 1 ? '1 reseña' : `${reviewsCount} reseñas`
        }`);
  const localZone = pers.localZone || String(lead.city || 'Bogotá').split(',')[0].trim();
  const findingShort = pers.findingShort || lead.primaryLabel || '';
  const hasCustomOverride = Boolean(lead.customPitch && (lead.followUpCount || 0) === 0);

  const pills = [];
  pills.push(`<span class="pers-pill pers-pill-maps">📍 Perfil: ${escapeHtml(tierLabel)}</span>`);
  if (localZone) {
    pills.push(`<span class="pers-pill">🧭 Zona: ${escapeHtml(localZone)}</span>`);
  }
  if (findingShort) {
    pills.push(`<span class="pers-pill">🔎 Enfoque: ${escapeHtml(findingShort)}</span>`);
  }

  const resetBtnHtml = hasCustomOverride
    ? `<button type="button" class="btn-restore-pitch" id="btn-restore-suggested-pitch" title="Reemplazar el mensaje guardado manualmente por la versión sugerida para este perfil">↺ Usar sugerido</button>`
    : '';

  els.modalPitchPersonalization.innerHTML = `
    <div class="pers-pills">${pills.join('')}</div>
    ${resetBtnHtml}
  `;
  els.modalPitchPersonalization.classList.remove('hidden');

  const btnRestore = document.getElementById('btn-restore-suggested-pitch');
  if (btnRestore) {
    btnRestore.addEventListener('click', () => {
      if (!currentModalLead) return;
      setActiveStageTab(1);
      els.modalPitchTextarea.value = getStagePitchText(currentModalLead, 1);
      updateModalChannelHrefs();
    });
  }
}

function renderModalCustomTemplates() {
  if (!els.modalCustomTemplatesChips) return;
  if (!Array.isArray(myTemplates) || myTemplates.length === 0) {
    els.modalCustomTemplatesChips.innerHTML =
      '<span style="font-size:0.78rem;color:#475569;">Aún no tienes mensajes guardados. Haz clic en "+ Gestionar mensajes" para crear tu primer guion.</span>';
    return;
  }
  els.modalCustomTemplatesChips.innerHTML = myTemplates
    .map(
      (t) =>
        `<button type="button" class="custom-tpl-chip" data-tpl-id="${escapeHtml(t.id)}">${
          t.isShared ? '🌐 ' : '⭐ '
        }${escapeHtml(t.title)}</button>`
    )
    .join('');
}

function setActiveStageTab(stage) {
  const isCustom = stage === 'custom';
  currentStage = stage === 2 ? 2 : 1;
  document.querySelectorAll('.pitch-tab').forEach((tab) => {
    tab.classList.toggle('active', String(tab.dataset.stage) === String(stage));
  });
  document.querySelectorAll('.reply-chip').forEach((chip) => chip.classList.remove('active'));
  if (els.modalCustomTemplatesBar) {
    els.modalCustomTemplatesBar.classList.toggle('hidden', !isCustom);
  }
  if (isCustom) {
    renderModalCustomTemplates();
  }
  els.btnSendWhatsappModal.querySelector('span').textContent =
    currentStage === 2
      ? 'Enviar Recordatorio 72h por WhatsApp →'
      : isCustom
      ? 'Enviar Mi Mensaje por WhatsApp →'
      : 'Enviar por WhatsApp (Contacto 1) →';
}

function renderFollowUpHint(lead, adjustedNotice = '') {
  if (!els.modalFollowUpHint) return;
  els.modalFollowUpHint.classList.remove('is-adjusted');

  if (adjustedNotice) {
    els.modalFollowUpHint.classList.add('is-adjusted');
    els.modalFollowUpHint.textContent = adjustedNotice;
    return;
  }

  const targetDate = els.modalFollowUpDate.value;
  if (targetDate) {
    const refStart = lead?.lastContactedAt
      ? toColombiaDateStr(lead.lastContactedAt)
      : getColombiaTodayStr();
    const skipped =
      refStart && refStart < targetDate ? getSkippedNonBusinessDays(refStart, targetDate) : [];
    const skippedHolidays = skipped.filter((s) => s.isHoliday);
    const formatted = formatShortDateCO(targetDate);

    if (skippedHolidays.length > 0) {
      const holidayNames = skippedHolidays
        .map((h) => `${h.holidayName} (${formatShortDateCO(h.date)})`)
        .join(', ');
      els.modalFollowUpHint.textContent = `📅 Alerta programada para ${formatted} · 🎉 Salta festivo: ${holidayNames}`;
    } else {
      els.modalFollowUpHint.textContent = `📅 Día hábil en Colombia: ${formatted} (excluye sábados, domingos y festivos).`;
    }
    return;
  }

  const count = lead?.followUpCount || 0;
  if (count >= 2) {
    els.modalFollowUpHint.textContent =
      '✓ Ciclo completado (Contacto 1 + Recordatorio 72h enviados). Sin más alertas automáticas.';
  } else {
    els.modalFollowUpHint.textContent =
      'Al enviar Contacto 1 se programará el recordatorio automático a 72h hábiles (L-V sin festivos CO).';
  }
}

function updateModalGcalHref() {
  if (!currentModalLead) return;
  const name = currentModalLead.cleanName || currentModalLead.name;
  const targetDateStr = els.modalFollowUpDate.value || addBusinessDays(new Date(), 3);
  const compactDate = targetDateStr.replace(/-/g, '');
  const stageNum = Math.min(2, (currentModalLead.followUpCount || 0) + 1);
  const stageLabel = stageNum === 1 ? 'Contacto 1' : 'Recordatorio 72h hábiles';

  const endYmd = addCalendarDaysYmd(targetDateStr, 1) || targetDateStr;
  const endCompact = endYmd.replace(/-/g, '');

  const details = [
    `Prospecto: ${name}`,
    `Teléfono/WA: ${currentModalLead.phone || 'N/A'}`,
    `Diagnóstico: ${currentModalLead.primaryLabel || ''}`,
    `Etapa sugerida: ${stageLabel}`,
    `Notas: ${els.modalNotesInput.value || currentModalLead.notes || 'Ninguna'}`,
    `Abrir CRM: ${window.location.origin}`
  ].join('\n');

  const url =
    `https://calendar.google.com/calendar/render?action=TEMPLATE` +
    `&text=${encodeURIComponent(`Recordatorio IVIA (72h hábiles): ${name}`)}` +
    `&dates=${compactDate}/${endCompact}` +
    `&details=${encodeURIComponent(details)}`;

  els.btnGcalReminder.href = url;
}

function updateModalChannelHrefs() {
  if (!currentModalLead) return;
  const text = els.modalPitchTextarea.value || '';
  const phone = currentModalLead.phoneE164 || '';

  if (phone) {
    els.btnSendWhatsappModal.href = `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
  } else {
    els.btnSendWhatsappModal.href = `https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`;
  }

  const emails = currentModalLead.audit?.allEmails || [];
  if (emails.length > 0) {
    const subject =
      currentModalLead.pitches?.emailSubject ||
      `Consulta sobre ${currentModalLead.cleanName || currentModalLead.name}`;
    els.btnSendEmailModal.href = `mailto:${encodeURIComponent(emails[0])}?subject=${encodeURIComponent(
      subject
    )}&body=${encodeURIComponent(text)}`;
    els.btnSendEmailModal.classList.remove('hidden');
  } else {
    els.btnSendEmailModal.classList.add('hidden');
  }
}

function getAuditFreshnessInfo(lead) {
  const ref = lead.auditedAt || lead.createdAt;
  if (!ref) return { label: 'Sin fecha', stale: false };
  const days = Math.floor((Date.now() - new Date(ref).getTime()) / (1000 * 60 * 60 * 24));
  if (days <= 0) return { label: 'Auditado hoy', stale: false };
  if (days === 1) return { label: 'Auditado ayer', stale: false };
  return { label: `Auditado hace ${days} días`, stale: days > 14 };
}

function renderContactHistory(lead) {
  const history = Array.isArray(lead.contactHistory) ? lead.contactHistory : [];
  if (history.length === 0) {
    els.modalContactHistory.textContent = 'Historial: Sin contactos registrados todavía.';
    return;
  }
  const items = history.slice(-4).map((h) => {
    const localDay = formatShortDateCO(toColombiaDateStr(h.date));
    const ch = h.channel === 'email' ? 'Correo' : 'WA';
    const stageTxt = Number(h.stage) >= 2 ? 'Recordatorio 72h' : 'Contacto 1';
    const byTxt = h.userName ? ` · por ${h.userName}` : '';
    return `${stageTxt} (${ch} · ${localDay}${byTxt})`;
  });
  els.modalContactHistory.textContent = `Historial (${history.length}): ${items.join(' → ')}`;
}

function populateEditLeadInputs(lead) {
  els.editLeadName.value = lead.name || '';
  els.editLeadCategory.value = lead.category || '';
  els.editLeadPhone.value = lead.phone || '';
  els.editLeadWebsite.value = lead.website || '';
  els.editLeadCity.value = lead.city || '';
  els.editLeadAddress.value = lead.address || '';
  els.editLeadMapsUrl.value = lead.mapsUrl || '';
}

function getEditedBusinessPayload() {
  return {
    name: els.editLeadName.value.trim(),
    category: els.editLeadCategory.value.trim(),
    phone: els.editLeadPhone.value.trim(),
    website: els.editLeadWebsite.value.trim(),
    city: els.editLeadCity.value.trim(),
    address: els.editLeadAddress.value.trim(),
    mapsUrl: els.editLeadMapsUrl.value.trim()
  };
}

function renderLeadInfoCard(lead) {
  const audit = lead.audit || {};
  const websiteRaw = audit.normalizedUrl || lead.website || '';
  const websiteHref = safeHttpUrl(websiteRaw);
  const mapsHref = safeHttpUrl(lead.mapsUrl || '');
  const emails = audit.allEmails || [];
  const genericSet = new Set(audit.genericEmails || []);
  const social = audit.socialLinks || {};

  const socialEntries = [
    { key: 'instagram', label: 'Instagram' },
    { key: 'facebook', label: 'Facebook' },
    { key: 'linkedin', label: 'LinkedIn' },
    { key: 'tiktok', label: 'TikTok' }
  ]
    .map((s) => ({ ...s, href: safeHttpUrl(social[s.key]) }))
    .filter((s) => Boolean(s.href));

  const phoneHtml = lead.phone
    ? `<span class="phone-tag ${lead.isWhatsappMobile ? 'mobile' : ''}">${
        lead.isWhatsappMobile ? '📱 ' : '☎️ '
      }<a href="tel:${escapeHtml(lead.phone.replace(/\s+/g, ''))}" class="lead-info-link">${escapeHtml(
        lead.phone
      )}</a></span>
       <span class="lead-info-badge ${lead.isWhatsappMobile ? 'mobile' : ''}">${
         lead.isWhatsappMobile ? 'WhatsApp Móvil' : lead.phoneType === 'landline' ? 'Fijo' : 'Teléfono'
       }</span>
       <button type="button" class="btn-copy-inline" data-copy="${escapeHtml(lead.phone)}">📋 Copiar</button>`
    : '<span class="lead-info-badge danger">Sin teléfono</span>';

  const webHtml = websiteHref
    ? `<a href="${escapeHtml(websiteHref)}" target="_blank" rel="noopener noreferrer" class="lead-info-link">🌐 ${escapeHtml(
        websiteHref
      )} ↗</a>
       <button type="button" class="btn-copy-inline" data-copy="${escapeHtml(websiteHref)}">📋 Copiar</button>`
    : '<span class="lead-info-badge danger">❌ Sin sitio web</span>';

  const mapsHtml = mapsHref
    ? `<a href="${escapeHtml(mapsHref)}" target="_blank" rel="noopener noreferrer" class="lead-info-link">📍 Abrir en Google Maps ↗</a>
       <button type="button" class="btn-copy-inline" data-copy="${escapeHtml(mapsHref)}">📋 Copiar link</button>`
    : '<span style="color:#94a3b8;">Sin enlace de Google Maps</span>';

  const emailsHtml =
    emails.length > 0
      ? emails
          .map((email) => {
            const isGen = genericSet.has(email);
            return `<span class="lead-info-row">
              <a href="mailto:${escapeHtml(email)}" class="lead-info-link">✉️ ${escapeHtml(email)}</a>
              <span class="lead-info-badge ${isGen ? 'generic' : 'mobile'}">${
              isGen ? 'Genérico' : 'Corporativo'
            }</span>
              <button type="button" class="btn-copy-inline" data-copy="${escapeHtml(email)}">📋</button>
            </span>`;
          })
          .join('')
      : '<span style="color:#94a3b8;">Sin correos detectados</span>';

  const addressText = [lead.address, lead.city].filter(Boolean).join(' · ') || 'Sin dirección registrada';

  els.modalLeadInfoCard.innerHTML = `
    <div class="lead-info-grid">
      <div class="lead-info-item">
        <span class="lead-info-label">📱 Teléfono / WhatsApp</span>
        <div class="lead-info-row">${phoneHtml}</div>
      </div>
      <div class="lead-info-item">
        <span class="lead-info-label">🌐 Página Web</span>
        <div class="lead-info-row">${webHtml}</div>
      </div>
      <div class="lead-info-item">
        <span class="lead-info-label">📍 Google Maps y Ubicación</span>
        <div class="lead-info-row">${mapsHtml}</div>
        <div class="lead-info-row" style="color:#475569;font-size:0.76rem;">
          <span>${escapeHtml(addressText)}</span>
          ${
            lead.address
              ? `<button type="button" class="btn-copy-inline" data-copy="${escapeHtml(lead.address)}">📋 Dir.</button>`
              : ''
          }
        </div>
      </div>
      <div class="lead-info-item">
        <span class="lead-info-label">✉️ Correos Detectados (${emails.length})</span>
        <div style="display:flex;flex-direction:column;gap:0.3rem;">${emailsHtml}</div>
      </div>
      ${
        socialEntries.length > 0
          ? `<div class="lead-info-item full-width">
               <span class="lead-info-label">🔗 Redes Sociales</span>
               <div class="social-links-row">
                 ${socialEntries
                   .map(
                     (s) =>
                       `<a href="${escapeHtml(s.href)}" target="_blank" rel="noopener noreferrer" class="social-pill">${escapeHtml(
                         s.label
                       )} ↗</a>`
                   )
                   .join('')}
               </div>
             </div>`
          : ''
      }
      ${
        Array.isArray(lead.branches) && lead.branches.length > 0
          ? `<div class="lead-info-item full-width">
               <span class="lead-info-label">🏢 Otras sedes de esta empresa (${lead.branches.length})</span>
               <div style="display:flex;flex-direction:column;gap:0.3rem;">
                 ${lead.branches
                   .map((b) => {
                     const bMaps = safeHttpUrl(b.mapsUrl || '');
                     const parts = [
                       b.address || 'Sin dirección',
                       b.phone ? `Tel: ${b.phone}` : '',
                       b.reviewsCount ? `${b.reviewsCount} reseñas` : ''
                     ].filter(Boolean);
                     return `<div class="lead-info-row" style="font-size:0.75rem;color:#475569;">
                       <span>• ${escapeHtml(parts.join(' · '))}</span>
                       ${
                         bMaps
                           ? `<a href="${escapeHtml(bMaps)}" target="_blank" rel="noopener noreferrer" class="lead-info-link">Maps ↗</a>`
                           : ''
                       }
                     </div>`;
                   })
                   .join('')}
               </div>
             </div>`
          : ''
      }
    </div>
  `;
}

function renderAuditHistory(lead) {
  const history = Array.isArray(lead.auditHistory) ? lead.auditHistory : [];
  if (history.length === 0) {
    els.modalAuditHistory.classList.add('hidden');
    els.modalAuditHistory.innerHTML = '';
    return;
  }

  const sourceLabels = {
    scrape: 'Búsqueda Maps',
    reaudit: 'Re-auditoría manual',
    manual: 'Auditoría 1-Web'
  };

  const itemsHtml = [...history]
    .reverse()
    .slice(0, 6)
    .map((item) => {
      const dateLabel = item.date
        ? new Date(item.date).toLocaleString('es-CO', {
            day: 'numeric',
            month: 'short',
            hour: '2-digit',
            minute: '2-digit'
          })
        : '';
      const kindLabel =
        item.kind === 'worsened'
          ? '🔺 Empeoró / Oportunidad ↑'
          : item.kind === 'improved'
          ? '🔻 Mejoró'
          : '🔄 Cambió';
      const srcLabel = sourceLabels[item.source] || 'Auditoría';
      return `
        <div class="audit-history-item">
          <div class="audit-history-top">
            <span class="audit-delta-badge ${escapeHtml(item.kind || 'changed')}">${kindLabel}</span>
            <span class="audit-history-meta">${escapeHtml(srcLabel)} · ${escapeHtml(dateLabel)}</span>
          </div>
          <div class="audit-history-summary">${escapeHtml(item.summary || '')}</div>
        </div>
      `;
    })
    .join('');

  els.modalAuditHistory.innerHTML = `
    <div class="audit-history-header">
      <span>📈 Historial de cambios de auditoría y score (${history.length})</span>
    </div>
    <div class="audit-history-list">${itemsHtml}</div>
  `;
  els.modalAuditHistory.classList.remove('hidden');
}

// Abrir modal de Ficha Completa, Edición, Pitch y Auditoría
function openPitchModal(leadId, options = {}) {
  const { focusSection = 'top', keepEditOpen = false } = options;
  const lead = allLeads.find((l) => l.id === leadId);
  if (!lead) return;
  currentModalLead = lead;

  els.modalLeadName.textContent = lead.name || lead.cleanName || 'Negocio';
  els.modalLeadCategory.textContent = `${lead.category || 'Empresa'} · ${lead.city || 'Colombia'} · Score ${
    lead.score || 0
  }/100 (${lead.priority || 'MEDIA'})`;

  const subParts = [`★ ${lead.rating || '—'} (${lead.reviewsCount || 0} reseñas)`];
  if (lead.cleanName && lead.cleanName !== lead.name) {
    subParts.push(`Nombre corto en pitch: ${lead.cleanName}`);
  }
  if (lead.searchQuery) {
    subParts.push(`Búsqueda: ${lead.searchQuery}`);
  }
  if (lead.updatedBy?.fullName) {
    subParts.push(`Últ. cambio por ${lead.updatedBy.fullName}`);
  }
  els.modalLeadSub.textContent = subParts.join(' · ');

  const canEdit = Boolean(userLimits?.canEdit);
  els.btnToggleEditLead.classList.toggle('hidden', !canEdit);
  els.btnReauditLead.classList.toggle('hidden', !canEdit);
  els.btnSaveLeadModal.classList.toggle('hidden', !canEdit);
  els.btnSendWhatsappModal.classList.toggle('hidden', !canEdit);
  if (!canEdit) els.btnSendEmailModal.classList.add('hidden');
  els.modalCrmSelect.disabled = !canEdit;
  els.modalNotesInput.readOnly = !canEdit;
  els.modalFollowUpDate.disabled = !canEdit;
  els.modalPitchTextarea.readOnly = !canEdit;

  renderLeadInfoCard(lead);
  populateEditLeadInputs(lead);

  if (!keepEditOpen) {
    els.modalEditLeadPanel.classList.add('hidden');
    els.btnToggleEditLead.classList.remove('active');
  }

  const audit = lead.audit || {};
  const freshness = getAuditFreshnessInfo(lead);
  const sslStatusText =
    audit.urlType === 'NO_WEBSITE'
      ? 'Sin Sitio Web'
      : audit.urlType === 'SOCIAL_ONLY'
      ? `Solo ${audit.hostname}`
      : audit.reachable
      ? `${audit.hasValidSsl ? 'HTTPS Seguro' : '⚠️ Sin SSL'} (${audit.loadTimeMs || 0}ms${
          audit.softErrorWarning ? ` · ⚠️ HTTP ${audit.statusCode} interno` : ''
        })`
      : `Caído (${audit.error || 'Error'})`;

  els.modalAuditGrid.innerHTML = `
    <div class="audit-item">
      <span class="k">Diagnóstico Principal</span>
      <span class="v"><span class="pain-badge-main ${escapeHtml(lead.primaryOpportunity)}" style="margin:2px 0 0;">${escapeHtml(
    lead.primaryLabel
  )}</span></span>
    </div>
    <div class="audit-item">
      <span class="k">Plan IVIA Sugerido</span>
      <span class="v">${escapeHtml(lead.recommendedPlan)}</span>
    </div>
    <div class="audit-item">
      <span class="k">Estado Web &amp; SSL</span>
      <span class="v">${escapeHtml(sslStatusText)}</span>
    </div>
    <div class="audit-item">
      <span class="k">Servidor de Correo (MX)</span>
      <span class="v">${escapeHtml(audit.mxProvider || 'Sin dominio propio')}</span>
    </div>
    <div class="audit-item">
      <span class="k">Tecnología &amp; Móvil</span>
      <span class="v">${escapeHtml(audit.cms || 'N/A')} · Móvil: ${
    audit.hasMobileViewport ? 'Sí' : 'No'
  } · Botón WA: ${audit.hasWhatsappWidget ? 'Sí' : 'No'}</span>
    </div>
    <div class="audit-item">
      <span class="k">Frescura de Auditoría</span>
      <span class="v ${freshness.stale ? 'audit-stale' : ''}">${escapeHtml(freshness.label)}</span>
    </div>
  `;

  els.modalPainTags.innerHTML = (lead.painTags || [])
    .map((t) => `<span class="sub-tag">${escapeHtml(t)}</span>`)
    .join('');

  renderAuditHistory(lead);
  loadLeadActivity(lead.id);

  if (lead.hasUnreadAuditChange && userLimits?.canEdit) {
    lead.hasUnreadAuditChange = false;
    renderTable();
    apiFetch(`/api/leads/${lead.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hasUnreadAuditChange: false })
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.lead) {
          const idx = allLeads.findIndex((l) => l.id === data.lead.id);
          if (idx >= 0) allLeads[idx] = data.lead;
          renderTable();
        }
      })
      .catch(() => {});
  }

  const count = lead.followUpCount || 0;
  const defaultStage = count === 0 ? 1 : 2;
  setActiveStageTab(defaultStage);
  renderPitchPersonalizationBar(lead);

  els.modalPitchTextarea.value =
    defaultStage === 1 && lead.customPitch && count === 0
      ? lead.customPitch
      : getStagePitchText(lead, defaultStage);

  els.modalFollowUpDate.value = lead.nextFollowUpAt || '';
  userEditedFollowUpDate = false;
  renderFollowUpHint(lead);

  els.modalNotesInput.value = lead.notes || '';
  els.modalCrmSelect.value = lead.crmStatus || 'nuevo';
  renderContactHistory(lead);
  updateModalChannelHrefs();
  updateModalGcalHref();

  els.pitchModal.classList.remove('hidden');

  if (focusSection === 'pitch') {
    requestAnimationFrame(() => {
      els.modalPitchSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  } else {
    els.modalPitchBody.scrollTop = 0;
  }
}

// Event Listeners
document.querySelectorAll('.preset-chip').forEach((btn) => {
  btn.addEventListener('click', () => {
    els.inputQuery.value = btn.dataset.query || '';
    if (btn.dataset.location) els.inputLocation.value = btn.dataset.location;
  });
});

function setActiveFilter(filterName) {
  activeFilter = filterName || 'ALL';
  document.querySelectorAll('.kpi-card').forEach((c) => {
    c.classList.toggle('active', c.dataset.filter === activeFilter);
  });
  document.querySelectorAll('.filter-pill').forEach((p) => {
    p.classList.toggle('active', p.dataset.filter === activeFilter);
  });
  renderTable();
}

document.querySelectorAll('.kpi-card, .filter-pill').forEach((el) => {
  el.addEventListener('click', () => {
    setActiveFilter(el.dataset.filter || 'ALL');
  });
});

document.querySelectorAll('.pipeline-step').forEach((step) => {
  step.addEventListener('click', () => {
    if (els.filterCrm) els.filterCrm.value = step.dataset.crm || 'ALL';
    els.smartFocusBanner?.classList.add('hidden');
    renderTable();
  });
});

els.btnFilterMine?.addEventListener('click', () => {
  filterMineOnly = !filterMineOnly;
  els.btnFilterMine.classList.toggle('btn-mine-active', filterMineOnly);
  renderTable();
});

function resetAllLeadFilters() {
  if (els.filterSearch) els.filterSearch.value = '';
  if (els.filterCrm) els.filterCrm.value = 'ALL';
  if (els.filterSort) els.filterSort.value = 'score_desc';
  filterMineOnly = false;
  els.btnFilterMine?.classList.remove('btn-mine-active');
  els.smartFocusBanner?.classList.add('hidden');
  setActiveFilter('ALL');
}

els.btnResetFilters?.addEventListener('click', resetAllLeadFilters);
els.btnFocusAll?.addEventListener('click', resetAllLeadFilters);

els.btnFocusDue?.addEventListener('click', () => {
  if (els.filterCrm) els.filterCrm.value = 'ALL';
  if (els.filterSort) els.filterSort.value = 'followup_due';
  setActiveFilter('DUE_FOLLOWUP');
});

els.btnFocusNew?.addEventListener('click', () => {
  if (els.filterCrm) els.filterCrm.value = 'nuevo';
  if (els.filterSort) els.filterSort.value = 'score_desc';
  setActiveFilter('ALL');
});

els.scrapeForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const payload = {
    query: els.inputQuery.value.trim(),
    location: els.inputLocation.value.trim(),
    maxResults: Number(els.inputLimit.value) || 15,
    auditWebsites: els.inputAudit.checked,
    headless: els.inputHeadless.checked
  };

  try {
    const res = await apiFetch('/api/scrape/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (!res.ok) {
      appendConsoleLog('error', data.error || 'No se pudo iniciar la búsqueda');
      showToast({
        title: 'No se pudo iniciar',
        message: data.error || 'Error iniciando búsqueda',
        variant: 'warn'
      });
      if (data.job) updateJobStatusUI(data.job);
      return;
    }
    updateJobStatusUI(data.job);
  } catch (err) {
    appendConsoleLog('error', err.message);
  }
});

els.btnStop.addEventListener('click', async () => {
  const res = await apiFetch('/api/scrape/stop', { method: 'POST' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    showToast({
      title: 'Sin permisos',
      message: data.error || 'No puedes detener esta búsqueda.',
      variant: 'warn'
    });
  }
});

els.btnToggleConsole?.addEventListener('click', () => {
  const isHidden = els.consoleLogs.classList.toggle('hidden');
  els.btnToggleConsole.textContent = isHidden ? 'Ver detalle técnico' : 'Ocultar detalle técnico';
});

els.filterSearch.addEventListener('input', renderTable);
els.filterCrm.addEventListener('change', renderTable);
els.filterSort.addEventListener('change', renderTable);

els.leadsTbody.addEventListener('change', async (e) => {
  const select = e.target.closest('select[data-action="crm-change"]');
  if (!select) return;
  const id = select.dataset.id;
  const crmStatus = select.value;
  const res = await apiFetch(`/api/leads/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ crmStatus })
  });
  if (res.ok) {
    const { lead } = await res.json();
    const idx = allLeads.findIndex((l) => l.id === id);
    if (idx >= 0) allLeads[idx] = lead;
    renderTable();
  }
});

els.leadsTbody.addEventListener('click', async (e) => {
  const detailTrigger = e.target.closest('[data-action="open-detail"]');
  if (detailTrigger) {
    openPitchModal(detailTrigger.dataset.id, { focusSection: 'top' });
    return;
  }

  const pitchBtn = e.target.closest('button[data-action="open-pitch"]');
  if (pitchBtn) {
    openPitchModal(pitchBtn.dataset.id, { focusSection: 'pitch' });
    return;
  }

  const delBtn = e.target.closest('button[data-action="delete-lead"]');
  if (delBtn) {
    const id = delBtn.dataset.id;
    const res = await apiFetch(`/api/leads/${id}`, { method: 'DELETE' });
    if (res.ok) {
      allLeads = allLeads.filter((l) => l.id !== id);
      renderTable();
    }
  }
});

els.btnClearAll.addEventListener('click', async () => {
  if (!confirm('¿Estás seguro de eliminar todos los prospectos guardados?')) return;
  const res = await apiFetch('/api/leads', { method: 'DELETE' });
  if (res.ok) {
    allLeads = [];
    renderTable();
  }
});

// Eventos del Modal de Pitch, Cadencia y Seguimiento
document.querySelectorAll('.pitch-tab').forEach((tab) => {
  tab.addEventListener('click', async () => {
    if (!currentModalLead) return;
    const rawStage = tab.dataset.stage;
    if (rawStage === 'custom') {
      if (myTemplates.length === 0) await loadMyTemplates();
      setActiveStageTab('custom');
      return;
    }
    const stage = Number(rawStage) || 1;
    setActiveStageTab(stage);
    els.modalPitchTextarea.value = getStagePitchText(currentModalLead, stage);
    updateModalChannelHrefs();
  });
});

els.modalCustomTemplatesChips?.addEventListener('click', (e) => {
  const chip = e.target.closest('button[data-tpl-id]');
  if (!chip || !currentModalLead) return;
  const tpl = myTemplates.find((t) => t.id === chip.dataset.tplId);
  if (!tpl) return;
  document.querySelectorAll('.custom-tpl-chip').forEach((c) => c.classList.remove('active'));
  chip.classList.add('active');
  els.modalPitchTextarea.value = renderTemplateVariables(tpl.body, currentModalLead);
  updateModalChannelHrefs();
});

els.btnManageTemplatesFromModal?.addEventListener('click', () => {
  els.pitchModal.classList.add('hidden');
  switchView('templates');
});

document.querySelectorAll('.reply-chip').forEach((chip) => {
  chip.addEventListener('click', () => {
    if (!currentModalLead) return;
    const key = chip.dataset.reply;
    const replyText = currentModalLead.pitches?.replies?.[key] || '';
    if (!replyText) return;
    document.querySelectorAll('.reply-chip').forEach((c) => c.classList.remove('active'));
    chip.classList.add('active');
    els.modalPitchTextarea.value = replyText;
    updateModalChannelHrefs();
  });
});

document.querySelectorAll('.followup-quick-btns .chip-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const bizDays = Number(btn.dataset.bizDays) || 0;
    els.modalFollowUpDate.value = bizDays > 0 ? addBusinessDays(new Date(), bizDays) : '';
    userEditedFollowUpDate = true;
    renderFollowUpHint(currentModalLead);
    updateModalGcalHref();
  });
});

els.modalFollowUpDate.addEventListener('change', () => {
  const raw = els.modalFollowUpDate.value;
  let adjustedNotice = '';
  if (raw && !isBusinessDay(raw)) {
    const reason = getNonBusinessReason(raw) || 'día no hábil';
    const moved = nextBusinessDay(raw, true);
    els.modalFollowUpDate.value = moved;
    adjustedNotice = `↪️ ${formatShortDateCO(raw)} es ${reason} en Colombia; movido al siguiente día hábil (${formatShortDateCO(moved)}).`;
    showToast({
      title: '📅 Fecha ajustada a día hábil',
      message: `${formatShortDateCO(raw)} (${reason}) → ${formatShortDateCO(moved)}`,
      variant: 'info'
    });
  }
  userEditedFollowUpDate = true;
  renderFollowUpHint(currentModalLead, adjustedNotice);
  updateModalGcalHref();
});

els.modalNotesInput.addEventListener('input', updateModalGcalHref);

els.modalPitchTextarea.addEventListener('input', updateModalChannelHrefs);

els.btnReauditLead.addEventListener('click', async () => {
  if (!currentModalLead) return;
  const btn = els.btnReauditLead;
  const prevText = btn.textContent;
  btn.disabled = true;
  btn.textContent = '⏳ Auditando...';

  try {
    const res = await apiFetch(`/api/leads/${currentModalLead.id}/reaudit`, { method: 'POST' });
    const data = await res.json();
    if (res.ok && data.lead) {
      const idx = allLeads.findIndex((l) => l.id === data.lead.id);
      if (idx >= 0) allLeads[idx] = data.lead;
      renderTable();
      openPitchModal(data.lead.id);
      if (data.auditChange) {
        showToast({
          title: data.auditChange.kind === 'worsened' ? '🔔 Oportunidad aumentó' : '🔄 Cambio detectado',
          message: `${data.lead.name}: ${data.auditChange.summary}`,
          variant: data.auditChange.kind === 'worsened' ? 'warn' : 'info'
        });
      } else {
        showToast({
          title: '✅ Re-auditoría lista',
          message: `Sin cambios en ${data.lead.name}`,
          variant: 'success'
        });
      }
    }
  } finally {
    btn.disabled = false;
    btn.textContent = prevText;
  }
});

els.btnCopyPitch.addEventListener('click', async () => {
  await navigator.clipboard.writeText(els.modalPitchTextarea.value);
  const prev = els.btnCopyPitch.textContent;
  els.btnCopyPitch.textContent = '✅ ¡Copiado!';
  setTimeout(() => {
    els.btnCopyPitch.textContent = prev;
  }, 1500);
});

els.modalLeadInfoCard.addEventListener('click', async (e) => {
  const copyBtn = e.target.closest('.btn-copy-inline');
  if (!copyBtn) return;
  const value = copyBtn.dataset.copy || '';
  if (!value) return;
  try {
    await navigator.clipboard.writeText(value);
    const prev = copyBtn.textContent;
    copyBtn.textContent = '✅';
    setTimeout(() => {
      copyBtn.textContent = prev;
    }, 1200);
  } catch (_) {}
});

els.btnToggleEditLead.addEventListener('click', () => {
  if (!currentModalLead) return;
  const isOpening = els.modalEditLeadPanel.classList.contains('hidden');
  if (isOpening) {
    populateEditLeadInputs(currentModalLead);
    els.modalEditLeadPanel.classList.remove('hidden');
    els.btnToggleEditLead.classList.add('active');
    els.editLeadName.focus();
  } else {
    els.modalEditLeadPanel.classList.add('hidden');
    els.btnToggleEditLead.classList.remove('active');
  }
});

els.btnCancelEditLead.addEventListener('click', () => {
  if (currentModalLead) populateEditLeadInputs(currentModalLead);
  els.modalEditLeadPanel.classList.add('hidden');
  els.btnToggleEditLead.classList.remove('active');
});

async function saveBusinessFieldsAndMaybeReaudit() {
  if (!currentModalLead) return null;
  const payload = getEditedBusinessPayload();
  const prevWebsite = (currentModalLead.website || '').trim();
  const websiteChanged = payload.website !== prevWebsite;

  const res = await apiFetch(`/api/leads/${currentModalLead.id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  if (!res.ok) return null;

  let { lead } = await res.json();

  if (websiteChanged && payload.website) {
    const reauditRes = await apiFetch(`/api/leads/${lead.id}/reaudit`, { method: 'POST' });
    if (reauditRes.ok) {
      const reauditData = await reauditRes.json();
      if (reauditData.lead) lead = reauditData.lead;
    }
  }

  const idx = allLeads.findIndex((l) => l.id === lead.id);
  if (idx >= 0) allLeads[idx] = lead;
  renderTable();
  return lead;
}

els.btnSaveBusinessData.addEventListener('click', async () => {
  if (!currentModalLead) return;
  const btn = els.btnSaveBusinessData;
  const prevText = btn.textContent;
  btn.disabled = true;
  btn.textContent = '⏳ Guardando...';
  try {
    const updatedLead = await saveBusinessFieldsAndMaybeReaudit();
    if (updatedLead) {
      openPitchModal(updatedLead.id, { focusSection: 'top', keepEditOpen: false });
    }
  } finally {
    btn.disabled = false;
    btn.textContent = prevText;
  }
});

els.btnSaveLeadModal.addEventListener('click', async () => {
  if (!currentModalLead) return;
  const editPanelOpen = !els.modalEditLeadPanel.classList.contains('hidden');
  const prevWebsite = (currentModalLead.website || '').trim();
  const businessPayload = editPanelOpen ? getEditedBusinessPayload() : {};
  const websiteChanged = editPanelOpen && businessPayload.website !== prevWebsite;

  const res = await apiFetch(`/api/leads/${currentModalLead.id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ...businessPayload,
      notes: els.modalNotesInput.value,
      crmStatus: els.modalCrmSelect.value,
      nextFollowUpAt: els.modalFollowUpDate.value || null,
      customPitch: els.modalPitchTextarea.value
    })
  });
  if (res.ok) {
    let { lead } = await res.json();
    if (websiteChanged && businessPayload.website) {
      const reauditRes = await apiFetch(`/api/leads/${lead.id}/reaudit`, { method: 'POST' });
      if (reauditRes.ok) {
        const reauditData = await reauditRes.json();
        if (reauditData.lead) lead = reauditData.lead;
      }
    }
    const idx = allLeads.findIndex((l) => l.id === lead.id);
    if (idx >= 0) allLeads[idx] = lead;
    renderTable();
    els.pitchModal.classList.add('hidden');
  }
});

async function recordLeadContact(channel) {
  if (!currentModalLead) return;
  const recordContact = {
    stage: currentStage,
    channel,
    message: els.modalPitchTextarea.value
  };
  if (userEditedFollowUpDate) {
    recordContact.nextFollowUpAt = els.modalFollowUpDate.value || null;
  }

  const res = await apiFetch(`/api/leads/${currentModalLead.id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      crmStatus: els.modalCrmSelect.value === 'nuevo' ? 'contactado' : els.modalCrmSelect.value,
      notes: els.modalNotesInput.value,
      customPitch: els.modalPitchTextarea.value,
      recordContact
    })
  });

  if (res.ok) {
    const { lead } = await res.json();
    currentModalLead = lead;
    const idx = allLeads.findIndex((l) => l.id === lead.id);
    if (idx >= 0) allLeads[idx] = lead;
    els.modalCrmSelect.value = lead.crmStatus;
    els.modalFollowUpDate.value = lead.nextFollowUpAt || '';
    userEditedFollowUpDate = false;
    renderContactHistory(lead);
    renderFollowUpHint(lead);
    updateModalGcalHref();
    renderTable();
    if (lead.nextFollowUpAt) {
      showToast({
        title: '⏰ Recordatorio 72h programado',
        message: `Se alertará el ${formatShortDateCO(lead.nextFollowUpAt)} (3 días hábiles en Colombia).`,
        variant: 'success'
      });
    } else if ((lead.followUpCount || 0) >= 2) {
      showToast({
        title: '✅ Ciclo de seguimiento completo (2/2)',
        message: `Contacto 1 y Recordatorio 72h enviados a ${lead.cleanName || lead.name}.`,
        variant: 'info'
      });
    }
  }
}

els.btnSendWhatsappModal.addEventListener('click', () => {
  recordLeadContact('whatsapp');
});

els.btnSendEmailModal.addEventListener('click', () => {
  recordLeadContact('email');
});

els.btnCloseModal.addEventListener('click', () => {
  els.pitchModal.classList.add('hidden');
});

els.pitchModal.addEventListener('click', (e) => {
  if (e.target === els.pitchModal) {
    els.pitchModal.classList.add('hidden');
  }
});

// Modal de Auditoría Individual
els.btnOpenSingle?.addEventListener('click', () => {
  els.singleModal.classList.remove('hidden');
});

els.btnSearchSingleCard?.addEventListener('click', () => {
  els.singleModal.classList.remove('hidden');
});

els.btnCloseSingle.addEventListener('click', () => {
  els.singleModal.classList.add('hidden');
});

els.singleModal.addEventListener('click', (e) => {
  if (e.target === els.singleModal) {
    els.singleModal.classList.add('hidden');
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (!els.pitchModal.classList.contains('hidden')) {
      els.pitchModal.classList.add('hidden');
    }
    if (!els.singleModal.classList.contains('hidden')) {
      els.singleModal.classList.add('hidden');
    }
    if (els.passwordModal && !els.passwordModal.classList.contains('hidden')) {
      els.passwordModal.classList.add('hidden');
    }
    closeSidebar();
  }
});

els.singleForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const submitBtn = document.getElementById('btn-submit-single-audit');
  submitBtn.disabled = true;
  submitBtn.textContent = 'Auditando...';

  try {
    const res = await apiFetch('/api/audit-single', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: document.getElementById('single-name').value,
        category: document.getElementById('single-category').value,
        city: document.getElementById('single-city').value,
        phone: document.getElementById('single-phone').value,
        website: document.getElementById('single-website').value
      })
    });
    const data = await res.json();
    if (res.ok && data.lead) {
      els.singleModal.classList.add('hidden');
      els.singleForm.reset();
      openPitchModal(data.lead.id);
    }
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = 'Ejecutar Auditoría IVIA';
  }
});

// ══════════════════════════════════════════════════════════════════════════════
// SESIÓN, ROLES, PANEL DE PERFILES Y BITÁCORA DE AUDITORÍA
// ══════════════════════════════════════════════════════════════════════════════

const ACTION_LABELS = {
  LOGIN: '🔑 Inicio de sesión',
  CRM_ACCESS: '🟢 Ingreso al CRM',
  LOGOUT: '🚪 Cierre de sesión',
  USER_CREATE: '👤 Perfil creado',
  USER_UPDATE: '✏️ Perfil actualizado',
  USER_DISABLE: '🚫 Perfil desactivado',
  USER_ENABLE: '✅ Perfil reactivado',
  PASSWORD_CHANGE: '🔐 Cambio de contraseña',
  SCRAPE_START: '🔎 Búsqueda Maps',
  SCRAPE_COMPLETE: '✅ Búsqueda finalizada',
  SCRAPE_STOP: '⏹️ Búsqueda detenida',
  LEAD_CREATE: '➕ Prospecto nuevo',
  LEAD_UPDATE_CRM: '📝 Cambio CRM / Nota',
  LEAD_CONTACT_RECORDED: '💬 Contacto enviado',
  LEAD_EDIT_INFO: '🏢 Edición negocio',
  LEAD_UPDATE_AUDIT: '🔄 Auditoría actualizada',
  LEAD_REAUDIT: '🌐 Re-auditoría web',
  LEAD_DELETE: '🗑️ Prospecto eliminado',
  LEADS_CLEAR: '⚠️ Base vaciada',
  LEADS_RESCORE: '⚙️ Recálculo score',
  EXPORT_XLSX: '📊 Exportación Excel',
  EXPORT_CSV: '📄 Exportación CSV',
  MIGRATE_JSON: '📦 Migración JSON',
  HISTORY_BACKFILL: '🗂️ Asignación histórica',
  TEMPLATE_CREATE: '💬 Plantilla creada',
  TEMPLATE_UPDATE: '✏️ Plantilla editada',
  TEMPLATE_DELETE: '🗑️ Plantilla eliminada'
};

function formatDateTimeCO(isoStr) {
  if (!isoStr) return '—';
  try {
    return new Date(isoStr).toLocaleString('es-CO', {
      timeZone: 'America/Bogota',
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch (_) {
    return isoStr;
  }
}

function formatAuditChangesHtml(changes) {
  if (!changes || typeof changes !== 'object') return '<span style="color:#94a3b8;">—</span>';
  const fieldLabels = {
    crmStatus: 'Estado',
    notes: 'Notas',
    nextFollowUpAt: 'Seguimiento',
    customPitch: 'Mensaje',
    name: 'Nombre',
    category: 'Rubro',
    city: 'Ciudad',
    address: 'Dirección',
    phone: 'Teléfono',
    website: 'Web',
    mapsUrl: 'Maps',
    fullName: 'Nombre',
    role: 'Rol',
    isActive: 'Activo',
    summary: 'Resultado',
    auditSummary: 'Auditoría',
    maxResults: 'Meta',
    auditWebsites: 'Auditar web',
    totalAnalizados: 'Analizados',
    source: 'Origen',
    exportedLeads: 'Exportados',
    score: 'Score',
    mergedBranch: 'Sede consolidada'
  };
  const sourceLabels = {
    scrape: 'Búsqueda Maps',
    manual: 'Auditoría manual',
    reaudit: 'Re-auditoría web'
  };

  const pills = [];
  if ('scoreBefore' in changes && 'scoreAfter' in changes) {
    pills.push(
      `<span class="audit-diff-pill"><strong>Score:</strong> ${escapeHtml(changes.scoreBefore)} → ${escapeHtml(changes.scoreAfter)}</span>`
    );
  }

  for (const [key, val] of Object.entries(changes)) {
    if ((key === 'scoreBefore' || key === 'scoreAfter') && 'scoreBefore' in changes && 'scoreAfter' in changes) {
      continue;
    }
    if (key === 'detalle') {
      pills.push(`<span class="audit-diff-pill">${escapeHtml(String(val))}</span>`);
      continue;
    }
    const label = fieldLabels[key] || key;
    if (val && typeof val === 'object' && ('before' in val || 'after' in val)) {
      const beforeTxt = String(val.before ?? '—').slice(0, 35) || 'vacío';
      const afterTxt = String(val.after ?? '—').slice(0, 35) || 'vacío';
      pills.push(`<span class="audit-diff-pill"><strong>${escapeHtml(label)}:</strong> ${escapeHtml(beforeTxt)} → ${escapeHtml(afterTxt)}</span>`);
    } else if (key === 'contactRecorded' && val && typeof val === 'object') {
      pills.push(`<span class="audit-diff-pill"><strong>${escapeHtml(val.channel || 'WA')} etapa ${escapeHtml(val.stage)}:</strong> ${escapeHtml((val.preview || '').slice(0, 50))}</span>`);
    } else if (key === 'auditWebsites' || key === 'mergedBranch') {
      pills.push(`<span class="audit-diff-pill"><strong>${escapeHtml(label)}:</strong> ${val ? 'Sí' : 'No'}</span>`);
    } else if (key === 'source') {
      pills.push(`<span class="audit-diff-pill"><strong>${escapeHtml(label)}:</strong> ${escapeHtml(sourceLabels[val] || String(val))}</span>`);
    } else {
      pills.push(`<span class="audit-diff-pill"><strong>${escapeHtml(label)}:</strong> ${escapeHtml(typeof val === 'object' ? JSON.stringify(val) : String(val))}</span>`);
    }
  }
  return pills.join('') || '<span style="color:#94a3b8;">—</span>';
}

async function loadLeadActivity(leadId) {
  if (!els.modalLeadActivity) return;
  els.modalLeadActivity.classList.add('hidden');
  els.modalLeadActivity.innerHTML = '';
  try {
    const res = await apiFetch(`/api/leads/${leadId}/activity`);
    if (!res.ok) return;
    const data = await res.json();
    const logs = data.logs || [];
    if (logs.length === 0) return;

    const rowsHtml = logs
      .slice(0, 12)
      .map((item) => {
        const label = ACTION_LABELS[item.action] || item.action;
        return `
          <div class="audit-history-item">
            <div class="audit-history-top">
              <span class="audit-delta-badge changed">${escapeHtml(label)}</span>
              <span class="audit-history-meta">${escapeHtml(item.userFullName)} (@${escapeHtml(item.username)}) · ${escapeHtml(formatDateTimeCO(item.createdAt))}</span>
            </div>
            <div class="audit-history-summary" style="font-weight:400;margin-top:0.2rem;">${formatAuditChangesHtml(item.changes)}</div>
          </div>
        `;
      })
      .join('');

    els.modalLeadActivity.innerHTML = `
      <div class="audit-history-header">
        <span>🧾 Historial de cambios por usuario (${logs.length})</span>
      </div>
      <div class="audit-history-list">${rowsHtml}</div>
    `;
    els.modalLeadActivity.classList.remove('hidden');
  } catch (_) {}
}

function applyScrapeLimitOptions(maxLimit) {
  if (!els.inputLimit) return;
  const allPresets = [
    { value: 5, label: '5 (Prueba rápida)' },
    { value: 10, label: '10 prospectos' },
    { value: 15, label: '15 prospectos' },
    { value: 20, label: '20 prospectos (Máx. operador)' },
    { value: 30, label: '30 prospectos' },
    { value: 50, label: '50 prospectos' },
    { value: 100, label: '100 prospectos' }
  ];
  const allowed = allPresets.filter((opt) => opt.value <= (maxLimit || 20));
  els.inputLimit.innerHTML = allowed
    .map((opt) => `<option value="${opt.value}">${escapeHtml(opt.label)}</option>`)
    .join('');
  const preferred = allowed.find((o) => o.value === 15) || allowed[allowed.length - 1];
  if (preferred) els.inputLimit.value = String(preferred.value);
}

const VIEW_META = {
  leads: {
    title: 'Prospectos y Seguimiento',
    subtitle: 'Filtra oportunidades, actualiza estados CRM y contacta por WhatsApp en 1 clic.'
  },
  search: {
    title: 'Buscar nuevos clientes',
    subtitle: 'Encuentra negocios en Google Maps y detecta oportunidades comerciales automáticamente.'
  },
  templates: {
    title: 'Mis mensajes personalizados',
    subtitle: 'Crea tus propios guiones de WhatsApp o correo y úsalos en 1 clic dentro de cada prospecto.'
  },
  help: {
    title: 'Guía comercial IVIA',
    subtitle: 'Planes oficiales, precios, garantía cero anticipos y respuestas rápidas de ivia.ingversia.com.'
  },
  admin: {
    title: 'Equipo y actividad',
    subtitle: 'Crea perfiles para el equipo de Ingversia y revisa quién realizó cada cambio.'
  }
};

function getInitials(fullName) {
  const parts = String(fullName || 'U').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

function getFriendlyRole(role) {
  if (role === 'admin') return 'Administrador';
  if (role === 'operador') return 'Comercial / Operador';
  return 'Solo lectura';
}

function closeSidebar() {
  els.sidebar?.classList.remove('open');
  els.sidebarBackdrop?.classList.add('hidden');
}

function openSidebar() {
  els.sidebar?.classList.add('open');
  els.sidebarBackdrop?.classList.remove('hidden');
}

async function switchView(viewName) {
  if (viewName === 'search' && !userLimits?.canScrape) viewName = 'leads';
  if (viewName === 'templates' && !userLimits?.canEdit) viewName = 'leads';
  if (viewName === 'admin' && !userLimits?.isAdmin) viewName = 'leads';

  const views = {
    leads: els.viewLeads,
    search: els.viewSearch,
    templates: els.viewTemplates,
    help: els.viewHelp,
    admin: els.viewAdmin
  };
  const navs = {
    leads: els.navLeads,
    search: els.navSearch,
    templates: els.navTemplates,
    help: els.navHelp,
    admin: els.navAdmin
  };
  const mobileNavs = {
    leads: els.mobileNavLeads,
    search: els.mobileNavSearch,
    templates: els.mobileNavTemplates,
    help: els.mobileNavHelp,
    admin: els.mobileNavAdmin
  };

  for (const [key, section] of Object.entries(views)) {
    section?.classList.toggle('hidden', key !== viewName);
  }
  for (const [key, btn] of Object.entries(navs)) {
    btn?.classList.toggle('active', key === viewName);
  }
  for (const [key, btn] of Object.entries(mobileNavs)) {
    btn?.classList.toggle('active', key === viewName);
  }

  const meta = VIEW_META[viewName] || VIEW_META.leads;
  if (els.viewTitle) els.viewTitle.textContent = meta.title;
  if (els.viewSubtitle) els.viewSubtitle.textContent = meta.subtitle;

  closeSidebar();
  if (window.innerWidth <= 768) {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  if (viewName === 'templates') {
    await loadMyTemplates();
  } else if (viewName === 'admin' && userLimits?.isAdmin) {
    await loadAdminUsers();
    await loadAuditLogs();
  }
}

function applySessionUI() {
  if (!currentUser || !userLimits) return;
  els.loginScreen.classList.add('hidden');
  els.appShell.classList.remove('hidden');

  if (els.userAvatarInitials) {
    els.userAvatarInitials.textContent = getInitials(currentUser.fullName || currentUser.username);
  }
  if (els.userSessionName) els.userSessionName.textContent = currentUser.fullName;
  if (els.userSessionRole) els.userSessionRole.textContent = getFriendlyRole(currentUser.role);

  els.navAdmin?.classList.toggle('hidden', !userLimits.isAdmin);
  els.navSearch?.classList.toggle('hidden', !userLimits.canScrape);
  els.navTemplates?.classList.toggle('hidden', !userLimits.canEdit);
  els.mobileNavAdmin?.classList.toggle('hidden', !userLimits.isAdmin);
  els.mobileNavSearch?.classList.toggle('hidden', !userLimits.canScrape);
  els.mobileNavTemplates?.classList.toggle('hidden', !userLimits.canEdit);
  els.tplSharedWrap?.classList.toggle('hidden', !userLimits.isAdmin);
  els.btnClearAll?.classList.toggle('hidden', !userLimits.canDelete);
  els.scrapePanel?.classList.toggle('hidden', !userLimits.canScrape);
  els.btnOpenSingle?.classList.toggle('hidden', !userLimits.canScrape);
  els.btnExportXlsx?.classList.toggle('hidden', !userLimits.canExport);
  els.btnExportCsv?.classList.toggle('hidden', !userLimits.canExport);

  if (els.optionHeadlessWrap) {
    els.optionHeadlessWrap.classList.toggle('hidden', Boolean(userLimits.forceHeadless));
  }
  applyScrapeLimitOptions(userLimits.maxScrapeResults);
  switchView('leads');
  loadMyTemplates();
}

let lastPresencePingAt = Date.now();

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || !currentUser) return;
  const now = Date.now();
  if (now - lastPresencePingAt < 2 * 60 * 1000) return;
  lastPresencePingAt = now;
  fetch('/api/auth/me', { credentials: 'same-origin' }).catch(() => {});
});

async function bootstrapSession() {
  try {
    const res = await fetch('/api/auth/me', { credentials: 'same-origin' });
    if (!res.ok) {
      handleUnauthorized();
      els.loginUsername?.focus();
      return;
    }
    const data = await res.json();
    currentUser = data.user;
    userLimits = data.limits;
    applySessionUI();
    await fetchInitialLeads();
    connectSse();
  } catch (_) {
    handleUnauthorized();
  }
}

const btnToggleLoginPwd = document.getElementById('btn-toggle-login-pwd');
btnToggleLoginPwd?.addEventListener('click', () => {
  if (!els.loginPassword) return;
  const isPwd = els.loginPassword.type === 'password';
  els.loginPassword.type = isPwd ? 'text' : 'password';
  btnToggleLoginPwd.setAttribute('aria-label', isPwd ? 'Ocultar contraseña' : 'Mostrar contraseña');
});

els.loginForm?.addEventListener('submit', async (e) => {
  e.preventDefault();
  els.loginError.classList.add('hidden');
  els.btnLoginSubmit.disabled = true;
  els.btnLoginSubmit.textContent = 'Verificando...';

  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: els.loginUsername.value.trim(),
        password: els.loginPassword.value
      })
    });
    const data = await res.json();
    if (!res.ok) {
      els.loginError.textContent = data.error || 'No se pudo iniciar sesión.';
      els.loginError.classList.remove('hidden');
      return;
    }
    els.loginPassword.value = '';
    currentUser = data.user;
    userLimits = data.limits;
    applySessionUI();
    await fetchInitialLeads();
    connectSse();
  } catch (err) {
    els.loginError.textContent = 'Error de conexión con el servidor.';
    els.loginError.classList.remove('hidden');
  } finally {
    els.btnLoginSubmit.disabled = false;
    els.btnLoginSubmit.textContent = 'Ingresar al CRM';
  }
});

els.btnLogout?.addEventListener('click', async () => {
  await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' }).catch(() => {});
  handleUnauthorized();
});

// Cambiar contraseña propia
els.btnOpenPassword?.addEventListener('click', () => {
  els.passwordForm.reset();
  els.passwordModal.classList.remove('hidden');
});

els.btnClosePasswordModal?.addEventListener('click', () => {
  els.passwordModal.classList.add('hidden');
});

els.passwordModal?.addEventListener('click', (e) => {
  if (e.target === els.passwordModal) els.passwordModal.classList.add('hidden');
});

els.passwordForm?.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (els.pwdNew.value !== els.pwdConfirm.value) {
    showToast({ title: 'Error', message: 'Las contraseñas nuevas no coinciden.', variant: 'warn' });
    return;
  }
  const res = await apiFetch('/api/auth/change-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      currentPassword: els.pwdCurrent.value,
      newPassword: els.pwdNew.value
    })
  });
  const data = await res.json();
  if (!res.ok) {
    showToast({ title: 'Error', message: data.error || 'No se pudo cambiar la contraseña.', variant: 'warn' });
    return;
  }
  els.passwordModal.classList.add('hidden');
  els.passwordForm.reset();
  showToast({ title: '✅ Contraseña actualizada', message: 'Tu nueva clave ya está activa.', variant: 'success' });
});

function formatUserActivityCellHtml(user) {
  const act = user?.activity || {};
  const chips = [];
  if (act.messagesSent > 0) {
    chips.push(`<span class="user-activity-chip" title="Mensajes enviados por WhatsApp o Correo">💬 ${act.messagesSent} msg</span>`);
  }
  if (act.crmUpdates > 0) {
    chips.push(`<span class="user-activity-chip" title="Cambios de estado, notas o datos del negocio">📝 ${act.crmUpdates} CRM</span>`);
  }
  if (act.reaudits > 0) {
    chips.push(`<span class="user-activity-chip" title="Re-auditorías web ejecutadas">🌐 ${act.reaudits} reaud.</span>`);
  }
  if (act.searches > 0) {
    chips.push(`<span class="user-activity-chip" title="Búsquedas de prospectos en Google Maps">🔎 ${act.searches} búsq.</span>`);
  }
  if (act.crmVisits > 0) {
    chips.push(`<span class="user-activity-chip" title="Ingresos al CRM">🟢 ${act.crmVisits} ingr.</span>`);
  }

  const chipsHtml =
    chips.length > 0
      ? `<div class="user-activity-chips">${chips.join('')}</div>`
      : '<span style="color:#94a3b8;font-size:0.74rem;">Sin actividad registrada</span>';

  let lastHtml = '';
  if (act.lastAction) {
    const label = ACTION_LABELS[act.lastAction.action] || act.lastAction.action;
    const target = act.lastAction.entityLabel ? ` · ${act.lastAction.entityLabel}` : '';
    const line = `Últ.: ${label}${target}`;
    lastHtml = `<div class="user-last-action" title="${escapeHtml(`${line} (${formatDateTimeCO(act.lastAction.createdAt)})`)}">${escapeHtml(line)}</div>`;
  }

  return `${chipsHtml}${lastHtml}`;
}

function getAuditPeriodSinceIso(period) {
  if (!period || period === 'all') return '';
  if (period === 'today') {
    const todayCo = getColombiaTodayStr();
    return new Date(`${todayCo}T00:00:00-05:00`).toISOString();
  }
  const days = period === '7d' ? 7 : period === '30d' ? 30 : 0;
  if (!days) return '';
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
}

function openUserActivityLog(userId) {
  document.querySelectorAll('.admin-tab').forEach((t) => {
    t.classList.toggle('active', t.dataset.adminTab === 'logs');
  });
  els.adminTabUsers?.classList.add('hidden');
  els.adminTabLogs?.classList.remove('hidden');
  if (els.auditFilterUser) els.auditFilterUser.value = String(userId || '');
  if (els.auditFilterAction) els.auditFilterAction.value = '';
  if (els.auditFilterSearch) els.auditFilterSearch.value = '';
  loadAuditLogs();
}

// Panel Admin (Perfiles & Bitácora)
async function loadAdminUsers() {
  const res = await apiFetch('/api/admin/users');
  if (!res.ok) return;
  const data = await res.json();
  adminUsersCache = data.users || [];

  if (els.auditFilterUser) {
    const prevVal = els.auditFilterUser.value;
    els.auditFilterUser.innerHTML =
      '<option value="">Todos los usuarios</option>' +
      adminUsersCache
        .map((u) => `<option value="${escapeHtml(u.id)}">${escapeHtml(u.fullName)} (@${escapeHtml(u.username)})</option>`)
        .join('');
    els.auditFilterUser.value = prevVal;
  }

  els.adminUsersTbody.innerHTML = adminUsersCache
    .map((u) => {
      const isSelf = u.id === currentUser?.id;
      return `
        <tr>
          <td><strong>${escapeHtml(u.fullName)}</strong></td>
          <td><code>@${escapeHtml(u.username)}</code></td>
          <td>
            <select class="toolbar-select" data-admin-role="${escapeHtml(u.id)}" ${isSelf ? 'disabled' : ''}>
              <option value="admin" ${u.role === 'admin' ? 'selected' : ''}>Admin</option>
              <option value="operador" ${u.role === 'operador' ? 'selected' : ''}>Operador</option>
              <option value="visor" ${u.role === 'visor' ? 'selected' : ''}>Visor</option>
            </select>
          </td>
          <td>
            <span class="status-badge ${u.isActive ? 'active' : 'inactive'}">
              ${u.isActive ? 'Activo' : 'Desactivado'}
            </span>
          </td>
          <td title="${
            u.lastLoginAt
              ? escapeHtml(`Último inicio de sesión: ${formatDateTimeCO(u.lastLoginAt)}`)
              : ''
          }">${escapeHtml(formatDateTimeCO(u.lastSeenAt || u.lastLoginAt))}</td>
          <td>${formatUserActivityCellHtml(u)}</td>
          <td style="text-align:right;white-space:nowrap;">
            <button type="button" class="btn btn-light-outline btn-sm" data-admin-view-activity="${escapeHtml(u.id)}" title="Ver historial detallado de este usuario">📋 Actividad</button>
            <button type="button" class="btn btn-light-outline btn-sm" data-admin-reset-pwd="${escapeHtml(u.id)}">🔑 Clave</button>
            ${
              !isSelf
                ? `<button type="button" class="btn btn-light-outline btn-sm" data-admin-toggle="${escapeHtml(u.id)}" data-active="${
                    u.isActive ? '1' : '0'
                  }">${u.isActive ? 'Desactivar' : 'Activar'}</button>`
                : ''
            }
          </td>
        </tr>
      `;
    })
    .join('');
}

async function loadAuditLogs() {
  const params = new URLSearchParams();
  if (els.auditFilterUser.value) params.set('userId', els.auditFilterUser.value);
  if (els.auditFilterAction.value) params.set('action', els.auditFilterAction.value);
  if (els.auditFilterSearch.value.trim()) params.set('search', els.auditFilterSearch.value.trim());
  const sinceIso = getAuditPeriodSinceIso(els.auditFilterPeriod?.value || 'all');
  if (sinceIso) params.set('since', sinceIso);
  params.set('limit', '150');

  const res = await apiFetch(`/api/admin/audit-logs?${params.toString()}`);
  if (!res.ok) return;
  const data = await res.json();
  const logs = data.logs || [];

  if (els.adminAuditSummary) {
    if (logs.length === 0) {
      els.adminAuditSummary.classList.add('hidden');
      els.adminAuditSummary.innerHTML = '';
    } else {
      const visits = logs.filter((l) => l.action === 'CRM_ACCESS' || l.action === 'LOGIN').length;
      const messages = logs.filter((l) => l.action === 'LEAD_CONTACT_RECORDED').length;
      const crmChanges = logs.filter((l) => l.action === 'LEAD_UPDATE_CRM' || l.action === 'LEAD_EDIT_INFO').length;
      const reaudits = logs.filter((l) => l.action === 'LEAD_REAUDIT').length;
      const searches = logs.filter((l) => l.action === 'SCRAPE_START').length;
      const totalLabel = data.total > logs.length ? `${logs.length} de ${data.total}` : `${logs.length}`;
      els.adminAuditSummary.innerHTML = [
        `<span class="audit-summary-pill">Mostrando: <strong>${escapeHtml(totalLabel)}</strong></span>`,
        `<span class="audit-summary-pill">🟢 Ingresos: <strong>${visits}</strong></span>`,
        `<span class="audit-summary-pill">💬 Mensajes: <strong>${messages}</strong></span>`,
        `<span class="audit-summary-pill">📝 Cambios CRM: <strong>${crmChanges}</strong></span>`,
        `<span class="audit-summary-pill">🌐 Re-auditorías: <strong>${reaudits}</strong></span>`,
        `<span class="audit-summary-pill">🔎 Búsquedas: <strong>${searches}</strong></span>`
      ].join('');
      els.adminAuditSummary.classList.remove('hidden');
    }
  }

  if (logs.length === 0) {
    els.adminAuditTbody.innerHTML = '<tr><td colspan="5" class="empty-state">Sin eventos registrados con estos filtros.</td></tr>';
    return;
  }

  const leadIdsSet = new Set(allLeads.map((l) => l.id));

  els.adminAuditTbody.innerHTML = logs
    .map((log) => {
      const actionLabel = ACTION_LABELS[log.action] || log.action;
      const targetText = log.entityLabel || log.entityId || '—';
      const canOpenLead =
        log.entityType === 'lead' && log.entityId && leadIdsSet.has(log.entityId);
      const targetHtml = canOpenLead
        ? `<button type="button" class="audit-lead-link" data-audit-open-lead="${escapeHtml(log.entityId)}">${escapeHtml(targetText)}</button>`
        : escapeHtml(targetText);
      return `
        <tr>
          <td style="white-space:nowrap;">${escapeHtml(formatDateTimeCO(log.createdAt))}</td>
          <td><strong>${escapeHtml(log.userFullName)}</strong><br/><span style="color:#64748b;">@${escapeHtml(log.username)}</span></td>
          <td>${escapeHtml(actionLabel)}</td>
          <td>${targetHtml}</td>
          <td>${formatAuditChangesHtml(log.changes)}</td>
        </tr>
      `;
    })
    .join('');
}

els.navLeads?.addEventListener('click', () => switchView('leads'));
els.navSearch?.addEventListener('click', () => switchView('search'));
els.navTemplates?.addEventListener('click', () => switchView('templates'));
els.navHelp?.addEventListener('click', () => switchView('help'));
els.navAdmin?.addEventListener('click', () => switchView('admin'));
document.querySelectorAll('[data-mobile-view]').forEach((btn) => {
  btn.addEventListener('click', () => switchView(btn.dataset.mobileView));
});
els.btnMobileMenu?.addEventListener('click', openSidebar);
els.sidebarBackdrop?.addEventListener('click', closeSidebar);

// ══════════════════════════════════════════════════════════════════════════════
// MIS MENSAJES PERSONALIZADOS & BOTONES DE COPIA DE GUÍA IVIA
// ══════════════════════════════════════════════════════════════════════════════

const TEMPLATE_CATEGORY_LABELS = {
  primer_contacto: '1️⃣ Primer contacto',
  seguimiento: '⏰ Seguimiento',
  sin_web: '🔴 Sin página web',
  correo_corporativo: '✉️ Correo corporativo',
  tienda_online: '🛒 Tienda online',
  respuesta_rapida: '💬 Respuesta rápida'
};

function resetTemplateForm() {
  if (!els.templateForm) return;
  els.templateForm.reset();
  if (els.tplId) els.tplId.value = '';
  if (els.tplFormHeading) els.tplFormHeading.textContent = 'Crear mensaje personalizado';
  if (els.btnSaveTpl) els.btnSaveTpl.textContent = '💾 Guardar mensaje';
  els.btnCancelTpl?.classList.add('hidden');
}

function renderTemplatesList() {
  if (!els.templatesList) return;
  if (els.templatesCounter) {
    els.templatesCounter.textContent = `${myTemplates.length} ${
      myTemplates.length === 1 ? 'mensaje' : 'mensajes'
    }`;
  }
  if (myTemplates.length === 0) {
    els.templatesList.innerHTML =
      '<div class="empty-state">Aún no tienes mensajes guardados. Crea el primero a la izquierda para usarlo en cualquier prospecto.</div>';
    return;
  }

  els.templatesList.innerHTML = myTemplates
    .map((t) => {
      const canModify =
        t.ownerUserId === currentUser?.id || currentUser?.role === 'admin';
      const catLabel = TEMPLATE_CATEGORY_LABELS[t.category] || t.category;
      return `
        <article class="template-card" data-tpl-card="${escapeHtml(t.id)}">
          <div class="template-card-top">
            <span class="template-card-title">${escapeHtml(t.title)}</span>
            <div class="template-card-badges">
              <span class="tpl-badge">${escapeHtml(catLabel)}</span>
              <span class="tpl-badge ${t.isShared ? 'shared' : 'personal'}">${
                t.isShared ? '🌐 Equipo IVIA' : '🔒 Solo mío'
              }</span>
            </div>
          </div>
          <div class="template-card-body">${escapeHtml(t.body)}</div>
          <div class="template-card-footer">
            <span class="template-card-meta">Creado por ${escapeHtml(t.ownerName)}</span>
            <div class="template-card-actions">
              <button type="button" class="btn btn-light-outline btn-sm" data-tpl-action="copy" data-id="${escapeHtml(t.id)}">📋 Copiar</button>
              ${
                canModify
                  ? `<button type="button" class="btn btn-light-outline btn-sm" data-tpl-action="edit" data-id="${escapeHtml(t.id)}">✏️ Editar</button>
                     <button type="button" class="btn btn-ghost-danger btn-sm" data-tpl-action="delete" data-id="${escapeHtml(t.id)}">Eliminar</button>`
                  : ''
              }
            </div>
          </div>
        </article>
      `;
    })
    .join('');
}

async function loadMyTemplates() {
  try {
    const res = await apiFetch('/api/templates');
    if (!res.ok) return;
    const data = await res.json();
    myTemplates = data.templates || [];
    renderTemplatesList();
    renderModalCustomTemplates();
  } catch (_) {}
}

document.querySelectorAll('.var-chip').forEach((chip) => {
  chip.addEventListener('click', () => {
    if (!els.tplBody) return;
    const token = chip.dataset.insertVar || '';
    const start = els.tplBody.selectionStart ?? els.tplBody.value.length;
    const end = els.tplBody.selectionEnd ?? els.tplBody.value.length;
    const before = els.tplBody.value.slice(0, start);
    const after = els.tplBody.value.slice(end);
    els.tplBody.value = `${before}${token}${after}`;
    const nextPos = start + token.length;
    els.tplBody.focus();
    els.tplBody.setSelectionRange(nextPos, nextPos);
  });
});

els.btnCancelTpl?.addEventListener('click', resetTemplateForm);

els.templateForm?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const editId = els.tplId?.value?.trim() || '';
  const payload = {
    title: els.tplTitle.value.trim(),
    category: els.tplCategory.value,
    body: els.tplBody.value.trim()
  };
  if (userLimits?.isAdmin && els.tplShared) {
    payload.isShared = Boolean(els.tplShared.checked);
  }

  const url = editId ? `/api/templates/${editId}` : '/api/templates';
  const method = editId ? 'PATCH' : 'POST';
  const res = await apiFetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  if (!res.ok) {
    showToast({ title: 'Error', message: data.error || 'No se pudo guardar el mensaje.', variant: 'warn' });
    return;
  }

  resetTemplateForm();
  await loadMyTemplates();
  showToast({
    title: editId ? '✅ Mensaje actualizado' : '✅ Mensaje guardado',
    message: `"${data.template.title}" ya está listo para usar en tus prospectos.`,
    variant: 'success'
  });
});

els.templatesList?.addEventListener('click', async (e) => {
  const btn = e.target.closest('button[data-tpl-action]');
  if (!btn) return;
  const action = btn.dataset.tplAction;
  const id = btn.dataset.id;
  const tpl = myTemplates.find((t) => t.id === id);
  if (!tpl) return;

  if (action === 'copy') {
    await navigator.clipboard.writeText(tpl.body);
    showToast({ title: '📋 Copiado', message: `"${tpl.title}" copiado al portapapeles.`, variant: 'info' });
    return;
  }

  if (action === 'edit') {
    if (els.tplId) els.tplId.value = tpl.id;
    if (els.tplTitle) els.tplTitle.value = tpl.title;
    if (els.tplCategory) els.tplCategory.value = tpl.category;
    if (els.tplBody) els.tplBody.value = tpl.body;
    if (els.tplShared) els.tplShared.checked = Boolean(tpl.isShared);
    if (els.tplFormHeading) els.tplFormHeading.textContent = 'Editar mensaje personalizado';
    if (els.btnSaveTpl) els.btnSaveTpl.textContent = '💾 Actualizar mensaje';
    els.btnCancelTpl?.classList.remove('hidden');
    els.tplTitle?.focus();
    return;
  }

  if (action === 'delete') {
    if (!confirm(`¿Eliminar el mensaje "${tpl.title}"?`)) return;
    const res = await apiFetch(`/api/templates/${id}`, { method: 'DELETE' });
    if (res.ok) {
      await loadMyTemplates();
      if (els.tplId?.value === id) resetTemplateForm();
      showToast({ title: '🗑️ Mensaje eliminado', message: `"${tpl.title}" fue eliminado.`, variant: 'info' });
    }
  }
});

document.querySelectorAll('.btn-copy-help').forEach((btn) => {
  btn.addEventListener('click', async () => {
    const txt = btn.dataset.copyText || '';
    if (!txt) return;
    await navigator.clipboard.writeText(txt);
    const prev = btn.textContent;
    btn.textContent = '✅ ¡Copiado!';
    setTimeout(() => {
      btn.textContent = prev;
    }, 1500);
  });
});

document.querySelectorAll('.admin-tab').forEach((tab) => {
  tab.addEventListener('click', async () => {
    document.querySelectorAll('.admin-tab').forEach((t) => t.classList.remove('active'));
    tab.classList.add('active');
    const selected = tab.dataset.adminTab;
    els.adminTabUsers.classList.toggle('hidden', selected !== 'users');
    els.adminTabLogs.classList.toggle('hidden', selected !== 'logs');
    if (selected === 'logs') await loadAuditLogs();
  });
});

els.createUserForm?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const res = await apiFetch('/api/admin/users', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fullName: els.newUserFullname.value.trim(),
      username: els.newUserUsername.value.trim(),
      password: els.newUserPassword.value,
      role: els.newUserRole.value
    })
  });
  const data = await res.json();
  if (!res.ok) {
    showToast({ title: 'Error creando perfil', message: data.error || 'Verifica los datos.', variant: 'warn' });
    return;
  }
  els.createUserForm.reset();
  showToast({ title: '✅ Perfil creado', message: `@${data.user.username} listo para ingresar.`, variant: 'success' });
  await loadAdminUsers();
});

els.adminUsersTbody?.addEventListener('change', async (e) => {
  const sel = e.target.closest('select[data-admin-role]');
  if (!sel) return;
  const userId = sel.dataset.adminRole;
  const res = await apiFetch(`/api/admin/users/${userId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: sel.value })
  });
  const data = await res.json();
  if (!res.ok) {
    showToast({ title: 'Error', message: data.error || 'No se pudo cambiar el rol.', variant: 'warn' });
  } else {
    showToast({ title: '✅ Rol actualizado', message: `${data.user.fullName} ahora es ${data.user.role}.`, variant: 'success' });
  }
  await loadAdminUsers();
});

els.adminUsersTbody?.addEventListener('click', async (e) => {
  const activityBtn = e.target.closest('button[data-admin-view-activity]');
  if (activityBtn) {
    openUserActivityLog(activityBtn.dataset.adminViewActivity);
    return;
  }

  const toggleBtn = e.target.closest('button[data-admin-toggle]');
  if (toggleBtn) {
    const userId = toggleBtn.dataset.adminToggle;
    const isActive = toggleBtn.dataset.active === '1';
    const res = await apiFetch(`/api/admin/users/${userId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isActive: !isActive })
    });
    const data = await res.json();
    if (!res.ok) {
      showToast({ title: 'Error', message: data.error || 'No se pudo actualizar.', variant: 'warn' });
    } else {
      showToast({
        title: !isActive ? '✅ Perfil activado' : '🚫 Perfil desactivado',
        message: `${data.user.fullName} actualizado.`,
        variant: 'info'
      });
    }
    await loadAdminUsers();
    return;
  }

  const resetBtn = e.target.closest('button[data-admin-reset-pwd]');
  if (resetBtn) {
    const userId = resetBtn.dataset.adminResetPwd;
    const newPwd = prompt('Ingresa la nueva contraseña para este perfil (mínimo 6 caracteres):');
    if (!newPwd) return;
    const res = await apiFetch(`/api/admin/users/${userId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: newPwd })
    });
    const data = await res.json();
    if (!res.ok) {
      showToast({ title: 'Error', message: data.error || 'No se pudo cambiar la clave.', variant: 'warn' });
    } else {
      showToast({ title: '🔑 Clave restablecida', message: `Contraseña actualizada para @${data.user.username}.`, variant: 'success' });
    }
  }
});

els.auditFilterUser?.addEventListener('change', loadAuditLogs);
els.auditFilterPeriod?.addEventListener('change', loadAuditLogs);
els.auditFilterAction?.addEventListener('change', loadAuditLogs);
els.auditFilterSearch?.addEventListener('input', loadAuditLogs);
els.btnRefreshAuditLogs?.addEventListener('click', loadAuditLogs);

els.adminAuditTbody?.addEventListener('click', (e) => {
  const openBtn = e.target.closest('button[data-audit-open-lead]');
  if (!openBtn) return;
  const leadId = openBtn.dataset.auditOpenLead;
  if (leadId) openPitchModal(leadId);
});

bootstrapSession();
