/* Structs Desktop — Armada: every replicant on one screen, and what each of them is under orders to do.
 *
 *   #armada/field[/by/<sector|role|doing|ore>]     one square a replicant; drag over them to pick
 *   #armada/orders                                  a group, and the Orders it is under          (rooms/orders.js)
 *   #armada/settings[/<order id>]                   one Order: its day, its settings, what next  (rooms/orders.js)
 *   #armada/behaviours[/<id>[/copy]|/more]          what a replicant builds and does             (rooms/behaviours.js)
 *   #armada/orders/<revisions|doctrine|guards|standdown>   pages kept as they were               (rooms/kept.js)
 *
 * What is picked is picked in the whole room: a group of the bar, the squares dragged over, or one replicant. This file
 * holds that, the readings the room's screens share, and Field.
 */
(function () {
  'use strict';
  const K = window.Kit, S = window.ConsoleServices, Live = window.ConsoleLive, Paint = window.ConsolePaint, F = window.ConsoleFrame;
  const { chunk, scr, panel, door, figure } = window.ConsoleParts;
  const el = K.el, C = Paint.colour, num = Live.pure.num, clamp = (v, a, b) => Math.min(b, Math.max(a, v)), { s: small, face, n0 } = F;
  const PLAYER = /^1-\d{1,9}$/;
  const U = () => window.StructsUnits, ore = v => (v === null || v === undefined ? '—' : U() ? U().fmtScale(v, 'ore') : n0(v));
  const low = t => { t = String(t || ''); return t ? t[0].toUpperCase() + t.slice(1).toLowerCase() : ''; };
  const err = e => String((e && e.message) || e || 'Unavailable');
  const many = (n, one, more) => n0(n) + ' ' + (n === 1 ? one : more || one + 's');
  /* 38 min, 8.1 h, 2.4 d */
  const wait = s => (s === null ? '—' : s <= 0 ? 'Now' : s < 90 ? Math.ceil(s) + ' s' : s < 5400 ? Math.round(s / 60) + ' min' : s < 172800 ? (s / 3600).toFixed(1) + ' h' : (s / 86400).toFixed(1) + ' d');

  /* ── What the room's screens share ─────────────────────────────────────────────────────────────────────────── */
  /* name → [read, how long an answer stands (ms)]. Read when a screen asks, never by itself. */
  const READS = {
    players: [() => S.orderPlayers(), 15000],
    pace: [() => S.orderPace(), 120000],
    hours: [() => S.orderHours(), 60000],
    profiles: [() => S.profiles(), 120000],
    config: [() => S.configBundle(), 60000],
    hulls: [async () => {
      const ids = (Live.rows() || []).map(r => r.player_id), v = ids.length ? await S.hulls(ids) : { owners: [] };
      /* The types come as places in a list of names. */
      if (Array.isArray(v.kinds)) for (const o of v.owners) if (Array.isArray(o.types)) o.types = Object.fromEntries(o.types.map(([i, n]) => [v.kinds[i], n]));
      return v;
    }, 90000],
  };
  const data = {}, flying = new Map(), told = new Set();
  for (const k of Object.keys(READS)) data[k] = { v: null, at: 0, err: null };
  function read(name, now) {
    const d = data[name];
    if (flying.has(name)) return flying.get(name);
    if (!now && d.at && Date.now() - d.at < READS[name][1]) return Promise.resolve();
    const p = Promise.resolve().then(READS[name][0]).then(v => { if (!v || typeof v !== 'object') throw Error('No answer.'); d.v = v; d.err = null; }, e => { d.err = err(e); })
      .then(() => { d.at = Date.now(); flying.delete(name); derived = {}; for (const f of [...told]) f(name); });
    flying.set(name, p);
    return p;
  }
  /* A screen's own watch: these readings now and again while it is open, and the shared state. */
  function follow(ctx, names, paint) {
    const f = () => { if (ctx.alive()) paint(); };
    told.add(f);
    const off = Live.watch(() => { derived = {}; if (names.includes('hulls') && !data.hulls.at && !document.hidden && Live.rows()) read('hulls'); f(); }), size = () => setTimeout(f, 0);
    const ask = () => { if (!document.hidden) for (const n of names) if (n !== 'hulls' || Live.rows()) read(n); };
    const beat = setInterval(ask, 5000);
    window.addEventListener('fr-size', size);
    ctx.cleanup(() => { told.delete(f); off(); clearInterval(beat); window.removeEventListener('fr-size', size); });
    ask(); f();
  }
  /* A reading that did not come, with the way to ask for it again. */
  function failed(name) { const x = el('div', 'ar-fail'), b = K.btn('TRY AGAIN', 'secondary', () => read(name, true)); b.classList.add('fr-btn'); x.append(K.failed(Error(data[name].err)), b); return x; }
  let derived = {};
  const memo = (k, f) => (k in derived ? derived[k] : (derived[k] = f()));

  /* Behaviours, by id: what a replicant that holds one does. */
  const docs = () => memo('docs', () => new Map(((data.profiles.v && data.profiles.v.profiles) || []).filter(p => p && p.id).map(p => [p.id, p])));
  const beh = r => Live.pure.behaviour(r), behName = id => { const p = docs().get(id); return p && p.label ? String(p.label).split(' — ')[0] : low(String(id === 'bait' ? 'decoy' : id || 'none').replace(/[-_]+/g, ' ')); };
  /* What a behaviour lets an Order do for a replicant. null: not read. */
  const RUNS = ['mine', 'refine'];
  const NEEDS = { sweep: 'sweeps_alpha', defend: 'auto_defends', raid: 'raids', patrol: 'raids' };
  function can(order, r) {
    /* Harvest runs the rig its behaviour builds, or one it has all the same. */
    if (order === 'harvest') return digs(r) !== false || RUNS.some(k => { const x = Live.pure.run(r, k); return !!x && x.word !== 'no_rig' && x.word !== 'not_wanted'; });
    if (!NEEDS[order]) return true;
    const p = docs().get(beh(r)), c = p && ((p.document && p.document.capabilities) || p.capabilities);
    return c && typeof c === 'object' ? c[NEEDS[order]] === true : null;
  }
  const refines = r => { const p = docs().get(beh(r)), c = p && ((p.document && p.document.capabilities) || p.capabilities); return c && typeof c === 'object' ? c.refines === true : null; };

  /* The Orders. `off` lists who sits each one out; an app that does not answer has everybody under the Order's own switch. */
  const PER = ['harvest', 'build', 'sweep', 'defend', 'response', 'raid', 'patrol', 'rebuild_losses'];
  const order = id => ((Live.state.orders.v && Live.state.orders.v.orders) || []).find(o => o && o.id === id) || null;
  const running = id => { const o = order(id); return o ? o.state !== 'holding' : null; };
  const offs = () => memo('offs', () => { const v = data.players.v, m = new Map(); for (const o of PER) m.set(o, new Set((v && v.off && v.off[o]) || [])); return m; });
  const listed = (id, r) => !(offs().get(id) && offs().get(id).has(r.player_id));
  const under = (id, r) => running(id) !== false && listed(id, r);
  const heldOne = r => !!(data.players.v && data.players.v.held && data.players.v.held[r.player_id] !== undefined);

  /* What a set of replicants comes to under the Orders `on(order, row)` gives them: Alpha a day, ore no one guards, how
     many would raid, and `broken`, the runs that end with the day because Harvest would not work them (one already held up ends anyway). The rules say what their rigs can make; what really landed in the last day says how much of it does. */
  const refining = () => { const c = data.config.v, h = c && c.loops && c.loops.harvest; return h ? h.refine !== false : true; };
  function landing() {
    return memo('landing', () => {
      const p = data.pace.v; if (!p || !p.landed || !num(p.hours)) return 1;
      let could = 0; for (const r of rows()) { const x = p.players && p.players[r.player_id]; if (x && under('harvest', r) && refines(r) !== false) could += Math.min(x[0], x[1]); }
      return could > 0 ? clamp((num(p.landed.refines) || 0) / p.hours / could, 0, 1) : 1;
    });
  }
  /* `caps`: as if they all held a behaviour that does this. `melt`: as if Harvest refined, or did not. */
  function effect(list, on, caps, melt) {
    const p = data.pace.v, out = { alpha: p ? 0 : null, broken: 0, open: 0, raiders: 0, raids: p ? 0 : null, builds: p ? 0 : null, rebuilds: p ? 0 : null }, k = p ? landing() : 0;
    const f = on || under, able = (o, r) => (caps ? caps[NEEDS[o]] === true : can(o, r)), melts = r => (caps ? caps.refines === true : refines(r));
    for (const r of list) {
      const x = p && p.players && p.players[r.player_id];
      if (x) {
        if (f('harvest', r) && refining() && melts(r) !== false) out.alpha += Math.min(x[0], x[1]) * 24 * k;
        out.raids += x[2] || 0; out.builds += x[3] || 0; out.rebuilds += x[4] || 0;
      }
      for (const q of RUNS) { const y = Live.pure.run(r, q); if (y && y.risk && !y.stuck && (!f('harvest', r) || (q === 'refine' && (!(melt === undefined ? refining() : melt) || melts(r) === false)))) out.broken++; }
      if (f('raid', r) && able('raid', r)) out.raiders++;
      if (!(f('defend', r) && able('defend', r) !== false)) out.open += num(r.ore) || 0;
    }
    return out;
  }
  const gpd = v => (v === null ? '—' : (v >= 99.95 || v === 0 ? n0(v) : v.toFixed(v >= 9.995 ? 1 : 2)) + ' g/day');

  /* ── What is picked ────────────────────────────────────────────────────────────────────────────────────────── */
  const rows = () => memo('rows', () => (Live.rows() || []).filter(r => r.role !== 'primary'));
  /* null: everyone. {ids, label, group?}: a group's own members are looked up again each time. */
  let pick = null;
  const picked = () => {
    if (!pick) return rows();
    if (pick.group) { const g = F.groups().find(x => x && x.id === pick.group); if (g) return g.rows; const st = F.state(pick.group); return rows().filter(r => (st ? st.test(r) : beh(r) === pick.group)); }
    return rows().filter(r => pick.ids.has(r.player_id));
  };
  /* A state nobody has read (an older app does not say who is dark): its group is not empty, it is unknown. */
  const unsure = id => { const st = id && F.state(id); return !!(st && st.known && rows().length && !st.known(rows())); };
  let quiet = false;
  function choose(p) {
    pick = p; derived.picked = undefined;
    if (!(p && p.group) && F.picked()) { quiet = true; F.drop(); quiet = false; }
    for (const f of [...told]) f('pick');
  }
  window.addEventListener('fr-pick', e => { if (quiet) return; const g = e.detail && F.picked(); pick = g ? { group: g.id, label: g.label } : null; for (const f of [...told]) f('pick'); });
  window.addEventListener('hashchange', () => { const at = location.hash.replace(/^#\/?/, '').split('/')[0]; if (at !== 'armada' && at !== 'spectator' && !(pick && pick.group && F.picked())) pick = null; });

  /* ── What one replicant is doing ───────────────────────────────────────────────────────────────────────────── */
  const DOING = [['raided', 'Raided'], ['away', 'Away'], ['late', 'Held up'], ['work', 'Under way'], ['todo', 'To do'], ['done', 'Done'], ['building', 'Building'], ['ready', 'Ready'], ['held', 'Held'], ['idle', 'Idle'], ['dark', 'Dark'], ['unread', 'Not read']];
  const fightsOf = () => memo('fights', () => { const m = new Map(); for (const f of Live.fights()) if (f.mine && !m.has(f.mine)) m.set(f.mine, f); return m; });
  const hullsOf = id => memo('hulls', () => new Map(((data.hulls.v && data.hulls.v.owners) || []).map(o => [o.owner, o]))).get(id) || null;
  /* A run under Harvest; null where the Order leaves it alone or there is no rig for it. */
  const runOf = (r, k) => { const x = Live.pure.run(r, k); return !x || !under('harvest', r) || (k === 'refine' && !refining()) || x.word === 'no_rig' || x.word === 'not_wanted' ? null : x; };
  const SHORT = { under_raid: 'Raided', no_power: 'No power', enough_ore: 'Full', blocked: 'Not ready' };
  const runsOf = r => RUNS.map(k => runOf(r, k)).filter(Boolean), stuck = r => runsOf(r).some(x => x.stuck);
  const stepWords = x => (!x ? '—' : x.unread ? 'Not read' : x.word === 'done' && !x.at ? 'Finished' : x.at || x.left || x.word === 'done' ? x.at + ' of ' + x.of : SHORT[x.word] || x.said), stepTone = x => (!x ? 'hint' : x.stuck ? 'warning' : x.word === 'done' ? 'accent' : x.left ? '' : 'hint');
  /* Whether its behaviour builds a rig at all: one that does not is not idle for want of it. */
  const digs = r => memo('digs/' + beh(r), () => { const p = docs().get(beh(r)), l = p && ((p.document && p.document.loadout) || p.loadout); return Array.isArray(l) ? l.some(x => x.type_name === 'Ore Extractor') : null; });
  function state(r) {
    const f = fightsOf().get(r.player_id), h = hullsOf(r.player_id);
    if (f && f.us) return ['raided', 'Under raid', 'destructive'];
    if (f) return ['away', { going: 'On the way', home: 'Coming home' }[f.state] || 'Raiding', 'primary'];
    if (r.err) return ['unread', 'Not read', 'warning'];
    if (r.dark === true) return ['dark', 'Dark', 'warning'];
    if (!r.planet_id) return ['idle', 'No planet', 'warning'];
    if (num(r.planet_ore) === 0 && !(num(r.ore) > 0)) return ['idle', 'Mined out', 'warning'];
    if (heldOne(r)) return ['held', 'Held', 'warning'];
    const m = runOf(r, 'mine'), n = runOf(r, 'refine'), has = [m, n].filter(Boolean), on = x => !!x && x.word === 'open';
    if (has.some(x => x.stuck)) return ['late', r.day.visited ? 'Held up by a raider' : has.find(x => x.stuck).said, 'warning'];
    if (on(m) || on(n)) return ['work', on(m) ? (on(n) ? 'Mine and refine' : 'Mining') : 'Refining', 'hint'];
    if (has.some(x => x.left)) return ['todo', 'To do today', 'hint'];
    if (has.some(x => x.unread)) return ['unread', 'Not read', 'hint'];
    if (has.some(x => x.word === 'done')) return ['done', 'Done today', 'accent'];
    if (has.length) return ['idle', has[0].said, ['no_power', 'blocked', 'under_raid'].includes(has[0].word) ? 'warning' : 'hint'];
    /* An app that does not send the day. */
    if (!r.day && under('harvest', r) && digs(r)) return ['unread', 'Not read', 'hint'];
    if (!under('harvest', r)) return ['held', 'Harvest off', 'warning'];
    if (h && num(h.building)) return ['building', 'Building', 'hint'];
    return digs(r) === false ? ['ready', can('raid', r) === true ? 'Ready to raid' : 'At home', 'hint'] : ['idle', 'No rig', 'warning'];
  }
  const stateOf = r => { const m = memo('states', () => new Map()); if (!m.has(r.player_id)) m.set(r.player_id, state(r)); return m.get(r.player_id); };
  const open = r => !(under('defend', r) && can('defend', r) !== false);

  /* ── Field ─────────────────────────────────────────────────────────────────────────────────────────────────── */
  const BY = [['sector', 'SECTOR'], ['role', 'ROLE'], ['doing', 'DOING'], ['ore', 'ORE']], LENS = [['work', 'WORK'], ['ore', 'ORE'], ['risk', 'RISK']];
  const SIZES = [[0, 0, 'No ore'], [1, 3, '1 to 3'], [4, 9, '4 to 9'], [10, 99, '10 to 99'], [100, Infinity, '100 up']];
  const mem = { by: 'sector', lens: 'work', sort: 'first', down: true, off: 0 };
  const big = r => { const d = stateOf(r)[0]; return d === 'raided' || d === 'away' || can('raid', r) === true || num(r.ore) > 99; };

  /* The groups across the canvas: [label, rows], biggest first where they have no order of their own. */
  function split(list, by) {
    const m = new Map(), put = (k, r) => { if (!m.has(k)) m.set(k, []); m.get(k).push(r); };
    if (by === 'sector') {
      for (const r of list) put(num(r.sector), r);
      return [...m].sort((a, b) => (a[0] ? 0 : 1) - (b[0] ? 0 : 1) || b[1].length - a[1].length).map(([k, v]) => [k ? String(k).padStart(3, '0') : k === 0 ? 'NO SECTOR' : 'NOT PLACED', v]);
    }
    if (by === 'role') { for (const r of list) put(beh(r), r); return [...m].sort((a, b) => b[1].length - a[1].length).map(([k, v]) => [K.up(behName(k)), v]); }
    if (by === 'doing') { for (const r of list) put(stateOf(r)[0], r); return DOING.filter(d => m.has(d[0])).map(d => [K.up(d[1]), m.get(d[0])]); }
    for (const r of list) put(SIZES.findIndex(q => (num(r.ore) || 0) >= q[0] && (num(r.ore) || 0) <= q[1]), r);
    return SIZES.map((q, i) => [K.up(q[2]), (m.get(i) || []).sort((a, b) => num(b.ore) - num(a.ore))]).filter(g => g[1].length).reverse();
  }
  /* Every replicant's square. The biggest square with which every group fits, in as many bands as the names need. Pure:
     groups [{label, n, big, rest}] (counts) → {P, heads: [{x, y, w}], at: [group][i] → [x, y, size]}. */
  const STEP = [32, 28, 24, 20, 16, 14, 12, 10, 9, 8, 7, 6, 5, 4, 3, 2], HEAD = 16, GAP = 12;
  function lay(groups, w, h) {
    const tries = [];
    for (const P of STEP) for (const bands of [1, 2, 3, 4]) tries.push([P, bands]);
    for (const [P, bands] of tries) {
      const tall = Math.floor((h - bands * (HEAD + 4)) / bands / P), half = Math.floor(tall / 2);
      if (tall < 2 && groups.some(g => g.big)) continue;
      if (tall < 1) continue;
      const k = groups.map(g => [half ? Math.ceil(g.big / half) * 2 : 0, Math.ceil(g.rest / tall)]), wide = groups.map((g, i) => Math.max((k[i][0] + k[i][1]) * P, (String(g.label).length + n0(g.n).length + 1) * 9));
      const lines = [[]]; let x = 0;
      groups.forEach((g, i) => { if (x && x + wide[i] > w) { lines.push([]); x = 0; } lines[lines.length - 1].push(i); x += wide[i] + GAP; });
      if (lines.length > bands || wide.some(q => q > w)) continue;
      const heads = [], at = [];
      lines.forEach((ids, b) => {
        const used = ids.reduce((q, i) => q + wide[i], 0), space = ids.length > 1 ? Math.min(40, Math.floor((w - used) / (ids.length - 1))) : 0, y0 = b * (tall * P + HEAD + 4) + HEAD; let gx = 0;
        for (const i of ids) {
          const g = groups[i], cb = k[i][0]; heads[i] = { x: gx, y: y0 - HEAD, w: (cb + k[i][1]) * P }; at[i] = [];
          for (let j = 0; j < g.big; j++) at[i].push([gx + Math.floor(j / half) * P * 2, y0 + (j % half) * P * 2, P * 2]);
          for (let j = 0; j < g.rest; j++) at[i].push([gx + (cb + Math.floor(j / tall)) * P, y0 + (j % tall) * P, P]);
          gx += wide[i] + space;
        }
      });
      return { P, heads, at };
    }
    return null;
  }

  const SPRITE = { rig: 'Ore Extractor', raid: 'Battleship' };
  function field(ctx) {
    const root = el('div', 'cm ar'), a = chunk('ar-mapc', true), b = chunk('ar-sidec');
    const top = scr('ar-field'), nav = el('div', 'wr-nav ar-nav'), box = el('div', 'ar-box'), cv = el('canvas', 'ar-cv'), heads = el('div', 'ar-heads'), tip = el('div', 'cm-tip'), note = el('div', 'cm-note'), leg = el('div', 'ar-leg');
    const table = scr('ar-table'), th = el('div', 'ar-tr ar-th'), body = el('div', 'ar-rows'), side = scr('ar-ins');
    cv.setAttribute('role', 'img'); tip.hidden = true; box.append(cv, heads, tip, note); top.append(nav, box, leg);
    body.setAttribute('role', 'listbox'); body.setAttribute('aria-label', 'Replicants'); body.tabIndex = 0; table.append(th, body);
    a.append(top, table); b.append(side); root.append(panel('ar-main', a, b)); ctx.host.append(root);
    let at = new Map(), over = null, drag = null, keys = {}, one = null;
    const set = () => (pick ? new Set(picked().map(r => r.player_id)) : null);

    /* ── The squares ── */
    function paintCell(x, r, q, full) {
      const [px, py, k] = q, g = k > 6 ? 1 : k > 3 ? 1 : 0, s = k - g, d = stateOf(r)[0], v = num(r.ore) || 0;
      const box = (c, line) => { if (line) { x.strokeStyle = C(c); x.lineWidth = 1; x.strokeRect(px + .5, py + .5, s - 1, s - 1); } else { x.fillStyle = C(c); x.fillRect(px, py, s, s); } };
      if (mem.lens === 'ore') {
        const i = SIZES.findIndex(z => v >= z[0] && v <= z[1]);
        if (!i) return box('border-subtle');
        const m = Math.max(1, Math.round(s * [0, .35, .55, .8, 1][i])), o = Math.floor((s - m) / 2); x.fillStyle = C(i === 4 ? 'text-body' : 'text-hint'); x.fillRect(px + o, py + o, m, m); return;
      }
      if (mem.lens === 'risk') return box(d === 'raided' ? 'accent-destructive' : open(r) && v > 9 ? 'text-warning' : open(r) && v > 0 ? 'accent-disabled' : 'border-subtle');
      if (d === 'raided') return box('accent-destructive');
      if (d === 'away') return box('accent-primary', s > 4);
      if (d === 'building') return box('accent-secondary');
      if (d === 'idle') return box('text-warning', s > 2);
      if (d === 'dark' || d === 'unread') { if (d === 'dark') return box('border', s > 2); const m = Math.max(1, Math.round(s * .3)), o = Math.floor((s - 1 - m) / 2); x.fillStyle = C('text-hint'); x.fillRect(px + o, py + o, m, m); return; }
      if (d === 'held') return box('border-subtle');
      if (d === 'ready') return box('accent-disabled');
      if (k > 12 && v > 99) { const im = Paint.image(window.StructsRef.art(SPRITE.rig).replace(/^\.\.\//, ''), draw); if (im) { box('border-subtle'); x.drawImage(im, 32, 32, 64, 64, px, py, s, s); return; } }
      /* What is still to do today stands out; what is done steps back. */
      if (d === 'late') return box('text-warning');
      x.globalAlpha = full * (d === 'done' ? .45 : 1); box({ work: 'accent-primary-active', done: 'accent-primary' }[d] || 'text-hint'); x.globalAlpha = full;
    }
    let layer = null;
    function squares(w, h) {
      const k = 2, c2 = document.createElement('canvas'); c2.width = w * k; c2.height = h * k;
      const x = c2.getContext('2d'); if (!x) return c2;
      x.setTransform(k, 0, 0, k, 0, 0);
      const on = set();
      for (const r of rows()) {
        const q = at.get(r.player_id); if (!q) continue;
        const full = !on || on.has(r.player_id) ? 1 : .22; x.globalAlpha = full;
        const raider = q[2] > 12 && mem.lens === 'work' && can('raid', r) && !['raided', 'dark', 'idle'].includes(stateOf(r)[0]);
        if (raider) { const im = Paint.image(window.StructsRef.art(SPRITE.raid).replace(/^\.\.\//, ''), draw); if (im) { if (stateOf(r)[0] === 'away') { x.strokeStyle = C('accent-primary'); x.strokeRect(q[0] + .5, q[1] + .5, q[2] - 2, q[2] - 2); } x.drawImage(im, 32, 32, 64, 64, q[0] + 1, q[1] + 1, q[2] - 3, q[2] - 3); continue; } }
        paintCell(x, r, q, full);
      }
      return c2;
    }
    const stage = Paint.stage(cv, (x, w, h) => {
      if (!layer) layer = squares(w, h);
      x.drawImage(layer, 0, 0, w, h);
      const ring = (q, c) => { x.strokeStyle = C(c); x.lineWidth = 1; x.strokeRect(q[0] - 1.5, q[1] - 1.5, q[2] + 2, q[2] + 2); };
      for (const [id, f] of fightsOf()) if (f.us && at.has(id)) ring(at.get(id), 'accent-destructive');
      if (one && at.has(one)) ring(at.get(one), 'text-body');
      if (over && at.has(over.player_id)) ring(at.get(over.player_id), 'accent-primary-active');
      if (drag && drag.on) { x.strokeStyle = C('accent-primary-active'); x.strokeRect(Math.min(drag.x, drag.X) + .5, Math.min(drag.y, drag.Y) + .5, Math.abs(drag.X - drag.x), Math.abs(drag.Y - drag.y)); }
    }, 2);
    function draw() { layer = null; stage.draw(); }
    const xy = e => { const q = cv.getBoundingClientRect(), k = q.width / (cv.clientWidth || 1) || 1; return [(e.clientX - q.left) / k, (e.clientY - q.top) / k]; };
    const hit = (x, y) => rows().find(r => { const q = at.get(r.player_id); return q && x >= q[0] && x < q[0] + q[2] && y >= q[1] && y < q[1] + q[2]; }) || null;
    cv.addEventListener('mousemove', e => {
      const [x, y] = xy(e);
      if (drag) { drag.X = x; drag.Y = y; if (!drag.on && Math.abs(x - drag.x) + Math.abs(y - drag.y) > 5) { drag.on = true; over = null; paintTip(); } if (drag.on) stage.draw(); return; }
      const r = hit(x, y); if (r === over) return;
      over = r; cv.style.cursor = r ? 'pointer' : 'crosshair'; paintTip(); stage.draw();
    });
    cv.addEventListener('mousedown', e => { if (e.button) return; const [x, y] = xy(e); drag = { x, y, X: x, Y: y, add: e.shiftKey, on: false }; e.preventDefault(); });
    const up = () => {
      const d = drag; drag = null; if (!d || !ctx.alive()) return;
      if (!d.on) { const r = hit(d.x, d.y); if (d.add && r) { const ids = new Set(pick ? picked().map(q => q.player_id) : []); if (!ids.delete(r.player_id)) ids.add(r.player_id); one = null; choose(ids.size ? { ids, label: 'Picked' } : null); } else single(r ? r.player_id : null, !r); return; }
      const l = Math.min(d.x, d.X), t = Math.min(d.y, d.Y), R = Math.max(d.x, d.X), B = Math.max(d.y, d.Y);
      const ids = rows().filter(r => { const q = at.get(r.player_id); return q && q[0] + q[2] > l && q[0] < R && q[1] + q[2] > t && q[1] < B; }).map(r => r.player_id);
      if (d.add && pick) ids.push(...picked().map(r => r.player_id));
      one = null; mem.off = 0; choose(ids.length ? { ids: new Set(ids), label: 'Picked' } : null);
    };
    window.addEventListener('mouseup', up);
    cv.addEventListener('mouseleave', () => { over = null; paintTip(); stage.draw(); });
    const esc = e => { if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('.sx-float') || (!one && !pick)) return; e.preventDefault(); if (one) single(null); else choose(null); };
    document.addEventListener('keydown', esc);
    ctx.cleanup(() => { window.removeEventListener('mouseup', up); document.removeEventListener('keydown', esc); stage.stop(); });
    function single(id, clear) { one = id && id !== one ? id : null; if (!id && clear && pick) return choose(null); paint(); }
    function paintTip() {
      const r = over; tip.hidden = !r; if (!r) return;
      const w = cv.clientWidth, h = cv.clientHeight, q = at.get(r.player_id), [, words, tone] = stateOf(r), t = el('span', 'fr-words'), n = [['mine', runOf(r, 'mine')], ['refine', runOf(r, 'refine')]].filter(z => z[1] && z[1].at !== null && (z[1].at || z[1].left)).map(([k, z]) => k + ' ' + z.at + ' of ' + z.of).join(', ');
      t.append(K.L(K.up(r.name)), face(K.places.name(r.planet_id) || r.planet_name || 'No planet', 'hint'), face(words, tone), face(ore(num(r.ore)) + ' ore' + (n ? ', ' + n : ''), 'hint'));
      for (const x of t.children) x.classList.add('el');
      tip.replaceChildren(K.pp(r.pfp_attrs, 48), t); tip.style.left = clamp(q[0] + q[2] + 8, 0, Math.max(0, w - 200)) + 'px'; tip.style.top = clamp(q[1], 0, Math.max(0, h - 64)) + 'px';
      if (q[0] + q[2] + 208 > w) tip.style.left = Math.max(0, q[0] - 204) + 'px';
    }

    function paintNav() {
      const key = mem.by + mem.lens; if (key === keys.nav) return; keys.nav = key;
      const tabs = (word, list, k) => [small(word, 'hint'), ...list.map(([id, t]) => { const x = door('wr-f' + (mem[k] === id ? ' wr-on' : ''), word + ' ' + low(t), () => { mem[k] = id; keys.lay = ''; keys.leg = ''; if (k === 'by') { try { history.replaceState(history.state, '', '#armada/field/by/' + id); } catch (e) { /* it stays */ } } paint(); }); x.setAttribute('aria-pressed', String(mem[k] === id)); x.append(K.L(t)); return x; })];
      nav.replaceChildren(...tabs('Show by', BY, 'by'), K.sp(), ...tabs('Colour by', LENS, 'lens'));
    }
    function paintField() {
      const w = cv.clientWidth || 780, h = cv.clientHeight || 300, list = rows();
      const g = split(list, mem.by).map(([full, L]) => { const label = full.length > 22 ? full.slice(0, 21).trim() + '…' : full; const B = mem.by === 'ore' ? [] : L.filter(big).sort((p, q) => (stateOf(q)[0] === 'raided') - (stateOf(p)[0] === 'raided') || (num(q.ore) || 0) - (num(p.ore) || 0)); const is = new Set(B); return { label, n: L.length, B, Z: B.length ? L.filter(r => !is.has(r)) : L }; });
      /* The figure over the dark ones is everybody in the dark, one drawn among the raided too: the legend's figure. */
      const whole = x => (mem.by === 'doing' && x.label === 'DARK' ? list.filter(r => r.dark === true && !r.err) : x.B.concat(x.Z));
      const L = lay(g.map(x => ({ label: x.label, n: x.n, big: x.B.length, rest: x.Z.length })), w, h), key = JSON.stringify([w, h, g.map(x => [x.label, x.n]), L && L.P]);
      at = new Map(); if (L) { g.forEach((x, i) => x.B.concat(x.Z).forEach((r, j) => at.set(r.player_id, L.at[i][j]))); }
      if (key !== keys.lay) {
        keys.lay = key;
        heads.replaceChildren(...(L ? g.map((x, i) => { const y = door('ar-head', x.label + ', ' + many(whole(x).length, 'replicant'), () => { one = null; mem.off = 0; choose({ ids: new Set(whole(x).map(r => r.player_id)), label: low(x.label) }); }); y.append(K.L(x.label), small(n0(whole(x).length), 'hint')); y.style.left = L.heads[i].x + 'px'; y.style.top = L.heads[i].y + 'px'; return y; }) : []));
      }
      const st = Live.state.roster, words = !Live.rows() ? (st.err ? 'THE ROSTER DID NOT ANSWER' : 'READING THE ROSTER') : !list.length ? 'NO REPLICANTS YET' : '';
      const nk = words + (st.err || '') + Live.stale('roster');
      if (nk !== keys.note) {
        keys.note = nk;
        note.replaceChildren(...(words ? [K.L(words, st.err && !st.v ? 'warning' : 'hint')] : []), ...(words && st.err ? [face(st.err, 'hint'), K.btn('TRY AGAIN', 'secondary', () => Live.poke('roster'))] : []), ...(Live.rows() && !list.length ? [K.btn('MAKE ONE', 'primary', '#armada/behaviours/more')] : []),
          );
        note.hidden = !note.childNodes.length;
      }
      cv.setAttribute('aria-label', many(list.length, 'replicant') + ' by ' + mem.by + ': ' + g.map(x => x.label + ' ' + x.n).join(', '));
      draw();
    }
    const LEG = {
      /* Dark counts everyone in the dark, one under raid among them: the number the rest of the Console says. */
      work: DOING.map(([id, t]) => [t, r => (id === 'dark' ? r.dark === true && !r.err : stateOf(r)[0] === id), id]),
      ore: SIZES.map((z, i) => [z[2], r => (num(r.ore) || 0) >= z[0] && (num(r.ore) || 0) <= z[1], 'o' + i]),
      risk: [['Raided now', r => stateOf(r)[0] === 'raided', 'raided'], ['10 ore or more, unguarded', r => stateOf(r)[0] !== 'raided' && open(r) && num(r.ore) > 9, 'risk'], ['Less, unguarded', r => stateOf(r)[0] !== 'raided' && open(r) && num(r.ore) > 0 && num(r.ore) <= 9, 'some'], ['Guarded or empty', r => stateOf(r)[0] !== 'raided' && (!open(r) || !(num(r.ore) > 0)), 'held']],
    };
    function paintLeg() {
      const list = LEG[mem.lens].map(([t, f, c]) => [t, rows().filter(f), c]).filter(x => x[1].length), blind = mem.lens === 'work' && unsure(':dark'), st = Live.state.roster, old = Live.rows() && Live.stale('roster') ? 'Read ' + K.ago(num(st.v.refreshed_at_ms) || st.at).toLowerCase() + ' ago' : '', key = mem.lens + blind + old + JSON.stringify(list.map(x => [x[0], x[1].length])) + (pick && pick.label);
      if (key === keys.leg) return; keys.leg = key;
      leg.replaceChildren(...list.map(([t, L, c]) => { const x = door('ar-lg' + (pick && pick.label === t ? ' wr-on' : ''), 'Pick ' + many(L.length, 'replicant') + ', ' + t, () => { one = null; mem.off = 0; choose(pick && pick.label === t ? null : { ids: new Set(L.map(r => r.player_id)), label: t }); }); x.append(el('i', 'ar-sw ar-' + c), small(t, 'hint'), small(n0(L.length))); return x; }));
      if (blind) { const x = el('span', 'ar-lg'); x.append(el('i', 'ar-sw ar-dark'), small('Dark', 'hint'), small('—')); leg.append(x); }
      if (old) leg.append(K.sp(), small(old, 'warning'));
    }

    /* ── The table ── */
    const COLS = [['name', 'Name'], ['planet', 'Planet'], ['sector', 'Sector'], ['doing', 'Doing'], ['mine', 'Mine'], ['refine', 'Refine'], ['ore', 'Ore'], ['fleet', 'Fleet']];
    const far = v => (v === null ? Infinity : v), planetOf = r => K.places.name(r.planet_id) || r.planet_name || r.planet_id || '';
    /* Held up first, then to do with most to lose, then done. */
    const turn = x => (!x ? 99 : (x.stuck ? 0 : x.left ? 20 : x.word === 'done' ? 40 : 60) - (x.at || 0));
    const RANK = { name: r => r.name, planet: r => planetOf(r) || '~', sector: r => far(num(r.sector)), doing: r => DOING.findIndex(d => d[0] === stateOf(r)[0]), mine: r => turn(runOf(r, 'mine')), refine: r => turn(runOf(r, 'refine')), ore: r => -(num(r.ore) || 0), fleet: r => -((hullsOf(r.player_id) || {}).structs || 0) };
    /* As it opens: what wants a hand first, then who holds the most. */
    const URGENT = ['raided', 'late', 'dark', 'idle', 'unread', 'held'], rank = r => { const i = URGENT.indexOf(stateOf(r)[0]); return i < 0 ? 9 : i; };
    const fits = () => Math.max(2, Math.floor((body.clientHeight || 140) / 18));
    function sorted() {
      const L = picked().slice(), f = RANK[mem.sort], d = mem.down ? 1 : -1;
      const cmp = (a, b) => (typeof a === 'string' ? a.localeCompare(b, 'en', { numeric: true }) : a === b ? 0 : a < b ? -1 : 1);
      return f ? L.map(r => [f(r), r]).sort((a, b) => d * cmp(a[0], b[0]) || (num(b[1].ore) || 0) - (num(a[1].ore) || 0)).map(x => x[1]) : L.sort((p, q) => rank(p) - rank(q) || (num(q.ore) || 0) - (num(p.ore) || 0) || (p.player_id < q.player_id ? -1 : 1));
    }
    function fleetOf(r) {
      const h = hullsOf(r.player_id), x = el('span', 'ar-fl');
      if (!h) { x.append(small(data.hulls.v ? '—' : '', 'hint')); return x; }
      if (!h.types) { x.append(small(many(h.structs - (num(h.destroyed) || 0), 'struct'), 'hint')); return x; }
      const list = Object.entries(h.types).flatMap(([t, n]) => Array.from({ length: n }, () => t)).filter(t => !/Extractor|Refinery|Generator|Bunker|Cannon|Jamming|Shield/.test(t)).sort((p, q) => (q === 'Command Ship') - (p === 'Command Ship'));
      if (!h.types['Command Ship'] && list.length) x.append(small('No Command Ship', 'warning'));
      for (const t of list.slice(0, 7)) x.append(ship(t, 18));
      x.title = Object.entries(h.types).map(([t, n]) => n + ' ' + t).join(', ');
      return x;
    }
    function paintTable() {
      const k0 = mem.sort + mem.down;
      if (keys.th !== k0) { keys.th = k0; th.replaceChildren(...COLS.map(([id, t]) => { const x = door('ar-c-' + id + (mem.sort === id ? ' wr-on' : ''), 'Sort by ' + t.toLowerCase(), () => { if (mem.sort === id) { if (mem.down) mem.down = false; else { mem.sort = 'first'; mem.down = true; } } else { mem.sort = id; mem.down = true; } mem.off = 0; paintTable(); }); x.append(small(t, mem.sort === id ? '' : 'hint')); return x; })); }
      const L = sorted(), n = fits(); mem.off = clamp(mem.off, 0, Math.max(0, L.length - n));
      const view = L.slice(mem.off, mem.off + n);
      const ask = view.map(r => r.planet_id).filter(id => id && !K.places.known(id)); if (ask.length) K.places.need(ask).then(() => { if (ctx.alive() && ask.some(id => K.places.name(id))) paint(); });
      const key = JSON.stringify([view.map(r => { const h = hullsOf(r.player_id); return [r.player_id, r.name, stateOf(r)[1], stuck(r), stepWords(runOf(r, 'mine')), stepWords(runOf(r, 'refine')), r.ore, planetOf(r), h && h.structs]; }), one, mem.off, L.length]);
      if (key === keys.rows) return; keys.rows = key;
      let pos = th.querySelector('.ar-pos'); if (!pos) { pos = small('', 'hint'); pos.classList.add('ar-pos'); th.lastChild.append(pos); } pos.textContent = L.length > n ? n0(mem.off + 1) + ' to ' + n0(mem.off + view.length) + (document.documentElement.dataset.frame === 'lap' ? '' : ' of ' + n0(L.length)) : '';
      const had = body.contains(document.activeElement);
      body.replaceChildren(...view.map(r => {
        const [, words, tone] = stateOf(r), on = r.player_id === one, x = door('ar-tr' + (on ? ' wr-on' : ''), r.name + ', ' + words + ', ' + ore(num(r.ore)) + ' ore', () => single(r.player_id));
        x.setAttribute('role', 'option'); x.setAttribute('aria-selected', String(on)); x.dataset.id = r.player_id;
        const cell = (id, y) => { y.classList.add('el', 'ar-c-' + id); return y; };
        const step = (id, x1) => { const y = cell(id, small(stepWords(x1), stepTone(x1))); if (x1) y.title = x1.said; return y; };
        const nm = cell('name', K.L(K.up(r.name))); nm.title = r.name;
        x.append(nm, cell('planet', face(planetOf(r) || 'None', planetOf(r) ? '' : 'hint')), cell('sector', small(num(r.sector) ? String(r.sector).padStart(3, '0') : '—', 'hint')), cell('doing', face(words, tone)), step('mine', runOf(r, 'mine')), step('refine', runOf(r, 'refine')), cell('ore', K.L(ore(num(r.ore)))), cell('fleet', fleetOf(r)));
        x.addEventListener('dblclick', () => window.Shell.open(r.player_id));
        return x;
      }));
      if (had) { const x = body.querySelector('.wr-on'); (x || body).focus({ preventScroll: true }); }
    }
    body.addEventListener('wheel', e => { if (Math.abs(e.deltaY) < 3) return; e.preventDefault(); mem.off += Math.sign(e.deltaY) * 3; paintTable(); }, { passive: false });
    body.addEventListener('keydown', e => {
      const L = sorted(), n = fits(), d = { ArrowDown: 1, ArrowUp: -1, PageDown: n, PageUp: -n }[e.key];
      if (e.key === 'Enter' && one) { e.preventDefault(); return void window.Shell.open(one); }
      if (!d || !L.length) return; e.preventDefault(); e.stopPropagation();
      const i = clamp(L.findIndex(r => r.player_id === one) + d, 0, L.length - 1); one = L[i].player_id; if (i < mem.off) mem.off = i; if (i >= mem.off + n) mem.off = i - n + 1; paint();
    });

    /* ── What is picked, added up ── */
    function paintSide() {
      if (!Live.rows()) {
        const bad = !!Live.state.roster.err, k = 'none' + bad; if (k === keys.side) return; keys.side = k;
        const x = el('div', 'ar-id'), w = el('span', 'fr-words'); w.append(el('span', 'cm-big', '—'), face(bad ? 'Not read' : 'Reading', 'hint')); x.append(w); side.replaceChildren(x); return;
      }
      const r = one && rows().find(x => x.player_id === one), L = r ? [r] : picked(), e = effect(L), c = new Map(DOING.map(d => [d[0], 0]));
      let held = 0, power = 0, hurt = 0, total = 0, risk = 0, readable = 0; const types = new Map();
      for (const x of L) {
        const d = stateOf(x)[0], h = hullsOf(x.player_id); c.set(d, c.get(d) + 1);
        held += num(x.ore) || 0; power += (num(x.load) || 0) + (num(x.structs_load) || 0); if (open(x)) risk += num(x.ore) || 0;
        if (h) { readable++; total += h.structs - (num(h.destroyed) || 0); if (num(h.damaged)) hurt++; for (const [t, n] of Object.entries(h.types || {})) types.set(t, (types.get(t) || 0) + n); }
      }
      const has = t => x => { const h = hullsOf(x.player_id); return h && h.types && !h.types[t]; };
      const dry = L.filter(x => stateOf(x)[1] === 'Mined out'), dark = L.filter(x => x.dark === true && !x.err), wreck = L.filter(has('Command Ship')), none = L.filter(x => refines(x) === true && digs(x) !== false && x.planet_id && has('Ore Refinery')(x)), lost = L.filter(x => x.err), late = L.filter(stuck), lateRuns = late.reduce((n, x) => n + runsOf(x).filter(z => z.stuck).length, 0);
      const show = (t, list) => () => { one = null; mem.off = 0; choose({ ids: new Set(list.map(x => x.player_id)), label: t }); };
      const only = pick && pick.label, page = r && (() => window.Shell.open(r.player_id));
      const fix = [[late, lateRuns === 1 ? 'Run held up' : 'Runs held up', r ? 'OPEN' : 'SHOW', page || show('Runs held up', late), lateRuns], [dark, 'Dark', 'GET POWER', () => window.Shell.go('#energy/capacity')], [wreck, 'No Command Ship', r ? 'OPEN' : 'SHOW', page || show('No Command Ship', wreck)], [dry, 'Mined out', r ? 'EXPLORE' : 'SHOW', r ? () => window.ArmadaRaid.explore(ctx, r.player_id) : show('Mined out', dry)], [none, 'No refinery', r ? 'OPEN' : 'SHOW', page || show('No refinery', none)], [lost, 'Not read', 'READ AGAIN', () => Live.poke('roster')]]
        .filter(x => x[0].length && !(!r && only === x[1])).slice(0, { full: 4, mid: 2 }[document.documentElement.dataset.tall] || 1);
      const ord = PER.map(id => { const k = L.filter(x => under(id, x) && can(id, x) !== false).length; return [id, k === L.length && k ? '' : k ? 'hint' : 'off']; });
      const cells = [['Ore held', ore(held), ''], ['Alpha a day', gpd(e.alpha).replace('/day', ''), ''], ['Power used', F.kw(power), ''], ['Ore unguarded', ore(risk), risk && held && risk > held / 2 ? 'warning' : '', () => show('Unguarded', L.filter(x => open(x) && num(x.ore) > 0))()], ['Steps left today', L.some(x => x.day) ? n0(L.reduce((n, x) => n + runsOf(x).filter(q => q.left).length, 0)) : '—', ''], ['Damaged', readable ? n0(hurt) : '—', hurt ? 'warning' : '', hurt && !r ? () => show('Damaged', L.filter(x => num((hullsOf(x.player_id) || {}).damaged)))() : null]];
      const key = JSON.stringify([r && [r.name, r.planet_id, r.pfp_attrs, stateOf(r)[1]], pick && pick.label, L.length, [...c], cells.map(x => x.slice(0, 3)), fix.map(x => [x[4] || x[0].length, x[1], x[2]]), ord, [...types], total]);
      if (key === keys.side) return; keys.side = key;
      const kids = [], bigFig = (v, t) => { const x = figure(el('span', 'fr-n' + (t ? ' sui-text-' + t : '')), v); return x; };
      const id = el('div', 'ar-id'), words = el('span', 'fr-words'), n1 = el('span', (r ? 'cm-mid' : 'cm-big') + ' el', r ? K.up(r.name) : unsure(pick && pick.group) ? '—' : n0(L.length)); n1.title = r ? r.name : '';
      words.append(n1, face(r ? (planetOf(r) || 'No planet') + ', ' + behName(beh(r)) : pick ? pick.label : L.length === 1 ? 'Replicant' : 'Replicants', 'hint')); words.lastChild.classList.add('el');
      if (r) id.append(K.pp(r.pfp_attrs, 48)); id.append(words);
      if (pick && !r) { const x = door('wr-door', 'Pick everyone', () => choose(null)); x.append(K.L('ALL', 'accent')); id.append(x); }
      kids.push(id);
      if (!r) { const bar = el('div', 'ar-mix'); for (const [k, v] of c) if (v) { const x = el('i', 'ar-' + k); x.style.flexGrow = v; bar.append(x); } kids.push(bar); }
      const grid = el('div', 'ar-figs'); for (const [k, v, t, act] of cells) { const x = act && !r ? door('ar-fig', k + ', ' + v, act) : el('span', 'ar-fig'); x.append(bigFig(v, t), small(k, 'hint')); grid.append(x); } kids.push(grid);
      if (types.size) { const f = el('div', 'ar-types'); for (const [t, n] of [...types].sort((p, q) => q[1] - p[1]).slice(0, document.documentElement.dataset.tall === 'full' ? 12 : 8)) { const x = el('span', 'ar-type'); x.title = t; x.append(ship(t, 28), small(n > 9999 ? (n / 1000).toFixed(0) + 'K' : n0(n), 'hint')); f.append(x); } kids.push(small(many(total, 'struct'), 'hint'), f); }
      else if (readable) kids.push(small(many(total, 'struct'), 'hint'));
      kids.push(K.sp());
      for (const [list, t, verb, act, n] of fix) { const x = el('div', 'ar-fix'), b = K.btn(verb, 'secondary', act); b.classList.add('fr-btn'); b.setAttribute('aria-label', verb + ', ' + t); x.append(...(r ? [] : [K.L(n0(n || list.length))]), face(t, 'hint'), K.sp(), b); kids.push(x); }
      const o = door('ar-ords', 'Orders', () => window.Shell.go('#armada/orders')), line = el('span', 'ar-ics'); for (const [oid, t] of ord) { const i = K.ic(ICON[oid], 'sm', t === 'hint' ? 'hint' : ''); if (t === 'off') i.classList.add('ar-none'); i.title = NAME[oid]; line.append(i); } o.append(small(r ? 'Its Orders' : 'Orders', 'hint'), line);
      if (r) o.addEventListener('click', () => { pick = { ids: new Set([r.player_id]), label: r.name }; }, true);
      kids.push(o);
      const acts = el('div', 'ar-acts'), act = (t, tone, f) => { const x = K.btn(t, tone, f); x.classList.add('fr-btn'); acts.append(x); };
      if (r) { act('OPEN', 'primary', page); if (r.planet_id) act('MAP', 'secondary', () => window.Shell.map(r.planet_id)); }
      if (L.length) act('BEHAVIOUR', 'secondary', () => { pick = pick || !r ? pick : null; if (r) pick = { ids: new Set([r.player_id]), label: r.name }; window.Shell.go('#armada/behaviours'); });
      kids.push(acts);
      side.replaceChildren(...kids);
    }
    function paint() {
      if (!ctx.alive()) return;
      derived.states = undefined; delete derived.states;
      if (one && !rows().some(r => r.player_id === one)) one = null;
      paintNav(); paintField(); paintLeg(); paintTable(); paintSide();
    }
    const beat = setInterval(() => { if (!document.hidden && ctx.alive()) { delete derived.states; paintTable(); } }, 15000);
    ctx.cleanup(() => clearInterval(beat));
    follow(ctx, ['players', 'profiles', 'hulls', 'pace', 'config'], paint);
  }

  /* ── The ten Orders by icon and by name, and a struct's picture ── */
  const ICON = { harvest: 'mine', build: 'deploy', infuse: 'refine', sweep: 'outgoing', replicate: 'member', defend: 'defend', response: 'counter', raid: 'raid', patrol: 'range', rebuild_losses: 'wreckage', cluster_work: 'computer', cluster_sign: 'edit', delegation: 'key', damage_control: 'settings' };
  const NAME = { harvest: 'Harvest', build: 'Build', infuse: 'Infuse', sweep: 'Sweep', replicate: 'Replicate', defend: 'Defend', response: 'Response', raid: 'Raid', patrol: 'Patrol', rebuild_losses: 'Rebuild losses', cluster_work: 'Contribute', cluster_sign: 'Co-sign', delegation: 'Delegation', damage_control: 'Damage control' };
  function ship(type, size) {
    const src = window.StructsRef.art(type), x = el('span', 'ar-ship'); x.style.width = x.style.height = size + 'px';
    if (src) { const i = el('img'); i.src = src.startsWith('../') ? src : '../' + src; i.alt = ''; i.loading = 'lazy'; x.append(i); }
    return x;
  }

  /* ── The room ──────────────────────────────────────────────────────────────────────────────────────────────── */
  const SUBS = [['field', 'FIELD'], ['orders', 'ORDERS'], ['settings', 'SETTINGS'], ['behaviours', 'BEHAVIOURS']];
  /* Addresses of the room before this one: each still lands on the screen that took its place. */
  const OWNS = { roster: 'field', station: 'field', trace: 'field', production: 'field', appearance: 'field', replicate: 'behaviours', replication: 'behaviours', behaviour: 'behaviours', raid: 'settings', sweep: 'settings' };
  const keptAt = (sub, rest) => (sub === 'orders' && window.ConsoleArmada && window.ConsoleArmada.PAGES[rest[0]]) || null;
  function render(ctx) {
    let rest = ctx.rest.slice(), was = '';
    /* Under Orders and Settings the word is an Order's own name (replicate), not an old address. */
    if (OWNS[rest[0]] && !(['orders', 'settings'].includes(ctx.sub) && NAME[rest[0]])) { was = rest[0]; rest = rest.slice(1); }
    const kept = keptAt(ctx.sub, rest);
    if (kept) return kept(ctx, rest.slice(1));
    const to = hash => { try { history.replaceState(history.state, '', hash); } catch (e) { return; } setTimeout(ctx.refresh, 0); };
    if (ctx.sub === 'orders') {
      if (NAME[rest[0]]) return to('#armada/settings/' + rest[0]);
      return A.orders(ctx);
    }
    if (ctx.sub === 'settings') return A.settings(ctx, NAME[rest[0]] ? rest[0] : null);
    if (ctx.sub === 'behaviours') return A.behaviours(ctx, ['replicate', 'replication'].includes(was) ? ['more'] : rest);
    /* A replicant's old screen is its page. */
    const id = rest.find(x => PLAYER.test(x));
    if (rest[0] === 'retune' && id) { pick = { ids: new Set([id]), label: 'Picked' }; } else if (id && !(rest[1] && rest[1] !== id)) { try { history.replaceState(history.state, '', '#armada/field'); } catch (e) { /* it stays */ } ctx.host.append(K.loading('OPENING')); setTimeout(() => window.Shell.open(id, 'orders', { replace: true }), 0); return; }
    const by = rest[0] === 'by' ? rest[1] : id && rest[1] ? rest[1] : null;
    if (by && BY.some(b => b[0] === by)) mem.by = by;
    else if (by) { const st = F.state(':' + by); pick = { group: st ? ':' + by : by, label: st ? st.label : behName(by) }; }
    field(ctx);
  }
  const A = window.ConsoleArmadaRoom = {
    data, read, failed, follow, memo, rows, picked, choose, unsure, pick: () => pick, under, listed, can, refines, running, order, effect, gpd, stuck, beh, behName, docs, digs, heldOne, stateOf, open, landing,
    PER, ICON, NAME, ship, wait, many, ore, low, err, orders: null, settings: null, behaviours: null, pure: { lay, split },
  };
  window.Shell.register('armada', { title: 'Armada', about: 'Every replicant, the Orders they are under and what they build', bare: (sub, rest) => !keptAt(sub, rest), subs: SUBS, owns: part => OWNS[part] || null, render });
})();
