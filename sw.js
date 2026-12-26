// Guarda o app no celular para abrir sem internet; as fotos entram conforme aparecem na tela. As filas nunca vêm daqui.
const V = 'epic-4', SHELL = ['./', 'index.html', 'style.css', 'parks.js', 'fotos.js', 'engine.js', 'app.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', ...['magia', 'celestial', 'cometas', 'mina', 'pistas', 'castelo', 'lobo', 'berk'].map(n => `img/${n}.jpg`)];
addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(SHELL)).then(() => skipWaiting())));
addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('epic-') && x !== V).map(x => caches.delete(x)))).then(() => clients.claim())));
addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || !(u.origin === location.origin || /fonts\.(googleapis|gstatic)\.com$/.test(u.host))) return;
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const c = r.clone(); caches.open(V).then(x => x.put(e.request, c)); } return r; }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
