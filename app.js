{
  const E = Engine, API = 'https://api.themeparks.wiki/v1/entity/12dbb85b-265f-44e6-bccf-f1faa17211fc/', KEY = 'epic1';
  const ENTRANCE = { land: 'celestial', at: [28.4396, -81.4466] }, demo = new URLSearchParams(location.search).get('demo');
  const $ = s => document.querySelector(s), esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
  const st = Object.assign({ tab: 'agora', pri: {}, done: {}, snooze: {}, height: 0, sr: false, express: false, early: false, meal: '12:30', crowd: {}, sort: 'fila', hist: {} }, load());
  const save = () => { if (!demo) try { localStorage.setItem(KEY, JSON.stringify(st)); } catch { } };
  if (demo) Object.assign(st, { done: {}, snooze: {}, date: null, tab: 'agora', pos: null, force: null, hist: {}, prev: null });

  // ---- tempo: sempre no fuso de Orlando
  const parkTime = d => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d).map(x => [x.type, x.value])); return { date: `${p.year}-${p.month}-${p.day}`, min: p.hour * 60 + +p.minute }; };
  const demoStart = Date.now(), now = () => { const t = parkTime(new Date()); if (demo) t.min = 800 + Math.floor((Date.now() - demoStart) / 60000); return t; };
  const hm = t => { t = Math.round(t); return `${Math.floor(t / 60) % 24}:${String(t % 60).padStart(2, '0')}`; };
  const dayName = d => new Date(d + 'T12:00:00Z').toLocaleDateString('pt-BR', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).replace(/\./g, '');
  const isBusy = d => { const m = d.slice(5); return m >= '12-20' || m <= '01-03'; };

  // ---- dados
  let days = st.days || {}, live = null, liveAt = 0, liveStamp = 0, shows = st.shows || {}, err = '', loading = false, gps = null, result = null, pick = null;
  if (st.lastLive && !demo) ({ live, stamp: liveStamp } = st.lastLive);
  function readSchedule(s) {
    const out = {};
    for (const x of s.schedule || []) {
      const a = parkTime(new Date(x.openingTime)), b = parkTime(new Date(x.closingTime)), d = out[x.date] ??= {};
      if (x.type === 'OPERATING') { d.open = a.min; d.close = b.min <= a.min ? b.min + 1440 : b.min; } else if (x.type === 'EXTRA_HOURS') d.early = Math.min(d.early ?? 9999, a.min);
    }
    for (const k in out) { if (out[k].open == null) delete out[k]; else if (!(out[k].early < out[k].open)) delete out[k].early; }
    return out;
  }
  function readLive(j) {
    const out = {}, sh = {};
    for (const x of j.liveData || []) {
      if (!E.byId[x.id]) continue;
      const q = x.queue || {}, n = v => Number.isFinite(v?.waitTime) ? v.waitTime : null;
      out[x.id] = { status: x.status, wait: n(q.STANDBY), single: n(q.SINGLE_RIDER), express: n(q.PAID_STANDBY) };
      for (const s of x.showtimes || []) { if (!s.startTime) continue; const t = parkTime(new Date(s.startTime)); ((sh[t.date] ??= {})[x.id] ??= []).push(t.min); }
    }
    for (const d in sh) for (const i in sh[d]) sh[d][i].sort((a, b) => a - b);
    return { out, sh };
  }
  const get = async p => { const c = new AbortController(), t = setTimeout(() => c.abort(), 12000); try { const r = await fetch(API + p, { cache: 'no-store', signal: c.signal }); if (!r.ok) throw Error(r.status); return await r.json(); } finally { clearTimeout(t); } };
  function demoLive() {
    const d = today(), f = [.35, 1.1, .8, 1.3, .6, 1, 1.4, .7, 1.2, 1, 1, .8, 1]; live = {};
    E.RIDES.forEach((r, i) => live[r.id] = { status: i === 1 ? 'DOWN' : 'OPERATING', wait: i === 1 ? null : Math.round(E.typical(r, now().min, d) * f[i] / 5) * 5, single: r.sr && i !== 1 ? 10 : null, express: null });
    liveStamp = Date.now();
  }
  async function refresh() {
    if (loading) return; loading = true; err = ''; renderTop();
    try {
      if (demo) demoLive();
      else {
        const [l, s] = await Promise.allSettled([get('live'), get('schedule')]);
        if (s.status === 'fulfilled') { days = readSchedule(s.value); st.days = days; }
        if (l.status === 'rejected') throw l.reason;
        const r = readLive(l.value); live = r.out; Object.assign(shows, r.sh);
        for (const d in shows) if (d < now().date) delete shows[d];
        liveStamp = Date.now(); st.shows = shows; st.lastLive = { live, stamp: liveStamp };
        const t = now(); if (st.hist.date !== t.date) st.hist = { date: t.date, w: {} };
        if (openNow()) for (const id in live) if (live[id].wait != null) (st.hist.w[id] ??= []).push([t.min, live[id].wait]);
        for (const id in st.hist.w) st.hist.w[id] = st.hist.w[id].slice(-60);
      }
    } catch { err = 'Sem conexão com as filas ao vivo.'; }
    loading = false; save(); compute();
  }
  const today = () => (demo ? { open: 600, close: 1320, early: 540 } : days[now().date]);
  const openNow = () => { const d = today(), t = now().min; return !!d && t >= (st.early && d.early || d.open) && t < d.close; };
  const visitDate = () => {
    const t = now(); if (demo) return t.date;
    const valid = Object.keys(days).filter(d => d > t.date || (d === t.date && t.min < days[d].close)).sort();
    return valid.includes(st.date) ? st.date : valid[0] || t.date;
  };
  const isLive = () => openNow() && visitDate() === now().date;
  const doneToday = () => st.done[visitDate()] || [];
  const priOf = i => st.pri[i.id] ?? i.pri, tooShort = i => i.min && st.height && st.height < i.min;
  const crowdOf = d => st.crowd[d] ?? (isBusy(d) ? 1.45 : 1);

  function context(d) {
    const t = now(), day = (demo ? today() : days[d]) || { open: 600, close: 1260 }, lv = isLive();
    const fresh = lv && live && Date.now() - liveStamp < 90 * 60000, start = lv ? t.min : (d === t.date && t.min > day.open ? t.min : st.early && day.early || day.open);
    const last = E.byId[st.pos], pos = lv && gps ? nearest(gps) : lv && last ? last : ENTRANCE;
    const [h, m] = (st.meal || '12:30').split(':').map(Number);
    return { day, start, now: t.min, pos, meal: h * 60 + m, crowd: crowdOf(d), live: fresh ? live : null, liveAt: t.min - (Date.now() - liveStamp) / 60000, sr: st.sr, express: st.express, showTimes: shows[d] };
  }
  function nearest(p) { const best = E.RIDES.reduce((a, r) => E.meters(p, r.at) < E.meters(p, a.at) ? r : a); return { land: best.land, at: p }; }
  function compute() {
    const d = visitDate(), ctx = context(d), dn = doneToday(), lv = isLive();
    const pool = E.ITEMS.filter(i => !dn.includes(i.id) && priOf(i) > 0 && !tooShort(i) && !(ctx.live && ctx.live[i.id]?.status === 'REFURBISHMENT') && !(i.meal && ctx.start > ctx.meal + 120)).map(i => ({ ...i, p: priOf(i) }));
    const items = lv ? pool.filter(i => !(st.snooze[i.id] > Date.now())) : pool;
    if (st.force && !items.some(i => i.id === st.force)) st.force = null;
    result = { ...E.plan(items, ctx, { alts: lv, prev: st.prev, force: st.force }), ctx, d, lv, all: pool.length, snoozed: pool.length - items.length };
    st.prev = lv ? result.stops[0]?.it.id : null; save(); render();
  }

  // ---- imagens: uma por atração marcante, a da área para o resto
  const ART = { 'Stardust': 'cometas', 'Mine-Cart': 'mina', 'Werewolf': 'lobo' }, LAND_ART = { celestial: 'celestial', nintendo: 'pistas', dark: 'castelo', berk: 'berk', potter: 'magia' };
  const art = i => `img/${ART[i.short] || LAND_ART[i.land] || 'celestial'}.jpg`;
  const thumb = i => `<img class="th" src="${art(i)}" alt="" width="64" height="64" loading="lazy">`;

  // ---- telas
  const cls = w => w == null ? 'soft' : w <= 20 ? 'lo' : w <= 45 ? 'mid' : 'hi';
  const waitNow = r => { const c = result.ctx, l = c.live?.[r.id]; if (!result.lv) return null; if (l && l.status !== 'OPERATING') return { off: l.status === 'DOWN' ? 'parada' : l.status === 'REFURBISHMENT' ? 'reforma' : 'fechada' }; return { w: Math.max(0, E.wait(r, c.now, c)), est: !l || l.wait == null }; };
  const trend = r => { const h = st.hist.date === now().date && st.hist.w[r.id]; if (!h || h.length < 2) return ''; const l = h[h.length - 1], o = [...h].reverse().find(x => l[0] - x[0] >= 20); if (!o) return ''; const d = l[1] - o[1]; return d <= -10 ? `, caiu ${-d} min` : d >= 10 ? `, subiu ${d} min` : ''; };
  const best = r => { const c = result.ctx, f = E.forecast(r, c, result.lv ? c.now : c.day.open); return f.length ? f.reduce((a, b) => b.w < a.w ? b : a) : null; };
  function why(s) {
    const c = result.ctx, r = s.it, out = [];
    if (r.meal) return 'É a hora que você escolheu para comer, e no almoço várias filas estão no pico.';
    if (r.show) return `Próxima sessão às ${hm(s.begin)}. Chegue uns 10 minutos antes.`;
    if (st.force === r.id) out.push('Você escolheu começar por aqui.');
    const later = E.wait(r, Math.min(s.arrive + 90, c.day.close - 30), c), typ = Math.round(r.avg * c.crowd);
    if (s.wait <= typ * .7) out.push(`Fila de ${s.wait} min, bem abaixo dos ${typ} min esperados para o dia.`);
    if (later >= s.wait + 10) out.push(`Em 1h30 deve subir para uns ${later} min.`);
    if (s.walk <= 3) out.push('Fica pertinho de você.');
    return out.join(' ') || 'É a ordem que soma menos fila e menos caminhada no resto do dia.';
  }
  function renderTop() {
    const age = liveStamp ? Math.floor((Date.now() - liveStamp) / 60000) : null, t = now();
    const txt = loading ? 'Atualizando…' : demo ? 'Demonstração com filas inventadas' : err ? `${err}${age != null ? ` Dados de ${age} min atrás.` : ''}` : isLive() ? `Ao vivo, atualizado ${age ? `há ${age} min` : 'agora'}` : `Em Orlando são ${hm(t.min)}, parque fechado`;
    $('#top').innerHTML = `<div class="wrap"><div><h1>Roteiro Epic</h1><small>${esc(txt)}</small></div><button data-do="${demo ? 'exit' : 'refresh'}">${demo ? 'Sair' : 'Atualizar'}</button></div>`;
  }
  const stopNum = s => s.it.meal ? `${s.it.dur} <small>min</small>` : s.it.show ? `${hm(s.begin)}` : `${s.wait} <small>min</small>`;
  function map() {
    const nx = result.stops[0]?.it.id, dn = doneToday(), L = (x, y, t) => `<text x="${x}" y="${y}" font-size="12.5" font-weight="700" fill-opacity=".75">${t}</text>`;
    const blob = (x, y, w, h) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="22" fill="var(--field)"/>`;
    return `<svg class="map" viewBox="0 0 364 372" role="group" aria-label="Mapa das filas"><path d="M180 60V300M46 180H318" stroke="var(--field)" stroke-width="26"/>${blob(92, 4, 176, 82) + blob(4, 106, 86, 146) + blob(274, 78, 88, 202) + blob(60, 266, 240, 104)}<circle cx="184" cy="172" r="68" fill="var(--field)"/>${L(180, 22, 'Ministério da Magia') + L(47, 124, 'Dark Universe') + L(318, 97, 'Berk') + L(184, 122, 'Celestial Park') + L(112, 284, 'Nintendo')}
    ${E.RIDES.filter(r => r.xy).map(r => { const w = waitNow(r), [x, y] = r.xy, d = dn.includes(r.id), v = d ? '✓' : !w ? Math.round(r.avg * result.ctx.crowd) : w.off ? '–' : w.w, c = d || w?.off ? 'soft' : cls(v), col = c === 'soft' ? 'var(--soft)' : `var(--${c})`; return `<g data-ride="${r.id}" tabindex="0" role="button" aria-label="${esc(r.short)}: ${d ? 'já fui' : w?.off || v + ' min'}">${r.id === nx ? `<circle cx="${x}" cy="${y}" r="21" fill="none" stroke="var(--accent)" stroke-width="4"/>` : ''}<circle cx="${x}" cy="${y}" r="16" fill="${col}"/><text x="${x}" y="${y + 5}" font-size="14" font-weight="700" style="fill:var(--bg)">${v}</text><text x="${x}" y="${y + 29}" font-size="11.5">${esc(r.short)}</text></g>`; }).join('')}</svg>`;
  }
  const views = {
    agora() {
      const { stops, alts, lv, ctx, d, all, snoozed } = result, s = stops[0]; let hero;
      if (!Object.keys(days).length && !demo) hero = `<h2>Não consegui ver os horários</h2><p>Confira a internet e toque em Atualizar. O roteiro abaixo usa o horário das 10h às 21h.</p>`;
      else if (!s) hero = lv ? (all ? `<h2>${snoozed ? 'Tudo adiado' : 'Não dá mais tempo'}</h2><p>${snoozed ? 'Você adiou o que faltava. As atrações voltam em até 45 minutos.' : 'O que falta não cabe antes de o parque fechar.'}</p>` : '<h2>Você fez tudo!</h2><p>Quer repetir? Veja abaixo as menores filas agora.</p>') : '<h2>Escolha o que quer visitar</h2><p>Marque as atrações em Ajustes.</p>';
      else if (lv) hero = `<p>Vá agora para</p><h2>${esc(s.it.name)}</h2><div class="facts"><div><b>${s.it.meal ? s.it.dur : s.it.show ? hm(s.begin) : s.wait}</b><span>${s.it.meal ? 'min de pausa' : s.it.show ? 'sessão' : 'min de fila'}</span></div>${s.it.meal ? '' : `<div><b>${s.walk}</b><span>min a pé</span></div>`}<div><b>${hm(s.end)}</b><span>você sai</span></div></div><p>${esc(why(s))}</p><div class="act"><button class="pri" data-done="${s.it.id}">${s.it.meal ? 'Já comi' : 'Já fui'}</button><button class="sec" data-snooze="${s.it.id}">Agora não</button></div>`;
      else hero = `<p>${esc(dayName(d))}, parque das ${hm(ctx.day.open)} às ${hm(ctx.day.close)}</p><h2>Comece por ${esc(s.it.short)}</h2><p>Chegue ao portão às ${hm(ctx.start - 45)}. Roteiro com ${stops.length} paradas e umas ${Math.round(stops.reduce((a, x) => a + (x.it.show ? 0 : x.wait), 0) / 60)} horas de fila prevista no total.</p><div class="act"><button class="pri" data-tab="roteiro">Ver o roteiro</button><button class="sec" data-do="demo">Ver como fica no dia</button></div>`;
      const list = lv ? E.RIDES.map(r => ({ r, w: waitNow(r) })).filter(x => !x.w.off && !tooShort(x.r)).sort((a, b) => a.w.w - b.w.w).slice(0, 5) : [];
      return `<section class="hero" style="--art:url(${art(s?.it || E.SHOWS[1])})"><div class="wrap">${hero}</div></section><div class="wrap">
      ${lv && Date.now() - liveStamp > 20 * 60000 ? '<p class="note">As filas não atualizam há mais de 20 minutos. Os tempos abaixo são previsão.</p>' : ''}
      ${alts?.length ? `<h2>Se preferir outra</h2><div class="cards">${alts.slice(0, 5).map(a => `<button class="card" data-force="${a.it.id}"><img src="${art(a.it)}" alt=""><span class="pill">${a.it.show ? hm(a.stop.begin) : `${a.stop.wait} min`}</span><b>${esc(a.it.name)}</b><small>${a.extra ? `Soma ${a.extra} min ao seu dia` : 'Dá no mesmo para o seu dia'}</small></button>`).join('')}</div>` : ''}
      ${st.force ? '<p style="margin-top:14px"><button data-do="unforce">Voltar para a sugestão do app</button></p>' : ''}
      <h2>${lv ? 'Filas no mapa' : 'Fila média esperada'}</h2>${map()}<p class="soft">Minutos de espera. ${lv ? 'O anel marca sua próxima parada.' : 'O anel marca a primeira parada.'}</p>
      ${list.length ? `<h2>Menores filas agora</h2>${list.map(x => rideRow(x.r)).join('')}` : ''}</div>`;
    },
    roteiro() {
      const { stops, missed, lv, ctx, d } = result, ds = Object.keys(days).filter(x => x > now().date || (x === now().date && now().min < days[x].close)).sort().slice(0, 45), c = crowdOf(d);
      const dn = doneToday();
      return `<div class="wrap"><h2>${lv ? 'Seu dia a partir de agora' : 'Roteiro para ' + esc(dayName(d))}</h2>
      ${demo ? '' : `<div class="chips">${ds.map(x => `<button data-date="${x}" aria-pressed="${x === d}">${esc(dayName(x))}</button>`).join('')}</div>`}
      ${lv ? '' : `<p class="soft">Quanto você espera de lotação?</p><div class="seg">${[[.75, 'Tranquilo'], [1, 'Normal'], [1.45, 'Cheio']].map(([v, n]) => `<button data-crowd="${v}" aria-pressed="${c === v}">${n}</button>`).join('')}</div>`}
      <p style="margin-top:14px">${lv ? 'O roteiro se refaz sozinho quando as filas mudam.' : `Parque das ${hm(ctx.day.open)} às ${hm(ctx.day.close)}${ctx.day.early ? `, entrada antecipada às ${hm(ctx.day.early)}` : ''}. Tempos previstos; no dia o app troca pelos reais.`}</p>
      <ol class="plan">${stops.map(s => `<li><time>${hm(s.arrive)}</time><button class="row" data-ride="${s.it.id}">${thumb(s.it)}<span><b>${esc(s.it.name)}</b><small>${s.it.meal ? 'Onde você estiver' : `${E.LANDS[s.it.land].name}, ${s.walk} min a pé`}</small></span><span class="num ${s.it.meal || s.it.show ? '' : cls(s.wait)}">${stopNum(s)}</span></button></li>`).join('') || '<li><span></span><p>Nada pendente.</p></li>'}</ol>
      ${stops.length ? `<p class="soft">Termina por volta das ${hm(result.end)}.</p>` : ''}
      ${missed.length ? `<p class="note">Não coube no dia: ${missed.map(m => esc(m.short)).join(', ')}. Tire algo em Ajustes para abrir espaço.</p>` : ''}
      ${dn.length ? `<h2>Já feito</h2>${dn.map(id => `<button class="row done" data-undo="${id}">${thumb(E.byId[id])}<span><b>${esc(E.byId[id].name)}</b><small>Toque para devolver ao roteiro</small></span></button>`).join('')}` : ''}</div>`;
    },
    filas() {
      const { lv, ctx } = result, val = r => { const w = waitNow(r); return !w ? r.avg * ctx.crowd : w.off ? 9999 : w.w; };
      const dist = r => E.walk(ctx.pos, r), rs = [...E.RIDES].sort((a, b) => st.sort === 'perto' ? dist(a) - dist(b) : val(a) - val(b));
      const nextShow = s => (ctx.showTimes?.[s.id] || s.times).filter(t => t >= (lv ? ctx.now : 0));
      return `<div class="wrap"><h2>${lv ? 'Todas as filas agora' : 'Filas esperadas'}</h2>${lv ? '' : '<p class="soft">O parque está fechado. Estes são os tempos médios previstos para o dia escolhido.</p>'}
      <div class="seg"><button data-sort="fila" aria-pressed="${st.sort === 'fila'}">Menor fila</button><button data-sort="perto" aria-pressed="${st.sort === 'perto'}">Mais perto</button></div>${rs.map(rideRow).join('')}
      <h2>Shows e encontros</h2>${ctx.showTimes ? '' : '<p class="soft">Horários de 25/12/2026, como referência. Os do dia aparecem quando o parque publica.</p>'}${E.SHOWS.map(s => { const n = nextShow(s); return `<button class="row" data-ride="${s.id}">${thumb(s)}<span><b>${esc(s.name)}</b><small>${n.length ? n.slice(1, 5).map(hm).join(', ') : 'Sem mais sessões hoje'}</small></span><span class="num">${n.length ? hm(n[0]) : '–'}</span></button>`; }).join('')}</div>`;
    },
    ajustes() {
      const chk = (k, t, s) => `<label class="set"><span>${t}<small>${s}</small></span><input type="checkbox" id="s-${k}" data-set="${k}" ${st[k] ? 'checked' : ''}></label>`;
      const lastPos = E.byId[st.pos];
      return `<div class="wrap"><h2>Seu grupo</h2>
      <label class="set"><span>Menor altura do grupo<small>Tira do roteiro o que essa pessoa não pode ir</small></span><select id="s-height" data-set="height">${[[0, '1,22 m ou mais'], [110, '1,02 a 1,21 m'], [95, '87 cm a 1,01 m'], [80, 'Até 86 cm']].map(([v, n]) => `<option value="${v}" ${st.height == v ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
      ${chk('early', 'Entrada antecipada', 'Para hóspedes dos hotéis da Universal com o benefício')}
      ${chk('sr', 'Aceito fila individual', 'O grupo se separa e anda mais rápido. Usa o tempo quando o parque informa')}
      ${chk('express', 'Tenho Express Pass', 'Usa o tempo da fila Express quando o parque informa')}
      <label class="set"><span>Hora de comer<small>Reserva 45 minutos</small></span><input type="time" id="s-meal" data-set="meal" value="${esc(st.meal)}"></label>
      <h2>Onde você está</h2><p class="soft">${gps ? 'Usando o GPS do celular.' : lastPos ? `Contando a partir de ${esc(lastPos.short)}.` : 'Contando a partir da entrada.'}</p>
      <div class="act"><button data-do="gps">${gps ? 'Atualizar GPS' : 'Usar GPS'}</button></div>
      <h2>O que visitar</h2>${E.ITEMS.map(i => `<div class="item"><div class="head">${thumb(i)}<span><b>${esc(i.name)}</b><small>${i.min ? `altura mínima ${(i.min / 100).toFixed(2).replace('.', ',')} m` : ''}${tooShort(i) ? ', fora do roteiro' : ''}</small></span></div><div class="seg">${[[2, 'Imperdível'], [1, 'Quero ir'], [0, 'Pular']].map(([v, n]) => `<button data-pri="${i.id}:${v}" aria-pressed="${priOf(i) === v}">${n}</button>`).join('')}</div></div>`).join('')}
      <h2>De onde vêm os números</h2><p class="soft">Filas, horários e shows ao vivo: <a href="https://themeparks.wiki">ThemeParks.wiki</a>. A previsão parte da espera média de 2026 e de dicas de guias do parque; é uma estimativa e se corrige com a fila real. As alturas podem mudar: confirme na placa da atração. Imagens: ilustrações feitas com IA, que não retratam o parque real. App pessoal, sem ligação com a Universal.</p></div>`;
    },
  };
  function rideRow(r) {
    const w = waitNow(r), b = best(r), d = doneToday().includes(r.id), v = w ? w.w : Math.round(r.avg * result.ctx.crowd);
    const l = result.ctx.live?.[r.id], sr = result.lv && l?.single != null && !w.off ? `, individual ${l.single} min` : '';
    const tip = w?.off ? '' : b && b.w <= v * .7 && v >= 20 ? `, melhor às ${hm(b.t)} (${b.w} min)` : '';
    return `<button class="row ${d ? 'done' : ''}" data-ride="${r.id}">${thumb(r)}<span><b>${esc(r.name)}</b><small>${E.LANDS[r.land].name}${trend(r)}${sr}${tip}${w?.est ? ', estimativa' : ''}</small></span><span class="num ${w?.off ? 'soft' : cls(v)}">${w?.off ? `<small>${w.off}</small>` : `${v} <small>min</small>`}</span></button>`;
  }
  function detail(id) {
    const r = E.byId[id], d = doneToday().includes(id); pick = id; let body = '';
    if (r.meal) body = '<p>Mude o horário em Ajustes.</p>';
    else if (r.show) body = `<p>${E.LANDS[r.land].name}</p><p>Sessões: ${(result.ctx.showTimes?.[id] || r.times).map(hm).join(', ')}</p>`;
    else {
      const f = E.forecast(r, result.ctx, result.lv ? result.ctx.now : 0), mx = Math.max(...f.map(x => x.w), 1), b = best(r);
      body = `<p>${E.LANDS[r.land].name}. ${r.min ? `Altura mínima ${(r.min / 100).toFixed(2).replace('.', ',')} m.` : 'Sem altura mínima.'}${r.sr ? ' Costuma ter fila individual.' : ''}</p>${b ? `<p><b>Melhor hora: perto das ${hm(b.t)}, uns ${b.w} min.</b></p><p class="soft">Previsão por hora</p>` : ''}${f.map(x => `<div class="bar"><span>${hm(x.t)}</span><span class="${cls(x.w)}"><i style="width:${Math.max(2, x.w / mx * 100)}%"></i></span><span>${x.w} min</span></div>`).join('')}`;
    }
    $('#dlg').innerHTML = `<img class="cover" src="${art(r)}" alt=""><h2>${esc(r.name)}</h2>${body}<div class="act" style="margin-top:18px">${d ? `<button class="pri" data-undo="${id}">Quero repetir</button>` : `${result.lv ? `<button class="pri" data-done="${id}">Já fui</button>` : ''}${r.meal ? '' : `<button data-force="${id}">${result.lv ? 'Ir agora' : 'Começar por aqui'}</button>`}`}<button data-do="close">Fechar</button></div>`;
    if (!$('#dlg').open) $('#dlg').showModal();
  }
  function render() {
    document.body.dataset.tab = st.tab; renderTop(); if (!result) return; $('#view').innerHTML = views[st.tab]();
    document.querySelectorAll('#tabs button').forEach(b => b.dataset.tab === st.tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  }
  let tt, undo; function toast(m, u) { undo = u; $('#toast').innerHTML = `<span>${esc(m)}</span>${u ? '<button data-do="undo">Desfazer</button>' : ''}`; $('#toast').classList.add('on'); clearTimeout(tt); tt = setTimeout(() => $('#toast').classList.remove('on'), 6000); }

  // ---- ações
  function markDone(id, on) { const d = visitDate(), a = doneToday().filter(x => x !== id); if (on) a.push(id); st.done[d] = a; if (st.force === id && on) st.force = null; }
  const acts = {
    refresh, close() { }, demo() { location.search = '?demo=1'; }, exit() { location.href = location.pathname; }, undo() { undo?.(); $('#toast').classList.remove('on'); compute(); }, unforce() { st.force = null; st.prev = null; compute(); },
    gps() {
      if (!navigator.geolocation) return toast('Este navegador não tem GPS.');
      toast('Procurando você…');
      navigator.geolocation.getCurrentPosition(p => { const q = [p.coords.latitude, p.coords.longitude]; if (E.meters(q, ENTRANCE.at) > 1500) { gps = null; toast('Você ainda não está no parque. No dia, toque de novo.'); } else { gps = q; toast('Localização atualizada.'); } compute(); }, () => toast('Não consegui sua localização. Libere o GPS para este site.'), { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 });
    },
  };
  document.addEventListener('click', e => {
    if (e.target === $('#dlg')) return $('#dlg').close();
    const b = e.target.closest('button,[data-ride]'); if (!b) return; const D = b.dataset;
    if (b.closest('#dlg')) $('#dlg').close();
    if (D.tab) { st.tab = D.tab; save(); render(); scrollTo(0, 0); }
    else if (D.do) acts[D.do]();
    else if (D.ride) detail(D.ride);
    else if (D.done) { const id = D.done, old = [st.pos, gps, st.prev]; markDone(id, true); if (!E.byId[id].meal) { st.pos = id; gps = null; } compute(); scrollTo(0, 0); toast(`${E.byId[id].short}: feito.`, () => { markDone(id, false); [st.pos, gps, st.prev] = old; }); }
    else if (D.undo) { markDone(D.undo, false); compute(); }
    else if (D.snooze) { const id = D.snooze, prev = st.prev; st.snooze[id] = Date.now() + 45 * 60000; st.force = null; compute(); toast(`${E.byId[id].short} volta em 45 min.`, () => { delete st.snooze[id]; st.prev = prev; }); }
    else if (D.force) { const id = D.force; st.force = id; delete st.snooze[id]; if (priOf(E.byId[id]) === 0) st.pri[id] = 1; compute(); scrollTo(0, 0); if (tooShort(E.byId[id])) toast('Alguém do grupo não tem a altura mínima.'); }
    else if (D.date) { st.date = D.date; st.force = null; const x = $('.chips').scrollLeft; compute(); $('.chips').scrollLeft = x; }
    else if (D.crowd) { st.crowd[visitDate()] = +D.crowd; compute(); }
    else if (D.sort) { st.sort = D.sort; save(); render(); }
    else if (D.pri) { const [i, v] = D.pri.split(':'); st.pri[i] = +v; compute(); }
  });
  document.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('g[data-ride]')) { e.preventDefault(); detail(e.target.dataset.ride); } });
  document.addEventListener('change', e => { const k = e.target.dataset.set; if (!k) return; st[k] = e.target.type === 'checkbox' ? e.target.checked : k === 'height' ? +e.target.value : e.target.value || '12:30'; st.prev = null; compute(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - liveStamp > 60000) refresh(); });
  addEventListener('online', refresh);
  setInterval(() => { if (!document.hidden && !$('#dlg').open && !document.activeElement?.matches('input,select')) refresh(); }, 180000);
  setInterval(renderTop, 30000);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { });
  if (Object.keys(days).length) compute(); refresh();
}
