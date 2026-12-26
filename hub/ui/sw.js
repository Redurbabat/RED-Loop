/** Empfängt Mitteilungen, auch wenn RED Loop zu ist. Speichert nichts zwischen. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('push', e => {
  let d = {}; try { d = e.data.json(); } catch { /* dann ohne Text */ }
  e.waitUntil(self.registration.showNotification(d.title || 'RED Loop', {body: d.body || '', icon: '/icon.png', badge: '/icon.png', tag: d.tag || 'red-loop', data: {url: d.url || '/'}}));
});
self.addEventListener('notificationclick', e => {
  e.notification.close(); const to = new URL(e.notification.data?.url || '/', self.location.origin); if (to.origin !== self.location.origin) return;
  e.waitUntil((async () => { const open = (await self.clients.matchAll({type: 'window', includeUncontrolled: true}))[0]; if (open) { await open.focus(); return open.postMessage({open: to.hash}); } return self.clients.openWindow(to.href); })());
});
