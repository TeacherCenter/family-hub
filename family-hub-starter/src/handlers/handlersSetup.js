import { getNormalizedFamilyId, saveSetupState } from '../state/setup.js';
import { setFamilyId } from '../firebase.js';

export function setupOnboarding(onComplete) {
  const form = document.querySelector('#setup-form');
  if (!form) return;

  form.addEventListener('submit', (event) => {
    event.preventDefault();

    const data = new FormData(form);
    const familyName = String(data.get('familyName') || '').trim();
    const familyId = getNormalizedFamilyId(data.get('familyId') || '');

    if (!familyName) {
      window.alert('Please enter a household name.');
      return;
    }

    if (!familyId) {
      window.alert('Please enter a valid family code using letters, numbers, hyphens, or underscores.');
      return;
    }

    saveSetupState({ complete: true, familyName, familyId });
    setFamilyId(familyId);

    if (typeof onComplete === 'function') {
      onComplete({ familyName, familyId });
    }
  });
}
