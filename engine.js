// Motor do roteiro: previsão de fila + otimização da ordem. Sem DOM, roda também no Node (teste.js).
(function (root) {
  const PARKS = root.PARKS || require('./parks.js');
  const MEAL = { id: 'almoco', meal: 1, name: 'Pausa para comer', short: 'Comer', dur: 45, pri: 1 };
  // o parque em uso; Engine.use(id) troca tudo de uma vez
  let PARK, LANDS, RIDES, SHOWS, ITEMS, byId;
  function use(id) {
    PARK = PARKS[id]; ({ lands: LANDS, rides: RIDES, shows: SHOWS } = PARK);
    ITEMS = [...RIDES, ...SHOWS, MEAL]; byId = Object.fromEntries(ITEMS.map(i => [i.id, i]));
    Object.assign(api, { PARK, LANDS, RIDES, SHOWS, ITEMS, byId });
  }
  const times = (it, ctx) => ctx.showTimes ? ctx.showTimes[it.id] || [] : it.times || [];
  const SLACK = 5; // folga depois de cada atração: sair pela loja, guardar mochila, reunir o grupo
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  function meters(a, b) {
    const k = Math.PI / 180, x = (b[1] - a[1]) * k * Math.cos((a[0] + b[0]) / 2 * k), y = (b[0] - a[0]) * k;
    return Math.hypot(x, y) * 6371000;
  }
  // No Epic as áreas só se ligam pelo Celestial Park (hub): trocar de área passa pelos dois portais.
  function walk(a, b) {
    if (!a || !b || a.at === b.at) return 0;
    let m = !PARK.hub || a.land === b.land ? meters(a.at, b.at)
      : (() => {
        const p = [a.at]; if (a.land !== PARK.hub) p.push(LANDS[a.land].gate);
        if (b.land !== PARK.hub) p.push(LANDS[b.land].gate); p.push(b.at);
        let s = 0; for (let i = 1; i < p.length; i++) s += meters(p[i - 1], p[i]); return s;
      })();
    return Math.max(1, Math.round(m * (PARK.hub ? 1.25 : 1.4) / 65));
  }
  function typical(r, t, day) {
    const { open, close, busy } = day, L = close - open, c = busy ? r.curve.map((v, i) => v * busy[i]) : r.curve;
    const xs = [open, open + 60, open + 120, open + L * .33, open + L * .52, open + L * .7, close - 120, close - 30];
    for (let i = 1; i < xs.length; i++) if (xs[i] <= xs[i - 1]) xs[i] = xs[i - 1] + 1;
    if (t <= xs[0]) return r.avg * c[0];
    for (let i = 1; i < xs.length; i++) if (t <= xs[i]) return r.avg * (c[i - 1] + (c[i] - c[i - 1]) * (t - xs[i - 1]) / (xs[i] - xs[i - 1]));
    return r.avg * c[7];
  }
  // média esperada no dia: com a correção de dia cheio, quando houver
  const mean = (r, ctx) => r.avg * ctx.crowd * (ctx.day.busy ? ctx.day.busy.reduce((a, b) => a + b, 0) / 8 : 1);
  // ctx: {day:{open,close,early,busy}, crowd, live:{id:{status,wait,single,express}}, liveAt, now, sr, express, showTimes}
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
  // fila individual sem tempo informado: só uma faixa sobre a fila normal, provisória (médias de Paris e guias). Não entra no roteiro.
  // r.sr: 1 = costuma ter, 2 = só às vezes (sem estimativa). r.srf = faixa própria do brinquedo, quando houver medições
  function singleRange(r, l) {
    if (r.sr !== 1 || !l || l.status !== 'OPERATING' || !l.sq || l.single != null || !(l.wait >= 15)) return null;
    const [a, b] = r.srf || [.25, .75], r5 = v => Math.round(v / 5) * 5, lo = Math.max(5, r5(l.wait * a));
    return [lo, Math.max(lo + 5, r5(l.wait * b))];
  }
  function run(order, ctx) {
    let t = ctx.start, pos = ctx.pos, cost = 0; const stops = [], missed = [];
    for (const it of order) {
      if (it.meal) {
        const early = Math.max(0, ctx.meal - 45 - t), late = Math.max(0, t - ctx.meal - 45);
        if (t + it.dur > ctx.day.close) { missed.push(it); cost += 1000; continue; }
        cost += (early + late) * 3; stops.push({ it, walk: 0, arrive: t, wait: 0, begin: t, end: t + it.dur }); t += it.dur; continue;
      }
      const wk = ctx.memo && !it.anywhere && ((ctx.memo[pos.id || '@'] ??= {}).w ??= {}), w = it.anywhere ? 0 : wk ? wk[it.id] ??= walk(pos, it) : walk(pos, it); let a = t + w, q;
      if (it.show) {
        const s = times(it, ctx).find(x => x >= a + 10);
        if (s == null || s > ctx.day.close) { missed.push(it); cost += it.p === 2 ? 1000 : 300; continue; }
        q = s - a;
      } else {
        if (a > ctx.day.close) { missed.push(it); cost += it.p === 2 ? 1000 : 300; continue; }
        const m = ctx.memo && (ctx.memo[it.id] ??= {}); q = m ? m[a] ??= wait(it, a, ctx) : wait(it, a, ctx);
      }
      // imperdíveis mais cedo em caso de empate; nada de deixar para a última meia hora
      cost += w * 1.2 + q + (it.p === 2 ? (a - ctx.start) * .03 : 0) + Math.max(0, a - ctx.day.close + 30);
      stops.push({ it, walk: w, arrive: a, wait: q, begin: a + q, end: a + q + it.dur });
      t = a + q + it.dur + SLACK; if (!it.anywhere) pos = it; // compromisso sem lugar: continua de onde estava
    }
    return { cost, stops, missed, end: stops.length ? stops[stops.length - 1].end : t };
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
    ctx.liveCrowd = liveCrowd(ctx); ctx.memo = {}; // mesma atração no mesmo minuto: calcula a fila uma vez só
    if (opt.force && items.some(i => i.id === opt.force)) return { ...optimize(items, ctx, opt.force), alts: [] };
    let best = optimize(items, ctx);
    const alts = [];
    if (opt.alts && best.stops.length) {
      for (const it of items) if (!it.meal && it.id !== best.stops[0].it.id) {
        const l = ctx.live && ctx.live[it.id]; if (!it.show && l && l.status !== 'OPERATING') continue;
        const p = optimize(items, ctx, it.id, 2); if (p.stops[0] && p.stops[0].it.id === it.id) alts.push({ it, extra: Math.max(0, Math.round(p.cost - best.cost)), stop: p.stops[0], p });
      }
      // a busca é aproximada: se começar por outra deu um dia melhor, essa vira a sugestão
      const top = alts.reduce((a, b) => b.p.cost < a.p.cost ? b : a, { p: best });
      if (top.it) {
        const old = best; best = top.p; alts.splice(alts.indexOf(top), 1);
        if (!old.stops[0].it.meal) alts.push({ it: old.stops[0].it, stop: old.stops[0], p: old });
        for (const a of alts) a.extra = Math.max(0, Math.round(a.p.cost - best.cost));
      }
      // evita trocar a sugestão a cada atualização por diferença pequena
      const keep = alts.find(a => a.it.id === opt.prev && a.extra <= 6);
      if (keep) {
        const old = best; alts.splice(alts.indexOf(keep), 1);
        if (!old.stops[0].it.meal) alts.push({ it: old.stops[0].it, extra: 0, stop: old.stops[0], p: old });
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
  // ---- tempo (Open-Meteo). A chuva de cada linha é a da hora que termina nela: guarda na hora em que ela começa
  function readWx(j) {
    const h = j.hourly, out = {};
    for (let i = 0; i < h.time.length - 1; i++) {
      const [d, t] = h.time[i].split('T'), n = i + 1; if (h.temperature_2m[i] == null || h.precipitation_probability[n] == null) continue;
      (out[d] ??= []).push({ t: +t.slice(0, 2) * 60, c: Math.round(h.temperature_2m[i]), p: h.precipitation_probability[n], mm: h.precipitation[n] || 0, k: h.weather_code[n], v: Math.round(h.wind_gusts_10m[n] || 0) });
    }
    return out;
  }
  // períodos com 30% ou mais de chance de chuva entre from e to
  function rainSpans(hs, from, to) {
    const out = [];
    for (const h of hs || []) {
      if (h.t + 60 <= from || h.t >= to || (h.p < 30 && h.mm < .5)) continue;
      const l = out[out.length - 1], s = l && l.b === h.t ? l : (out.push({ a: h.t, b: h.t, p: 0, mm: 0, raio: false }), out[out.length - 1]);
      s.b = h.t + 60; s.p = Math.max(s.p, h.p); s.mm += h.mm; s.raio ||= h.k >= 95;
    }
    return out;
  }
  const api = { PARKS, readWx, rainSpans, use, times, MEAL, walk, meters, typical, mean, wait, singleRange, plan, forecast, liveCrowd, run };
  use('epic');
  if (typeof module !== 'undefined') module.exports = api; else root.Engine = api;
})(this);
