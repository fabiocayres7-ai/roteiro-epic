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
const late = E.plan(items(1), { ...base, start: 1290 }); assert(late.missed.length > 0); 
assert.equal(E.plan([], { ...base }).stops.length, 0);
console.log('\nOK');
