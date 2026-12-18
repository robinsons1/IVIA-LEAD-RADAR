import { els, escapeHtml } from './dom.js';

let onLeadToastClick = null;

export function setToastLeadClickHandler(handler) {
  onLeadToastClick = typeof handler === 'function' ? handler : null;
}

export function showToast({
  title,
  message,
  variant = 'info',
  leadId = null,
  actionLabel = null,
  onAction = null,
  durationMs = 7000
}) {
  if (!els.toastStack) return;
  const toast = document.createElement('div');
  toast.className = `toast-item ${variant}`;
  toast.innerHTML = `
    <div class="toast-content">
      <div class="toast-title">${escapeHtml(title)}</div>
      <div class="toast-message">${escapeHtml(message)}</div>
      ${
        actionLabel
          ? `<div class="toast-actions"><button type="button" class="toast-action-btn">${escapeHtml(
              actionLabel
            )}</button></div>`
          : ''
      }
    </div>
    <button type="button" class="toast-close" aria-label="Cerrar">&times;</button>
  `;

  const timer = setTimeout(() => toast.remove(), durationMs);
  toast.addEventListener('click', (e) => {
    if (e.target.closest('.toast-close')) {
      clearTimeout(timer);
      toast.remove();
      return;
    }
    const actionBtn = e.target.closest('.toast-action-btn');
    if (actionBtn) {
      clearTimeout(timer);
      toast.remove();
      onAction?.();
      return;
    }
    if (leadId) {
      clearTimeout(timer);
      toast.remove();
      onLeadToastClick?.(leadId);
    }
  });

  els.toastStack.appendChild(toast);
  while (els.toastStack.children.length > 4) {
    els.toastStack.firstElementChild.remove();
  }
}
