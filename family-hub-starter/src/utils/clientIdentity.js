const CLIENT_ID_KEY = 'family-hub-client-id';

export function getOrCreateClientId() {
  let clientId = localStorage.getItem(CLIENT_ID_KEY);
  if (clientId) return clientId;

  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    clientId = crypto.randomUUID();
  } else {
    clientId = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }

  localStorage.setItem(CLIENT_ID_KEY, clientId);
  return clientId;
}

export function getClientLabel() {
  const ua = String(navigator.userAgent || '').toLowerCase();
  if (ua.includes('android')) return 'android-device';
  if (ua.includes('iphone') || ua.includes('ipad') || ua.includes('ios')) return 'ios-device';
  if (ua.includes('macintosh')) return 'mac-device';
  if (ua.includes('windows')) return 'windows-device';
  return 'web-device';
}
