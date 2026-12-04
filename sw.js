// Itemwise service worker.
// Network first, so a new version always arrives; the saved copy is the fallback when offline.
// The app's own files are saved on install, so the site opens with no signal.
const C = 'itemwise-shell-2';
const SHELL = ['./', 'index.html', 'platform.js', 'config.js', 'supabase.js', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(C).then(c => Promise.all(SHELL.map(u => c.add(new Request(u, { cache: 'reload' })).catch(() => {})))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== C).map(k => caches.delete(k)))).then(() => self.clients.claim())));

self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;   // never touch Supabase, Plaid or Anthropic calls
  const page = e.request.mode === 'navigate';
  e.respondWith(
    fetch(e.request).then(r => {
      if (r && r.ok) { const copy = r.clone(); caches.open(C).then(c => c.put(page ? 'index.html' : e.request, copy)); }
      return r;
    }).catch(() => caches.match(page ? 'index.html' : e.request, { ignoreSearch: true }).then(r => r || (page ? caches.match('./') : undefined)))
  );
});

// Tapping a notification opens Itemwise on the right tab.
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const tab = (e.notification.data && e.notification.data.tab) || '';
  const url = new URL('./' + (tab ? '#' + tab : ''), self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    for (const c of list) { if ('focus' in c) { if (tab && 'navigate' in c) c.navigate(url).catch(() => {}); return c.focus(); } }
    return self.clients.openWindow ? self.clients.openWindow(url) : undefined;
  }));
});
