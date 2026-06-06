// Chores handlers
import { todayStr, isCompletedToday, ALL_DAYS } from '../utils/constants.js';
import { createDialogSetup } from '../utils/dialogFactory.js';
import { toggleCompletedDate, findProfileByName, updateProfilePoints } from '../utils/mutations.js';
import { appendAuditEvent } from '../utils/debugAudit.js';

export function setupChores(state, render) {
  document.querySelectorAll('[data-complete-chore]').forEach(btn =>
    btn.addEventListener('click', () => {
      const chore = state.chores.find(c => c.id === Number(btn.dataset.completeChore));
      if (!chore) return;
      const today = todayStr();
      const wasCompleted = isCompletedToday(chore, today);
      chore.completedDates = toggleCompletedDate(chore.completedDates, today);

      let profile = null;
      if (chore.assignedToId != null) {
        profile = state.profiles.find(p => p.id === Number(chore.assignedToId));
      }
      if (!profile) {
        profile = findProfileByName(state.profiles, chore.assignedTo);
      }
      if (profile && profile.type === 'child') {
        const pointsDelta = wasCompleted ? -(chore.points || 0) : (chore.points || 0);
        updateProfilePoints(profile, pointsDelta);
      }

      appendAuditEvent('chore.toggled', {
        choreId: chore.id,
        title: chore.title,
        date: today,
        completed: !wasCompleted,
        assignedTo: chore.assignedTo,
      });
      render();
    }));

  document.querySelectorAll('[data-del-chore]').forEach(btn =>
    btn.addEventListener('click', () => {
      state.chores = state.chores.filter(c => c.id !== Number(btn.dataset.delChore));
      render();
    }));

  const addChoreSetup = createDialogSetup({
    dialogId: 'chore-dialog',
    openBtnId: 'add-chore-btn',
    closeBtnId: 'chore-close',
    formId: 'chore-form',
    onSubmit: (data) => {
      const days = data.getAll('days');
      const assignedToIdValue = data.get('assignedToId');
      const assignedToId = assignedToIdValue ? Number(assignedToIdValue) : null;
      const profile = assignedToId == null ? null : state.profiles.find(p => p.id === assignedToId);
      state.chores.push({
        id: state.nextChoreId++,
        title: data.get('title'),
        emoji: data.get('emoji') || '🧹',
        assignedToId,
        assignedTo: profile?.name || 'Unassigned',
        points: parseInt(data.get('points') || '0', 10),
        days: days.length > 0 ? days : ALL_DAYS,
        completedDates: [],
      });
    },
  });
  addChoreSetup(state, render);
}
