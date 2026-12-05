import { state } from '../state/store.js';
import { els, escapeHtml } from '../utils/dom.js';
import { getBrowserGreeting } from '../utils/formatters.js';
import { showToast } from '../utils/toast.js';
import { apiFetch } from '../api/client.js';

export const TEMPLATE_CATEGORY_LABELS = {
  primer_contacto: '1️⃣ Primer contacto',
  seguimiento: '⏰ Seguimiento',
  sin_web: '🔴 Sin página web',
  correo_corporativo: '✉️ Correo corporativo',
  tienda_online: '🛒 Tienda online',
  respuesta_rapida: '💬 Respuesta rápida'
};

let onTemplatesUpdatedCallback = null;

export function renderTemplateVariables(body, lead) {
  const saludo = getBrowserGreeting();
  const negocio = lead?.cleanName || lead?.name || 'su negocio';
  const ciudad = String(lead?.city || 'Bogotá').split(',')[0].trim() || 'Bogotá';
  const rubro = lead?.category || 'su sector';
  const web = lead?.audit?.normalizedUrl || lead?.website || 'sin página web';
  const plan = lead?.recommendedPlan || 'Plan Pro Empresa ($149.000/mes)';
  const miNombre = state.currentUser?.fullName || 'Equipo IVIA';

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

export function resetTemplateForm() {
  if (!els.templateForm) return;
  els.templateForm.reset();
  if (els.tplId) els.tplId.value = '';
  if (els.tplFormHeading) els.tplFormHeading.textContent = 'Crear mensaje personalizado';
  if (els.btnSaveTpl) els.btnSaveTpl.textContent = '💾 Guardar mensaje';
  els.btnCancelTpl?.classList.add('hidden');
}

export function renderTemplatesList() {
  if (!els.templatesList) return;
  if (els.templatesCounter) {
    els.templatesCounter.textContent = `${state.myTemplates.length} ${
      state.myTemplates.length === 1 ? 'mensaje' : 'mensajes'
    }`;
  }
  if (state.myTemplates.length === 0) {
    els.templatesList.innerHTML =
      '<div class="empty-state">Aún no tienes mensajes guardados. Crea el primero a la izquierda para usarlo en cualquier prospecto.</div>';
    return;
  }

  els.templatesList.innerHTML = state.myTemplates
    .map((t) => {
      const canModify =
        t.ownerUserId === state.currentUser?.id || state.currentUser?.role === 'admin';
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

export async function loadMyTemplates() {
  try {
    const res = await apiFetch('/api/templates');
    if (!res.ok) return;
    const data = await res.json();
    state.myTemplates = data.templates || [];
    renderTemplatesList();
    onTemplatesUpdatedCallback?.();
  } catch (_) {}
}

export function initTemplates({ onTemplatesUpdated } = {}) {
  onTemplatesUpdatedCallback = typeof onTemplatesUpdated === 'function' ? onTemplatesUpdated : null;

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
    if (state.userLimits?.isAdmin && els.tplShared) {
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
    const tpl = state.myTemplates.find((t) => t.id === id);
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
}
