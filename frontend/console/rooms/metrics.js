/* Structs Desktop — Metrics: who joins, how far they get, who stays, and what to fix next.
 *
 *   #metrics/funnel                       pirate metrics, stage by stage
 *   #metrics/fix[/<leak>]                 rooms/metrics-fix.js
 *   #metrics/first[/signup|training|after]
 *   #metrics/playing                      rooms/metrics-play.js
 *   #metrics/staying · /quiet[/<player>] · /trends[/<series>] · /data
 *
 * One read (onboarding/metrics.rs) gives a row a person. Everything here is counted from those rows, so a share, its weeks
 * and the list behind it are always the same people. What only the servers count (sign-ups opened) has no person behind
 * it, and is a dash wherever a filter could not tell it apart.
 */
(function () {
  'use strict';
  const K = window.Kit, S = window.ConsoleServices, Shell = window.Shell, P = window.ConsoleParts, X = window.ConsoleEnergy, C = window.ConsoleGuild;
  const { chunk, scr, panel, door } = P, { n0, small, many, low, at, button, cut, num, words, err } = X, el = K.el, up = K.up;
  const DAY = 86400000, FEW = 20, V24 = 20811, dayOf = ms => Math.floor(ms / DAY);
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  /* Every day here is the chain's: midnight to midnight UTC. */
  const date = d => { const t = new Date(d * DAY); return t.getUTCDate() + ' ' + MON[t.getUTCMonth()]; };
  const ago = (d, now) => (d >= now ? 'today' : d === now - 1 ? 'yesterday' : n0(now - d) + ' days ago');

  /* ── The people ── */
  const mem = { tests: false, days: null, g: null, a: null, t: null, who: null, one: null, rev: 0 };
  const r = P.reader({ all: [() => S.metricsPeople(mem.tests, false).then(check), 60000] });
  function check(v) { if (!v || !Array.isArray(v.people) || !v.bits || !Array.isArray(v.servers)) throw Error('Metrics unavailable'); return v; }
  let built = null;
  const OWN = ['played', 'mined', 'refined', 'raid', 'mine_step', 'refine_step', 'build', 'attack', 'defend', 'fleet', 'move'];
  function D() {
    const v = r.data.all.v; if (!v) return null;
    if (built && built.v === v) return built;
    const B = v.bits, own = OWN.reduce((a, k) => a | (B[k] || 0), 0), now = dayOf(v.now), gn = new Map(v.guilds.map(g => [g.id, g]));
    const first = (p, b) => { const d = p.days.find(x => x[1] & b); return d ? d[0] : null; }, least = (...a) => { const l = a.filter(x => x !== null); return l.length ? Math.min(...l) : null; }, msd = t => (num(t) === null ? null : dayOf(t));
    const people = v.people.map(p => {
      const act = p.days.filter(d => d[1] & own).map(d => d[0]), f = {};
      f.act = act.length ? act[0] : null; f.back = act.length > 1 ? act[1] : null;
      f.mine = least(first(p, B.mined), msd(p.first_mined)); f.ref = least(first(p, B.refined), msd(p.first_refined)); f.raid = least(first(p, B.raid), msd(p.first_raid));
      f.start = least(first(p, B.mine_step), f.mine); f.both = f.ref !== null && f.raid !== null ? Math.max(f.ref, f.raid) : null;
      const app = p.app === null ? 'none' : p.app === 'structs-desktop' ? 'desktop' : 'web';
      return Object.assign({}, p, { act, f, jd: num(p.joined) === null ? null : dayOf(p.joined), seen: act.length ? act[act.length - 1] : null, kind: app, tag: (gn.get(p.guild) || {}).name || (p.guild ? '' : 'No guild'), at: new Map((p.steps || []).map(s => [s[0], s])) });
    });
    const ms = [...v.chain.map(c => ({ t: c.tag, d: dayOf(c.ms), chain: true })), ...minors(v.releases || [])].sort((a, b) => a.d - b.d);
    built = { v, B, own, now, people, dated: people.filter(p => p.jd !== null), gn, marks: ms, memo: new Map() };
    return built;
  }
  /* The first release of every new series, and the newest one out: three a day would be a picket fence. */
  function minors(L) {
    const by = new Map(); for (const x of [...L].reverse()) { const k = x.tag.replace(/^v?(\d+\.\d+).*/, '$1'); if (!by.has(k)) by.set(k, { t: x.tag, d: dayOf(x.ms) }); }
    /* The oldest one kept is only where the list begins, unless it is the series' first. */
    return [...by.values()].filter(x => /\.0$/.test(x.t));
  }

  /* ── Whose, and when ── */
  const passes = p => (!mem.g || p.guild === mem.g) && (!mem.a || p.kind === mem.a) && (!mem.t || p.training === mem.t);
  /* The span to look at: what was asked for, else the shortest with enough people to say something about. */
  function span() {
    const d = D(); if (mem.days !== null) return mem.days;
    for (const n of [30, 60]) if (d.dated.filter(p => p.jd > d.now - n && p.jd <= d.now).length >= 60) return n; /* of everyone: a filter must not move the span under the reader */
    return 0;
  }
  const pick = (from, to) => D().dated.filter(p => p.jd >= from && p.jd <= to && passes(p));
  /* The people who joined in the span, as things stand now; and those of the span before, as things stood then. */
  function cur() { const d = D(), n = span(); return n ? { J: pick(d.now - n + 1, d.now), on: d.now, from: d.now - n + 1, to: d.now, n } : { J: d.people.filter(passes), on: d.now, from: null, to: d.now, n: 0 }; }
  function was() { const d = D(), n = span(); if (!n) return null; const on = d.now - n, from = on - n + 1; return { J: pick(from, on), on, from, to: on, n }; }

  /* ── How far: each stage is a day it was reached. Since v0.24.0 ore takes three days and Alpha eight, so somebody newer
     than that has not failed to get there: they are too new to count. ── */
  const STAGES = [
    { id: 'act', t: 'Acted', of: null, need: 0, icon: 'unknown', miss: 'NEVER ACTED', did: 'acted' },
    { id: 'back', t: 'Came back', of: 'act', need: 1, all: true, icon: 'counter', miss: 'NEVER CAME BACK' },
    { id: 'start', t: 'Started mining', of: 'act', need: 1, icon: 'in-progress', miss: 'NEVER MINED', did: 'started' },
    { id: 'mine', t: 'Got ore', of: 'start', need: 2, icon: 'mine', miss: 'NO ORE YET', did: 'got ore' },
    { id: 'ref', t: 'Refined', of: 'mine', need: 7, icon: 'refine', miss: 'NEVER REFINED', did: 'refined' },
    { id: 'raid', t: 'Raided', of: 'act', need: 5, all: true, icon: 'raid', miss: 'NEVER RAIDED' },
    { id: 'both', t: 'Refined and raided', of: 'ref', need: 7, icon: 'smart-weapon', miss: 'REFINED, NO RAID' },
  ];
  /* Switching a rig on is only on record from the day the feed first said so. Anybody older may have done it unseen, so the
     step is shown for spans it covers whole, and ore is counted of everybody who acted in the rest. */
  function startFrom() { const d = D(); if (d.st0 === undefined) d.st0 = Math.min(Infinity, ...d.people.flatMap(p => { const x = p.days.find(y => y[1] & (d.B.mine_step || 0)); return x ? [x[0]] : []; })); return d.st0; }
  function startKnown() { const c = cur(); return startFrom() <= (c.from === null ? Math.min(...D().dated.map(p => p.jd)) : c.from); }
  const stages = () => (startKnown() ? STAGES : STAGES.filter(s => s.id !== 'start')), baseOf = s => (s.id === 'mine' && !startKnown() ? 'act' : s.of);
  const stage = id => STAGES.find(s => s.id === id);
  const got = (p, id, on) => p.f[id] !== null && p.f[id] <= on;
  const fresh = (p, s, on) => !got(p, s.id, on) && p.jd !== null && on - p.jd < s.need && (s.all || p.jd >= V24);
  /* { n: who could have, k: who did, neu: too new, yes, no } */
  function reach(L, id, on, step) {
    const s = stage(id), of = step ? baseOf(s) : null, seen = id === 'start' || of === 'start' ? L.filter(p => p.jd !== null && p.jd >= startFrom()) : L, base = of ? seen.filter(p => got(p, of, on)) : seen, neu = base.filter(p => fresh(p, s, on)), old = base.filter(p => !fresh(p, s, on)), yes = old.filter(p => got(p, id, on));
    return { n: old.length, k: yes.length, neu: neu.length, yes, no: old.filter(p => !got(p, id, on)) };
  }
  const plays = (p, on, days) => p.act.some(d => d <= on && d > on - (days || 7));
  /* Playing now, of those here a week or more; "back" is any day played after their first week. */
  function kept(L, on) { const old = L.filter(p => p.jd !== null && on - p.jd >= 7), yes = old.filter(p => plays(p, on)); return { n: old.length, k: yes.length, neu: L.length - old.length, yes, no: old.filter(p => !plays(p, on)) }; }
  /* Everybody at the same age: whatever `f` counts, as it stood on their Nth day here, of those who have had N days. Without
     it whoever joined longer ago looks better or worse only for having had longer. */
  function aged(f, L, N) { const now = D().now, by = new Map(), out = { n: 0, k: 0 }; for (const p of L) if (p.jd !== null && p.jd + N - 1 <= now) { if (!by.has(p.jd)) by.set(p.jd, []); by.get(p.jd).push(p); } for (const [d, A] of by) { const q = f(A, d + N - 1); if (q) { out.n += q.n; out.k += q.k; } } return out; }
  const ageOf = id => (id === 'kept' || stage(id).need >= 7 ? 14 : 7), ageWord = (id, N) => (id === 'kept' ? 'In their second week' : 'In their first ' + (N || ageOf(id)) + ' days');
  const backAfter = p => p.act.some(d => d >= p.jd + 7), ripe = (p, on) => p.jd !== null && on - p.jd >= 14;

  /* ── Sign-ups: running totals the servers keep. A span is one total less another, where both were kept. ── */
  function served() { const v = D().v; if (mem.a || mem.t) return []; if (!mem.g) return v.servers; const s = v.servers.find(x => x.guilds.includes(mem.g)); return s && s.guilds.length === 1 ? [s] : []; }
  function totalOn(host, d) { let out = null; for (const x of D().v.days) { if (x.partial || dayOf(Date.parse(x.day)) > d) continue; const z = x.servers[host]; if (z) out = z; } return out; }
  /* `part`: a span older than the app's own copy is counted from the copy's first day, and `since` says which. Without it such a span is unknown. */
  function signups(from, to, part, of) {
    const d = D(), L = (of || served()).filter(s => s.records); if (!L.length) return null;
    let a = 0, b = 0, since = null;
    if (part && from !== null) { const F = L.map(s => d.v.days.find(x => !x.partial && x.servers[s.host])).map(x => (x ? dayOf(Date.parse(x.day)) : null)); if (F.some(x => x === null)) return null; const first = Math.max(...F); if (first > from - 1) { from = first + 1; since = first + 1; if (from > to) return null; } }
    for (const s of L) { const end = to >= d.now && num(s.started) !== null ? [s.started, s.signed_up] : totalOn(s.host, to), start = from === null ? [0, 0] : totalOn(s.host, from - 1); if (!end || !start) return null; a += end[0] - start[0]; b += (end[1] || 0) - start[1]; }
    return { n: Math.max(0, a), k: Math.max(0, b), since };
  }

  /* ── Shares, and whether two of them really differ ── */
  const share = q => (q && q.n ? q.k / q.n : null), enough = q => !!q && q.n >= FEW;
  const pc = q => (!q || !q.n ? '—' : enough(q) ? Math.round(q.k / q.n * 100) + '%' : n0(q.k) + ' of ' + n0(q.n));
  function z(a, b) { if (!enough(a) || !enough(b)) return 0; const p = (a.k + b.k) / (a.n + b.n), s = Math.sqrt(p * (1 - p) * (1 / a.n + 1 / b.n)); return s ? (a.k / a.n - b.k / b.n) / s : 0; }
  /* A list of many changes will hold a few by luck alone: the bar rises with how many are looked at (Benjamini–Hochberg). */
  function real(pairs) {
    const pv = x => { const t = 1 / (1 + 0.3275911 * Math.abs(x) / Math.SQRT2), y = t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429)))); return y * Math.exp(-x * x / 2); };
    const L = pairs.map((q, i) => [i, q && enough(q[0]) && enough(q[1]) ? pv(z(q[0], q[1])) : null]).filter(x => x[1] !== null).sort((a, b) => a[1] - b[1]); let cutAt = -1; L.forEach((x, i) => { if (x[1] <= 0.05 * (i + 1) / L.length) cutAt = i; });
    const ok = new Set(L.slice(0, cutAt + 1).map(x => x[0])); return pairs.map((q, i) => ok.has(i));
  }
  /* The change in points: a dash with too few to compare, grey where luck could do it. `bad`: more is worse. */
  function change(a, b, sure, bad) {
    if (!enough(a) || !enough(b)) return small('—', 'hint');
    const d = Math.round((share(a) - share(b)) * 100), n = small(d ? (d > 0 ? '+' : '-') + Math.abs(d) + ' pts' : 'Same', !sure || !d ? 'hint' : (d > 0) === !bad ? 'primary' : 'warning'); n.title = Math.round(share(b) * 100) + '% before'; return n;
  }

  /* ── Pieces ── */
  const bar = (v, tone, cls) => { const b = el('span', 'mt-bar' + (cls ? ' ' + cls : '')), i = el('i', tone ? 'mt-' + tone : ''); i.style.width = Math.max(0, Math.min(100, (v || 0) * 100)) + '%'; b.append(i); return b; };
  const fig = (v, w, tone, big) => { const x = el('span', 'od-fig'); x.append(P.figure(el('span', (big ? 'cm-big' : 'fr-n') + (tone ? ' sui-text-' + tone : '')), v), small(w, 'hint')); return x; };
  function choose(label, key, list, on, set) {
    const s = at(el('select', 'sui-text-label en-pick'), key); s.setAttribute('aria-label', label);
    for (const [v, t] of list) { const o = el('option', null, t); o.value = v === null ? '' : v; o.selected = v === on; s.append(o); }
    s.addEventListener('change', () => { set(s.value === '' ? null : s.value); });
    return s;
  }
  const TRAIN = [['finished', 'FINISHED IT'], ['quit', 'LEFT EARLY'], ['skipped', 'SKIPPED IT'], ['none', 'NO RECORD']], APPS = [['desktop', 'DESKTOP APP'], ['web', 'WEB APP'], ['none', 'APP NOT RECORDED']];
  const guildsIn = () => { const d = D(), n = new Map(); for (const p of d.people) n.set(p.guild, (n.get(p.guild) || 0) + 1); return [...n].filter(x => x[0]).sort((a, b) => b[1] - a[1]).map(([id, k]) => [id, up((d.gn.get(id) || {}).name || id) + ' · ' + n0(k)]); };
  /* The week they joined runs along every chart of weeks; what is under it says only when they were looked at. */
  /* One line over every view: whose, and since when. */
  function strip(o) {
    const s = el('div', 'mt-strip'), d = D(), n = span(), set = (k, v) => { mem[k] = v; mem.who = mem.one = null; say(); };
    if (o.span) { const L = [[7, '7 DAYS'], [30, '30 DAYS'], [60, '60 DAYS'], [0, 'ALL']], g = C.seg(L, n, v => set('days', v), 'span '); s.append((x => { x.classList.add('mt-ji'); return x; })(small('Joined in', 'hint')), g); }
    if (o.filters !== false) s.append(choose('Guild', 'f guild', [[null, 'GUILD'], ...guildsIn()], mem.g, v => set('g', v)), choose('App', 'f app', [[null, 'APP'], ...APPS], mem.a, v => set('a', v)), choose('Training', 'f training', [[null, 'TRAINING'], ...TRAIN], mem.t, v => set('t', v)));
    if (o.filters !== false && (mem.g || mem.a || mem.t)) s.append(at(K.link('CLEAR', () => { Object.assign(mem, { g: null, a: null, t: null, who: null, one: null }); say(); }), 'clear'));
    const q = d.v.read, busy = q.running, tests = d.v.left_out.tests_in ? d.people.filter(p => p.test).length : 0; s.append(K.sp());
    if (tests) s.append(small(many(tests, 'test account') + ' counted', 'warning'), at(K.link('LEAVE OUT', () => countTests(false)), 'untest'));
    const all = o.filters === false; s.append(small(busy ? 'Reading everyone again' : many(all ? (o.span && n ? d.dated.filter(p => p.jd > d.now - n).length : d.people.length) : o.span ? cur().J.length : d.people.filter(passes).length, 'person', 'people'), 'hint'));
    return s;
  }
  async function countTests(on) { mem.tests = on; mem.who = mem.one = null; await r.get('all', true); say(); }
  /* Twelve join weeks, newest last. `f(people, on)` → { n, k }; with an age, everybody as they stood at it. */
  function weeks(f, N) {
    const d = D(), out = [];
    for (let i = 11; i >= 0; i--) { const to = d.now - i * 7, from = to - 6, L = pick(from, to), q = N ? aged(f, L, N) : f(L, from, to); out.push({ from, to, q, part: !!N && to + N - 1 > d.now }); }
    return out;
  }
  /* A bar a week, always out of 100%: a share, or for under 20 people a count and a faint bar. Under it, how many people. */
  function weekChart(W, o) {
    o = o || {}; const d = D(), box = el('div', 'mt-weeks'), ns = el('div', 'mt-ns'), a = W[0].from, b = W[W.length - 1].to + 1, plot = el('div', 'mt-plot');
    marksOn(plot, a, b);
    for (const w of W) { const v = share(w.q), few = !enough(w.q), i = el('span', 'mt-wk' + (few ? ' mt-part' : '')), h = el('b', o.bad ? 'mt-warn' : ''); h.style.height = v === null ? '0' : Math.max(1, v * 100) + '%'; i.title = date(w.from) + ' to ' + date(w.to) + ': ' + (w.q && w.q.n ? n0(w.q.k) + ' of ' + n0(w.q.n) : 'nobody'); if (v !== null) i.append(small(few ? n0(w.q.k) : Math.round(v * 100) + '%', few ? 'hint' : '')); i.append(h); plot.append(i); ns.append(small(w.q && w.q.n ? n0(w.q.n) : '', 'hint')); }
    box.append(plot, ns);
    const ax = el('div', 'mt-axis'); ax.append(small(date(a), 'hint'), small(o.words || 'By the week they joined', 'hint'), small(date(d.now), 'hint')); box.append(ax); return box;
  }
  /* Only releases there is room to name: the chain's own first, since they change the game under everybody. */
  function marksOn(plot, a, b) {
    const L = D().marks.filter(m => m.d > a && m.d < b).sort((x, y) => (y.chain ? 1 : 0) - (x.chain ? 1 : 0) || y.d - x.d), taken = [];
    for (const m of L) { const f = (m.d - a) / (b - a), left = f > 0.86, box = left ? [f - 0.14, f] : [f, f + 0.14]; if (taken.some(t => box[0] < t[1] && t[0] < box[1])) continue; taken.push(box); const x = el('span', 'mt-mark' + (m.chain ? ' mt-chain' : '') + (left ? ' mt-left' : '')); x.style.left = f * 100 + '%'; x.title = m.t + ', ' + date(m.d); x.append(small(m.t, m.chain ? '' : 'hint')); plot.append(x); }
  }
  /* The same share, split: by guild, app and training. A row sets the filter. */
  function where(f, bad) {
    const c = cur(), T = [], add = (t, k, v, L) => { const q = f(L, c.on); if (q && q.n) T.push({ t, k, v, q }); }, box = el('div', 'gl-body jb-body');
    const by = new Map(); for (const p of c.J) { if (!by.has(p.guild)) by.set(p.guild, []); by.get(p.guild).push(p); }
    if (!mem.g) [...by].sort((x, y) => y[1].length - x[1].length).slice(0, 6).forEach(([g, L]) => add(g ? (D().gn.get(g) || {}).name || g : 'No guild', 'g', g, L));
    if (!mem.a) APPS.forEach(([k, t]) => add(low(t), 'a', k, c.J.filter(p => p.kind === k)));
    if (!mem.t) TRAIN.forEach(([k, t]) => add(k === 'none' ? 'Training not recorded' : k === 'skipped' ? 'Skipped training' : k === 'quit' ? 'Left training' : 'Finished training', 't', k, c.J.filter(p => p.training === k)));
    let last = null; for (const x of T) { const row = at(door('mt-sp' + (last && last !== x.k ? ' mt-gap' : ''), x.t + ', ' + pc(x.q), () => { if (!x.v) return; mem[x.k] = x.v; mem.who = null; say(); }), 'where ' + x.k + x.v); last = x.k; row.append(cut(small(x.t)), enough(x.q) ? bar(share(x.q), bad ? 'warn' : '') : el('span', 'mt-bar mt-off'), K.L(pc(x.q), enough(x.q) ? '' : 'hint'), small('of ' + n0(x.q.n), 'hint')); if (!enough(x.q)) row.lastChild.textContent = ''; box.append(row); }
    if (!T.length) box.append(K.empty('NOBODY HERE')); return box;
  }
  /* Before and after each release: who joined in the four weeks before it, against who joined since until the next one, all of
     them at the same age. */
  function byRelease(f, N, bad) {
    const d = D(), M = d.marks.filter(m => m.d <= d.now), L = M.map((m, i) => { const end = M[i + 1] ? M[i + 1].d - 1 : d.now; return { m, a: aged(f, pick(m.d, end), N), b: aged(f, pick(m.d - 28, m.d - 1), N), any: pick(m.d, end).length }; }).reverse(), sure = real(L.map(x => [x.a, x.b])), box = el('div', 'gl-body jb-body');
    const cols = '1.3fr 1fr 1fr 1fr .7fr', head = el('div', 'gl-tr gl-th'); head.style.gridTemplateColumns = cols; ['Release', 'People', 'Before', 'Since', 'Change'].forEach((t, i) => { const c = small(t, 'hint'); if (i) c.classList.add('gl-end'); head.append(c); }); box.append(head);
    L.forEach((x, i) => { const row = el('div', 'gl-tr mt-rel'); row.style.gridTemplateColumns = cols; const c = [words(K.L(x.m.t), small(date(x.m.d), 'hint')), small(x.a.n || !x.any ? n0(x.a.n) : n0(x.any) + ' too new', x.a.n ? '' : 'hint'), small(pc(x.b), 'hint'), K.L(pc(x.a), enough(x.a) ? '' : 'hint'), change(x.a, x.b, sure[i], bad)]; c.slice(1).forEach(y => y.classList.add('gl-end')); row.append(...c); box.append(row); });
    if (!L.length) box.append(K.empty(d.v.releases ? 'NO RELEASE YET' : 'RELEASES NOT READ')); return box;
  }

  /* ── Who: the people behind any figure, and one of them in full ── */
  const people = (t, L, back) => { mem.who = { t, L: [...L].sort((a, b) => (b.seen || 0) - (a.seen || 0) || (b.jd || 0) - (a.jd || 0)), at: 0, back }; mem.one = null; say(); };
  const nameOf = p => p.name || p.id;
  function trouble(p) { const n = p.now; return p.last === null ? null : n && n.lit === false ? ['unpowered', 'No power now'] : n && n.ship === false && n.explored ? ['cmd-post', 'No Command Ship now'] : null; }
  function whoList(box) {
    const w = mem.who, now = D().now, per = 40, L = w.L.slice(w.at, w.at + per), body = el('div', 'gl-body jb-body'), end = el('span', 'sy-end');
    end.append(small(n0(w.L.length), 'hint'), at(K.link('BACK', () => { mem.who = null; say(); }), 'back'));
    P.learn(L.slice(0, 40).map(p => p.id), () => { if (mem.who === w && !mem.one) say(); });
    for (const p of L) { const bad = trouble(p), row = at(door('mt-p', nameOf(p), () => { mem.one = p.id; say(); }), 'p ' + p.id); row.append(C.pface(p.id, 24), words(cut(K.L(up(nameOf(p)))), cut(small((p.tag || p.guild) + ', joined ' + (p.jd === null ? 'before days were kept' : date(p.jd)), 'hint'))), small(p.seen === null ? 'Never acted' : ago(p.seen, now), 'hint')); if (bad) { const i = K.ic(bad[0], 'sm', 'text-warning'); i.title = bad[1]; row.append(i); } body.append(row); }
    if (!w.L.length) body.append(K.empty('NOBODY'));
    let foot = null; if (w.L.length > per) { foot = el('div', 'gl-pager'); const a = at(button('BACK', 'secondary', () => { w.at = Math.max(0, w.at - per); say(); }), 'pg back'), b = at(button('MORE', 'secondary', () => { w.at += per; say(); }), 'pg more'); K.disable(a, !w.at); K.disable(b, w.at + per >= w.L.length); foot.append(small(n0(w.at + 1) + ' to ' + n0(Math.min(w.L.length, w.at + per)), 'hint'), K.sp(), a, b); }
    X.swap(box, C.headline(w.t, end), body, foot);
  }
  const lines = new Map();
  /* What the guild's feed says happened, in the words of whoever it happened to. */
  const TOLD = { struct_attack: { attacker: 'Attacked', target: 'Was attacked' }, struct_block_build_start: 'Started a build', struct_block_ore_mine_start: 'Started mining', struct_block_ore_refine_start: 'Started refining', struct_defense_add: 'Set a defender', struct_defense_remove: 'Took a defender off', struct_move: 'Moved a struct', fleet_arrive: { fleet_owner: 'Fleet arrived', planet_owner: 'A fleet arrived' }, fleet_depart: { fleet_owner: 'Fleet left', planet_owner: 'A fleet left' }, struct_health: 'Struct damaged' };
  const RAID = { initiated: ['Raid started', 'Was raided'], shieldsVulnerable: ['Shields broke', 'Their shields broke'], raidSuccessful: ['Raid won', 'Lost their ore'], attackerDefeated: ['Raid lost', 'Beat a raid off'], attackerRetreated: ['Called a raid off', 'Raider left'], demilitarized: ['Raid was void', 'Raid was void'] };
  function story(p) {
    const got_ = lines.get(p.id), L = [], add = (t, w, tone) => { if (num(t) !== null && w) L.push([t, w, tone]); }, m = p.log.map(x => x[0]);
    add(p.joined, 'Joined', 'primary'); if (p.steps && p.at.has('tutorial.end.ftl_jump')) add(p.at.get('tutorial.end.ftl_jump')[1], 'Finished training', 'primary');
    add(p.first_mined, 'First ore', 'primary'); add(p.first_refined, 'First Alpha', 'primary');
    for (const [t, mine, st] of p.log) { const w = RAID[st]; if (w) add(t, w[mine ? 0 : 1], !mine && st === 'raidSuccessful' || mine && st === 'attackerDefeated' ? 'destructive' : ''); }
    for (const e of (got_ && got_.v && got_.v.events) || []) { if (e.kind === 'raid_status' || e.kind === 'struct_status' || (m.length && e.kind === 'block_raid_start')) continue; const w = TOLD[e.kind]; add(e.t, typeof w === 'string' ? w : w && (w[e.role] || w[Object.keys(w)[0]])); }
    L.sort((a, b) => b[0] - a[0]); const out = []; for (const x of L) { const z_ = out[out.length - 1]; if (z_ && z_[1] === x[1] && z_[0] - x[0] < 6 * 3600000) z_[3]++; else out.push([x[0], x[1], x[2], 1]); } return out;
  }
  function onePerson(box) {
    const d = D(), p = d.people.find(x => x.id === mem.one); if (!p) { mem.one = null; return whoList(box); }
    if (!lines.has(p.id)) { const h = { }; lines.set(p.id, h); S.metricsPerson(p.id).then(v => { h.v = v; }, e => { h.err = err(e); }).then(() => { if (mem.one === p.id) say(); }); }
    const h = lines.get(p.id), hd = el('div', 'sy-ohd'), body = el('div', 'gl-body jb-body'), bad = trouble(p), end = at(K.link('BACK', () => { mem.one = null; say(); }), 'back'), days = p.act.length;
    hd.append(C.pface(p.id, 32), words(cut(K.L(up(nameOf(p)))), cut(small((p.tag || p.guild) + ', ' + low((APPS.find(a => a[0] === p.kind) || APPS[2])[1]), 'hint')))); body.append(hd);
    const f = X.facts([[p.jd === null ? '—' : date(p.jd), 'Joined'], [p.seen === null ? 'Never' : low(ago(p.seen, d.now)), 'Last played'], [n0(days), 'Days played']]); f.classList.add('mt-facts', 'mt-who'); body.append(f);
    const w = el('div', 'mt-got'); for (const s of STAGES.filter(s => s.id !== 'start' || p.f.start !== null || (p.jd !== null && p.jd >= startFrom()))) w.append((x => { x.append(K.ic(p.f[s.id] === null ? 'subtract' : 'success', 'sm', p.f[s.id] === null ? 'text-hint' : 'accent-primary'), small(s.t, p.f[s.id] === null ? 'hint' : '')); return x; })(el('span'))); body.append(w);
    if (bad) { const q = el('div', 'od-line'); q.append(K.ic(bad[0], 'sm', 'text-warning'), small(bad[1], 'warning')); body.append(q); }
    body.append(C.headline('LATEST FIRST', h.v || h.err ? 'Times are UTC' : 'Reading'));
    if (h.err) { const q = el('div', 'od-line'); q.append(small('Last events not read', 'warning'), K.sp(), at(K.link('TRY AGAIN', () => { lines.delete(p.id); say(); }), 'again')); body.append(q); }
    let last = null; for (const [t, word, tone, n] of story(p).slice(0, 60)) { const row = el('div', 'mt-ev'), dd = dayOf(t); row.append(small(dd === last ? '' : date(dd), 'hint'), small(new Date(t).toISOString().slice(11, 16), 'hint'), small(word + (n > 1 ? ', ' + n + ' times' : ''), tone || '')); last = dd; body.append(row); }
    const foot = el('div', 'od-foot'); foot.append(at(button('OPEN PLAYER', 'primary', () => Shell.open(p.id)), 'open')); X.swap(box, C.headline('ONE PERSON', end), body, foot);
  }
  /* The side of a view: its own words, unless a list or a person is open over them. */
  const side = (box, own) => (mem.one ? onePerson(box) : mem.who ? whoList(box) : own(box));
  async function copy(node, text) { const t = node.querySelector('.sui-text-label') || node; let w = 'COPIED'; try { await navigator.clipboard.writeText(text); } catch (e) { w = 'NOT COPIED'; } if (node.isConnected) { const old = t.textContent; t.textContent = w; setTimeout(() => { if (node.isConnected) t.textContent = old; }, 1600); } }

  /* ── A view: a strip over two parts, drawn again only when what it shows has changed ── */
  const told = new Set(); const say = () => { mem.rev++; for (const f of [...told]) f(); };
  function view(ctx, o) {
    const root = el('div', 'cm ar eg gl sy mt'), main = chunk('eg-mainc', true), top = scr('mt-top'), low_ = el('div', 'gl-two mt-two' + (o.cls ? ' ' + o.cls : '')), L = scr('gl-list mt-main'), R = scr('gl-list mt-side');
    low_.append(L, R); main.append(top, low_); root.append(panel('ar-main', main)); ctx.host.append(root); let drawn = '';
    const paint = () => {
      if (!ctx.alive()) return; const k = [r.data.all.at, mem.rev, document.documentElement.dataset.frame, document.documentElement.dataset.tall, innerWidth, innerHeight].join(); if (k === drawn) return; drawn = k;
      if (!D()) { const e = r.data.all.err; top.replaceChildren(); top.hidden = true; if (!e) return L.childElementCount ? null : L.replaceChildren(K.loading('READING EVERYONE')); const x = el('div', 'eg-none'); x.append(K.L('NOT READ', 'warning'), small(e, 'hint'), button('TRY AGAIN', 'secondary', () => r.get('all', true))); L.replaceChildren(x); R.replaceChildren(); return; }
      if (mem.g && !D().people.some(p => p.guild === mem.g)) mem.g = null;
      top.hidden = false; X.swap(top, strip(o)); o.paint(L, R);
    };
    const f = () => paint(); told.add(f); ctx.cleanup(() => told.delete(f));
    mem.who = mem.one = null; if (o.open) o.open();
    ctx.refresh = () => { S.metricsPeople(mem.tests, true).then(check).then(v => { r.data.all.v = v; r.data.all.at = Date.now(); say(); }, () => r.get('all', true)); };
    /* While the app is still reading everyone, look again sooner. */
    const beat = setInterval(() => { const v = r.data.all.v; if (v && v.read.running && !document.hidden) r.get('all', true); }, 15000); ctx.cleanup(() => clearInterval(beat));
    r.follow(ctx, ['all'], paint);
  }

  /* ── Funnel ── */
  const fun = { on: 'act', tab: 'where' };
  function funnel(ctx) {
    view(ctx, { span: true, cls: 'mt-fun', paint(L, R) {
      const c = cur(), b = was(), on = c.on, S0 = signups(c.from, c.to, true), S1 = b && !(S0 && S0.since) && signups(b.from, b.to), J = c.J;
      const rows = stages().map(s => ({ s, a: reach(J, s.id, on), b: b && reach(b.J, s.id, b.on), sa: s.of && reach(J, s.id, on, true), sb: s.of && b && reach(b.J, s.id, b.on, true) })), k0 = kept(J, on), k1 = b && kept(b.J, b.on);
      const sureA = real([...rows.map(x => [x.a, x.b]), [k0, k1]]), sureB = real(rows.map(x => (x.sa ? [x.sa, x.sb] : null))), mx = Math.max(S0 ? S0.n : 0, J.length, 1);
      const body = el('div', 'gl-body jb-body mt-rows'), diff = (now, then) => { const d = now - then, x = small(!d ? 'As before' : n0(Math.abs(d)) + (d > 0 ? ' more' : ' fewer'), 'hint'); x.title = n0(then) + ' before'; return x; };
      const row = (key, cls, name, sub, n, v, cells, act) => { const x = act ? at(door('mt-r' + (cls ? ' ' + cls : '') + (fun.on === key ? ' wr-on' : ''), name + ', ' + n, act), 'st ' + key) : el('div', 'mt-r' + (cls ? ' ' + cls : '')); x.append(words(K.L(name, cls ? 'primary' : ''), ...(sub ? [cut(small(sub, 'hint'))] : [])), P.figure(el('span', cls ? 'cm-big' : 'fr-n'), n), v === null ? el('span') : v instanceof Node ? v : bar(v, cls ? '' : 'soft'), ...cells); body.append(x); return x; };
      const no = () => small('', 'hint'), pick_ = id => () => { fun.on = id; mem.who = mem.one = null; say(); };
      row('aware', 'mt-big', 'AWARENESS', S0 && S0.since ? 'Opened since ' + date(S0.since) : 'Opened sign-up', S0 ? n0(S0.n) : '—', S0 ? S0.n / mx : 0, [S0 && S1 ? diff(S0.n, S1.n) : no(), no(), S0 && S0.since ? words(K.L(pc({ n: S0.n, k: S0.k })), small('finished', 'hint')) : no(), no()], null);
      /* Sign-ups kept for less than the span say nothing of everybody who joined in it: their rate stands on their own row. */
      const fin = S0 && !S0.since && { n: S0.n, k: S0.k }, fin1 = S1 && { n: S1.n, k: S1.k };
      /* Not everybody who joins comes through a sign-up page: some are made on the chain itself. */
      const other = fin ? J.length - fin.k : null, two = el('span', 'mt-bar mt-two2'), thru = el('i'), way = el('i', 'mt-soft'); if (other > 0) { thru.style.width = fin.k / mx * 100 + '%'; way.style.width = other / mx * 100 + '%'; two.append(thru, way); }
      row('join', 'mt-big', 'ACQUISITION', other > 0 ? 'Sign-up ' + n0(fin.k) + ', other ' + n0(other) : 'Joined', n0(J.length), other > 0 ? two : J.length / mx, [b ? diff(J.length, b.J.length) : no(), no(), fin ? words(K.L(pc(fin)), small('of ' + n0(fin.n) + ' finished', 'hint')) : no(), fin ? change(fin, fin1, Math.abs(z(fin, fin1)) > 1.96) : no()], null);
      rows.forEach((x, i) => { const last = x.s.id === 'both', st = x.sa; row(x.s.id, last ? 'mt-big' : '', last ? 'ACTIVATION' : x.s.t, last ? x.s.t : x.a.neu ? n0(x.a.neu) + ' too new' : '', n0(x.a.k), x.a.k / mx, [K.L(pc(x.a), enough(x.a) ? '' : 'hint'), change(x.a, x.b, sureA[i]), st ? (enough(st) ? words(K.L(pc(st)), small('of ' + n0(st.n) + ' ' + stage(baseOf(x.s)).did, 'hint')) : small(pc(st), 'hint')) : no(), st ? change(st, x.sb, sureB[i]) : no()], pick_(x.s.id)); });
      row('kept', 'mt-big', 'RETENTION', 'Still playing' + (k0.neu ? ', ' + n0(k0.neu) + ' too new' : ''), n0(k0.k), k0.k / mx, [K.L(pc(k0), enough(k0) ? '' : 'hint'), change(k0, k1, sureA[rows.length]), no(), no()], pick_('kept'));
      const non = el('div', 'mt-non'); for (const t of ['REFERRAL', 'REVENUE']) non.append(words(K.L(t, 'hint'), small('Not recorded', 'hint'))); body.append(non);
      const hd = el('div', 'sui-screen-info fr-hd mt-r mt-hd'); hd.append(el('span', '', 'PIRATE METRICS'), el('span'), el('span'), ...['ALL', b ? 'CHANGE' : '', 'STEP', b ? 'CHANGE' : ''].map(t => el('span', '', t))); X.swap(L, hd, body);
      side(R, box => {
        if (fun.on === 'start' && !startKnown()) fun.on = 'act'; const id = fun.on, s = id === 'kept' ? null : stage(id), f = (L_, o) => (s ? reach(L_, id, o) : kept(L_, o)), q = f(J, on), before = b && f(b.J, b.on), top = el('div', 'mt-fig');
        top.append(fig(pc(q), s ? (q.neu ? 'Of those here long enough' : 'Of those who joined') : 'Of those here 7 days or more', '', true), K.sp()); if (s) { const D_ = q.yes.filter(p => p.jd !== null).map(p => Math.max(0, p.f[id] - p.jd)).sort((x, y) => x - y); if (D_.length) top.append(fig('DAY ' + n0(D_[Math.floor(D_.length / 2)] + 1), 'Usually')); } if (before && before.n) top.append(fig(pc(before), 'Before', 'hint'));
        const W = weekChart(weeks(f, ageOf(id)), { words: ageWord(id) });
        const foot = el('div', 'od-foot'), t = up(s ? s.t : 'Still playing'); foot.append(at(button('WHO HASN’T', 'primary', () => people('NOT YET: ' + t, q.no)), 'hasnt'), at(button('WHO DID', 'secondary', () => people(t, q.yes)), 'did'));
        X.swap(box, C.headline(t), top, W, tabs(ageWord(id)), fun.tab === 'where' ? where(f) : byRelease(f, ageOf(id)), foot);
      });
    } });
  }
  const tabs = note => { const x = el('div', 'mt-tabs'); x.append(C.seg([['where', 'WHERE'], ['release', 'BY RELEASE']], fun.tab, v => { fun.tab = v; say(); }, 'tab ')); if (fun.tab === 'release') x.append(K.sp(), small((note ? note + ', a' : 'A') + 'll time', 'hint')); return x; };

  /* ── The room ── */
  const SUBS = [['funnel', 'FUNNEL'], ['fix', 'FIX NEXT'], ['first', 'FIRST HOUR'], ['playing', 'PLAYING'], ['staying', 'STAYING'], ['quiet', 'QUIET'], ['trends', 'TRENDS'], ['data', 'DATA']];
  const M = window.ConsoleMetrics = { r, D, mem, say, view, side, cur, was, span, pick, passes, STAGES, stage, got, reach, kept, plays, backAfter, aged, stages, baseOf, startFrom, countTests, ripe, signups, share, enough, pc, z, real, change, bar, fig, weeks, weekChart, marksOn, where, byRelease, tabs, fun, people, nameOf, trouble, copy, date, ago, dayOf, choose, minors, story, served, TRAIN, APPS, FEW, V24, views: { funnel }, check };
  if (Shell.register) Shell.register('metrics', { title: 'Metrics', about: 'Who joins, how far they get, who stays, what to fix next', bare: true, subs: SUBS, render(ctx) { (M.views[ctx.sub] || funnel)(ctx, ctx.rest || []); } });
})();
