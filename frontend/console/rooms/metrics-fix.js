/* Structs Desktop — Metrics ▸ Fix next and First hour.
 *
 * Fix next lists every place people are lost, by what keeping half of them would be worth. Worth is counted in people who
 * play again after their first week: how much more often those who got past the place in that week did so than those who had
 * not, over everyone the filters allow. Only that week decides who got past: somebody who raids a month in has come back by
 * definition. It is given as a range, and is a ceiling, not a promise: the ones who got past may be keener to begin with.
 */
(function () {
  'use strict';
  const K = window.Kit, P = window.ConsoleParts, X = window.ConsoleEnergy, C = window.ConsoleGuild, M = window.ConsoleMetrics;
  const { door } = P, { n0, small, many, low, at, button, cut, words } = X, el = K.el, up = K.up, { D, mem, say, reach, enough, pc, share, bar, fig, FEW } = M;
  const KEY = 'structs.console.metrics-watch';
  let watched = {}; try { const v = JSON.parse(localStorage.getItem(KEY) || '{}'); if (v && typeof v === 'object' && !Array.isArray(v)) watched = v; } catch (e) { /* none kept */ }
  const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(watched)); } catch (e) { /* private mode */ } };

  /* How often a set of people played again after their first week: only those here two weeks can say. */
  const again = L => { const old = L.filter(p => M.ripe(p, D().now)); return { n: old.length, k: old.filter(M.backAfter).length }; };
  /* The same for a stage: in time, or not, of those who had reached the one before it in time. Alpha takes eight days since
     v0.24.0, so there the first two weeks decide. */
  function inTime(L, s) {
    const now = D().now, of = M.baseOf(s), lim = p => (s.need >= 7 && p.jd >= M.V24 ? 14 : 7), by = (p, id) => p.f[id] !== null && p.f[id] < p.jd + lim(p), out = { past: { n: 0, k: 0 }, stop: { n: 0, k: 0 } };
    for (const p of L) { const w = lim(p); if (p.jd === null || now - p.jd < w + 7 || (of && !by(p, of)) || ((s.id === 'start' || of === 'start') && p.jd < M.startFrom())) continue; const q = by(p, s.id) ? out.past : out.stop; q.n++; if (p.act.some(d => d >= p.jd + w)) q.k++; }
    return out;
  }
  /* A difference between two shares, times the people it is about: the best guess, and where nine in ten such samples would put it. */
  function worthOf(a, b, m) { const p = share(a), q = share(b), d = p - q, e = 1.645 * Math.sqrt(p * (1 - p) / a.n + q * (1 - q) / b.n), c = v => Math.max(0, Math.min(1, v)) * m; return { gain: c(d), lo: c(d - e), hi: c(d + e) }; }
  /* Every place, as { id, t, stage, icon, f(people, on) → { n, k: lost, yes: who stopped, past } }. */
  function places() {
    const L = [];
    L.push({ id: 'train-skip', t: 'SKIPPED TRAINING', age: 7, stage: 'TRAINING', icon: 'chevron-right', f: J => { const b = J.filter(p => p.training !== 'none'), y = b.filter(p => p.training === 'skipped'); return { n: b.length, k: y.length, yes: y, past: b.filter(p => p.training !== 'skipped') }; } });
    L.push({ id: 'train-left', t: 'LEFT TRAINING', age: 7, stage: 'TRAINING', icon: 'close', f: J => { const b = J.filter(p => p.training === 'finished' || p.training === 'quit'), y = b.filter(p => p.training === 'quit'); return { n: b.length, k: y.length, yes: y, past: b.filter(p => p.training === 'finished') }; } });
    for (const s of M.stages()) L.push({ id: s.id, s, t: s.miss, stage: 'FIRST DAYS', age: s.need >= 7 ? 14 : 7, icon: s.icon, f: (J, on) => { const q = reach(J, s.id, on, true); return { n: q.n, k: q.n - q.k, neu: q.neu, yes: q.no, past: q.yes }; } });
    for (const e of M.events || []) L.push({ id: 'ev-' + e.id, t: e.leak, stage: 'WHILE PLAYING', icon: e.icon, times: true, age: 14, f: (J, on) => M.after(J, e.id, on) });
    return L;
  }
  function leaks() {
    const c = M.cur(), b = M.was(), every = D().dated.filter(M.passes), out = [], S0 = M.signups(c.from, c.to, true), S1 = b && !(S0 && S0.since) && M.signups(b.from, b.to);
    if (S0 && S0.n) { const r = again(every), w = r.n >= FEW ? worthOf(r, { n: 1, k: 0 }, (S0.n - S0.k) / 2) : { gain: null }; out.push(Object.assign({ id: 'signup', t: 'LEFT SIGN-UP', stage: 'SIGN-UP', icon: 'phone', a: { n: S0.n, k: S0.n - S0.k }, b: S1 && { n: S1.n, k: S1.n - S1.k }, why: 'Too few came back to say', back: { past: r, stop: null }, yes: null, f: null }, w)); }
    for (const p of places()) {
      const a = p.f(c.J, c.on); if (!a.n) continue; let w = { gain: null }, back = null, why = 'Too few to rank';
      if (p.times) { if (enough(a) && enough(a.other)) w = worthOf(a, a.other, a.n / 2); }
      else {
        if (p.s) back = inTime(every, p.s); else { const E = p.f(every, D().now); back = { past: again(E.past), stop: again(E.yes) }; }
        if (enough(back.past) && enough(back.stop)) w = worthOf(back.past, back.stop, a.k / 2); else if (enough(a)) why = enough(back.past) ? 'Too few stopped here to say' : 'Too few got past it to say';
      }
      out.push(Object.assign({}, p, { a, b: b && p.f(b.J, b.on), yes: a.yes, back, why }, w));
    }
    const sure = M.real(out.map(x => [x.a, x.b])); out.forEach((x, i) => { x.sure = sure[i]; });
    return out.sort((x, y) => (y.gain === null || !enough(y.a) ? -1 : y.gain) - (x.gain === null || !enough(x.a) ? -1 : x.gain) || y.a.k - x.a.k);
  }
  const worth = x => (x.gain === null || !enough(x.a) ? null : x.gain), plus = x => { const a = Math.round(x.lo), b = Math.round(x.hi); return a === b ? n0(a) : n0(a) + ' to ' + n0(b); }, none = x => worth(x) === null || x.hi < 0.5;
  /* Two places whose ranges reach each other's best guess cannot be told apart, so they share a rank. */
  function ranks(L) { const m = new Map(); let head = null, r = 0; L.forEach((x, i) => { if (none(x)) return; if (!head || x.hi < head.gain || x.gain < head.lo) { head = x; r = i + 1; } m.set(x.id, r); }); return m; }
  /* Solid as far as is all but sure, faint to where it might reach. */
  function reachBar(x, mx) { const b = el('span', 'mt-bar mt-two2'), a = el('i'), c = el('i', 'mt-soft'); a.style.width = x.lo / mx * 100 + '%'; c.style.width = (x.hi - x.lo) / mx * 100 + '%'; b.append(a, c); b.title = 'Best guess ' + (x.gain < 10 ? x.gain.toFixed(1) : n0(x.gain)) + '; nine times in ten, ' + plus(x); return b; }
  const state = { on: null, list: 'all' };
  function fix(ctx, rest) {
    M.view(ctx, { span: true, cls: 'mt-fix', open: () => { if (rest[0]) state.on = rest[0]; }, paint(L, R) {
      const all = leaks(), shown = state.list === 'watch' ? all.filter(x => watched[x.id]) : all, q = shown.find(x => x.id === state.on) || shown[0], rk = ranks(all), mx = Math.max(0.1, ...all.map(x => (worth(x) === null ? 0 : x.hi))), body = el('div', 'gl-body jb-body mt-rows');
      const cols = [small('Where they stop', 'hint'), (x => { x.classList.add('mt-span'); return x; })(small('If half stayed', 'hint')), small('Stop', 'hint'), small('Change', 'hint')], head = el('div', 'mt-l mt-lh'); head.append(el('span'), el('span'), ...cols);
      shown.forEach((x, i) => { const w = worth(x), off = none(x), row = at(door('mt-l' + (x === q ? ' wr-on' : ''), x.t + (w === null ? '' : ', ' + plus(x)), () => { state.on = x.id; mem.who = mem.one = null; try { history.replaceState(history.state, '', '#metrics/fix/' + x.id); } catch (e) { /* still draws */ } say(); }), 'leak ' + x.id);
        row.append(P.figure(el('span', 'fr-n' + (off ? ' sui-text-hint' : '')), off ? '—' : n0(rk.get(x.id))), K.ic(x.icon, 'sm', watched[x.id] ? 'accent-primary' : 'accent-secondary'), words(cut(K.L(x.t)), cut(small(n0(x.a.k) + ' of ' + n0(x.a.n) + (x.times ? ' times' : ''), 'hint'))), w === null ? small(enough(x.a) ? x.why : 'Too few to rank', 'hint') : reachBar(x, mx), w === null ? small('—', 'hint') : small(plus(x), off ? 'hint' : ''), K.L(enough(x.a) ? pc(x.a) : '—', enough(x.a) ? '' : 'hint'), M.change(x.a, x.b, x.sure, true)); body.append(row); });
      if (!shown.length) body.append(K.empty(state.list === 'watch' ? 'NOTHING WATCHED' : 'NOBODY JOINED'));
      const tab = el('div', 'mt-tabs'); tab.append(C.seg([['all', 'EVERY LEAK'], ['watch', 'WATCHED ' + n0(all.filter(x => watched[x.id]).length)]], state.list, v => { state.list = v; say(); }, 'list '));
      X.swap(L, C.headline('WHAT TO FIX NEXT'), tab, head, body);
      M.side(R, box => {
        if (!q) return X.swap(box, K.empty('NOTHING PICKED'));
        const w = worth(q), top = el('div', 'mt-fig'), W = watched[q.id]; top.append(fig(n0(q.a.k), (q.times ? 'Quit after it, of ' + many(q.a.n, 'time') : 'Stopped here, of ' + n0(q.a.n)), 'warning', true), K.sp()); if (w !== null) top.append(fig(plus(q), 'More come back if half stayed', none(q) ? 'hint' : 'primary'));
        const W0 = q.f ? M.weeks(q.f, q.age) : M.weeks((J, a, z) => { const s = M.signups(a, z); return s && { n: s.n, k: s.n - s.k }; }), wk = M.weekChart(W0, { bad: true, words: q.f ? 'In their first ' + q.age + ' days' : 'By the week they opened it' });
        const mid = el('div', 'gl-body jb-body'); if (q.times) { const o = X.facts([[pc(q.a), 'Quit after it', 'warning'], [pc(q.a.other), 'Quit after any other day']]); o.classList.add('mt-facts'); mid.append(o); }
        if (q.back && w !== null) { const B = q.back, o = X.facts([[pc(B.past), B.stop ? 'Got past in time, back later' : 'Joined, back after a week'], ...(B.stop ? [[pc(B.stop), 'Did not, back later']] : [])]); o.classList.add('mt-facts'); mid.append(C.headline('WHO COMES BACK', 'All time'), o); }
        if (W) { const o = X.facts([[M.date(W.d), 'Watched since'], [W.n >= FEW ? Math.round(W.k / W.n * 100) + '%' : n0(W.k) + ' of ' + n0(W.n), 'Share then'], [pc(q.a), 'Share now']]); o.classList.add('mt-facts'); mid.append(o); }
        const split = q.f ? (M.fun.tab === 'where' ? M.where(q.f, true) : M.byRelease(q.f, q.age, true)) : null; if (split) { split.classList.remove('gl-body', 'jb-body'); mid.append(M.tabs('In their first ' + q.age + ' days'), split); }
        if (q.id === 'signup') { const st = signSteps(M.cur().from); if (st) { mid.append(C.headline('WHERE MOST OF THEM STOP')); for (const s of [...st.rows].sort((x, y) => y.k - x.k).slice(0, 5)) { const row = at(door('mt-sp', s.t + ', ' + n0(s.k), () => { hour.step.signup = st.rows.indexOf(s); window.Shell.go('#metrics/first/signup'); }), 'at ' + s.key); row.append(cut(small(s.t)), bar(s.k / Math.max(1, q.a.k), 'warn'), K.L('-' + n0(s.k)), small(pc(s), 'hint')); mid.append(row); } } }
        const foot = el('div', 'od-foot'), go = q.stage === 'SIGN-UP' ? '#metrics/first/signup' : q.stage === 'TRAINING' ? '#metrics/first/training' : q.times ? '#metrics/quiet' : null, text = () => [q.t + ' (' + q.stage + ')', n0(q.a.k) + ' of ' + n0(q.a.n) + (enough(q.a) ? ', ' + pc(q.a) : ''), q.b && enough(q.b) ? pc(q.b) + ' before' : null, w === null ? null : 'If half stayed: ' + plus(q) + ' more come back after a week', 'Joined in ' + (M.span() ? 'the last ' + M.span() + ' days' : 'all time') + ', to ' + M.date(D().now)].filter(Boolean).join('\n');
        if (q.yes) foot.append(at(button('WHO', 'primary', () => M.people(q.t, q.yes)), 'who')); if (go) foot.append(at(button('STEP BY STEP', q.yes ? 'secondary' : 'primary', () => window.Shell.go(go)), 'steps'));
        foot.append(at(button(W ? 'STOP WATCHING' : 'WATCH', 'secondary', () => { if (W) delete watched[q.id]; else watched[q.id] = { d: D().now, n: q.a.n, k: q.a.k }; keep(); say(); }), 'watch')); const cp = at(button('COPY', 'secondary', () => M.copy(cp, text())), 'copy'); foot.append(cp);
        X.swap(box, C.headline(q.t, q.stage[0] + q.stage.slice(1).toLowerCase()), top, W0.some(x => x.q && x.q.n) ? wk : null, mid, foot);
      });
    } });
  }

  /* ── First hour ── */
  const words_ = key => { const s = String(key).split('.').pop().replace(/cmd_ship/g, 'command ship').replace(/ftl/g, 'FTL').replace(/_/g, ' ').replace(/\bhr\b/g, 'HR'); return s[0].toUpperCase() + s.slice(1); };
  const STEP = { connecting: 'Connecting', connected: 'Connected', incoming_call: 'Incoming call', hr_greeting: 'Greeting', orientation_brief: 'Orientation brief', profile: 'Portrait and name', profile_confirmed: 'Name confirmed', recovery_key_intro: 'Recovery key', recovery_key_create: 'Key created', recovery_key_confirm: 'Key confirmed', submit: 'Sent', employee_record: 'Player made' };
  const stepName = k => STEP[String(k).split('.').pop()] || words_(k);
  const secs = s => (s === null ? '—' : s < 90 ? n0(s) + ' s' : s < 5400 ? n0(s / 60) + ' min' : n0(s / 3600) + ' h');
  const mid = L => { if (!L.length) return null; const s = [...L].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
  const hour = { tab: 'signup', by: 'training', step: { signup: null, training: null } };
  /* Sign-up: only the servers count those who never finished, as running totals. A span needs the total kept from its first day. */
  function signSteps(from) {
    const d = D(), v = d.v, chain = v.steps.filter(s => s.phase === 'signup' && (s.after || v.steps.some(y => y.after === s.key))), L = M.served().filter(s => s.records && !s.error), sum = {}; if (!L.length || !chain.length) return null;
    let since = from; for (const s of L) { const row = from === null ? null : [...v.days].reverse().find(x => !x.partial && Date.parse(x.day) / 864e5 < from && x.steps && x.steps[s.host]); if (from !== null && !row) since = null; }
    for (const s of L) { const row = since === null ? null : [...v.days].reverse().find(x => !x.partial && Date.parse(x.day) / 864e5 < from && x.steps && x.steps[s.host]); for (const c of chain) sum[c.key] = (sum[c.key] || 0) + Math.max(0, (s.steps[c.key] || 0) - (row ? row.steps[s.host][c.key] || 0 : 0)); }
    /* Somebody at a later step was at this one, whether or not it was written down. */
    const out = chain.map(c => ({ key: c.key, t: stepName(c.key), n: sum[c.key] })); for (let i = out.length - 2; i >= 0; i--) out[i].n = Math.max(out[i].n, out[i + 1].n);
    out.forEach((x, i) => { x.k = i + 1 < out.length ? x.n - out[i + 1].n : 0; x.secs = took(d.people.filter(M.passes), x.key, out[i + 1] && out[i + 1].key); }); return { rows: out, since };
  }
  const took = (J, a, b) => (b ? mid(J.map(p => { const x = p.at.get(a), y = p.at.get(b); return x && y && !x[2] && !y[2] && y[1] >= x[1] ? (y[1] - x[1]) / 1000 : null; }).filter(x => x !== null)) : null);
  function parts(J) {
    const v = D().v, chain = v.steps.filter(s => s.phase === 'tutorial').map(s => s.key), far = p => { let k = -1; for (let i = 0; i < chain.length; i++) { const x = p.at.get(chain[i]); if (x && !x[2]) k = i; } return k; }, A = J.filter(p => p.steps && (p.at.has(chain[0]) || p.training === 'skipped')).map(p => ({ p, far: Math.max(0, far(p)), skip: p.training === 'skipped', left: p.training === 'quit' || p.training === 'skipped' }));
    const out = []; chain.forEach((k, i) => { const s = k.split('.'), g = s.length > 2 ? s[1] : 'start', q = out[out.length - 1]; const step = { key: k, i, t: stepName(k) }; if (q && q.g === g) { q.kids.push(step); q.hi = i; } else out.push({ g, t: g === 'start' ? 'The offer' : words_(g), lo: i, hi: i, kids: [step] }); });
    const calc = (lo, hi) => { const n = A.filter(x => x.far >= lo), l = n.filter(x => x.left && x.far <= hi); return { n: n.length, k: l.length, skip: l.filter(x => x.skip).length, yes: l.map(x => x.p) }; };
    out.forEach((g, i) => { Object.assign(g, calc(g.lo, g.hi)); const nx = out[i + 1]; g.secs = took(J, chain[g.lo], nx && chain[nx.lo]); g.kids.forEach(k => { Object.assign(k, calc(k.i, k.i)); k.secs = took(J, chain[k.i], chain[k.i + 1]); }); }); return out;
  }
  function stepTable(rows, on, choose_) {
    const body = el('div', 'gl-body jb-body mt-rows'), mx = Math.max(1, rows[0] ? rows[0].n : 1), hot = x => x.n >= FEW && x.k / x.n >= 0.08 && x.k >= 5, head = el('div', 'mt-s mt-lh'); for (const t of ['Step', 'Got to', '', 'Stopped', '', 'Takes']) head.append(small(t, 'hint')); body.append(head);
    rows.forEach((x, i) => { const b = el('span', 'mt-bar mt-two2'), a = el('i'), c = el('i', hot(x) ? 'mt-warn' : 'mt-soft'); a.style.width = (x.n - x.k) / mx * 100 + '%'; c.style.width = x.k / mx * 100 + '%'; b.append(a, c); const row = at(door('mt-s' + (i === on ? ' wr-on' : ''), x.t + ', ' + n0(x.k) + ' stopped', () => choose_(i)), 'step ' + (x.key || x.g)); row.append(x.skip ? words(cut(small(x.t)), cut(small(n0(x.skip) + ' skipped it', 'hint'))) : cut(small(x.t)), K.L(n0(x.n)), b, K.L(x.k ? '-' + n0(x.k) : '0', hot(x) ? 'warning' : x.k ? '' : 'hint'), K.L(enough(x) ? pc(x) : '—', hot(x) ? 'warning' : enough(x) ? '' : 'hint'), small(secs(x.secs), 'hint')); body.append(row); }); return body;
  }
  const worst = rows => { let b = 0; rows.forEach((x, i) => { const q = rows[b]; if ((x.n >= FEW ? x.k / x.n : 0) > (q.n >= FEW ? q.k / q.n : 0)) b = i; }); return b; };
  function first(ctx, rest) {
    M.view(ctx, { span: true, cls: 'mt-hour', open: () => { if (['signup', 'training', 'after'].includes(rest[0])) hour.tab = rest[0]; }, paint(L, R) {
      const c = M.cur(), tab = el('div', 'mt-tabs'); tab.append(C.seg([['signup', 'SIGN-UP'], ['training', 'TRAINING'], ['after', 'AFTERWARDS']], hour.tab, v => { hour.tab = v; mem.who = mem.one = null; try { history.replaceState(history.state, '', '#metrics/first/' + v); } catch (e) { /* still draws */ } say(); }, 'part '));
      if (hour.tab === 'signup') {
        const q = signSteps(c.from); if (!q) { X.swap(L, tab, K.empty(D().v.servers.some(s => s.records && !s.error) ? 'SIGN-UPS CANNOT BE SPLIT THIS WAY' : 'NO SIGN-UPS READ')); return M.side(R, box => X.swap(box, K.empty('NOTHING PICKED'))); }
        const on = hour.step.signup === null ? worst(q.rows) : Math.min(hour.step.signup, q.rows.length - 1), x = q.rows[on], end = q.rows[q.rows.length - 1], whole = { n: q.rows[0].n, k: end.n };
        if (c.from !== null && q.since === null) tab.append(K.sp(), small(document.documentElement.dataset.frame === 'lap' ? 'All time' : 'All time: steps are kept by the day from 25 Dec', 'hint'));
        X.swap(L, tab, stepTable(q.rows, on, i => { hour.step.signup = i; mem.who = mem.one = null; say(); }));
        return M.side(R, box => { const top = el('div', 'mt-fig'); top.append(fig(pc(x), 'Stop here, ' + n0(x.k) + ' of ' + n0(x.n), x.k ? 'warning' : 'hint', true), K.sp(), fig(secs(x.secs), 'Usually takes')); const chart = M.weekChart(M.weeks((J, a, z) => M.signups(a, z)), { words: 'By the week they opened it' }), f = X.facts([[pc(whole), 'Get through it'], [n0(whole.n), 'Opened it'], [n0(whole.k), 'Finished']]), foot = el('div', 'od-foot'), body = el('div', 'gl-body jb-body'); f.classList.add('mt-facts'); chart.classList.add('mt-grow'); body.append(f, C.headline('SIGN-UP FINISHED'), chart);
          const cp = at(button('COPY', 'secondary', () => M.copy(cp, ['Sign-up, step by step' + (q.since === null ? ', all time' : ''), ...q.rows.map(y => y.t + '\t' + y.n + '\t-' + y.k + '\t' + pc(y))].join('\n'))), 'copy'); foot.append(at(button('WHO GOT THROUGH', 'primary', () => { const T = c.J.filter(p => p.at.has('signup.employee_record')); M.people('FINISHED SIGN-UP' + (T.length < whole.k ? ', ' + n0(T.length) + ' OF ' + n0(whole.k) + ' KNOWN' : ''), T); }), 'through'), cp); X.swap(box, C.headline(up(x.t)), top, body, foot); });
      }
      if (hour.tab === 'training') {
        const rows = parts(c.J), on = hour.step.training === null ? worst(rows) : Math.min(hour.step.training, rows.length - 1), x = rows[on]; if (!x || !rows[0].n) { X.swap(L, tab, K.empty(mem.t === 'none' ? 'NO TRAINING ON RECORD' : 'NOBODY WAS OFFERED THE TRAINING')); return M.side(R, box => X.swap(box, K.empty('NOTHING PICKED'))); }
        const done = c.J.filter(p => p.training === 'finished'), none = c.J.filter(p => p.training === 'none').length; if (none) tab.append(K.sp(), small(n0(none) + ' with no record', 'hint'));
        X.swap(L, tab, stepTable(rows, on, i => { hour.step.training = i; mem.who = mem.one = null; say(); }));
        return M.side(R, box => { const top = el('div', 'mt-fig'), body = el('div', 'gl-body jb-body'), foot = el('div', 'od-foot'); top.append(fig(pc(x), 'Stop here, ' + n0(x.k) + ' of ' + n0(x.n), x.k ? 'warning' : 'hint', true), K.sp(), fig(secs(x.secs), 'Usually takes'));
          for (const k of x.kids) { const row = at(door('mt-kid', k.t + ', ' + n0(k.k) + ' stopped', () => M.people(up(k.t), k.yes)), 'kid ' + k.key); row.append(cut(small(k.t)), bar(k.n / Math.max(1, x.n), 'soft'), small(n0(k.n), 'hint'), K.L(k.k ? '-' + n0(k.k) : '0', k.k ? 'warning' : 'hint'), small(secs(k.secs), 'hint')); if (!k.k) K.disable(row, true); body.append(row); }
          const W = M.weeks(Q => { const g = parts(Q)[on]; return g && { n: g.n, k: g.k }; }); if (W.some(z => z.q && z.q.n)) { const ch = M.weekChart(W, { bad: true }); ch.classList.add('mt-grow'); body.append(C.headline('STOPPED HERE'), ch); }
          const b = at(button('WHO STOPPED', 'primary', () => M.people('STOPPED AT ' + up(x.t), x.yes)), 'who'); K.disable(b, !x.k); foot.append(b, at(button('WHO FINISHED', 'secondary', () => M.people('FINISHED TRAINING', done)), 'done')); X.swap(box, C.headline(up(x.t), many(x.kids.length, 'step')), top, body, foot); });
      }
      /* Afterwards: what each kind went on to do. */
      const cols = [['act', 'Acted'], ['back', 'Came back'], ['mine', 'Got ore'], ['ref', 'Refined'], ['raid', 'Raided'], ['kept', 'Playing']], kinds = { training: M.TRAIN.map(([k, t]) => [k, t, c.J.filter(p => p.training === k)]), app: M.APPS.map(([k, t]) => [k, t, c.J.filter(p => p.kind === k)]), guild: [...new Set(c.J.map(p => p.guild))].map(g => [g || 'no', up(g ? (D().gn.get(g) || {}).name || g : 'No guild'), c.J.filter(p => p.guild === g)]).sort((x, y) => y[2].length - x[2].length) }, G = [...kinds[hour.by].slice(0, 9), ['all', 'EVERYONE', c.J]], body = el('div', 'gl-body jb-body mt-rows'), hd = el('div', 'mt-a mt-lh'), f = (J, k) => (k === 'kept' ? M.kept(J, c.on) : reach(J, k, c.on)); tab.append(K.sp(), C.seg([['training', 'BY TRAINING'], ['guild', 'BY GUILD'], ['app', 'BY APP']], hour.by, v => { hour.by = v; mem.who = mem.one = null; say(); }, 'by ')); hd.append(small(hour.by === 'training' ? 'Training' : hour.by === 'guild' ? 'Guild' : 'App', 'hint'), small('People', 'hint'), ...cols.map(x => small(x[1], 'hint'))); body.append(hd);
      for (const [k, t, J] of G) { const row = el('div', 'mt-a'); row.append(cut(K.L(t)), at(K.link(n0(J.length), () => M.people(t, J)), 'g ' + k)); for (const [id, w] of cols) { const q = f(J, id), rest = f(c.J.filter(p => !J.includes(p)), id), best = k !== 'all' && M.z(q, rest) > 1.96, x = at(door('mt-cell', low(t) + ', ' + w + ', ' + pc(q), () => M.people(t + ', ' + up(w), q.yes)), 'c ' + k + id); x.append(enough(q) ? P.figure(el('span', 'fr-n' + (best ? ' sui-text-primary' : '')), pc(q)) : small(pc(q), 'hint')); if (q.n) { const b = bar(share(q), best ? '' : 'soft'); if (!enough(q)) b.classList.add('mt-faint'); x.append(b); } row.append(x); } body.append(row); }
      X.swap(L, tab, body);
      M.side(R, box => { const E = D().dated.filter(M.passes), t = el('div', 'gl-body jb-body'); const back_ = hour.by === 'guild' ? kinds.guild.slice(0, 9).map(g => [g[0] === 'no' ? 'No guild' : (D().gn.get(g[0]) || {}).name || g[0], again(E.filter(p => (p.guild || 'no') === g[0]))]) : (hour.by === 'app' ? M.APPS : M.TRAIN).map(([k, t_]) => [low(t_), again(E.filter(p => (hour.by === 'app' ? p.kind : p.training) === k))]); for (const [w, q] of back_) { const row = el('div', 'mt-sp'); row.append(cut(small(w)), enough(q) ? bar(share(q)) : el('span', 'mt-bar mt-off'), K.L(pc(q), enough(q) ? '' : 'hint'), small(enough(q) ? 'of ' + n0(q.n) : '', 'hint')); t.append(row); } const J = c.J.filter(p => p.runs > 1), f2 = X.facts([[n0(J.length), 'Trained more than once'], [n0(c.J.filter(p => p.training === 'finished').length), 'Finished it']]); f2.classList.add('mt-facts'); t.append(f2, C.headline('FINISHED TRAINING'), (x => { x.classList.add('mt-grow'); return x; })(M.weekChart(M.weeks(Q => { const o = Q.filter(p => p.training !== 'none'); return { n: o.length, k: o.filter(p => p.training === 'finished').length }; })))); X.swap(box, C.headline('BACK AFTER A WEEK', 'All time'), t); });
    } });
  }
  Object.assign(M, { again, leaks, places, parts, signSteps, stepName, secs, mid });
  M.views.fix = fix; M.views.first = first;
})();
