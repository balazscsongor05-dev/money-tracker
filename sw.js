// Offline support: network first (so updates arrive), cached copy when offline.
// The receipt reader in ocr/, the PDF reader in pdf/ and the report maker in report/ are cached the first time they're used (not on install: they're big).
const CACHE = 'money-v45';
const FILES = ['./', './index.html', './style.css', './i18n.js', './lang.js', './receipt.js', './loans.js', './shares.js', './pl.js', './pdfimport.js', './wealth.js', './piggy.js', './pigscene.js', './report.js', './reminders.js', './prices.js', './sort.js', './budgets.js', './categories.js', './bank.js', './backup.js', './app.js', './manifest.webmanifest',
  './icons/icon-180.png', './icons/icon-192.png', './icons/icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)));
  self.skipWaiting();
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))));
  self.clients.claim();
});
// Reminder notifications from the reminder server (push-server/). Tapping one opens the app.
self.addEventListener('push', e => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch (err) { d = { body: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Money Tracker', { body: d.body || '', tag: d.tag, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', data: { url: d.url || './' } }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then(ws => {
    const w = ws.find(x => x.url.startsWith(self.registration.scope));
    return w ? w.focus() : clients.openWindow(self.registration.scope + '#overview');
  }));
});

// The app's own files: always ask the server (past the browser's 10-minute copy, so an update shows on the next
// opening). The big readers in ocr/, pdf/ and report/ never change once downloaded: use the saved copy.
const FIXED = /\/(ocr|pdf|report)\//;
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const save = r => { if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); } return r; };
  if (FIXED.test(url.pathname)) {
    e.respondWith(caches.match(e.request).then(hit => hit || fetch(e.request).then(save)));
    return;
  }
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' }).then(save)
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('./index.html')))
  );
});
