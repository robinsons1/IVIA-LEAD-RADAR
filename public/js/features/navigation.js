import { state } from '../state/store.js';
import { els } from '../utils/dom.js';

const VIEW_META = {
  leads: {
    title: 'Prospectos y Seguimiento',
    subtitle: 'Filtra oportunidades, actualiza estados CRM y contacta por WhatsApp en 1 clic.'
  },
  search: {
    title: 'Buscar nuevos clientes',
    subtitle: 'Encuentra negocios en Google Maps y detecta oportunidades comerciales automáticamente.'
  },
  templates: {
    title: 'Mis mensajes personalizados',
    subtitle: 'Crea tus propios guiones de WhatsApp o correo y úsalos en 1 clic dentro de cada prospecto.'
  },
  help: {
    title: 'Guía comercial IVIA',
    subtitle: 'Planes oficiales, precios, garantía cero anticipos y respuestas rápidas de ivia.ingversia.com.'
  },
  admin: {
    title: 'Equipo y actividad',
    subtitle: 'Crea perfiles para el equipo de Ingversia y revisa quién realizó cada cambio.'
  }
};

let onViewChangedHandler = null;

export function closeSidebar() {
  els.sidebar?.classList.remove('open');
  els.sidebarBackdrop?.classList.add('hidden');
}

export function openSidebar() {
  els.sidebar?.classList.add('open');
  els.sidebarBackdrop?.classList.remove('hidden');
}

export async function switchView(viewName) {
  let target = viewName;
  if (target === 'search' && !state.userLimits?.canScrape) target = 'leads';
  if (target === 'templates' && !state.userLimits?.canEdit) target = 'leads';
  if (target === 'admin' && !state.userLimits?.isAdmin) target = 'leads';

  const views = {
    leads: els.viewLeads,
    search: els.viewSearch,
    templates: els.viewTemplates,
    help: els.viewHelp,
    admin: els.viewAdmin
  };
  const navs = {
    leads: els.navLeads,
    search: els.navSearch,
    templates: els.navTemplates,
    help: els.navHelp,
    admin: els.navAdmin
  };
  const mobileNavs = {
    leads: els.mobileNavLeads,
    search: els.mobileNavSearch,
    templates: els.mobileNavTemplates,
    help: els.mobileNavHelp,
    admin: els.mobileNavAdmin
  };

  for (const [key, section] of Object.entries(views)) {
    section?.classList.toggle('hidden', key !== target);
  }
  for (const [key, btn] of Object.entries(navs)) {
    btn?.classList.toggle('active', key === target);
  }
  for (const [key, btn] of Object.entries(mobileNavs)) {
    btn?.classList.toggle('active', key === target);
  }

  const meta = VIEW_META[target] || VIEW_META.leads;
  if (els.viewTitle) els.viewTitle.textContent = meta.title;
  if (els.viewSubtitle) els.viewSubtitle.textContent = meta.subtitle;

  closeSidebar();
  if (window.innerWidth <= 768) {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  if (onViewChangedHandler) {
    await onViewChangedHandler(target);
  }
}

export function initNavigation({ onViewChange } = {}) {
  onViewChangedHandler = typeof onViewChange === 'function' ? onViewChange : null;

  els.navLeads?.addEventListener('click', () => switchView('leads'));
  els.navSearch?.addEventListener('click', () => switchView('search'));
  els.navTemplates?.addEventListener('click', () => switchView('templates'));
  els.navHelp?.addEventListener('click', () => switchView('help'));
  els.navAdmin?.addEventListener('click', () => switchView('admin'));
  document.querySelectorAll('[data-mobile-view]').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.dataset.mobileView));
  });
  els.btnMobileMenu?.addEventListener('click', openSidebar);
  els.sidebarBackdrop?.addEventListener('click', closeSidebar);
}
