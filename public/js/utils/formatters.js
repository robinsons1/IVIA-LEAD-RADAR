import { escapeHtml } from './dom.js';

export const {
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

export function toLocalDateStr(dateInput = new Date(), addDays = 0) {
  const baseYmd = toColombiaDateStr(dateInput);
  if (!baseYmd) return '';
  return addDays ? addCalendarDaysYmd(baseYmd, addDays) || '' : baseYmd;
}

export function getLocalTodayStr() {
  return getColombiaTodayStr();
}

export function formatShortDate(dateStr) {
  return formatShortDateCO(dateStr);
}

export function getBrowserGreeting() {
  const h = new Date().getHours();
  if (h >= 5 && h < 12) return 'buenos días';
  if (h >= 12 && h < 19) return 'buenas tardes';
  return 'buenas noches';
}

export function adaptGreeting(text) {
  if (!text) return '';
  const g = getBrowserGreeting();
  return String(text)
    .replace(/^Hola,\s+(?:buenos días|buenas tardes|buenas noches)\./i, `Hola, ${g}.`)
    .replace(/^Hola de nuevo,\s+(?:buenos días|buenas tardes|buenas noches)\./i, `Hola de nuevo, ${g}.`);
}

export function isLeadDueFollowUp(lead, todayStr = getColombiaTodayStr()) {
  if (!isBusinessDay(todayStr)) return false;
  return Boolean(
    lead.nextFollowUpAt &&
      nextBusinessDay(lead.nextFollowUpAt, true) <= todayStr &&
      ['contactado', 'interesado', 'propuesta'].includes(lead.crmStatus)
  );
}

export function isLeadPendingNextBusinessDay(lead, todayStr = getColombiaTodayStr()) {
  if (isBusinessDay(todayStr)) return false;
  const nextBiz = nextBusinessDay(todayStr, true);
  return Boolean(
    lead.nextFollowUpAt &&
      nextBusinessDay(lead.nextFollowUpAt, true) <= nextBiz &&
      ['contactado', 'interesado', 'propuesta'].includes(lead.crmStatus)
  );
}

export function isLeadBrokenOrInsecure(lead) {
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

export function isLeadGenericEmailOnly(lead) {
  return (
    lead.primaryOpportunity === 'GENERIC_EMAIL' ||
    ((lead.audit?.genericEmails?.length || 0) > 0 &&
      (lead.audit?.corporateEmails?.length || 0) === 0)
  );
}

export const ACTION_LABELS = {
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

export function formatDateTimeCO(isoStr) {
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

export function formatAuditChangesHtml(changes) {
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

export function getInitials(fullName) {
  const parts = String(fullName || 'U').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

export function getFriendlyRole(role) {
  if (role === 'admin') return 'Administrador';
  if (role === 'operador') return 'Comercial / Operador';
  return 'Solo lectura';
}
