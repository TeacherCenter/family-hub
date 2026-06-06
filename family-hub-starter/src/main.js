import './styles.css';
import { initialState } from './state/initialState.js';
import { saveState, loadState, getSyncStatus, getLastSyncTime } from './state/persistence.js';
import { initializeFirebaseSession } from './firebase.js';
import { getSetupState } from './state/setup.js';
import {
  NAV_ITEMS, GROCERY_PALETTE, ALL_DAYS,
  todayStr, fmtShort, fmtLong, todayDayShort, isDueToday, isCompletedToday, dayLabel, dayPickerHtml
} from './utils/constants.js';
import { scheduleNotifs, requestNotifPermission } from './utils/notificationScheduler.js';
import { initializeCloudMessaging } from './utils/cloudMessaging.js';
import { startParentAlerts } from './utils/parentAlerts.js';
import { initDebugModeFromUrl } from './utils/debugAudit.js';
import { renderHome } from './views/homeView.js';
import { renderSetup } from './views/setupView.js';
import { renderTasks } from './views/tasksView.js';
import { renderMeals } from './views/mealsView.js';
import { renderGroceries } from './views/groceriesView.js';
import { renderCalendar } from './views/calendarView.js';
import { renderLists } from './views/listsView.js';
import { renderBudget } from './views/budgetView.js';
import { renderNotifications } from './views/notificationsView.js';
import { renderChores } from './views/choresView.js';
import { renderRewards } from './views/rewardsView.js';
import { renderRoutines } from './views/routinesView.js';
import { renderProfiles } from './views/profilesView.js';
import { setupNav } from './handlers/handlersNav.js';
import { setupTasks } from './handlers/handlersTasks.js';
import { setupMeals } from './handlers/handlersMeals.js';
import { setupGroceries } from './handlers/handlersGroceries.js';
import { setupLists } from './handlers/handlersLists.js';
import { setupCalendar } from './handlers/handlersCalendar.js';
import { setupBudget } from './handlers/handlersBudget.js';
import { setupBills } from './handlers/handlersBills.js';
import { setupNotifications } from './handlers/handlersNotifications.js';
import { setupProfiles } from './handlers/handlersProfiles.js';
import { setupChores } from './handlers/handlersChores.js';
import { setupRewards } from './handlers/handlersRewards.js';
import { setupRoutines } from './handlers/handlersRoutines.js';
import { setupOnboarding } from './handlers/handlersSetup.js';

export const state = { ...initialState };

function renderConflictBanner() {
  const conflicts = Array.isArray(state.syncConflicts) ? state.syncConflicts : [];
  if (!conflicts.length) return '';

  const latest = conflicts[0];
  const fieldLabel = `${latest.collection} #${latest.itemId} · ${latest.field}`;
  return `
    <div class="sync-banner" role="status" aria-live="polite">
      <div class="sync-banner-copy">
        <strong>Sync conflict detected</strong>
        <span>Review ${conflicts.length} conflict${conflicts.length === 1 ? '' : 's'} (${fieldLabel}).</span>
      </div>
      <div class="sync-banner-actions">
        <button class="icon-btn" type="button" data-review-conflicts="true">Review</button>
        <button class="icon-btn" type="button" data-dismiss-conflict="${latest.id}">Dismiss latest</button>
      </div>
    </div>`;
}

function renderSyncStatusStrip() {
  const sync = getSyncStatus();
  const online = navigator.onLine;
  const lastSync = getLastSyncTime();

  const statusLabel = !online
    ? 'Offline'
    : sync === 'syncing'
      ? 'Syncing'
      : sync === 'error'
        ? 'Sync issue'
        : 'Synced';

  const detail = !lastSync
    ? 'No cloud sync yet'
    : `Last sync ${lastSync.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;

  return `
    <div class="sync-status-strip ${online ? 'online' : 'offline'} ${sync === 'error' ? 'error' : ''}" role="status" aria-live="polite">
      <span class="sync-status-dot"></span>
      <span class="sync-status-label">${statusLabel}</span>
      <span class="sync-status-detail">${detail}</span>
    </div>`;
}

// ── helpers ───────────────────────────────────────────────────────────────────

// ── assign recipe helper ──────────────────────────────────────────────────────

function assignRecipeToDay(recipeId, dayIdx) {
  const recipe = state.recipes.find(r => r.id === recipeId);
  if (!recipe || dayIdx < 0 || dayIdx >= state.meals.length) return;
  state.meals[dayIdx].meal = recipe.name;
  if (recipe.ingredients.length > 0) {
    const catName = `${recipe.emoji} ${recipe.name}`;
    let cat = state.groceries.find(c => c.category === catName);
    if (!cat) {
      cat = { category: catName, items: [] };
      state.groceries.push(cat);
    }
    recipe.ingredients.forEach(ing => {
      if (!cat.items.some(i => i.text === ing)) cat.items.push({ text: ing, checked: false });
    });
  }
  state.selectedRecipeId = null;
  render();
}

// ── render + bind ─────────────────────────────────────────────────────────────

function render() {
  saveState(state);
  scheduleNotifs(state);
  const app = document.querySelector('#app');
  switch (state.view) {
    case 'tasks':     app.innerHTML = renderTasks();     break;
    case 'meals':     app.innerHTML = renderMeals();     break;
    case 'groceries': app.innerHTML = renderGroceries(); break;
    case 'calendar':  app.innerHTML = renderCalendar();  break;
    case 'lists':     app.innerHTML = renderLists();      break;
    case 'budget':    app.innerHTML = renderBudget();        break;
    case 'notifications': app.innerHTML = renderNotifications(); break;
    case 'profiles':  app.innerHTML = renderProfiles();     break;
    case 'chores':    app.innerHTML = renderChores();     break;
    case 'rewards':   app.innerHTML = renderRewards();    break;
    case 'routines':  app.innerHTML = renderRoutines();   break;
    default:          app.innerHTML = renderHome();
  }

  const page = app.querySelector('.page');
  if (page) {
    const banner = renderConflictBanner();
    if (banner) page.insertAdjacentHTML('afterbegin', banner);
  }

  bind();
}

function bind() {
  setupNav(state, render);
  setupTasks(state, render);
  setupMeals(state, render, assignRecipeToDay);
  setupGroceries(state, render);
  setupLists(state, render);
  setupCalendar(state, render);
  setupBudget(state, render);
  setupBills(state, render);
  setupNotifications(state, render);
  setupProfiles(state, render);
  setupChores(state, render);
  setupRewards(state, render);
  setupRoutines(state, render);
}

async function bootApp() {
  await initializeFirebaseSession();
  await loadState(state);
  render();
  startParentAlerts(state, render);
  await requestNotifPermission(state);
  await initializeCloudMessaging();
}

function renderSetupScreen() {
  const app = document.querySelector('#app');
  app.innerHTML = renderSetup(getSetupState());
  setupOnboarding(() => {
    bootApp().catch(() => render());
  });
}

// ── boot ──────────────────────────────────────────────────────────────────────

if (!getSetupState().complete) {
  initDebugModeFromUrl();
  renderSetupScreen();
} else {
  initDebugModeFromUrl();
  render(); // render immediately with default state
  bootApp().catch(() => render());
}

window.addEventListener('online', () => render());
window.addEventListener('offline', () => render());
