{
  const root = window, E = Engine, API = 'https://api.themeparks.wiki/v1/entity/', KEY = 'epic1';
  const demo = new URLSearchParams(location.search).get('demo');
  const $ = s => document.querySelector(s), esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
  const st = Object.assign({ pri: {}, height: 0, sr: false, express: false, early: false, meal: '12:30', sort: 'fila', mapMode: 'fila', park: 'epic', parks: {} }, load(), { tab: 'mapa' });
  // cada parque guarda o próprio dia; o que veio da versão só com o Epic vai para ele
  const PER_PARK = ['done', 'snooze', 'crowd', 'hist', 'date', 'pos', 'force', 'prev', 'days', 'shows', 'lastLive'];
  if (!st.parks || typeof st.parks !== 'object') st.parks = {};
  if (!st.parks.epic) { st.parks.epic = {}; for (const k of PER_PARK) if (st[k] != null) st.parks.epic[k] = st[k]; }
  for (const k of PER_PARK) delete st[k];
  if (!E.PARKS[st.park]) st.park = 'epic';
  const isObj = x => x && typeof x === 'object' && !Array.isArray(x);
  if (!isObj(st.pri)) st.pri = {};
  for (const k in st.parks) { const x = st.parks[k]; if (!isObj(x)) { delete st.parks[k]; continue; } for (const f of ['done', 'snooze', 'crowd', 'hist', 'days', 'shows', 'lastLive', 'wx']) if (f in x && !isObj(x[f])) delete x[f]; }
  st.fix = (Array.isArray(st.fix) ? st.fix : []).filter(f => isObj(f) && E.PARKS[f.park] && f.a >= 0); if (!isObj(st.car)) st.car = null;
  let ps; // estado do parque aberto
  const save = () => { if (!demo) try { localStorage.setItem(KEY, JSON.stringify(st)); } catch { } };

  // ---- tempo: sempre no fuso de Orlando
  const parkTime = d => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d).map(x => [x.type, x.value])); return { date: `${p.year}-${p.month}-${p.day}`, min: p.hour * 60 + +p.minute }; };
  const demoStart = Date.now(), now = () => { const t = parkTime(new Date()); if (demo) t.min = 800 + Math.floor((Date.now() - demoStart) / 60000); return t; };
  const hm = t => { t = Math.round(t); return `${Math.floor(t / 60) % 24}:${String(t % 60).padStart(2, '0')}`; };
  const dayName = d => new Date(d + 'T12:00:00Z').toLocaleDateString('pt-BR', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).replace(/\./g, '');
  const isBusy = d => { const m = d.slice(5); return m >= '12-20' || m <= '01-03'; };

  // ---- dados
  let ENTRANCE, days, live, liveStamp, shows, err = '', loading = 0, turn = 0, gps = null, result = null, pick = null;
  function openPark(id) {
    st.park = id; E.use(id); ps = demo ? { done: {}, snooze: {}, crowd: {}, hist: {} } : st.parks[id] = Object.assign({ done: {}, snooze: {}, crowd: {}, hist: {} }, st.parks[id]);
    ENTRANCE = { land: E.PARK.first, at: E.PARK.entrance }; days = ps.days || {}; shows = ps.shows || {}; live = null; liveStamp = 0; gps = null; result = null; err = '';
    if (ps.lastLive) ({ live, stamp: liveStamp } = ps.lastLive);
    focus = null; layer = ''; stopRota();
  }
  function readSchedule(s) {
    const out = {};
    for (const x of s.schedule || []) {
      const a = parkTime(new Date(x.openingTime)), b = parkTime(new Date(x.closingTime)), d = out[x.date] ??= {};
      if (x.type === 'OPERATING') { d.open = a.min; d.close = b.min <= a.min ? b.min + 1440 : b.min; } else if (x.type === 'EXTRA_HOURS') d.early = Math.min(d.early ?? 9999, a.min);
      else if (x.type === 'TICKETED_EVENT' && x.description === 'Early Entry') d.early = Math.min(d.early ?? 9999, a.min); // hóspedes da Disney
      if (x.type === 'OPERATING' && E.PARK.disney) { const p = {}; for (const y of x.purchases || []) { const v = y.price?.amount; if (Number.isFinite(v)) p[y.name.replace(/^Lightning Lane (for )?/, '')] = Math.round(v / 100); } if (Object.keys(p).length) d.ll = p; }
    }
    for (const k in out) { if (out[k].open == null) delete out[k]; else if (!(out[k].early < out[k].open)) delete out[k].early; }
    return out;
  }
  function readLive(j) {
    const out = {}, sh = {};
    for (const x of j.liveData || []) {
      if (!E.byId[x.id]) continue;
      const q = x.queue || {}, n = v => Number.isFinite(v?.waitTime) ? v.waitTime : null;
      out[x.id] = { status: x.status, wait: n(q.STANDBY), single: n(q.SINGLE_RIDER), sq: !!q.SINGLE_RIDER, express: n(q.PAID_STANDBY) };
      const ll = q.PAID_RETURN_TIME || q.RETURN_TIME; if (ll && E.PARK.disney) out[x.id].ll = readLL(ll, !!q.PAID_RETURN_TIME);
      for (const s of x.showtimes || []) { if (!s.startTime) continue; const t = parkTime(new Date(s.startTime)); ((sh[t.date] ??= {})[x.id] ??= []).push(t.min); }
    }
    for (const d in sh) for (const i in sh[d]) sh[d][i].sort((a, b) => a - b);
    return { out, sh };
  }
  // Lightning Lane (Disney): t = começo da próxima janela de volta; null com end = acabou por hoje
  function readLL(x, paid) {
    const t = x.state === 'AVAILABLE' && x.returnStart ? parkTime(new Date(x.returnStart)) : null, v = x.price?.amount;
    return { paid, end: x.state === 'FINISHED', t: t && t.date === now().date ? t.min : null, usd: Number.isFinite(v) ? Math.round(v / 100) : null };
  }
  const get = async p => { const c = new AbortController(), t = setTimeout(() => c.abort(), 8000); try { const r = await fetch(API + E.PARK.api + '/' + p, { cache: 'no-store', signal: c.signal }); if (!r.ok) throw Error(r.status); return await r.json(); } finally { clearTimeout(t); } };
  function demoLive() {
    const d = today(), f = [.35, 1.1, .8, 1.3, .6, 1, 1.4, .7, 1.2, 1, 1, .8, 1, .5, 1.1, .9, 1.2, .7]; live = {};
    E.RIDES.forEach((r, i) => live[r.id] = { status: i === 1 ? 'DOWN' : 'OPERATING', wait: i === 1 ? null : Math.round(E.typical(r, now().min, d) * f[i % f.length] / 5) * 5, single: r.sr && i !== 1 && i % 2 === 0 ? 10 : null, sq: !!r.sr, express: null, ll: r.ll ? { paid: r.ll === 2, end: i === 4, t: i === 4 ? null : Math.min(1290, now().min + 25 + i * 35 % 400), usd: r.ll === 2 ? 20 : null } : null });
    liveStamp = Date.now();
  }
  async function refresh() {
    weather(); if (loading) return; const me = loading = ++turn; err = ''; renderTop();
    try {
      if (demo) demoLive();
      else {
        // o horário do parque muda pouco: só busca de novo a cada 3 horas
        const needDays = !days[now().date] || !(Date.now() - ps.daysAt < 3 * 3600000);
        const [l, s] = await Promise.allSettled([get('live'), needDays ? get('schedule') : null]);
        if (me !== turn) return; // trocou de parque no meio
        if (s.status === 'fulfilled' && s.value) { days = readSchedule(s.value); ps.days = days; ps.daysAt = Date.now(); }
        if (l.status === 'rejected') throw l.reason;
        const r = readLive(l.value); live = r.out; Object.assign(shows, r.sh);
        for (const d in shows) if (d < now().date) delete shows[d];
        liveStamp = Date.now(); ps.shows = shows; ps.lastLive = { live, stamp: liveStamp };
        const t = now(); if (ps.hist.date !== t.date) ps.hist = { date: t.date, w: {} };
        if (openNow()) for (const id in live) if (live[id].wait != null) (ps.hist.w[id] ??= []).push([t.min, live[id].wait]);
        for (const id in ps.hist.w) ps.hist.w[id] = ps.hist.w[id].slice(-60);
      }
    } catch { if (me !== turn) return; err = 'Sem conexão com as filas ao vivo.'; }
    loading = 0; save(); compute();
  }
  // ---- previsão do tempo na entrada do parque. Vem à parte: se falhar, as filas continuam
  let wxBusy = '';
  async function weather() {
    const id = st.park, me = ps; if (wxBusy === id || Date.now() - me.wx?.at < 30 * 60000) return;
    if (demo) { me.wx = { at: Date.now(), d: { [now().date]: Array.from({ length: 24 }, (_, i) => ({ t: i * 60, c: 16 + Math.round(8 * Math.sin(Math.max(0, i - 6) / 5.5)), p: i > 14 && i < 17 ? 60 : 5, mm: i > 14 && i < 17 ? 1 : 0, k: i > 14 && i < 17 ? 95 : 2, v: 20 })) } }; return; }
    wxBusy = id; const c = new AbortController(), t = setTimeout(() => c.abort(), 8000), [la, lo] = E.PARK.entrance;
    try {
      const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${la}&longitude=${lo}&hourly=temperature_2m,precipitation_probability,precipitation,weather_code,wind_gusts_10m&timezone=America%2FNew_York&forecast_days=8`, { cache: 'no-store', signal: c.signal }); if (!r.ok) throw 0;
      me.wx = { at: Date.now(), d: E.readWx(await r.json()) }; save(); if (me === ps && result && !$('#dlg').open && !document.activeElement?.matches('input,select')) render();
    } catch { } finally { clearTimeout(t); if (wxBusy === id) wxBusy = ''; }
  }
  // previsão com mais de 12 horas não serve para avisar
  const wxDay = d => Date.now() - ps.wx?.at < 12 * 3600000 && ps.wx.d?.[d] || null;
  const wxHours = d => { const o = demo ? today() : days[d], a = o ? st.early && o.early || o.open : 540, b = o?.close || 1260; return [d === now().date ? Math.max(a, now().min) : a, b]; };
  const rainOn = d => E.rainSpans(wxDay(d), ...wxHours(d));
  const wxInfo = h => h.k >= 95 ? ['raio', 'Trovoada'] : h.p >= 30 || h.mm >= .5 ? ['chuva', 'Pode chover'] : h.k <= 1 ? [h.t >= 420 && h.t < 1080 ? 'sol' : 'lua', 'Céu limpo'] : h.k === 45 || h.k === 48 ? ['nuvem', 'Neblina'] : ['nuvem', h.k === 2 ? 'Algumas nuvens' : 'Nublado'];
  const rainTxt = (s, d) => `${s.p >= 60 ? 'deve chover' : 'pode chover'} ${d === now().date && s.a <= now().min ? `agora, até as ${hm(s.b)}` : `das ${hm(s.a)} às ${hm(s.b)}`}${s.raio ? ', com raios' : ''} (${s.p}%)`;
  const nextDay = d => new Date(Date.parse(d + 'T12:00:00Z') + 864e5).toISOString().slice(0, 10);
  const dayRef = d => d === now().date ? 'Hoje' : d === nextDay(now().date) ? 'Amanhã' : dayName(d);
  // cartão do tempo: resumo do dia, toca para ver hora a hora
  function wxCard(d) {
    const l = wxDay(d); if (!l) return ''; const [a, b] = wxHours(d), h = l.filter(x => x.t + 60 > a && x.t < b), s = rainOn(d); if (!h.length) return '';
    const c = h.map(x => x.c), top = s.length ? s.some(x => x.raio) ? 'raio' : 'chuva' : wxInfo(h[h.length >> 1])[0];
    return `<button class="row" data-wx="${d}"><span class="pic">${ic(top)}</span><span><b>${dayRef(d)}, de ${Math.min(...c)}° a ${Math.max(...c)}°</b><small>${s.length ? s.map(x => rainTxt(x, d)).join('; ').replace(/^./, m => m.toUpperCase()) : `Sem previsão de chuva${d === now().date && a > (days[d]?.open || 0) ? ' até o parque fechar' : ' no horário do parque'}`}</small></span></button>`;
  }
  function wxOpen(d) {
    const l = wxDay(d), ds = Object.keys(ps.wx?.d || {}).filter(x => x >= now().date).slice(0, 7), [a, b] = wxHours(d), h = (l || []).filter(x => x.t + 60 > a && x.t < b), s = rainOn(d), cov = E.RIDES.filter(i => i.indoor && priOf(i) > 0).map(i => i.short);
    $('#dlg').className = ''; $('#dlg').innerHTML = `<h2>Tempo no ${esc(E.PARK.name)}</h2>${l ? `<div class="chips">${ds.map(x => `<button data-wxday="${x}" aria-pressed="${x === d}">${esc(dayRef(x))}${rainOn(x).length ? ic('chuva') : ''}</button>`).join('')}</div>
    ${s.length ? `<p class="note"><b>${s.map(x => rainTxt(x, d)).join('; ').replace(/^./, m => m.toUpperCase())}.</b> Leve capa de chuva. Com raio por perto, os brinquedos ao ar livre param. ${cov.length ? `Cobertas para essa hora: ${esc(cov.join(', '))}.` : 'Este parque não tem brinquedo coberto confirmado: faça os ao ar livre antes.'}</p>` : '<p class="note">Sem previsão de chuva no horário do parque.</p>'}
    ${h.map(x => { const [i, n] = wxInfo(x); return `<div class="wx ${x.p >= 30 || x.mm >= .5 ? 'on' : ''}"><b>${hm(x.t)}</b>${ic(i)}<span>${n}${x.v >= 40 ? `<small>Vento de até ${x.v} km/h</small>` : ''}</span><b>${x.c}°</b><span>${x.p}% <small>chuva</small></span></div>`; }).join('') || '<p>O horário do parque neste dia já passou.</p>'}` : '<p>Não consegui a previsão agora. Confira a internet e toque em Atualizar.</p>'}
    <div class="act" style="margin-top:18px"><button data-do="close">Fechar</button></div>${l ? `<p class="cred">Previsão atualizada às ${hm(parkTime(new Date(ps.wx.at)).min)}. Muda durante o dia. Dados: <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo.com</a>.</p>` : ''}`;
    if (!$('#dlg').open) $('#dlg').showModal(); $('#dlg').scrollTop = 0;
  }
  const today = () => (demo ? { open: 600, close: 1320, early: 540 } : days[now().date]);
  const openNow = () => { const d = today(), t = now().min; return !!d && t >= (st.early && d.early || d.open) && t < d.close; };
  const visitDate = () => {
    const t = now(); if (demo) return t.date;
    const valid = Object.keys(days).filter(d => d > t.date || (d === t.date && t.min < days[d].close)).sort();
    return valid.includes(ps.date) ? ps.date : valid[0] || t.date;
  };
  const isLive = () => openNow() && visitDate() === now().date;
  const doneToday = () => ps.done[visitDate()] || [];
  const vis = i => st.kids ? !!i.kid : !i.extra; // modo Crianças: só o infantil; fora dele, sem os lugares extras
  const priOf = i => st.pri[i.id] ?? (st.kids && i.kid && !i.show ? Math.max(1, i.pri) : i.pri), tooShort = i => st.height && (i.min && st.height < i.min || i.max && st.height > i.max);
  const crowdOf = d => ps.crowd[d] ?? (isBusy(d) ? 1.45 : 1);

  function context(d) {
    const t = now(), crowd = crowdOf(d), day = { ...((demo ? today() : days[d]) || { open: 600, close: 1260 }), busy: crowd >= 1.45 ? E.PARK.busy : null }, lv = isLive();
    const fresh = lv && live && Date.now() - liveStamp < 90 * 60000, start = lv ? t.min : (d === t.date && t.min > day.open ? t.min : st.early && day.early || day.open);
    const last = E.byId[ps.pos], pos = lv && gps ? nearest(gps) : lv && last ? last : ENTRANCE;
    const [h, m] = (st.meal || '12:30').split(':').map(Number);
    return { day, start, now: t.min, pos, meal: h * 60 + m, crowd, live: fresh ? live : null, liveAt: t.min - (Date.now() - liveStamp) / 60000, sr: st.sr, express: st.express, showTimes: shows[d] };
  }
  function nearest(p) { const best = E.RIDES.reduce((a, r) => E.meters(p, r.at) < E.meters(p, a.at) ? r : a); return { land: best.land, at: p }; }
  // fechada de vez no dia, em reforma, ou que a fonte deixou de informar: não entra no roteiro
  const shut = (i, d, lv) => (i.off && d < i.off && !(d < i.from)) || (lv && live && !i.meal && !i.show && !i.play && !demo && (!live[i.id] || live[i.id].status === 'REFURBISHMENT' || (live[i.id].status === 'CLOSED' && now().min > days[d].open + 45)));
  const raining = () => st.rain > Date.now() && isLive();
  const ate = i => i.b - i.a >= 30 ? `, até ${hm(i.b)}` : '';
  const withFix = (items, ctx) => { if (ctx.showTimes) { ctx.showTimes = { ...ctx.showTimes }; for (const i of items) if (i.fix) ctx.showTimes[i.id] = i.times; } return ctx; };
  // ---- compromissos com hora marcada (Lightning Lane, reserva de mesa). Entram no roteiro como parada de horário fixo
  const fixes = d => st.fix.filter(f => f.date === d && f.park === st.park && !(d === now().date && f.b < now().min));
  function fixItem(f) {
    const r = E.byId[f.ref], at = r ? r.at : f.at, times = [], w = r && !r.show ? 10 : 0; for (let t = f.a + w; t <= f.b + w; t += 5) times.push(t);
    return { id: 'fix' + f.id, fix: f.id, ref: f.ref, show: 1, p: 2, pri: 2, name: f.name, short: f.name, dur: f.food ? 60 : r?.dur || 15, land: r ? r.land : at ? nearRide(at).land : E.PARK.first, at: at || ENTRANCE.at, anywhere: !at, times, a: f.a, b: f.b };
  }
  function compute() {
    const d = visitDate(), ctx = context(d), dn = doneToday(), lv = isLive();
    const pool = E.ITEMS.filter(i => (i.meal || vis(i)) && !dn.includes(i.id) && priOf(i) > 0 && !tooShort(i) && !shut(i, d, lv && ctx.live) && !(i.show && !E.times(i, ctx).length) && !(raining() && !i.meal && !i.indoor) && !(i.meal && ctx.start > ctx.meal + 120)).map(i => ({ ...i, p: priOf(i) }));
    for (const f of fixes(d)) {
      const k = pool.findIndex(i => i.id === f.ref); if (k >= 0) pool.splice(k, 1); // já tem hora marcada: não entra duas vezes
      const m = pool.findIndex(i => i.meal); if (m >= 0 && f.food && Math.abs(f.a - ctx.meal) <= 150) pool.splice(m, 1);
      pool.push(fixItem(f));
    }
    const items = lv ? pool.filter(i => !(ps.snooze[i.id] > Date.now())) : pool;
    if (ps.force && !items.some(i => i.id === ps.force)) ps.force = null;
    result = { ...E.plan(items, withFix(items, ctx), { alts: lv, prev: ps.prev, force: ps.force }), ctx, d, lv, all: pool.length, shut: E.RIDES.filter(i => vis(i) && priOf(i) > 0 && !dn.includes(i.id) && shut(i, d, lv && ctx.live)), snoozed: pool.length - items.length };
    ps.prev = lv ? result.stops[0]?.it.id : null; save(); render();
  }

  // ---- imagens: foto real quando há (fotos.js, com crédito); se não, a ilustração da área
  const ART = { 'Mine-Cart': 'mina', 'Werewolf': 'lobo' }, LAND_ART = { celestial: 'celestial', nintendo: 'pistas', dark: 'castelo', berk: 'berk', potter: 'magia' };
  const photos = i => (root.FOTOS || {})[i.ref || i.id] || [];
  const art = i => photos(i)[0] ? `img/f/${photos(i)[0].f}.jpg` : `img/${st.park === 'epic' ? ART[i.short] || LAND_ART[i.land] || 'celestial' : E.PARK.art}.jpg`;
  const thumb = i => st.eco ? '' : i.extra && !photos(i)[0] ? `<span class="pic">${ic('crianca')}</span>` : `<img class="th" src="${art(i).replace('img/f/', 'img/f/s/')}" alt="" width="84" height="68" loading="lazy">`;
  const credit = p => `${p.area ? 'Foto do lugar, não da atração' : 'Foto'}: ${esc(p.by)}, <a href="${esc(p.page)}" target="_blank" rel="noopener">${esc(p.lic)}</a>`;

  // ---- telas
  const cls = w => w == null ? 'soft' : w <= 20 ? 'lo' : w <= 45 ? 'mid' : 'hi';
  const waitNow = r => { const c = result.ctx, l = c.live?.[r.id]; if (r.off && result.d < r.off && !(result.d < r.from)) return { off: 'reforma' }; if (!result.lv) return null; if (i_free(r, l)) return { w: r.play ? 0 : 5, est: true, free: r.play ? 'livre' : 'aberto' }; if (c.live && !l && !demo) return { off: 'fechada' }; if (l && l.status !== 'OPERATING') return { off: l.status === 'DOWN' ? 'parada' : l.status === 'REFURBISHMENT' ? 'reforma' : 'fechada' }; return { w: Math.max(0, E.wait(r, c.now, c)), est: !l || l.wait == null }; };
  const i_free = (r, l) => r.play || (r.nw && (demo || (l?.status === 'OPERATING' && l.wait == null)));
  const delta = r => { const h = ps.hist.date === now().date && ps.hist.w[r.id]; if (!h || h.length < 2) return 0; const l = h[h.length - 1], o = [...h].reverse().find(x => l[0] - x[0] >= 20); return o ? l[1] - o[1] : 0; };
  const trend = r => { const d = delta(r); return d <= -10 ? `, caiu ${-d} min` : d >= 10 ? `, subiu ${d} min` : ''; };
  // a fila de agora contra a normal da mesma atração nesta hora, com a lotação do dia
  const norm = (r, w) => { if (!w || w.off || w.est) return ''; const n = Math.round(E.typical(r, result.ctx.now, result.ctx.day) * result.ctx.crowd), [k, t] = w.w <= n * .75 && n - w.w >= 5 ? ['lo', 'Abaixo do normal'] : w.w >= n * 1.3 && w.w - n >= 10 ? ['hi', 'Acima do normal'] : ['soft', 'Normal']; return `<small class="nv ${k}">${t}${k === 'soft' ? ' para esta hora' : `, que é ${n} min`}</small>`; };
  // próximo Lightning Lane do dia, só com o parque aberto e dado de menos de 20 minutos (some rápido)
  const llNow = r => { const l = r.ll && result.lv && Date.now() - liveStamp < 20 * 60000 && live?.[r.id]; return l && l.status === 'OPERATING' && l.ll && (l.ll.t != null || l.ll.end) ? l.ll : null; };
  const llTxt = r => { const l = llNow(r); return l ? `<small class="ll">Lightning Lane ${l.t != null ? `às ${hm(l.t)}${l.paid && l.usd ? `, US$ ${l.usd}` : ''}` : 'esgotado'}</small>` : ''; };
  const LLKIND = ['', 'Multi Pass', 'Single Pass, vendido à parte', 'Multi Pass'];
  const BAG = ['', 'Bolsa no locker grátis', 'Locker grátis, bolsos vazios', 'Nada solto, locker pago', 'Bolsos vazios, locker grátis 2 h', 'Nada solto'];
  const badges = r => (r.bag ? `<span>${BAG[r.bag]}</span>` : '') + (r.indoor ? '<span>Coberta</span>' : '');
  const best = r => { const c = result.ctx, f = E.forecast(r, c, result.lv ? c.now : c.day.open), n = result.lv && waitNow(r); if (n && !n.off) f.unshift({ t: c.now, w: n.w, now: 1 }); return f.length ? f.reduce((a, b) => b.w < a.w ? b : a) : null; };
  function why(s) {
    const c = result.ctx, r = s.it, out = [];
    if (r.meal) return 'É a hora que você escolheu para comer, e no almoço várias filas estão no pico.';
    if (r.fix) return 'É o seu horário marcado. O roteiro já conta com ele.';
    if (r.show) return `Próxima sessão às ${hm(s.begin)}. Chegue uns 10 minutos antes.`;
    if (ps.force === r.id) out.push('Você escolheu começar por aqui.');
    if (freeOf(r)) { if (s.walk <= 3) out.push('Fica pertinho de você.'); return out.join(' ') || esc(r.about); }
    const later = E.wait(r, Math.min(s.arrive + 90, c.day.close - 30), c), typ = Math.round(E.mean(r, c));
    if (s.wait <= typ * .7) out.push(`Fila de ${s.wait} min, bem abaixo dos ${typ} min esperados para o dia.`);
    if (later >= s.wait + 10) out.push(`Em 1h30 deve subir para uns ${later} min.`);
    if (s.walk <= 3) out.push('Fica pertinho de você.');
    return out.join(' ') || 'É a ordem que soma menos fila e menos caminhada no resto do dia.';
  }
  function renderTop() {
    if (document.activeElement?.id === 'park') return; // não fecha a lista enquanto a pessoa escolhe
    const age = liveStamp ? Math.floor((Date.now() - liveStamp) / 60000) : null, ago = age < 90 ? `${age} min` : `${Math.round(age / 60)} h`, t = now();
    const txt = loading ? `Atualizando…${age > 1 ? ` Na tela, dados de ${ago} atrás.` : ''}` : demo ? 'Demonstração com filas inventadas' : err ? `${err}${age ? ` Dados de ${ago} atrás.` : ''}` : isLive() ? `Ao vivo, atualizado ${age ? `há ${age} min` : 'agora'}` : openNow() ? `Parque aberto. Você está vendo ${dayName(visitDate())}` : `Em Orlando são ${hm(t.min)}, parque fechado`;
    $('#top').innerHTML = `<div class="wrap"><div><h1><select id="park" aria-label="Parque">${Object.entries(E.PARKS).map(([k, p]) => `<option value="${k}" ${k === st.park ? 'selected' : ''}>${p.name}</option>`).join('')}</select></h1><small>${esc(txt)}</small></div><button data-do="${demo ? 'exit' : 'refresh'}">${demo ? 'Sair' : 'Atualizar'}</button></div>${bars()}`; document.documentElement.style.setProperty('--top', $('#top').offsetHeight + 'px');
  }
  const left = m => m < 60 ? `${m} min` : `${Math.floor(m / 60)}h${m % 60 ? String(m % 60).padStart(2, '0') : ''}`;
  // barra fina no alto de todas as telas: o próximo compromisso e, perto do fim, o show da noite ou o fechamento
  function bars() {
    const { date, min: t } = now(), out = [], mine = st.fix.filter(f => f.date === date && t <= f.b).sort((a, b) => a.a - b.a), f = mine[0];
    if (f) out.push(`<button class="bara ${t >= f.a - 15 ? 'ja' : ''}" data-fix="${f.id}"><b>${esc(f.name)}</b> ${t < f.a ? `às ${hm(f.a)}, em ${left(f.a - t)}` : f.food ? `marcado para as ${hm(f.a)}` : `janela aberta até ${hm(f.b)}, faltam ${left(f.b - t)}`}${mine.length > 1 ? ` <i>+${mine.length - 1}</i>` : ''}</button>`);
    // chuva no dia escolhido; de tarde em diante, também a de amanhã
    if (Object.keys(days).length || demo) { const v = visitDate(), w = [v, ...(v === date && t >= 900 ? [nextDay(v)] : [])].find(x => rainOn(x).length), s = w && rainOn(w)[0]; if (s) out.push(`<button class="bara ${w === date && s.a <= t + 60 ? 'ja' : ''}" data-wx="${w}">${ic(s.raio ? 'raio' : 'chuva')}<b>${esc(dayRef(w))}</b> ${rainTxt(s, w)}</button>`); }
    if (openNow()) {
      const n = nightShow(t), c = today().close - t;
      if (n) out.push(`<button class="bara ja" data-ride="${n.s.id}"><b>${esc(n.s.short)}</b> às ${hm(n.t)}, em ${left(n.t - t)}. Hora de pegar lugar</button>`);
      else if (c <= 60) out.push(`<button class="bara" data-tab="agora"><b>Parque fecha</b> às ${hm(today().close)}, em ${left(c)}</button>`);
    }
    return out.join('');
  }
  // fogos e shows da noite que começam nos próximos 45 minutos
  const nightShow = t => E.SHOWS.filter(s => /noturno|fogos/i.test(s.kind) && priOf(s) > 0 && !doneToday().includes(s.id)).flatMap(s => (shows[now().date]?.[s.id] || (demo && s.times) || []).map(x => ({ s, t: x }))).filter(x => x.t > t && x.t - t <= 45).sort((a, b) => priOf(b.s) - priOf(a.s) || a.t - b.t)[0];
  const freeOf = i => i.play ? 'Entrada livre' : i.nw && (!result.lv || waitNow(i)?.free) ? 'Sem fila informada' : '';
  const stopNum = s => freeOf(s.it) ? `<small>${freeOf(s.it).toLowerCase()}</small>` : s.it.meal ? `${s.it.dur} <small>min</small>` : s.it.show ? hm(s.it.a ?? s.begin) : `${s.wait} <small>min</small>`;
  // Mapa: posições reais (norte em cima), afastadas o bastante para caber número e nome.
  const layouts = {};
  function layout() {
    const key = st.park + (st.kids ? '+' : ''); if (layouts[key]) return layouts[key];
    const W = 380, its = [...E.RIDES, ...E.SHOWS].filter(vis), la = its.map(i => i.at[0]), lo = its.map(i => i.at[1]), k = Math.cos(la[0] * Math.PI / 180);
    const minX = Math.min(...lo), maxX = Math.max(...lo), maxY = Math.max(...la), minY = Math.min(...la), H = Math.max(430, Math.min(620, 330 * (maxY - minY) / ((maxX - minX) * k)), its.length * 31);
    const n = its.map(i => { const x = 34 + (i.at[1] - minX) / (maxX - minX) * (W - 68), y = 44 + (maxY - i.at[0]) / (maxY - minY) * (H - 88); return { i, x, y, ox: x, oy: y, w: Math.max(50, i.short.length * 6.1 + 8), h: 61 }; });
    for (let t = 0; t < 700; t++) {
      for (const a of n) { a.x += (a.ox - a.x) * .02; a.y += (a.oy - a.y) * .02; }
      for (let i = 0; i < n.length; i++) for (let j = i + 1; j < n.length; j++) {
        const a = n[i], b = n[j], dx = b.x - a.x || .1, dy = b.y - a.y || .1, px = (a.w + b.w) / 2 - Math.abs(dx), py = (a.h + b.h) / 2 - Math.abs(dy);
        if (px <= 0 || py <= 0) continue;
        if (px < py) { const m = px / 2 * Math.sign(dx); a.x -= m; b.x += m; } else { const m = py / 2 * Math.sign(dy); a.y -= m; b.y += m; }
      }
      for (const a of n) { a.x = Math.min(W - a.w / 2 - 2, Math.max(a.w / 2 + 2, a.x)); a.y = Math.min(H - 34, Math.max(26, a.y)); }
    }
    return layouts[key] = { n, W, H };
  }
  const ICON = {
    crianca: '<circle cx="12" cy="8" r="4.5"/><path d="M10.3 8v.2M13.7 8v.2M10.5 10c1 .8 2 .8 3 0M5 21c.4-4 3-6 7-6s6.6 2 7 6"/>', seta: '<path d="M12 20V5M5.5 11.5 12 5l6.5 6.5"/>',
    sol: '<circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/>', lua: '<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z"/>', nuvem: '<path d="M7 18a4.5 4.5 0 0 1 0-9 5.5 5.5 0 0 1 10.6 1.2A4 4 0 0 1 17 18z"/>', raio: '<path d="M7 14a4 4 0 0 1 0-8 5 5 0 0 1 9.6 1A3.5 3.5 0 0 1 17 14M13 11l-3 5h4l-3 5"/>',
    busca: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>', comida: '<path d="M7 3v18M4 3v5a3 3 0 0 0 6 0V3M17 21V3c-3 1-4 4-4 7 0 2 1 3 4 3"/>', wc: '<circle cx="7" cy="4.5" r="1.8"/><circle cx="17" cy="4.5" r="1.8"/><path d="M7 9v11M4.5 9h5M12 3v18M17 9l-3 7h6zM17 16v4"/>', loja: '<path d="M5 8h14l1 12H4zM9 8a3 3 0 0 1 6 0"/>',
    chuva: '<path d="M7 15a4 4 0 0 1 0-8 5 5 0 0 1 9.6 1A3.5 3.5 0 0 1 17 15M8 18l-1 3M12 18l-1 3M16 18l-1 3"/>', gps: '<circle cx="12" cy="12" r="6"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>', esquema: '<circle cx="6" cy="7" r="3"/><circle cx="17" cy="6" r="3"/><circle cx="12" cy="17" r="3"/>', info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.5v.5"/>', carro: '<path d="M4 16v-4l2-6h12l2 6v4zM4 12h16M6 16v3M18 16v3"/>', x: '<path d="M6 6l12 12M18 6 6 18"/>',
  };
  const ic = n => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${ICON[n]}</svg>`;
  // ---- mapa real: Leaflet + OpenStreetMap. O elemento é um só e volta para a tela a cada desenho, para não perder zoom e posição.
  const TIPO = { c: ['comida', 'Comida'], l: ['loja', 'Loja'], b: ['wc', 'Banheiro'] };
  let L_, mapEl, pins, fitted, fitZ = 0, box = null, focus = null, layer = '';
  const nearRide = at => E.RIDES.reduce((a, r) => E.meters(at, r.at) < E.meters(at, a.at) ? r : a);
  const places = () => [...(root.LUGARES?.[st.park] || []).map(([t, name, a, o]) => ({ t, name, at: [a, o] })), ...E.PARK.wc.map(at => ({ t: 'b', name: 'Banheiro perto de ' + nearRide(at).short, at }))];
  const mins = at => Math.max(1, Math.round(E.meters((result?.ctx.pos || ENTRANCE).at, at) * 1.4 / 65));
  // ---- caminho a pé até um lugar, com as curvas. Com GPS, acompanha a pessoa e refaz se ela sair do caminho
  let rota = null, watch = null, lost = 0;
  const gmaps = at => open(`https://www.google.com/maps/dir/?api=1&travelmode=walking&destination=${at.join(',')}`, '_blank', 'noopener');
  const marks = () => [...[...E.RIDES, ...E.SHOWS].map(i => ({ name: i.short, at: i.at })), ...(root.LUGARES?.[st.park] || []).map(p => ({ name: p[1], at: [p[2], p[3]], w: 1.4 }))];
  const mt = m => m < 15 ? 'poucos passos' : `${Math.round(m / 10) * 10} m`;
  function plot(from) { const r = root.Rota?.route(st.park, from, rota.at); if (!r || r.off > 60) return false; Object.assign(rota, { r, s: Rota.steps(r, marks().filter(m => m.name !== rota.name)), d: 0 }); return true; }
  function stopRota() { if (watch != null) navigator.geolocation.clearWatch(watch); watch = null; rota = null; lost = 0; }
  function go(name, at) {
    stopRota(); const from = result?.ctx.pos || ENTRANCE; rota = { name, at, from: gps ? 'você' : E.byId[ps.pos]?.short || 'entrada' };
    if (!plot(from.at)) { stopRota(); return toast(`Não tenho o caminho até ${name} neste mapa.`, () => gmaps(at), 'Google Maps'); }
    layer = ''; focus = null; if (!st.eco) { st.tab = 'mapa'; if (!realMap()) st.mapa = 'real'; } save(); render(); if (st.eco) stepsOpen(); else fitRota();
    if (navigator.geolocation && !demo) watch = navigator.geolocation.watchPosition(onPos, () => { }, { enableHighAccuracy: true, maximumAge: 4000, timeout: 20000 });
  }
  function onPos(p) {
    if (!rota) return; const q = [p.coords.latitude, p.coords.longitude]; if (p.coords.accuracy > 60 || E.meters(q, ENTRANCE.at) > 1500) return;
    const first = !rota.gps; gps = q; rota.gps = 1; rota.head = p.coords.speed > .4 && Number.isFinite(p.coords.heading) ? p.coords.heading : null;
    let g = Rota.progress(rota.r, q); if (first) rota.from = 'você';
    if (first || g.off > 35) { if (first || ++lost > 1) { lost = 0; if (plot(q)) g = { d: 0, off: 0 }; if (first && !st.eco) fitRota(); } } else lost = 0;
    if (g.off <= 35) rota.d = g.d;
    if (rota.r.m - rota.d < 18) { const n = rota.name; stopRota(); render(); return toast(`Você chegou perto de ${n}. Procure a placa da entrada.`); }
    if (st.tab === 'mapa' && realMap()) { const b = $('.mbot'); if (b) b.innerHTML = rotaCard(); drawPins(); }
  }
  function fitRota() { if (rota && L_ && mapEl.clientHeight) { if (fitted !== st.park) fitPark(); L_.fitBounds(rota.r.line, { paddingTopLeft: [44, 130], paddingBottomRight: [44, 190], maxZoom: 19, animate: false }); } }
  const endTxt = () => rota.r.off > 25 ? `${rota.name} fica a uns ${mt(rota.r.off)} do fim da linha: siga as placas da entrada` : `Chegada: ${rota.name}${rota.s.end ? `, à sua ${rota.s.end}` : ''}`;
  const nextTurn = () => rota.s.turns.find(t => t.d > rota.d + 4);
  const startTxt = () => rota.s.first ? `Saia em direção a ${rota.s.first}` : 'Siga a linha do mapa';
  function rotaCard() {
    const t = nextTurn(), left = rota.r.m - rota.d, k = !t ? 0 : t.side === 'direita' ? 90 : -90;
    return `<div class="next rota"><span class="pic">${ic('seta').replace('class="ic"', `class="ic" style="rotate:${k}deg"`)}</span><span><small>${esc(rota.name)}: ${mt(left)}, ${Math.max(1, Math.round(left / 60))} min</small><b>${t ? `Em ${mt(t.d - rota.d)}, vire à ${t.side}` : left < 40 || !rota.s.turns.length ? `Siga em frente por ${mt(left)}` : `Agora é reto por ${mt(left)}`}</b><small>${esc(t ? t.near ? 'perto de ' + t.near : 'siga a linha do mapa' : endTxt())}</small></span><button data-do="passos">Passos</button><button data-do="fimrota" aria-label="Encerrar caminho">${ic('x')}</button></div>`;
  }
  function stepsOpen() {
    let last = 0; const li = rota.s.turns.map(t => { const x = `<li class="${t.d <= rota.d + 4 ? 'ok' : ''}">${ic('seta').replace('class="ic"', `class="ic" style="rotate:${t.side === 'direita' ? 90 : -90}deg"`)}<span><b>Ande ${mt(t.d - last)} e vire à ${t.side}</b>${t.near ? `<small>Perto de ${esc(t.near)}</small>` : ''}</span></li>`; last = t.d; return x; }).join('');
    $('#dlg').className = ''; $('#dlg').innerHTML = `<h2>Caminho até ${esc(rota.name)}</h2><p class="soft">${mt(rota.r.m)}, uns ${Math.max(1, Math.round(rota.r.m / 60))} min a pé, saindo de ${esc(rota.from === 'você' ? 'onde você está' : rota.from)}.</p><ol class="passos"><li>${ic('gps')}<span><b>${esc(startTxt())}</b></span></li>${li}<li>${ic('info')}<span><b>${esc(`Ande mais ${mt(rota.r.m - last)}`)}</b><small>${esc(endTxt())}</small></span></li></ol><div class="act"><button class="pri" data-do="close">Fechar</button><button data-do="rotagoogle">Abrir no Google Maps</button></div><p class="cred">Caminho calculado pelo mapa do OpenStreetMap. O parque pode fechar passagens em desfiles e obras: se estiver fechado, siga as placas.</p>`;
    if (!$('#dlg').open) $('#dlg').showModal(); $('#dlg').scrollTop = 0;
  }
  const realMap = () => st.mapa !== 'esquema' && !!root.L;
  function mountMap() {
    const slot = $('#mapslot'); if (!slot) return;
    if (!mapEl) {
      mapEl = document.createElement('div'); mapEl.id = 'mapa'; slot.append(mapEl);
      L_ = L.map(mapEl, { zoomControl: false, zoomSnap: .25, minZoom: 14, maxZoom: 20, attributionControl: false });
      L.control.attribution({ prefix: false, position: 'bottomleft' }).addTo(L_);
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxNativeZoom: 19, maxZoom: 20, detectRetina: true, crossOrigin: true, keepBuffer: 1, attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>' }).addTo(L_);
      pins = L.layerGroup().addTo(L_); L_.on('zoomend', drawPins);
      new ResizeObserver(() => { if (mapEl.isConnected && mapEl.clientHeight) { L_.invalidateSize({ pan: false }); if (!fitted) fitPark(); } }).observe(mapEl);
    } else slot.append(mapEl);
    if (fitted !== st.park) fitPark(); else drawPins();
  }
  function fitPark() {
    if (!mapEl.clientHeight) return; fitted = st.park;
    L_.fitBounds([...E.RIDES, ...E.SHOWS].map(i => i.at), { paddingTopLeft: [40, 126], paddingBottomRight: [64, 176], animate: false }); fitZ = L_.getZoom();
    // área livre da tela com o parque inteiro à vista: os marcadores não saem dela
    const o = L_.getPixelBounds().min, W = mapEl.clientWidth, H = mapEl.clientHeight; box = [o.x + 4, o.y + 122 + 18, o.x + W - 4, o.y + H - 118 - 36]; drawPins();
  }
  function drawPins() {
    if (!result || !mapEl?.isConnected || fitted !== st.park) return; pins.clearLayers();
    const z = L_.getZoom(), dn = doneToday(), nx = result.stops[0]?.it.id, rain = raining(), pt = at => L_.project(at, z);
    const mk = (html, at, w, h, o = {}) => L.marker(at, { icon: L.divIcon({ className: 'mk', html, iconSize: [w, h], iconAnchor: [w / 2, o.top ?? h / 2] }), keyboard: false, interactive: false, zIndexOffset: o.z || 0 }).addTo(pins);
    // afasta os que se cobrem; uma linha liga o número ao lugar certo
    // parque com muita coisa, visto de longe: o menos importante vira um pontinho até a pessoa aproximar
    const all = [...E.RIDES, ...E.SHOWS].filter(vis), rank = i => i.id === nx || rota?.name === i.short ? 9 : i.nw && waitNow(i)?.off ? -1 : i.show && !E.times(i, result.ctx).some(t => !result.lv || t >= result.ctx.now) ? -1 : priOf(i) + (i.avg || 4) / 1000, tiny = new Set(z < fitZ + .7 ? [...all].sort((a, b) => rank(b) - rank(a)).slice(st.kids ? 12 : all.length > 24 ? 16 : 20) : []);
    if (!layer) for (const i of tiny) mk(`<button class="dot" data-ride="${i.id}" aria-label="${esc(i.name)}: ${pinInfo(i, dn).say}"></button>`, i.at, 30, 30, { z: -500 });
    const n = all.filter(i => !tiny.has(i)).map(i => { const p = pt(i.at); return { i, x: p.x, y: p.y, ox: p.x, oy: p.y, w: Math.max(i.show ? 64 : 52, i.short.length * 6.3 + 8), h: 54 }; });
    spread(n, 400, z === fitZ && box);
    for (const a of n) {
      const { v, k, say, tr } = pinInfo(a.i, dn), at = L_.unproject([a.x, a.y], z), far = Math.hypot(a.x - a.ox, a.y - a.oy) > 15, off = rota ? a.i.short !== rota.name && a.i.name !== rota.name : (rain && !a.i.indoor) || layer;
      if (far && !layer) { L.polyline([a.i.at, at], { color: 'var(--ink)', weight: 1.5, opacity: off ? .15 : .55, interactive: false }).addTo(pins); L.circleMarker(a.i.at, { radius: 3, color: 'var(--ink)', weight: 0, fillOpacity: off ? .2 : .8, interactive: false }).addTo(pins); }
      mk(`<button class="pin ${k} ${a.i.id === nx ? 'nx' : ''} ${off ? 'off' : ''}" data-ride="${a.i.id}" aria-label="${esc(a.i.name)}: ${say}"><b>${v}${tr ? `<i>${tr}</i>` : ''}</b><span>${esc(a.i.short)}</span></button>`, at, a.w, 54, { top: 18, z: a.i.id === nx ? 500 : 0 });
    }
    if (layer) {
      // de longe, só os 10 mais perto de você; aproximando, todos
      const q = places().filter(p => p.t === layer).sort((a, b) => mins(a.at) - mins(b.at)).slice(0, z < 17.5 ? 10 : 99).map(p => { const c = pt(p.at); return { p, x: c.x, y: c.y, ox: c.x, oy: c.y, w: 36, h: 36 }; }); spread(q, 120);
      q.forEach(a => mk(`<button class="poi" data-place="${esc(JSON.stringify(a.p))}" aria-label="${esc(a.p.name)}">${ic(TIPO[layer][0])}</button>${z >= 18 && layer !== 'b' ? `<span class="pn">${esc(a.p.name)}</span>` : ''}`, L_.unproject([a.x, a.y], z), 44, 44, { z: 600 }));
    }
    if (focus) mk(`<div class="poi on">${ic(TIPO[focus.t][0])}</div>`, focus.at, 48, 48, { z: 900 });
    if (rota) {
      for (const [color, weight] of [['#fff', 11], ['#1d4ed8', 6]]) L.polyline(rota.r.line, { color, weight, opacity: 1, interactive: false }).addTo(pins);
      rota.s.turns.forEach((t, i) => { const p = rota.r.line[rota.r.cum.findIndex(c => c >= t.d)]; mk(`<div class="curva ${t.d <= rota.d + 4 ? 'ok' : ''}">${i + 1}</div>`, p, 24, 24, { z: 700 }); });
      if (!gps) mk('<div class="sai"></div>', rota.r.line[0], 18, 18, { z: 800 }); if (!all.some(i => i.short === rota.name || i.name === rota.name)) mk('<div class="fim"></div>', rota.r.line[rota.r.line.length - 1], 20, 20, { z: 800 });
    }
    if (gps) mk(`<div class="me">${rota?.head != null ? `<i style="rotate:${rota.head}deg"></i>` : ''}</div>`, gps, 22, 22, { z: 1000 });
  }
  function spread(n, turns, box) {
    for (let t = 0; t < turns; t++) {
      let hit = 0;
      for (const a of n) { a.x += (a.ox - a.x) * .02; a.y += (a.oy - a.y) * .02; }
      for (let i = 0; i < n.length; i++) for (let j = i + 1; j < n.length; j++) {
        const a = n[i], b = n[j], dx = b.x - a.x || .1, dy = b.y - a.y || .1, px = (a.w + b.w) / 2 - Math.abs(dx), py = (a.h + b.h) / 2 - Math.abs(dy);
        if (px <= 0 || py <= 0) continue; hit = 1;
        if (px < py) { const m = px / 2 * Math.sign(dx); a.x -= m; b.x += m; } else { const m = py / 2 * Math.sign(dy); a.y -= m; b.y += m; }
      }
      if (box) for (const a of n) { a.x = Math.min(box[2] - a.w / 2, Math.max(box[0] + a.w / 2, a.x)); a.y = Math.min(box[3], Math.max(box[1], a.y)); }
      if (!hit && t > 60) break;
    }
  }
  function goPlace(p) { if (st.eco) return void open(`https://www.google.com/maps/dir/?api=1&travelmode=walking&destination=${p.at.join(',')}`, '_blank', 'noopener'); focus = p; st.tab = 'mapa'; if (!realMap()) st.mapa = 'real'; render(); L_.setView(p.at, Math.max(18, L_.getZoom()), { animate: false }); }

  // ---- busca
  const flat = t => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, '');
  const WORDS = { c: 'comida comer restaurante lanche bebida cafe', l: 'loja compras presente', b: 'banheiro wc toalete agua bebedouro' };
  let cat = 'r', term = '';
  function found() {
    const q = flat(term).trim().split(/\s+/).filter(Boolean), mn = menus(), here = [...E.RIDES, ...E.SHOWS].map(i => ({ i, name: i.name, at: i.at, k: flat([i.name, i.short, i.kind, E.LANDS[i.land].name, i.show ? 'show' : 'atracao brinquedo', i.indoor ? 'coberta chuva' : '', i.wet ? 'molha agua' : ''].join(' ')) })), pl = places().map(p => ({ p, name: p.name, at: p.at, k: flat(p.name) + ' ' + WORDS[p.t] + (p.t === 'c' ? ' ' + flat((mn.find(m => m.name === p.name)?.d || []).map(x => x.n).join(' ')) : '') }));
    const near = l => l.map(x => ({ ...x, m: mins(x.at) })).sort((a, b) => a.m - b.m);
    if (!q.length) return near(cat === 'r' ? here : pl.filter(x => x.p.t === cat)).slice(0, 40);
    const ok = x => q.every(w => x.k.split(' ').some(y => y.startsWith(w)) || (w.length > 3 && x.k.includes(w)));
    const other = Object.entries(E.PARKS).filter(([k]) => k !== st.park).flatMap(([k, P]) => [...P.rides, ...P.shows].map(i => ({ i, park: k, name: i.name, k: flat([i.name, i.short, i.kind].join(' ')) }))).filter(ok);
    return [...near(here.filter(ok)), ...near(pl.filter(ok)), ...other].slice(0, 40);
  }
  function drawFound() {
    const l = found(); $('#cats').hidden = !!term.trim();
    document.querySelectorAll('#cats button').forEach(b => b.setAttribute('aria-pressed', b.dataset.cat === cat));
    $('#res').innerHTML = l.map(x => {
      if (x.p) return `<button class="row" data-place="${esc(JSON.stringify(x.p))}"><span class="pic">${ic(TIPO[x.p.t][0])}</span><span><b>${esc(x.name)}</b><small>${TIPO[x.p.t][1]}${x.p.t === 'b' ? '' : ', perto de ' + esc(nearRide(x.p.at).short)}</small></span><span class="num">${x.m} <small>min a pé</small></span></button>`;
      const f = x.park ? null : pinInfo(x.i, doneToday()), ll = x.park ? '' : llTxt(x.i);
      return `<button class="row" ${x.park ? `data-park="${x.park}"` : ''} data-find="${x.i.id}">${thumb(x.i)}<span><b>${esc(x.name)}</b><small>${x.park ? E.PARKS[x.park].name : `${E.LANDS[x.i.land].name}, ${x.m} min a pé`}</small>${ll}</span>${f ? `<span class="num ${f.k}">${f.v}</span>` : ''}</button>`;
    }).join('') || '<p class="note">Nada com esse nome. Tente em inglês, como na placa, ou uma palavra: comida, banheiro, montanha-russa.</p>';
  }
  function openSearch(c) {
    cat = c || 'r'; term = '';
    $('#dlg').className = 'full'; $('#dlg').innerHTML = `<div class="shead"><label class="busca">${ic('busca')}<input id="q" type="search" placeholder="Atração, comida, banheiro" autocomplete="off" enterkeyhint="search" aria-label="Buscar"></label><button data-do="close" aria-label="Fechar busca">${ic('x')}</button></div><div class="chips" id="cats">${[['r', 'Atrações'], ['c', 'Comida'], ['b', 'Banheiros'], ['l', 'Lojas']].map(([v, n]) => `<button data-cat="${v}">${n}</button>`).join('')}</div><div id="res"></div>`;
    drawFound(); $('#dlg').showModal(); $('#q').focus();
  }
  const HUES = [265, 200, 25, 150, 330, 95, 50, 230];
  // o que o marcador mostra: valor, cor, texto falado e seta
  function pinInfo(i, dn) {
    const c = result.ctx, hora = st.mapMode === 'hora';
      const d = dn.includes(i.id), w = i.show ? null : waitNow(i), b = hora && !i.show && !i.nw && !w?.off ? best(i) : null; let v, k, say, tr = '';
      if (d) { v = '✓'; k = 'soft'; say = 'já fui'; }
      else if (i.show) { const t = E.times(i, c).find(t => !result.lv || t >= c.now); v = t == null ? '–' : hm(t); k = t == null ? 'soft' : 'show'; say = t == null ? 'sem horário' : `sessão às ${v}`; }
      else if (w?.off) { v = '–'; k = 'soft'; say = w.off; }
      else if (w?.free) { v = w.free === 'livre' ? 'Livre' : 'Aberto'; k = 'lo'; say = v + ', sem fila informada'; }
      else if (i.nw && !w) { v = '•'; k = 'soft'; say = 'sem fila informada'; }
      else if (b) { v = b.now ? 'Já' : hm(b.t); k = cls(b.w); say = b.now ? `melhor agora, ${b.w} min` : `melhor às ${v}, ${b.w} min`; }
      else { const g = w ? delta(i) : 0; tr = g >= 10 ? '▲' : g <= -10 ? '▼' : ''; v = w ? w.w : Math.round(E.mean(i, c)); k = cls(v); say = `${v} min${tr ? tr === '▲' ? ', subindo' : ', caindo' : ''}`; if (w?.est) { v = '~' + v; say += ', estimativa'; } }
      return { v, k, say, tr };
  }
  function map() {
    const { n, W, H } = layout(), nx = result.stops[0]?.it.id, dn = doneToday(), lk = Object.keys(E.LANDS), rain = raining();
    const hue = l => HUES[lk.indexOf(l) % HUES.length];
    const zones = lk.map(l => { const p = n.filter(a => a.i.land === l); return p.length ? `<path d="M${p.map(a => `${a.x.toFixed(0)} ${(a.y + 5).toFixed(0)}`).join('L')}" style="--h:${hue(l)}" class="zone"/>` : ''; }).join('');
    const pin = ({ i, x, y }) => {
      const { v, k, say, tr } = pinInfo(i, dn);
      const wide = String(v).length > 3, col = k === 'soft' ? 'var(--soft)' : k === 'show' ? 'var(--link)' : `var(--${k})`;
      return `<g data-ride="${i.id}" ${rain && !i.indoor ? 'opacity=".32"' : ''} tabindex="0" role="button" aria-label="${esc(i.name)}: ${say}">${i.id === nx ? `<rect x="${x - (wide ? 29 : 23)}" y="${y - 23}" width="${wide ? 58 : 46}" height="46" rx="23" fill="none" stroke="var(--accent)" stroke-width="4"/>` : ''}<rect x="${x - (wide ? 24 : 18)}" y="${y - 18}" width="${wide ? 48 : 36}" height="36" rx="18" fill="${col}"/><text x="${x}" y="${y + 5.5}" font-size="16" font-weight="700" style="fill:var(--bg)">${v}</text>${tr ? `<text x="${x + 24}" y="${y - 8}" font-size="13" class="nm" style="fill:var(--${tr === '▲' ? 'hi' : 'lo'})">${tr}</text>` : ''}<text x="${x}" y="${y + 31}" font-size="11.5" font-weight="600" class="nm">${esc(i.short)}</text></g>`;
    };
    return `<svg class="map" viewBox="0 0 ${W} ${H}" role="group" aria-label="Mapa das filas">${zones}${n.map(pin).join('')}</svg><p class="lands">${lk.filter(l => n.some(a => a.i.land === l)).map(l => `<span style="--h:${hue(l)}">${E.LANDS[l].name}</span>`).join('')}</p>`;
  }
  const wxChip = d => { const l = wxDay(d), t = d === now().date ? now().min : 840, h = l?.find(x => x.t <= t && t < x.t + 60); return h ? `<button data-wx="${d}" aria-label="Previsão do tempo">${ic(wxInfo(h)[0])}${h.c}°</button>` : ''; };
  const views = {
    mapa() {
      const { stops, lv, d, ctx, shut } = result, s = stops[0];
      const next = s ? `<button class="next" data-tab="${lv ? 'agora' : 'roteiro'}">${thumb(s.it)}<span><small>${lv ? 'Vá agora para' : `${esc(dayName(d))}, comece por`}</small><b>${esc(s.it.name)}</b><small>${s.it.meal ? `${s.it.dur} min de pausa` : s.it.fix ? `Marcado para as ${hm(s.it.a)}` : s.it.show ? `Sessão às ${hm(s.begin)}` : `${freeOf(s.it) || `${s.wait} min de fila`}, ${s.walk} min a pé`}</small></span></button>` : '';
      const rain = raining(), quick = `<div class="act quick">${lv ? `<button data-do="rain" aria-pressed="${rain}">${rain ? 'Desligar modo chuva' : 'Modo chuva'}</button>` : ''}<button data-do="kids" aria-pressed="${!!st.kids}">Crianças</button>${st.kids ? '<button data-do="kidlist">Lista infantil</button>' : ''}<button data-do="wc">Banheiro perto</button><button data-do="cardapios">Cardápios</button><button data-do="comidas">O que provar</button><button data-do="car">Meu carro</button></div>${rain ? `<p class="note">Só atrações cobertas até as ${hm(ctx.now + (st.rain - Date.now()) / 60000)}. ${E.ITEMS.some(i => i.indoor) ? 'As ao ar livre estão apagadas no mapa.' : 'Neste parque não há atração coberta confirmada: espere numa loja ou restaurante.'}</p>` : ''}`;
      if (realMap()) {
        const chip = (at, on, i, n) => `<button ${at} aria-pressed="${on}">${i ? ic(i) : ''}${n}</button>`, h = st.mapMode === 'hora';
        return `<div class="mapa"><div id="mapslot"></div><div class="mtop"><button class="busca" data-do="search">${ic('busca')}<span>Atração, comida, banheiro</span></button><div class="chips">${wxChip(d)}${chip('data-map="fila"', !h, '', lv ? 'Fila agora' : 'Fila esperada')}${chip('data-map="hora"', h, '', 'Melhor hora')}${chip('data-do="kids"', !!st.kids, 'crianca', 'Crianças')}${st.kids ? chip('data-do="kidlist"', false, '', 'Lista infantil') : ''}${chip('data-layer="c"', layer === 'c', 'comida', 'Comida')}${chip('data-layer="b"', layer === 'b', 'wc', 'Banheiros')}${lv ? chip('data-do="rain"', rain, 'chuva', 'Chuva') : ''}</div></div>
        <div class="mside"><button data-do="car" aria-label="Onde deixei o carro">${ic('carro')}</button><button data-do="gps" aria-label="Onde estou">${ic('gps')}</button><button data-do="esquema" aria-label="Ver como esquema">${ic('esquema')}</button><button data-do="legenda" aria-label="Legenda">${ic('info')}</button></div>
        <div class="mbot">${rota ? rotaCard() : focus ? `<div class="next place"><span class="pic">${ic(TIPO[focus.t][0])}</span><span><b>${esc(focus.name)}</b><small>${mins(focus.at)} min a pé, contando ${gps ? 'do GPS' : result.ctx.pos === ENTRANCE ? 'da entrada' : 'da última atração'}</small><button class="lk" data-go="${esc(JSON.stringify([focus.name, focus.at]))}">Como chegar</button>${focus.t === 'c' && menuOf(focus.name) ? `<button class="lk" data-menu="${esc(focus.name)}">Cardápio</button>` : ''}</span><button data-do="unfocus" aria-label="Fechar">${ic('x')}</button></div>` : layer === 'c' ? `<button class="next" data-do="cardapios"><span class="pic">${ic('comida')}</span><span><b>Restaurantes e cardápios</b><small>Pratos, preços e caminho, do mais perto</small></span></button>` : s && !s.it.meal && !s.it.anywhere ? `<div class="nextw">${next}<button class="ir" data-goid="${s.it.ref || s.it.id}">${ic('seta')}Caminho</button></div>` : next}</div></div>`;
      }
      return `<div class="wrap">${next}${wxCard(d)}${quick}<p style="margin:12px 0 0"><button data-do="esquema">Voltar ao mapa real</button></p><div class="seg" style="margin-top:14px">${[['fila', lv ? 'Fila agora' : 'Fila esperada'], ['hora', 'Melhor hora']].map(([v, n]) => `<button data-map="${v}" aria-pressed="${st.mapMode === v}">${n}</button>`).join('')}</div>
      ${map()}<p class="soft">${st.mapMode === 'hora' ? 'Hora prevista de menor fila até o parque fechar; “Já” quer dizer que agora é o melhor momento. A cor mostra o tamanho dela.' : lv ? 'Minutos de espera ao vivo; com ~ é estimativa, porque o parque não informou. ▲ subindo, ▼ caindo.' : 'Parque fechado: média esperada para o dia.'} Roxo é a próxima sessão de show. O anel marca sua próxima parada. Toque para ver foto e descrição.</p>
      ${shut.length ? `<p class="note">Fechadas, fora do roteiro: ${shut.map(i => esc(i.short)).join(', ')}. ${lv ? 'Se abrirem, voltam sozinhas.' : ''}</p>` : ''}</div>`;
    },
    agora() {
      const { stops, alts, lv, ctx, d, all, snoozed } = result, s = stops[0], others = (alts || []).filter(a => !a.it.fix); let hero;
      if (!Object.keys(days).length && !demo) hero = `<h2>Não consegui ver os horários</h2><p>Confira a internet e toque em Atualizar. O roteiro usa o horário das 10h às 21h.</p>`;
      else if (!s) hero = lv ? (all ? `<h2>${snoozed ? 'Tudo adiado' : 'Não dá mais tempo'}</h2><p>${snoozed ? 'Você adiou o que faltava. As atrações voltam em até 45 minutos.' : 'O que falta não cabe antes de o parque fechar.'}</p>` : '<h2>Você fez tudo!</h2><p>Quer repetir? Veja abaixo as menores filas agora.</p>') : '<h2>Escolha o que quer visitar</h2><p>Marque as atrações em Ajustes.</p>';
      else if (lv) hero = `<p>Vá agora para</p><h2>${esc(s.it.name)}</h2><div class="facts"><div><b>${s.it.meal ? s.it.dur : s.it.show ? hm(s.it.a ?? s.begin) : freeOf(s.it) ? s.it.play ? 'Livre' : 'Aberto' : s.wait}</b><span>${s.it.meal ? 'min de pausa' : s.it.fix ? 'marcado' : s.it.show ? 'sessão' : freeOf(s.it) ? s.it.play ? 'sem fila' : 'fila não informada' : 'min de fila'}</span></div>${s.it.meal ? '' : `<div><b>${s.walk}</b><span>min a pé</span></div>`}<div><b>${hm(s.end)}</b><span>você sai</span></div></div>${badges(s.it) ? `<p class="tags">${badges(s.it)}</p>` : ''}<p>${esc(why(s))}</p><div class="act"><button class="pri" data-done="${s.it.id}">${s.it.fix ? 'Já fiz' : s.it.meal ? 'Já comi' : 'Já fui'}</button>${s.it.fix ? `<button class="sec" data-fix="${s.it.fix}">Mudar</button>` : `<button class="sec" data-snooze="${s.it.id}">Agora não</button>`}${s.it.meal ? '<button class="sec" data-do="comidas">O que provar</button>' : s.it.anywhere ? '' : `<button class="sec" data-goid="${s.it.ref || s.it.id}">Como chegar</button>`}</div>`;
      else hero = `<p>${esc(dayName(d))}, parque das ${hm(ctx.day.open)} às ${hm(ctx.day.close)}</p><h2>Comece por ${esc(s.it.short)}</h2><p>Chegue ao portão às ${hm(ctx.start - 45)}. Roteiro com ${stops.length} paradas e umas ${Math.round(stops.reduce((a, x) => a + (x.it.show ? 0 : x.wait), 0) / 60)} horas de fila prevista no total.</p><div class="act"><button class="pri" data-tab="roteiro">Ver o roteiro</button><button class="sec" data-do="demo">Ver como fica no dia</button></div>`;
      const list = lv ? E.RIDES.filter(vis).map(r => ({ r, w: waitNow(r) })).filter(x => !x.w.off && !tooShort(x.r)).sort((a, b) => a.w.w - b.w.w).slice(0, 5) : [];
      return `<section class="hero" style="--art:${st.eco ? 'none' : `url(${art(s?.it.meal ? stops[1]?.it || E.RIDES[0] : s?.it || E.RIDES[0])})`}"><div class="wrap">${hero}</div></section><div class="wrap">
      ${lv && Date.now() - liveStamp > 20 * 60000 ? '<p class="note">As filas não atualizam há mais de 20 minutos. Os tempos abaixo são previsão.</p>' : ''}
      ${kidNote()}${lastCall()}
      ${wxCard(d) && `<h2>Tempo</h2>${wxCard(d)}`}
      ${others.length ? `<h2>Se preferir outra</h2><div class="cards">${others.slice(0, 5).map(a => `<button class="card" data-force="${a.it.id}">${st.eco ? '' : `<img src="${art(a.it)}" alt="">`}<span class="pill">${a.it.show ? hm(a.stop.begin) : `${a.stop.wait} min`}</span><b>${esc(a.it.name)}</b><small>${a.extra ? `Soma ${a.extra} min ao seu dia` : 'Dá no mesmo para o seu dia'}</small></button>`).join('')}</div>` : ''}
      ${ps.force ? '<p style="margin-top:14px"><button data-do="unforce">Voltar para a sugestão do app</button></p>' : ''}
      ${early()}<p style="margin-top:18px"><button data-tab="mapa">Ver todas no mapa</button></p>
      ${list.length ? `<h2>Menores filas agora</h2>${list.map(x => rideRow(x.r)).join('')}` : ''}</div>`;
    },
    roteiro() {
      const { stops, missed, lv, ctx, d } = result, ds = Object.keys(days).filter(x => x > now().date || (x === now().date && now().min < days[x].close)).sort().slice(0, 45), c = crowdOf(d);
      const dn = doneToday(), rs = rainOn(d), wetStop = s => { const r = rs.find(x => s.arrive < x.b && s.end > x.a); return r ? `<small class="nv hi">Ao ar livre, com ${r.p}% de chance de chuva</small>` : ''; };
      return `<div class="wrap">${kidNote()}<h2>${lv ? 'Seu dia a partir de agora' : 'Roteiro para ' + esc(dayName(d))}</h2>
      ${demo ? '' : `<div class="chips">${ds.map(x => `<button data-date="${x}" aria-pressed="${x === d}">${esc(dayName(x))}</button>`).join('')}</div>`}
      ${lv ? '' : `<p class="soft">Quanto você espera de lotação?</p><div class="seg">${[[.75, 'Tranquilo'], [1, 'Normal'], [1.45, 'Cheio']].map(([v, n]) => `<button data-crowd="${v}" aria-pressed="${c === v}">${n}</button>`).join('')}</div>`}
      <p style="margin-top:14px">${lv ? 'O roteiro se refaz sozinho quando as filas mudam. Já conta 5 min de folga depois de cada parada.' : `Parque das ${hm(ctx.day.open)} às ${hm(ctx.day.close)}${ctx.day.early ? `, entrada antecipada às ${hm(ctx.day.early)}` : ''}. Tempos previstos; no dia o app troca pelos reais.`}</p>
      ${wxCard(d)}${tips()}
      <div class="act" style="margin:14px 0"><button data-fix="novo">Anotar horário marcado</button></div>
      <ol class="plan">${stops.map(s => `<li ${s.it.show ? 'class="fix"' : ''}><time>${hm(s.arrive)}</time><button class="row" ${s.it.fix ? `data-fix="${s.it.fix}"` : `data-ride="${s.it.id}"`}>${thumb(s.it)}<span><b>${esc(s.it.name)}</b><small>${s.it.anywhere ? `Horário marcado${ate(s.it)}` : s.it.meal ? 'Onde você estiver' : `${E.LANDS[s.it.land].name}, ${s.walk} min a pé${s.it.show ? s.it.fix ? `. Horário marcado${ate(s.it)}` : '. Horário fixo' : ''}`}</small>${s.it.meal || s.it.indoor || s.it.anywhere ? '' : wetStop(s)}</span><span class="num ${s.it.meal || s.it.show ? '' : cls(s.wait)}">${stopNum(s)}</span></button></li>`).join('') || '<li><span></span><p>Nada pendente.</p></li>'}</ol>
      ${stops.length ? `<p class="soft">Termina por volta das ${hm(result.end)}.</p>` : ''}
      ${missed.length ? `<p class="note">Não coube no dia: ${missed.map(m => esc(m.short)).join(', ')}. Tire algo em Ajustes para abrir espaço.</p>` : ''}
      ${dn.length ? `<h2>Já feito</h2>${dn.map(id => `<button class="row done" data-undo="${id}">${thumb(E.byId[id])}<span><b>${esc(E.byId[id].name)}</b><small>Toque para devolver ao roteiro</small></span></button>`).join('')}` : ''}</div>`;
    },
    filas() {
      const { lv, ctx } = result, val = r => { const w = waitNow(r); return !w ? E.mean(r, ctx) : w.off ? 9999 : w.w; };
      const dist = r => E.walk(ctx.pos, r), 
        // quanto a fila está abaixo do normal para esta hora, com peso para o que a pessoa mais quer
        deal = r => val(r) >= 9999 ? 9999 : (val(r) + 5) / (E.typical(r, lv ? ctx.now : ctx.day.open + 120, ctx.day) * ctx.crowd + 5) / [.6, 1, 1.5][priOf(r)],
        rs = E.RIDES.filter(vis).sort((a, b) => st.sort === 'perto' ? dist(a) - dist(b) : st.sort === 'vale' ? deal(a) - deal(b) : val(a) - val(b));
      const nextShow = s => E.times(s, ctx).filter(t => t >= (lv ? ctx.now : 0));
      return `<div class="wrap">${kidNote()}<div class="act" style="margin-top:14px">${st.kids ? '' : '<button data-do="kids">Só para crianças</button>'}<button data-do="cardapios">Restaurantes e cardápios</button></div>${early()}<h2>${lv ? 'Todas as filas agora' : 'Filas esperadas'}</h2>${lv ? '' : `<p class="soft">${openNow() ? 'Para ver as filas ao vivo, escolha hoje em Roteiro.' : 'O parque está fechado.'} Estes são os tempos médios previstos para o dia escolhido.</p>`}
      <div class="seg"><button data-sort="fila" aria-pressed="${st.sort === 'fila'}">Menor fila</button><button data-sort="perto" aria-pressed="${st.sort === 'perto'}">Mais perto</button>${lv ? `<button data-sort="vale" aria-pressed="${st.sort === 'vale'}">Vale a pena</button>` : ''}</div>${lv && st.sort === 'vale' ? '<p class="soft" style="margin-top:10px">Primeiro, as filas mais abaixo do normal para esta hora, com peso para os seus imperdíveis.</p>' : ''}${rs.map(rideRow).join('')}
      <h2>Shows e encontros</h2>${ctx.showTimes ? '' : '<p class="soft">Horários de 25/12/2026, só como referência. Os do dia aparecem quando o parque publica.</p>'}${E.SHOWS.filter(vis).map(s => { const n = nextShow(s); return `<button class="row" data-ride="${s.id}">${thumb(s)}<span><b>${esc(s.name)}</b><small>${n.length ? n.slice(1, 5).map(hm).join(', ') : ctx.showTimes ? 'Sem mais sessões hoje' : 'Horário ainda não publicado'}</small></span><span class="num">${n.length ? hm(n[0]) : '–'}</span></button>`; }).join('')}</div>`;
    },
    ajustes() {
      const chk = (k, t, s) => `<label class="set"><span>${t}<small>${s}</small></span><input type="checkbox" id="s-${k}" data-set="${k}" ${st[k] ? 'checked' : ''}></label>`;
      const lastPos = E.byId[ps.pos];
      return `<div class="wrap"><h2>Seu grupo</h2>
      <label class="set"><span>Menor altura do grupo, em cm<small>Tira do roteiro o que essa pessoa não pode ir. Vazio: todos têm 1,38 m ou mais</small></span><input type="number" id="s-height" data-set="height" inputmode="numeric" min="50" max="210" value="${st.height || ''}"></label>
      ${chk('kids', 'Modo Crianças', 'Mapa, roteiro e filas só com o que serve para os pequenos, incluindo parquinhos e brinquedos que não informam fila')}
      ${chk('early', 'Entrada antecipada', 'Para hóspedes dos hotéis da Universal ou da Disney com o benefício. Nem todas as atrações abrem mais cedo')}
      ${chk('sr', 'Aceito fila individual', 'O grupo se separa e costuma esperar menos. Sem o tempo do parque, mostra uma estimativa, que não muda o roteiro')}
      ${chk('express', 'Tenho fila expressa', 'Express Pass na Universal, Quick Queue no SeaWorld e no Busch Gardens. Usa o tempo quando o parque informa. Na Disney não muda o roteiro: o Lightning Lane tem hora marcada')}
      <label class="set"><span>Hora de comer<small>Reserva 45 minutos</small></span><input type="time" id="s-meal" data-set="meal" value="${esc(st.meal)}"></label>
      <h2>Onde você está</h2><p class="soft">${gps ? 'Usando o GPS do celular.' : lastPos ? `Contando a partir de ${esc(lastPos.short)}.` : 'Contando a partir da entrada.'}</p>
      <div class="act"><button data-do="gps">${gps ? 'Atualizar GPS' : 'Usar GPS'}</button></div>
      <h2>Meu carro</h2><p class="soft">${st.car ? esc(carTxt()) || 'Lugar guardado pelo GPS.' : 'Anote a garagem e a fileira na chegada, para achar o carro à noite.'}</p><div class="act"><button data-do="car">${st.car ? 'Ver ou mudar' : 'Anotar onde deixei'}</button></div>
      <h2>Horários marcados</h2><p class="soft">Lightning Lane, fila com hora ou reserva de mesa. O próximo fica no alto de todas as telas e o roteiro se organiza em volta.</p>${st.fix.filter(f => f.date >= now().date).sort((a, b) => a.date.localeCompare(b.date) || a.a - b.a).map(f => `<button class="row" data-fix="${f.id}"><span><b>${esc(f.name)}</b><small>${esc(dayName(f.date))}, ${E.PARKS[f.park].name}</small></span><span class="num show">${hm(f.a)}</span></button>`).join('')}<div class="act" style="margin-top:10px"><button data-fix="novo">Anotar horário</button></div>
      <h2>Tela</h2>${chk('eco', 'Pouca bateria', 'Fundo preto, sem mapa e sem fotos. As filas só atualizam quando você toca em Atualizar')}<label class="set"><span>Aparência<small>Sol forte: fundo branco e cores mais escuras</small></span><select id="s-theme" data-set="theme">${[['', 'Clara'], ['sol', 'Sol forte'], ['escuro', 'Escura'], ['auto', 'Igual ao celular']].map(([v, n]) => `<option value="${v}" ${(st.theme || '') === v ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
      <h2>Passar para outro celular</h2><p class="soft">Copia suas escolhas e o que já fez em todos os parques. Não inclui sua localização.</p><div class="act"><button data-do="share">Enviar meu plano</button><button data-do="paste">Colar plano recebido</button></div>
      <h2>Se algo travar</h2><div class="act"><button data-do="reset">Recomeçar o dia neste parque</button><button data-do="reload">Baixar o app de novo</button></div>
      <h2>O que visitar</h2>${E.ITEMS.filter(i => i.meal || vis(i)).map(i => `<div class="item"><div class="head">${thumb(i)}<span><b>${esc(i.name)}</b><small>${i.min ? `altura mínima ${(i.min / 100).toFixed(2).replace('.', ',')} m` : ''}${tooShort(i) ? ', fora do roteiro' : ''}</small></span></div><div class="seg">${[[2, 'Imperdível'], [1, 'Quero ir'], [0, 'Pular']].map(([v, n]) => `<button data-pri="${i.id}:${v}" aria-pressed="${priOf(i) === v}">${n}</button>`).join('')}</div></div>`).join('')}
      <h2>De onde vêm os números</h2><p class="soft">Filas, horários e shows ao vivo: <a href="https://themeparks.wiki">ThemeParks.wiki</a>. A previsão parte da espera média de 2026 (<a href="https://queue-times.com">Queue-Times</a>) e é uma estimativa: se corrige com a fila real. Em dia cheio, SeaWorld, Busch Gardens e Universal Studios usam também as filas que medimos de 26 a 28/12/2026. Previsão do tempo: <a href="https://open-meteo.com/">Open-Meteo.com</a>. Pratos para provar: páginas dos parques e guias, conferidos em dezembro de 2026. Mapa, comida, lojas e banheiros: © colaboradores do <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>. Cardápios: sites dos parques, WDW News Today e The Mouse For Less. Lockers, detector e troca com criança: Universal, SeaWorld, Busch Gardens, planDisney, TouringPlans, Orlando Informer, Favorite Grampy Travels, Main Street Magic e Theme Park Insider, em dezembro de 2026. As regras podem mudar; confira na entrada da atração. Dicas de começo de dia: os blogs com link em Roteiro. As alturas podem mudar: confirme na placa da atração. Fotos do Wikimedia Commons, com autor e licença ao tocar na atração, recortadas e reduzidas. Onde não há foto livre, a imagem é uma ilustração feita com IA. App pessoal, sem ligação com os parques.</p></div>`;
    },
  };
  // antes de abrir, algumas atrações já informam fila: mostra o número real, separado da previsão
  function early() {
    const t = now().min, o = today()?.open; if (demo || result.lv || !live || result.d !== now().date || !(t < o && t > o - 180) || Date.now() - liveStamp > 20 * 60000) return '';
    const rs = E.RIDES.filter(r => live[r.id]?.status === 'OPERATING' && live[r.id].wait != null).sort((a, b) => live[a.id].wait - live[b.id].wait);
    return rs.length ? `<h2>Já informando fila</h2><p class="soft">Tempos reais de agora, antes da abertura das ${hm(o)}.</p>${rs.map(r => `<button class="row" data-ride="${r.id}">${thumb(r)}<span><b>${esc(r.name)}</b><small>${E.LANDS[r.land].name}</small></span><span class="num ${cls(live[r.id].wait)}">${live[r.id].wait} <small>min</small></span></button>`).join('')}` : '';
  }
  const kidNote = () => st.kids ? '<p class="note"><b>Modo Crianças ligado.</b> Só o que serve para os pequenos. <button class="lk" data-do="kidlist">Ver lista com alturas</button> <button class="lk" data-do="kids">Desligar</button></p>' : '';
  // última hora: o que ainda dá tempo de pegar antes de a fila fechar
  function lastCall() {
    const { lv, ctx } = result, c = ctx.day.close - ctx.now; if (!lv || c > 60) return '';
    const l = E.RIDES.filter(r => { const w = waitNow(r); return vis(r) && !w.off && !tooShort(r) && priOf(r) > 0 && !doneToday().includes(r.id) && E.walk(ctx.pos, r) <= c - 3; }).sort((a, b) => priOf(b) - priOf(a) || b.avg - a.avg).slice(0, 4);
    return `<h2>Última hora: ${left(c)} para fechar</h2><p class="soft">${E.PARK.disney ? 'Na Disney, quem entra na fila antes de o parque fechar costuma andar, mesmo que a vez chegue depois.' : 'Quem já está na fila costuma andar mesmo depois do fechamento, mas o parque pode fechar a fila antes. Pergunte na entrada da atração.'} Deixe para o fim a que você mais quer.</p>${l.map(rideRow).join('')}${st.car ? `<button class="row" data-do="car"><span class="pic">${ic('carro')}</span><span><b>Seu carro</b><small>${esc(carTxt()) || 'Lugar guardado pelo GPS'}</small></span></button>` : ''}`;
  }
  const carTxt = () => st.car ? [st.car.g, st.car.a && 'andar ' + st.car.a, st.car.f && 'fileira ' + st.car.f, st.car.n].filter(Boolean).join(', ') : '';
  const food = () => (root.LUGARES?.[st.park] || []).filter(x => x[0] === 'c');
  // anotar ou mudar um horário marcado
  function editFix(id, ref) {
    const f = st.fix.find(x => x.id === id), v = f ? f.ref ? 'r' + f.ref : f.at ? 'c' + f.name : '' : ref ? 'r' + ref : '', d = f ? f.date : visitDate();
    if (f && f.park !== st.park) { turn++; loading = 0; openPark(f.park); save(); compute(); refresh(); }
    const opt = (k, n) => `<option value="${esc(k)}" ${k === v ? 'selected' : ''}>${esc(n)}</option>`, t = m => m == null ? '' : hm(m).padStart(5, '0');
    $('#dlg').className = ''; $('#dlg').innerHTML = `<h2>${f ? 'Horário marcado' : 'Anotar horário'}</h2><p class="soft">${E.PARK.name}, ${esc(dayName(d))}. Isto é só um lembrete: não faz reserva.</p>
    <label class="set"><span>O quê</span><select id="f-what">${opt('', 'Outro (escreva abaixo)')}<optgroup label="Atrações e shows">${[...E.RIDES, ...E.SHOWS].map(i => opt('r' + i.id, i.short)).join('')}</optgroup><optgroup label="Restaurantes">${[...new Set(food().map(x => x[1]))].map(n => opt('c' + n, n)).join('')}</optgroup></select></label>
    <label class="set"><span>Nome<small>Só se escolheu Outro</small></span><input type="text" id="f-name" maxlength="40" value="${f && !v ? esc(f.name) : ''}"></label>
    <label class="set"><span>Começa às</span><input type="time" id="f-a" value="${t(f?.a)}"></label>
    <label class="set"><span>Até<small>Fim da janela. Vazio: 1 hora na fila com hora, 15 min na mesa</small></span><input type="time" id="f-b" value="${t(f?.b)}"></label>
    <p id="f-err" class="hi" role="alert" style="margin:10px 0 0"></p><div class="act" style="margin-top:10px"><button class="pri" data-savefix="${f ? f.id : ''}" data-day="${d}">Guardar</button>${f ? `<button data-delfix="${f.id}">Apagar</button>` : ''}<button data-do="close">Fechar</button></div>`;
    if (!$('#dlg').open) $('#dlg').showModal(); $('#dlg').scrollTop = 0;
  }
  function saveFix(id, date) {
    const v = $('#f-what').value, min = s => /^\d\d:\d\d$/.test(s) ? +s.slice(0, 2) * 60 + +s.slice(3) : null, ref = v[0] === 'r' ? v.slice(1) : null, pl = v[0] === 'c' ? food().find(x => x[1] === v.slice(1)) : null;
    const name = ref ? E.byId[ref].short : pl ? pl[1] : $('#f-name').value.trim(), a = min($('#f-a').value); let b = min($('#f-b').value);
    if (!name || a == null) { $('#dlg').showModal(); $('#f-err').textContent = !name ? 'Escolha ou escreva o que é.' : 'Diga a hora de começar.'; return $(!name ? '#f-name' : '#f-a').focus(); }
    if (b == null || b <= a) b = a + (ref && !E.byId[ref].show ? 60 : 15);
    st.fix = st.fix.filter(f => f.id !== id && f.date >= now().date);
    st.fix.push({ id: id || Date.now().toString(36), park: st.park, date, name, ref, at: pl ? [pl[2], pl[3]] : null, food: !!pl || /almo|jant|comer|restaur/i.test(name), a, b });
    ps.prev = null; compute(); toast(`${name} às ${hm(a)}: guardado.`);
  }
  function delFix(id) { const old = st.fix; st.fix = old.filter(f => f.id !== id); compute(); return () => { st.fix = old; }; }
  function saveCar() { const v = i => $('#c-' + i).value.trim(); st.car = { g: v('g'), a: v('a'), f: v('f'), n: v('n'), at: st.car?.at || null, when: now() }; }
  // fila individual: o tempo do parque aparece sempre; a estimativa, só para quem ligou a opção em Ajustes
  const srNow = (r, w) => { const l = result.ctx.live?.[r.id]; return !r.sr || !result.lv || !w || w.off || w.free || !l ? {} : { t: l.single, f: st.sr ? E.singleRange(r, l) : null }; };
  const srRow = (r, w) => { const { t, f } = srNow(r, w); return t != null ? `, individual ${t} min` : f ? `, individual: estimativa de ${f[0]} a ${f[1]} min` : ''; };
  const srBox = (r, w) => { const { t, f } = srNow(r, w); return t != null ? `<p><b>Fila individual: ${t} min.</b> O grupo se separa.</p>` : f ? `<p><b>Fila individual: estimativa de ${f[0]} a ${f[1]} min.</b> O parque não informa este tempo. Confira na entrada: o grupo se separa, e a fila pode fechar sem aviso.</p>` : r.sr === 2 && !w?.off ? '<p>Fila individual só às vezes. Pergunte na entrada.</p>' : ''; };
  function rideRow(r) {
    const w = waitNow(r), b = best(r), d = doneToday().includes(r.id), v = w ? w.w : Math.round(E.mean(r, result.ctx));
    const sr = srRow(r, w);
    const tip = w?.off ? '' : b && b.w <= v * .7 && v >= 20 ? `, melhor às ${hm(b.t)} (${b.w} min)` : '';
    return `<button class="row ${d ? 'done' : ''}" data-ride="${r.id}">${thumb(r)}<span><b>${esc(r.name)}</b><small>${E.LANDS[r.land].name}${trend(r)}${sr}${tip}${w?.free ? '' : w?.est ? ', estimativa' : ''}</small>${norm(r, w)}${llTxt(r)}</span><span class="num ${w?.off || (!w && r.nw) ? 'soft' : cls(v)}">${w?.off || w?.free ? `<small>${w.off || w.free}</small>` : r.nw ? '<small>sem fila informada</small>' : `${v} <small>min</small>`}</span></button>`;
  }
  function llBox(r) {
    if (!r.ll) return '';
    const l = llNow(r), usd = l?.usd ?? (r.ll === 2 ? days[result.d]?.ll?.[r.name] : null);
    return `<div class="llbox"><b>Lightning Lane</b> ${LLKIND[r.ll]}${usd ? `, US$ ${usd} por pessoa` : ''}<p>${l ? l.t != null ? `Próximo horário livre: <b>${hm(l.t)}</b>` : 'Acabou por hoje' : result.lv ? 'Sem horário informado agora.' : 'O próximo horário livre aparece aqui com o parque aberto.'}</p>${r.ll === 3 ? '<p>Muito disputada: na reserva antecipada, a Disney só deixa escolher uma deste grupo.</p>' : ''}<p>Compra e reserva só no app My Disney Experience.</p><p><button data-fix="novo" data-ref="${r.id}">Já reservei: anotar o horário</button></p></div>`;
  }
  // ---- cardápios
  const MT = { b: 'Balcão, sem reserva', m: 'Mesa, com garçom', l: 'Lanche rápido' }, dishes = t => t ? t.split(';').map(x => { const m = x.match(/^(.*?) (\d+(?:\.\d+)?)$/); return m ? { n: m[1], p: +m[2] } : { n: x }; }) : [], usd = p => 'US$ ' + (p % 1 ? p.toFixed(2) : String(p)).replace('.', ',');
  const menus = () => (root.CARDAPIOS?.[st.park] || []).map(([name, t, d, k, note, where]) => { const p = food().find(x => x[1] === name); return { name, t, d: dishes(d), k: dishes(k), note, where, at: p && [p[2], p[3]] }; }), menuOf = name => menus().find(m => m.name === name);
  let mf = '';
  function menuList(f = mf) {
    mf = f; const all = menus(), l = all.filter(m => !f || (f === 'k' ? m.k.length : f === 'm' ? m.t === 'm' : m.t !== 'm')).map(m => ({ ...m, w: m.at ? mins(m.at) : 999 })).sort((a, b) => a.w - b.w), semi = food().filter(x => !all.some(m => m.name === x[1])).length;
    const low = m => { const p = m.d.filter(x => x.p && x.p > 6).map(x => x.p); return p.length ? `, a partir de ${usd(Math.min(...p))}` : ''; };
    $('#dlg').className = 'full'; $('#dlg').innerHTML = `<div class="shead"><h2 style="flex:1;align-self:center">Restaurantes</h2><button data-do="close" aria-label="Fechar">${ic('x')}</button></div><p class="soft">${E.PARK.name}. Primeiro, o mais perto. Toque para ver o cardápio e o caminho.</p><div class="chips">${[['', 'Todos'], ['r', 'Rápidos'], ['m', 'Com mesa'], ['k', 'Prato infantil']].map(([v, n]) => `<button data-mf="${v}" aria-pressed="${mf === v}">${n}</button>`).join('')}</div>${['sea', 'bgt'].includes(st.park) ? '<p class="note"><b>All-Day Dining Deal:</b> US$ 64,99 por adulto e US$ 34,99 por criança para comer várias vezes no dia, uma a cada 90 minutos. Vale nos lugares marcados.</p>' : ''}${l.map(m => `<button class="row" data-menu="${esc(m.name)}"><span class="pic">${ic('comida')}</span><span><b>${esc(m.name)}</b><small>${MT[m.t]}${low(m)}</small><small>${esc(m.d.slice(0, 3).map(x => x.n.split(',')[0]).join(', '))}</small>${/All-Day/.test(m.note || '') ? '<small class="ll">Entra no Dining Deal</small>' : ''}</span>${m.at ? `<span class="num">${m.w} <small>min a pé</small></span>` : ''}</button>`).join('') || '<p class="note">Nenhum lugar com esse filtro.</p>'}<div class="act" style="margin-top:18px"><button data-do="comidas">Lanches famosos</button><button data-do="todas">Todos os lugares no mapa</button></div><p class="cred">Conferido em 27/12/2026. Preço em dólar, sem imposto. Cardápio muda: confirme no app do parque. ${semi ? 'Quiosques e lugares sem cardápio conferido aparecem só no mapa.' : ''}</p>`;
    if (!$('#dlg').open) $('#dlg').showModal(); $('#dlg').scrollTop = 0;
  }
  function menuOpen(name) {
    const m = menuOf(name); if (!m) return; const li = l => `<ul class="menu">${l.map(x => `<li><span>${esc(x.n)}</span>${x.p ? `<b>${usd(x.p)}</b>` : ''}</li>`).join('')}</ul>`, kid = m.k.length ? `<h3>Para crianças</h3>${li(m.k)}` : '<p class="soft">Não achei prato infantil no cardápio.</p>', star = m.d.some(x => x.n.endsWith('*'));
    $('#dlg').className = ''; $('#dlg').innerHTML = `<h2>${esc(m.name)}</h2><p class="soft">${MT[m.t]}. ${m.at ? `Perto de ${esc(nearRide(m.at).short)}, ${mins(m.at)} min a pé.` : esc(m.where) + ' Não achei o ponto exato no mapa.'}</p>${m.note ? `<p>${esc(m.note)}</p>` : ''}${st.kids ? kid : ''}<h3>Pratos</h3>${li(m.d)}${star ? '<p class="soft">* Não entra no Dining Deal.</p>' : ''}${st.kids ? '' : kid}<div class="act" style="margin-top:18px">${m.at ? `<button class="pri" data-go="${esc(JSON.stringify([m.name, m.at]))}">Como chegar</button><button data-place="${esc(JSON.stringify({ t: 'c', name: m.name, at: m.at }))}">Ver no mapa</button>` : ''}<button data-do="cardapios">Outros restaurantes</button><button data-do="close">Fechar</button></div><p class="cred">Conferido em 27/12/2026. Preço em dólar, sem imposto. Pode mudar.</p>`;
    if (!$('#dlg').open) $('#dlg').showModal(); $('#dlg').scrollTop = 0;
  }
  // ---- antes de entrar na atração, e por onde os blogs mandam começar
  function before(r) {
    if (r.play || !root.ANTES?.[st.park]) return ''; const a = { ...root.ANTES[st.park]['*'], ...root.ANTES[st.park][r.short] }, F = [['d', 'Detector de metais'], ['l', 'Locker e bolsa'], ['c', 'Celular'], ['f', 'Quem espera com a criança']], no = F.filter(([k]) => !a[k]).map(x => x[1].toLowerCase());
    return `<h3>Antes de entrar</h3><dl class="antes">${F.filter(([k]) => a[k]).map(([k, n]) => `<dt>${n}</dt><dd>${esc(a[k])}</dd>`).join('')}${no.length ? `<dt>Não confirmado</dt><dd class="soft">${esc(no.join(', ').replace(/^./, x => x.toUpperCase()))}. Pergunte na entrada.</dd>` : ''}</dl>`;
  }
  function tips() {
    const l = [...(root.DICAS?.[st.park] || [])].sort((a, b) => st.kids ? (b[4] || 0) - (a[4] || 0) : 0); if (!l.length) return '';
    return `<details class="dicas"><summary>Por onde começar, segundo blogs brasileiros</summary>${l.map(([b, d, t, u]) => `<p>${esc(t)}<br><a href="${u}" target="_blank" rel="noopener">${esc(b)}</a>${d ? `<small>, ${d}</small>` : ''}</p>`).join('')}<p class="soft">É opinião deles. O roteiro do app segue a fila de agora e pode mandar para outro lado.</p></details>`;
  }
  function detail(id) {
    const r = E.byId[id], d = doneToday().includes(id); pick = id; let body = '', ph = photos(r);
    const w = r.meal || r.show ? null : waitNow(r), tags = r.about ? `<p class="tags"><span>${esc(r.kind)}</span>${r.show ? '' : `<span>Emoção: ${['', 'leve', 'média', 'forte', 'radical'][r.thrill]}</span>`}${r.wet ? `<span>${r.wet > 1 ? 'Molha bastante' : 'Pode molhar'}</span>` : ''}${badges(r)}</p><p>${esc(r.about)}</p>` : '';
    const nowTxt = !w ? '' : w.off ? `<p class="big soft">${w.off === 'reforma' ? 'Em reforma' : w.off === 'parada' ? 'Parada agora' : 'Fechada agora'}${r.off && result.d < r.off && !(result.d < r.from) ? `, volta prevista para ${r.back || esc(dayName(r.off))}` : ''}</p>` : w.free ? `<p class="big lo">${w.free === 'livre' ? 'Entrada livre, sem fila' : 'Aberto agora'}</p>${w.free === 'livre' ? '' : '<p class="soft">O parque não informa a fila desta atração.</p>'}` : `<p class="big ${cls(w.w)}">${w.w} min de fila ${w.est ? '(estimativa)' : 'agora'}</p>${norm(r, w)}`;
    if (r.meal) body = '<p>Mude o horário em Ajustes.</p><div class="act"><button data-do="cardapios">Restaurantes e cardápios</button></div>';
    else if (r.show) body = `<p class="soft">${E.LANDS[r.land].name}</p>${tags}<p><b>Sessões:</b> ${E.times(r, result.ctx).map(hm).join(', ') || 'horário ainda não publicado'}</p>`;
    else {
      const f = E.forecast(r, result.ctx, result.lv ? result.ctx.now : 0), mx = Math.max(...f.map(x => x.w), 1), b = best(r);
      body = `<p class="soft">${E.LANDS[r.land].name}</p>${nowTxt}${tags}<p class="${r.rule ? '' : 'soft'}">${r.rule ? `<b>Altura:</b> ${r.rule}` : r.min ? `Altura mínima ${(r.min / 100).toFixed(2).replace('.', ',')} m.` : 'Sem altura mínima informada.'}${r.max ? ` Máxima ${(r.max / 100).toFixed(2).replace('.', ',')} m.` : ''}${r.sr === 1 ? ' Costuma ter fila individual.' : ''}</p>${srBox(r, w)}${before(r)}${llBox(r)}${w?.off || r.nw ? '' : b ? `<p><b>Melhor hora: ${b.now ? 'agora, não deve cair mais hoje' : `perto das ${hm(b.t)}, uns ${b.w} min`}.</b></p><p class="soft">Previsão por hora</p>` : ''}${(r.nw ? [] : f).map(x => `<div class="bar"><span>${hm(x.t)}</span><span class="${cls(x.w)}"><i style="width:${Math.max(2, x.w / mx * 100)}%"></i></span><span>${x.w} min</span></div>`).join('')}`;
    }
    $('#dlg').className = ''; $('#dlg').innerHTML = `${st.eco ? '' : ph.length > 1 ? `<div class="gal">${ph.map(p => `<img src="img/f/${p.f}.jpg" alt="${esc(r.name)}">`).join('')}</div>` : r.extra && !ph.length ? '' : `<img class="cover" src="${art(r)}" alt="">`}<h2>${esc(r.name)}</h2>${body}<div class="act" style="margin-top:18px">${d ? `<button class="pri" data-undo="${id}">Quero repetir</button>` : `${result.lv ? `<button class="pri" data-done="${id}">Já fui</button>` : ''}${r.meal ? '' : `<button data-goid="${id}">Como chegar</button><button data-force="${id}">${result.lv ? 'Ir agora' : 'Começar por aqui'}</button>`}`}<button data-do="close">Fechar</button></div>${st.eco ? '' : ph.length ? `<p class="cred">${ph.map(credit).join('. ')}.</p>` : r.meal || r.extra ? '' : '<p class="cred">Ilustração feita com IA.</p>'}`;
    if (!$('#dlg').open) $('#dlg').showModal(); $('#dlg').scrollTop = 0;
  }
  function render() {
    if (st.eco && st.tab === 'mapa') st.tab = 'agora'; document.body.dataset.eco = st.eco ? 1 : 0; document.body.dataset.tab = st.tab; document.body.dataset.full = st.tab === 'mapa' && realMap() ? 1 : 0; renderTop(); if (!result) { $('#view').innerHTML = '<div class="wrap"><p class="note">Buscando as filas do parque…</p></div>'; return; } $('#view').innerHTML = views[st.tab](); if (st.tab === 'mapa' && realMap()) mountMap();
    document.querySelectorAll('#tabs button').forEach(b => b.dataset.tab === st.tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  }
  let tt, undo; function toast(m, u, label = 'Desfazer') { undo = u; $('#toast').innerHTML = `<span>${esc(m)}</span>${u ? `<button data-do="undo">${label}</button>` : ''}`; $('#toast').classList.add('on'); clearTimeout(tt); tt = setTimeout(() => $('#toast').classList.remove('on'), 6000); }

  // ---- ações
  function markDone(id, on) { const d = visitDate(), a = doneToday().filter(x => x !== id); if (on) a.push(id); ps.done[d] = a; if (ps.force === id && on) ps.force = null; }
  // tudo o que serve para os pequenos neste parque, do mais perto para o mais longe
  function kidList() {
    const { ctx, lv } = result, pos = ctx.pos.at, sort = l => l.sort((a, b) => E.meters(pos, a.at) - E.meters(pos, b.at)), cm = m => (m / 100).toFixed(2).replace('.', ',');
    const row = i => { const w = i.show ? null : waitNow(i), n = i.show ? E.times(i, ctx).filter(t => !lv || t >= ctx.now) : [], v = i.show ? n.length ? hm(n[0]) : '–' : w?.off || w?.free || (w ? `${w.w} min` : i.play ? 'livre' : i.nw ? 'sem fila informada' : `~${Math.round(E.mean(i, ctx))} min`); return `<button class="row" data-ride="${i.id}">${thumb(i)}<span><b>${esc(i.name)}</b><small>${esc(i.kind || '')}, ${mins(i.at)} min a pé</small>${i.show ? '' : `<small class="nv ${tooShort(i) ? 'hi' : 'soft'}">${tooShort(i) ? 'Não pode com a altura informada' : esc(i.rule || (i.min ? `Altura mínima ${cm(i.min)} m` : 'Sem altura mínima informada'))}</small>`}</span><span class="num ${i.show ? 'show' : w?.off ? 'soft' : w ? cls(w.w) : 'soft'}"><small>${v}</small></span></button>`; };
    const R = E.RIDES.filter(i => i.kid), sec = (t, l) => l.length ? `<h2>${t}</h2>${sort(l).map(row).join('')}` : '';
    $('#dlg').className = 'full'; $('#dlg').innerHTML = `<div class="shead"><h2 style="flex:1;align-self:center">Para crianças</h2><button data-do="close" aria-label="Fechar">${ic('x')}</button></div><p class="soft">${E.PARK.name}. Primeiro, o que está mais perto. ${lv ? '' : 'O parque está fechado ou você está vendo outro dia: os tempos são previsão.'}</p><label class="set"><span>Altura da criança menor, em cm<small>Tira do roteiro o que ela não pode ir</small></span><input type="number" id="k-height" data-set="height" inputmode="numeric" min="50" max="210" value="${st.height || ''}"></label>${sec('Brinquedos', R.filter(i => !i.play))}${sec('Parquinhos e bichos', R.filter(i => i.play))}${sec('Shows e personagens', E.SHOWS.filter(i => i.kid))}<p class="cred">Alturas informadas pelos parques em dezembro de 2026. A placa na entrada é a que vale. “Sem fila informada” quer dizer que o parque não publica a espera.</p>`;
    if (!$('#dlg').open) $('#dlg').showModal(); $('#dlg').scrollTop = 0;
  }
  const acts = {
    kids() { st.kids = !st.kids; ps.prev = null; ps.force = null; fitted = null; compute(); toast(st.kids ? 'Agora só o que serve para crianças.' : 'Modo Crianças desligado.', st.kids ? kidList : null, 'Ver lista'); },
    kidlist() { kidList(); }, passos() { if (rota) stepsOpen(); }, fimrota() { stopRota(); render(); }, rotagoogle() { if (rota) gmaps(rota.at); },
    refresh, close() { }, search() { openSearch(); }, unfocus() { focus = null; render(); },
    esquema() { st.mapa = realMap() ? 'esquema' : 'real'; save(); render(); scrollTo(0, 0); },
    car() {
      const c = st.car || {}, inp = (k, l, s, ph) => `<label class="set"><span>${l}${s ? `<small>${s}</small>` : ''}</span><input type="text" id="c-${k}" maxlength="60" placeholder="${ph}" value="${esc(c[k] || '')}"></label>`;
      $('#dlg').className = ''; $('#dlg').innerHTML = `<h2>Onde deixei o carro</h2>${c.when ? `<p class="soft">Anotado em ${esc(dayName(c.when.date))}, às ${hm(c.when.min)}.${c.at ? ' Com o lugar do GPS.' : ''}</p>` : ''}${inp('g', 'Garagem ou setor', '', 'Ex.: King Kong')}${inp('a', 'Andar', '', 'Ex.: 3')}${inp('f', 'Fileira', '', 'Ex.: 312')}${inp('n', 'Observação', '', 'Ex.: perto do elevador')}
      ${c.at ? `<p style="margin-top:14px"><a target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&travelmode=walking&destination=${c.at.join(',')}">Abrir caminho até o carro</a></p>` : ''}<div class="act" style="margin-top:18px"><button class="pri" data-do="carsave">Guardar</button><button data-do="cargps">Guardar com GPS</button>${st.car ? '<button data-do="cardel">Apagar</button>' : ''}<button data-do="close">Fechar</button></div><p class="cred">Use o GPS ao lado do carro. Dentro de garagem ele pode errar: anote também o andar e a fileira. Fica só neste celular.</p>`;
      $('#dlg').showModal();
    },
    carsave() { saveCar(); if (!carTxt() && !st.car.at) { st.car = null; return toast('Escreva a garagem ou a fileira, ou use o GPS.'); } save(); render(); toast('Lugar do carro guardado.'); },
    cargps() {
      saveCar(); if (carTxt()) save(); else if (!st.car.at) st.car = null;
      if (!navigator.geolocation) return toast('Este navegador não tem GPS.'); const old = st.car; toast('Procurando você…');
      navigator.geolocation.getCurrentPosition(p => { st.car = { ...(old || { when: now() }), at: [p.coords.latitude, p.coords.longitude] }; save(); render(); toast('Lugar do carro guardado com GPS.'); }, () => { render(); toast(old ? 'Guardei o texto, mas não consegui o GPS.' : 'Não consegui sua localização. Escreva a garagem e a fileira.'); }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 10000 });
    },
    cardel() { const old = st.car; st.car = null; save(); render(); toast('Lugar do carro apagado.', () => { st.car = old; }); },
    cardapios() { menuList(); },
    comidas() {
      const pos = (result?.ctx.pos || ENTRANCE).at, pl = food(), G = {};
      for (const [land, dish, place, about, app, osm] of root.COMIDAS?.[st.park] || []) {
        const p = pl.find(x => x[1] === (osm || place)), at = p && [p[2], p[3]], l = land || (at ? nearRide(at).land : ''), g = G[l] ??= { m: Infinity, l: [] };
        g.m = Math.min(g.m, ...(at ? [E.meters(pos, at)] : []), ...E.RIDES.filter(r => r.land === l).map(r => E.meters(pos, r.at))); g.l.push({ dish, place, about, app, at });
      }
      const row = x => { const b = `<span><b>${esc(x.dish)}</b><small>${esc(x.place)}</small><small>${esc(x.about)}.</small>${x.app ? '<small class="ll">Aceita pedido pelo app</small>' : ''}</span>`; return x.at ? `<button class="row" data-place="${esc(JSON.stringify({ t: 'c', name: x.place, at: x.at }))}">${b}<span class="num">${mins(x.at)} <small>min a pé</small></span></button>` : `<div class="row">${b}</div>`; };
      $('#dlg').className = 'full'; $('#dlg').innerHTML = `<div class="shead"><h2 style="flex:1;align-self:center">O que provar</h2><button data-do="close" aria-label="Fechar">${ic('x')}</button></div><p class="soft">${E.PARK.name}. Primeiro, a área mais perto de você. Toque para ver no mapa.</p><p class="soft">${E.PARK.disney ? 'Pedido antecipado: app My Disney Experience, em mais de 60 lugares da Disney.' : ['sea', 'bgt'].includes(st.park) ? 'Alguns restaurantes aceitam pedido pelo celular, no site ou app do parque.' : 'Pedido antecipado: app Universal Orlando, em lugares selecionados.'} O selo aparece só onde deu para confirmar.</p>${Object.entries(G).sort((a, b) => a[1].m - b[1].m).map(([l, g]) => `<h2>${esc(E.LANDS[l]?.name || l)}</h2>${g.l.map(row).join('')}`).join('')}<div class="act" style="margin-top:18px"><button data-do="todas">Ver todos os lugares para comer</button></div><p class="cred">Lista conferida em dezembro de 2026. Cardápio muda: confirme no app do parque.</p>`;
      if (!$('#dlg').open) $('#dlg').showModal(); $('#dlg').scrollTop = 0;
    },
    todas() { openSearch('c'); },
    legenda() {
      const { lv, shut } = result;
      $('#dlg').className = ''; $('#dlg').innerHTML = `<h2>Como ler o mapa</h2><p class="leg"><b class="pin lo"><b>15</b></b> até 20 min</p><p class="leg"><b class="pin mid"><b>35</b></b> de 21 a 45 min</p><p class="leg"><b class="pin hi"><b>70</b></b> mais de 45 min</p><p class="leg"><b class="pin show"><b>14:30</b></b> próxima sessão de show</p><p class="leg"><b class="pin soft"><b>–</b></b> fechada ou parada</p><p>${st.mapMode === 'hora' ? 'O horário é a previsão de menor fila até o parque fechar. “Já” quer dizer que agora é o melhor momento.' : lv ? 'Com ~ é estimativa, porque o parque não informou. ▲ subindo, ▼ caindo.' : 'O parque está fechado: os números são a média esperada para o dia.'} O anel marca sua próxima parada. A linha liga o número ao lugar exato. Em parque com muita coisa, o menos importante para você vira um pontinho: toque nele ou aproxime o mapa.</p><p>Em Comida e Banheiros aparecem os 10 mais perto; aproxime o mapa para ver todos.</p>${shut.length ? `<p class="note">Fechadas, fora do roteiro: ${shut.map(i => esc(i.short).replace(/\.$/, '')).join(', ')}.</p>` : ''}<div class="act"><button data-do="close">Fechar</button></div>`;
      $('#dlg').showModal();
    }, demo() { location.search = '?demo=1'; }, exit() { location.href = location.pathname; }, undo() { const f = undo; $('#toast').classList.remove('on'); compute(); f?.(); if (f !== kidList) compute(); }, unforce() { ps.force = null; ps.prev = null; compute(); },
    rain() { st.rain = raining() ? 0 : Date.now() + 90 * 60000; ps.force = null; ps.prev = null; compute(); },
    wc() {
      const p = result?.ctx.pos || ENTRANCE, l = E.PARK.wc.map(at => ({ at, m: E.meters(p.at, at) })).sort((a, b) => a.m - b.m).slice(0, 4), near = at => E.RIDES.reduce((a, r) => E.meters(at, r.at) < E.meters(at, a.at) ? r : a);
      $('#dlg').className = ''; $('#dlg').innerHTML = `<h2>Banheiros mais perto</h2><p class="soft">${gps ? 'Pelo GPS do celular.' : `Contando de ${E.byId[ps.pos] ? esc(E.byId[ps.pos].short) : 'a entrada'}. Use o GPS para acertar.`} Costuma haver bebedouro ao lado.</p>${l.map(x => `<button class="row" data-go="${esc(JSON.stringify(['Banheiro', x.at]))}"><span><b>Perto de ${esc(near(x.at).name)}</b><small>Ver o caminho</small></span><span class="num">${Math.max(1, Math.round(x.m * 1.4 / 65))} <small>min</small></span></button>`).join('')}<div class="act" style="margin-top:18px"><button class="pri" data-do="gps">Usar GPS</button><button data-do="close">Fechar</button></div><p class="cred">Dados © colaboradores do OpenStreetMap.</p>`;
      $('#dlg').showModal();
    },
    async share() {
      const parks = {}; for (const k in st.parks) { const { done, crowd, date } = st.parks[k]; parks[k] = { done, crowd, date }; }
      const { park, height, sr, express, early, meal, pri } = st, url = location.origin + location.pathname + '#plano=' + btoa(JSON.stringify({ v: 1, park, height, sr, express, early, meal, pri, parks })).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      try { if (navigator.share) return await navigator.share({ title: 'Meu plano dos parques', url }); } catch (e) { if (e.name === 'AbortError') return; }
      try { await navigator.clipboard.writeText(url); toast('Link copiado. Mande para o outro celular.'); } catch { prompt('Copie este link:', url); }
    },
    paste() { const t = prompt('Cole aqui o link recebido:'); if (t) importPlan(t); },
    reset() { if (!confirm(`Apagar o que você marcou hoje em ${E.PARK.name}? Suas escolhas em Ajustes continuam.`)) return; delete ps.done[visitDate()]; Object.assign(ps, { snooze: {}, force: null, prev: null, pos: null }); st.rain = 0; gps = null; compute(); toast('Dia recomeçado.'); },
    async reload() {
      // só apaga a cópia guardada se houver internet para baixar outra
      try { const c = new AbortController(); setTimeout(() => c.abort(), 6000); if (!(await fetch('manifest.webmanifest?t=' + Date.now(), { cache: 'no-store', signal: c.signal })).ok) throw 0; } catch { return toast('Sem internet boa agora. Tente de novo mais tarde.'); }
      for (const r of await navigator.serviceWorker?.getRegistrations() || []) if (r.scope.startsWith(new URL('./', location.href).href)) await r.unregister();
      for (const k of await caches.keys()) if (k.startsWith('epic-')) await caches.delete(k);
      location.reload();
    },
    gps() {
      if (!navigator.geolocation) return toast('Este navegador não tem GPS.');
      toast('Procurando você…');
      navigator.geolocation.getCurrentPosition(p => { const q = [p.coords.latitude, p.coords.longitude]; if (E.meters(q, ENTRANCE.at) > 1500) { gps = null; toast('Você ainda não está no parque. No dia, toque de novo.'); } else { gps = q; toast('Localização atualizada.'); if (st.tab === 'mapa' && realMap() && L_) L_.setView(q, Math.max(17.5, L_.getZoom()), { animate: false }); } compute(); }, () => toast('Não consegui sua localização. Libere o GPS para este site.'), { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 });
    },
  };
  // plano recebido: só entra o que o app conhece, no formato certo
  function importPlan(text) {
    let p; try { p = JSON.parse(atob(text.split('#plano=').pop().trim().replace(/-/g, '+').replace(/_/g, '/'))); if (p.v !== 1 || !isObj(p.parks)) throw 0; } catch { return toast('Este link não tem um plano válido.'); }
    if (!confirm('Trocar suas escolhas e o que já marcou pelo plano recebido?')) return;
    const known = new Set(Object.values(E.PARKS).flatMap(k => [...k.rides, ...k.shows].map(i => i.id)).concat('almoco')), day = d => /^\d{4}-\d\d-\d\d$/.test(d);
    for (const k of ['sr', 'express', 'early']) st[k] = !!p[k];
    st.height = p.height > 0 && p.height < 250 ? +p.height : 0; if (/^\d\d:\d\d$/.test(p.meal)) st.meal = p.meal;
    st.pri = Object.fromEntries(Object.entries(isObj(p.pri) ? p.pri : {}).filter(([i, v]) => known.has(i) && [0, 1, 2].includes(v)));
    for (const k in E.PARKS) {
      const x = isObj(p.parks[k]) ? p.parks[k] : {}, me = st.parks[k] ??= {};
      me.done = Object.fromEntries(Object.entries(isObj(x.done) ? x.done : {}).filter(([d, l]) => day(d) && Array.isArray(l)).map(([d, l]) => [d, l.filter(i => known.has(i))]));
      me.crowd = Object.fromEntries(Object.entries(isObj(x.crowd) ? x.crowd : {}).filter(([d, v]) => day(d) && [.75, 1, 1.45].includes(v))); me.date = day(x.date) ? x.date : null; me.force = me.prev = null; me.snooze = {};
    }
    openPark(E.PARKS[p.park] ? p.park : st.park); st.tab = 'mapa'; save(); if (Object.keys(days).length) compute(); else render(); turn++; loading = 0; refresh(); toast('Plano recebido.');
  }
  document.addEventListener('click', e => {
    if (e.target === $('#dlg')) return $('#dlg').close();
    const b = e.target.closest('button,[data-ride]'); if (!b) return; const D = b.dataset;
    if (D.cat) { cat = D.cat; return drawFound(); }
    if (b.closest('#dlg')) $('#dlg').close();
    if (D.menu) return menuOpen(D.menu); if (D.mf != null) return menuList(D.mf);
    if (D.go) return go(...JSON.parse(D.go)); if (D.goid) { const i = E.byId[D.goid]; return go(i.short, i.at); }
    if (D.tab === 'mapa' && st.tab === 'mapa' && realMap() && L_) { focus = null; render(); fitPark(); } // tocar de novo em Mapa mostra o parque inteiro
    else if (D.tab) { st.tab = D.tab; save(); render(); scrollTo(0, 0); }
    else if (D.do) acts[D.do]();
    else if (D.place) goPlace(JSON.parse(D.place));
    else if (D.find) { if (D.park) { turn++; loading = 0; openPark(D.park); save(); compute(); refresh(); } focus = null; layer = ''; render(); if (st.tab === 'mapa' && realMap()) L_.setView(E.byId[D.find].at, Math.max(17.5, L_.getZoom()), { animate: false }); detail(D.find); }
    else if (D.layer) { layer = layer === D.layer ? '' : D.layer; focus = null; const x = $('.mtop .chips').scrollLeft; render(); $('.mtop .chips').scrollLeft = x; }
    else if (D.wx || D.wxday) wxOpen(D.wx || D.wxday);
    else if (D.fix) editFix(D.fix, D.ref);
    else if ('savefix' in D) saveFix(D.savefix, D.day);
    else if (D.delfix) toast('Horário apagado.', delFix(D.delfix));
    else if (D.done?.startsWith('fix')) { const id = D.done.slice(3), f = st.fix.find(x => x.id === id), back = delFix(id), old = [ps.pos, gps, ps.prev]; if (f.ref) { markDone(f.ref, true); ps.pos = f.ref; gps = null; } compute(); scrollTo(0, 0); toast(`${f.name}: feito.`, () => { back(); if (f.ref) markDone(f.ref, false); [ps.pos, gps, ps.prev] = old; }); }
    else if (D.ride) detail(D.ride);
    else if (D.done) { const id = D.done, old = [ps.pos, gps, ps.prev]; markDone(id, true); if (!E.byId[id].meal) { ps.pos = id; gps = null; } compute(); scrollTo(0, 0); toast(`${E.byId[id].short}: feito.`, () => { markDone(id, false); [ps.pos, gps, ps.prev] = old; }); }
    else if (D.undo) { markDone(D.undo, false); compute(); }
    else if (D.snooze) { const id = D.snooze, prev = ps.prev; ps.snooze[id] = Date.now() + 45 * 60000; ps.force = null; compute(); toast(`${E.byId[id].short} volta em 45 min.`, () => { delete ps.snooze[id]; ps.prev = prev; }); }
    else if (D.force) { const id = D.force; ps.force = id; delete ps.snooze[id]; if (priOf(E.byId[id]) === 0) st.pri[id] = 1; compute(); scrollTo(0, 0); if (tooShort(E.byId[id])) toast('Alguém do grupo não tem a altura mínima.'); }
    else if (D.date) { ps.date = D.date; ps.force = null; const x = $('.chips').scrollLeft; compute(); $('.chips').scrollLeft = x; }
    else if (D.crowd) { ps.crowd[visitDate()] = +D.crowd; compute(); }
    else if (D.map) { st.mapMode = D.map; save(); render(); }
    else if (D.sort) { st.sort = D.sort; save(); render(); }
    else if (D.pri) { const [i, v] = D.pri.split(':'); st.pri[i] = +v; compute(); }
  });
  document.addEventListener('input', e => { if (e.target.id === 'q') { term = e.target.value; drawFound(); } });
  document.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('g[data-ride]')) { e.preventDefault(); detail(e.target.dataset.ride); } });
  document.addEventListener('change', e => { if (e.target.id === 'park') { e.target.blur(); turn++; loading = 0; openPark(e.target.value); save(); compute(); scrollTo(0, 0); return refresh(); } const k = e.target.dataset.set; if (!k) return; st[k] = e.target.type === 'checkbox' ? e.target.checked : k === 'height' ? +e.target.value : k === 'theme' ? e.target.value : e.target.value || '12:30'; ps.prev = null; if (k === 'theme' || k === 'eco') theme(); if (k === 'kids') { ps.force = null; fitted = null; } compute(); if (e.target.id === 'k-height') kidList(); if (k === 'eco' && !st.eco) refresh(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) swReg?.update().catch(() => { }); if (!document.hidden && !st.eco && Date.now() - liveStamp > 60000) refresh(); });
  addEventListener('online', () => st.eco || refresh());
  setInterval(() => { if (!st.eco && !document.hidden && !$('#dlg').open && !document.activeElement?.matches('input,select')) refresh(); }, 180000);
  setInterval(renderTop, 30000);
  function theme() { document.documentElement.dataset.theme = st.eco ? 'escuro' : st.theme || 'claro'; document.documentElement.toggleAttribute('data-eco', !!st.eco); }
  theme();
  // no Android dá para saber a bateria: oferece o modo econômico uma vez, abaixo de 20%
  navigator.getBattery?.().then(b => { let said; const f = () => { if (!said && !st.eco && !b.charging && b.level <= .2) { said = 1; toast('Bateria em 20% ou menos.', () => { st.eco = true; theme(); }, 'Economizar'); } }; b.addEventListener('levelchange', f); f(); }).catch(() => { });
  let swReg; if ('serviceWorker' in navigator) {
    const had = navigator.serviceWorker.controller; let done;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (had && !done) { done = 1; location.reload(); } }); // versão nova chegou inteira
    navigator.serviceWorker.register('sw.js').then(r => swReg = r).catch(() => { });
  }
  openPark(st.park); if (Object.keys(days).length) compute(); else render(); refresh();
  if (location.hash.startsWith('#plano=') && !demo) { const h = location.hash; history.replaceState(null, '', location.pathname); importPlan(h); }
}
