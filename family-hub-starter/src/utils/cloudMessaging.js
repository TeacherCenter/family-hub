import { getMessaging, getToken, isSupported, onMessage } from 'firebase/messaging';
import { app, db, ref, set, isFirebaseEnabled, getFamilyId, getCurrentUserId } from '../firebase.js';
import { getOrCreateClientId } from './clientIdentity.js';

let onMessageBound = false;

function buildNotification(payload) {
  const notif = payload?.notification || {};
  const data = payload?.data || {};
  return {
    title: notif.title || data.title || 'Family Hub',
    body: notif.body || data.body || 'You have a new family update.',
    icon: notif.icon || '/icons/icon-192.png',
  };
}

export async function initializeCloudMessaging() {
  if (!isFirebaseEnabled()) return { enabled: false, reason: 'firebase-disabled' };
  if (!('serviceWorker' in navigator)) return { enabled: false, reason: 'no-service-worker' };
  if (!('Notification' in window)) return { enabled: false, reason: 'no-notification-api' };
  if (Notification.permission !== 'granted') return { enabled: false, reason: 'permission-not-granted' };

  const vapidKey = String(import.meta.env.VITE_FIREBASE_VAPID_KEY || '').trim();
  if (!vapidKey) return { enabled: false, reason: 'missing-vapid-key' };

  try {
    const supported = await isSupported();
    if (!supported) return { enabled: false, reason: 'messaging-not-supported' };

    const swRegistration = await navigator.serviceWorker.register('/firebase-messaging-sw.js', {
      scope: '/firebase-cloud-messaging-push-scope',
    });

    const messaging = getMessaging(app);
    const token = await getToken(messaging, { vapidKey, serviceWorkerRegistration: swRegistration });
    const familyId = getFamilyId();
    const uid = getCurrentUserId();
    const deviceId = getOrCreateClientId();

    if (token && familyId && uid && deviceId) {
      await set(ref(db, `familyHub/families/${familyId}/devices/${uid}/${deviceId}`), {
        token,
        deviceId,
        updatedAt: Date.now(),
        platform: navigator.userAgent.slice(0, 200),
      });
    }

    if (!onMessageBound) {
      onMessageBound = true;
      onMessage(messaging, (payload) => {
        if (Notification.permission !== 'granted') return;
        const notif = buildNotification(payload);
        new Notification(notif.title, { body: notif.body, icon: notif.icon });
      });
    }

    return { enabled: true, tokenSaved: Boolean(token && familyId && uid && deviceId) };
  } catch (err) {
    console.warn('Cloud messaging initialization failed:', err.message);
    return { enabled: false, reason: 'init-failed' };
  }
}
