import { getFamilyId, getCurrentUserId } from '../firebase.js';
import { getOrCreateClientId, getClientLabel } from './clientIdentity.js';

const DEBUG_MODE_KEY = 'family-hub-debug-mode';
const AUDIT_PREFIX = 'family-hub-audit';
const MAX_EVENTS = 400;
const MAX_AGE_MS = 1000 * 60 * 60 * 24 * 21;

function getStorageKey() {
  const familyId = getFamilyId() || 'local';
  return `${AUDIT_PREFIX}-${familyId}`;
}

function readEvents() {
  try {
    const raw = localStorage.getItem(getStorageKey());
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeEvents(events) {
  localStorage.setItem(getStorageKey(), JSON.stringify(events));
}

function pruneEvents(events) {
  const now = Date.now();
  const fresh = events.filter((entry) => {
    const ts = Number(new Date(entry.at).getTime()) || 0;
    return ts > 0 && (now - ts) <= MAX_AGE_MS;
  });
  return fresh.slice(-MAX_EVENTS);
}

export function initDebugModeFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const debugParam = params.get('debug');
  if (debugParam === '1') localStorage.setItem(DEBUG_MODE_KEY, '1');
  if (debugParam === '0') localStorage.removeItem(DEBUG_MODE_KEY);
}

export function isDebugModeEnabled() {
  return localStorage.getItem(DEBUG_MODE_KEY) === '1';
}

export function appendAuditEvent(type, details = {}) {
  if (!isDebugModeEnabled()) return;

  const now = new Date().toISOString();
  const event = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
    at: now,
    type,
    uid: getCurrentUserId() || 'anonymous',
    clientId: getOrCreateClientId(),
    clientLabel: getClientLabel(),
    details,
  };

  const next = pruneEvents([...readEvents(), event]);
  writeEvents(next);
}

export function getAuditEvents(limit = 80) {
  return readEvents().slice(-Math.max(1, Number(limit) || 80)).reverse();
}

export function clearAuditEvents() {
  localStorage.removeItem(getStorageKey());
}
