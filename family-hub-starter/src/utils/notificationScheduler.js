/**
 * Notification Scheduling Utility
 * Handles browser notification scheduling for calendar events, tasks, routines, and bills
 */

import { TIME_ICONS, TIME_LABELS, isDueToday, isCompletedToday, dayLabel } from './constants.js';

const scheduledNotifIds = [];
const RECENT_FIRE_WINDOW_MS = 1000 * 60 * 30;
const SENT_CACHE_KEY = 'family-hub-reminder-sent-cache';

function readSentCache() {
  try {
    const raw = localStorage.getItem(SENT_CACHE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeSentCache(cache) {
  localStorage.setItem(SENT_CACHE_KEY, JSON.stringify(cache));
}

function parseTimeTo24h(value) {
  if (!value) return null;
  const text = String(value).trim();
  if (!text) return null;

  // HTML time input format HH:MM
  const simple = text.match(/^(\d{1,2}):(\d{2})$/);
  if (simple) {
    const h = Number(simple[1]);
    const m = Number(simple[2]);
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) return { h, m };
  }

  // 12-hour format, e.g. 3:30 PM
  const meridiem = text.match(/^(\d{1,2})(?::(\d{2}))?\s*([AP]M)$/i);
  if (meridiem) {
    let h = Number(meridiem[1]);
    const m = Number(meridiem[2] || '0');
    const ap = meridiem[3].toUpperCase();
    if (ap === 'PM' && h !== 12) h += 12;
    if (ap === 'AM' && h === 12) h = 0;
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) return { h, m };
  }

  return null;
}

function fireNowIfRecentlyMissed(key, fireAtMs, nowMs, title, body) {
  if (fireAtMs > nowMs) return false;
  if (nowMs - fireAtMs > RECENT_FIRE_WINDOW_MS) return false;

  const cache = readSentCache();
  if (cache[key]) return false;
  cache[key] = nowMs;
  writeSentCache(cache);
  new Notification(title, { body, icon: '/icons/icon-192.png' });
  return true;
}

/**
 * Clears all scheduled notifications
 */
export function clearScheduledNotifs() {
  while (scheduledNotifIds.length) clearTimeout(scheduledNotifIds.pop());
}

/**
 * Schedules notifications for all relevant items
 * @param {Object} state - Application state
 */
export function scheduleNotifs(state) {
  if (Notification.permission !== 'granted') return;
  clearScheduledNotifs();
  const now = new Date();
  const nowMs = now.getTime();
  const todayStr2 = now.toISOString().slice(0, 10);

  function getTaskPersonLabel(task) {
    if (task.personId != null) {
      const profile = state.profiles.find(p => p.id === Number(task.personId));
      if (profile) return profile.name;
    }
    return task.person || 'Family';
  }

  function getEventPersonLabel(event) {
    if (event.personId != null) {
      const profile = state.profiles.find(p => p.id === Number(event.personId));
      if (profile) return profile.name;
    }
    return event.person || 'Family';
  }

  function getRoutineAssigneeLabel(routine) {
    if (routine.assignedToId != null) {
      const profile = state.profiles.find(p => p.id === Number(routine.assignedToId));
      if (profile) return profile.name;
    }
    if (routine.assignedTo && routine.assignedTo !== 'Everyone') {
      const legacyProfile = state.profiles.find(p => p.name === routine.assignedTo);
      if (legacyProfile) return legacyProfile.name;
    }
    return 'Everyone';
  }

  // Calendar events — fire 5 min before their time
  state.events
    .filter(e => e.date === todayStr2 && e.time && e.time !== 'Anytime')
    .forEach(e => {
      const parsed = parseTimeTo24h(e.time);
      if (!parsed) return;
      const { h, m } = parsed;
      const fireAt = new Date(now);
      fireAt.setHours(h, m - 5, 0, 0);
      const fireAtMs = fireAt.getTime();
      const ms = fireAtMs - nowMs;
      if (ms > 0) {
        scheduledNotifIds.push(setTimeout(() => {
          new Notification('📅 Upcoming: ' + e.title, {
            body: `${e.time}${getEventPersonLabel(e) ? ' · ' + getEventPersonLabel(e) : ''}`,
            icon: '/icons/icon-192.png',
          });
        }, ms));
      } else {
        fireNowIfRecentlyMissed(
          `event-${e.id}-${todayStr2}`,
          fireAtMs,
          nowMs,
          '📅 Upcoming: ' + e.title,
          `${e.time}${getEventPersonLabel(e) ? ' · ' + getEventPersonLabel(e) : ''}`,
        );
      }
    });

  // helper: schedule a single exact-time notification
  function scheduleAt(hhmm, title, body) {
    const parsed = parseTimeTo24h(hhmm);
    if (!parsed) return;
    const { h, m } = parsed;
    const fireAt = new Date(now);
    fireAt.setHours(h, m, 0, 0);
    const fireAtMs = fireAt.getTime();
    const ms = fireAtMs - nowMs;
    if (ms > 0) {
      scheduledNotifIds.push(setTimeout(() =>
        new Notification(title, { body, icon: '/icons/icon-192.png' }), ms));
      return;
    }

    fireNowIfRecentlyMissed(
      `adhoc-${title}-${todayStr2}-${hhmm}`,
      fireAtMs,
      nowMs,
      title,
      body,
    );
  }

  // Tasks & routines with a specific reminderTime — fire individually
  state.tasks
    .filter(t => t.reminder !== false && t.reminderTime && !t.done)
    .forEach(t => scheduleAt(t.reminderTime, t.emoji + ' ' + t.title,
      `${TIME_LABELS[t.timeOfDay] || ''} · ${getTaskPersonLabel(t)}`.trim().replace(/^·\s*|\s*·\s*$/, '')));

  state.routines
    .filter(r => r.reminder && r.reminderTime && isDueToday(r) && !isCompletedToday(r))
    .forEach(r => scheduleAt(r.reminderTime, (r.emoji || '🔁') + ' ' + r.title,
      `${dayLabel(r.days)} · ${getRoutineAssigneeLabel(r)}`.trim()));

  // Tasks & routines WITHOUT a specific time — group by period (8am / 12pm / 6pm)
  const timeFire = { morning: [8, 0], afternoon: [12, 0], evening: [18, 0] };
  ['morning', 'afternoon', 'evening'].forEach(period => {
    const pendingTasks    = state.tasks.filter(t => t.timeOfDay === period && !t.done && t.reminder !== false && !t.reminderTime);
    const pendingRoutines = state.routines.filter(r =>
      r.timeOfDay === period && r.reminder && !r.reminderTime && isDueToday(r) && !isCompletedToday(r)
    );
    if (!pendingTasks.length && !pendingRoutines.length) return;
    const [h, m] = timeFire[period];
    const fireAt = new Date(now);
    fireAt.setHours(h, m, 0, 0);
    const ms = fireAt - now;
    if (ms > 0) {
      scheduledNotifIds.push(setTimeout(() => {
        const items = [
          ...pendingTasks.map(t => t.emoji + ' ' + t.title),
          ...pendingRoutines.map(r => (r.emoji || '🔁') + ' ' + r.title),
        ];
        new Notification(`${TIME_ICONS[period]} ${TIME_LABELS[period]}`, {
          body: items.join('\n'),
          icon: '/icons/icon-192.png',
        });
      }, ms));
    }
  });

  // Bills — fire at 9am when due today, 1 day before, or 3 days before
  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  (state.bills || [])
    .filter(b => b.reminder && !b.paid && b.dueDate)
    .forEach(b => {
      const due = new Date(b.dueDate + 'T00:00:00');
      const daysUntil = Math.round((due - todayMidnight) / 86400000);
      if (daysUntil === 3 || daysUntil === 1 || daysUntil === 0) {
        const fireAt = new Date(now);
        fireAt.setHours(9, 0, 0, 0);
        const ms = fireAt - now;
        if (ms > 0) {
          scheduledNotifIds.push(setTimeout(() => {
            const label = daysUntil === 0 ? 'due TODAY' : `due in ${daysUntil} day${daysUntil > 1 ? 's' : ''}`;
            new Notification(`💳 ${b.name} ${label}`, {
              body: `$${Number(b.amount).toFixed(2)}${b.autopay ? ' · Autopay' : ''}`,
              icon: '/icons/icon-192.png',
            });
          }, ms));
        }
      }
    });
}

/**
 * Requests notification permission and schedules initial notifications
 * @param {Object} state - Application state
 */
export async function requestNotifPermission(state) {
  if (!('Notification' in window)) return;
  if (Notification.permission === 'default') {
    await Notification.requestPermission();
  }
  scheduleNotifs(state);
}
