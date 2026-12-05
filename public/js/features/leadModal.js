import { state } from '../state/store.js';
import { els, escapeHtml, safeHttpUrl } from '../utils/dom.js';
import {
  toColombiaDateStr,
  getColombiaTodayStr,
  addCalendarDaysYmd,
  isBusinessDay,
  getNonBusinessReason,
  nextBusinessDay,
  addBusinessDays,
  getSkippedNonBusinessDays,
  formatShortDateCO,
  adaptGreeting,
  ACTION_LABELS,
  formatDateTimeCO,
  formatAuditChangesHtml
} from '../utils/formatters.js';
import { showToast } from '../utils/toast.js';
import { apiFetch } from '../api/client.js';
import { renderTemplateVariables } from './templates.js';

let onLeadsChangedCallback = null;

export function getStagePitchText(lead, stage) {
  const cadence = lead.pitches?.cadence || {};
  const map = {
    1: cadence.stage1 || lead.pitches?.whatsappDirect || '',
    2: cadence.stage2 || ''
  };
  return adaptGreeting(map[stage] || map[1] || '');
}

export function renderModalCustomTemplates() {
  if (!els.modalCustomTemplatesChips) return;
  if (!Array.isArray(state.myTemplates) || state.myTemplates.length === 0) {
    els.modalCustomTemplatesChips.innerHTML =
      '<span style="font-size:0.78rem;color:#475569;">Aún no tienes mensajes guardados. Haz clic en "+ Gestionar mensajes" para crear tu primer guion.</span>';
    return;
  }
  els.modalCustomTemplatesChips.innerHTML = state.myTemplates
    .map(
      (t) =>
        `<button type="button" class="custom-tpl-chip" data-tpl-id="${escapeHtml(t.id)}">${
          t.isShared ? '🌐 ' : '⭐ '
        }${escapeHtml(t.title)}</button>`
    )
    .join('');
}

export function setActiveStageTab(stage) {
  const isCustom = stage === 'custom';
  state.currentStage = stage === 2 ? 2 : 1;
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
    state.currentStage === 2
      ? 'Enviar Recordatorio 72h por WhatsApp →'
      : isCustom
      ? 'Enviar Mi Mensaje por WhatsApp →'
      : 'Enviar por WhatsApp (Contacto 1) →';
}

export function renderFollowUpHint(lead, adjustedNotice = '') {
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

export function updateModalGcalHref() {
  if (!state.currentModalLead) return;
  const name = state.currentModalLead.cleanName || state.currentModalLead.name;
  const targetDateStr = els.modalFollowUpDate.value || addBusinessDays(new Date(), 3);
  const compactDate = targetDateStr.replace(/-/g, '');
  const stageNum = Math.min(2, (state.currentModalLead.followUpCount || 0) + 1);
  const stageLabel = stageNum === 1 ? 'Contacto 1' : 'Recordatorio 72h hábiles';

  const endYmd = addCalendarDaysYmd(targetDateStr, 1) || targetDateStr;
  const endCompact = endYmd.replace(/-/g, '');

  const details = [
    `Prospecto: ${name}`,
    `Teléfono/WA: ${state.currentModalLead.phone || 'N/A'}`,
    `Diagnóstico: ${state.currentModalLead.primaryLabel || ''}`,
    `Etapa sugerida: ${stageLabel}`,
    `Notas: ${els.modalNotesInput.value || state.currentModalLead.notes || 'Ninguna'}`,
    `Abrir CRM: ${window.location.origin}`
  ].join('\n');

  const url =
    `https://calendar.google.com/calendar/render?action=TEMPLATE` +
    `&text=${encodeURIComponent(`Recordatorio IVIA (72h hábiles): ${name}`)}` +
    `&dates=${compactDate}/${endCompact}` +
    `&details=${encodeURIComponent(details)}`;

  els.btnGcalReminder.href = url;
}

export function updateModalChannelHrefs() {
  if (!state.currentModalLead) return;
  const text = els.modalPitchTextarea.value || '';
  const phone = state.currentModalLead.phoneE164 || '';

  if (phone) {
    els.btnSendWhatsappModal.href = `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
  } else {
    els.btnSendWhatsappModal.href = `https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`;
  }

  const emails = state.currentModalLead.audit?.allEmails || [];
  if (emails.length > 0) {
    const subject =
      state.currentModalLead.pitches?.emailSubject ||
      `Consulta sobre ${state.currentModalLead.cleanName || state.currentModalLead.name}`;
    els.btnSendEmailModal.href = `mailto:${encodeURIComponent(emails[0])}?subject=${encodeURIComponent(
      subject
    )}&body=${encodeURIComponent(text)}`;
    els.btnSendEmailModal.classList.remove('hidden');
  } else {
    els.btnSendEmailModal.classList.add('hidden');
  }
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
      if (!state.currentModalLead) return;
      setActiveStageTab(1);
      els.modalPitchTextarea.value = getStagePitchText(state.currentModalLead, 1);
      updateModalChannelHrefs();
    });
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

export function openPitchModal(leadId, options = {}) {
  const { focusSection = 'top', keepEditOpen = false } = options;
  const lead = state.allLeads.find((l) => l.id === leadId);
  if (!lead) return;
  state.currentModalLead = lead;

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

  const canEdit = Boolean(state.userLimits?.canEdit);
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

  if (lead.hasUnreadAuditChange && state.userLimits?.canEdit) {
    lead.hasUnreadAuditChange = false;
    onLeadsChangedCallback?.();
    apiFetch(`/api/leads/${lead.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hasUnreadAuditChange: false })
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.lead) {
          const idx = state.allLeads.findIndex((l) => l.id === data.lead.id);
          if (idx >= 0) state.allLeads[idx] = data.lead;
          onLeadsChangedCallback?.();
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
  state.userEditedFollowUpDate = false;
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

async function saveBusinessFieldsAndMaybeReaudit() {
  if (!state.currentModalLead) return null;
  const payload = getEditedBusinessPayload();
  const prevWebsite = (state.currentModalLead.website || '').trim();
  const websiteChanged = payload.website !== prevWebsite;

  const res = await apiFetch(`/api/leads/${state.currentModalLead.id}`, {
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

  const idx = state.allLeads.findIndex((l) => l.id === lead.id);
  if (idx >= 0) state.allLeads[idx] = lead;
  onLeadsChangedCallback?.();
  return lead;
}

async function recordLeadContact(channel) {
  if (!state.currentModalLead) return;
  const recordContact = {
    stage: state.currentStage,
    channel,
    message: els.modalPitchTextarea.value
  };
  if (state.userEditedFollowUpDate) {
    recordContact.nextFollowUpAt = els.modalFollowUpDate.value || null;
  }

  const res = await apiFetch(`/api/leads/${state.currentModalLead.id}`, {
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
    state.currentModalLead = lead;
    const idx = state.allLeads.findIndex((l) => l.id === lead.id);
    if (idx >= 0) state.allLeads[idx] = lead;
    els.modalCrmSelect.value = lead.crmStatus;
    els.modalFollowUpDate.value = lead.nextFollowUpAt || '';
    state.userEditedFollowUpDate = false;
    renderContactHistory(lead);
    renderFollowUpHint(lead);
    updateModalGcalHref();
    onLeadsChangedCallback?.();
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

export function initLeadModal({
  onLeadsChanged,
  onManageTemplates,
  onEnsureTemplatesLoaded
} = {}) {
  onLeadsChangedCallback = typeof onLeadsChanged === 'function' ? onLeadsChanged : null;

  document.querySelectorAll('.pitch-tab').forEach((tab) => {
    tab.addEventListener('click', async () => {
      if (!state.currentModalLead) return;
      const rawStage = tab.dataset.stage;
      if (rawStage === 'custom') {
        if (state.myTemplates.length === 0) await onEnsureTemplatesLoaded?.();
        setActiveStageTab('custom');
        return;
      }
      const stage = Number(rawStage) || 1;
      setActiveStageTab(stage);
      els.modalPitchTextarea.value = getStagePitchText(state.currentModalLead, stage);
      updateModalChannelHrefs();
    });
  });

  els.modalCustomTemplatesChips?.addEventListener('click', (e) => {
    const chip = e.target.closest('button[data-tpl-id]');
    if (!chip || !state.currentModalLead) return;
    const tpl = state.myTemplates.find((t) => t.id === chip.dataset.tplId);
    if (!tpl) return;
    document.querySelectorAll('.custom-tpl-chip').forEach((c) => c.classList.remove('active'));
    chip.classList.add('active');
    els.modalPitchTextarea.value = renderTemplateVariables(tpl.body, state.currentModalLead);
    updateModalChannelHrefs();
  });

  els.btnManageTemplatesFromModal?.addEventListener('click', () => {
    els.pitchModal.classList.add('hidden');
    onManageTemplates?.();
  });

  document.querySelectorAll('.reply-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      if (!state.currentModalLead) return;
      const key = chip.dataset.reply;
      const replyText = state.currentModalLead.pitches?.replies?.[key] || '';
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
      state.userEditedFollowUpDate = true;
      renderFollowUpHint(state.currentModalLead);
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
    state.userEditedFollowUpDate = true;
    renderFollowUpHint(state.currentModalLead, adjustedNotice);
    updateModalGcalHref();
  });

  els.modalNotesInput.addEventListener('input', updateModalGcalHref);
  els.modalPitchTextarea.addEventListener('input', updateModalChannelHrefs);

  els.btnReauditLead.addEventListener('click', async () => {
    if (!state.currentModalLead) return;
    const btn = els.btnReauditLead;
    const prevText = btn.textContent;
    btn.disabled = true;
    btn.textContent = '⏳ Auditando...';

    try {
      const res = await apiFetch(`/api/leads/${state.currentModalLead.id}/reaudit`, { method: 'POST' });
      const data = await res.json();
      if (res.ok && data.lead) {
        const idx = state.allLeads.findIndex((l) => l.id === data.lead.id);
        if (idx >= 0) state.allLeads[idx] = data.lead;
        onLeadsChangedCallback?.();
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
    if (!state.currentModalLead) return;
    const isOpening = els.modalEditLeadPanel.classList.contains('hidden');
    if (isOpening) {
      populateEditLeadInputs(state.currentModalLead);
      els.modalEditLeadPanel.classList.remove('hidden');
      els.btnToggleEditLead.classList.add('active');
      els.editLeadName.focus();
    } else {
      els.modalEditLeadPanel.classList.add('hidden');
      els.btnToggleEditLead.classList.remove('active');
    }
  });

  els.btnCancelEditLead.addEventListener('click', () => {
    if (state.currentModalLead) populateEditLeadInputs(state.currentModalLead);
    els.modalEditLeadPanel.classList.add('hidden');
    els.btnToggleEditLead.classList.remove('active');
  });

  els.btnSaveBusinessData.addEventListener('click', async () => {
    if (!state.currentModalLead) return;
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
    if (!state.currentModalLead) return;
    const editPanelOpen = !els.modalEditLeadPanel.classList.contains('hidden');
    const prevWebsite = (state.currentModalLead.website || '').trim();
    const businessPayload = editPanelOpen ? getEditedBusinessPayload() : {};
    const websiteChanged = editPanelOpen && businessPayload.website !== prevWebsite;

    const res = await apiFetch(`/api/leads/${state.currentModalLead.id}`, {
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
      const idx = state.allLeads.findIndex((l) => l.id === lead.id);
      if (idx >= 0) state.allLeads[idx] = lead;
      onLeadsChangedCallback?.();
      els.pitchModal.classList.add('hidden');
    }
  });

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
}
