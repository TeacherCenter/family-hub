import { db, ref, set, get, onValue, off, isFirebaseEnabled, getFamilyId, getCurrentUserId } from '../firebase.js';
import { appendAuditEvent } from './debugAudit.js';

const SEEN_KEY_PREFIX = 'family-hub-seen-alerts';
const MAX_ALERTS = 300;
const MAX_ALERT_AGE_MS = 1000 * 60 * 60 * 24 * 30;
let activeAlertRef = null;
let activeAlertHandler = null;

function getSeenKey(familyId) {
  return `${SEEN_KEY_PREFIX}-${familyId}`;
}

function readSeenAlertIds(familyId) {
  try {
    const raw = localStorage.getItem(getSeenKey(familyId));
    const parsed = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed : []);
  } catch {
    return new Set();
  }
}

function writeSeenAlertIds(familyId, seenSet) {
  localStorage.setItem(getSeenKey(familyId), JSON.stringify(Array.from(seenSet).slice(-200)));
}

export function startParentAlerts(state, render) {
  if (!isFirebaseEnabled()) return;
  const familyId = getFamilyId();
  if (!familyId) return;

  if (activeAlertRef && activeAlertHandler) {
    off(activeAlertRef, 'value', activeAlertHandler);
    activeAlertRef = null;
    activeAlertHandler = null;
  }

  const seenIds = readSeenAlertIds(familyId);
  const alertsRef = ref(db, `familyHub/families/${familyId}/alerts`);
  activeAlertRef = alertsRef;

  activeAlertHandler = (snapshot) => {
    if (!snapshot.exists()) return;
    const rawAlerts = snapshot.val() || {};
    const entries = Object.entries(rawAlerts)
      .map(([alertId, alert]) => ({ alertId, alert: alert || {} }))
      .sort((a, b) => (a.alert.createdAt || 0) - (b.alert.createdAt || 0));

    let changed = false;
    for (const { alertId, alert } of entries) {
      const alreadyInState = state.notifications.some((n) => n.alertId === alertId);
      if (!alreadyInState) {
        state.notifications.unshift({
          id: state.nextNotifId++,
          title: alert.title || 'Family Alert',
          body: alert.body || '',
          read: false,
          time: new Date(alert.createdAt || Date.now()).toISOString(),
          alertId,
          source: 'parent-alert',
        });
        changed = true;
      }

      // Show device-level popup once per alert on this device.
      if (!seenIds.has(alertId) && Notification.permission === 'granted') {
        new Notification(alert.title || 'Family Alert', {
          body: alert.body || '',
          icon: '/icons/icon-192.png',
        });
      }
      seenIds.add(alertId);
    }

    writeSeenAlertIds(familyId, seenIds);
    if (changed) render();
  };

  onValue(alertsRef, activeAlertHandler);
}

async function pruneFamilyAlerts(familyId) {
  const alertsRef = ref(db, `familyHub/families/${familyId}/alerts`);
  const snapshot = await get(alertsRef);
  if (!snapshot.exists()) return;

  const now = Date.now();
  const entries = Object.entries(snapshot.val() || {})
    .map(([alertId, alert]) => ({ alertId, createdAt: Number(alert?.createdAt) || 0 }))
    .sort((a, b) => b.createdAt - a.createdAt);

  for (let idx = 0; idx < entries.length; idx++) {
    const entry = entries[idx];
    const tooOld = entry.createdAt > 0 && (now - entry.createdAt) > MAX_ALERT_AGE_MS;
    const overCap = idx >= MAX_ALERTS;
    if (tooOld || overCap) {
      await set(ref(db, `familyHub/families/${familyId}/alerts/${entry.alertId}`), null);
    }
  }
}

export async function sendParentAlert(title, body) {
  if (!isFirebaseEnabled()) return { ok: false, reason: 'firebase-disabled' };
  const familyId = getFamilyId();
  if (!familyId) return { ok: false, reason: 'missing-family-id' };

  const cleanTitle = String(title || '').trim().slice(0, 80);
  const cleanBody = String(body || '').trim().slice(0, 240);
  if (!cleanTitle) return { ok: false, reason: 'missing-title' };

  const alertId = `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
  try {
    await pruneFamilyAlerts(familyId);
  } catch (err) {
    console.warn('Alert prune skipped:', err.message);
  }

  await set(ref(db, `familyHub/families/${familyId}/alerts/${alertId}`), {
    title: cleanTitle,
    body: cleanBody,
    createdAt: Date.now(),
    createdBy: getCurrentUserId() || 'parent',
  });

  appendAuditEvent('alert.sent', {
    alertId,
    title: cleanTitle,
    body: cleanBody,
  });

  return { ok: true, alertId };
}
