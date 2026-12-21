// Lets the app open without signal. The app itself is cached; trip data and tickets are saved by the app (see offline.js).
// Bump VERSION when this file changes.
const VERSION = 'v3';
const SHELL = 'tp-shell-' + VERSION;
const TILES = 'tp-tiles';

// save the page and the code files it uses
async function saveShell(htmlResponse) {
  const c = await caches.open(SHELL);
  const html = await htmlResponse.clone().text();
  await c.put('/', htmlResponse.clone());
  const files = [...new Set(html.match(/\/assets\/[^"'\s)]+/g) || [])];
  await Promise.allSettled(files.map(async (u) => { if (!(await c.match(u, { ignoreVary: true }))) await c.add(u); }));
}
self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(SHELL);
    await Promise.allSettled(['/manifest.webmanifest', '/app-icon-192.png'].map((u) => c.add(u)));
    try { const r = await fetch('/', { cache: 'no-cache' }); if (r.ok) await saveShell(r); } catch (err) { /* offline install */ }
  })());
  self.skipWaiting();
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('tp-shell-') && k !== SHELL).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

const put = (cache, req, res) => { if (res && res.ok) caches.open(cache).then((c) => c.put(req, res.clone())); return res; };

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === self.location.origin) {
    if (url.pathname.startsWith('/api/')) return;                       // always live
    if (req.mode === 'navigate') {                                       // pages: fresh when online, saved copy when not
      e.respondWith(fetch(req).then((r) => { if (r.ok) e.waitUntil(saveShell(r.clone())); return r; }).catch(() => caches.match('/', { ignoreVary: true })));
      return;
    }
    if (url.pathname.startsWith('/assets/')) {                           // built files never change: saved copy first
      e.respondWith(caches.match(req, { ignoreVary: true }).then((hit) => hit || fetch(req).then((r) => put(SHELL, req, r))));
      return;
    }
    e.respondWith(caches.match(req, { ignoreVary: true }).then((hit) => { const net = fetch(req).then((r) => put(SHELL, req, r)).catch(() => hit); return hit || net; }));
    return;
  }
  if (url.hostname === 'tile.openstreetmap.org') {                      // basic map tiles you've looked at
    e.respondWith(caches.open(TILES).then(async (c) => {
      const hit = await c.match(req, { ignoreVary: true });
      if (hit) return hit;
      const r = await fetch(req);
      if (r.ok) { c.put(req, r.clone()); c.keys().then((ks) => { if (ks.length > 1500) ks.slice(0, ks.length - 1500).forEach((k) => c.delete(k)); }); }
      return r;
    }));
  }
});
