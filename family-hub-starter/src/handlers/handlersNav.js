// Navigation and common handlers
import { getFamilyId, setFamilyId, canSwitchFamilyCode } from '../firebase.js';
import { dismissSyncConflict } from '../state/persistence.js';
import { getDefaultNavOrder, getOrderedNavItems, normalizeDashboardSettings } from '../utils/dashboardCustomization.js';
import { readAndResizeIconFile } from '../utils/iconLibrary.js';

function ensureDashboardState(state) {
  normalizeDashboardSettings(state);
  if (!Array.isArray(state.dashboardNavOrder) || !state.dashboardNavOrder.length) {
    state.dashboardNavOrder = getDefaultNavOrder();
  }
  if (!Array.isArray(state.dashboardIconLibrary)) state.dashboardIconLibrary = [];
  if (!state.dashboardIconMap || typeof state.dashboardIconMap !== 'object') state.dashboardIconMap = {};
}

function moveNavItem(state, view, direction) {
  ensureDashboardState(state);
  const order = [...state.dashboardNavOrder];
  const currentIndex = order.indexOf(view);
  if (currentIndex < 0) return false;
  const nextIndex = direction === 'up' ? currentIndex - 1 : currentIndex + 1;
  if (nextIndex < 0 || nextIndex >= order.length) return false;
  const [item] = order.splice(currentIndex, 1);
  order.splice(nextIndex, 0, item);
  state.dashboardNavOrder = order;
  return true;
}

function moveNavItemBefore(state, draggedView, targetView) {
  ensureDashboardState(state);
  if (!draggedView || !targetView || draggedView === targetView) return false;

  const order = [...state.dashboardNavOrder];
  const from = order.indexOf(draggedView);
  const to = order.indexOf(targetView);
  if (from < 0 || to < 0) return false;

  const [item] = order.splice(from, 1);
  const insertAt = order.indexOf(targetView);
  order.splice(insertAt, 0, item);
  state.dashboardNavOrder = order;
  return true;
}

function removeLibraryIcon(state, iconId) {
  ensureDashboardState(state);
  state.dashboardIconLibrary = state.dashboardIconLibrary.filter(icon => icon.id !== iconId);
  for (const [view, mapping] of Object.entries(state.dashboardIconMap)) {
    if (mapping?.type === 'custom' && mapping.value === iconId) {
      delete state.dashboardIconMap[view];
    }
  }
}

export function setupNav(state, render) {
  ensureDashboardState(state);

  const customizeDialog = document.querySelector('#dashboard-customize-dialog');
  document.querySelector('#open-dashboard-customize')?.addEventListener('click', () => {
    customizeDialog?.showModal();
  });
  document.querySelector('#dashboard-customize-close')?.addEventListener('click', () => {
    customizeDialog?.close();
  });

  document.querySelector('#dashboard-apply-icon')?.addEventListener('click', () => {
    const view = document.querySelector('#dashboard-nav-view')?.value;
    if (!view) return;

    const libraryIconId = document.querySelector('#dashboard-library-icon-select')?.value || '';
    const emojiValue = (document.querySelector('#dashboard-icon-emoji')?.value || '').trim();

    if (libraryIconId) {
      state.dashboardIconMap[view] = { type: 'custom', value: libraryIconId };
      render();
      document.querySelector('#dashboard-customize-dialog')?.showModal();
      return;
    }

    if (emojiValue) {
      state.dashboardIconMap[view] = { type: 'emoji', value: emojiValue.slice(0, 4) };
      render();
      document.querySelector('#dashboard-customize-dialog')?.showModal();
      return;
    }

    delete state.dashboardIconMap[view];
    render();
    document.querySelector('#dashboard-customize-dialog')?.showModal();
  });

  document.querySelector('#dashboard-reset-icon')?.addEventListener('click', () => {
    const view = document.querySelector('#dashboard-nav-view')?.value;
    if (!view) return;
    delete state.dashboardIconMap[view];
    render();
    document.querySelector('#dashboard-customize-dialog')?.showModal();
  });

  document.querySelector('#dashboard-upload-icon')?.addEventListener('click', async () => {
    const fileInput = document.querySelector('#dashboard-library-file');
    const nameInput = document.querySelector('#dashboard-library-name');
    const file = fileInput?.files?.[0];

    if (!file) {
      window.alert('Choose an image file first.');
      return;
    }

    try {
      const resized = await readAndResizeIconFile(file, { maxSide: 96, maxBytes: 180000 });
      const rawName = String(nameInput?.value || '').trim();
      const fallbackName = file.name.replace(/\.[^.]+$/, '').slice(0, 40);
      const iconName = (rawName || fallbackName || 'Custom icon').slice(0, 40);

      state.dashboardIconLibrary.push({
        id: `icon-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        name: iconName,
        dataUrl: resized.dataUrl,
        createdAt: Date.now(),
      });

      if (state.dashboardIconLibrary.length > 80) {
        state.dashboardIconLibrary = state.dashboardIconLibrary.slice(-80);
      }

      if (nameInput) nameInput.value = '';
      if (fileInput) fileInput.value = '';
      render();
      document.querySelector('#dashboard-customize-dialog')?.showModal();
    } catch (err) {
      window.alert(err.message || 'Could not process this image.');
    }
  });

  let draggedNavView = null;
  document.querySelectorAll('[data-nav-draggable]').forEach((row) => {
    row.addEventListener('dragstart', (evt) => {
      draggedNavView = row.dataset.navDraggable;
      row.classList.add('is-dragging');
      if (evt.dataTransfer) evt.dataTransfer.effectAllowed = 'move';
    });

    row.addEventListener('dragover', (evt) => {
      evt.preventDefault();
      if (draggedNavView && row.dataset.navDraggable !== draggedNavView) {
        row.classList.add('is-drag-over');
      }
    });

    row.addEventListener('dragleave', () => {
      row.classList.remove('is-drag-over');
    });

    row.addEventListener('drop', (evt) => {
      evt.preventDefault();
      const targetView = row.dataset.navDraggable;
      const changed = moveNavItemBefore(state, draggedNavView, targetView);
      draggedNavView = null;
      if (changed) {
        render();
        document.querySelector('#dashboard-customize-dialog')?.showModal();
      }
    });

    row.addEventListener('dragend', () => {
      draggedNavView = null;
      document.querySelectorAll('[data-nav-draggable]').forEach(el => {
        el.classList.remove('is-dragging', 'is-drag-over');
      });
    });
  });

  // Unified click delegation for navigation
  const pageEl = document.querySelector('.page');
  if (pageEl) {
    pageEl.addEventListener('click', (e) => {
      if (canSwitchFamilyCode() && e.target.closest('.family-name-btn')) {
        const current = getFamilyId() || '';
        const input = window.prompt(
          'Enter family code to sync with (letters/numbers, up to 32 chars):',
          current
        );
        if (input == null) return;
        if (!setFamilyId(input)) {
          window.alert('Please use letters/numbers only.');
          return;
        }
        window.location.reload();
        return;
      }

      // Navigation buttons (data-nav)
      if (e.target.closest('[data-nav]')) {
        const btn = e.target.closest('[data-nav]');
        state.view = btn.dataset.nav;
        render();
        return;
      }

      if (e.target.closest('[data-review-conflicts]')) {
        state.view = 'notifications';
        render();
        return;
      }

      if (e.target.closest('[data-dismiss-conflict]')) {
        const btn = e.target.closest('[data-dismiss-conflict]');
        dismissSyncConflict(state, btn.dataset.dismissConflict);
        render();
        return;
      }

      if (e.target.closest('[data-nav-move]')) {
        const btn = e.target.closest('[data-nav-move]');
        moveNavItem(state, btn.dataset.navMove, btn.dataset.navDir);
        render();
        document.querySelector('#dashboard-customize-dialog')?.showModal();
        return;
      }

      if (e.target.closest('[data-dashboard-delete-icon]')) {
        const btn = e.target.closest('[data-dashboard-delete-icon]');
        removeLibraryIcon(state, btn.dataset.dashboardDeleteIcon);
        render();
        document.querySelector('#dashboard-customize-dialog')?.showModal();
        return;
      }

      // Previous day button
      if (e.target.matches('#prev-day') || e.target.closest('#prev-day')) {
        state.currentDate.setDate(state.currentDate.getDate() - 1);
        render();
        return;
      }

      // Next day button
      if (e.target.matches('#next-day') || e.target.closest('#next-day')) {
        state.currentDate.setDate(state.currentDate.getDate() + 1);
        render();
        return;
      }

      // Today button
      if (e.target.matches('#today-btn') || e.target.closest('#today-btn')) {
        state.currentDate = new Date();
        render();
        return;
      }
    });
  }
}

