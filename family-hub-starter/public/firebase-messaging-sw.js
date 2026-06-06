self.addEventListener('push', (event) => {
  let payload = {};

  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { data: { body: event.data ? event.data.text() : 'New family update' } };
  }

  const title =
    (payload.notification && payload.notification.title) ||
    (payload.data && payload.data.title) ||
    'Family Hub';

  const body =
    (payload.notification && payload.notification.body) ||
    (payload.data && payload.data.body) ||
    'You have a new family update.';

  const icon =
    (payload.notification && payload.notification.icon) ||
    '/icons/icon-192.png';

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon,
      data: payload.data || {},
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = '/';

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) return client.focus();
      }
      if (clients.openWindow) return clients.openWindow(targetUrl);
      return null;
    })
  );
});
