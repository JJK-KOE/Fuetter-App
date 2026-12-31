// Empfängt Push-Nachrichten, auch wenn die App geschlossen ist. Wird in den Service Worker eingebunden.
self.addEventListener('push', event => {
  let d = {};
  try { d = event.data.json().data || {}; } catch { /* leere Nachricht */ }
  event.waitUntil(self.registration.showNotification(d.title || 'Futtertonnen', {
    body: d.body || 'Es gibt Neuigkeiten bei den Tonnen.', icon: 'icon-192.png', badge: 'icon-192.png', data: { barrelId: d.barrelId || '' },
  }));
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const id = event.notification.data?.barrelId || '';
  event.waitUntil((async () => {
    const open = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).find(c => c.url.startsWith(self.registration.scope));
    if (open) { if (id) open.postMessage({ openBarrel: id }); return open.focus(); }
    return self.clients.openWindow(self.registration.scope + (id ? '#tonne-' + id : ''));
  })());
});
