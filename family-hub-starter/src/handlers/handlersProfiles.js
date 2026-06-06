// Profiles handlers
import { createDialogSetup } from '../utils/dialogFactory.js';

export function setupProfiles(state, render) {
  // Unified click delegation for profile interactions
  const pageEl = document.querySelector('.page');
  if (pageEl) {
    pageEl.addEventListener('click', (e) => {
      // Delete profile button
      if (e.target.closest('[data-del-profile]')) {
        const btn = e.target.closest('[data-del-profile]');
        const profileId = Number(btn.dataset.delProfile);
        const profile = state.profiles.find(p => p.id === profileId);
        state.chores = state.chores.map(chore => {
          if (chore.assignedToId === profileId || (chore.assignedToId == null && profile && chore.assignedTo === profile.name)) {
            return { ...chore, assignedToId: null, assignedTo: 'Unassigned' };
          }
          return chore;
        });
        state.routines = state.routines.map(routine => {
          if (routine.assignedToId === profileId || (routine.assignedToId == null && profile && routine.assignedTo === profile.name)) {
            return { ...routine, assignedToId: null, assignedTo: 'Everyone' };
          }
          return routine;
        });
        state.tasks = state.tasks.map(task => {
          if (task.personId === profileId || (task.personId == null && profile && task.person === profile.name)) {
            return { ...task, personId: null, person: 'Family' };
          }
          return task;
        });
        state.profiles = state.profiles.filter(p => p.id !== profileId);
        render();
        return;
      }

      // Edit profile button
      if (e.target.closest('[data-edit-profile]')) {
        const btn = e.target.closest('[data-edit-profile]');
        const profileId = Number(btn.dataset.editProfile);
        const profile = state.profiles.find(p => p.id === profileId);
        if (!profile) return;

        const form = document.querySelector('#profile-form');
        form.querySelector('[name=profile-id]').value = profileId;
        form.querySelector('[name=name]').value = profile.name;
        form.querySelector('[name=emoji]').value = profile.emoji;
        form.querySelector('[name=type]').value = profile.type;
        form.querySelector('[name=color]').value = profile.color;
        document.querySelector('#profile-dialog').showModal();
        return;
      }
    });
  }

  // Add/Edit profile dialog handler
  const addProfileSetup = createDialogSetup({
    dialogId: 'profile-dialog',
    openBtnId: 'add-profile-btn',
    closeBtnId: 'profile-close',
    formId: 'profile-form',
    onBeforeOpen: () => {
      // Clear the form for new profile
      const form = document.querySelector('#profile-form');
      form.querySelector('[name=profile-id]').value = '';
    },
    onSubmit: (data) => {
      const profileId = data.get('profile-id');
      if (profileId) {
        // Edit existing profile
        const profile = state.profiles.find(p => p.id === Number(profileId));
        if (profile) {
          const oldName = profile.name;
          const newName = data.get('name');
          profile.name = newName;
          profile.emoji = data.get('emoji') || '🧑';
          profile.type = data.get('type');
          profile.color = data.get('color');
          state.chores.forEach(chore => {
            if (chore.assignedToId === profile.id || (chore.assignedToId == null && chore.assignedTo === oldName)) {
              chore.assignedToId = profile.id;
              chore.assignedTo = newName;
            }
          });
          state.routines.forEach(routine => {
            if (routine.assignedToId === profile.id || (routine.assignedToId == null && routine.assignedTo === oldName)) {
              routine.assignedToId = profile.id;
              routine.assignedTo = newName;
            }
          });
          state.tasks.forEach(task => {
            if (task.personId === profile.id || (task.personId == null && task.person === oldName)) {
              task.personId = profile.id;
              task.person = newName;
            }
          });
        }
      } else {
        // Create new profile
        state.profiles.push({
          id: state.nextProfileId++,
          name: data.get('name'),
          emoji: data.get('emoji') || '🧑',
          color: data.get('color'),
          type: data.get('type') || 'adult',
          points: 0,
        });
      }
    },
  });
  addProfileSetup(state, render);
}
