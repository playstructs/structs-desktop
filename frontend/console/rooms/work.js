/* Structs Desktop — Work: the day's proofs, the machine that makes them, and what is on it now.
 *
 *   #cluster/proofs                  will the day be done: every run by its day, what goes next, builds and raids
 *   #cluster/gpu                     hashing and signing against the clock, the hours ahead, which kind goes first, the engine
 *   #cluster/running[/proof/<id>]    what is being hashed, what waits to be sent, what was refused, what was just solved
 *   #cluster/cluster[/…]             the Cluster's own pages (rooms/cluster.js), opened from GPU
 *
 * A mining or refining step is the same work all day and falls due at midnight UTC; a build or a raid gets cheaper block by
 * block. A proof is a search: "usually" is how long it takes half the time, never a countdown.
 */
(function () {
  'use strict';
  const K = window.Kit, S = window.ConsoleServices, Live = window.ConsoleLive, Paint = window.ConsolePaint, P = window.ConsoleParts;
  const { figure, chunk, scr, panel, door, nameOf, faceOf } = P, el = K.el, num = Live.pure.num;
  const n0 = v => Number(v).toLocaleString('en-US', { maximumFractionDigits: 0 }), clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const low = t => { const s = String(t).toLowerCase(); return s ? s[0].toUpperCase() + s.slice(1) : s; };
  const face = (text, t, cls) => el('span', (cls || 'fr-s') + (t ? ' sui-text-' + t : ''), text), small = (text, t) => face(text, t);
  const many = (n, one, more) => n0(n) + ' ' + (n === 1 ? one : more || one + 's'), up = K.up, hm = t => new Date(t).toTimeString().slice(0, 5), err = e => String((e && e.message) || e || 'Unavailable');
  /* 40 s, 12 min, 4.9 h */
  const wait = s => (s === null || !Number.isFinite(s) ? '—' : s < 1 ? '1 s' : s < 90 ? Math.round(s) + ' s' : s < 5400 ? Math.round(s / 60) + ' min' : s < 172800 ? (s / 3600).toFixed(1) + ' h' : (s / 86400).toFixed(1) + ' d');
  const button = (text, tone, act, cls) => { const b = K.btn(text, tone, act); b.classList.add('fr-btn'); if (cls) b.classList.add(cls); return b; };
  const go = h => () => window.Shell.go(h);
  /* "4.1 h", "513 ore": the number large, what it counts small. */
  const fig = (node, text) => { const m = /^(\S*\d\S*) (.+)$/.exec(String(text)); if (m) node.replaceChildren(document.createTextNode(m[1]), el('small', '', m[2])); else node.textContent = text; return node; };
  const lap = () => document.documentElement.dataset.frame === 'lap';
  const KIND = { RAID: ['raid', 'Raid', 'Raids'], BUILD: ['deploy', 'Build', 'Builds'], REFINE: ['refine', 'Refine', 'Refining'], MINE: ['mine', 'Mine', 'Mining'] }, KINDS = Object.keys(KIND);
  const STEPS = [['mine', 3], ['refine', 6]];
  const HOUR = 3600000, STEP = 6e8;

  const R = P.reader({
    tasks: [() => S.proofTasks(), 2000],
    kept: [() => S.proofsKept(), 3000],
    worth: [() => S.proofWorth(), 6000],
    engine: [() => S.engineSettings(), 10000],
    ahead: [() => S.proofOutlook(), 20000],
    solved: [() => S.operations(), 10000],
    machine: [() => S.hashEngine(), 30000],
    cluster: [() => S.cluster(), 20000],
    refused: [async () => {
      const got = await Promise.all(['harvest', 'build', 'raid'].map(o => S.transactionHistory(20, null, o, true)));
      const seen = new Set();
      return { rows: got.flatMap(g => (g && g.history) || []).filter(r => r && !seen.has(r.ts_ms + r.action + r.player_id) && seen.add(r.ts_ms + r.action + r.player_id) && /(OreMiner|OreRefinery|Build|Raid)Complete$/.test(String(r.action || ''))) };
    }, 20000],
  });
  const data = R.data;

  /* One act at a time, asked twice when it costs something. */
  const T = { asked: null, busy: '', told: null, said: null };
  const ARM_MS = 8000, READ_MS = 500;
  let timer = 0;
  async function act(key, cost, run, repaint, after) {
    if (T.busy) return;
    if (cost && !(T.asked && T.asked.key === key)) { T.asked = { key, cost, at: Date.now() }; T.told = T.said = null; clearTimeout(timer); timer = setTimeout(() => { T.asked = null; repaint(); }, ARM_MS); return repaint(); }
    if (T.asked && T.asked.key === key && Date.now() - T.asked.at < READ_MS) return;
    T.asked = null; clearTimeout(timer); T.busy = key; T.told = T.said = null; repaint();
    try { T.said = (await run()) || null; } catch (e) { T.told = err(e); }
    await Promise.all((after || []).map(n => R.get(n, true)));
    T.busy = ''; repaint();
  }
  const asking = key => !!(T.asked && T.asked.key === key);
  /* New contents in a box, with the reader left where they were: how far they had scrolled, and what they stood on. A
     button's `data-at` names it through every change of its words; one that is shut while it works gets the focus back. */
  function swap(box, ...kids) {
    const at = document.activeElement, on = at && box.contains(at) ? at.dataset.at || at.getAttribute('aria-label') : null, y = (box.querySelector('.jb-body') || {}).scrollTop || 0;
    if (on) box.stood = on; else if (at && at !== document.body) box.stood = null;
    box.replaceChildren(...kids);
    const b = box.querySelector('.jb-body'); if (b && y) b.scrollTop = y;
    if (box.stood) { const x = [...box.querySelectorAll('a,button,input')].find(q => (q.dataset.at || q.getAttribute('aria-label')) === box.stood); if (x && !(x.hasAttribute('aria-disabled') && T.busy)) x.focus({ preventScroll: true }); }
  }
  const at = (x, key) => { x.dataset.at = key; return x; };
  /* Hashing on, off, held and let go: the same acts on all three screens. */
  const resume = (repaint, words) => at(button(T.busy === 'pause' ? 'STARTING' : words, 'primary', () => act('pause', '', async () => { await S.pauseHashing(false); return 'Hashing again'; }, repaint, ['engine', 'tasks', 'ahead'])), 'pause');
  const pause = repaint => at(button(T.busy === 'pause' ? 'PAUSING' : 'PAUSE HASHING', 'secondary', () => act('pause', '', async () => { await S.pauseHashing(true); return 'Every proof keeps its place'; }, repaint, ['engine', 'tasks', 'ahead'])), 'pause');
  const power = (on, ctx) => async () => { const b0 = { ...data.engine.v }; await S.saveEngineSettings(b0, { ...b0, enabled: on }, ctx.alive); return on ? 'Hashing is on' : null; };
  const turnOn = (repaint, ctx) => at(button(T.busy === 'power' ? 'STARTING' : 'TURN HASHING ON', 'primary', () => act('power', '', power(true, ctx), repaint, ['engine', 'tasks', 'ahead'])), 'pause');
  const again = names => at(button('TRY AGAIN', 'secondary', () => { Live.poke('roster'); for (const n of names) R.get(n, true); }), 'again');
  /* What was said about the last act: a refusal stays until the next one. */
  const word = () => { const x = T.told ? face(T.told, 'destructive') : T.said ? face(T.said, 'primary') : null; if (x) { x.classList.add('el'); x.title = x.textContent; } return x; };

  /* ── The day ───────────────────────────────────────────────────────────────────────────────────────────────── */
  const paused = () => { const y = Live.day(); return data.engine.v ? data.engine.v.paused === true || data.engine.v.enabled === false : !!y && !y.on; };
  const off = () => !!data.engine.v && data.engine.v.enabled === false;
  const rate = () => (data.ahead.v && num(data.ahead.v.rate_hps)) || (Live.state.roster.v && Live.state.roster.v.day && num(Live.state.roster.v.day.rate_hps)) || null;
  /* One proof's own share of the engine while others run beside it: how long that one takes. */
  const share1 = () => (data.ahead.v && num(data.ahead.v.proof_hps)) || rate();
  const pace = hps => { const n = 3600 / (STEP / hps); return n >= 2 ? 'Up to ' + many(n, 'step') + ' an hour' : 'Up to ' + many(n * 24, 'step') + ' a day'; };
  /* Whether nothing at all is being hashed, and since when: between two looks of Harvest that is ordinary. */
  let restless = 0;
  const still = () => { const t = data.tasks.v, L = t && Array.isArray(t.tasks) ? t.tasks : null, none = !!L && !L.some(q => ['running', 'waiting', 'starting'].includes(q.status)); if (!none) restless = 0; else if (!restless) restless = Date.now(); return none; };
  const speed = r => (r === null ? '—' : r >= 1e9 ? (r / 1e9).toFixed(2) + ' GH/s' : r >= 1e6 ? (r / 1e6).toFixed(r >= 1e8 ? 0 : 1) + ' MH/s' : (r / 1e3).toFixed(0) + ' kH/s');
  /* No day to show: the roster failed, or it came without one (the app has not read the chain's day yet), or it is on its way. */
  const noDay = () => (Live.state.roster.err ? 'NOT READ' : Live.state.roster.at ? 'NOT READ YET' : 'READING');
  /* In a sentence: whether the day will be done. [words, more, tone] */
  function verdict(y) {
    if (!y) return [noDay(), Live.state.roster.err ? 'The roster did not answer' : Live.state.roster.at ? 'The app has no figures for today' : 'The day is being read', Live.state.roster.err ? 'warning' : 'hint'];
    const left = wait(y.left) + ' left in the day', todo = y.todo === null ? '' : many(y.todo, 'step') + ' to go, ';
    if (off() || paused()) return [off() ? 'HASHING IS OFF' : 'HASHING IS PAUSED', todo + left, 'warning'];
    if (y.todo === null || y.partial) return [y.todo === null ? 'NOT READ' : n0(y.todo) + ' TO GO', y.partial ? many(y.unread, 'replicant') + ' not read yet' : 'The day was not read', 'hint'];
    if (!y.todo) return ['TODAY IS DONE', 'The next day starts at ' + hm(y.ends), 'primary'];
    if (y.miss) return ['SHORT BY ' + many(y.miss, 'STEP').toUpperCase(), (y.lose ? many(y.lose, 'run') + (y.lose === 1 ? ' ends' : ' end') + ' at ' : 'The day ends at ') + hm(y.ends), 'warning'];
    if (y.finish === null) return [n0(y.todo) + ' TO GO', 'No proof timed yet, ' + left, 'hint'];
    if (still()) return [n0(y.todo) + ' TO GO', 'Nothing is hashing, ' + left, Date.now() - restless > 120000 ? 'warning' : ''];
    return ['DONE BY ' + hm(y.finish), wait((y.ends - y.finish) / 1000) + ' to spare', ''];
  }
  /* Every step of today, in the order they are taken: open ones first, then the longest runs, refining before mining. `state`
     is done, open, todo, miss (the day is too short for it) or stuck (something is in the way of a run that ends for it). */
  function steps() {
    const rows = Live.rows() || [], alone = rows.length < 2, y = Live.day(), out = [];
    for (const r of rows) if (alone || r.role !== 'primary') for (const [k, of] of STEPS) {
      const x = Live.pure.run(r, k); if (!x || x.unread) continue;
      const state = x.word === 'done' ? 'done' : x.stuck ? 'stuck' : x.left ? x.word : null; if (!state) continue;
      const len = x.of || of; out.push({ r, k, of: len, n: x.word === 'done' ? x.at || len : Math.min(len, x.at + 1), at: x.at, state, said: x.said });
    }
    const left = out.filter(s => s.state === 'open' || s.state === 'todo').sort((a, b) => (b.state === 'open') - (a.state === 'open') || b.at - a.at || (b.k === 'refine') - (a.k === 'refine'));
    if (y && y.miss) for (const s of left.slice(-Math.min(y.miss, left.length))) if (s.state === 'todo') s.state = 'miss';
    return { all: out, left };
  }
  const TINT = { done: 'accent-primary', open: 'accent-primary-active', todo: 'accent-disabled', miss: 'text-warning', stuck: 'accent-destructive' };
  const SAID = { done: 'Done today', open: 'Rig on', todo: 'To do', miss: 'Too late today', stuck: 'Held up' }, ORDER = ['done', 'open', 'todo', 'miss', 'stuck'];
  const worst = ['stuck', 'miss', 'open', 'todo', 'done'];

  /* The day as a line: midnight UTC to midnight UTC, in this machine's own time. */
  function dayLine(cv) {
    return Paint.stage(cv, (x, w, h) => {
      const y = Live.day(); if (!y) return;
      const from = y.ends - 24 * HOUR, X = t => Math.round(clamp((t - from) / (24 * HOUR), 0, 1) * w), now = Date.now(), top = 12, tall = h - top;
      x.fillStyle = Paint.colour('border-subtle'); x.fillRect(0, top, w, tall);
      x.fillStyle = Paint.colour('accent-disabled'); x.fillRect(0, top, X(now), tall);
      const end = paused() || !y.todo ? null : y.miss ? y.ends : y.finish;
      if (end) { x.fillStyle = Paint.colour(y.miss ? 'text-warning' : 'accent-primary'); for (let i = X(now); i < X(end); i += 4) x.fillRect(i, top, Math.min(3, X(end) - i), tall); }
      x.font = "8px DirectiveZero"; x.textBaseline = 'top'; x.fillStyle = Paint.colour('text-hint');
      const d = new Date(from); d.setMinutes(0, 0, 0); if (+d < from) d.setHours(d.getHours() + 1);
      for (let t = +d; t < y.ends - HOUR; t += HOUR) { const hr = new Date(t).getHours(); if (hr % 3) continue; x.fillRect(X(t), top, 1, tall); if (Math.abs(X(t) - X(now)) > 34 && X(t) < w - 28) x.fillText(hm(t), X(t) + 2, 1); }
      x.fillStyle = Paint.colour('text-body'); x.fillRect(X(now), 0, 2, h); const right = X(now) > w - 34; x.textAlign = right ? 'right' : 'left'; x.fillText(hm(now), X(now) + (right ? -3 : 5), 1); x.textAlign = 'left';
    });
  }

  /* A person's line: who, what, how it stands. */
  function line(id, name, sub, end, act2, tone, on) {
    const x = door('jb-row' + (on ? ' wr-on' : ''), up(name) + ', ' + sub, act2), w = el('span', 'fr-words'), nm = K.L(up(name)), s = small(sub, tone || 'hint');
    nm.classList.add('el'); nm.title = name; s.classList.add('el'); s.title = sub; w.append(nm, s); x.append(K.pp(faceOf(id), 32), w, ...[].concat(end || [])); return x;
  }
  const own = id => P.own(id), open = id => () => window.Shell.open(id);
  const planetWord = id => (id ? K.places.name(id) || 'Unnamed planet' : '');

  /* ── Proofs ────────────────────────────────────────────────────────────────────────────────────────────────── */
  const mem = { col: null, open: null, all: false };
  function proofs(ctx) {
    const main = chunk('jb-mainc', true), side = chunk('jb-sidec'), top = scr('jb-day'), runs = scr('jb-runs'), jobs = scr('jb-jobs'), list = scr('jb-list'), root = el('div', 'cm ar jb');
    main.append(top, runs, jobs); side.append(list); root.append(panel('ar-main', main, side)); ctx.host.append(root);
    const hd = el('div', 'jb-hd'), cv = el('canvas', 'jb-line'); cv.setAttribute('role', 'img'); top.append(hd, cv);
    const day = dayLine(cv), grid = el('div', 'jb-grid'), leg = el('div', 'ar-leg'), cols = new Map(), stages = [];
    const men = el('div', 'jb-men'); men.hidden = true; runs.append(grid, men, leg);
    let S0 = { all: [], left: [] }, by = new Map(), sig = {};
    const inCol = (k, n) => by.get(k + n) || [];
    for (const [k, of] of STEPS) { const t = el('span', 'jb-kind' + (k === 'refine' ? ' jb-first' : '')); t.style.gridColumn = 'span ' + of; t.append(K.ic(KIND[up(k)][0], 'sm', 'accent-primary'), K.L(up(KIND[up(k)][2]))); grid.append(t); }
    for (const [k, of] of STEPS) for (let n = 1; n <= of; n++) {
      const last = n === of, x = door('jb-col' + (last ? ' jb-last' : '') + (k === 'refine' && n === 1 ? ' jb-first' : ''), '', () => { mem.col = mem.col === k + n ? null : k + n; paint(); });
      const h = el('span', 'jb-ch'), c = el('canvas', 'jb-cells'), f = el('span', 'jb-cf'); h.append(small('Day ' + n, last ? '' : 'hint')); x.append(h, c, f); grid.append(x);
      const stage = Paint.stage(c, (g, w, hh) => {
        const L = inCol(k, n), size = pitch(w, hh), per = Math.max(1, Math.floor(w / size)); let i = 0;
        for (const s of L) { g.fillStyle = Paint.colour(TINT[s.state]); const gap = size > 3 ? 1 : 0; g.fillRect((i % per) * size, hh - size * (Math.floor(i / per) + 1) + gap, size - gap, size - gap); i++; }
      });
      cols.set(k + n, { x, f, c, k, n, of }); stages.push(stage);
    }
    /* One size of mark for every column, so a taller pile is a bigger one: the narrowest sets it. */
    function pitch(w, h) { for (const c of cols.values()) w = Math.min(w, c.c.clientWidth || w); const most = Math.max(1, ...[...by.values()].map(L => L.length)); for (const s of [24, 20, 16, 12, 10, 8, 7, 6, 5, 4, 3]) if (Math.floor(w / s) * Math.floor(h / s) >= most) return s; return 2; }

    function paintTop() {
      const y = Live.day(), [big, more, tone] = verdict(y), k = JSON.stringify([big, more, tone, T.busy, T.told, T.said, T.asked, y && [y.mine, y.refine], off(), !!Live.state.roster.err]); if (k === sig.top) return; sig.top = k;
      const w = el('span', 'fr-words jb-say'); w.append(face(big, tone, 'cm-big'), small(more, 'hint'));
      const made = el('div', 'jb-made'), cell = (v, t, sub) => { const c = el('span', 'od-fig'); c.append(small(t, 'hint'), figure(el('span', 'fr-n'), v), small(sub, 'hint')); made.append(c); };
      if (y && y.mine && !y.partial && !(lap() && paused())) {
        const ends = kk => { const L = inCol(kk + (kk === 'mine' ? 3 : 6)), D = S0.all.filter(s => s.k === kk && s.n === s.of); return [D.filter(s => s.state === 'done').length, D.filter(s => s.state !== 'stuck' && s.state !== 'miss').length, L]; }, a = ends('refine'), o = ends('mine');
        cell(n0(y.mine[0] + y.refine[0]), 'Steps done', 'of ' + n0(y.mines + y.refines)); cell(n0(a[0]) + ' g', 'Alpha today', 'of ' + n0(a[1]) + ' g'); cell(n0(o[0]), 'Ore today', 'of ' + n0(o[1]));
      }
      swap(hd, w, K.sp(), ...[word()].filter(Boolean), ...(off() ? [turnOn(paint, ctx)] : paused() ? [resume(paint, 'RESUME')] : !y && Live.state.roster.err ? [again(['ahead', 'tasks'])] : []), made);
      cv.setAttribute('aria-label', big + ', ' + more);
    }
    function paintRuns() {
      for (const c of cols.values()) {
        const L = inCol(c.k, c.n), left = L.filter(s => s.state !== 'done').length, bad = L.filter(s => s.state === 'miss' || s.state === 'stuck').length, last = c.n === c.of, on = mem.col === c.k + c.n, w = KIND[up(c.k)][1] + ' day ' + c.n + ' of ' + c.of;
        c.x.classList.toggle('wr-on', on); c.x.setAttribute('aria-pressed', String(on)); c.x.setAttribute('aria-label', w + ', ' + n0(L.length) + ', ' + n0(left) + ' left' + (bad ? ', ' + n0(bad) + ' may miss' : ''));
        const two = !L.length ? ['', 'hint'] : bad ? [n0(bad) + (lap() ? ' risk' : ' at risk'), 'warning'] : left ? [n0(left) + ' left', 'hint'] : ['All done', 'primary'];
        c.f.replaceChildren(fig(el('span', 'fr-n' + (L.length ? '' : ' sui-text-hint')), n0(L.length) + (last ? (c.k === 'mine' ? ' ore' : ' g') : '')), small(two[0], two[1]));
      }
      const tally = {}; for (const s of S0.all) tally[s.state] = (tally[s.state] || 0) + 1;
      swap(leg, ...ORDER.filter(s => tally[s]).map(s => { const x = door('ar-lg' + (mem.col === s ? ' wr-on' : ''), SAID[s] + ', ' + n0(tally[s]), () => { mem.col = mem.col === s ? null : s; paint(); }), i = el('i', 'ar-sw jb-' + s); x.append(i, small(SAID[s]), small(n0(tally[s]), 'hint')); x.setAttribute('aria-pressed', String(mem.col === s)); return x; }));
      /* A handful of players is read by name, not by the day they are on. */
      const who = new Map(); for (const s of S0.all) { if (!who.has(s.r)) who.set(s.r, {}); who.get(s.r)[s.k] = s; }
      const few = who.size > 0 && who.size <= 6; men.hidden = !few; grid.hidden = few || !S0.all.length;
      if (few) swap(men, ...[...who].map(([r, d]) => {
        const x = door('jb-man', up(r.name || r.player_id) + ', ' + STEPS.map(([k]) => (d[k] ? KIND[up(k)][1] + ' ' + d[k].n + ' of ' + d[k].of + ', ' + SAID[d[k].state].toLowerCase() : 'no ' + KIND[up(k)][2].toLowerCase())).join(', '), open(r.player_id)), nm = K.L(up(r.name || r.player_id)); nm.classList.add('el'); x.append(K.pp(faceOf(r.player_id), 48), nm);
        for (const [k, of] of STEPS) {
          const s = d[k], b = el('span', 'jb-runof'), pips = el('span', 'jb-pips'), t = el('span', 'jb-ch'); t.append(K.ic(KIND[up(k)][0], 'sm', s ? 'accent-primary' : 'text-hint'), small(s ? (s.state === 'done' ? 'Done' : SAID[s.state]) + (s.state === 'stuck' ? ', ' + s.said.toLowerCase() : '') : k === 'mine' ? 'Nothing to mine' : 'Nothing to refine', !s ? 'hint' : s.state === 'done' ? 'primary' : s.state === 'miss' || s.state === 'stuck' ? 'warning' : ''), K.sp(), small(s ? (s.of - s.n + (s.state === 'done' ? 0 : 1) ? many(s.of - s.n + (s.state === 'done' ? 0 : 1), 'day') + ' to ' : 'Made ') + (k === 'mine' ? '1 ore' : '1 g') : '', 'hint'));
          for (let i = 1; i <= of; i++) pips.append(el('i', s && (i < s.n || (i === s.n && s.state === 'done')) ? 'jb-done' : s && i === s.n ? 'jb-' + s.state : ''));
          b.append(t, pips); x.append(b);
        }
        return x;
      }));
      if (!S0.all.length) leg.replaceChildren(small(Live.day() ? 'No replicant has a rig at work' : Live.state.roster.err ? 'The roster did not answer' : low(noDay()), 'hint'));
      for (const s of stages) s.draw();
    }
    function paintList() {
      const c = mem.col && cols.get(mem.col), state = mem.col && !c ? mem.col : null, on = S0.left.filter(s => s.state === 'open').length, L = c ? inCol(c.k, c.n).slice().sort((a, b) => worst.indexOf(a.state) - worst.indexOf(b.state)) : state ? S0.all.filter(s => s.state === state).sort((a, b) => b.at - a.at) : S0.left.filter(s => s.state !== 'open');
      const k = JSON.stringify([mem.col, on, L.length, L.slice(0, 60).map(s => [s.r.player_id, s.k, s.n, s.state, s.r.name]), paused(), !!Live.day(), noDay()]); if (k === sig.list) return; sig.list = k;
      const h = el('div', 'sui-screen-info fr-hd'), body = el('div', 'jb-body');
      h.append(el('span', '', c ? up(KIND[up(c.k)][1] + ' day ' + c.n) : state ? up(SAID[state]) : 'GOES NEXT'), K.sp(), el('span', '', Live.day() ? n0(L.length) : ''));
      if (mem.col) { const x = door('jb-x', 'Show what goes next', () => { mem.col = null; paint(); }); x.append(K.ic('close', 'sm')); h.append(x); }
      /* Rigs already on are being hashed or are about to be: one line for all of them, and who they are behind it. */
      if (!mem.col && on) { const x = door('jb-row', n0(on) + ' with the rig on', () => { mem.col = 'open'; paint(); }), w = el('span', 'fr-words'); w.append(K.L(n0(on) + (on === 1 ? ' RIG ON' : ' RIGS ON')), small(paused() ? 'Waiting' : 'Hashing, or about to', 'hint')); x.append(K.ic('computer', 'md', 'accent-primary'), w, K.ic('chevron-right', 'sm', 'text-hint')); body.append(x); }
      for (const s of L.slice(0, 60)) body.append(line(s.r.player_id, s.r.name || s.r.player_id, KIND[up(s.k)][1] + ' ' + s.n + ' of ' + s.of + (s.state === 'stuck' ? ', ' + s.said.toLowerCase() : ''),
        small(s.state === 'stuck' ? '' : c || state || s.state !== 'todo' ? (s.state === 'open' && paused() ? 'Waiting' : SAID[s.state]) : s.n === s.of ? (s.k === 'mine' ? '1 ore' : '1 g') : '', s.state === 'open' ? 'primary' : s.state === 'miss' ? 'warning' : 'hint'), open(s.r.player_id), s.state === 'stuck' ? 'warning' : 'hint'));
      if (L.length > 60) { const x = small('and ' + n0(L.length - 60) + ' more', 'hint'); x.classList.add('jb-more'); body.append(x); }
      if (!L.length && (mem.col || !on)) body.append(K.empty(!Live.day() ? noDay() : state || c ? 'NOBODY' : S0.all.length ? 'NOTHING LEFT TODAY' : 'NOTHING TO MINE OR REFINE'));
      swap(list, h, body);
    }
    /* Builds and raids: each gets cheaper as it ages. */
    function paintJobs() {
      const T2 = data.tasks.v, L = ((T2 && T2.tasks) || []).filter(t => ['RAID', 'BUILD'].includes(t.task_type) && t.status !== 'completed').sort((a, b) => (b.task_type === 'RAID') - (a.task_type === 'RAID') || (num(a.work) || 0) - (num(b.work) || 0)), soon = data.ahead.v && Array.isArray(data.ahead.v.builds) ? data.ahead.v.builds : null;
      const h = el('div', 'sui-screen-info fr-hd'), n = soon ? soon.reduce((a, b) => a + b, 0) : null, rows = el('div', 'jb-jrows'), curves = []; h.append(el('span', '', 'BUILDS AND RAIDS'), K.sp(), el('span', '', n ? n0(n) + (lap() ? ' IN 24 H' : n === 1 ? ' BUILD OPENS IN 24 H' : ' BUILDS OPEN IN 24 H') : ''));
      const hps = share1(), roomy = document.documentElement.dataset.tall === 'full' ? 3 : document.documentElement.dataset.tall === 'mid' ? 2 : 1;
      for (const t of L.slice(0, roomy)) {
        const w = info(t), x = door('jb-row jb-job', KIND[t.task_type][1] + ' ' + w.name, w.go), c = el('canvas', 'jb-curve'), age = data.tasks.at ? (Date.now() - data.tasks.at) / 1000 : 0, per = window.StructsUnits.blockSecs(), E = Array.isArray(t.eases) ? t.eases : [], opens = num(t.opens), height = num(t.height);
        const shut = opens && height && opens > height + 1 ? (opens - height) * per - age : 0, words = el('span', 'fr-words'), nm = K.L(up(w.name)), s = small(w.sub, 'hint'); nm.classList.add('el'); s.classList.add('el'); words.append(nm, s);
        const price = num(t.work), secs = price !== null && hps ? price / hps : null, next = E.find(q => q[0] > height), p = el('span', 'jb-price');
        p.append(shut > 1 ? K.L('OPENS IN ' + up(wait(shut)), 'warning') : K.L(secs === null ? '—' : up(wait(secs)) + ' OF HASHING'), small(shut > 1 ? 'then ' + wait(secs) + ' of hashing' : next ? 'Half that in ' + wait((next[0] - height) * per) : 'As cheap as it gets', 'hint'));
        x.append(K.ic(KIND[t.task_type][0], 'md', t.task_type === 'RAID' ? 'accent-primary' : 'text-hint'), words, c, p); rows.append(x);
        curves.push(Paint.stage(c, (g, cw, ch) => {
          const pts = [[height, price]].concat(E.filter(q => q[0] > height)), endAt = pts.length > 1 ? pts[Math.min(pts.length - 1, 9)][0] : height + 1, hi = Math.max(1, ...pts.map(q => q[1] || 0));
          g.fillStyle = Paint.colour('accent-primary');
          for (let i = 0; i < pts.length; i++) { const a = (pts[i][0] - height) / (endAt - height) * cw, b = i + 1 < pts.length ? (pts[i + 1][0] - height) / (endAt - height) * cw : cw; if (a >= cw) break; const top = Math.round((1 - (pts[i][1] || 0) / hi) * (ch - 3)); g.globalAlpha = .25; g.fillRect(Math.round(a), top, Math.ceil(Math.min(b, cw) - a), ch - top); g.globalAlpha = 1; g.fillRect(Math.round(a), top, Math.ceil(Math.min(b, cw) - a), 2); }
        }));
      }
      if (!L.length) {
        const x = el('div', 'jb-none'); x.append(small(!T2 && !data.tasks.err ? 'Reading' : data.tasks.err && !T2 ? 'Not read' : 'None to hash now', 'hint')); rows.append(x);
      } else if (L.length > roomy) { const x = door('jb-morej', 'Show every build and raid', go('#cluster/running')); x.append(K.L('ALL ' + n0(L.length), 'accent')); h.append(x); }
      swap(jobs, h, rows); for (const s of curves) { s.draw(); s.stop(); }
    }
    function paint() {
      if (!ctx.alive()) return;
      const r = JSON.stringify([Live.state.roster.at, !!Live.state.roster.err, mem.col, !!Live.rows(), root.clientWidth, root.clientHeight, paused()]);
      if (r !== sig.runs) { sig.runs = r; S0 = steps(); by = new Map(); for (const s of S0.all.slice().sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state))) { const k = s.k + s.n; if (!by.has(k)) by.set(k, []); by.get(k).push(s); } paintRuns(); }
      paintTop(); paintList(); day.draw();
      const j = JSON.stringify([data.tasks.at, data.ahead.at, data.worth.at, root.clientWidth, root.clientHeight]); if (j !== sig.jobs) { sig.jobs = j; paintJobs(); }
    }
    R.follow(ctx, ['tasks', 'worth', 'engine', 'ahead'], paint);
    ctx.cleanup(() => { for (const s of [day, ...stages]) s.stop(); });
  }

  /* What a proof is for: whose, where, and what it brings. From the app's own reading of it; else from its ids. */
  function info(t) {
    const kind = up(t.task_type || t.kind || ''), id = String(t.task_id || t.object || ''), w = (data.worth.v && data.worth.v.proofs && data.worth.v.proofs[t.task_id]) || {}, pay = w.payoff || {};
    const mate = w.owner ? own(w.owner) : t.index !== undefined && Live.rows() ? Live.rows().find(r => r.index === t.index) : /^9-\d+$/.test(id) ? own('1-' + id.slice(2)) : null;
    const who = (mate && mate.player_id) || w.owner || null, planet = [t.target_id, t.planet, w.planet, mate && mate.planet_id].find(p => /^2-\d{1,9}$/.test(String(p || ''))) || null, x = mate && ['MINE', 'REFINE'].includes(kind) ? Live.pure.run(mate, kind.toLowerCase()) : null;
    const n = num(t.step) || num(pay.step) || (x && x.at !== null && x.word !== 'done' ? x.at + 1 : null), of = num(pay.of) || (x && x.of) || (kind === 'MINE' ? 3 : kind === 'REFINE' ? 6 : null);
    const gives = kind === 'RAID' ? (num(pay.prize_ore) === null ? '' : n0(pay.prize_ore) + ' ore') : kind === 'BUILD' ? pay.struct_type || '' : n ? (n === of ? (kind === 'MINE' ? '1 ore' : '1 g') : n + ' of ' + of) : '';
    const fight = kind === 'RAID' && planet, name = (mate && mate.name) || w.owner_name || (who ? nameOf(who) : planet ? planetWord(planet) : id);
    return { kind, who, planet, gives, name: window.Shell.named && who && !mate ? window.Shell.named(name, who) : name, where: planetWord(planet), sub: [kind === 'BUILD' && pay.struct_type ? pay.struct_type : '', planetWord(planet)].filter(Boolean).join(', ') || KIND[kind][1], go: () => (fight ? window.Shell.go('#war/fights/' + planet) : who ? window.Shell.open(who) : planet ? window.Shell.open(planet) : null) };
  }

  /* ── GPU ───────────────────────────────────────────────────────────────────────────────────────────────────── */
  function gpu(ctx) {
    const main = chunk('jb-mainc', true), side = chunk('jb-gsidec'), top = scr('jb-day'), load = scr('jb-load'), set = scr('jb-set'), order = scr('jb-order'), eng = scr('jb-eng'), past = scr('jb-past1'), root = el('div', 'cm ar jb');
    main.append(top, load, set); side.append(eng, order, past); root.append(panel('ar-main', main, side)); ctx.host.append(root);
    const hd = el('div', 'jb-hd'), race = el('div', 'jb-race'), lh = el('div', 'sui-screen-info fr-hd'), said = el('span', ''), cv = el('canvas', 'jb-hours'); lh.append(el('span', '', 'NEXT 24 HOURS'), K.sp(), said); cv.setAttribute('role', 'img'); load.append(lh, cv); top.append(hd, race);
    let sig = {}, before = mem.before || null, draft = mem.draft || null, hours = [], over = null;
    /* How busy each of the next 24 hours is: today's steps, then the next day's from midnight, and builds as they open. */
    function ahead() {
      const y = Live.day(), now = Date.now(), out = Array.from({ length: 24 }, () => ({ today: 0, next: 0, builds: 0 })), hps = rate(), v = data.ahead.v;
      if (v && Array.isArray(v.builds)) v.builds.slice(0, 24).forEach((n, i) => { out[i].builds = num(n) || 0; });
      if (!y || !hps || y.partial || paused()) return out;
      const put = (from, secs, to, key, share) => { for (let i = 0; i < 24; i++) { const a = Math.max(i * 3600, from), b = Math.min((i + 1) * 3600, from + secs, to); if (b > a) out[i][key] += (b - a) / 3600 * share; } };
      /* When signing sets the pace the engine works only part of the time. */
      const hash = y.hashing !== null ? y.hashing : (y.todo || 0) * STEP / hps, all = y.finish !== null ? Math.max((y.finish - now) / 1000, 0) : hash, share = all > 0 ? clamp(hash / all, 0, 1) : 1;
      put(0, all, y.left, 'today', share);
      if (y.mines !== null) { const h2 = (y.mines + y.refines) * STEP / hps; put(y.left, h2 / (share || 1), 86400, 'next', share); }
      return out;
    }
    const stage = Paint.stage(cv, (g, w, h) => {
      const y = Live.day(), base = h - 12, bw = w / 24, t0 = Date.now(), y0 = 12;
      g.font = '8px DirectiveZero'; g.textBaseline = 'top';
      g.fillStyle = Paint.colour('border-subtle'); g.fillRect(0, base, w, 1); g.fillRect(0, y0, w, 1); g.fillRect(0, Math.round((base + y0) / 2), w, 1);
      hours.forEach((o, i) => {
        const X = Math.round(i * bw) + 1, W = Math.max(2, Math.round((i + 1) * bw) - X - 1), a = Math.round(clamp(o.today, 0, 1) * (base - y0)), b = Math.round(clamp(o.next, 0, 1 - clamp(o.today, 0, 1)) * (base - y0));
        g.fillStyle = Paint.colour(y && y.miss ? 'text-warning' : i === over ? 'accent-primary-active' : 'accent-primary'); g.fillRect(X, base - a, W, a);
        g.fillStyle = Paint.colour(i === over ? 'accent-primary' : 'accent-disabled'); g.fillRect(X, base - a - b, W, b);
        g.fillStyle = Paint.colour('text-body'); for (let k = 0; k < Math.min(o.builds, 8); k++) g.fillRect(X + (k % 4) * 4, base - 5 - Math.floor(k / 4) * 4, 3, 3);
        const hr = new Date(t0 + i * HOUR).getHours(); if (hr % 3 === 0 && X < w - 34) { g.fillStyle = Paint.colour('text-hint'); g.fillText(String(hr).padStart(2, '0') + ':00', X, base + 3); }
      });
      if (y && y.left < 86400) { const X = Math.round(y.left / 86400 * w), right = X > w - 90; g.fillStyle = Paint.colour('text-body'); g.fillRect(X, 0, 1, base); g.textAlign = right ? 'right' : 'left'; g.fillText('Day ends ' + hm(y.ends), X + (right ? -4 : 4), 1); g.textAlign = 'left'; }
    });
    cv.addEventListener('mousemove', e => { const b = cv.getBoundingClientRect(); over = clamp(Math.floor((e.clientX - b.left) / (b.width || 1) * 24), 0, 23); sayHour(); stage.draw(); });
    cv.addEventListener('mouseleave', () => { over = null; sayHour(); stage.draw(); });
    function sayHour() {
      const o = over === null ? null : hours[over], y = Live.day();
      if (o) { const t = Date.now() + over * HOUR; said.textContent = hm(t) + ', ' + Math.round(clamp(o.today + o.next, 0, 1) * 100) + '% BUSY' + (o.builds ? ', ' + many(o.builds, 'BUILD').toUpperCase() : ''); return; }
      const busy = hours.reduce((n, q) => n + clamp(q.today + q.next, 0, 1), 0), free = 24 - busy; said.classList.toggle('sui-text-warning', !!(y && y.limited && !paused()));
      said.textContent = off() ? 'OFF' : paused() ? 'PAUSED' : !y ? noDay() : y.partial ? 'NOT READ' : !rate() ? (data.ahead.err ? 'NOT READ' : 'NO PROOF TIMED YET') : y.limited ? 'WAITING TO SIGN' : free >= 1 ? 'IDLE ' + free.toFixed(0) + ' H' : 'NO HOUR FREE';
    }
    function paintTop() {
      const y = Live.day(), [big, more, tone] = verdict(y), live = y && !y.partial && y.todo && !paused(), k = JSON.stringify([big, more, tone, y && [y.hashing, y.signing, Math.floor(y.left / 60), y.limited], T.told, T.said, T.busy, T.asked, off(), !!data.engine.v, !!Live.state.roster.err]); if (k === sig.top) return; sig.top = k;
      const w = el('span', 'fr-words jb-say'); w.append(face(big, tone, 'cm-big'), small(more, 'hint'));
      const b = off() ? turnOn(paint, ctx) : paused() ? resume(paint, 'RESUME HASHING') : pause(paint);
      if (T.busy || !data.engine.v) K.disable(b, true);
      swap(hd, w, K.sp(), ...[word()].filter(Boolean), ...(!y && Live.state.roster.err ? [again(['ahead', 'tasks', 'engine'])] : []), b);
      const bars = [], left = y ? y.left : 0, hash = y ? y.hashing : null, sign = y ? y.signing : null, most = Math.max(left, hash || 0, sign || 0, 1);
      const bar = (label, secs, sub, over, main2) => {
        const x = el('div', 'jb-bar'), t = el('span', 'jb-track'), i = el('b'); x.append(small(label), t, fig(el('span', 'fr-n' + (over ? ' sui-text-warning' : main2 ? '' : ' sui-text-hint')), wait(secs)), small(sub, over ? 'warning' : 'hint'));
        i.style.width = clamp((secs || 0) / most * 100, secs ? .5 : 0, 100) + '%'; if (!main2) i.classList.add('fr-dim'); t.append(i);
        const m = el('i', 'jb-end'); m.style.left = 'min(' + left / most * 100 + '%, calc(100% - 2px))'; if (over) { const o = el('b', 'jb-past'); o.style.left = left / most * 100 + '%'; o.style.width = (secs - left) / most * 100 + '%'; t.append(o); } t.append(m); return x;
      };
      if (live && (hash !== null || sign !== null)) {
        bars.push(bar('Hashing', hash, y.limited ? 'Waits to sign' : hash > left ? wait(hash - left) + ' too long' : 'Sets the pace', hash > left, !y.limited));
        const s = bar('Signing', sign, !sign ? 'Inside the limit' : sign > left ? wait(sign - left) + ' too long' : y.limited ? 'Sets the pace' : 'Harvest has room', sign > left, y.limited); if (y.limited) { const d = door('wr-door', "Harvest's signature limit", go('#armada/settings/harvest')); d.append(K.L(lap() ? 'SET LIMIT' : 'CHANGE THE LIMIT', 'accent')); s.lastChild.replaceWith(d); } bars.push(s);
      }
      race.replaceChildren(...bars); race.hidden = !bars.length;
    }
    /* Which kind goes first: those named, in their order; the rest after them, cheapest first. */
    const named = () => ((data.engine.v && data.engine.v.first) || []).filter(k => KIND[k]);
    const kindsNow = () => { const f = named(); return f.concat(KINDS.filter(k => !f.includes(k))); };
    function move(k, by) {
      const f = named(), i = f.indexOf(k);
      if (i < 0) { if (by < 0) f.push(k); } else if (by < 0 && i) { f.splice(i, 1); f.splice(i - 1, 0, k); } else if (by > 0) { f.splice(i, 1); if (i < named().length - 1) f.splice(i + 1, 0, k); }
      act('order', '', async () => { await S.proofOrder(f); return null; }, paint, ['engine']);
    }
    function paintOrder() {
      const v = data.engine.v, c = {}, t = data.tasks.v; for (const q of (t && t.tasks) || []) if (q.status !== 'completed') c[q.task_type] = (c[q.task_type] || 0) + 1;
      const k = JSON.stringify([v && v.first, c, data.engine.err, T.busy === 'order']); if (k === sig.order) return; sig.order = k;
      const h = el('div', 'sui-screen-info fr-hd'); h.append(el('span', '', 'GOES FIRST'), K.sp(), el('span', '', T.busy === 'order' ? 'SAVING' : ''));
      const f = named(), rows = !v ? [small(data.engine.err ? 'Not read' : 'Reading', 'hint')] : kindsNow().map((kd, i) => {
        const x = el('div', 'jb-ord'), nth = f.indexOf(kd), w = el('span', 'fr-words'); w.append(K.L(up(KIND[kd][2])), small(c[kd] ? n0(c[kd]) + ' now' : 'None now', 'hint')); for (const q of w.children) q.classList.add('el');
        const b = (icon, label, by, shut) => { const y = at(door('jb-mv', label + ' ' + KIND[kd][2].toLowerCase(), () => move(kd, by)), icon + kd); y.append(K.ic(icon, 'sm')); if (shut || T.busy) K.disable(y, true); return y; };
        x.append(face(nth >= 0 ? String(nth + 1) : '', '', 'fr-n'), K.ic(KIND[kd][0], 'md', nth >= 0 ? 'accent-primary' : 'text-hint'), w, b('chevron-up', 'Sooner,', -1, nth === 0), b('chevron-down', 'Later,', 1, nth < 0)); return x;
      });
      /* The kinds nobody named take their turn together, whatever costs least first. */
      if (v && f.length < KINDS.length) { const x = small(f.length ? 'Then whatever is cheapest' : 'Whatever is cheapest', 'hint'); x.classList.add('jb-then'); rows.splice(f.length, 0, x); }
      swap(order, h, ...rows);
    }
    function paintEngine() {
      const v = data.engine.v, c = (data.tasks.v || {}).counts || {}, m = data.machine.v, u = data.cluster.v, gi = (m && m.gpu_info) || {}, hps = rate(), cpu = v && v.effective_engine === 'cpu';
      const cl = u && u.cluster, name = (cl && cl.cluster && cl.cluster.name) || '', sync = u ? u.helping === true : null, behind = u && u.bus && u.bus.node_stalled === true;
      const k = JSON.stringify([hps, c, cpu, gi.name, sync, behind, name, cl && cl.cluster_mhs, v && [v.max_concurrent, v.gpu_available, v.engine_pref, v.enabled, v.paused], data.engine.err, data.ahead.err]); if (k === sig.eng) return; sig.eng = k;
      const h = el('div', 'sui-screen-info fr-hd'); h.append(el('span', '', v ? (cpu ? 'CPU' : 'GPU') : 'ENGINE'), K.sp(), el('span', 'el', cpu ? (m && m.cpu_threads ? n0(m.cpu_threads) + ' THREADS' : '') : up(gi.name || '')));
      const b = el('div', 'jb-engb'), idle = paused(), used = num(c.running) || 0, most = v ? num(v.max_concurrent) : null; b.append(fig(el('span', 'cm-big' + (idle ? ' sui-text-hint' : '')), idle ? '0 MH/s' : speed(hps)), small(idle ? (off() ? 'Off' : 'Paused') : v && !v.gpu_available && v.engine_pref !== 'cpu' ? 'GPU not ready, hashing on the CPU' : hps ? pace(hps) : data.ahead.err ? 'Not read' : 'No proof timed yet', v && !v.gpu_available && v.engine_pref !== 'cpu' ? 'warning' : 'hint'));
      const s = el('div', 'jb-slots'); for (let i = 0; i < Math.min(64, most || 0); i++) s.append(el('i', i < used && !idle ? 'jb-lit' : '')); b.append(s, small(most === null ? '' : n0(idle ? 0 : used) + ' of ' + n0(most) + ' at once', 'hint'));
      const d = door('jb-row jb-cl', 'The Cluster', go('#cluster/cluster')), w = el('span', 'fr-words'); w.append(K.L('CLUSTER'), small(!u ? (data.cluster.err ? 'Not read' : 'Reading') : !sync ? 'Working alone' : behind ? 'Behind the Cluster' : 'Synchronized' + (cl && num(cl.cluster_mhs) ? ', ' + Number(cl.cluster_mhs).toFixed(1) + (lap() ? ' MH/s out' : ' MH/s for others') : ''), !u || !sync ? 'hint' : behind ? 'warning' : 'primary')); w.lastChild.classList.add('el');
      d.append(K.ic('computer', 'md', sync ? 'accent-primary' : 'text-hint'), w, K.ic('chevron-right', 'sm', 'text-hint'));
      swap(eng, h, b, d);
    }
    /* The last hour's solves, by kind. */
    function paintPast() {
      const v = data.ahead.v, H = v && v.last_hour, k = JSON.stringify([H, data.ahead.err]); if (k === sig.past) return; sig.past = k;
      const h = el('div', 'sui-screen-info fr-hd'), got = k => { const q = H && (H[k.toLowerCase()] || null); return { n: (q && num(q.n)) || 0, s: q ? num(q.secs) : null }; }, all = H ? KINDS.reduce((a, q) => a + got(q).n, 0) : null; h.append(el('span', '', 'LAST HOUR'), K.sp(), el('span', '', all === null ? '' : n0(all) + ' SOLVED'));
      const rows = !H ? [small(data.ahead.err || v ? 'Not read' : 'Reading', 'hint')] : KINDS.filter(q => got(q).n).map(q => { const g = got(q), x = el('div', 'jb-row'), w = el('span', 'fr-words'); w.append(K.L(up(KIND[q][2])), small(g.s === null ? '' : wait(g.s / g.n) + ' each', 'hint')); x.append(K.ic(KIND[q][0], 'md', 'text-hint'), w, face(n0(g.n), '', 'fr-n')); return x; });
      if (H && !rows.length) rows.push(small('None', 'hint')); for (const r of rows) if (r.classList.contains('fr-s')) r.classList.add('jb-more'); past.replaceChildren(h, ...rows);
    }
    const KEYS = ['engine_pref', 'max_concurrent', 'auto_tune', 'difficulty_start'], changed = () => (draft ? KEYS.filter(k => draft[k] !== before[k]) : []);
    function paintSet() {
      const v = data.engine.v; if (v && !changed().length && T.busy !== 'save') { const n = JSON.stringify(KEYS.map(k => v[k])); if (!before || n !== JSON.stringify(KEYS.map(k => before[k]))) { before = { ...v }; draft = { ...v }; sig.set = ''; } } mem.before = before; mem.draft = draft;
      const k = JSON.stringify([before && KEYS.map(q => before[q]), data.engine.err, off(), v && v.gpu_available, share1() && wait(STEP / share1())]); if (k === sig.set) return foot(); sig.set = k;
      const h = el('div', 'sui-screen-info fr-hd'), pw = el('span', 'jb-power'); h.append(el('span', '', 'ENGINE'), K.sp(), pw);
      if (!draft) { set.replaceChildren(h, small(data.engine.err ? 'Not read' : 'Reading', 'hint')); return; }
      /* A build or raid gets cheaper as it ages, and is started once it costs no more than this: how long that is here. */
      const starts = small(''), sayStart = () => { const h1 = share1(); starts.textContent = (lap() ? 'Builds' : 'Builds and raids') + (h1 ? (lap() ? ', ' : ' up to ') + wait(Math.pow(2, Math.min(4 * draft.difficulty_start + 3, 31)) / h1) + (lap() ? '' : ' each') : ', longest'); }; sayStart();
      const form = el('div', 'jb-form'), row = (words, ...c) => { const x = el('div', 'od-set'); x.append(typeof words === 'string' ? small(words) : words, K.sp(), ...c); form.append(x); }, seg = el('span', 'od-seg');
      for (const [id, t] of [['auto', 'AUTO'], ['gpu', 'GPU'], ['cpu', 'CPU']]) { const x = door('od-sg' + (draft.engine_pref === id ? ' wr-on' : ''), t, () => { draft.engine_pref = id; for (const q of seg.children) { q.classList.toggle('wr-on', q === x); q.setAttribute('aria-pressed', String(q === x)); } foot(); }); x.append(K.L(t)); x.setAttribute('aria-pressed', String(draft.engine_pref === id)); seg.append(x); }
      const tune = K.chk('', draft.auto_tune === true, q => { draft.auto_tune = q; foot(); }); tune.querySelector('input').setAttribute('aria-label', 'Let the app tune it');
      row('Hash on', seg); row(lap() ? 'At once' : 'Proofs at once', K.step(draft.max_concurrent, 'Proofs at once', q => { draft.max_concurrent = q; foot(); }, 1, 64)); row('Let the app tune it', tune); row(starts, K.step(draft.difficulty_start, 'Longest build or raid proof to start', q => { draft.difficulty_start = q; sayStart(); foot(); }, 1, 64));
      const f = el('div', 'od-foot'); set.replaceChildren(h, form, f); foot();
    }
    function foot() {
      const f = set.querySelector('.od-foot'); if (!f || !before) return; const n = changed().length, k = JSON.stringify([n, T.busy, T.asked, off()]); if (f.dataset.k === k) return; f.dataset.k = k;
      const run = ((data.tasks.v || {}).counts || {}), all = (num(run.running) || 0) + (num(run.waiting) || 0), o = off(), sw = at(door('wr-door', asking('power') ? low(T.asked.cost) : 'Turn hashing off', () => act('power', 'YES, LOSE ' + many(all, 'PROOF').toUpperCase(), power(false, ctx), paint, ['engine', 'tasks'])), 'power');
      const save = button(T.busy === 'save' ? 'SAVING' : 'SAVE ' + many(n, 'CHANGE').toUpperCase(), 'primary', () => { const b0 = before, d0 = { ...before }; for (const q of KEYS) d0[q] = draft[q]; act('save', '', async () => { await S.saveEngineSettings(b0, d0, ctx.alive); mem.before = before = { ...d0 }; mem.draft = draft = { ...d0 }; return 'Saved'; }, paint, ['engine']); });
      sw.append(K.L(T.busy === 'power' ? 'SAVING' : asking('power') ? T.asked.cost : 'TURN HASHING OFF', asking('power') ? 'destructive' : 'accent')); swap(set.querySelector('.jb-power'), ...(o ? [] : [sw])); f.hidden = !n;
      if (T.busy) { K.disable(sw, true); K.disable(save, true); }
      swap(f, K.sp(), ...(n ? [button('CLEAR', 'secondary', () => { mem.draft = draft = { ...before }; sig.set = ''; paintSet(); }), save] : []));
    }
    function paint() {
      if (!ctx.alive()) return;
      paintTop(); paintOrder(); paintEngine(); paintPast(); paintSet();
      const k = JSON.stringify([Live.state.roster.at, !!Live.state.roster.err, data.ahead.at, !!data.ahead.err, paused(), off(), Math.floor(Date.now() / 60000), cv.clientWidth, cv.clientHeight]); if (k !== sig.load) { sig.load = k; hours = ahead(); sayHour(); cv.setAttribute('aria-label', 'Next 24 hours, ' + said.textContent.toLowerCase()); stage.draw(); }
    }
    R.follow(ctx, ['engine', 'tasks', 'ahead', 'machine', 'cluster'], paint);
    ctx.cleanup(() => stage.stop());
  }

  /* ── Running ───────────────────────────────────────────────────────────────────────────────────────────────── */
  /* Why a solved proof is not on the chain yet, in words, and whether it can be sent by hand. */
  function whyHeld(q) {
    const w = String(q.why || ''), o = /^Order (.+) holding$/.exec(w), f = /^Order (.+?) off for /.exec(w);
    if (/raider/i.test(w)) return ['A raider is there, it waits', false];
    if (/paused/i.test(w)) return ['Signing is paused', false];
    if (o) return [o[1] + ' is on hold', true]; if (f) return [f[1] + ' is off for them', true];
    return [w ? w[0].toUpperCase() + w.slice(1) : 'It waits', true];
  }
  function runningTab(ctx, pick) {
    const main = chunk('jb-mainc', true), side = chunk('jb-rsidec'), list = scr('jb-now'), eng = scr('jb-eng'), solved = scr('jb-solved'), root = el('div', 'cm ar jb');
    main.append(list); side.append(eng, solved); root.append(panel('ar-main', main, side)); ctx.host.append(root);
    let sig = {};
    const keptRows = () => ((data.kept.v && data.kept.v.rows) || []);
    const sendable = () => keptRows().filter(q => q.state === 'held' && whyHeld(q)[1]);
    async function send(L) { let n = 0, bad = null; for (const q of L) { try { await S.sendProof(q.object); n++; } catch (e) { bad = err(e); if (/paused/i.test(bad)) break; } } if (!n && bad) throw Error(bad); return 'Sent ' + many(n, 'proof') + (bad ? ', ' + n0(L.length - n) + ' not: ' + bad : ''); }

    const gives = w => { const x = K.L(w.kind === 'BUILD' ? '' : w.gives ? up(w.gives).replace(/(\d) G$/, '$1 g') : '—', /ore$|g$/.test(w.gives) ? '' : 'hint'); x.classList.add('jb-gives'); return x; };
    function jobRow(t) {
      const w = info(t), hot = t.status === 'running', by = Array.isArray(t.by_secs) ? t.by_secs : null, work = num(t.work), tries = work && num(t.iterations) !== null ? t.iterations / work : 0;
      const shut = num(t.opens) && num(t.height) && t.opens > t.height + 1 ? (t.opens - t.height) * window.StructsUnits.blockSecs() : 0;
      const x = el('div', 'jb-row jb-run' + (pick === t.task_id ? ' wr-on' : '')), who = door('jb-who', KIND[w.kind][1] + ' for ' + w.name, w.go), ws = el('span', 'fr-words'), nm = K.L(up(w.name)), s = small(w.sub, 'hint'); nm.classList.add('el'); s.classList.add('el'); ws.append(nm, s); who.append(K.pp(faceOf(w.who), 32), ws);
      const bar = el('span', 'fr-bar jb-tries'), b = el('b'); b.style.width = clamp(tries, 0, 1) * 100 + '%'; bar.append(b); bar.title = work ? Math.round(tries * 100) + '% of the usual work done' : '';
      const say = paused() ? 'Stopped here' : !hot ? (shut > 1 ? 'Opens in ' + wait(shut) : 'Next') : !by || by[0] === null ? 'Starting' : tries > 1.5 ? 'A slow one, ' + wait(by[0]) + ' more' : 'Usually ' + wait(by[0]) + ' more';
      const stop = w.kind === 'RAID' ? button('WATCH', 'secondary', w.go) : at(button(T.busy === 'stop' + t.task_id ? 'STOPPING' : asking('stop' + t.task_id) ? 'YES, STOP' : 'STOP', asking('stop' + t.task_id) ? 'destructive' : 'secondary', () => act('stop' + t.task_id, 'YES, STOP', async () => { await S.stopProof(t.task_id, t.run_id); return 'Stopped'; }, paint, ['tasks'])), 'stop' + t.task_id);
      if (T.busy) K.disable(stop, true); stop.setAttribute('aria-label', stop.textContent + ' ' + KIND[w.kind][1].toLowerCase() + ' for ' + w.name);
      x.append(K.ic(KIND[w.kind][0], 'md', w.kind === 'RAID' ? 'accent-primary' : 'text-hint'), who, bar, face(say, hot && tries > 1.5 ? 'warning' : 'hint', 'fr-s jb-by'), gives(w), stop); return x;
    }
    function paintList() {
      const t = data.tasks.v, L = ((t && t.tasks) || []).filter(q => ['running', 'waiting', 'starting'].includes(q.status) && KIND[q.task_type]), K2 = keptRows(), hour = Date.now() - HOUR, bad = ((data.refused.v && data.refused.v.rows) || []).filter(r => num(r.ts_ms) > hour && r.outcome !== 'success').sort((a, b) => b.ts_ms - a.ts_ms);
      const k = JSON.stringify([data.tasks.at, data.kept.at, data.worth.at, data.refused.at, Live.state.roster.at, mem.open, mem.all, T, paused(), root.clientHeight]); if (k === sig.list) return; sig.list = k;
      const h = el('div', 'sui-screen-info fr-hd'), run = L.filter(q => q.status === 'running').length, kids = [h], held = K2.filter(q => q.state === 'held'), going = K2.length - held.length, body = el('div', 'jb-body');
      h.append(el('span', '', paused() ? (off() ? 'HASHING IS OFF' : 'PAUSED') : 'HASHING NOW'), K.sp(), el('span', '', !t ? (data.tasks.err ? 'NOT READ' : 'READING') : n0(run) + ' ON, ' + n0(L.length - run) + ' NEXT'));
      const gone = pick && t && !L.some(q => q.task_id === pick) && !K2.some(q => q.object === pick); if (gone) { const x = el('div', 'jb-none'); x.append(small('That proof is no longer here', 'hint')); body.append(x); }
      const order = ((data.engine.v && data.engine.v.first) || []).filter(q => KIND[q]), seq = order.concat(KINDS.filter(q => !order.includes(q)));
      for (const kd of seq) {
        const G = L.filter(q => q.task_type === kd).sort((a, b) => (b.status === 'running') - (a.status === 'running')); if (!G.length) continue;
        const on = G.filter(q => q.status === 'running').length, few = G.length <= 3 || kd === 'RAID', openG = few || mem.open === kd || G.some(q => q.task_id === pick);
        if (!few) {
          const g = door('jb-row jb-group', KIND[kd][2] + ', ' + n0(G.length), () => { mem.open = mem.open === kd ? null : kd; paint(); }), faces = el('span', 'jb-faces'); g.setAttribute('aria-expanded', String(openG));
          if (!openG) for (const q of G.slice(0, 12)) faces.append(K.pp(faceOf(info(q).who), 24));
          const w = el('span', 'fr-words jb-gw'); w.append(K.L(up(KIND[kd][2])), small(n0(on) + ' on, ' + n0(G.length - on) + ' next', 'hint')); g.append(K.ic(KIND[kd][0], 'md', 'accent-primary'), w, faces, figure(el('span', 'fr-n'), n0(G.length)), K.ic(openG ? 'chevron-up' : 'chevron-down', 'sm', 'text-hint')); body.append(g);
        }
        if (openG) for (const q of G.slice(0, 40)) body.append(jobRow(q));
      }
      if (t && !L.length) { const x = el('div', 'jb-none'), y = Live.day(); x.append(K.L(off() ? 'NOTHING IS HASHED WHILE IT IS OFF' : y && y.todo ? 'NOTHING IS HASHING' : 'NOTHING TO HASH', 'hint'), small(!y ? '' : y.todo === 0 ? 'Today is done, the next day starts at ' + hm(y.ends) : y.todo ? many(y.todo, 'step') + ' left today' : '', 'hint')); body.append(x); }
      if (data.tasks.err && !t) body.append(K.failed(Error(data.tasks.err), () => R.get('tasks', true)));
      const part = (title, n) => { const x = el('div', 'sui-screen-info fr-hd'); x.append(el('span', '', title), K.sp(), el('span', '', n)); body.append(x); return x; };
      if (K2.length) part('DONE, NOT SENT', [held.length ? n0(held.length) + ' HELD' : '', going ? n0(going) + ' SIGNING' : ''].filter(Boolean).join(', '));
      const show = mem.all ? held : held.slice(0, 6);
      for (const q of show) {
        const w = info(Object.assign({}, q, { task_type: q.kind })), [why, can] = whyHeld(q), x = el('div', 'jb-row jb-run' + (pick === q.object ? ' wr-on' : '')), who = door('jb-who', KIND[w.kind][1] + ' for ' + w.name, w.go), ws = el('span', 'fr-words'), nm = K.L(up(w.name)), s = lap() ? small(why + (num(q.deadline) ? ', until ' + hm(num(q.deadline) * 1000) : ''), can ? 'hint' : 'warning') : small(w.sub, 'hint'); nm.classList.add('el'); s.classList.add('el'); s.title = why; ws.append(nm, s); who.append(K.pp(faceOf(w.who), 32), ws);
        const y = Live.day(), end = num(q.deadline), key = 'drop' + q.object, sd = at(button(T.busy === 'send' + q.object ? 'SENDING' : 'SEND', 'secondary', () => act('send' + q.object, '', () => send([q]), paint, ['kept'])), 'send' + q.object), dr = at(button(asking(key) ? 'YES, LOSE IT' : 'DROP', asking(key) ? 'destructive' : 'secondary', () => act(key, 'YES, LOSE IT', async () => { await S.dropProof(q.object); return 'Dropped'; }, paint, ['kept', 'tasks'])), key);
        if (!can || T.busy) K.disable(sd, true); if (T.busy) K.disable(dr, true); sd.setAttribute('aria-label', 'Send for ' + w.name); dr.setAttribute('aria-label', (asking(key) ? 'Yes, drop' : 'Drop') + ' for ' + w.name);
        const wh = el('span', 'fr-words jb-why'); wh.append(small(why, can ? '' : 'warning')); if (end) wh.append(small('Good until ' + hm(end * 1000), y && end * 1000 - Date.now() < 2 * HOUR ? 'warning' : 'hint')); for (const z of wh.children) z.classList.add('el');
        x.append(K.ic(KIND[w.kind][0], 'md', 'text-hint'), who, wh, gives(w), sd, dr); body.append(x);
      }
      if (held.length > 6) { const x = door('jb-morej', mem.all ? 'Fewer' : 'All', () => { mem.all = !mem.all; paint(); }); x.append(K.L(mem.all ? 'FEWER' : 'ALL ' + n0(held.length), 'accent')); body.append(x); }
      if (bad.length) {
        part('REFUSED, LAST HOUR', n0(bad.length)); P.learn(bad.slice(0, 4).map(r => r.player_id).filter(id => /^1-\d+$/.test(String(id || '')) && !own(id)), () => { if (ctx.alive()) { sig.list = ''; paintList(); } });
        for (const r of bad.slice(0, 4)) { const kd = /Miner/.test(r.action) ? 'MINE' : /Refinery/.test(r.action) ? 'REFINE' : /Raid/.test(r.action) ? 'RAID' : 'BUILD', id = /^1-\d+$/.test(String(r.player_id || '')) ? r.player_id : null, x = el('div', 'jb-row jb-run'), ws = el('span', 'fr-words'), nm = K.L(up(id ? nameOf(id) : KIND[kd][1])), s = small(K.sentence ? String(r.translated || 'Refused').replace(/^./, q => q.toUpperCase()) : '', 'destructive'); nm.classList.add('el'); s.classList.add('el'); s.title = s.textContent; ws.append(nm, s); x.append(K.ic(KIND[kd][0], 'md', 'text-hint'), ws, small(K.ago(r.ts_ms).toLowerCase() + ' ago', 'hint')); body.append(x); }
      }
      kids.push(body);
      const able = sendable(), mine = able.filter(q => /^Order /.test(String(q.why || ''))).length, f = el('div', 'od-foot');
      /* An Order you hold is your own word: sending past it is asked once. */
      const all = at(button(T.busy === 'all' ? 'SENDING' : asking('all') ? T.asked.cost : 'SEND ' + (able.length > 1 ? 'ALL ' + n0(able.length) : 'IT'), 'primary', () => act('all', mine ? 'YES, SEND ' + n0(mine) + ' ON HOLD' : '', () => send(able), paint, ['kept'])), 'all'); if (T.busy) K.disable(all, true);
      const said = word(); if (able.length > 0 || said) { f.append(...[said].filter(Boolean), K.sp(), ...(able.length ? [all] : [])); kids.push(f); }
      swap(list, ...kids);
    }
    function paintSide() {
      const v = data.engine.v, c = (data.tasks.v || {}).counts || {}, used = num(c.running) || 0, most = v ? num(v.max_concurrent) : null, idle = paused(), y = Live.day(), k = JSON.stringify([v && [v.max_concurrent, v.paused, v.enabled, v.paused_since_ms], c, rate(), T, y && [y.todo, y.lose], Math.floor(Date.now() / 60000)]);
      if (k !== sig.eng) {
        sig.eng = k; const h = el('div', 'sui-screen-info fr-hd'); h.append(el('span', '', v && v.effective_engine === 'cpu' ? 'CPU' : 'GPU'), K.sp(), el('span', '', idle ? (off() ? 'OFF' : 'PAUSED') : most ? n0(used) + ' OF ' + n0(most) : ''));
        const b = el('div', 'jb-engb'), since = v && num(v.paused_since_ms);
        b.append(fig(el('span', 'cm-big' + (idle ? ' sui-text-warning' : '')), idle ? '0 MH/s' : speed(rate())), small(off() ? 'Hashing is off' : idle ? 'Paused' + (since ? ' for ' + K.ago(since).toLowerCase() : '') : y && y.todo !== null ? many(y.todo, 'step') + ' left today' : '', idle ? 'warning' : 'hint'));
        const s = el('div', 'jb-slots'); for (let i = 0; i < Math.min(64, most || 0); i++) s.append(el('i', i < used && !idle ? 'jb-lit' : '')); b.append(s);
        const p = off() ? turnOn(paint, ctx) : idle ? resume(paint, 'RESUME HASHING') : pause(paint);
        if (T.busy || !v) K.disable(p, true); p.classList.add('jb-wide'); const d = door('wr-door', 'Change who goes first', go('#cluster/gpu')); d.append(K.L('WHO GOES FIRST', 'accent')); b.append(p, d); swap(eng, h, b);
      }
      const o = data.solved.v, L = o && Array.isArray(o.pow_recent) ? o.pow_recent : [], last = data.ahead.v && data.ahead.v.last_hour, n = last ? Object.values(last).reduce((a, q) => a + (num(q && q.n) || 0), 0) : null, k2 = JSON.stringify([!!o, L.slice(0, 30).map(r => r.id), n, data.solved.err, Math.floor(Date.now() / 15000), Live.state.roster.at]);
      if (k2 === sig.solved) return; sig.solved = k2;
      const h = el('div', 'sui-screen-info fr-hd'), body = el('div', 'jb-body'); h.append(el('span', '', 'SOLVED'), K.sp(), el('span', '', n === null ? '' : n0(n) + ' IN AN HOUR'));
      for (const r of L.slice(0, 30)) { const kd = up(r.task_type || ''), id = r.owner_id, x = line(id, nameOf(id) || planetWord(r.planet_id) || r.object_id, (KIND[kd] || KIND.MINE)[1] + (r.struct_type ? ' ' + r.struct_type : '') + ', took ' + wait((num(r.duration_ms) || 0) / 1000), small(K.ago(r.ts_ms).toLowerCase() + ' ago', 'hint'), () => window.Shell.open(id || r.planet_id || r.object_id)); body.append(x); }
      P.learn(L.slice(0, 30).map(r => r.owner_id).filter(id => id && !own(id)), () => { if (ctx.alive()) { sig.solved = ''; paintSide(); } });
      if (!L.length) body.append(K.empty(!o ? (data.solved.err ? 'NOT READ' : 'READING') : 'NOTHING YET')); swap(solved, h, body);
    }
    function paint() { if (!ctx.alive()) return; paintList(); paintSide(); }
    R.follow(ctx, ['tasks', 'kept', 'worth', 'engine', 'ahead', 'solved', 'refused'], paint);
  }

  /* Addresses of the room before this one: each still lands on the screen that took its place. */
  const Cluster = window.ConsoleCluster, OWNS = { queue: 'running', finished: 'running', engine: 'gpu', cluster: 'gpu', grants: 'gpu', links: 'gpu', bounty: 'gpu', share: 'gpu' };
  function render(ctx) {
    T.asked = null; T.told = T.said = null;
    if (Cluster.has(ctx.rest)) return Cluster.render(ctx);
    if (ctx.sub === 'gpu') return gpu(ctx);
    if (ctx.sub === 'running') { const i = ctx.rest.findIndex(x => x === 'proof' || x === 'task'); return runningTab(ctx, i >= 0 ? ctx.rest[i + 1] || null : null); }
    return proofs(ctx);
  }
  window.ConsoleWork = { steps, verdict, wait };
  window.Shell.register('cluster', { title: 'Work', about: 'The day of proofs, the engine and what is on it', bare: (sub, rest) => !Cluster.has(rest), subs: [['proofs', 'PROOFS'], ['gpu', 'GPU'], ['running', 'RUNNING']], owns: part => OWNS[part] || null, render });
})();
