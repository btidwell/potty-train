/* Notification-only worker. No fetch listener, so the browser loads
   every request from the network. This must not cache /api and must not
   replace a CloudFront 403 with index.html. */
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let title = 'Potty log';
  let body = '';
  let tag = 'potty';
  try {
    const payload = event.data ? event.data.json() : null;
    if (payload && typeof payload === 'object') {
      if (payload.title) {
        title = String(payload.title);
      }
      if (payload.body) {
        body = String(payload.body);
      }
      if (payload.tag) {
        tag = String(payload.tag);
      }
    }
  } catch {
    title = 'Potty log';
  }
  event.waitUntil(
    Promise.all([
      self.registration.showNotification(title, {
        body,
        tag,
        // Explicit so Safari macOS plays the system alert instead of staying quiet.
        silent: false,
        // Keeps the toast until dismissed on Chromium desktop.
        requireInteraction: true,
      }),
      wakeOpenClients(),
    ]),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      const open = clients.find((client) => 'focus' in client);
      if (open) {
        return open.focus();
      }
      return self.clients.openWindow('./');
    }),
  );
});

function wakeOpenClients() {
  return self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
    for (const client of clients) {
      client.postMessage({ type: 'potty-alarm' });
    }
  });
}
