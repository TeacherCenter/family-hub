const SETUP_KEY = 'family-hub-setup';

const DEFAULT_SETUP = {
  complete: false,
  familyName: '',
  familyId: '',
};

function normalizeFamilyId(raw) {
  if (!raw || typeof raw !== 'string') return '';
  return raw.trim().toLowerCase().replace(/[^a-z0-9-_]/g, '').slice(0, 32);
}

function normalizeFamilyName(raw) {
  if (!raw || typeof raw !== 'string') return '';
  return raw.trim().replace(/\s+/g, ' ').slice(0, 40);
}

export function getSetupState() {
  try {
    const raw = localStorage.getItem(SETUP_KEY);
    if (!raw) return { ...DEFAULT_SETUP };
    const parsed = JSON.parse(raw);
    return {
      complete: Boolean(parsed.complete),
      familyName: normalizeFamilyName(parsed.familyName),
      familyId: normalizeFamilyId(parsed.familyId),
    };
  } catch (err) {
    console.warn('Setup state read failed:', err.message);
    return { ...DEFAULT_SETUP };
  }
}

export function saveSetupState(nextSetup) {
  const setup = {
    complete: Boolean(nextSetup.complete),
    familyName: normalizeFamilyName(nextSetup.familyName),
    familyId: normalizeFamilyId(nextSetup.familyId),
  };
  localStorage.setItem(SETUP_KEY, JSON.stringify(setup));
  return setup;
}

export function resetSetupState() {
  localStorage.removeItem(SETUP_KEY);
}

export function getFamilyName() {
  return getSetupState().familyName;
}

export function getNormalizedFamilyId(raw) {
  return normalizeFamilyId(raw);
}
