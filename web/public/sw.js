// Dječji kalendar Dubrovnik service worker: offline shell + last events, and Web Push.
const VERSION = 'v1';
const SHELL = `shell-${VERSION}`;
const DATA = 'data';

self.addEventListener('install', (e) => {
  e.waitUntil(
    (async () => {
      const c = await caches.open(SHELL);
      await c.addAll(['/manifest.webmanifest', '/icons/icon-192.png', '/icons/logo.svg', '/icons/badge-96.png']);
      // Precache the shell and the hashed bundles it references, so the very first offline visit works.
      const res = await fetch('/', { cache: 'no-cache' });
      const html = await res.clone().text();
      await c.put('/', res);
      const assets = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
      await c.addAll(assets);
    })(),
  );
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== SHELL && k !== DATA).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  if (url.pathname.startsWith('/api/admin')) return;

  // Public data: network first, fall back to the last copy (offline).
  if (url.pathname === '/api/events' || url.pathname === '/api/sources') {
    e.respondWith(
      fetch(req, { cache: 'no-cache' })
        .then((res) => {
          if (res.ok) caches.open(DATA).then((c) => c.put(req, res.clone()));
          return res;
        })
        .catch(() =>
          caches.match(req).then((r) => {
            if (!r) return new Response('{"events":[],"offline":true}', { headers: { 'content-type': 'application/json' } });
            const h = new Headers(r.headers);
            h.set('x-djk-offline', '1');
            return r.blob().then((b) => new Response(b, { headers: h }));
          }),
        ),
    );
    return;
  }
  if (url.pathname.startsWith('/api/')) return;

  // Navigations: network first, cached shell offline.
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req)
        .then((res) => {
          caches.open(SHELL).then((c) => c.put('/', res.clone()));
          return res;
        })
        .catch(() => caches.match('/')),
    );
    return;
  }

  // Hashed static assets: cache first.
  e.respondWith(
    caches.match(req).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          if (res.ok && (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/icons/'))) {
            const copy = res.clone();
            caches.open(SHELL).then((c) => c.put(req, copy));
          }
          return res;
        }),
    ),
  );
});

self.addEventListener('push', (e) => {
  let data = {};
  try {
    data = e.data ? e.data.json() : {};
  } catch {
    data = { title: 'Dječji kalendar Dubrovnik', body: e.data ? e.data.text() : '' };
  }
  e.waitUntil(
    self.registration.showNotification(data.title || 'Dječji kalendar Dubrovnik', {
      body: data.body || '',
      icon: '/icons/icon-192.png',
      badge: '/icons/badge-96.png',
      tag: data.tag || 'djk',
      data: { url: data.url || '/' },
      lang: 'hr',
    }),
  );
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const target = (e.notification.data && e.notification.data.url) || '/';
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((wins) => {
      for (const w of wins) {
        if (new URL(w.url).origin === location.origin && 'focus' in w) {
          w.navigate(target);
          return w.focus();
        }
      }
      return self.clients.openWindow(target);
    }),
  );
});

// Browser rotated the subscription: re-register it with the same preferences.
self.addEventListener('pushsubscriptionchange', (e) => {
  e.waitUntil(
    (async () => {
      const meta = await (await fetch('/api/meta')).json();
      const sub = await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: meta.vapidPublicKey });
      const cache = await caches.open(DATA);
      const saved = await cache.match('/__prefs');
      const prefs = saved ? await saved.json() : {};
      await fetch('/api/subscriptions', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ subscription: sub.toJSON(), prefs: prefs.prefs }),
      });
    })(),
  );
});
