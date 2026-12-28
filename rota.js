// Caminho a pé dentro do parque: menor percurso nos caminhos do OpenStreetMap (caminhos.js) e onde virar. Sem DOM, roda no Node (teste.js).
(function (root) {
  const KY = 111195, graphs = {};
  function graph(id) {
    if (graphs[id] !== undefined) return graphs[id];
    const C = (root.CAMINHOS || (typeof module !== 'undefined' ? require('./caminhos.js') : {}))[id]; if (!C) return graphs[id] = null;
    const [la, lo] = C.o, kx = KY * Math.cos(la * Math.PI / 180), P = [], G = [];
    for (let i = 0; i < C.p.length; i += 2) { P.push([C.p[i] * KY / 1e5, C.p[i + 1] * kx / 1e5]); G.push([]); } // metros: norte, leste
    const add = (a, b, gap) => { const d = Math.max(.5, Math.hypot(P[a][0] - P[b][0], P[a][1] - P[b][1])); G[a].push([b, d, gap]); G[b].push([a, d, gap]); };
    for (const w of C.w) for (let i = 1; i < w.length; i++) add(w[i - 1], w[i]);
    for (const [a, b] of C.g) add(a, b, 1); // emendas curtas onde o mapa não liga dois caminhos
    return graphs[id] = { P, G, xy: at => [(at[0] - la) * KY, (at[1] - lo) * kx], ll: p => [la + p[0] / KY, lo + p[1] / kx] };
  }
  const len = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  // ponto do trecho a-b mais perto de p
  function foot(p, a, b) { const x = b[0] - a[0], y = b[1] - a[1], l = x * x + y * y, t = l ? Math.min(1, Math.max(0, ((p[0] - a[0]) * x + (p[1] - a[1]) * y) / l)) : 0, q = [a[0] + x * t, a[1] + y * t]; return { q, d: len(p, q), t }; }
  function snap(g, p) {
    let best = { d: Infinity };
    for (let a = 0; a < g.P.length; a++) for (const [b, , gap] of g.G[a]) if (a < b && !gap) { const f = foot(p, g.P[a], g.P[b]); if (f.d < best.d) best = { ...f, a, b }; }
    return best;
  }
  function route(id, from, to) {
    const g = graph(id); if (!g) return null;
    const A = snap(g, g.xy(from)), B = snap(g, g.xy(to)); if (A.d > 150 || B.d > 150) return null;
    let path;
    if (A.a === B.a && A.b === B.b) path = [A.q, B.q];
    else {
      const D = new Map(), prev = new Map(), done = new Set, open = [], push = (n, d, p) => { if (!(D.get(n) <= d)) { D.set(n, d); prev.set(n, p); open.push([d, n]); } };
      push(A.a, len(A.q, g.P[A.a]), -1); push(A.b, len(A.q, g.P[A.b]), -1);
      let end = -1, best = Infinity;
      while (open.length) {
        let k = 0; for (let i = 1; i < open.length; i++) if (open[i][0] < open[k][0]) k = i;
        const [d, u] = open[k]; open[k] = open[open.length - 1]; open.pop(); if (done.has(u)) continue; if (d >= best) break; done.add(u);
        for (const n of [B.a, B.b]) if (u === n) { const x = d + len(g.P[n], B.q); if (x < best) { best = x; end = n; } }
        for (const [v, w, gap] of g.G[u]) push(v, d + w * (gap ? 2 : 1), u);
      }
      if (end < 0) return null; path = [B.q]; for (let n = end; n >= 0; n = prev.get(n)) path.unshift(Object.assign([...g.P[n]], { deg: g.G[n].length })); path.unshift(A.q);
      path = path.filter((p, i) => !i || i === path.length - 1 || len(p, path[i - 1]) > .3);
    }
    const cum = [0]; for (let i = 1; i < path.length; i++) cum[i] = cum[i - 1] + len(path[i - 1], path[i]);
    return { id, to, line: path.map(g.ll), xy: path, cum, m: cum[cum.length - 1], off: B.d, start: A.d };
  }
  const at = (r, d) => { d = Math.min(r.m, Math.max(0, d)); let i = 1; while (i < r.xy.length - 1 && r.cum[i] < d) i++; const f = (d - r.cum[i - 1]) / (r.cum[i] - r.cum[i - 1] || 1), a = r.xy[i - 1], b = r.xy[i] || a; return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]; };
  const dir = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI, turn = (a, b) => (b - a + 540) % 360 - 180;
  // marks: [{name, at}] para dizer "perto de". Só vira instrução onde há mais de um caminho a escolher.
  function steps(r, marks) {
    const g = graph(r.id), M = marks.map(x => ({ name: x.name, w: x.w || 1, p: g.xy(x.at) })), near = (p, max, not) => { let b = null; for (const m of M) { const d = len(m.p, p); if (d <= max && m.name !== not && (!b || d * m.w < b.d)) b = { d: d * m.w, name: m.name }; } return b?.name; };
    const raw = [];
    for (let i = 1; i < r.xy.length - 1; i++) {
      if (!(r.xy[i].deg > 2) || r.m - r.cum[i] < 6) continue;
      const a = turn(dir(at(r, r.cum[i] - 14), r.xy[i]), dir(r.xy[i], at(r, r.cum[i] + 14))); if (Math.abs(a) >= 40) raw.push({ d: r.cum[i], a, p: r.xy[i] });
    }
    // curvas coladas viram uma só, pelo giro total
    const out = [];
    for (let i = 0; i < raw.length; i++) {
      let j = i; while (raw[j + 1] && raw[j + 1].d - raw[j].d < 14) j++;
      const a = j > i ? turn(dir(at(r, raw[i].d - 14), raw[i].p), dir(raw[j].p, at(r, raw[j].d + 14))) : raw[i].a;
      if (Math.abs(a) >= 35) out.push({ d: raw[i].d, a, side: a > 0 ? 'direita' : 'esquerda', near: near(raw[i].p, 32) }); i = j;
    }
    const e = r.xy[r.xy.length - 1], t = g.xy(r.to), s = turn(dir(at(r, r.m - 10), e), dir(e, t));
    return { first: near(at(r, Math.min(45, r.m * .6)), 35), turns: out, end: r.off < 4 || Math.abs(s) < 30 ? '' : Math.abs(s) > 150 ? '' : s > 0 ? 'direita' : 'esquerda' };
  }
  // onde a pessoa está no percurso: metros já andados e distância até a linha
  function progress(r, here) { const p = graph(r.id).xy(here); let b = { off: Infinity, d: 0 }; for (let i = 1; i < r.xy.length; i++) { const f = foot(p, r.xy[i - 1], r.xy[i]); if (f.d < b.off - .5) b = { off: f.d, d: r.cum[i - 1] + len(r.xy[i - 1], f.q) }; } return b; }
  const api = { route, steps, progress, has: id => !!graph(id) };
  if (typeof module !== 'undefined') module.exports = api; else root.Rota = api;
})(this);
