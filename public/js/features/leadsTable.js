import { state } from '../state/store.js';
import { els, escapeHtml, safeHttpUrl } from '../utils/dom.js';
import {
  getColombiaTodayStr,
  getLocalTodayStr,
  isBusinessDay,
  getNonBusinessReason,
  nextBusinessDay,
  countBusinessDaysBetween,
  getNextColombianHoliday,
  formatShortDateCO,
  isLeadDueFollowUp,
  isLeadPendingNextBusinessDay,
  isLeadBrokenOrInsecure,
  isLeadGenericEmailOnly
} from '../utils/formatters.js';
import { apiFetch } from '../api/client.js';
import { appendConsoleLog, updateJobStatusUI } from './scraper.js';

export function renderStats() {
  const today = getColombiaTodayStr();
  const todayIsBiz = isBusinessDay(today);
  const dueCount = state.allLeads.filter((l) => isLeadDueFollowUp(l, today)).length;
  const noWebCount = state.allLeads.filter((l) => l.primaryOpportunity === 'NO_WEBSITE').length;
  const socialCount = state.allLeads.filter((l) => l.primaryOpportunity === 'SOCIAL_ONLY').length;
  const brokenCount = state.allLeads.filter((l) => isLeadBrokenOrInsecure(l)).length;
  const gmailCount = state.allLeads.filter((l) => isLeadGenericEmailOnly(l)).length;
  const whatsappCount = state.allLeads.filter((l) => l.isWhatsappMobile).length;
  const changedCount = state.allLeads.filter((l) => Boolean(l.lastAuditChange)).length;

  if (els.statTotal) els.statTotal.textContent = state.allLeads.length;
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
      const pendingNextBiz = state.allLeads.filter((l) => isLeadPendingNextBusinessDay(l, today)).length;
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

  if (els.pillCountAll) els.pillCountAll.textContent = state.allLeads.length;
  if (els.pillCountDue) els.pillCountDue.textContent = dueCount;
  if (els.pillCountNoweb) els.pillCountNoweb.textContent = noWebCount;
  if (els.pillCountSocial) els.pillCountSocial.textContent = socialCount;
  if (els.pillCountBroken) els.pillCountBroken.textContent = brokenCount;
  if (els.pillCountGmail) els.pillCountGmail.textContent = gmailCount;
  if (els.pillCountWhatsapp) els.pillCountWhatsapp.textContent = whatsappCount;
  if (els.pillCountChanges) els.pillCountChanges.textContent = changedCount;

  const crmCounts = {
    nuevo: 0,
    contactado: 0,
    interesado: 0,
    propuesta: 0,
    cliente: 0
  };
  for (const l of state.allLeads) {
    const st = l.crmStatus || 'nuevo';
    if (st in crmCounts) crmCounts[st] += 1;
  }
  if (els.pipeAll) els.pipeAll.textContent = state.allLeads.length;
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
    state.activeFilter !== 'ALL' ||
    currentCrmVal !== 'ALL' ||
    state.filterMineOnly ||
    Boolean((els.filterSearch?.value || '').trim());
  els.btnResetFilters?.classList.toggle('hidden', !hasAnyFilter);
}

export function getFilteredLeads() {
  const search = (els.filterSearch.value || '').trim().toLowerCase();
  const crmFilter = els.filterCrm.value;
  const sortBy = els.filterSort.value;
  const today = getLocalTodayStr();

  const filtered = state.allLeads.filter((lead) => {
    if (state.activeFilter === 'DUE_FOLLOWUP' && !isLeadDueFollowUp(lead, today)) return false;
    if (state.activeFilter === 'NO_WEBSITE' && lead.primaryOpportunity !== 'NO_WEBSITE') return false;
    if (state.activeFilter === 'SOCIAL_ONLY' && lead.primaryOpportunity !== 'SOCIAL_ONLY') return false;
    if (state.activeFilter === 'BROKEN_OR_INSECURE' && !isLeadBrokenOrInsecure(lead)) return false;
    if (state.activeFilter === 'GENERIC_EMAIL' && !isLeadGenericEmailOnly(lead)) return false;
    if (state.activeFilter === 'WHATSAPP_MOBILE' && !lead.isWhatsappMobile) return false;
    if (state.activeFilter === 'AUDIT_CHANGED' && !lead.lastAuditChange) return false;

    if (crmFilter !== 'ALL' && (lead.crmStatus || 'nuevo') !== crmFilter) return false;

    if (state.filterMineOnly && state.currentUser?.id) {
      const touchedByMe =
        lead.updatedBy?.id === state.currentUser.id ||
        (Array.isArray(lead.contactHistory) &&
          lead.contactHistory.some((c) => c.userId === state.currentUser.id));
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

export function buildFollowUpBadgeHtml(lead) {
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

export function renderTable() {
  renderStats();
  const list = getFilteredLeads();
  const today = getLocalTodayStr();
  els.resultsCounter.textContent = `Mostrando ${list.length} de ${state.allLeads.length} prospectos`;

  if (list.length === 0) {
    let emptyMsg = 'No hay prospectos que coincidan con este filtro.';
    if (state.activeFilter === 'DUE_FOLLOWUP' && !isBusinessDay(today)) {
      const rawReason = getNonBusinessReason(today) || 'día no hábil';
      const formattedReason = rawReason.startsWith('Festivo')
        ? `f${rawReason.slice(1)}`
        : rawReason.toLowerCase();
      const nextBiz = nextBusinessDay(today, true);
      const pendingNextBiz = state.allLeads.filter((l) => isLeadPendingNextBusinessDay(l, today)).length;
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
              state.userLimits?.canEdit ? '' : 'disabled'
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
                  ${state.userLimits?.canEdit ? '✏️ Ver / Editar' : '👁️ Ver Ficha'}
                </button>
                ${
                  state.userLimits?.canDelete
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

export function setActiveFilter(filterName) {
  state.activeFilter = filterName || 'ALL';
  document.querySelectorAll('.kpi-card').forEach((c) => {
    c.classList.toggle('active', c.dataset.filter === state.activeFilter);
  });
  document.querySelectorAll('.filter-pill').forEach((p) => {
    p.classList.toggle('active', p.dataset.filter === state.activeFilter);
  });
  renderTable();
}

export function applySmartDefaultFilter() {
  if (state.initialSmartFilterApplied) return;
  state.initialSmartFilterApplied = true;

  const today = getColombiaTodayStr();
  const todayIsBiz = isBusinessDay(today);
  const dueCount = state.allLeads.filter((l) => isLeadDueFollowUp(l, today)).length;
  const nuevoCount = state.allLeads.filter((l) => (l.crmStatus || 'nuevo') === 'nuevo').length;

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

export function resetAllLeadFilters() {
  if (els.filterSearch) els.filterSearch.value = '';
  if (els.filterCrm) els.filterCrm.value = 'ALL';
  if (els.filterSort) els.filterSort.value = 'score_desc';
  state.filterMineOnly = false;
  els.btnFilterMine?.classList.remove('btn-mine-active');
  els.smartFocusBanner?.classList.add('hidden');
  setActiveFilter('ALL');
}

export async function fetchInitialLeads() {
  try {
    const res = await apiFetch('/api/leads');
    if (!res.ok) return;
    const data = await res.json();
    state.allLeads = data.leads || [];
    updateJobStatusUI(data.job);
    applySmartDefaultFilter();
    renderTable();
  } catch (err) {
    appendConsoleLog('error', `Error cargando base de datos local: ${err.message}`);
  }
}

export function initLeadsTable({ onOpenLead } = {}) {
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
    state.filterMineOnly = !state.filterMineOnly;
    els.btnFilterMine.classList.toggle('btn-mine-active', state.filterMineOnly);
    renderTable();
  });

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
      const idx = state.allLeads.findIndex((l) => l.id === id);
      if (idx >= 0) state.allLeads[idx] = lead;
      renderTable();
    }
  });

  els.leadsTbody.addEventListener('click', async (e) => {
    const detailTrigger = e.target.closest('[data-action="open-detail"]');
    if (detailTrigger) {
      onOpenLead?.(detailTrigger.dataset.id, { focusSection: 'top' });
      return;
    }

    const pitchBtn = e.target.closest('button[data-action="open-pitch"]');
    if (pitchBtn) {
      onOpenLead?.(pitchBtn.dataset.id, { focusSection: 'pitch' });
      return;
    }

    const delBtn = e.target.closest('button[data-action="delete-lead"]');
    if (delBtn) {
      const id = delBtn.dataset.id;
      const res = await apiFetch(`/api/leads/${id}`, { method: 'DELETE' });
      if (res.ok) {
        state.allLeads = state.allLeads.filter((l) => l.id !== id);
        renderTable();
      }
    }
  });

  els.btnClearAll.addEventListener('click', async () => {
    if (!confirm('¿Estás seguro de eliminar todos los prospectos guardados?')) return;
    const res = await apiFetch('/api/leads', { method: 'DELETE' });
    if (res.ok) {
      state.allLeads = [];
      renderTable();
    }
  });
}
