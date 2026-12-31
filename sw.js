// O app abre direto do celular, sem esperar a rede (no parque o sinal aparece cheio e trava). As filas nunca vêm daqui.
// Cada publicação muda V: os arquivos novos são baixados juntos, e só então substituem os antigos.
const V = 'epic-12', PICS = 'epic-fotos', TILES = 'epic-mapa', SHELL = ['./', 'index.html', 'style.css', 'parks.js', 'fotos.js', 'lugares.js', 'comidas.js', 'cardapios.js', 'antes.js', 'lib/leaflet.js', 'lib/leaflet.css', 'engine.js', 'caminhos.js', 'rota.js', 'app.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', ...['magia', 'celestial', 'cometas', 'mina', 'pistas', 'castelo', 'lobo', 'berk'].map(n => `img/${n}.jpg`)];
addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => skipWaiting())));
addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('epic-') && x !== V && x !== PICS && x !== TILES).map(x => caches.delete(x)))).then(() => clients.claim())));
addEventListener('fetch', e => {
  const u = new URL(e.request.url), pic = u.pathname.includes('/img/f/') || /fonts\.(googleapis|gstatic)\.com$/.test(u.host);
  // pedaços do mapa já vistos ficam guardados (até 900) e abrem sem internet; depois de 30 dias tenta um novo
  if (u.host === 'tile.openstreetmap.org') return e.respondWith(caches.open(TILES).then(async c => {
    const hit = await c.match(e.request); if (hit && Date.now() - hit.headers.get('x-visto') < 30 * 864e5) return hit;
    try { const r = await fetch(e.request); if (r.ok) { const h = { 'content-type': 'image/png', 'access-control-allow-origin': '*', 'x-visto': Date.now() }; r.clone().blob().then(b => c.put(e.request, new Response(b, { headers: h }))); if (Math.random() < .05) c.keys().then(k => k.slice(0, Math.max(0, k.length - 900)).forEach(x => c.delete(x))); } return r; } catch (x) { if (hit) return hit; throw x; }
  }));
  if (e.request.method !== 'GET' || !(u.origin === location.origin || pic)) return;
  e.respondWith(caches.open(pic ? PICS : V).then(async c => {
    const hit = await c.match(e.request, { ignoreSearch: !pic }); if (hit) return hit;
    const r = await fetch(e.request); if (r.ok && pic) c.put(e.request, r.clone()); return r;
  }));
});
