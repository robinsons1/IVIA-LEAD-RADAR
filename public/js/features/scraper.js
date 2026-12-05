import { state } from '../state/store.js';
import { els, escapeHtml } from '../utils/dom.js';
import { showToast } from '../utils/toast.js';
import { apiFetch } from '../api/client.js';

export function appendConsoleLog(level, message) {
  const div = document.createElement('div');
  div.className = `log-entry ${level || 'info'}`;
  const time = new Date().toLocaleTimeString('es-CO', { hour12: false });
  div.textContent = `[${time}] ${message}`;
  els.consoleLogs.appendChild(div);
  els.consoleLogs.scrollTop = els.consoleLogs.scrollHeight;
}

export function updateJobStatusUI(job) {
  if (!job) return;
  if (job.running) {
    const ownerName = job.startedBy?.fullName || job.startedBy?.username || 'Usuario';
    const canStop =
      state.currentUser?.role === 'admin' ||
      (job.startedBy?.id && job.startedBy.id === state.currentUser?.id);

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

export function applyScrapeLimitOptions(maxLimit) {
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

export function initScraper({ onLeadAudited, onOpenLead } = {}) {
  document.querySelectorAll('.preset-chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      els.inputQuery.value = btn.dataset.query || '';
      if (btn.dataset.location) els.inputLocation.value = btn.dataset.location;
    });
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
        onLeadAudited?.(data.lead);
        els.singleModal.classList.add('hidden');
        els.singleForm.reset();
        onOpenLead?.(data.lead.id);
      }
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Ejecutar Auditoría IVIA';
    }
  });
}
