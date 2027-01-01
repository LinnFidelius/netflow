// Service Worker – Cache-Version = App-Version
// Az10: Oberfläche zuerst aus dem Cache (startet auch ohne Netz sofort), im Hintergrund aktualisieren
const CACHE = 'netflow-__VERSION__';
const SHELL = ['/', '/app.css?v=__VERSION__', '/app.js?v=__VERSION__', '/install.js?v=__VERSION__', '/passwort.js?v=__VERSION__', '/datum.js?v=__VERSION__', '/changelog.json?v=__VERSION__', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/favicon-32.png', '/fonts/figtree.woff2', '/fonts/bricolage.woff2'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => Promise.all(SHELL.map(u => c.add(u).catch(() => {})))).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/')) return;
  const key = e.request.mode === 'navigate' ? '/' : e.request;
  e.respondWith(caches.open(CACHE).then(async c => {
    const hit = await c.match(key);
    const netz = fetch(e.request).then(r => { if (r.ok) c.put(key, r.clone()); return r; });
    if (hit) { e.waitUntil(netz.catch(() => {})); return hit; }
    return netz.catch(() => c.match('/'));
  }));
});
