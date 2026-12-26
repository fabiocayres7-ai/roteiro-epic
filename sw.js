// O app abre direto do celular, sem esperar a rede (no parque o sinal aparece cheio e trava). As filas nunca vêm daqui.
// Cada publicação muda V: os arquivos novos são baixados juntos, e só então substituem os antigos.
const V = 'epic-5', PICS = 'epic-fotos', SHELL = ['./', 'index.html', 'style.css', 'parks.js', 'fotos.js', 'engine.js', 'app.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', ...['magia', 'celestial', 'cometas', 'mina', 'pistas', 'castelo', 'lobo', 'berk'].map(n => `img/${n}.jpg`)];
addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => skipWaiting())));
addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('epic-') && x !== V && x !== PICS).map(x => caches.delete(x)))).then(() => clients.claim())));
addEventListener('fetch', e => {
  const u = new URL(e.request.url), pic = u.pathname.includes('/img/f/') || /fonts\.(googleapis|gstatic)\.com$/.test(u.host);
  if (e.request.method !== 'GET' || !(u.origin === location.origin || pic)) return;
  e.respondWith(caches.open(pic ? PICS : V).then(async c => {
    const hit = await c.match(e.request, { ignoreSearch: !pic }); if (hit) return hit;
    const r = await fetch(e.request); if (r.ok && pic) c.put(e.request, r.clone()); return r;
  }));
});
