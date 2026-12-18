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

    const target = job.effectiveTarget || job.totalTarget || 1;
    const newCount = job.newCount || 0;
    const duplicatesCount = job.duplicatesCount || 0;
    const processed = job.processed || 0;
    const discoveredNew = job.discoveredNew || 0;

    els.engineStatusPill?.classList.remove('hidden');
    els.navSearchDot?.classList.remove('hidden');
    els.mobileSearchDot?.classList.remove('hidden');
    els.statusDot?.classList.add('running');
    if (els.statusText) {
      els.statusText.textContent =
        job.phase === 'discovering'
          ? `Explorando zona (${discoveredNew}/${target})...`
          : `Buscando: ${newCount}/${target} nuevos`;
    }
    els.btnStart?.classList.add('hidden');
    if (els.btnStart) els.btnStart.disabled = true;
    els.btnStop?.classList.toggle('hidden', !canStop);

    els.liveConsole?.classList.add('is-running');
    els.liveConsole?.classList.remove('is-complete');
    els.scrapeCompleteBanner?.classList.add('hidden');
    els.scrapeLiveMetrics?.classList.remove('hidden');
    els.scrapeProgressBadge?.classList.remove('hidden');

    let pct = 6;
    if (job.phase === 'discovering') {
      pct = Math.min(18, Math.max(6, Math.round((discoveredNew / target) * 18)));
      if (els.consoleLabel) {
        els.consoleLabel.textContent = `Explorando Google Maps: "${job.query}" en ${job.location}`;
      }
      if (els.consoleProgressSub) {
        const skipPart =
          duplicatesCount > 0 ? ` · ${duplicatesCount} repetidos omitidos` : '';
        els.consoleProgressSub.textContent = `Encontrados ${discoveredNew} negocios nuevos por analizar${skipPart}...`;
      }
      if (els.scrapeProgressBadge) {
        els.scrapeProgressBadge.textContent = `${discoveredNew} / ${target} hallados`;
      }
    } else {
      const ratioPct = Math.round((newCount / target) * 100);
      pct = newCount > 0 ? Math.min(99, Math.max(18, ratioPct)) : 18;
      if (els.consoleLabel) {
        els.consoleLabel.textContent = `Buscando nuevos clientes · ${newCount} de ${target} encontrados (${pct}%)`;
      }
      if (els.consoleProgressSub) {
        els.consoleProgressSub.textContent = job.currentBusiness
          ? `Analizando ahora (${ownerName}): ${job.currentBusiness}`
          : `Preparando análisis de prospectos (${ownerName})...`;
      }
      if (els.scrapeProgressBadge) {
        els.scrapeProgressBadge.textContent = `${newCount} / ${target} nuevos · ${pct}%`;
      }
    }

    if (els.progressBar) {
      els.progressBar.style.width = `${pct}%`;
      els.progressBar.classList.add('animated');
    }
    if (els.metricScrapeNew) els.metricScrapeNew.textContent = String(newCount);
    if (els.metricScrapeTarget) els.metricScrapeTarget.textContent = String(target);
    if (els.metricScrapeDups) els.metricScrapeDups.textContent = String(duplicatesCount);
    if (els.metricScrapeProcessed) els.metricScrapeProcessed.textContent = String(processed);
  } else {
    els.engineStatusPill?.classList.add('hidden');
    els.navSearchDot?.classList.add('hidden');
    els.mobileSearchDot?.classList.add('hidden');
    els.statusDot?.classList.remove('running');
    if (els.statusText) els.statusText.textContent = 'Listo';
    els.btnStart?.classList.remove('hidden');
    if (els.btnStart) els.btnStart.disabled = false;
    els.btnStop?.classList.add('hidden');

    els.liveConsole?.classList.remove('is-running');
    els.progressBar?.classList.remove('animated');

    const hasCompleteBanner =
      els.scrapeCompleteBanner && !els.scrapeCompleteBanner.classList.contains('hidden');
    if (!hasCompleteBanner) {
      if (els.consoleLabel && (!els.progressBar || els.progressBar.style.width === '0%')) {
        els.consoleLabel.textContent = 'Listo para buscar nuevos clientes';
      }
    }
  }
}

export function handleScrapeCompleted(payload, { onGoToLeads } = {}) {
  const summary = payload?.summary;
  if (!summary) return;

  const newCount = Number(summary.newCount) || 0;
  const duplicatesCount = Number(summary.duplicatesCount) || 0;
  const processed = Number(summary.processed) || 0;
  const target = Number(summary.requested) || newCount || 1;

  els.liveConsole?.classList.remove('is-running');
  els.liveConsole?.classList.add('is-complete');
  els.scrapeLiveMetrics?.classList.remove('hidden');
  els.scrapeProgressBadge?.classList.remove('hidden');

  if (els.progressBar) {
    els.progressBar.classList.remove('animated');
    els.progressBar.style.width = '100%';
  }
  if (els.scrapeProgressBadge) {
    els.scrapeProgressBadge.textContent = `${newCount} / ${target} nuevos · 100%`;
  }
  if (els.metricScrapeNew) els.metricScrapeNew.textContent = String(newCount);
  if (els.metricScrapeTarget) els.metricScrapeTarget.textContent = String(target);
  if (els.metricScrapeDups) els.metricScrapeDups.textContent = String(duplicatesCount);
  if (els.metricScrapeProcessed) els.metricScrapeProcessed.textContent = String(processed);

  const dupInfo =
    duplicatesCount > 0 ? ` · ${duplicatesCount} repetidos ya estaban en tu CRM` : '';
  const exhaustedNote = summary.exhaustedMaps
    ? ' (Google Maps no mostró más resultados en esta zona)'
    : '';

  let title = '';
  let sub = '';

  if (summary.stopped) {
    title = `Búsqueda detenida · ${newCount} prospecto${newCount === 1 ? '' : 's'} nuevo${
      newCount === 1 ? '' : 's'
    } guardado${newCount === 1 ? '' : 's'}`;
    sub = `"${summary.query}" en ${summary.location}${dupInfo}.`;
  } else if (newCount === 0) {
    title = '¡Ya acabamos! No hubo negocios nuevos en esta zona';
    sub = `Todos los negocios revisados para "${summary.query}" en ${summary.location} ya estaban registrados${dupInfo}.`;
  } else {
    title = `¡Ya acabamos! Encontramos ${newCount} prospecto${
      newCount === 1 ? '' : 's'
    } nuevo${newCount === 1 ? '' : 's'}`;
    sub = `"${summary.query}" en ${summary.location}${dupInfo}${exhaustedNote}.`;
  }

  if (els.consoleLabel) els.consoleLabel.textContent = title;
  if (els.consoleProgressSub) els.consoleProgressSub.textContent = sub;
  if (els.scrapeCompleteTitle) els.scrapeCompleteTitle.textContent = title;
  if (els.scrapeCompleteSub) els.scrapeCompleteSub.textContent = sub;
  els.scrapeCompleteBanner?.classList.remove('hidden');

  showToast({
    title: summary.stopped ? '⏹️ Búsqueda detenida' : '🎉 ¡Ya acabamos!',
    message:
      newCount > 0
        ? `Se agregaron ${newCount} prospecto${newCount === 1 ? '' : 's'} nuevo${
            newCount === 1 ? '' : 's'
          } de ${summary.query} (${summary.location}).`
        : sub,
    variant: summary.stopped ? 'warn' : 'success',
    actionLabel: 'Ir a prospectos →',
    onAction: onGoToLeads,
    durationMs: 14000
  });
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

export function initScraper({ onLeadAudited, onOpenLead, onGoToLeads, onOpenSearch } = {}) {
  document.querySelectorAll('.preset-chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      els.inputQuery.value = btn.dataset.query || '';
      if (btn.dataset.location) els.inputLocation.value = btn.dataset.location;
    });
  });

  els.btnGoToLeads?.addEventListener('click', () => {
    onGoToLeads?.();
  });

  els.engineStatusPill?.addEventListener('click', () => {
    onOpenSearch?.();
  });

  els.scrapeForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    els.scrapeCompleteBanner?.classList.add('hidden');
    els.liveConsole?.classList.remove('is-complete');
    if (els.progressBar) els.progressBar.style.width = '4%';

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
