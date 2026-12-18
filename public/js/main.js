import { state } from './state/store.js';
import { els } from './utils/dom.js';
import { showToast, setToastLeadClickHandler } from './utils/toast.js';
import { setUnauthorizedHandler } from './api/client.js';
import { connectSse } from './api/sse.js';
import { initNavigation, switchView, closeSidebar } from './features/navigation.js';
import {
  initScraper,
  appendConsoleLog,
  updateJobStatusUI,
  handleScrapeCompleted
} from './features/scraper.js';
import {
  initLeadsTable,
  renderTable,
  fetchInitialLeads,
  focusRecentNewLeads
} from './features/leadsTable.js';
import { initTemplates, loadMyTemplates } from './features/templates.js';
import {
  initLeadModal,
  openPitchModal,
  renderModalCustomTemplates
} from './features/leadModal.js';
import { initAdminPanel, loadAdminUsers, loadAuditLogs } from './features/adminPanel.js';
import { initAuth, handleUnauthorized, bootstrapSession } from './features/auth.js';

setUnauthorizedHandler(handleUnauthorized);
setToastLeadClickHandler((leadId) => openPitchModal(leadId, { focusSection: 'top' }));

initNavigation({
  onViewChange: async (viewName) => {
    if (viewName === 'templates') {
      await loadMyTemplates();
    } else if (viewName === 'admin' && state.userLimits?.isAdmin) {
      await loadAdminUsers();
      await loadAuditLogs();
    }
  }
});

const goToLeadsAfterScrape = async () => {
  await switchView('leads');
  focusRecentNewLeads();
  window.scrollTo({ top: 0, behavior: 'smooth' });
};

initScraper({
  onLeadAudited: (lead) => {
    const idx = state.allLeads.findIndex((l) => l.id === lead.id);
    if (idx >= 0) state.allLeads[idx] = lead;
    else state.allLeads.unshift(lead);
    renderTable();
  },
  onOpenLead: (leadId) => openPitchModal(leadId),
  onGoToLeads: goToLeadsAfterScrape,
  onOpenSearch: () => switchView('search')
});

initLeadsTable({
  onOpenLead: (leadId, opts) => openPitchModal(leadId, opts)
});

initTemplates({
  onTemplatesUpdated: renderModalCustomTemplates
});

initLeadModal({
  onLeadsChanged: renderTable,
  onManageTemplates: () => switchView('templates'),
  onEnsureTemplatesLoaded: loadMyTemplates
});

initAdminPanel({
  onOpenLead: (leadId) => openPitchModal(leadId)
});

initAuth({
  onSwitchView: (view) => switchView(view),
  onAuthenticated: async () => {
    await fetchInitialLeads();
    loadMyTemplates();
    connectSse({
      onJobStatus: updateJobStatusUI,
      onLog: appendConsoleLog,
      onLeadEvent: (payload) => {
        updateJobStatusUI(payload.job);
        const idx = state.allLeads.findIndex((l) => l.id === payload.lead.id);
        if (idx >= 0) {
          state.allLeads[idx] = payload.lead;
        } else {
          state.allLeads.unshift(payload.lead);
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
      },
      onScrapeCompleted: (payload) => {
        handleScrapeCompleted(payload, { onGoToLeads: goToLeadsAfterScrape });
      },
      onLeadDeleted: (id) => {
        state.allLeads = state.allLeads.filter((l) => l.id !== id);
        renderTable();
      },
      onLeadsCleared: () => {
        state.allLeads = [];
        renderTable();
      }
    });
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

bootstrapSession();
