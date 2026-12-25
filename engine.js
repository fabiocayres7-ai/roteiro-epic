// Motor do roteiro: previsão de fila + otimização da ordem. Sem DOM, roda também no Node (teste.js).
(function (root) {
  const LANDS = {
    celestial: { name: 'Celestial Park', gate: [28.4405, -81.4477] },
    nintendo: { name: 'Super Nintendo World', gate: [28.4396, -81.4480] },
    dark: { name: 'Dark Universe', gate: [28.4402, -81.4492] },
    berk: { name: 'Ilha de Berk', gate: [28.4405, -81.4465] },
    potter: { name: 'Ministério da Magia', gate: [28.4418, -81.4478] },
  };
  // avg = espera média em 2026 (min). curve = quanto a fila foge da média em 8 pontos do dia:
  // abertura, +1h, +2h, almoço, meio da tarde, fim da tarde, 2h antes de fechar, 30 min antes de fechar.
  const RIDES = [
    { id: 'dbc4f0d8-fdef-4dfc-a1c2-33917f742f40', name: 'Harry Potter and the Battle at the Ministry', short: 'Ministry', land: 'potter', at: [28.4429, -81.44809], avg: 92, dur: 15, min: 102, sr: 1, early: 1, pri: 2, curve: [.35, .9, 1.2, 1.15, 1.1, 1.05, .75, .5], xy: [180, 50] },
    { id: 'dd8c015d-511f-47d4-b98b-18ce15735588', name: 'Mine-Cart Madness', short: 'Mine-Cart', land: 'nintendo', at: [28.438084, -81.448769], avg: 100, dur: 6, min: 102, sr: 1, early: 1, pri: 2, curve: [.4, .95, 1.25, .95, 1.1, 1.1, .85, .6], xy: [108, 318] },
    { id: '447033ce-ee1f-4cca-bb12-47d22583ac12', name: 'Stardust Racers', short: 'Stardust', land: 'celestial', at: [28.441622, -81.447095], avg: 25, dur: 5, min: 122, sr: 1, pri: 2, curve: [.3, .7, 1.1, 1.2, 1.2, 1.1, .9, .7], xy: [222, 152] },
    { id: '43df71bf-aa7c-46c0-925c-46f69d8bf23f', name: "Mario Kart: Bowser's Challenge", short: 'Mario Kart', land: 'nintendo', at: [28.43875, -81.44783], avg: 50, dur: 8, min: 102, sr: 1, pri: 2, curve: [.8, 1.4, 1.4, 1.2, 1, .9, .6, .4], xy: [252, 318] },
    { id: '1fda5e1f-8712-4165-a81d-ad74eef3e8ee', name: 'Monsters Unchained: The Frankenstein Experiment', short: 'Monsters', land: 'dark', at: [28.44035, -81.45029], avg: 20, dur: 10, min: 122, sr: 1, pri: 2, curve: [.3, .7, 1.2, 1.3, 1.2, 1, .8, .5], xy: [46, 150] },
    { id: 'eaca831d-bcbb-4a1e-9bf0-6ea97ccc88e0', name: 'Curse of the Werewolf', short: 'Werewolf', land: 'dark', at: [28.43995, -81.45002], avg: 40, dur: 5, min: 102, sr: 1, pri: 1, curve: [.25, .8, 1.2, 1.3, 1.25, 1.1, .8, .5], xy: [46, 218] },
    { id: 'c6b1b8cf-55ef-416c-b00d-e469993617b0', name: "Hiccup's Wing Gliders", short: 'Hiccup', land: 'berk', at: [28.44114, -81.44518], avg: 36, dur: 5, min: 102, pri: 2, curve: [.35, .9, 1.25, 1.2, 1.15, 1.05, .8, .6], xy: [318, 122] },
    { id: '76caa8d0-f54b-4601-9d57-a7f1ddc02af4', name: "Dragon Racer's Rally", short: 'Rally', land: 'berk', at: [28.44122, -81.44549], avg: 30, dur: 4, min: 122, pri: 1, curve: [.3, .9, 1.2, 1.2, 1.15, 1.05, .8, .6], xy: [318, 184] },
    { id: '00feb57b-4fcc-48bc-9490-c9af71f30c1c', name: "Yoshi's Adventure", short: 'Yoshi', land: 'nintendo', at: [28.43904, -81.44817], avg: 30, dur: 6, min: 87, pri: 1, curve: [.6, 1.3, 1.35, 1.2, 1.05, .9, .6, .4], xy: [180, 284] },
    { id: '281bc9e6-b208-4a70-85d2-0fb749c7658b', name: 'Fyre Drill', short: 'Fyre Drill', land: 'berk', at: [28.44061, -81.44545], avg: 10, dur: 6, min: 0, pri: 1, curve: [.4, .7, 1.1, 1.3, 1.3, 1.1, .8, .5], xy: [318, 246] },
    { id: '07143999-bacd-475f-a00b-8cc476204aff', name: 'Constellation Carousel', short: 'Carousel', land: 'celestial', at: [28.44033, -81.44805], avg: 9, dur: 4, min: 0, pri: 1, curve: [.4, .6, .9, 1, 1.1, 1.2, 1.3, 1], xy: [150, 188] },
    { id: '0c6a9af8-c006-4849-8475-1a6925e8f7d4', name: 'Bowser Jr. Challenge', short: 'Bowser Jr.', land: 'nintendo', at: [28.439046, -81.447956], avg: 10, dur: 6, min: 0, pri: 0, curve: [.5, .9, 1.2, 1.2, 1.1, 1, .8, .6], xy: [180, 340] },
    { id: '9d47d7fe-ff0d-4a52-bf9d-1e07436aa22c', name: 'Meet Toothless and Friends', short: 'Toothless', land: 'berk', at: [28.44, -81.44511], avg: 50, dur: 4, min: 0, pri: 0, curve: [.4, .9, 1.2, 1.2, 1.1, 1, .7, .5] },
  ];
  const h = (...a) => a.map(s => { const [x, y] = s.split(':'); return x * 60 + +y; });
  // times = horários de 25/12/2026, usados só quando o dia escolhido ainda não tem horário publicado.
  const SHOWS = [
    { id: 'e3dd1ecd-f674-4aa7-83d9-9c7b4a8c886d', show: 1, name: 'The Untrainable Dragon', short: 'Untrainable Dragon', land: 'berk', at: [28.44004, -81.44463], dur: 25, pri: 1, times: h('11:10', '12:00', '12:50', '13:40', '14:30', '15:40', '16:30', '17:20', '18:10', '19:00') },
    { id: '9c409ec9-a805-456c-96fc-d867cc5bc81b', show: 1, name: 'Le Cirque Arcanus', short: 'Cirque Arcanus', land: 'potter', at: [28.44284, -81.44758], dur: 25, pri: 1, times: h('10:30', '11:20', '12:10', '12:55', '13:40', '14:25', '15:10', '15:55', '16:40', '17:25', '18:15', '19:05') },
    { id: '4cd6ac88-3945-49bb-ad20-2ce04a3f9628', show: 1, name: 'Encontro com Mario e Luigi', short: 'Mario e Luigi', land: 'nintendo', at: [28.43913, -81.44807], dur: 15, pri: 0, times: h('10:20', '11:20', '12:20', '13:40', '14:40', '15:40', '16:40', '18:00', '19:00', '20:00', '21:00') },
    { id: 'f6dc44e3-02f4-414d-9adc-c3c342efa275', show: 1, name: 'Encontro com a Princesa Peach', short: 'Peach', land: 'nintendo', at: [28.439343, -81.447997], dur: 15, pri: 0, times: h('10:40', '11:40', '12:40', '14:00', '15:00', '16:00', '17:00', '18:20', '19:20', '20:20') },
  ];
  const MEAL = { id: 'almoco', meal: 1, name: 'Pausa para comer', short: 'Comer', dur: 45, pri: 1 };
  const ITEMS = [...RIDES, ...SHOWS, MEAL];
  const byId = Object.fromEntries(ITEMS.map(i => [i.id, i]));
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  function meters(a, b) {
    const k = Math.PI / 180, x = (b[1] - a[1]) * k * Math.cos((a[0] + b[0]) / 2 * k), y = (b[0] - a[0]) * k;
    return Math.hypot(x, y) * 6371000;
  }
  // As áreas só se ligam pelo Celestial Park: trocar de área passa pelos dois portais.
  function walk(a, b) {
    if (!a || !b || a.at === b.at) return 0;
    let m = a.land === b.land ? meters(a.at, b.at)
      : (() => {
        const p = [a.at]; if (a.land !== 'celestial') p.push(LANDS[a.land].gate);
        if (b.land !== 'celestial') p.push(LANDS[b.land].gate); p.push(b.at);
        let s = 0; for (let i = 1; i < p.length; i++) s += meters(p[i - 1], p[i]); return s;
      })();
    return Math.max(1, Math.round(m * 1.25 / 65));
  }
  function typical(r, t, day) {
    const { open, close } = day, L = close - open;
    const xs = [open, open + 60, open + 120, open + L * .33, open + L * .52, open + L * .7, close - 120, close - 30];
    for (let i = 1; i < xs.length; i++) if (xs[i] <= xs[i - 1]) xs[i] = xs[i - 1] + 1;
    if (t <= xs[0]) return r.avg * r.curve[0];
    for (let i = 1; i < xs.length; i++) if (t <= xs[i]) return r.avg * (r.curve[i - 1] + (r.curve[i] - r.curve[i - 1]) * (t - xs[i - 1]) / (xs[i] - xs[i - 1]));
    return r.avg * r.curve[7];
  }
  // ctx: {day:{open,close,early}, crowd, live:{id:{status,wait,single,express}}, liveAt, now, sr, express, showTimes}
  function liveCrowd(ctx) {
    if (!ctx.live) return ctx.crowd;
    const q = RIDES.map(r => { const l = ctx.live[r.id]; return l && l.status === 'OPERATING' && l.wait != null && r.avg >= 20 ? (l.wait + 5) / (typical(r, ctx.liveAt, ctx.day) + 5) : null; }).filter(x => x != null).sort((a, b) => a - b);
    return q.length < 3 ? ctx.crowd : clamp(q[q.length >> 1], .3, 2.5);
  }
  function wait(r, t, ctx) {
    const base = typical(r, t, ctx.day), l = ctx.live && ctx.live[r.id], c = ctx.liveCrowd ?? ctx.crowd;
    let w = base * c, delay = 0;
    if (l) {
      const dt = Math.max(0, t - ctx.liveAt);
      if (l.status === 'OPERATING' && l.wait != null) {
        const k = Math.exp(-dt / 90), ratio = clamp((l.wait + 3) / (typical(r, ctx.liveAt, ctx.day) + 3), .1, 5);
        w = dt < 10 ? l.wait : base * (ratio * k + c * (1 - k));
      } else if (l.status === 'DOWN' || l.status === 'CLOSED') delay = Math.max(0, ctx.liveAt + (l.status === 'DOWN' ? 40 : 60) - t);
      const dtNow = dt < 30;
      if (ctx.express && l.express != null) w = dtNow ? l.express : Math.min(w, l.express * 1.2);
      else if (ctx.sr && r.sr && l.single != null) w = dtNow ? l.single : Math.min(w, l.single * 1.2);
    }
    return Math.round(w + delay);
  }
  function run(order, ctx) {
    let t = ctx.start, pos = ctx.pos, cost = 0; const stops = [], missed = [];
    for (const it of order) {
      if (it.meal) {
        const early = Math.max(0, ctx.meal - 45 - t), late = Math.max(0, t - ctx.meal - 45);
        if (t + it.dur > ctx.day.close) { missed.push(it); continue; }
        cost += (early + late) * 3; stops.push({ it, walk: 0, arrive: t, wait: 0, begin: t, end: t + it.dur }); t += it.dur; continue;
      }
      const w = walk(pos, it); let a = t + w, q, idle = 0;
      if (it.show) {
        const times = (ctx.showTimes && ctx.showTimes[it.id]) || it.times, s = times.find(x => x >= a + 10);
        if (s == null || s > ctx.day.close) { missed.push(it); cost += it.p === 2 ? 1000 : 300; continue; }
        q = s - a;
      } else {
        const l = ctx.live && ctx.live[it.id], running = l && l.status === 'OPERATING' && a - ctx.liveAt < 20;
        if (a < ctx.day.open && !it.early && !running) idle = ctx.day.open - a;
        if (a + idle > ctx.day.close) { missed.push(it); cost += it.p === 2 ? 1000 : 300; continue; }
        q = idle + wait(it, a + idle, ctx);
      }
      // imperdíveis mais cedo em caso de empate; nada de deixar para a última meia hora
      cost += w * 1.2 + q + (it.p === 2 ? (a - ctx.start) * .03 : 0) + Math.max(0, a - ctx.day.close + 30);
      stops.push({ it, walk: w, arrive: a, wait: q, begin: a + q, end: a + q + it.dur });
      t = a + q + it.dur; pos = it;
    }
    return { cost, stops, missed, end: t };
  }
  function optimize(items, ctx, first, tries = 5) {
    let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    const fixed = first ? items.filter(i => i.id === first) : [], rest = items.filter(i => i.id !== first);
    const ev = o => run([...fixed, ...o], ctx);
    let best = null, bestO = rest;
    for (let s = 0; s < tries; s++) {
      // começa por inserção gulosa e depois melhora movendo e trocando paradas
      let o = [];
      const src = [...rest].sort((a, b) => s ? rnd() - .5 : (b.avg || 30) - (a.avg || 30));
      for (const it of src) {
        let bc = Infinity, bo;
        for (let i = 0; i <= o.length; i++) { const n = [...o.slice(0, i), it, ...o.slice(i)], c = ev(n).cost; if (c < bc) { bc = c; bo = n; } }
        o = bo;
      }
      let c = ev(o).cost, go = true;
      while (go) {
        go = false;
        for (let i = 0; i < o.length; i++) for (let j = 0; j < o.length; j++) if (i !== j) {
          const mv = [...o], [x] = mv.splice(i, 1); mv.splice(j, 0, x);
          let n = mv, nc = ev(mv).cost;
          if (i < j) { const sw = [...o];[sw[i], sw[j]] = [sw[j], sw[i]]; const sc = ev(sw).cost; if (sc < nc) { n = sw; nc = sc; } }
          if (nc < c - .5) { o = n; c = nc; go = true; }
        }
      }
      if (!best || c < best.cost - .5) { best = ev(o); bestO = o; }
    }
    best = best || ev(bestO);
    return best;
  }
  function plan(items, ctx, opt = {}) {
    ctx.liveCrowd = liveCrowd(ctx);
    if (opt.force && items.some(i => i.id === opt.force)) return { ...optimize(items, ctx, opt.force), alts: [] };
    let best = optimize(items, ctx);
    const alts = [];
    if (opt.alts && best.stops.length) {
      for (const it of items) if (!it.meal && it.id !== best.stops[0].it.id) {
        const l = ctx.live && ctx.live[it.id]; if (!it.show && l && l.status !== 'OPERATING') continue;
        const p = optimize(items, ctx, it.id, 2); if (p.stops[0] && p.stops[0].it.id === it.id) alts.push({ it, extra: Math.max(0, Math.round(p.cost - best.cost)), stop: p.stops[0], p });
      }
      // evita trocar a sugestão a cada atualização por diferença pequena
      const keep = alts.find(a => a.it.id === opt.prev && a.extra <= 6);
      if (keep) {
        const old = best; alts.splice(alts.indexOf(keep), 1);
        if (!old.stops[0].it.meal) alts.push({ it: old.stops[0].it, extra: 0, stop: old.stops[0] });
        best = keep.p;
      }
      alts.sort((a, b) => a.extra - b.extra || a.stop.wait - b.stop.wait);
    }
    return { ...best, alts };
  }
  function forecast(r, ctx, from) {
    const out = []; for (let t = Math.ceil(Math.max(from, ctx.day.open) / 60) * 60; t < ctx.day.close; t += 60) out.push({ t, w: wait(r, t, ctx) });
    return out;
  }
  const api = { LANDS, RIDES, SHOWS, MEAL, ITEMS, byId, walk, meters, typical, wait, plan, forecast, liveCrowd, run };
  if (typeof module !== 'undefined') module.exports = api; else root.Engine = api;
})(this);
