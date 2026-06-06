import { state } from '../main.js';
import { todayStr } from '../utils/constants.js';
import { escapeHtml } from '../utils/constants.js';
import { isDebugModeEnabled, getAuditEvents } from '../utils/debugAudit.js';

export function renderNotifications() {
  function previewValue(value) {
    if (value == null || value === '') return 'empty';
    const text = typeof value === 'string' ? value : JSON.stringify(value);
    const clipped = text.length > 64 ? `${text.slice(0, 64)}…` : text;
    return escapeHtml(clipped);
  }

  function timeAgo(iso) {
    const diff = Math.floor((Date.now() - new Date(iso)) / 1000);
    if (diff < 0) {
      const abs = Math.abs(diff);
      if (abs < 3600)  return `Due in ${Math.ceil(abs/60)}m`;
      if (abs < 86400) return `Due in ${Math.ceil(abs/3600)}h`;
      return `Due in ${Math.ceil(abs/86400)}d`;
    }
    if (diff < 60)    return 'Just now';
    if (diff < 3600)  return `${Math.floor(diff/60)}m ago`;
    if (diff < 86400) return `${Math.floor(diff/3600)}h ago`;
    return `${Math.floor(diff/86400)}d ago`;
  }
  const conflicts = Array.isArray(state.syncConflicts) ? state.syncConflicts : [];
  const debugMode = isDebugModeEnabled();
  const auditEvents = debugMode ? getAuditEvents(40) : [];
  const unread = state.notifications.filter(n => !n.read);
  const read   = state.notifications.filter(n =>  n.read);
  return `
    <div class="page">
      <header class="tasks-header">
        <button class="back-btn" type="button" data-nav="home">←</button>
        <h1 class="tasks-date">Notifications</h1>
        <div class="tasks-nav">
          ${unread.length ? `<button class="icon-btn" id="mark-all-read">Mark all read</button>` : ''}
        </div>
      </header>
      ${conflicts.length ? `
        <h3 class="section-label">Sync Conflicts</h3>
        <div class="notif-list">
          ${conflicts.map(c => `
            <div class="notif-card unread sync-conflict-card">
              <div class="notif-body">
                <p class="notif-title">${escapeHtml(c.collection)} #${escapeHtml(c.itemId)} · ${escapeHtml(c.field)}</p>
                <p class="notif-sub"><strong>This device:</strong> ${previewValue(c.localValue)}</p>
                <p class="notif-sub"><strong>Synced value:</strong> ${previewValue(c.remoteValue)}</p>
                <p class="notif-time">Detected ${timeAgo(c.detectedAt)}</p>
              </div>
              <div class="notif-actions sync-conflict-actions">
                <button class="icon-btn" data-conflict-apply="${c.id}" data-conflict-source="local" type="button">Use mine</button>
                <button class="icon-btn" data-conflict-apply="${c.id}" data-conflict-source="remote" type="button">Use synced</button>
                <button class="del-sm" data-conflict-dismiss="${c.id}" type="button">×</button>
              </div>
            </div>`).join('')}
        </div>` : ''}
      ${unread.length === 0 && read.length === 0 ? `
        <div class="notif-empty">🔔 No notifications yet</div>` : ''}
      ${unread.length ? `
        <h3 class="section-label">New</h3>
        <div class="notif-list">
          ${unread.map(n => `
            <div class="notif-card unread">
              <div class="notif-dot"></div>
              <div class="notif-body">
                <p class="notif-title">${n.title}</p>
                <p class="notif-sub">${n.body}</p>
                <p class="notif-time">${timeAgo(n.time)}</p>
              </div>
              <div class="notif-actions">
                <button class="icon-btn" data-read-notif="${n.id}" type="button">✓</button>
                <button class="del-sm" data-del-notif="${n.id}" type="button">×</button>
              </div>
            </div>`).join('')}
        </div>` : ''}
      ${read.length ? `
        <h3 class="section-label" style="margin-top:18px">Earlier</h3>
        <div class="notif-list">
          ${read.map(n => `
            <div class="notif-card">
              <div class="notif-body">
                <p class="notif-title">${n.title}</p>
                <p class="notif-sub">${n.body}</p>
                <p class="notif-time">${timeAgo(n.time)}</p>
              </div>
              <button class="del-sm" data-del-notif="${n.id}" type="button">×</button>
            </div>`).join('')}
        </div>` : ''}
      <button class="add-txn-btn" id="send-parent-alert-btn" type="button" style="margin-top:16px">📣 Send Family Alert</button>
      <button class="add-txn-btn" id="add-notif-btn" type="button" style="margin-top:16px">+ Add Reminder</button>

      ${debugMode ? `
      <h3 class="section-label" style="margin-top:22px">Debug Timeline</h3>
      ${auditEvents.length ? `
      <div class="notif-list">
        ${auditEvents.map(e => `
          <div class="notif-card">
            <div class="notif-body">
              <p class="notif-title">${escapeHtml(e.type)}</p>
              <p class="notif-sub">${escapeHtml(e.clientLabel || 'device')} · ${escapeHtml(e.uid || 'anonymous')}</p>
              <p class="notif-sub">${escapeHtml(JSON.stringify(e.details || {}))}</p>
              <p class="notif-time">${timeAgo(e.at)}</p>
            </div>
          </div>`).join('')}
      </div>` : '<div class="notif-empty" style="padding:20px 0">No debug events yet.</div>'}
      <button class="icon-btn" id="clear-debug-timeline" type="button" style="margin-top:8px">Clear Debug Timeline</button>
      ` : ''}

      <dialog class="event-dialog" id="parent-alert-dialog">
        <form class="dialog-card" id="parent-alert-form">
          <button class="close-btn" type="button" id="parent-alert-close">×</button>
          <p class="eyebrow">Parent Alert</p>
          <label>Title <input required name="title" maxlength="80" placeholder="Dinner in 15 minutes"></label>
          <label>Message <input name="body" maxlength="240" placeholder="Please wash hands and come to the table."></label>
          <button class="primary-btn full" type="submit">Send to Family Devices</button>
        </form>
      </dialog>

      <dialog class="event-dialog" id="notif-dialog">
        <form class="dialog-card" id="notif-form">
          <button class="close-btn" type="button" id="notif-close">×</button>
          <p class="eyebrow">New Reminder</p>
          <label>Title   <input required name="title" placeholder="Soccer practice"></label>
          <label>Message <input name="body" placeholder="Don\'t forget cleats!"></label>
          <label>When    <input name="time" type="datetime-local"></label>
          <button class="primary-btn full" type="submit">Save Reminder</button>
        </form>
      </dialog>
    </div>`;
}
