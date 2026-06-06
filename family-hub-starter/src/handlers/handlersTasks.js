// Task handlers
import { createDialogSetup } from '../utils/dialogFactory.js';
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

export function setupTasks(state, render) {
  document.querySelectorAll('[data-check-task]').forEach(btn =>
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const task = state.tasks.find(t => t.id === Number(btn.dataset.checkTask));
      if (task) {
        task.done = !task.done;
        appendAuditEvent('task.toggled', {
          taskId: task.id,
          title: task.title,
          done: task.done,
          person: task.person,
        });
        render();
      }
    }));

  document.querySelectorAll('[data-del-task]').forEach(btn =>
    btn.addEventListener('click', e => {
      e.stopPropagation();
      state.tasks = state.tasks.filter(t => t.id !== Number(btn.dataset.delTask));
      render();
    }));

  const addTaskSetup = createDialogSetup({
    dialogId: 'task-dialog',
    openBtnId: 'open-task-dialog',
    closeBtnId: 'task-close',
    formId: 'task-form',
    onSubmit: (data) => {
      const personIdValue = data.get('personId');
      const personId = personIdValue ? Number(personIdValue) : null;
      const profile = personId == null ? null : state.profiles.find(p => p.id === personId);
      const timeOfDay = data.get('timeOfDay');
      const reminderPreset = data.get('reminderPreset') || 'auto';
      const customReminder = data.get('reminderTime') || null;
      const reminderConfig = getPresetReminderTime(reminderPreset, timeOfDay, customReminder);

      state.tasks.push({
        id: state.nextTaskId++,
        personId,
        person: profile?.name || 'Family',
        timeOfDay,
        emoji: data.get('emoji') || '📌',
        title: data.get('title'),
        done: false,
        reminder: data.get('reminder') === '1' && reminderConfig.enabled,
        reminderTime: data.get('reminder') === '1' ? reminderConfig.time : null,
      });
    },
  });
  addTaskSetup(state, render);
}
