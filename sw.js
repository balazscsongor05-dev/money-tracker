// Offline support: network first (so updates arrive), cached copy when offline.
// The receipt reader in ocr/, the PDF reader in pdf/ and the report maker in report/ are cached the first time they're used (not on install: they're big).
const CACHE = 'money-v14';
const FILES = ['./', './index.html', './style.css', './receipt.js', './loans.js', './pl.js', './pdfimport.js', './wealth.js', './report.js', './app.js', './manifest.webmanifest',
  './icons/icon-180.png', './icons/icon-192.png', './icons/icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)));
  self.skipWaiting();
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))));
  self.clients.claim();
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
