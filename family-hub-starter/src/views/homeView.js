import { state } from '../main.js';
import { todayStr, fmtLong, NAV_ITEMS, escapeHtml, isDueToday, isCompletedToday } from '../utils/constants.js';
import { getFamilyId, canSwitchFamilyCode } from '../firebase.js';
import { getFamilyName } from '../state/setup.js';
import { getOrderedNavItems, getNavIconDisplay } from '../utils/dashboardCustomization.js';

export function renderHome() {
  const familyName = getFamilyName() || 'Family Hub';
  const familyCode = getFamilyId() || 'my-family';
  const allowSwitch = canSwitchFamilyCode();
  const today = todayStr();
  const todayDate = new Date(today + 'T00:00:00');
  const in7 = new Date(); in7.setDate(in7.getDate() + 7);
  const in7str = in7.toISOString().slice(0, 10);

  // Upcoming events — today + next 7 days, sorted by date+time
  const upcomingEvents = state.events
    .filter(e => e.date >= today && e.date <= in7str)
    .sort((a, b) => a.date.localeCompare(b.date) || (a.time || '').localeCompare(b.time || ''));

  // Upcoming bills — unpaid, due within 14 days
  const in14 = new Date(); in14.setDate(in14.getDate() + 14);
  const in14str = in14.toISOString().slice(0, 10);
  const upcomingBills = state.bills
    .filter(b => !b.paid && b.dueDate >= today && b.dueDate <= in14str)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));

  const unread = state.notifications.filter(n => !n.read).length;
  const dayName = new Date().toLocaleDateString(undefined, { weekday: 'short' });
  const todayMeal = (state.meals || []).find(m => m.day === dayName)?.meal || '';

  const priorityTodos = [
    ...state.tasks.filter(t => !t.done).map(t => ({
      id: `task-${t.id}`,
      icon: t.emoji || '📌',
      label: t.title,
      meta: t.person || 'Family',
      score: t.reminder ? 3 : 2,
    })),
    ...state.chores.filter(c => isDueToday(c) && !isCompletedToday(c)).map(c => ({
      id: `chore-${c.id}`,
      icon: c.emoji || '🧹',
      label: c.title,
      meta: c.assignedTo || 'Unassigned',
      score: 4,
    })),
    ...state.routines.filter(r => isDueToday(r) && !isCompletedToday(r)).map(r => ({
      id: `routine-${r.id}`,
      icon: r.emoji || '🔁',
      label: r.title,
      meta: r.assignedTo || 'Everyone',
      score: 5,
    })),
  ]
    .sort((a, b) => b.score - a.score || a.label.localeCompare(b.label))
    .slice(0, 5);

  const dueChores = state.chores.filter(c => isDueToday(c) && !isCompletedToday(c)).length;
  const dueRoutines = state.routines.filter(r => isDueToday(r) && !isCompletedToday(r)).length;
  const openTasks = state.tasks.filter(t => !t.done).length;
  const orderedNav = getOrderedNavItems(state);

  return `
    <div class="page home-page">
      <header class="app-header">
        <button class="bell-btn" type="button" data-nav="notifications" aria-label="Notifications">
          🔔
          ${unread > 0 ? `<span class="notif-badge">${unread}</span>` : ''}
        </button>
        ${allowSwitch
          ? `<button class="family-name-btn" type="button" title="Switch family code"><span class="family-name-main">${escapeHtml(familyName)}</span><span class="family-name-sub">${escapeHtml(familyCode)} <span class="chevron">⌄</span></span></button>`
          : `<div class="family-name-btn" aria-label="Household name"><span class="family-name-main">${escapeHtml(familyName)}</span><span class="family-name-sub">${escapeHtml(familyCode)}</span></div>`}
        <div class="home-header-actions">
          <button class="account-btn" type="button" id="open-dashboard-customize" aria-label="Customize dashboard">⚙️</button>
          <button class="account-btn" type="button" data-nav="profiles" aria-label="Account">👤</button>
        </div>
      </header>

      <nav class="nav-grid" aria-label="Navigation">
        ${orderedNav.map(n => {
          const icon = getNavIconDisplay(state, n.view, n.icon);
          return `
          <button class="nav-item" type="button" data-nav="${n.view}">
            <div class="nav-circle ${n.cls}">
              ${icon.type === 'custom'
                ? `<img class="nav-custom-icon" src="${icon.value}" alt="${escapeHtml(n.label)} icon">`
                : `<span>${escapeHtml(icon.value)}</span>`}
            </div>
            <span class="nav-label">${n.label}</span>
          </button>`;
        }).join('')}
      </nav>

      <div class="insights-grid">
        <div class="today-card insight-card">
          <h2 class="insight-title">🍽️ Today's Dinner</h2>
          ${todayMeal
            ? `<p class="insight-main">${escapeHtml(todayMeal)}</p>`
            : '<p class="insight-sub">No dinner set yet. Add one in Meals.</p>'}
        </div>
        <div class="today-card insight-card">
          <h2 class="insight-title">⚡ Priority To-Dos</h2>
          ${priorityTodos.length
            ? `<ul class="insight-list">${priorityTodos.map(todo => `<li><span>${todo.icon} ${escapeHtml(todo.label)}</span><small>${escapeHtml(todo.meta)}</small></li>`).join('')}</ul>`
            : '<p class="insight-sub">All clear right now.</p>'}
        </div>
        <div class="today-card insight-card">
          <h2 class="insight-title">📊 At A Glance</h2>
          <ul class="insight-list compact">
            <li><span>Open tasks</span><strong>${openTasks}</strong></li>
            <li><span>Chores due today</span><strong>${dueChores}</strong></li>
            <li><span>Routines due today</span><strong>${dueRoutines}</strong></li>
            <li><span>Unread alerts</span><strong>${unread}</strong></li>
          </ul>
        </div>
      </div>

      <div class="today-card">
        <h2 class="today-date">${fmtLong(new Date())}</h2>
        ${upcomingEvents.length === 0
          ? '<p class="no-events">No upcoming events this week 😌</p>'
          : `<ul class="event-list">
              ${upcomingEvents.map(e => {
                const isToday = e.date === today;
                const dateLabel = isToday ? 'Today' : new Date(e.date + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
                return `
                <li class="event-row">
                  <span class="event-dot"></span>
                  <span class="event-time">${dateLabel}${e.time && e.time !== 'Anytime' ? ' · ' + e.time : ''}</span>
                  <span class="event-title">${escapeHtml(e.title)}</span>
                  <span class="event-person">${e.person || ''}</span>
                </li>`;
              }).join('')}
            </ul>`}
      </div>

      ${upcomingBills.length > 0 ? `
      <div class="today-card bills-card">
        <h2 class="insight-title">💳 Upcoming Bills</h2>
        <ul class="event-list">
          ${upcomingBills.map(b => {
            const daysUntil = Math.ceil((new Date(b.dueDate + 'T00:00:00') - todayDate) / 86400000);
            const overdue  = daysUntil < 0;
            const label    = overdue ? `${Math.abs(daysUntil)}d overdue` : daysUntil === 0 ? 'Due today' : `Due in ${daysUntil}d`;
            const color    = overdue ? '#e05c5c' : daysUntil <= 3 ? '#e07830' : 'var(--muted)';
            return `
            <li class="event-row">
              <span style="font-size:1.1rem">${b.emoji || '📄'}</span>
              <span class="event-title">${escapeHtml(b.name)}</span>
              <span style="margin-left:auto;font-weight:800;font-size:0.85rem;color:${color}">${label}</span>
              <span style="font-weight:800;font-size:0.92rem">$${Number(b.amount).toFixed(2)}</span>
            </li>`;
          }).join('')}
        </ul>
      </div>` : ''}

      <dialog class="event-dialog" id="dashboard-customize-dialog">
        <form class="dialog-card dashboard-customize-card" id="dashboard-customize-form" method="dialog">
          <button class="close-btn" type="button" id="dashboard-customize-close">×</button>
          <p class="eyebrow">Customize Dashboard</p>

          <section class="dashboard-customize-section">
            <h3>Category order</h3>
            <div class="dashboard-order-list">
              ${orderedNav.map(item => {
                const icon = getNavIconDisplay(state, item.view, item.icon);
                const iconHtml = icon.type === 'custom'
                  ? `<img class="dashboard-order-icon" src="${icon.value}" alt="${escapeHtml(item.label)} icon">`
                  : `<span class="dashboard-order-icon">${escapeHtml(icon.value)}</span>`;
                return `
                  <div class="dashboard-order-row" data-nav-draggable="${item.view}" draggable="true">
                    <div class="dashboard-order-main">${iconHtml}<span>${item.label}</span></div>
                    <div class="dashboard-order-actions">
                      <button class="icon-btn" type="button" data-nav-move="${item.view}" data-nav-dir="up">↑</button>
                      <button class="icon-btn" type="button" data-nav-move="${item.view}" data-nav-dir="down">↓</button>
                    </div>
                  </div>`;
              }).join('')}
            </div>
          </section>

          <section class="dashboard-customize-section">
            <h3>Category icon</h3>
            <label>Choose category
              <select name="navView" id="dashboard-nav-view">
                ${orderedNav.map(item => `<option value="${item.view}">${item.label}</option>`).join('')}
              </select>
            </label>
            <label>Set emoji icon
              <input name="iconEmoji" id="dashboard-icon-emoji" maxlength="4" placeholder="✅">
            </label>
            <label>Or pick uploaded icon
              <select name="libraryIcon" id="dashboard-library-icon-select">
                <option value="">Use emoji/default</option>
                ${state.dashboardIconLibrary.map(icon => `<option value="${icon.id}">${escapeHtml(icon.name)}</option>`).join('')}
              </select>
            </label>
            <div class="dashboard-customize-actions">
              <button class="icon-btn" type="button" id="dashboard-apply-icon">Apply icon</button>
              <button class="icon-btn" type="button" id="dashboard-reset-icon">Reset category icon</button>
            </div>
          </section>

          <section class="dashboard-customize-section">
            <h3>Uploaded icon library</h3>
            <label>Icon name
              <input name="libraryName" id="dashboard-library-name" maxlength="40" placeholder="My soccer ball">
            </label>
            <label>Upload image
              <input type="file" id="dashboard-library-file" accept="image/*">
            </label>
            <div class="dashboard-customize-actions">
              <button class="icon-btn" type="button" id="dashboard-upload-icon">Add to library</button>
            </div>
            <div class="dashboard-library-grid">
              ${state.dashboardIconLibrary.length
                ? state.dashboardIconLibrary.map(icon => `
                  <div class="dashboard-library-item">
                    <img src="${icon.dataUrl}" alt="${escapeHtml(icon.name)}">
                    <span>${escapeHtml(icon.name)}</span>
                    <button class="del-sm" type="button" data-dashboard-delete-icon="${icon.id}">×</button>
                  </div>`).join('')
                : '<p class="insight-sub">No uploaded icons yet.</p>'}
            </div>
          </section>
        </form>
      </dialog>
    </div>`;
}
