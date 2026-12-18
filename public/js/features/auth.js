import { state } from '../state/store.js';
import { els } from '../utils/dom.js';
import { getInitials, getFriendlyRole } from '../utils/formatters.js';
import { showToast } from '../utils/toast.js';
import { apiFetch } from '../api/client.js';
import { disconnectSse } from '../api/sse.js';
import { applyScrapeLimitOptions } from './scraper.js';

let onAuthenticatedCallback = null;
let onSwitchViewCallback = null;

export function handleUnauthorized() {
  disconnectSse();
  state.currentUser = null;
  state.userLimits = null;
  state.allLeads = [];
  state.activeFilter = 'ALL';
  state.crmFilter = 'ALL';
  state.filterMineOnly = false;
  state.initialSmartFilterApplied = false;
  els.btnFilterMine?.classList.remove('btn-mine-active');
  if (els.appShell) els.appShell.classList.add('hidden');
  if (els.loginScreen) els.loginScreen.classList.remove('hidden');
}

export function applySessionUI() {
  if (!state.currentUser || !state.userLimits) return;
  els.loginScreen.classList.add('hidden');
  els.appShell.classList.remove('hidden');

  if (els.userAvatarInitials) {
    els.userAvatarInitials.textContent = getInitials(
      state.currentUser.fullName || state.currentUser.username
    );
  }
  if (els.userSessionName) els.userSessionName.textContent = state.currentUser.fullName;
  if (els.userSessionRole) els.userSessionRole.textContent = getFriendlyRole(state.currentUser.role);

  els.navAdmin?.classList.toggle('hidden', !state.userLimits.isAdmin);
  els.navSearch?.classList.toggle('hidden', !state.userLimits.canScrape);
  els.navTemplates?.classList.toggle('hidden', !state.userLimits.canEdit);
  els.mobileNavAdmin?.classList.toggle('hidden', !state.userLimits.isAdmin);
  els.mobileNavSearch?.classList.toggle('hidden', !state.userLimits.canScrape);
  els.mobileNavTemplates?.classList.toggle('hidden', !state.userLimits.canEdit);
  els.tplSharedWrap?.classList.toggle('hidden', !state.userLimits.isAdmin);
  els.btnClearAll?.classList.toggle('hidden', !state.userLimits.canDelete);
  els.scrapePanel?.classList.toggle('hidden', !state.userLimits.canScrape);
  els.btnOpenSingle?.classList.toggle('hidden', !state.userLimits.canScrape);
  els.btnExportXlsx?.classList.toggle('hidden', !state.userLimits.canExport);
  els.btnExportCsv?.classList.toggle('hidden', !state.userLimits.canExport);

  if (els.optionHeadlessWrap) {
    els.optionHeadlessWrap.classList.toggle('hidden', Boolean(state.userLimits.forceHeadless));
  }
  applyScrapeLimitOptions(state.userLimits.maxScrapeResults);
  onSwitchViewCallback?.('leads');
}

export async function bootstrapSession() {
  try {
    const res = await fetch('/api/auth/me', { credentials: 'same-origin' });
    if (!res.ok) {
      handleUnauthorized();
      els.loginUsername?.focus();
      return;
    }
    const data = await res.json();
    state.currentUser = data.user;
    state.userLimits = data.limits;
    applySessionUI();
    await onAuthenticatedCallback?.();
  } catch (_) {
    handleUnauthorized();
  }
}

export function initAuth({ onAuthenticated, onSwitchView } = {}) {
  onAuthenticatedCallback = typeof onAuthenticated === 'function' ? onAuthenticated : null;
  onSwitchViewCallback = typeof onSwitchView === 'function' ? onSwitchView : null;

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !state.currentUser) return;
    const now = Date.now();
    if (now - state.lastPresencePingAt < 2 * 60 * 1000) return;
    state.lastPresencePingAt = now;
    fetch('/api/auth/me', { credentials: 'same-origin' }).catch(() => {});
  });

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
      state.currentUser = data.user;
      state.userLimits = data.limits;
      applySessionUI();
      await onAuthenticatedCallback?.();
    } catch (_) {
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
}
