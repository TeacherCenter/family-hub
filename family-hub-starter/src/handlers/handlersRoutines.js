// Routines handlers
import { todayStr, isCompletedToday, isDueToday, ALL_DAYS } from '../utils/constants.js';
import { createDialogSetup } from '../utils/dialogFactory.js';
import { toggleCompletedDate } from '../utils/mutations.js';
import { appendAuditEvent } from '../utils/debugAudit.js';

function getPresetReminderTime(preset, fallbackTimeOfDay, customValue) {
  if (preset === 'none') return { enabled: false, time: null };
  if (preset === 'custom') return { enabled: true, time: customValue || null };

  const timeMap = {
    morning: '08:00',
    afternoon: '12:00',
    evening: '18:00',
  };

  if (preset === 'auto') {
    return { enabled: true, time: customValue || null };
  }

  return { enabled: true, time: timeMap[preset] || timeMap[fallbackTimeOfDay] || null };
}

export function setupRoutines(state, render) {
  document.querySelectorAll('[data-complete-routine]').forEach(btn =>
    btn.addEventListener('click', () => {
      const routine = state.routines.find(r => r.id === Number(btn.dataset.completeRoutine));
      if (!routine) return;
      const today = todayStr();
      const wasCompleted = isCompletedToday(routine, today);
      routine.completedDates = toggleCompletedDate(routine.completedDates, today);
      appendAuditEvent('routine.toggled', {
        routineId: routine.id,
        title: routine.title,
        date: today,
        completed: !wasCompleted,
        assignedTo: routine.assignedTo,
      });
      render();
    }));

  document.querySelectorAll('[data-del-routine]').forEach(btn =>
    btn.addEventListener('click', () => {
      state.routines = state.routines.filter(r => r.id !== Number(btn.dataset.delRoutine));
      render();
    }));

  const addRoutineSetup = createDialogSetup({
    dialogId: 'routine-dialog',
    openBtnId: 'add-routine-btn',
    closeBtnId: 'routine-close',
    formId: 'routine-form',
    onSubmit: (data) => {
      const days = data.getAll('days');
      const assignedToIdValue = data.get('assignedToId');
      const assignedToId = assignedToIdValue ? Number(assignedToIdValue) : null;
      const profile = assignedToId == null ? null : state.profiles.find(p => p.id === assignedToId);
      const timeOfDay = data.get('timeOfDay') || 'morning';
      const reminderPreset = data.get('reminderPreset') || 'auto';
      const customReminder = data.get('reminderTime') || null;
      const reminderConfig = getPresetReminderTime(reminderPreset, timeOfDay, customReminder);

      state.routines.push({
        id: state.nextRoutineId++,
        title: data.get('title'),
        emoji: data.get('emoji') || '🔁',
        assignedToId,
        assignedTo: profile?.name || 'Everyone',
        timeOfDay,
        days: days.length > 0 ? days : ALL_DAYS,
        reminder: data.get('reminder') === '1' && reminderConfig.enabled,
        reminderTime: data.get('reminder') === '1' ? reminderConfig.time : null,
        completedDates: [],
      });
    },
  });
  addRoutineSetup(state, render);
}
