self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || data.type !== 'SHOW_NOTIFICATION') return;

  const title = String(data.title || 'StarWish');
  const body = String(data.body || '');
  const tag = String(data.tag || 'starwish-order');
  const url = String(data.url || './');

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: './pwa-192x192.png',
      badge: './pwa-192x192.png',
      tag,
      renotify: true,
      requireInteraction: true,
      vibrate: [180, 80, 180],
      data: { url },
    })
  );
});

self.addEventListener('push', (event) => {
  let payload = { title: 'StarWish', body: 'Новый оплаченный заказ', url: './' };
  if (event.data) {
    try {
      const parsed = event.data.json();
      payload = {
        title: String(parsed.title || payload.title),
        body: String(parsed.body || payload.body),
        url: String(parsed.url || './'),
      };
    } catch {
      payload.body = event.data.text();
    }
  }
  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: './pwa-192x192.png',
      badge: './pwa-192x192.png',
      tag: 'starwish-push',
      renotify: true,
      requireInteraction: true,
      vibrate: [180, 80, 180],
      data: { url: payload.url },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || './';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if ('focus' in client) {
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
