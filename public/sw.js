// Lets the app open without a connection. Fresh files win when the network answers within 3 seconds.
const CACHE = 'workout-log', FILES = ['./', 'app.js', 'backend.js', 'config.js', 'vendor/supabase.js', 'manifest.webmanifest', 'icon-192.png'];
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES))); });
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  const page = u.search ? u.origin + u.pathname : e.request; // sign-in returns with a one-time code: don't store it
  const net = fetch(e.request).then(async r => { if (r.ok) { const copy = r.clone(); (await caches.open(CACHE)).put(page, copy); } return r; });
  e.waitUntil(net.catch(() => {}));
  const slow = new Promise((_, no) => setTimeout(no, 3000));
  e.respondWith(Promise.race([net, slow]).catch(async () => (await (await caches.open(CACHE)).match(page)) || net));
});
