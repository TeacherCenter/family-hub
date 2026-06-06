import { NAV_ITEMS } from './constants.js';

const DEFAULT_NAV_ORDER = NAV_ITEMS.map(item => item.view);

function sanitizeOrder(order) {
  const validSet = new Set(DEFAULT_NAV_ORDER);
  const next = [];
  const raw = Array.isArray(order) ? order : [];

  for (const item of raw) {
    if (!validSet.has(item)) continue;
    if (next.includes(item)) continue;
    next.push(item);
  }

  for (const view of DEFAULT_NAV_ORDER) {
    if (!next.includes(view)) next.push(view);
  }

  return next;
}

function sanitizeIconLibrary(library) {
  const raw = Array.isArray(library) ? library : [];
  const out = [];

  for (const icon of raw) {
    if (!icon || typeof icon !== 'object') continue;
    if (typeof icon.id !== 'string' || !icon.id) continue;
    if (typeof icon.dataUrl !== 'string' || !icon.dataUrl.startsWith('data:image/')) continue;
    out.push({
      id: icon.id,
      name: String(icon.name || 'Custom icon').slice(0, 40),
      dataUrl: icon.dataUrl,
      createdAt: Number(icon.createdAt) || Date.now(),
    });
  }

  return out.slice(-80);
}

function sanitizeIconMap(iconMap, library) {
  const raw = iconMap && typeof iconMap === 'object' ? iconMap : {};
  const views = new Set(DEFAULT_NAV_ORDER);
  const libraryIds = new Set(library.map(icon => icon.id));
  const next = {};

  for (const [view, value] of Object.entries(raw)) {
    if (!views.has(view)) continue;
    if (!value || typeof value !== 'object') continue;

    if (value.type === 'emoji' && typeof value.value === 'string' && value.value.trim()) {
      next[view] = { type: 'emoji', value: value.value.trim().slice(0, 4) };
      continue;
    }

    if (value.type === 'custom' && typeof value.value === 'string' && libraryIds.has(value.value)) {
      next[view] = { type: 'custom', value: value.value };
    }
  }

  return next;
}

export function getDefaultNavOrder() {
  return [...DEFAULT_NAV_ORDER];
}

export function normalizeDashboardSettings(state) {
  if (!state || typeof state !== 'object') return;
  const library = sanitizeIconLibrary(state.dashboardIconLibrary);
  const iconMap = sanitizeIconMap(state.dashboardIconMap, library);

  state.dashboardNavOrder = sanitizeOrder(state.dashboardNavOrder);
  state.dashboardIconLibrary = library;
  state.dashboardIconMap = iconMap;
}

export function getOrderedNavItems(state) {
  const order = sanitizeOrder(state?.dashboardNavOrder);
  const byView = new Map(NAV_ITEMS.map(item => [item.view, item]));
  return order.map(view => byView.get(view)).filter(Boolean);
}

export function getNavIconDisplay(state, view, fallbackEmoji) {
  const iconMap = state?.dashboardIconMap || {};
  const library = Array.isArray(state?.dashboardIconLibrary) ? state.dashboardIconLibrary : [];
  const mapped = iconMap?.[view];

  if (mapped?.type === 'custom') {
    const icon = library.find(entry => entry.id === mapped.value);
    if (icon?.dataUrl) return { type: 'custom', value: icon.dataUrl };
  }

  if (mapped?.type === 'emoji' && typeof mapped.value === 'string' && mapped.value.trim()) {
    return { type: 'emoji', value: mapped.value.trim() };
  }

  return { type: 'emoji', value: fallbackEmoji };
}
