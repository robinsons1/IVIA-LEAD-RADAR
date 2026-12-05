import { els, escapeHtml } from './dom.js';

let onLeadToastClick = null;

export function setToastLeadClickHandler(handler) {
  onLeadToastClick = typeof handler === 'function' ? handler : null;
}

export function showToast({ title, message, variant = 'info', leadId = null }) {
  if (!els.toastStack) return;
  const toast = document.createElement('div');
  toast.className = `toast-item ${variant}`;
  toast.innerHTML = `
    <div class="toast-content">
      <div class="toast-title">${escapeHtml(title)}</div>
      <div class="toast-message">${escapeHtml(message)}</div>
    </div>
    <button type="button" class="toast-close" aria-label="Cerrar">&times;</button>
  `;

  const timer = setTimeout(() => toast.remove(), 7000);
  toast.addEventListener('click', (e) => {
    if (e.target.closest('.toast-close')) {
      clearTimeout(timer);
      toast.remove();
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
