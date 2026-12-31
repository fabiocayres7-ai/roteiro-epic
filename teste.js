// node teste.js — confere o motor do roteiro
const E = require('./engine.js'), assert = require('assert');
const day = { open: 600, close: 1320 }, items = pri => E.ITEMS.filter(i => i.pri >= pri).map(i => ({ ...i, p: i.pri }));
const f = t => `${t / 60 | 0}:${String(Math.round(t % 60)).padStart(2, '0')}`;
const show = (n, p) => { console.log(`\n${n}: custo ${Math.round(p.cost)}, fila ${p.stops.reduce((s, x) => s + x.wait, 0)} min, fim ${f(p.end)}`); for (const s of p.stops) console.log(' ', f(s.arrive), s.it.short, `anda ${s.walk} fila ${s.wait}`); if (p.missed.length) console.log('  fora:', p.missed.map(m => m.short).join()); };
const base = { day, crowd: 1, start: 600, now: 600, meal: 750, pos: { land: 'celestial', at: [28.4396, -81.4466] } };
const a = E.plan(items(1), { ...base }); show('Normal', a);
assert.equal(a.missed.length, 0);
const list = E.run(items(1), { ...base, liveCrowd: 1 }); show('Ordem da lista (sem otimizar)', list); assert(a.cost < list.cost);
show('Entrada antecipada', E.plan(items(1), { ...base, day: { open: 600, close: 1320, early: 540 }, start: 540 }));
show('Cheio', E.plan(items(1), { ...base, crowd: 1.6 }));
// ao vivo às 13:20: Ministry despencou para 15 min, Mine-Cart parada
const live = {}; for (const r of E.RIDES) live[r.id] = { status: 'OPERATING', wait: Math.round(E.typical(r, 800, day)) };
const M = E.RIDES[0], MC = E.RIDES[1]; live[M.id].wait = 15; live[MC.id] = { status: 'DOWN', wait: null };
const ctx = { ...base, start: 800, now: 800, live, liveAt: 800 };
console.time('com alternativas'); const p = E.plan(items(1).filter(i => !i.meal), ctx, { alts: true }); console.timeEnd('com alternativas');
show('Ao vivo 13:20', p); console.log(p.alts.slice(0, 4).map(x => `${x.it.short} +${x.extra}`).join(', '));
assert.equal(p.stops[0].it.id, M.id, 'deve aproveitar a queda da fila'); assert.notEqual(p.alts[0].it.id, MC.id);
assert.equal(E.wait(M, 800, ctx), 15);
// na entrada antecipada (9h) todas as atrações rodam: não pode segurar o visitante até as 10h
const ep = { ...base, day: { open: 600, close: 1320, early: 540 }, start: 540, liveCrowd: 1 };
assert(E.run([E.RIDES.find(r => r.short === 'Werewolf')], ep).stops[0].end < 600);
const lunch = E.plan(items(1), { ...base, crowd: 1.45 }).stops.find(s => s.it.meal); // dia cheio não pode cortar o almoço
assert(lunch && Math.abs(lunch.arrive - 750) <= 90, 'almoço perto da hora escolhida');
const late = E.plan(items(1), { ...base, start: 1290 }); assert(late.missed.length > 0); 
assert.equal(E.plan([], { ...base }).stops.length, 0);
console.log('\nOK');
// filas reais de 25/12/2026 às 10:47: nenhuma alternativa pode ser melhor que a sugestão
const real = Object.fromEntries(Object.entries({ Ministry: 95, 'Mine-Cart': 80, Stardust: 10, 'Mario Kart': 150, Monsters: 15, Werewolf: 45, Hiccup: 15, Rally: 50, Yoshi: 45, 'Fyre Drill': 5, Carousel: 5, 'Bowser Jr.': 5, Toothless: 65 }).map(([k, wait]) => [E.RIDES.find(r => r.short === k).id, { status: 'OPERATING', wait }]));
for (const age of [0, .25, 1, 3]) {
  const x = E.plan(E.ITEMS.filter(i => i.pri).map(i => ({ ...i, p: i.pri })), { day: { open: 600, close: 1320, early: 540 }, start: 647, now: 647, pos: { land: 'celestial', at: [28.4396, -81.4466] }, meal: 750, crowd: 1.45, live: real, liveAt: 647 - age }, { alts: true });
  assert(x.alts.every(q => q.p.cost >= x.cost), 'alternativa melhor que a sugestão');
}
console.log('Sugestão é a melhor opção encontrada: OK');
// todos os parques: dados completos e roteiro que respeita os horários
const ids = new Set();
for (const k in E.PARKS) {
  E.use(k); const P = E.PARK, all = [...E.RIDES, ...E.SHOWS];
  for (const i of all) {
    assert(!ids.has(i.id), 'id repetido ' + i.short); ids.add(i.id);
    assert(i.about && i.kind && i.thrill && E.LANDS[i.land], `${k}: falta descrição ou área em ${i.short}`);
    assert(E.meters(i.at, P.entrance) < 1200, `${k}: ${i.short} longe demais da entrada`);
  }
  assert.equal(new Set(all.map(i => i.short)).size, all.length, 'nome curto repetido em ' + k);
  const c = { ...base, crowd: 1.45, day: { open: 540, close: 1320, busy: P.busy }, start: 540, now: 540, pos: { land: P.first, at: P.entrance } }, its = E.ITEMS.filter(i => i.pri && (!i.off || i.from) && !(i.show && !i.times?.length)).map(i => ({ ...i, p: i.pri }));
  const lv = Object.fromEntries(E.RIDES.map(r => [r.id, { status: 'OPERATING', wait: r.avg }])), t0 = Date.now(), p = E.plan(its, { ...c, live: lv, liveAt: 540 }, { alts: true }), ms = Date.now() - t0;
  show(`${P.name} (${ms} ms)`, p); assert(!p.missed.some(m => m.p === 2), 'imperdível fora do dia em ' + k); assert(p.alts.every(q => q.p.cost >= p.cost));
  assert.equal(p.stops.filter(x => x.it.meal).length, 1);
}
// show que a fonte não lista no dia não pode usar o horário de referência
E.use('sea'); assert.deepEqual(E.times(E.SHOWS[0], { showTimes: {} }), []); assert.equal(E.times(E.SHOWS[0], {}).length, 3);
// correção de dia cheio: só nos três parques em que ela diminuiu o erro
assert.deepEqual(Object.keys(E.PARKS).filter(k => E.PARKS[k].busy), ['usf', 'sea', 'bgt']);
for (const k of ['usf', 'sea', 'bgt']) { E.use(k); const r = E.RIDES[0], D = { open: 540, close: 1320 }, B = { ...D, busy: E.PARK.busy }; assert.equal(E.PARK.busy.length, 8); assert(E.typical(r, 960, B) > E.typical(r, 960, D) && E.mean(r, { crowd: 1.45, day: B }) > E.mean(r, { crowd: 1.45, day: D })); assert.equal(E.typical(r, 960, { ...D, busy: null }), E.typical(r, 960, D)); }
console.log('Nove parques: OK');
// fila individual: faixa só quando a fonte lista a fila sem tempo; nunca muda o roteiro
{
  E.use('epic'); const r = E.RIDES.find(x => x.short === 'Stardust'), l = o => ({ status: 'OPERATING', wait: 60, single: null, sq: true, ...o });
  assert.deepEqual(E.singleRange(r, l()), [15, 45]); assert.deepEqual(E.singleRange(r, l({ wait: 15 })), [5, 10]); assert.deepEqual(E.singleRange({ ...r, srf: [.5, .6] }, l({ wait: 100 })), [50, 60]);
  for (const o of [{ single: 20 }, { status: 'DOWN' }, { status: 'CLOSED' }, { sq: false }, { wait: null }, { wait: 10 }]) assert.equal(E.singleRange(r, l(o)), null, JSON.stringify(o));
  assert.equal(E.singleRange(r, undefined), null); for (let w = 15; w <= 300; w += 5) { const [a, b] = E.singleRange(r, l({ wait: w })); assert(a >= 5 && a < b && b <= w); }
  const c = { ...base, now: 800, live: { [r.id]: l() }, liveAt: 800, liveCrowd: 1 };
  for (const t of [800, 860, 1000]) assert.equal(E.wait(r, t, { ...c, sr: true }), E.wait(r, t, c), 'estimativa não entra no roteiro');
  assert.equal(E.wait(r, 800, { ...c, sr: true, live: { [r.id]: l({ single: 20 }) } }), 20); assert.equal(E.wait(r, 800, { ...c, live: { [r.id]: l({ single: 20 }) } }), 60);
  E.use('hs'); const rise = E.RIDES.find(x => x.short === 'Rise'); assert.equal(rise.sr, 2); assert.equal(E.singleRange(rise, l()), null);
  E.use('ak'); assert(!E.RIDES.some(x => x.sr), 'Everest não tem mais fila individual');
}
console.log('Fila individual: OK');
// modo chuva, lockers e banheiros
for (const k in E.PARKS) { E.use(k); assert(E.PARK.wc.length >= 5 && E.PARK.wc.every(w => E.meters(w, E.PARK.entrance) < 1300), 'banheiros em ' + k); }
E.use('ioa'); assert.equal(E.RIDES.find(r => r.short === 'Hulk').bag, 2); assert(E.RIDES.find(r => r.short === 'Homem-Aranha').indoor && !E.RIDES.find(r => r.short === 'Hulk').indoor);
E.use('usf'); const fol = E.run(E.RIDES.slice(0, 2), { ...base, day: { open: 540, close: 1260 }, liveCrowd: 1, pos: { land: 'minion', at: E.PARK.entrance } }).stops; assert.equal(fol[1].arrive, fol[0].end + 5 + fol[1].walk, 'folga entre atrações');
console.log('Chuva, lockers, banheiros e folga: OK');
// previsão do tempo: a chance das 18:00 na fonte é a da hora que começa às 17:00
const H = [15, 16, 17, 18, 19], wx = E.readWx({ hourly: { time: H.map(h => `2026-12-27T${h}:00`), temperature_2m: [23, 23, 21, 20, 16], precipitation_probability: [1, 1, 16, 40, 10], precipitation: [0, 0, 0, 0, 0], weather_code: [1, 3, 3, 95, 3], wind_gusts_10m: [20, 20, 30, 34, 45] } })['2026-12-27'];
assert.deepEqual(E.rainSpans(wx, 540, 1320), [{ a: 1020, b: 1080, p: 40, mm: 0, raio: true }]); assert.deepEqual(E.rainSpans(wx, 1080, 1320), []); assert.deepEqual(E.rainSpans(null, 0, 1440), []);
console.log('Previsão do tempo: OK');
// caminhos: rota entre todas as atrações, sem volta absurda; códigos sem repetição
const R = require('./rota.js');
for (const k in E.PARKS) {
  E.use(k); const all = [{ short: 'entrada', at: E.PARK.entrance }, ...E.RIDES, ...E.SHOWS], none = new Set; assert.equal(new Set(all.map(i => i.id)).size, all.length); assert.equal(new Set(all.map(i => i.short)).size, all.length, 'nome curto repetido em ' + k);
  for (const i of all.slice(1)) { const r = R.route(k, E.PARK.entrance, i.at); if (!r || r.off > 60) { none.add(i.short); continue; } assert(r.m >= E.meters(E.PARK.entrance, i.at) - r.off - r.start - 5, i.short); const s = R.steps(r, []); assert(s.turns.every((t, j) => t.d <= r.m && (!j || t.d > s.turns[j - 1].d))); assert(Math.abs(R.progress(r, r.line[r.line.length - 1]).d - r.m) < 3 || r.m < 5); }
  assert(none.size <= 2, k + ' sem caminho: ' + [...none]); if (none.size) console.log('  sem caminho em', k + ':', [...none].join(', '));
}
console.log('Caminhos: OK');
// cardápios, lockers e dicas: nomes que existem no app, e nada sem lugar ou sem fonte
global.window = {}; require('./lugares.js'); require('./cardapios.js'); require('./antes.js');
for (const k in E.PARKS) {
  E.use(k); const pl = window.LUGARES[k].filter(x => x[0] === 'c').map(x => x[1]), C = window.CARDAPIOS[k], sh = E.RIDES.map(r => r.short);
  assert(C.length >= 8 && new Set(C.map(c => c[0])).size === C.length, 'cardápios de ' + k);
  for (const c of C) { assert(pl.includes(c[0]) !== !!c[5], k + ': lugar de ' + c[0]); assert('bml'.includes(c[1]) && c[2], c[0]); for (const x of (c[2] + ';' + c[3]).split(';')) assert(x.length < 100 && !/\$|\d,\d+$/.test(x), c[0] + ': ' + x); }
  for (const a in window.ANTES[k]) assert(a === '*' || sh.includes(a), k + ': atração ' + a);
  for (const r of E.RIDES) if ([2, 4].includes(r.bag)) assert(/^Sim/.test(window.ANTES[k][r.short].d), 'detector em ' + r.short);
  assert(window.DICAS[k].every(d => d[2] && /^https:/.test(d[3])), 'dicas de ' + k);
}
console.log('Cardápios, lockers e dicas: OK');
