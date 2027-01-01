/* FLOODEX background push notification handler for Firebase Cloud Messaging (FCM) Web Push */

self.addEventListener('push', function (event) {
  if (!event.data) return;

  let payload = {};
  try {
    payload = event.data.json();
  } catch (_err) {
    payload = { notification: { title: 'FLOODEX Flood Alert', body: event.data.text() } };
  }

  const notification = payload.notification || {};
  const data = payload.data || {};
  const severity = String(data.severity || 'WARNING').toUpperCase();
  const isDanger = severity === 'DANGER';

  const title = notification.title || data.title || `FLOODEX ${severity} Alert`;
  const body =
    notification.body ||
    data.body ||
    'A configured flood threshold has been exceeded. Open FLOODEX for live readings.';

  const mapsUrl =
    typeof data.mapsUrl === 'string' && data.mapsUrl.startsWith('https://')
      ? data.mapsUrl
      : '';

  const options = {
    body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: data.eventKey || data.alertId || 'floodex-alert',
    renotify: isDanger,
    requireInteraction: isDanger,
    silent: false,
    vibrate: isDanger ? [400, 150, 400, 150, 600] : [200, 100, 200],
    data: {
      url: '/?view=alerts',
      mapsUrl,
      alertId: data.alertId || '',
      severity,
    },
    actions: mapsUrl
      ? [
          { action: 'open_app', title: 'Open FLOODEX' },
          { action: 'open_map', title: 'Open GPS Map' },
        ]
      : [{ action: 'open_app', title: 'Open FLOODEX' }],
  };

  event.waitUntil(
    self.registration.showNotification(title, options).then(function () {
      return self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (clients) {
        for (const client of clients) {
          client.postMessage({
            type: 'FLOODEX_PUSH_RECEIVED',
            alertId: data.alertId || '',
            severity,
            title,
            body,
            mapsUrl,
          });
        }
      });
    }),
  );
});

self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  const data = event.notification.data || {};
  const targetUrl =
    event.action === 'open_map' &&
    typeof data.mapsUrl === 'string' &&
    data.mapsUrl.startsWith('https://')
      ? data.mapsUrl
      : data.url || '/?view=alerts';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (clientList) {
      if (event.action === 'open_map' && targetUrl.startsWith('https://')) {
        return self.clients.openWindow(targetUrl);
      }
      for (const client of clientList) {
        if ('focus' in client) {
          client.postMessage({
            type: 'FLOODEX_NOTIFICATION_CLICK',
            alertId: data.alertId || '',
            view: 'alerts',
          });
          return client.focus();
        }
      }
      return self.clients.openWindow(targetUrl);
    }),
  );
});
