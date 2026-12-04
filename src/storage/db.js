const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const {
  toColombiaDateStr,
  addCalendarDaysYmd,
  nextBusinessDay,
  addBusinessDays
} = require('../../public/js/colombiaCalendar');
const {
  ROOT_DIR,
  DATA_DIR,
  OUTPUT_DIR,
  LEGACY_LEADS_FILE,
  LEGACY_PROGRESS_FILE,
  ensureDirs,
  getDb,
  runTransaction,
  upsertLeadRow,
  recordAuditLog,
  listAuditLogs,
  createWalSnapshot
} = require('./sqlite');

const LOG_FILE = path.join(OUTPUT_DIR, 'scrape.log');

const FOLLOWUP_BUSINESS_DAYS = 3;
const MAX_AUTO_FOLLOWUP_TOUCHES = 2;
const FOLLOWUP_RULE_VERSION = 'co-72h-biz-v1';

/**
 * Formatea una fecha en YYYY-MM-DD usando la hora oficial de Colombia (America/Bogota)
 */
function toLocalDateString(dateInput = new Date(), addDays = 0) {
  const baseYmd = toColombiaDateStr(dateInput);
  if (!baseYmd) return null;
  return addDays ? addCalendarDaysYmd(baseYmd, addDays) : baseYmd;
}

/**
 * Flujo de 2 contactos en días hábiles de Colombia (excluye sábados, domingos y festivos):
 * tras Contacto 1 -> +3 días hábiles (72 horas hábiles)
 * tras Contacto 2 (Recordatorio) -> null (cierre de seguimiento automático)
 */
function getDefaultFollowUpBusinessDays(followUpCount) {
  const count = Number(followUpCount) || 0;
  if (count <= 1) return FOLLOWUP_BUSINESS_DAYS;
  return null;
}

function normalizeActor(actor) {
  if (!actor) return null;
  return {
    id: actor.id ? String(actor.id) : null,
    username: actor.username ? String(actor.username) : 'sistema',
    fullName: actor.fullName ? String(actor.fullName) : actor.username ? String(actor.username) : 'Sistema'
  };
}

/**
 * Registro dual en consola y archivo output/scrape.log
 */
function logMessage(level, message, onEvent = null) {
  ensureDirs();
  const timestamp = new Date().toISOString();
  const line = `${timestamp} [${level.toUpperCase()}] ${message}`;
  console.log(line);
  try {
    fs.appendFileSync(LOG_FILE, line + '\n', 'utf8');
  } catch (_) {}
  if (typeof onEvent === 'function') {
    onEvent({ type: 'log', level, message, timestamp });
  }
}

/**
 * Normaliza números telefónicos en Colombia y detecta si son líneas móviles aptas para WhatsApp
 */
function normalizeColombianPhone(rawPhone) {
  if (!rawPhone) {
    return { raw: '', clean: '', e164: '', isWhatsappMobile: false, phoneType: 'none' };
  }
  const digits = String(rawPhone).replace(/\D/g, '');
  let localDigits = digits;

  if (localDigits.startsWith('57') && localDigits.length >= 12) {
    localDigits = localDigits.slice(2);
  }

  // Celulares en Colombia: 10 dígitos y empiezan por 3 (300 - 359)
  const isMobile = localDigits.length === 10 && /^3[0-5]\d{8}$/.test(localDigits);
  // Fijos en Colombia con indicativo 60X (10 dígitos) o 7 dígitos locales
  const isLandline =
    (localDigits.length === 10 && /^60[1-8]\d{7}$/.test(localDigits)) ||
    localDigits.length === 7;

  let e164 = '';
  if (isMobile || (localDigits.length === 10 && localDigits.startsWith('60'))) {
    e164 = `57${localDigits}`;
  } else if (digits.length >= 10) {
    e164 = digits.startsWith('57') ? digits : `57${digits}`;
  }

  return {
    raw: String(rawPhone).trim(),
    clean: localDigits,
    e164,
    isWhatsappMobile: isMobile,
    phoneType: isMobile ? 'mobile' : isLandline ? 'landline' : digits ? 'other' : 'none'
  };
}

function generateLeadKey(lead) {
  const normName = (lead.name || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
  const normPhone = (lead.phoneClean || '').slice(-7);
  if (lead.mapsUrl && lead.mapsUrl.includes('/maps/place/')) {
    const placeMatch = lead.mapsUrl.match(/!1s([^!]+)/);
    if (placeMatch) return `place_${placeMatch[1]}`;
  }
  return `key_${normName}_${normPhone || (lead.address || '').slice(0, 12).replace(/\W/g, '')}`;
}

function getLeadsCount() {
  const db = getDb();
  const row = db.prepare('SELECT COUNT(*) AS cnt FROM leads').get();
  return row?.cnt || 0;
}

function loadLeads() {
  const db = getDb();
  const rows = db.prepare('SELECT payload_json FROM leads ORDER BY created_at DESC, rowid ASC').all();
  const list = [];
  for (const row of rows) {
    try {
      list.push(JSON.parse(row.payload_json));
    } catch (_) {}
  }
  return list;
}

function saveLeads(leads) {
  const db = getDb();
  runTransaction(db, () => {
    db.exec('DELETE FROM leads');
    for (const lead of leads) {
      if (lead && lead.id) {
        upsertLeadRow(db, lead);
      }
    }
  });
}

function loadLeadById(id) {
  const db = getDb();
  const row = db.prepare('SELECT payload_json FROM leads WHERE id = ?').get(String(id));
  if (!row) return null;
  try {
    return JSON.parse(row.payload_json);
  } catch (_) {
    return null;
  }
}

/**
 * Detecta si una nueva auditoría cambió la condición digital o el puntaje de un prospecto existente
 */
function computeAuditChange(existing, incoming, source = 'scrape') {
  if (!existing || !incoming) return null;

  const prevScore = Number(existing.score) || 0;
  const newScore = Number(incoming.score) || 0;
  const scoreDelta = newScore - prevScore;

  const prevOpportunity = existing.primaryOpportunity || '';
  const newOpportunity = incoming.primaryOpportunity || '';
  const prevLabel = existing.primaryLabel || prevOpportunity || 'Sin diagnóstico';
  const newLabel = incoming.primaryLabel || newOpportunity || 'Sin diagnóstico';

  const prevAudit = existing.audit || {};
  const newAudit = incoming.audit || {};

  const reasons = [];
  let worsenedSignals = 0;
  let improvedSignals = 0;

  const isWebType = (t) => t === 'CUSTOM_DOMAIN' || t === 'FREE_BUILDER';
  if (isWebType(prevAudit.urlType) && isWebType(newAudit.urlType)) {
    if (prevAudit.reachable && !newAudit.reachable) {
      reasons.push('Web pasó a Caída');
      worsenedSignals++;
    } else if (!prevAudit.reachable && newAudit.reachable) {
      reasons.push('Web volvió a cargar');
      improvedSignals++;
    }

    if (prevAudit.hasValidSsl && !newAudit.hasValidSsl && newAudit.reachable) {
      reasons.push('Perdió certificado SSL');
      worsenedSignals++;
    } else if (!prevAudit.hasValidSsl && newAudit.hasValidSsl && newAudit.reachable) {
      reasons.push('Activó certificado SSL');
      improvedSignals++;
    }
  }

  if (prevAudit.urlType && prevAudit.urlType !== 'NO_WEBSITE' && newAudit.urlType === 'NO_WEBSITE') {
    reasons.push('Se quedó sin sitio web');
    worsenedSignals++;
  } else if (prevAudit.urlType === 'NO_WEBSITE' && newAudit.urlType && newAudit.urlType !== 'NO_WEBSITE') {
    reasons.push('Agregó sitio web');
    improvedSignals++;
  }

  if (!existing.isWhatsappMobile && incoming.isWhatsappMobile) {
    reasons.push('Ahora tiene WhatsApp móvil');
  }

  if (prevOpportunity && newOpportunity && prevOpportunity !== newOpportunity && reasons.length === 0) {
    reasons.push(`Diagnóstico: ${prevLabel} → ${newLabel}`);
  }

  if (scoreDelta === 0 && reasons.length === 0 && prevOpportunity === newOpportunity) {
    return null;
  }

  let kind = 'changed';
  if (worsenedSignals > 0 || scoreDelta > 0) {
    kind = 'worsened';
  } else if (improvedSignals > 0 || scoreDelta < 0) {
    kind = 'improved';
  }

  const scorePart =
    scoreDelta !== 0
      ? `Score ${prevScore} → ${newScore} (${scoreDelta > 0 ? '+' : ''}${scoreDelta})`
      : `Score ${newScore}`;
  const reasonPart = reasons.slice(0, 2).join(' · ');
  const summary = reasonPart ? `${scorePart} · ${reasonPart}` : scorePart;

  return {
    date: new Date().toISOString(),
    source,
    prevScore,
    newScore,
    scoreDelta,
    prevOpportunity,
    newOpportunity,
    prevLabel,
    newLabel,
    kind,
    reasons,
    summary
  };
}

function normalizeNameForDedup(name) {
  return String(name || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

function getPhoneTail(lead) {
  const clean =
    lead?.phoneClean || normalizeColombianPhone(lead?.phone || '').clean || '';
  return String(clean).slice(-7);
}

function getCustomDomainDedupKey(lead) {
  if (!lead) return '';
  const {
    classifyWebsiteUrl,
    FREE_BUILDER_DOMAINS,
    SHORTENER_DOMAINS,
    SOCIAL_DOMAINS
  } = require('../scraper/websiteAuditor');

  let urlType = lead.audit?.urlType || '';
  let hostname = (lead.audit?.hostname || '').toLowerCase().replace(/^www\./, '');

  if ((!urlType || !hostname) && lead.website) {
    const classified = classifyWebsiteUrl(lead.website);
    urlType = classified.type;
    hostname = (classified.hostname || '').toLowerCase().replace(/^www\./, '');
  }

  if (urlType !== 'CUSTOM_DOMAIN' || !hostname) return '';

  const isExcluded = (list) =>
    Array.isArray(list) && list.some((d) => hostname === d || hostname.endsWith('.' + d));

  if (
    isExcluded(SHORTENER_DOMAINS) ||
    isExcluded(SOCIAL_DOMAINS) ||
    isExcluded(FREE_BUILDER_DOMAINS)
  ) {
    return '';
  }

  return hostname;
}

function buildBranchEntry(lead) {
  if (!lead) return null;
  const address = String(lead.address || '').trim();
  const phone = String(lead.phone || '').trim();
  const mapsUrl = String(lead.mapsUrl || '').trim();
  if (!address && !phone && !mapsUrl) return null;
  return {
    address,
    phone,
    reviewsCount: Number(lead.reviewsCount) || 0,
    rating: Number(lead.rating) || 0,
    mapsUrl
  };
}

function mergeBranchesLists(primaryLead, candidateBranches) {
  const primaryMaps = String(primaryLead?.mapsUrl || '').trim();
  const primaryAddr = String(primaryLead?.address || '').trim().toLowerCase();
  const byKey = new Map();

  for (const raw of candidateBranches || []) {
    if (!raw) continue;
    const entry = {
      address: String(raw.address || '').trim(),
      phone: String(raw.phone || '').trim(),
      reviewsCount: Number(raw.reviewsCount) || 0,
      rating: Number(raw.rating) || 0,
      mapsUrl: String(raw.mapsUrl || '').trim()
    };
    if (!entry.address && !entry.mapsUrl && !entry.phone) continue;

    const isSameAsPrimary =
      (primaryMaps && entry.mapsUrl && entry.mapsUrl === primaryMaps) ||
      (!entry.mapsUrl && primaryAddr && entry.address.toLowerCase() === primaryAddr);
    if (isSameAsPrimary) continue;

    const key = entry.mapsUrl || entry.address.toLowerCase();
    const prev = byKey.get(key);
    if (!prev || entry.reviewsCount > prev.reviewsCount) {
      byKey.set(key, entry);
    }
  }

  return [...byKey.values()]
    .sort((a, b) => (b.reviewsCount || 0) - (a.reviewsCount || 0))
    .slice(0, 10);
}

/**
 * Inserta o actualiza un prospecto preservando su estado CRM y notas si ya existía.
 * Consolida distintas sedes de la misma empresa si comparten dominio propio o nombre+teléfono.
 */
function upsertLead(leadData, options = {}) {
  const db = getDb();
  const leads = loadLeads();
  const actor = normalizeActor(options.actor);
  const ipAddress = options.ipAddress || null;
  const key = generateLeadKey(leadData);
  let existingIdx = leads.findIndex(
    (l) => l.dedupKey === key || (l.id && l.id === leadData.id)
  );

  if (existingIdx === -1) {
    const incomingDomainKey = getCustomDomainDedupKey(leadData);
    const incomingName = normalizeNameForDedup(leadData.name);
    const incomingPhone = getPhoneTail(leadData);

    existingIdx = leads.findIndex((l) => {
      if (incomingDomainKey && getCustomDomainDedupKey(l) === incomingDomainKey) {
        return true;
      }
      if (incomingName.length >= 6 && incomingPhone.length >= 7) {
        return (
          normalizeNameForDedup(l.name) === incomingName &&
          getPhoneTail(l) === incomingPhone
        );
      }
      return false;
    });
  }

  const now = new Date().toISOString();

  if (existingIdx >= 0) {
    const existing = leads[existingIdx];
    const samePlace =
      (existing.id && existing.id === leadData.id) || existing.dedupKey === key;
    const isOtherBranch =
      !samePlace &&
      ((leadData.mapsUrl && leadData.mapsUrl !== existing.mapsUrl) ||
        (leadData.address && leadData.address !== existing.address));

    const incomingReviews = Number(leadData.reviewsCount) || 0;
    const existingReviews = Number(existing.reviewsCount) || 0;
    const promoteIncoming = !isOtherBranch || incomingReviews > existingReviews;

    const auditChange = promoteIncoming
      ? computeAuditChange(existing, leadData, options.source || 'scrape')
      : null;
    const prevHistory = Array.isArray(existing.auditHistory) ? [...existing.auditHistory] : [];
    const auditHistory = auditChange ? [...prevHistory, auditChange].slice(-15) : prevHistory;
    const hasUnreadAuditChange = auditChange
      ? options.markUnread !== false
      : Boolean(existing.hasUnreadAuditChange);

    const primaryFields = promoteIncoming ? leadData : {};
    const secondaryBranch = isOtherBranch
      ? buildBranchEntry(promoteIncoming ? existing : leadData)
      : null;

    const baseMerged = {
      ...existing,
      ...primaryFields,
      id: existing.id,
      dedupKey: promoteIncoming ? key : existing.dedupKey || key,
      crmStatus: existing.crmStatus || 'nuevo',
      notes: existing.notes || '',
      firstContactedAt: existing.firstContactedAt || existing.lastContactedAt || null,
      lastContactedAt: existing.lastContactedAt || null,
      followUpCount: typeof existing.followUpCount === 'number' ? existing.followUpCount : 0,
      nextFollowUpAt: existing.nextFollowUpAt !== undefined ? existing.nextFollowUpAt : null,
      followUpRuleVersion: existing.followUpRuleVersion || FOLLOWUP_RULE_VERSION,
      contactHistory: Array.isArray(existing.contactHistory) ? existing.contactHistory : [],
      customPitch: existing.customPitch,
      auditHistory,
      lastAuditChange: auditChange || existing.lastAuditChange || null,
      hasUnreadAuditChange,
      createdBy: existing.createdBy || null,
      updatedBy: actor || existing.updatedBy || null,
      auditedAt: promoteIncoming ? leadData.auditedAt || now : existing.auditedAt || now,
      createdAt: existing.createdAt || now,
      updatedAt: now
    };

    const updated = {
      ...baseMerged,
      branches: mergeBranchesLists(baseMerged, [
        ...(Array.isArray(existing.branches) ? existing.branches : []),
        ...(Array.isArray(leadData.branches) ? leadData.branches : []),
        secondaryBranch
      ])
    };

    runTransaction(db, () => {
      upsertLeadRow(db, updated);
      if (actor && (auditChange || isOtherBranch || options.source === 'manual')) {
        recordAuditLog({
          actor,
          action: 'LEAD_UPDATE_AUDIT',
          entityType: 'lead',
          entityId: updated.id,
          entityLabel: updated.name,
          changes: {
            source: options.source || 'scrape',
            mergedBranch: isOtherBranch,
            auditSummary: auditChange ? auditChange.summary : 'Actualización de auditoría'
          },
          ipAddress
        });
      }
    });

    return { lead: updated, isNew: false, auditChange, mergedBranch: isOtherBranch };
  } else {
    const newLead = {
      id: crypto.randomUUID(),
      dedupKey: key,
      crmStatus: 'nuevo',
      notes: '',
      firstContactedAt: null,
      lastContactedAt: null,
      followUpCount: 0,
      nextFollowUpAt: null,
      followUpRuleVersion: FOLLOWUP_RULE_VERSION,
      contactHistory: [],
      branches: Array.isArray(leadData.branches) ? leadData.branches : [],
      auditHistory: [],
      lastAuditChange: null,
      hasUnreadAuditChange: false,
      createdBy: actor,
      updatedBy: actor,
      auditedAt: now,
      createdAt: now,
      updatedAt: now,
      ...leadData
    };

    runTransaction(db, () => {
      upsertLeadRow(db, newLead);
      if (actor) {
        recordAuditLog({
          actor,
          action: 'LEAD_CREATE',
          entityType: 'lead',
          entityId: newLead.id,
          entityLabel: newLead.name,
          changes: {
            source: options.source || 'scrape',
            score: newLead.score || 0,
            city: newLead.city || ''
          },
          ipAddress
        });
      }
    });

    return { lead: newLead, isNew: true, auditChange: null, mergedBranch: false };
  }
}

function updateLeadCrm(id, updates, options = {}) {
  const db = getDb();
  const existing = loadLeadById(id);
  if (!existing) return null;

  const actor = normalizeActor(options.actor);
  const ipAddress = options.ipAddress || null;
  const nowIso = new Date().toISOString();
  const allowed = {};

  if (typeof updates.crmStatus === 'string') allowed.crmStatus = updates.crmStatus;
  if (typeof updates.notes === 'string') allowed.notes = updates.notes;
  if (updates.firstContactedAt !== undefined) allowed.firstContactedAt = updates.firstContactedAt;
  if (updates.lastContactedAt !== undefined) allowed.lastContactedAt = updates.lastContactedAt;
  if (typeof updates.followUpCount === 'number') allowed.followUpCount = updates.followUpCount;
  if (updates.nextFollowUpAt !== undefined) {
    allowed.nextFollowUpAt = updates.nextFollowUpAt
      ? nextBusinessDay(updates.nextFollowUpAt, true)
      : null;
    allowed.followUpRuleVersion = FOLLOWUP_RULE_VERSION;
  }
  if (Array.isArray(updates.contactHistory)) allowed.contactHistory = updates.contactHistory;
  if (typeof updates.customPitch === 'string') allowed.customPitch = updates.customPitch;
  if (typeof updates.hasUnreadAuditChange === 'boolean') {
    allowed.hasUnreadAuditChange = updates.hasUnreadAuditChange;
  }

  const editableBusinessFields = ['name', 'category', 'city', 'address', 'phone', 'website', 'mapsUrl'];
  let businessInfoChanged = false;
  for (const field of editableBusinessFields) {
    if (typeof updates[field] === 'string') {
      const trimmed = updates[field].trim();
      if (trimmed !== (existing[field] || '')) {
        businessInfoChanged = true;
      }
      allowed[field] = trimmed;
    }
  }

  let contactEvent = null;
  if (updates.recordContact && typeof updates.recordContact === 'object') {
    const rc = updates.recordContact;
    const prevCount = typeof existing.followUpCount === 'number' ? existing.followUpCount : 0;
    const stageNum = Number(rc.stage) || Math.min(MAX_AUTO_FOLLOWUP_TOUCHES, prevCount + 1);
    const newCount = Math.max(prevCount + 1, stageNum);
    const history = Array.isArray(existing.contactHistory) ? [...existing.contactHistory] : [];

    contactEvent = {
      date: nowIso,
      stage: stageNum,
      channel: rc.channel || 'whatsapp',
      preview: String(rc.message || '').trim().slice(0, 140),
      userId: actor?.id || null,
      username: actor?.username || null,
      userName: actor?.fullName || null
    };
    history.push(contactEvent);

    allowed.firstContactedAt = existing.firstContactedAt || existing.lastContactedAt || nowIso;
    allowed.lastContactedAt = nowIso;
    allowed.followUpCount = newCount;
    allowed.followUpRuleVersion = FOLLOWUP_RULE_VERSION;
    allowed.contactHistory = history.slice(-20);

    const currentStatus = allowed.crmStatus || existing.crmStatus || 'nuevo';
    if (currentStatus === 'nuevo') {
      allowed.crmStatus = 'contactado';
    }

    if (rc.nextFollowUpAt !== undefined) {
      allowed.nextFollowUpAt = rc.nextFollowUpAt ? nextBusinessDay(rc.nextFollowUpAt, true) : null;
    } else if (typeof rc.nextFollowUpDays === 'number' && rc.nextFollowUpDays > 0) {
      allowed.nextFollowUpAt = addBusinessDays(new Date(), rc.nextFollowUpDays);
    } else if (updates.nextFollowUpAt === undefined) {
      const autoBizDays = getDefaultFollowUpBusinessDays(newCount);
      allowed.nextFollowUpAt = autoBizDays ? addBusinessDays(new Date(), autoBizDays) : null;
    }
  } else if (typeof updates.crmStatus === 'string') {
    if (updates.crmStatus === 'contactado' && !existing.lastContactedAt) {
      allowed.firstContactedAt = existing.firstContactedAt || nowIso;
      allowed.lastContactedAt = nowIso;
      allowed.followUpCount = Math.max(1, existing.followUpCount || 0);
      allowed.followUpRuleVersion = FOLLOWUP_RULE_VERSION;
      if (updates.nextFollowUpAt === undefined && !existing.nextFollowUpAt) {
        allowed.nextFollowUpAt = addBusinessDays(new Date(), FOLLOWUP_BUSINESS_DAYS);
      }
    } else if (
      (updates.crmStatus === 'cliente' || updates.crmStatus === 'descartado') &&
      updates.nextFollowUpAt === undefined
    ) {
      allowed.nextFollowUpAt = null;
    }
  }

  const onlyClearingUnread =
    Object.keys(allowed).length === 1 &&
    allowed.hasUnreadAuditChange === false &&
    !contactEvent &&
    !businessInfoChanged;

  let updatedLead = {
    ...existing,
    ...allowed,
    createdBy: existing.createdBy || null,
    updatedBy: onlyClearingUnread ? existing.updatedBy || null : actor || existing.updatedBy || null,
    updatedAt: onlyClearingUnread ? existing.updatedAt || nowIso : nowIso
  };

  if (businessInfoChanged) {
    let mergedAudit = existing.audit ? { ...existing.audit } : null;
    if (typeof allowed.website === 'string' && allowed.website !== (existing.website || '')) {
      if (!allowed.website) {
        mergedAudit = {
          ...(mergedAudit || {}),
          urlType: 'NO_WEBSITE',
          normalizedUrl: '',
          hostname: '',
          reachable: false,
          hasValidSsl: false
        };
      } else {
        const { classifyWebsiteUrl } = require('../scraper/websiteAuditor');
        const classified = classifyWebsiteUrl(allowed.website);
        mergedAudit = {
          ...(mergedAudit || {}),
          urlType: classified.type,
          normalizedUrl: classified.normalizedUrl,
          hostname: classified.hostname
        };
      }
    }

    const { scoreAndBuildPitch } = require('../scraper/leadScorer');
    const scored = scoreAndBuildPitch(updatedLead, mergedAudit);
    updatedLead = {
      ...updatedLead,
      ...scored,
      audit: mergedAudit,
      crmStatus: updatedLead.crmStatus || 'nuevo',
      notes: updatedLead.notes || '',
      firstContactedAt: updatedLead.firstContactedAt || null,
      lastContactedAt: updatedLead.lastContactedAt || null,
      followUpCount: typeof updatedLead.followUpCount === 'number' ? updatedLead.followUpCount : 0,
      nextFollowUpAt: updatedLead.nextFollowUpAt !== undefined ? updatedLead.nextFollowUpAt : null,
      followUpRuleVersion: updatedLead.followUpRuleVersion || FOLLOWUP_RULE_VERSION,
      contactHistory: Array.isArray(updatedLead.contactHistory) ? updatedLead.contactHistory : [],
      branches: Array.isArray(existing.branches) ? existing.branches : [],
      customPitch: updatedLead.customPitch,
      auditHistory: Array.isArray(existing.auditHistory) ? existing.auditHistory : [],
      lastAuditChange: existing.lastAuditChange || null,
      hasUnreadAuditChange:
        typeof allowed.hasUnreadAuditChange === 'boolean'
          ? allowed.hasUnreadAuditChange
          : Boolean(existing.hasUnreadAuditChange),
      createdBy: existing.createdBy || null,
      updatedBy: actor || existing.updatedBy || null
    };
  }

  const diff = {};
  const trackedFields = [
    'crmStatus',
    'notes',
    'nextFollowUpAt',
    'customPitch',
    ...editableBusinessFields
  ];
  for (const field of trackedFields) {
    const prevVal = existing[field] ?? '';
    const nextVal = updatedLead[field] ?? '';
    if (String(prevVal) !== String(nextVal)) {
      diff[field] = { before: prevVal, after: nextVal };
    }
  }
  if (contactEvent) {
    diff.contactRecorded = {
      stage: contactEvent.stage,
      channel: contactEvent.channel,
      preview: contactEvent.preview
    };
  }

  runTransaction(db, () => {
    upsertLeadRow(db, updatedLead);
    if (!onlyClearingUnread && Object.keys(diff).length > 0) {
      const actionName = contactEvent
        ? 'LEAD_CONTACT_RECORDED'
        : businessInfoChanged
        ? 'LEAD_EDIT_INFO'
        : 'LEAD_UPDATE_CRM';
      recordAuditLog({
        actor,
        action: actionName,
        entityType: 'lead',
        entityId: updatedLead.id,
        entityLabel: updatedLead.name,
        changes: diff,
        ipAddress
      });
    }
  });

  return updatedLead;
}

function updateLeadFull(id, freshLeadData, options = {}) {
  const db = getDb();
  const existing = loadLeadById(id);
  if (!existing) return null;

  const actor = normalizeActor(options.actor);
  const ipAddress = options.ipAddress || null;
  const nowIso = new Date().toISOString();
  const auditChange = computeAuditChange(existing, freshLeadData, options.source || 'reaudit');
  const prevHistory = Array.isArray(existing.auditHistory) ? [...existing.auditHistory] : [];
  const auditHistory = auditChange ? [...prevHistory, auditChange].slice(-15) : prevHistory;
  const hasUnreadAuditChange = auditChange
    ? options.markUnread === true
    : Boolean(existing.hasUnreadAuditChange);

  const updated = {
    ...existing,
    ...freshLeadData,
    id: existing.id,
    dedupKey: existing.dedupKey,
    crmStatus: existing.crmStatus || 'nuevo',
    notes: existing.notes || '',
    firstContactedAt: existing.firstContactedAt || existing.lastContactedAt || null,
    lastContactedAt: existing.lastContactedAt || null,
    followUpCount: typeof existing.followUpCount === 'number' ? existing.followUpCount : 0,
    nextFollowUpAt: existing.nextFollowUpAt !== undefined ? existing.nextFollowUpAt : null,
    followUpRuleVersion: existing.followUpRuleVersion || FOLLOWUP_RULE_VERSION,
    contactHistory: Array.isArray(existing.contactHistory) ? existing.contactHistory : [],
    branches: Array.isArray(existing.branches) ? existing.branches : [],
    customPitch: existing.customPitch,
    auditHistory,
    lastAuditChange: auditChange || existing.lastAuditChange || null,
    hasUnreadAuditChange,
    createdBy: existing.createdBy || null,
    updatedBy: actor || existing.updatedBy || null,
    createdAt: existing.createdAt || nowIso,
    auditedAt: nowIso,
    updatedAt: nowIso
  };

  runTransaction(db, () => {
    upsertLeadRow(db, updated);
    if (actor) {
      recordAuditLog({
        actor,
        action: 'LEAD_REAUDIT',
        entityType: 'lead',
        entityId: updated.id,
        entityLabel: updated.name,
        changes: {
          scoreBefore: existing.score || 0,
          scoreAfter: updated.score || 0,
          summary: auditChange ? auditChange.summary : 'Sin cambios en auditoría'
        },
        ipAddress
      });
    }
  });

  return updated;
}

function cleanStoredAudit(audit, freeBuilderDomains) {
  if (!audit || typeof audit !== 'object') return audit;
  const cleaned = { ...audit };

  const ignorePatterns = [
    /ejemplo\.com/i,
    /ejemplo\./i,
    /sample\./i,
    /yourdomain/i,
    /suempresa/i,
    /tunegocio/i,
    /noreply@/i,
    /no-reply@/i,
    /u003[ce]/i,
    /^u00[0-9a-f]{2}/i
  ];
  const filterEmails = (arr) =>
    Array.isArray(arr)
      ? arr.filter((e) => e && !ignorePatterns.some((re) => re.test(String(e))))
      : [];

  cleaned.allEmails = filterEmails(cleaned.allEmails);
  cleaned.genericEmails = filterEmails(cleaned.genericEmails);
  cleaned.corporateEmails = filterEmails(cleaned.corporateEmails);

  if (cleaned.hostname && Array.isArray(freeBuilderDomains)) {
    const h = String(cleaned.hostname).toLowerCase();
    const isFree = freeBuilderDomains.some((d) => h === d || h.endsWith('.' + d));
    if (isFree) {
      cleaned.urlType = 'FREE_BUILDER';
      cleaned.hasMxRecords = false;
      cleaned.mxProvider = 'Subdominio gratuito';
    }
  }

  return cleaned;
}

/**
 * Recalcula score, mensajes y campos de seguimiento sobre los leads actuales sin perder datos CRM
 */
function rescoreAndMigrateLeads(options = {}) {
  const leads = loadLeads();
  if (leads.length === 0) return { total: 0, migrated: 0, leads };

  const { SCORER_VERSION, scoreAndBuildPitch } = require('../scraper/leadScorer');

  if (options.onlyIfNeeded) {
    const needsMigration = leads.some(
      (l) =>
        !l.cleanName ||
        typeof l.followUpCount !== 'number' ||
        l.followUpRuleVersion !== FOLLOWUP_RULE_VERSION ||
        l.scorerVersion !== SCORER_VERSION ||
        !l.pitches?.cadence ||
        !l.pitches?.replies
    );
    if (!needsMigration) {
      return { total: leads.length, migrated: 0, leads };
    }
  }

  const { FREE_BUILDER_DOMAINS } = require('../scraper/websiteAuditor');

  const updatedLeads = leads.map((lead) => {
    const cleanedAudit = cleanStoredAudit(lead.audit, FREE_BUILDER_DOMAINS);
    const scored = scoreAndBuildPitch(lead, cleanedAudit);

    const status = lead.crmStatus || 'nuevo';
    const isContacted = status !== 'nuevo';
    const refTimestamp = lead.lastContactedAt || (isContacted ? lead.updatedAt || lead.createdAt : null);

    const firstContactedAt =
      lead.firstContactedAt || (isContacted ? refTimestamp : null);

    const followUpCount =
      typeof lead.followUpCount === 'number'
        ? lead.followUpCount
        : isContacted && refTimestamp
        ? 1
        : 0;

    let contactHistory = Array.isArray(lead.contactHistory) ? [...lead.contactHistory] : [];
    if (contactHistory.length === 0 && isContacted && refTimestamp) {
      contactHistory = [
        {
          date: refTimestamp,
          stage: 1,
          channel: 'whatsapp',
          preview: String(lead.customPitch || lead.pitches?.whatsappDirect || '')
            .trim()
            .slice(0, 140)
        }
      ];
    }

    let nextFollowUpAt = lead.nextFollowUpAt;
    if (lead.followUpRuleVersion !== FOLLOWUP_RULE_VERSION) {
      if (['contactado', 'interesado', 'propuesta'].includes(status)) {
        if (followUpCount <= 1 && refTimestamp) {
          nextFollowUpAt = addBusinessDays(refTimestamp, FOLLOWUP_BUSINESS_DAYS);
        } else if (followUpCount >= 2) {
          nextFollowUpAt = null;
        } else {
          nextFollowUpAt = nextFollowUpAt ? nextBusinessDay(nextFollowUpAt, true) : null;
        }
      } else {
        nextFollowUpAt = null;
      }
    } else if (nextFollowUpAt === undefined) {
      if (['contactado', 'interesado', 'propuesta'].includes(status) && followUpCount <= 1 && refTimestamp) {
        nextFollowUpAt = addBusinessDays(refTimestamp, FOLLOWUP_BUSINESS_DAYS);
      } else {
        nextFollowUpAt = null;
      }
    } else if (nextFollowUpAt) {
      nextFollowUpAt = nextBusinessDay(nextFollowUpAt, true);
    }

    return {
      ...lead,
      ...scored,
      audit: cleanedAudit,
      crmStatus: status,
      notes: lead.notes || '',
      firstContactedAt,
      lastContactedAt: lead.lastContactedAt || (isContacted ? refTimestamp : null),
      followUpCount,
      nextFollowUpAt,
      followUpRuleVersion: FOLLOWUP_RULE_VERSION,
      contactHistory,
      branches: Array.isArray(lead.branches) ? lead.branches : [],
      auditHistory: Array.isArray(lead.auditHistory) ? lead.auditHistory : [],
      lastAuditChange: lead.lastAuditChange || null,
      hasUnreadAuditChange: Boolean(lead.hasUnreadAuditChange),
      createdBy: lead.createdBy || null,
      updatedBy: lead.updatedBy || null,
      auditedAt: lead.auditedAt || lead.updatedAt || lead.createdAt || new Date().toISOString()
    };
  });

  saveLeads(updatedLeads);
  if (options.actor) {
    recordAuditLog({
      actor: normalizeActor(options.actor),
      action: 'LEADS_RESCORE',
      entityType: 'system',
      entityLabel: `Recálculo de ${updatedLeads.length} prospectos`,
      changes: { total: updatedLeads.length },
      ipAddress: options.ipAddress || null
    });
  }
  return { total: updatedLeads.length, migrated: updatedLeads.length, leads: updatedLeads };
}

function deduplicateStoredLeads() {
  const leads = loadLeads();
  if (leads.length <= 1) {
    return { before: leads.length, after: leads.length, removed: 0, mergedGroups: [] };
  }

  const parent = leads.map((_, idx) => idx);
  const find = (x) => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  };
  const union = (a, b) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  const byDomain = new Map();
  const byNamePhone = new Map();

  leads.forEach((lead, idx) => {
    const dom = getCustomDomainDedupKey(lead);
    if (dom) {
      if (byDomain.has(dom)) union(byDomain.get(dom), idx);
      else byDomain.set(dom, idx);
    }
    const normName = normalizeNameForDedup(lead.name);
    const phoneTail = getPhoneTail(lead);
    if (normName.length >= 6 && phoneTail.length >= 7) {
      const npKey = `${normName}|${phoneTail}`;
      if (byNamePhone.has(npKey)) union(byNamePhone.get(npKey), idx);
      else byNamePhone.set(npKey, idx);
    }
  });

  const groupsMap = new Map();
  leads.forEach((_, idx) => {
    const root = find(idx);
    if (!groupsMap.has(root)) groupsMap.set(root, []);
    groupsMap.get(root).push(leads[idx]);
  });

  const deduped = [];
  const mergedGroups = [];

  for (const group of groupsMap.values()) {
    if (group.length === 1) {
      deduped.push(group[0]);
      continue;
    }

    const byReviewsDesc = [...group].sort(
      (a, b) => (Number(b.reviewsCount) || 0) - (Number(a.reviewsCount) || 0)
    );
    const primaryBranch = byReviewsDesc[0];
    const crmDonor =
      group.find(
        (l) =>
          (l.crmStatus && l.crmStatus !== 'nuevo') ||
          (l.followUpCount || 0) > 0 ||
          Boolean(l.notes && l.notes.trim())
      ) || primaryBranch;

    const mergedNotes = [
      ...new Set(group.map((l) => String(l.notes || '').trim()).filter(Boolean))
    ].join('\n');

    const mergedContactHistory = group
      .flatMap((l) => (Array.isArray(l.contactHistory) ? l.contactHistory : []))
      .sort((a, b) => new Date(a.date || 0) - new Date(b.date || 0))
      .slice(-20);

    const candidateBranches = [
      ...group.flatMap((l) => (Array.isArray(l.branches) ? l.branches : [])),
      ...group.map(buildBranchEntry)
    ];

    const canonical = {
      ...crmDonor,
      ...primaryBranch,
      id: crmDonor.id,
      dedupKey: primaryBranch.dedupKey || crmDonor.dedupKey,
      crmStatus: crmDonor.crmStatus || 'nuevo',
      notes: mergedNotes,
      firstContactedAt: crmDonor.firstContactedAt || null,
      lastContactedAt: crmDonor.lastContactedAt || null,
      followUpCount: typeof crmDonor.followUpCount === 'number' ? crmDonor.followUpCount : 0,
      nextFollowUpAt: crmDonor.nextFollowUpAt !== undefined ? crmDonor.nextFollowUpAt : null,
      followUpRuleVersion: crmDonor.followUpRuleVersion || FOLLOWUP_RULE_VERSION,
      contactHistory: mergedContactHistory,
      customPitch: crmDonor.customPitch,
      auditHistory:
        Array.isArray(primaryBranch.auditHistory) && primaryBranch.auditHistory.length > 0
          ? primaryBranch.auditHistory
          : Array.isArray(crmDonor.auditHistory)
          ? crmDonor.auditHistory
          : [],
      lastAuditChange: primaryBranch.lastAuditChange || crmDonor.lastAuditChange || null,
      hasUnreadAuditChange: group.some((l) => Boolean(l.hasUnreadAuditChange)),
      branches: mergeBranchesLists(primaryBranch, candidateBranches),
      createdBy: crmDonor.createdBy || primaryBranch.createdBy || null,
      updatedBy: crmDonor.updatedBy || primaryBranch.updatedBy || null,
      updatedAt: new Date().toISOString()
    };

    deduped.push(canonical);
    mergedGroups.push({
      name: canonical.name,
      domain: getCustomDomainDedupKey(canonical) || null,
      count: group.length,
      keptId: canonical.id,
      keptAddress: canonical.address,
      keptReviews: canonical.reviewsCount || 0,
      branchesCount: canonical.branches.length
    });
  }

  if (deduped.length !== leads.length) {
    saveLeads(deduped);
  }

  return {
    before: leads.length,
    after: deduped.length,
    removed: leads.length - deduped.length,
    mergedGroups
  };
}

function deleteLead(id, options = {}) {
  const db = getDb();
  const existing = loadLeadById(id);
  if (!existing) return false;

  const actor = normalizeActor(options.actor);
  runTransaction(db, () => {
    db.prepare('DELETE FROM leads WHERE id = ?').run(String(id));
    if (actor) {
      recordAuditLog({
        actor,
        action: 'LEAD_DELETE',
        entityType: 'lead',
        entityId: String(id),
        entityLabel: existing.name || String(id),
        changes: {
          crmStatus: existing.crmStatus || 'nuevo',
          city: existing.city || ''
        },
        ipAddress: options.ipAddress || null
      });
    }
  });
  return true;
}

function clearLeads(options = {}) {
  const db = getDb();
  const count = getLeadsCount();
  const actor = normalizeActor(options.actor);
  runTransaction(db, () => {
    db.exec('DELETE FROM leads');
    if (actor) {
      recordAuditLog({
        actor,
        action: 'LEADS_CLEAR',
        entityType: 'system',
        entityLabel: `Vaciado total (${count} prospectos)`,
        changes: { deletedCount: count },
        ipAddress: options.ipAddress || null
      });
    }
  });
}

function loadProgress() {
  const db = getDb();
  const row = db.prepare('SELECT payload_json FROM scrape_progress WHERE id = 1').get();
  if (!row) {
    return {
      query: '',
      location: '',
      completedUrls: [],
      lastIndex: 0,
      status: 'idle',
      updatedAt: null
    };
  }
  try {
    return JSON.parse(row.payload_json);
  } catch (_) {
    return { query: '', location: '', completedUrls: [], lastIndex: 0, status: 'idle', updatedAt: null };
  }
}

function saveProgress(progress) {
  const db = getDb();
  const now = new Date().toISOString();
  const payload = {
    ...progress,
    updatedAt: now
  };
  db.prepare(`
    INSERT INTO scrape_progress (id, payload_json, updated_at)
    VALUES (1, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      payload_json = excluded.payload_json,
      updated_at = excluded.updated_at
  `).run(JSON.stringify(payload), now);
}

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
