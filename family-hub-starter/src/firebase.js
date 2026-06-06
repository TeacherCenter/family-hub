import { initializeApp } from 'firebase/app';
import { getDatabase, ref, get, set, onValue, off } from 'firebase/database';
import { getAuth, signInAnonymously } from 'firebase/auth';

// ── Firebase config loaded from environment variables ──────────────────────
// Copy .env.example to .env and fill in your Firebase credentials
// DO NOT commit .env to version control!
const firebaseConfig = {
  apiKey:            import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain:        import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  databaseURL:       import.meta.env.VITE_FIREBASE_DATABASE_URL,
  projectId:         import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket:     import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId:             import.meta.env.VITE_FIREBASE_APP_ID,
};
// ───────────────────────────────────────────────────────────────────────────

const app = initializeApp(firebaseConfig);
const db  = getDatabase(app);
const auth = getAuth(app);

const FAMILY_ID_KEY_PREFIX = 'family-hub-family-id';
const LEGACY_FAMILY_ID_KEY = 'family-hub-family-id';

let firebaseReady = false;
let firebaseEnabled = false;
let familyId = null;

function getProjectContextTag() {
  const projectId = String(firebaseConfig.projectId || 'local').trim().toLowerCase();
  const dbHost = String(firebaseConfig.databaseURL || 'local')
    .replace(/^https?:\/\//i, '')
    .replace(/\/$/, '')
    .toLowerCase();
  return `${projectId}__${dbHost || 'local'}`;
}

function getFamilyIdStorageKey() {
  return `${FAMILY_ID_KEY_PREFIX}-${getProjectContextTag()}`;
}

function hasFirebaseConfig() {
  return Boolean(
    firebaseConfig.apiKey &&
    firebaseConfig.authDomain &&
    firebaseConfig.databaseURL &&
    firebaseConfig.projectId &&
    firebaseConfig.appId
  );
}

function normalizeFamilyId(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const normalized = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]/g, '')
    .slice(0, 32);
  return normalized || null;
}

function promptForFamilyId(currentValue = '') {
  const input = window.prompt(
    'Enter your shared family code (letters/numbers, up to 32 chars):',
    currentValue
  );
  return normalizeFamilyId(input);
}

export function getFamilyId() {
  return familyId;
}

export function getFirebaseProjectTag() {
  return getProjectContextTag();
}

export function canSwitchFamilyCode() {
  return String(import.meta.env.VITE_ALLOW_FAMILY_SWITCH || '').toLowerCase() === 'true';
}

export function setFamilyId(nextFamilyId) {
  const normalized = normalizeFamilyId(nextFamilyId);
  if (!normalized) return false;
  familyId = normalized;
  localStorage.setItem(getFamilyIdStorageKey(), normalized);
  return true;
}

export function isFirebaseEnabled() {
  return firebaseEnabled;
}

export function getCurrentUserId() {
  return auth.currentUser?.uid || null;
}

export function getStateRef() {
  if (!familyId) return null;
  return ref(db, `familyHub/families/${familyId}/state`);
}

export function getFamilyRef() {
  if (!familyId) return null;
  return ref(db, `familyHub/families/${familyId}`);
}

export async function initializeFirebaseSession() {
  if (firebaseReady) {
    return { enabled: firebaseEnabled, familyId };
  }

  firebaseReady = true;
  firebaseEnabled = hasFirebaseConfig();

  if (!firebaseEnabled) {
    console.warn('Firebase config is incomplete; running in local-only mode.');
    return { enabled: false, familyId: null };
  }

  try {
    await signInAnonymously(auth);
  } catch (err) {
    firebaseEnabled = false;
    console.error('Anonymous auth failed, falling back to local-only mode:', err.message);
    return { enabled: false, familyId: null };
  }

  const scopedFamilyKey = getFamilyIdStorageKey();
  const scopedStoredFamilyId = normalizeFamilyId(localStorage.getItem(scopedFamilyKey));
  const legacyStoredFamilyId = normalizeFamilyId(localStorage.getItem(LEGACY_FAMILY_ID_KEY));
  const storedFamilyId = scopedStoredFamilyId || legacyStoredFamilyId;

  if (!scopedStoredFamilyId && legacyStoredFamilyId) {
    localStorage.setItem(scopedFamilyKey, legacyStoredFamilyId);
  }

  familyId = storedFamilyId || promptForFamilyId();

  if (!familyId) {
    familyId = 'my-family';
    localStorage.setItem(scopedFamilyKey, familyId);
  } else if (!storedFamilyId) {
    localStorage.setItem(scopedFamilyKey, familyId);
  }

  return { enabled: true, familyId };
}

export { app, db, auth, ref, get, set, onValue, off };
