import { state } from '../main.js';
import { isDueToday, isCompletedToday, dayLabel, dayPickerHtml, TIME_LABELS, escapeHtml } from '../utils/constants.js';

function getRoutineAssigneeLabel(routine) {
  if (routine.assignedToId != null) {
    const profile = state.profiles.find(p => p.id === Number(routine.assignedToId));
    if (profile) return { name: profile.name, emoji: profile.emoji };
  }
  if (routine.assignedTo && routine.assignedTo !== 'Everyone') {
    const legacyProfile = state.profiles.find(p => p.name === routine.assignedTo);
    if (legacyProfile) return { name: legacyProfile.name, emoji: legacyProfile.emoji };
  }
  return { name: 'Everyone', emoji: '' };
}

export function renderRoutines() {
  const dueToday = state.routines.filter(r => isDueToday(r));

  const byPerson = {};
  state.profiles.forEach(p => { byPerson[String(p.id)] = []; });
  byPerson['Everyone'] = [];
  byPerson['Unassigned'] = [];

  dueToday.forEach(r => {
    const assignee = getRoutineAssigneeLabel(r);
    if (assignee.name === 'Everyone') {
      byPerson['Everyone'].push(r);
    } else {
      const profileId = state.profiles.find(p => p.name === assignee.name)?.id;
      if (profileId != null && byPerson[String(profileId)]) {
        byPerson[String(profileId)].push(r);
      } else {
        byPerson['Unassigned'].push(r);
      }
    }
  });

  const sections = Object.entries(byPerson)
    .filter(([, list]) => list.length > 0)
    .map(([key, list]) => {
      let personLabel = key;
      let personEmoji = '';
      if (key === 'Everyone') {
        personLabel = 'Everyone';
        personEmoji = '';
      } else if (key === 'Unassigned') {
        personLabel = 'Unassigned';
        personEmoji = '🏠';
      } else {
        const profile = state.profiles.find(p => String(p.id) === key);
        if (profile) {
          personLabel = profile.name;
          personEmoji = profile.emoji;
        }
      }
      return `
        <div class="routines-section">
          <h3 class="section-label">${personEmoji ? personEmoji + ' ' : ''}${escapeHtml(personLabel)}</h3>
          ${list.map(r => {
            const done = isCompletedToday(r);
            return `
            <div class="routine-row${done ? ' routine-done' : ''}">
              <span class="routine-emoji">${r.emoji || '🔁'}</span>
              <div class="routine-info">
                <div class="routine-title">${escapeHtml(r.title)}</div>
                <div class="routine-meta">${dayLabel(r.days)} · ${r.reminderTime ? r.reminderTime : (TIME_LABELS[r.timeOfDay] || r.timeOfDay || 'Any time')}${r.reminder ? ' 🔔' : ''}</div>
              </div>
              <button class="chore-complete-btn${done ? ' done' : ''}" data-complete-routine="${r.id}" type="button" aria-label="${done ? 'Undo' : 'Done'}">
                ${done ? '✓' : ''}
              </button>
              <button class="del-sm" data-del-routine="${r.id}" type="button" aria-label="Delete">×</button>
            </div>`;
          }).join('')}
        </div>`;
    }).join('');

  return `
    <div class="page">
      <header class="tasks-header">
        <button class="back-btn" type="button" data-nav="home">←</button>
        <h1 class="tasks-date">Routines</h1>
        <div class="tasks-nav"></div>
      </header>
      ${dueToday.length === 0
        ? `<p style="color:var(--muted);text-align:center;padding:48px 0">No routines due today 🎉</p>`
        : sections}

      <button class="add-txn-btn" id="add-routine-btn" type="button" style="background:var(--nv-teal);color:#0a5a4e">+ Add Routine</button>

      <dialog class="event-dialog" id="routine-dialog">
        <form class="dialog-card" id="routine-form">
          <button class="close-btn" type="button" id="routine-close">×</button>
          <p class="eyebrow">New Routine</p>
          <label>Title <input required name="title" placeholder="Brush teeth"></label>
          <label>Emoji <input name="emoji" placeholder="🦷" maxlength="2" value="🔁"></label>
          <label>Assign to
            <select name="assignedToId">
              <option value="">Everyone</option>
              ${state.profiles.map(p => `<option value="${p.id}">${p.emoji} ${escapeHtml(p.name)}</option>`).join('')}
            </select>
          </label>
          <label>Time of day
            <select name="timeOfDay">
              <option value="morning">Morning</option>
              <option value="afternoon">Afternoon</option>
              <option value="evening">Evening</option>
            </select>
          </label>
          <label>Days</label>
          ${dayPickerHtml('days')}
          <label style="flex-direction:row;align-items:center;gap:10px;font-size:0.9rem">
            <input type="checkbox" name="reminder" value="1" style="width:18px;height:18px;accent-color:var(--lavender-acc)">
            <span>🔔 Enable reminder</span>
          </label>
          <label>Reminder mode
            <select name="reminderPreset">
              <option value="auto">Use time of day</option>
              <option value="morning">Morning (08:00)</option>
              <option value="afternoon">Afternoon (12:00)</option>
              <option value="evening">Evening (18:00)</option>
              <option value="custom">Custom time</option>
              <option value="none">No reminder</option>
            </select>
          </label>
          <label>Specific reminder time <small style="font-weight:500;color:var(--muted)">(optional)</small>
            <input name="reminderTime" type="time">
          </label>
          <button class="primary-btn full" type="submit">Save Routine</button>
        </form>
      </dialog>
    </div>`;
}
