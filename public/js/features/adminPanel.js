import { state } from '../state/store.js';
import { els, escapeHtml } from '../utils/dom.js';
import {
  getColombiaTodayStr,
  ACTION_LABELS,
  formatDateTimeCO,
  formatAuditChangesHtml
} from '../utils/formatters.js';
import { showToast } from '../utils/toast.js';
import { apiFetch } from '../api/client.js';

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

export async function loadAdminUsers() {
  const res = await apiFetch('/api/admin/users');
  if (!res.ok) return;
  const data = await res.json();
  state.adminUsersCache = data.users || [];

  if (els.auditFilterUser) {
    const prevVal = els.auditFilterUser.value;
    els.auditFilterUser.innerHTML =
      '<option value="">Todos los usuarios</option>' +
      state.adminUsersCache
        .map((u) => `<option value="${escapeHtml(u.id)}">${escapeHtml(u.fullName)} (@${escapeHtml(u.username)})</option>`)
        .join('');
    els.auditFilterUser.value = prevVal;
  }

  els.adminUsersTbody.innerHTML = state.adminUsersCache
    .map((u) => {
      const isSelf = u.id === state.currentUser?.id;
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

export async function loadAuditLogs() {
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

  const leadIdsSet = new Set(state.allLeads.map((l) => l.id));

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

export function initAdminPanel({ onOpenLead } = {}) {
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
    if (leadId) onOpenLead?.(leadId);
  });
}
