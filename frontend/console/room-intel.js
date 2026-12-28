/* Structs Desktop — Intel: game stats and history.
 *
 * Routes (the root is `lab`, the rail calls it INTEL):
 *   #lab/stats[/galaxy|economy|engine|best]     game stats (mcp_game_stats_snapshot)
 *   #lab/stats/contest                          Sector Blitz, only while a contest runs
 *   #lab/history[/me|armada|guild]              what happened                    (also #lab/operations/…)
 *   #lab/history/hour                           what changed in the last hour
 *   #lab/history/acts                           every signed act and its result
 *   #lab/history/raid[/<planet>]                after action: one raid
 *   (an object's page opens over any of these: #lab/history/@1-88 — shell.js; the old #lab/dossier… is rewritten there)
 *   #lab/grass, #lab/charts, #lab/sound, …      → System (rooms/signals.js, rooms/settings.js)
 *
 * Absent is not zero: a reading the backend did not send is drawn as —.
 */
(function () {
  'use strict';
  const K = window.Kit, Shell = window.Shell, S = window.ConsoleServices;
  const OBJ = /^\d{1,2}-\d{1,9}$/, PLAYER = /^1-\d{1,9}$/, PLANET = /^2-\d{1,9}$/;
  const KIND = { 0: 'GUILD', 1: 'PLAYER', 2: 'PLANET', 3: 'REACTOR', 4: 'SUBSTATION', 5: 'STRUCT', 6: 'ALLOCATION', 7: 'INFUSION', 9: 'FLEET', 10: 'PROVIDER', 11: 'AGREEMENT' };
  const ui = { best: 'alpha', hist: 'all', issues: false, hulls: 'combat', hullPage: 0, award: '', hull: '' };

  /* ── Small pieces ────────────────────────────────────────────────────── */
  const fin = v => v != null && v !== '' && typeof v !== 'boolean' && Number.isFinite(Number(v));
  const int = v => (fin(v) ? Math.round(Number(v)).toLocaleString('en-US') : '—');
  const big = v => (fin(v) ? K.num(v) : '—');
  const short = v => (fin(v) && Math.abs(Number(v)) >= 10000 && Math.abs(Number(v)) < 1e5 ? (Number(v) / 1e3).toFixed(1) + 'K' : big(v));
  /* An Alpha amount that arrives in μAlpha: in grams (K.grams), or — when there is no reading. */
  const alpha = (u, t) => (fin(u) ? K.grams(u, t) : '—');
  /* A tile whose large figure is Alpha (v in Alpha = grams): the display number, then its unit in small type. */
  function alphaStat(label, v, sub, t) {
    const g = fin(v) ? K.alpha(v) : null, unit = g && g.querySelector('.sx-g');
    const b = K.stat(label, unit ? g.firstChild.nodeValue : '—', sub, t);
    if (unit) { b.children[1].append(unit); b.children[1].setAttribute('aria-label', g.getAttribute('aria-label')); }
    return b;
  }
  /* A power reading (milliwatts) as a short number and its unit, for a tile that shows the unit under the number.
     The ladder is the app's one copy (units.js). */
  function power(mw) {
    if (!fin(mw)) return ['—', ''];
    const m = /^(-?[\d.,]+)\s*(\D*)$/.exec(String(window.StructsUnits.fmtWatts(Number(mw))));
    if (!m) return [K.watts(mw).textContent, ''];
    /* the unit is units.js's; the figure is rounded from the reading itself, not from its already-rounded text */
    const u = K.up(m[2]), step = 'KMGT'.indexOf(u.charAt(0)) + 1, v = u.length === 2 && step ? Number(mw) / 1000 / Math.pow(1000, step) : Number(m[1].replace(/,/g, ''));
    return [Math.abs(v) >= 100 ? String(Math.round(v)) : u === 'W' ? v.toFixed(1).replace(/\.0$/, '') : v.toFixed(1), u];
  }
  const share = (a, b) => (fin(a) && fin(b) && Number(b) > 0 ? Math.round(Number(a) / Number(b) * 100) : null);
  const pctOf = (a, b) => { const p = share(a, b); return p == null ? '—' : p + '%'; };
  const val = r => (r && r.status === 'fulfilled' ? r.value : null);
  const why = e => String((e && e.message) || e || 'Unavailable').replace(/^Guild API \d+ \S+: /, '');
  const words = s => K.up(String(s == null ? '' : s).replace(/[_.]+/g, ' ').trim());
  const state = s => words(String(s == null ? '' : s).replace(/([a-z])([A-Z])/g, '$1 $2'));
  const el = (text, t) => { const l = K.L(text, t); l.classList.add('el'); if (text) l.title = String(text); return l; };
  /* A cell that gives way with an ellipsis at a width, so its table never scrolls sideways. */
  function when(ms) {
    if (!fin(ms)) return '—';
    const d = new Date(Number(ms)), now = new Date();
    const hm = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    if (d.toDateString() === now.toDateString()) return hm;
    return K.up(d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })) + ' ' + hm;
  }
  const day = ms => (fin(ms) ? K.up(new Date(Number(ms)).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })) : '—');
  /* A read that has not answered in `ms` settles as a failure with a retry: no part of a screen reads forever. */
  const within = (promise, ms, what) => new Promise((ok, no) => { const t = setTimeout(() => no(new Error(what + ' did not answer in ' + K.span(ms / 1000).toLowerCase())), ms); Promise.resolve(promise).then(v => { clearTimeout(t); ok(v); }, e => { clearTimeout(t); no(e); }); });
  const chip = K.chip, chips = K.chips;
  /* A count with its noun in the right number: 1 GUILD, 3 GUILDS. */
  const count = (n, one, many) => int(n) + ' ' + (Number(n) === 1 ? one : many);
  const head = (backText, backHash, ...kids) => K.row(K.back(backText, backHash), ...kids);
  const PIXEL = /^[\u0020-\u024f\u2010-\u2027\u03bc]*$/;
  /* A name in a cell: one the pixel face can draw ends in an ellipsis with its whole text on the title; one it cannot
     (a guild named in Hangul) is set in the reading face at a size it can be read at (kit.css gd-name). */
  const nameCell = (text, t) => { if (PIXEL.test(String(text))) return el(text, t); const n = K.T(String(text), t); n.classList.add('gd-name', 'el'); n.title = String(text); return n; };
  /* An object id inside a sentence or a cell never breaks at its hyphen ("TANK 5-/50834"): `text` with each id in a
     span that keeps to one line. */
  const ID_IN = /(?<![\w.-])(\d{1,2}-\d{1,9})(?![\w-])/g;
  function whole(node, text) {
    let at = 0, m; const src = String(text == null ? '' : text);
    ID_IN.lastIndex = 0;
    while ((m = ID_IN.exec(src))) { node.append(src.slice(at, m.index), K.el('span', 'in-id', m[1])); at = m.index + m[1].length; }
    node.append(src.slice(at));
    return node;
  }
  /* Names the answer on screen did not carry (a player's, a guild's), from the cards the dossier and the map read
     (`matrix_refs`: 8 ids a call, each id asked once). A guild is called by its card's name on every Intel screen,
     so one guild has one name (T4). */
  const NAMES = new Map(), nameAsk = new Set(), NAMED = /^[01]-\d{1,9}$/;
  const nameOf = id => { if (NAMES.get(id)) return NAMES.get(id); if (NAMED.test(id || '') && !NAMES.has(id)) nameAsk.add(id); return ''; };
  function learnNames(ctx, then) {
    const want = [...nameAsk].slice(0, 40);
    nameAsk.clear();
    if (!want.length || !S.objectSummaries) return;
    for (const id of want) NAMES.set(id, '');
    const asks = [];
    for (let i = 0; i < want.length; i += 8) asks.push(Promise.resolve().then(() => S.objectSummaries(want.slice(i, i + 8))).then(v => {
      let got = 0;
      for (const c of (v && v.refs) || []) if (c && NAMES.has(c.id) && typeof c.title === 'string' && c.title.trim() && c.title.trim() !== c.id && !/^(player|guild) \d/i.test(c.title.trim())) { NAMES.set(c.id, c.title.trim()); got++; }
      return got;
    }, () => 0));
    Promise.all(asks).then(n => { if (ctx.alive() && n.some(Boolean)) then(); });
  }
  /* A table whose rows are PEOPLE: the row opens that person, and it ends with the map of their planet (when the row
     names one) and the message door. */
  /* "NAME 1-N"; while names are hidden (M-22) another player is their id alone. */
  const person = (name, id) => { const n = Shell.named(name || nameOf(id) || '', id); return n && n !== id ? n + ' ' + id : String(id || ''); };
  const peopleRows = list => ({ onRow: i => Shell.dossier(list[i].player_id), doors: (r, i) => K.personDoors(list[i].player_id, list[i].planet_id, list[i].name || list[i].username) });
  /* A found player's guild: its name (or its tag) where one is known, the id on the title; the id alone when not. */
  const obj = (id, label) => (OBJ.test(id || '') ? K.link(label || id, () => Shell.dossier(id)) : K.L(label || id || '—'));
  const stage = (name, n, sub, t) => K.stat(name, n, sub, t);
  /* A table whose columns keep their share of the width and whose cells wrap between words: nothing is cut. */
  function wraps(table) {
    table.firstChild.style.tableLayout = 'fixed';
    for (const c of table.querySelectorAll('tbody th, tbody td')) { c.style.whiteSpace = 'normal'; c.style.height = 'auto'; c.style.overflowWrap = 'anywhere'; }
    for (const l of table.querySelectorAll('tbody .el')) { l.classList.remove('el'); l.style.whiteSpace = 'normal'; }
    return table;
  }
  function tightGrid(cols, ...kids) { const g = K.grid(cols, ...kids); g.classList.add('sx-close'); return g; }

  /* One read with its three states, redrawable in place: quiet re-reads keep the last good reading. */
  function pane(ctx, read, draw, what, host) {
    const slot = K.stack(K.loading(what));
    (host || ctx.host).append(slot);
    const p = {
      slot, data: null,
      paint() {
        if (!ctx.alive() || p.data == null) return;
        try { const out = draw(p.data, p); slot.replaceChildren(); K.add(slot, [out]); }
        catch (e) { slot.replaceChildren(K.failed(e)); }
      },
      async read(quiet) {
        try {
          const d = await within(Promise.resolve().then(read), 45000 * patience(), 'The app');
          if (!ctx.alive()) return;
          p.data = d == null ? {} : d; p.paint();
        } catch (e) {
          if (!ctx.alive() || (quiet && p.data != null)) return;
          slot.replaceChildren(K.failed(why(e), () => { slot.replaceChildren(K.loading(what)); p.read(); }));
        }
      },
    };
    p.ready = p.read();
    return p;
  }
  const patience = () => (Number(window.__SX_PATIENCE__) > 0 ? Number(window.__SX_PATIENCE__) : 1);
  function every(ctx, ms, fn) { const t = setInterval(() => { if (ctx.alive()) fn(); }, ms); ctx.cleanup(() => clearInterval(t)); }
  function listen(ctx, name, fn) {
    const ev = window.__TAURI__ && window.__TAURI__.event;
    if (!ev || !ev.listen) return;
    let off = null, dead = false;
    Promise.resolve(ev.listen(name, e => { if (ctx.alive()) fn(e.payload); })).then(u => { off = u; if (dead && u) u(); }).catch(() => {});
    ctx.cleanup(() => { dead = true; if (off) off(); });
  }
  function throttle(ctx, ms, fn) {
    let t = null;
    ctx.cleanup(() => clearTimeout(t));
    return () => { if (t) return; t = setTimeout(() => { t = null; if (ctx.alive()) fn(); }, ms); };
  }
  let account = null;
  const acct = () => S.accountContext().then(a => (account = a || null), () => account);

  /* Chart input: finite readings only, binned to what the width can show. */
  const clean = vals => (vals || []).filter(fin).map(Number);
  function bin(vals, n, pick) {
    if (vals.length <= n) return vals;
    const out = [], size = vals.length / n;
    for (let i = 0; i < n; i++) {
      const part = vals.slice(Math.floor(i * size), Math.max(Math.floor(i * size) + 1, Math.floor((i + 1) * size)));
      out.push(pick === 'last' ? part[part.length - 1] : part.reduce((a, b) => a + b, 0) / part.length);
    }
    return out;
  }
  function plot(vals, kind, h, color, label) {
    const v = clean(vals);
    if (v.length < 2) return K.empty('NO SAMPLES YET');
    return kind === 'bars' ? K.bars(bin(v, 32, 'last'), h, color, label) : K.stepline(bin(v, 100), h, color, label);
  }
  /* A chart with its time span and its scale under it (L11): what stretch of time the width is, and the value the
     full height stands for. `fmt` writes the peak the way the card's own figure is written. */
  function scaled(vals, kind, h, color, label, spanWord, fmt) {
    const v = clean(vals);
    if (v.length < 2) return K.empty('NO SAMPLES YET');
    const foot = K.tight(K.L(spanWord, 'hint'), K.sp(), K.L('PEAK ', 'hint'));
    const peak = (fmt || int)(Math.max(...v));
    if (peak && peak.nodeType) foot.lastChild.append(peak); else foot.lastChild.append(String(peak));
    foot.dataset.chartScale = '1'; foot.classList.add('in-scale');
    return [plot(vals, kind, h, color, label), foot];
  }
  /* Ore is weighed in grams, as everywhere else. */
  const oreText = v => window.StructsUnits.fmtOre(v);
  const card = (title, value, sub, graph) => K.sec(title, K.row(value && value.nodeType ? K.add(K.D(''), [value]) : K.D(value), K.L(sub || '', 'hint')), graph);

  /* ── STATS ───────────────────────────────────────────────────────────── */
  const STAT_VIEWS = [['overview', 'OVERVIEW'], ['galaxy', 'GALAXY'], ['economy', 'ECONOMY'], ['engine', 'OUR ENGINE'], ['best', 'BEST']];
  /* The engine reads its slowest tier every 30 minutes while this screen is open: older than that is not being read. */
  const STALE_MS = 45 * 60000;
  let contestSeen = { at: 0, value: null };
  function contestFlag() {
    if (Date.now() - contestSeen.at < 30000) return Promise.resolve(contestSeen.value);
    return S.contest().then(r => (contestSeen = { at: Date.now(), value: (r && r.running) || null }).value, () => null);
  }
  function stats(ctx) {
    const view = STAT_VIEWS.some(v => v[0] === ctx.rest[0]) ? ctx.rest[0] : 'overview';
    const age = K.L('', 'hint'), blitz = K.el('span');
    ctx.host.append(chips(...STAT_VIEWS.map(([id, label]) => chip(label, id === view, '#lab/stats' + (id === 'overview' ? '' : '/' + id))), blitz, K.sp(), K.link('CHARTS', '#settings/signals/charts')));
    contestFlag().then(c => { if (ctx.alive() && c) blitz.replaceWith(chip('BLITZ', false, '#lab/stats/contest')); });
    const p = pane(ctx, () => S.gameStats(), s => {
      const read = Math.max(Number(s.fast_updated_ms) || 0, Number(s.heavy_updated_ms) || 0, Number(s.slow_updated_ms) || 0);
      age.textContent = s.sweeping ? 'READING' : read ? 'READ ' + K.ago(read) + ' AGO' : 'NOT READ';
      age.className = 'sui-text-label sui-text-' + (!s.sweeping && read && Date.now() - read > STALE_MS ? 'warning' : 'hint');
      return [s.auth_ok === false ? K.alert('GAME STATS NEED YOUR GAME SESSION', 'warning') : null, STAT_DRAW[view](s, ctx), K.tight(K.sp(), age)];
    }, 'READING GAME STATS');
    const soon = throttle(ctx, 1000, () => p.paint());
    every(ctx, 20000, () => p.read(true));
    listen(ctx, 'game-stats-update', u => {
      if (!u || !p.data) return;
      if (u.snapshot) { p.data = u.snapshot; soon(); } else if (u.tier === 'block' && u.point) {
        const ring = (p.data.series = p.data.series || []);
        ring.push(u.point); if (ring.length > 720) ring.shift();
        if (u.height) p.data.block_height = u.height;
        soon();
      }
    });
    if (view === 'best') { acct().then(() => p.paint()); p.ready.then(() => learnNames(ctx, () => p.paint())); }
    if (view === 'economy') pane(ctx, () => S.raids(), raidsNow, 'READING RAIDS');
  }
  const ring = (s, key) => (s.series || []).map(p => (p ? p[key] : null));
  const last = vals => { const v = clean(vals); return v.length ? v[v.length - 1] : null; };
  /* What one block holds swings from none to dozens, and the newest one's own count comes a moment late: a rate is the
     mean of the last ten blocks, and our part of it is taken over those of them where both were read. */
  const LATELY = 10, each10 = 'LAST ' + LATELY + ' BLOCKS', mean = v => (v.length ? v.reduce((a, b) => a + Number(b), 0) / v.length : null);
  const lately = (s, key) => mean(clean(ring(s, key).slice(-LATELY))), rate = v => (v === null ? '\u2014' : v > 0 && v < 10 ? String(Math.round(v * 10) / 10) : int(Math.round(v)));
  const oursOf = s => { const rows = (s.series || []).slice(-LATELY).filter(p => p && fin(p.our_tx) && fin(p.chain_tx)); return pctOf(mean(rows.map(p => p.our_tx)), mean(rows.map(p => p.chain_tx))); };
  function week(s, key) {
    const rows = (s.history && s.history[key]) || [], out = [];
    for (const r of rows) { if (fin(r && r.sum)) out.push(Number(r.sum)); else if (out.length) out.push(out[out.length - 1]); }
    return out;
  }
  const STAT_DRAW = {
    overview(s) {
      const t = s.totals || {}, live = s.liveness || [], hours = live.map(r => r && r.live_1h), days = live.map(r => r && r.live_24h), h = 54,
        /* The hourly ring's own stretch: its first row to its last (a row an hour while the app runs, so a week of rows can span longer). */
        ringSpan = (rows => { const a = rows.find(r => r && fin(r.ts_ms)), z = rows.slice().reverse().find(r => r && fin(r.ts_ms)); return a && z && Number(z.ts_ms) > Number(a.ts_ms) ? 'LAST ' + K.span((Number(z.ts_ms) - Number(a.ts_ms)) / 1000) : count(rows.length, 'SAMPLE', 'SAMPLES'); }), blocks = 'LAST ' + int((s.series || []).length) + ' BLOCKS', wattText = v => K.watts(v).textContent;
      return [K.grid(3,
        card('ACTS PER BLOCK', rate(lately(s, 'chain_tx')), each10, scaled(ring(s, 'chain_tx'), 'line', h, null, 'Chain acts per block', blocks)),
        card('ACTIVE THIS HOUR', int(t.live_1h), 'PLAYERS', scaled(hours.slice(-24).concat(fin(t.live_1h) ? [t.live_1h] : []), 'bars', h, null, 'Players active in the hour, sampled hourly', ringSpan(live.slice(-24)))),
        card('RAIDS', int(t.raids_active), 'LIVE NOW', scaled(ring(s, 'raids'), 'line', h, 'accent-destructive', 'Raids live at each block', blocks)),
        card('ALPHA SENDS / BLOCK', rate(lately(s, 'transfers')), each10, scaled(ring(s, 'transfers'), 'line', h, 'accent-secondary', 'Alpha sends per block', blocks)),
        card('STRUCTS', short(t.structs_total), 'NOW', scaled(ring(s, 'structs'), 'line', h, null, 'Structs in the galaxy', blocks, short)),
        card('POWER DRAWN', K.watts(t.structs_draw), 'GALAXY', scaled((week(s, 'structs_load').length > 1 ? week(s, 'structs_load') : ring(s, 'draw')).concat(fin(t.structs_draw) ? [t.structs_draw] : []), 'line', h, null, 'Power drawn by structs', week(s, 'structs_load').length > 1 ? '7 DAYS' : blocks, wattText)),
        card('ACTIVE TODAY', int(t.live_24h), 'PLAYERS', scaled(days.concat(fin(t.live_24h) ? [t.live_24h] : []), 'line', h, null, 'Players active in the day, sampled hourly', ringSpan(live))),
        card('STORED ORE · 7 DAYS', oreText(last(week(s, 'ore'))), 'AT RISK', scaled(week(s, 'ore'), 'line', h, 'text-warning', 'Stored ore over 7 days', '7 DAYS', oreText)),
        card('COMBAT / BLOCK', rate(lately(s, 'combat')), each10, scaled(ring(s, 'combat'), 'bars', h, 'accent-destructive', 'Combat per block', blocks))),
      K.flow(K.L('PLAYERS KNOWN', 'hint'), K.L(int(t.players_known)), K.L('STRUCTS DESTROYED TODAY', 'hint'), K.L(int(t.destroyed_24h)), K.sp(), K.L('BLOCK ' + int(s.block_height), 'hint'))];
    },
    galaxy(s) {
      const t = s.totals || {}, blocks = 'LAST ' + int((s.series || []).length) + ' BLOCKS';
      return [tightGrid(6, K.stat('PLAYERS', short(t.players)), K.stat('GUILDS', int(t.guilds)), K.stat('PLANETS', short(t.planets_total)), K.stat('FLEETS', short(t.fleets_total), fin(t.fleets_away_now) ? int(t.fleets_away_now) + ' AWAY' : ''), K.stat('STRUCTS', short(t.structs_total)), K.stat('DESTROYED', int(t.destroyed_24h), 'STRUCTS · TODAY')),
        K.grid(3,
          card('CHAIN ACTS / BLOCK', rate(lately(s, 'chain_tx')), each10, scaled(ring(s, 'chain_tx'), 'line', 36, null, 'Chain acts per block', blocks)),
          card('OURS / BLOCK', rate(lately(s, 'our_tx')), oursOf(s), scaled(ring(s, 'our_tx'), 'line', 36, 'accent-secondary', 'Our acts per block', blocks)),
          card('LIVE RAIDS', int(t.raids_active), 'NOW', scaled(ring(s, 'raids'), 'line', 36, 'accent-destructive', 'Raids live at each block', blocks)),
          card('ALPHA SENDS / BLOCK', rate(lately(s, 'transfers')), each10, scaled(ring(s, 'transfers'), 'line', 36, null, 'Alpha sends per block', blocks)),
          card('COMBAT / BLOCK', rate(lately(s, 'combat')), each10, scaled(ring(s, 'combat'), 'bars', 36, 'accent-destructive', 'Combat per block', blocks)),
          card('GAME EVENTS / BLOCK', rate(lately(s, 'events')), each10, scaled(ring(s, 'events'), 'line', 36, null, 'Game events per block', blocks))),
        K.flow(K.L('ACTIVE THIS HOUR', 'hint'), K.L(int(t.live_1h), 'primary'), K.L('TODAY', 'hint'), K.L(int(t.live_24h)), K.L('NEW · 7 DAYS', 'hint'), K.L(int(t.new_players_7d)), K.sp(), K.link('CHART ANY OF THESE', '#settings/signals/charts'))];
    },
    economy(s) {
      const blocks = 'LAST ' + int((s.series || []).length) + ' BLOCKS', wattText = v => K.watts(v).textContent, t = s.totals || {}, withOre = t.planets_with_ore, dry = t.planets_exhausted, grid = power(t.player_capacity), drawn = power(t.structs_draw);
      /* Four tiles across the whole room, each a short number with its unit on the line under it. */
      const tiles = tightGrid(4, K.stat('ORE IN GROUND', oreText(t.ground_ore), 'TO MINE'), K.stat('STORED ORE', oreText(t.stored_ore), 'AT RISK', 'warning'), alphaStat('ALPHA IN REACTORS', fin(t.total_alpha) ? Number(t.total_alpha) / 1e6 : null, 'GALAXY'),
        K.stat('GRID', grid[0], [grid[1], drawn[1] ? 'DRAWN ' + drawn[0] + drawn[1] : ''].filter(Boolean).join(' · ')));
      const eco = K.grid(2, card('STORED ORE · 7 DAYS', oreText(last(week(s, 'ore'))), '', scaled(week(s, 'ore'), 'line', 44, 'text-warning', 'Stored ore over 7 days', '7 DAYS', oreText)),
        card('STRUCTS DRAW · 7 DAYS', K.watts(last(week(s, 'structs_load'))), '', scaled(week(s, 'structs_load'), 'line', 44, null, 'Power drawn by structs over 7 days', '7 DAYS', wattText)));
      const side = K.stack(
        K.sec('RAID PRESSURE', K.kv('LIVE NOW', int(t.raids_active), Number(t.raids_active) > 0 ? 'destructive' : ''), K.kv('FLEETS AWAY', int(t.fleets_away_now)), K.kv('ON STATION', int(t.fleets_on_station)),
          scaled(ring(s, 'raid_starts'), 'bars', 36, 'accent-destructive', 'Raids armed per block', blocks), K.link('ALL LIVE RAIDS', '#war/fights')),
        K.sec('ORE', K.kv('WITH ORE', int(withOre)), fin(withOre) && fin(dry) ? K.kv('PLANETS', int(Number(withOre) + Number(dry))) : null, K.kv('RIGS MINING', int(t.rigs_mining)), K.kv('RIGS REFINING', int(t.rigs_refining))));
      return [tiles, K.grid('minmax(0, 1fr) 200px', eco, side)];
    },
    engine(s) {
      const blocks = 'LAST ' + int((s.series || []).length) + ' BLOCKS', t = s.totals || {}, cap = last(ring(s, 'gate_cap')), flight = last(ring(s, 'gate_in_flight')), levels = Array.isArray(t.charge_levels) ? t.charge_levels : null;
      const left = K.stack(
        tightGrid(4, stage('QUEUED', int(last(ring(s, 'gate_queued'))), 'TO SIGN'), stage('IN FLIGHT', int(flight), fin(cap) ? 'OF ' + int(cap) : ''), stage('WAITING', int(last(ring(s, 'pool_pending'))), 'PROOFS'), stage('RUNNING', int(last(ring(s, 'pool_running'))), 'PROOFS', 'primary')),
        K.grid(2, card('OURS / BLOCK', rate(lately(s, 'our_tx')), oursOf(s), scaled(ring(s, 'our_tx'), 'line', 40, 'accent-secondary', 'Our acts per block', blocks)),
          card('PROOFS SOLVED / BLOCK', rate(lately(s, 'proofs')), each10, scaled(ring(s, 'proofs'), 'bars', 40, null, 'Proofs solved per block', blocks)),
          card('SIGNING QUEUE', int(last(ring(s, 'gate_queued'))), 'QUEUED', scaled(ring(s, 'gate_queued'), 'line', 40, 'text-warning', 'Signing queue depth', blocks)),
          card('ORE CYCLES / BLOCK', rate(lately(s, 'mine_starts')), 'MINE', scaled(ring(s, 'mine_starts'), 'bars', 40, null, 'Ore cycles per block', blocks))));
      const right = K.stack(
        K.sec('WHAT LIMITS US', K.kv('SIGNING', fin(flight) && fin(cap) ? int(flight) + ' OF ' + int(cap) : '—', fin(flight) && fin(cap) && Number(flight) >= Number(cap) ? 'warning' : 'primary'), K.kv('QUEUED', int(last(ring(s, 'gate_queued')))), K.kv('PROOFS WAITING', int(last(ring(s, 'pool_pending')))), K.link('SIGNING', '#settings/status/signing'), K.link('WORK', '#cluster/engine')),
        K.sec('OURS BY CHARGE', levels ? [K.bars(levels.map(v => Number(v) || 0), 36, null, 'Our players by charge level'), K.tight(K.L('0', 'hint'), K.sp(), K.L('5', 'hint'))] : K.empty('NOT READ YET')));
      return K.grid('minmax(0, 1fr) 200px', left, right);
    },
    best(s) {
      const energy = new Map((s.guild_energy || []).map(e => [e.guild_id, e]));
      const guilds = (s.guilds || []).slice(0, 10), me = account || {};
      /* One name for a guild on every screen: its card's (the dossier's own heading), the snapshot's until that is read. */
      const gname = g => K.up(nameOf(g.guild_id) || g.name || g.guild_id);
      const metric = ['alpha', 'ore', 'structs_load'].includes(ui.best) ? ui.best : 'alpha';
      const players = ((s.players_top && s.players_top[metric]) || []).slice(0, 12);
      const show = v => (metric === 'alpha' ? alpha(v) : metric === 'ore' ? big(v) : K.watts(v));
      const mine = (id, text) => (id && id === me.player_id || id && id === me.guild_id ? nameCell(text, 'primary') : nameCell(text));
      /* A guild's finished planets are counted by the slow tier. Until one guild has a count, every row carries the
         engine's placeholder: the column is left out rather than drawn as a row of zeros. */
      const counted = guilds.some(g => fin(g.planets_complete) && Number(g.planets_complete) > 0);
      const cols = [['GUILD', counted ? 30 : 38], ['MEMBERS', counted ? 16 : 20], counted ? ['PLANETS DONE', 18] : null, ["MEMBERS' CAPACITY", counted ? 16 : 20], ['ALPHA IN REACTORS', counted ? 20 : 22]].filter(Boolean);
      return [
        K.sec('BEST GUILDS', guilds.length ? K.table(cols,
          guilds.map(g => [mine(g.guild_id, gname(g)), int(g.members), counted ? int(g.planets_complete) : null, energy.has(g.guild_id) ? K.watts(energy.get(g.guild_id).capacity) : '—', alpha(g.alpha)].filter(c => c !== null)),
          { onRow: i => Shell.dossier(guilds[i].guild_id) }) : K.empty('NO GUILDS READ YET')),
        K.sec('BEST PLAYERS', players.length ? K.table([['RANK', 10], ['PLAYER', 34], ['GUILD', 28], [metric === 'alpha' ? 'ALPHA · HELD AND INFUSED' : metric === 'ore' ? 'ORE' : 'POWER', 28]],
          players.map(r => ['#' + int(r.rank), mine(r.player_id, K.up(person(r.username, r.player_id))), nameCell((g => (g ? gname(g) : K.up(r.guild_name || '—')))(r.guild_id ? { guild_id: r.guild_id, name: r.guild_name } : (s.guilds || []).find(x => x.name && x.name === r.guild_name))), show(r.value)]),
          peopleRows(players)) : K.empty('NO PLAYERS READ YET')),
        K.tight(K.L('TOP ' + players.length, 'hint'), K.sp(), ...[['alpha', 'BY ALPHA'], ['ore', 'BY ORE'], ['structs_load', 'BY POWER']].map(([id, label]) => K.link(label, () => { ui.best = id; Shell.go(location.hash); }, id === metric ? 'primary' : 'accent')))];
    },
  };
  function raidsNow(r) {
    const rows = (r.raids || []).filter(x => x.live).slice(0, 8);
    return K.sec('RAIDS NOW · ' + rows.length, rows.length ? K.table([['PLANET', 24], ['RAIDER', 24], ['DEFENDER', 24], ['STATE', 28]],
      rows.map(x => [K.place(x.planet_id, x.planet_name, { link: false }), x.attacker || '—', x.defender || '—', K.B(state(x.status), x.our_side === 'defender' || x.our_side === 'both' ? 'destructive' : x.our_side === 'attacker' ? 'solid' : 'default')]),
      { onRow: i => Shell.map(rows[i].planet_id) }) : K.empty('NO LIVE RAIDS'));
  }

  /* ── Sector Blitz: present only while a contest runs ─────────────────── */
  const influence = (path, query) => S.influence(path, query);
  function contest(ctx) {
    pane(ctx, async () => {
      contestSeen.at = 0;
      const c = await contestFlag();
      if (!c) return { off: true };
      const id = c.contest_id;
      const [guilds, standings, mine, me] = await Promise.allSettled([influence('contests/' + id + '/guilds', { limit: 1000, scored_only: 0 }), influence('contests/' + id + '/standings'), S.influenceMe(Number(id)), acct()]);
      if (guilds.status !== 'fulfilled') throw guilds.reason;
      const height = (val(standings) && val(standings).meta && (val(standings).meta.height || val(standings).meta.projected_height)) || (val(guilds).meta && (val(guilds).meta.height || val(guilds).meta.projected_height)) || null;
      let day = null;
      if (fin(height)) {
        const end = Math.min(Number(height), Number(c.end_height)), start = Math.max(Number(c.start_height), end - 14400);
        day = await influence('contests/' + id + '/history', { start_height: start, end_height: end, bucket_blocks: 14400, group_by: 'guild' }).catch(() => null);
      }
      return { c, guilds: (val(guilds).data || []), mine: val(mine), me: val(me), height, day };
    }, d => drawContest(ctx, d), 'READING THE CONTEST');
  }
  function drawContest(ctx, d) {
    if (d.off) return [head('STATS', '#lab/stats'), K.empty('NO CONTEST RUNNING')];
    const c = d.c, pts = g => Number(fin(g.overall_points) ? g.overall_points : g.points) || 0;
    const rows = d.guilds.slice().sort((a, b) => (Number(a.rank) || 1e9) - (Number(b.rank) || 1e9)).filter(g => pts(g) > 0 || Number(g.held_planets) > 0);
    const total = rows.reduce((a, g) => a + pts(g), 0), gid = d.me && d.me.guild_id, own = rows.find(g => g.guild_id === gid), top = rows[0];
    const delta = new Map();
    for (const smp of (d.day && d.day.data && d.day.data.samples) || []) if (fin(smp.points_delta)) delta.set(smp.guild_id, (delta.get(smp.guild_id) || 0) + Number(smp.points_delta));
    const left = fin(d.height) ? (Number(c.end_height) - Number(d.height)) * 6 : null;
    const ends = left == null ? '' : left <= 0 ? 'ENDING' : 'ENDS IN ' + K.span(left);
    const name = g => K.up((g.profile && (g.profile.name || g.profile.tag)) || g.guild_id);
    const gap = own && top ? pts(top) - pts(own) : null, st = d.mine && d.mine.standing, win = Number(c.win_points) || 0;
    const targets = K.col();
    const hunt = K.link('TARGETS', async () => {
      targets.replaceChildren(K.loading('READING TARGETS'));
      try {
        const r = await S.influenceHunt(Number(c.contest_id), true);
        if (!ctx.alive()) return;
        const list = (r && r.rows || []).slice(0, 8);
        targets.replaceChildren(list.length ? K.sec('TARGETS', K.table([['PLANET', 20], ['OWNER', 30], ['GUILD', 26], ['ORE', 12], ['WORTH', 12]], list.map(t => [K.place(t.planet_id, t.planet_name, { link: false }), el(K.up(t.username || '—')), el(K.up(t.guild_name || t.tag || '—')), big(t.ore), int(t.influence_points)]), { onRow: i => Shell.map(list[i].planet_id) })) : K.empty('NO TARGETS FOUND'));
      } catch (e) { if (ctx.alive()) targets.replaceChildren(K.failed(why(e))); }
    });
    return [K.row(K.back('STATS', '#lab/stats'), K.L('SECTOR BLITZ'), K.B(words(c.status || 'RUNNING'), 'solid'), K.sp(), K.L(ends, 'warning')),
      K.grid(4, K.stat('CONTEST', '#' + c.contest_id), K.stat('YOUR GUILD', own && fin(own.rank) ? '#' + int(own.rank) : '—', '', 'primary'), K.stat('INFLUENCE', own ? pctOf(pts(own), total) : '—'),
        gap == null ? K.stat('BEHIND BY', '—') : gap <= 0 ? K.stat('LEADING', 'YES', '', 'primary') : K.stat('BEHIND BY', pctOf(gap, total), int(gap) + ' POINTS', 'warning')),
      K.grid('minmax(0, 1fr) 210px',
        rows.length ? K.table([['GUILD', 30], ['INFLUENCE', 26], ['', 12], ['PLANETS', 14], ['24 H', 18]], rows.slice(0, 12).map(g => {
          const wrap = K.el('div'); wrap.style.width = '100px'; wrap.append(K.bar(share(pts(g), total) || 0, g.guild_id === gid ? '' : 'accent-secondary'));
          const dv = delta.get(g.guild_id);
          return [el(name(g), g.guild_id === gid ? 'primary' : ''), wrap, pctOf(pts(g), total), int(g.held_planets), dv == null ? '—' : (dv > 0 ? '+' : dv < 0 ? '-' : '') + int(Math.abs(dv))];
        }), { onRow: i => Shell.dossier(rows[i].guild_id) }) : K.empty('NO GUILD HAS SCORED YET'),
        K.stack(
          K.sec('YOUR PART', st ? [K.kv('PLANETS HELD', int(st.held_planets)), K.kv('PLANETS WON', int(st.unique_planets)), K.kv('POINTS', int(st.points), 'primary'), K.kv('RANK', fin(st.rank) ? '#' + int(st.rank) : '—')] : K.empty('NO SCORING RAID YET')),
          K.sec('TO TAKE THE LEAD', gap == null ? K.empty('YOUR GUILD HAS NOT SCORED') : gap <= 0 ? K.kv('NEED', 'HOLD', 'primary') : K.kv('NEED', win ? '+' + int(Math.floor(gap / win) + 1) + ' WINS' : '+' + int(gap + 1) + ' POINTS'), hunt))),
      targets];
  }


  /* ── GRASS: the live frames ──────────────────────────────────────────── */
  /* Names the stream's lookups know (mcp_grass_recent → lookups; grass-lookups adds to them live). */
  const known = { players: {}, structs: {}, guilds: {}, addresses: {}, denoms: {} };
  /* ── HISTORY ─────────────────────────────────────────────────────────── */
  /* Two groups, each named once: what kind of line, and whose. No word is in both (T12). */
  const HIST = [['all', 'ALL'], ['raids', 'RAIDS'], ['orders', 'ORDERS'], ['guild', 'GUILD ACTS'], ['agent', 'AGENT'], ['you', 'BY HAND'], ['access', 'ACCESS']];
  const WHOSE = [['me', 'MINE'], ['armada', 'ARMADA'], ['guild', 'OUR GUILD']];
  /* A raid line: a raid on us, a raid's end, and the Raid Order's own lines (the armada's raids are written by it). */
  const isRaid = l => /^raid/.test(String(l.route || '')) || /^raid:/.test(l.fold_key || '') || !!(l.subject && l.subject.kind === 'raid') || /^raid$/i.test(String(l.order || ''));
  const raidPlanet = l => [(/^raid:(2-\d+)$/.exec(l.fold_key || '') || [])[1], l.subject && l.subject.id, l.door && l.door.id, ...((l.refs || []).map(r => r.id))].find(id => PLANET.test(id || ''));
  const onUs = l => l.actor === 'THEM' || String(l.route || '') === 'raid_on_us';
  /* The web board being switched on or off is a kind of its own: it is not an agent acting on the game. */
  const isAccess = l => !!((l.subject && l.subject.kind === 'system' && l.subject.id === 'access') || (l.door && l.door.id === 'system/access'));
  /* Tone by kind: a raid on us is red, a warning amber, everything routine the body colour. */
  const lineTone = l => (onUs(l) ? 'destructive' : l.severity === 'important' ? 'warning' : '');
  /* The backend writes each line as a sentence. Its internal words are put the way the Console says them. */
  /* An optional plural the backend left open, "4 player(s)", is closed by its number: 1 PLAYER, 4 PLAYERS. */
  const plural = text => text.replace(/(\d[\d,.]*)(\s*(?:\u00b5g|mg|kg|Mg|g)?\s+)((?:[A-Za-z/:'-]+ ){0,2}?)([A-Za-z]+)\((s|es)\)/g, (m, n, gap, mid, word, tail) => n + gap + mid + word + (Number(n.replace(/,/g, '')) === 1 ? '' : tail)).replace(/\((s|es)\)/g, '$1');
  const SAY = [[/player \([\d-]+\) cannot afford \w+: requires \S+/gi, 'the account cannot pay for it'], [/\bmine\/refine task(s?)\b/gi, 'step$1'], [/failed to execute message; message index: \d+: /gi, ''], [/ → cleared[;,]? \(?falls back to its role(?:'s built-in)?\)?/gi, ' → its role'], [/\bvirtual player(s?)\b/gi, 'Replicant$1'], [/\bprofile\b/gi, 'behaviour'], [/\btx\b/gi, 'signing'], [/\bcrew\b/gi, 'Cluster'], [/\bpherals?\b/gi, 'Cluster member'], [/\bweb dashboard\b/gi, 'web board']];
  const said = text => SAY.reduce((t, [re, to]) => t.replace(re, to), plural(String(text == null ? '' : text)));
  /* An Alpha amount in a line's words is grams ("25g", "1.20kg"; an older line's "25α" is read as grams first). */
  const GRAMS = '(\\d[\\d,]*(?:\\.\\d+)?)\\s?(\\u00b5g|\\u03bcg|mg|kg|Mg|Gg|Tg|Pg|g)(?![A-Za-z\\u00b5\\u03bc])';
  const ALPHA_IN = new RegExp(GRAMS, 'g');
  const alphaOf = m => { const u = window.StructsUnits ? window.StructsUnits.parseGrams(m[1] + m[2]) : null; return u == null ? NaN : u / 1e6; };
  /* The Alpha a line says it moved: the first amount in its words. */
  /* (Ore is grams too: a figure followed by "ore" is not Alpha.) */
  function moved(l) {
    const src = K.gramsIn(String((l && l.words) || '')); let m;
    ALPHA_IN.lastIndex = 0;
    while ((m = ALPHA_IN.exec(src))) if (!/^\s*(?:of\s+)?(?:alpha\s+)?ore\b/i.test(src.slice(m.index + m[0].length)) && Number.isFinite(alphaOf(m))) return alphaOf(m);
    return null;
  }
  /* Who is behind an id, from the names the backend sent with the lines (feed.rs names_for): a player by name, a
     planet or fleet by its owner, a struct by what it is, a guild by name. The id is kept where it tells two
     things apart (a planet, a struct); a bare id is shown only when nothing is known. */
  function idWord(id, names) {
    const n = (names && names[id]) || {}, kind = String(id).split('-')[0];
    const own = n.owner ? K.up(Shell.named(n.owner_name || n.owner, n.owner)) : '';
    if (kind === '1') return n.name ? K.up(Shell.named(n.name, id)) : known.players[id] || nameOf(id) ? K.up(Shell.named(known.players[id] || nameOf(id), id)) : id;
    if (kind === '0') return nameOf(id) || n.name ? K.up(nameOf(id) || n.name) : known.guilds[id] ? K.up(known.guilds[id]) : id;
    /* A planet by its own name where it has one (the lines' names carry it; so does K.places), after its owner. */
    if (kind === '2') { const pn = K.placeText(id, n.name); return pn !== id ? (own ? own + ' · ' : '') + K.up(pn) : own ? own + ' · PLANET ' + id : id; }
    if (kind === '9') return own ? own + ' · FLEET ' + id : id;
    if (kind === '5') return (n.type ? K.structName(n.type) + ' ' : '') + id;
    return id;
  }
  /* A line's words in the label face, whole (it wraps; nothing is cut): every Alpha amount is drawn in grams (K.alphaText) and
     every id says who is behind it. The sentence as the backend wrote it is the title. */
  const WORD_IN = new RegExp(GRAMS + '|(?<![\\w.-])(\\d{1,2}-\\d{1,9})(?![\\w-])', 'g');
  function sentence(text, t, names) {
    const src = said(K.gramsIn(text)), out = K.whole('', t); let at = 0, m;
    out.textContent = '';
    WORD_IN.lastIndex = 0;
    while ((m = WORD_IN.exec(src))) {
      out.append(src.slice(at, m.index));
      if (m[3]) { const w = idWord(m[3], names), lead = w.split(' · ')[0]; whole(out, w !== m[3] && !/^\d/.test(lead) && src.toUpperCase().includes(m[3].startsWith('5-') ? w.slice(0, -m[3].length).trim() : lead) ? m[3] : w); }
      else out.append(K.alphaText(m[1] + m[2], t));
      at = m.index + m[0].length;
    }
    out.append(src.slice(at));
    out.title = src;
    return out;
  }
  /* Lines that say the same thing fold into one row. The same thing: one actor, one Order, one subject, and
     words that differ only in their numbers. The same words within a minute and a half are one event printed
     twice: the second is dropped. A raid, a line the backend already folded, and a line with its own way back
     each stay a row of their own. */
  /* (An Order's routine act is the same act whoever it was for: 669 guards set in an hour are one row that says
     how many and for how many; its WHERE is then that count.) */
  const shape = l => [l.actor, l.order || '', l.order ? '' : (l.subject && l.subject.id) || '', isAccess(l) ? 'access' : String(l.words || '').replace(/\d[\d,.]*/g, '#')].join('|');
  function foldLines(lines) {
    const groups = new Map(), out = [];
    for (const l of lines) {
      if (isRaid(l) || l.fold_key || (l.lines || []).length || l.inverse || l.pinned) { out.push({ key: 'id:' + l.id, head: l, rows: [l] }); continue; }
      const key = shape(l); let g = groups.get(key);
      if (!g) { g = { key, head: l, rows: [l] }; groups.set(key, g); out.push(g); continue; }
      const prev = g.rows[g.rows.length - 1];
      if (prev.words === l.words && Math.abs(Number(prev.t_ms) - Number(l.t_ms)) < 90000) continue;
      g.rows.push(l);
    }
    return out;
  }
  function history(ctx) {
    const r = ctx.rest;
    if (r[0] === 'operations') {
      if (r[1] === 'proofs') return void setTimeout(() => { if (ctx.alive()) Shell.go('#cluster/running'); }, 0);
      const at = k => { const i = r.indexOf(k, 1); return i > 0 ? r[i + 1] : null; };
      return feed(ctx, { order: at('order'), subject: at('player') || at('subject'), actor: r[1] === 'agents' ? 'AGENT' : null, fixed: r.length > 1 });
    }
    if (r[0] === 'acts') return acts(ctx);
    if (r[0] === 'raid') return afterAction(ctx, r[1]);
    /* WHOSE and WHEN are two choices: #lab/history/<me|armada|guild>[/hour]. (#lab/history/hour is yours, the last hour.) */
    return feed(ctx, { scope: ['me', 'armada', 'guild'].includes(r[0]) ? r[0] : 'me', hour: r[0] === 'hour' || r[1] === 'hour' });
  }
  /* A line's own way back, through the ticket: an Order revision, a hold or resume, one struct act. */
  function undo(ctx, l, again) {
    const inv = l.inverse || {}, does = String(inv.label || 'Undo').replace(/^Undo \((.*)\)$/, '$1');
    return Shell.ticket({ title: 'Undo', verb: /^undo$/i.test(does) ? 'UNDO' : K.up(does),
      rows: [['undoes', said(l.words)], l.subject && l.subject.label ? ['on', l.subject.label] : null, fin(inv.charge) ? ['charge', int(inv.charge)] : null, fin(inv.until_block) ? ['from block', int(inv.until_block)] : null].filter(Boolean),
      sign: async () => { await S.undoAct(inv); return { message: 'Sent' }; } }).then(ok => { if (ok && ctx.alive()) again(); return ok; });
  }
  const KIND_MANY = { 0: 'GUILDS', 1: 'PLAYERS', 2: 'PLANETS', 5: 'STRUCTS', 9: 'FLEETS' };
  function feed(ctx, o) {
    const st = { until: null, open: new Set() };
    const filter = o.fixed ? 'all' : ui.hist, PAGE = filter === 'agent' ? 1000 : 200;
    /* A page about one subject is headed by who that is: YOURS for yourself, a name where one is known (the id is the title). */
    const subjectWord = K.L(o.subject ? K.up(o.subject) : ''); if (o.subject) subjectWord.title = o.subject;
    const base = '#lab/history/' + (o.scope || 'me');
    if (o.fixed) ctx.host.append(head('HISTORY', '#lab/history', o.order ? K.L('ORDER ' + K.up(o.order)) : o.actor ? K.L('AGENT') : null, o.subject ? subjectWord : null));
    else {
      /* Three choices, each on a line that holds it whole: what kind of line, whose, and when. */
      const show = chips(K.L('SHOW', 'hint'), ...HIST.map(([id, label]) => chip(label, id === filter, () => { ui.hist = id; Shell.go(location.hash); })));
      const whose = chips(K.L('WHOSE', 'hint'), ...WHOSE.map(([id, label]) => chip(label, o.scope === id, '#lab/history/' + id + (o.hour ? '/hour' : ''))),
        K.L('WHEN', 'hint'), chip('ALL', !o.hour, base), chip('LAST HOUR', !!o.hour, base + '/hour'));
      show.dataset.choice = 'show'; whose.dataset.choice = 'whose';
      ctx.host.append(show, whose);
    }
    const p = pane(ctx, async () => {
      const args = { limit: PAGE }, me = o.scope === 'guild' || ((filter === 'raids' || o.subject) && !account) ? await acct().catch(() => null) : account;
      if (o.scope) { if (o.scope === 'guild' && !(me && me.guild_id)) return { lines: [], none: 'YOU ARE IN NO GUILD' }; args.scope = o.scope === 'guild' ? 'guild:' + me.guild_id : o.scope; }
      const actor = o.order ? 'ORDER ' + o.order : o.actor || { orders: 'ORDER', guild: 'GUILD', agent: 'AGENT', access: 'AGENT', you: 'YOU' }[filter];
      if (actor) args.actor = actor;
      /* The backend keeps a kind before it cuts the page: raid lines alone, or an agent's acts without the web
         board's switches. (A build that does not know `kind` answers the plain page; the same filter runs here.) */
      if (filter === 'raids') args.kind = 'raid'; else if (filter === 'agent') args.kind = 'acts';
      if (o.subject) args.subject = { kind: PLAYER.test(o.subject) ? 'player' : 'object', id: o.subject };
      if (o.hour) args.since_ms = Date.now() - 3600000;
      if (st.until) args.until_ms = st.until;
      /* RAIDS also reads the raids the app holds (mcp_raids): a raid whose lines a busy Order has pushed out of
         the record is still listed, with its after-action report. */
      const [res, held] = await Promise.all([S.feed(args), filter === 'raids' && !o.fixed && !o.hour && !st.until ? Promise.resolve().then(() => S.raids()).catch(() => null) : null]);
      if (res && res.error) throw new Error(res.error);
      return Object.assign({}, res, { held, me });
    }, d => {
      let lines = (d.lines || []).filter(l => !l.quiet);
      if (st.until) lines = lines.filter(l => !l.pinned);
      const full = (d.lines || []).length >= PAGE - 10, oldest = lines.reduce((m, l) => Math.min(m, Number(l.t_ms) || m), Infinity);
      if (filter === 'raids') lines = lines.filter(isRaid);
      /* AGENT is what an agent did to the game. The web board being switched on and off is ACCESS, a kind of its
         own: 199 switches never stand in front of the one Order the agent changed (W4). */
      if (filter === 'agent') lines = lines.filter(l => !isAccess(l));
      if (filter === 'access') lines = lines.filter(isAccess);
      /* A raid is never under the routine lines: the latest are drawn first, above the rest. */
      const top = filter === 'all' && !st.until ? lines.filter(isRaid).slice(0, 3) : [];
      const groups = foldLines(lines.filter(l => !top.includes(l))).slice(0, 60);
      const names = d.names || {};
      if (o.subject) { const me = d.me || account || {}, n = names[o.subject] || {}; subjectWord.textContent = me.player_id === o.subject ? 'YOURS' : K.up(n.name ? Shell.named(n.name, o.subject) : nameOf(o.subject) ? Shell.named(nameOf(o.subject), o.subject) : o.subject); }
      /* WHERE: who or whose, by name, and under it the id of a thing that has one of its own (a struct, a planet,
         a fleet): the id is never broken across lines. The row opens the dossier. A folded row that covers many
         says how many. */
      const whereWord = sub => { const w = idWord(sub.id, names); return w !== sub.id ? w : K.up(known.players[sub.id] || sub.label || sub.id); };
      const whereOf = l => l.subject || (l.door && OBJ.test(l.door.id || '') ? l.door : null);
      const where = (l, g) => {
        const sub = whereOf(l);
        if (g && g.rows.length > 1) {
          const ids = [...new Set(g.rows.map(x => (whereOf(x) || {}).id).filter(id => OBJ.test(id || '')))], kinds = [...new Set(ids.map(id => id.split('-')[0]))];
          if (ids.length > 1) return K.L(int(ids.length) + ' ' + (kinds.length === 1 && KIND_MANY[kinds[0]] ? KIND_MANY[kinds[0]] : 'PLACES'), 'hint');
        }
        if (sub && OBJ.test(sub.id || '')) {
          const w = whereWord(sub), name = w === sub.id ? '' : w.split(sub.id).join('').replace(/\s*·?\s*(PLANET|FLEET)?\s*$/, '').trim();
          const a = obj(sub.id, name || sub.id); a.title = sub.id; a.classList.add('sx-whole'); if (!name) a.firstChild.classList.add('in-id');
          if (!name || PLAYER.test(sub.id)) return a;
          const c = K.col(a, K.el('span', 'sui-text-label sui-text-hint in-id', sub.id)); c.classList.add('sx-flush', 'in-where');
          return c;
        }
        return sub && sub.kind === 'order' ? K.link(K.up(sub.label || sub.id), '#armada/orders/' + encodeURIComponent(String(sub.id).toLowerCase().replace(/\s+/g, '_'))) : el(K.up((sub && (sub.label || sub.id)) || '—'));
      };
      /* A folded row's Alpha is the sum over its lines, and under it over how many: its words are the newest line's. */
      const alphaCell = (v, n) => (v == null ? '' : n > 1 ? (c => { c.classList.add('sx-flush', 'in-sum'); return c; })(K.col(K.alpha(v), K.L('IN ' + int(n), 'hint'))) : K.alpha(v));
      const then = (l, g) => {
        const planet = isRaid(l) && raidPlanet(l);
        if (planet) return K.link('AFTER ACTION', '#lab/history/raid/' + planet);
        if (l.inverse && l.inverse.act) return K.link(/^redo$/i.test(l.inverse.label || '') ? 'REDO' : 'UNDO', () => undo(ctx, l, () => p.read()));
        if (l.door && l.door.kind === 'map' && OBJ.test(l.door.id || '')) return K.link('MAP', () => Shell.map(l.door.id));
        /* One count for a folded row: the ×N beside its words is the N this opens. */
        const more = g ? (g.rows.length > 1 ? g.rows.length : (l.lines || []).length) : 0;
        if (more) return K.L(st.open.has(g.key) ? 'HIDE' : 'SHOW ' + more, 'accent');
        /* The web board's switch leads to where it is set. */
        return isAccess(l) ? K.link('ACCESS', '#settings/settings/agents') : '';
      };
      const what = (l, n) => (n > 1 ? K.tight(sentence(l.words, lineTone(l), names), K.B('×' + n)) : sentence(l.words, lineTone(l), names));
      const sumOf = g => g.rows.reduce((a, x) => (moved(x) == null ? a : (a || 0) + moved(x)), null);
      /* ALPHA is a column only where a line on the page moved some (today: sweeps and sends). No other act has a
         cost on its line, so no other kind gets an empty column (M5). */
      const hasAlpha = groups.some(g => sumOf(g) != null) || top.some(l => moved(l) != null);
      const line = (l, g) => [K.name(K.whole(when(l.t_ms)), g && g.rows.length > 1 ? 'The last at ' + when(l.t_ms) : when(l.t_ms)), el(K.up(l.order || (l.actor === 'REGISTRY' ? 'SYSTEM' : l.actor) || '—'), 'hint'), what(l, g ? g.rows.length : 1), hasAlpha ? alphaCell(g ? sumOf(g) : moved(l), g ? g.rows.length : 1) : null, where(l, g), then(l, g)].filter(c => c !== null);
      const under = l => [K.L(when(l.t_ms), 'hint'), '', sentence(l.words, 'hint', names), hasAlpha ? alphaCell(moved(l)) : null, where(l, null), ''].filter(c => c !== null);
      const rows = [], of = [];
      for (const g of groups) {
        rows.push(line(g.head, g)); of.push(g);
        if (st.open.has(g.key)) for (const l of (g.rows.length > 1 ? g.rows : g.head.lines || [])) { rows.push(under(l)); of.push(null); }
      }
      const cols = hasAlpha ? [['WHEN', 12], ['BY', 10], ['WHAT', 38], ['ALPHA', 13], ['WHERE', 15], ['', 12]] : [['WHEN', 15], ['BY', 11], ['WHAT', 48], ['WHERE', 14], ['', 12]];
      const toggle = i => { const g = of[i]; if (!g || !(g.rows.length > 1 || (g.head.lines || []).length)) return; if (st.open.has(g.key)) st.open.delete(g.key); else st.open.add(g.key); p.paint(); };
      const shownLines = groups.reduce((n, g) => n + g.rows.length, 0) + top.length, shownRows = groups.length + top.length;
      /* The raids the app holds, for RAIDS: yours (MINE), or your armada's. Newest first. */
      const me = d.me || account || {}, mineOnly = o.scope === 'me';
      const heldRaids = d.held && Array.isArray(d.held.raids) ? d.held.raids.filter(r => r && PLANET.test(r.planet_id || '') && (mineOnly ? r.attacker === me.player_id || r.defender === me.player_id : ['attacker', 'defender', 'both'].includes(r.our_side))).sort((a, b) => (Number(b.updated_ms) || 0) - (Number(a.updated_ms) || 0)).slice(0, 40) : [];
      const whoCell = id => { if (!PLAYER.test(id || '')) return K.L('—', 'hint'); const w = idWord(id, names), a = obj(id, w); a.title = id; a.classList.add('sx-whole'); if (w === id) a.firstChild.classList.add('in-id'); return a; };
      const heldBox = heldRaids.length ? K.sec((mineOnly ? 'YOUR RAIDS HELD · ' : 'ARMADA RAIDS HELD · ') + heldRaids.length, wraps(K.table([['WHEN', 14], ['RAIDER', 20], ['ON', 20], ['PLANET', 20], ['RESULT', 14], ['ORE', 12]],
        heldRaids.map(r => [K.whole(r.live ? 'NOW' : when(r.updated_ms)), whoCell(r.attacker), whoCell(r.defender), K.place(r.planet_id, r.planet_name, { link: false }), K.whole(r.live ? 'UNDER WAY' : K.raidEnd(r.status).result, r.live ? 'warning' : K.raidTone(r.status, r.our_side)), r.status === 'raidSuccessful' && fin(r.seized_ore) ? int(r.seized_ore) : '—']),
        { onRow: i => Shell.go('#lab/history/raid/' + heldRaids[i].planet_id), label: 'Raids held' }))) : null;
      if (heldBox) heldBox.dataset.sec = 'RAIDS HELD';
      const out = [top.length ? K.sec('RAIDS · LATEST', wraps(K.table(cols, top.map(l => line(l, null))))) : null,
        rows.length ? wraps(K.table(cols, rows, { onRow: toggle })) : top.length || heldBox ? null : K.empty(d.none || (st.until ? 'NOTHING OLDER' : o.hour ? 'NOTHING IN THE LAST HOUR' : 'NOTHING RECORDED YET')),
        heldBox,
        K.flow(K.L(count(shownLines, 'LINE', 'LINES') + (shownRows < shownLines ? ' IN ' + count(shownRows, 'ROW', 'ROWS') : '') + (o.hour ? ' · LAST HOUR' : '') + (st.until ? ' · BEFORE ' + when(st.until + 1) : ''), 'hint'), o.fixed ? null : K.link('ACTS', '#lab/history/acts'), o.fixed ? null : K.link('LAST RAID', '#lab/history/raid'), K.sp(), st.until ? K.link('NEWEST', () => { st.until = null; st.open.clear(); p.read(); }) : null, full && Number.isFinite(oldest) ? K.link('OLDER', () => { st.until = oldest - 1; st.open.clear(); p.read(); }) : null)];
      /* A name the lines did not carry is asked about once; the next paint has it. */
      learnNames(ctx, () => p.paint());
      return out;
    }, 'READING HISTORY');
    const soon = throttle(ctx, 2000, () => { if (!st.until) p.read(true); });
    listen(ctx, 'feed-line', soon);
  }
  const BAD = new Set(['chain_error', 'timeout', 'bridge_error', 'rate_limited', 'work_failure', 'block_quota', 'failed', 'settle_failed']);
  const OUTCOME = { success: 'ACCEPTED', settle_failed: 'SETTLEMENT FAILED', block_quota: 'BLOCK LIMIT', chain_error: 'REFUSED' };
  const actName = a => words(String(a || '—').replace(/^\/structs\.structs\.Msg/, '').replace(/^\/.*\.Msg/, '').replace(/([a-z])([A-Z])/g, '$1 $2'));
  /* Whose act a row is (T14). A Cluster act is filed under the struct it signs for: the row then names the struct's
     owner first and the struct second; the id as recorded is the title. With nothing known the id is shown. */
  function actor(id, names) {
    if (!OBJ.test(id || '')) return K.L(id || '—');
    const n = (names && names[id]) || {}, kind = id.split('-')[0];
    if (kind === '1') { const a = obj(id, idWord(id, names)); a.title = id; a.classList.add('sx-whole'); return a; }
    const own = n.owner ? K.up(Shell.named(n.owner_name || n.owner, n.owner)) : '', what = (n.type ? K.structName(n.type, true) : KIND[kind] || 'OBJECT') + ' ' + id;
    const a = obj(n.owner || id, own || what); a.title = id; a.classList.add('sx-whole');
    return own ? K.col(a, K.whole(what, 'hint')) : a;
  }
  function acts(ctx) {
    ctx.host.append(head('HISTORY', '#lab/history', K.L('ACTS'), K.sp(), chip('ISSUES', ui.issues, () => { ui.issues = !ui.issues; Shell.go(location.hash); })));
    pane(ctx, () => S.transactionHistory(200), d => {
      const all = d.history || [], rows = (ui.issues ? all.filter(h => h.outcome !== 'success' && h.outcome !== 'skipped') : all).slice(0, 60);
      return [d.history_error ? K.failed(d.history_error) : null,
        rows.length ? wraps(K.table([['WHEN', 13], ['WHO', 20], ['ACT', 27], ['ORDER', 12], ['RESULT', 28]], rows.map(h => [when(h.ts_ms), actor(h.player_id, d.names), K.whole(actName(h.action)), el(K.up((h.order && h.order.name) || '—'), 'hint'),
          BAD.has(h.outcome) ? K.whole(K.up(h.translated || h.raw_error || OUTCOME[h.outcome] || h.outcome), 'destructive') : el(OUTCOME[h.outcome] || words(h.outcome), h.outcome === 'success' ? 'primary' : 'hint')]),
        { onRow: i => receipt(ctx, rows[i]) })) : d.history_error ? null : K.empty(ui.issues ? 'NO ISSUES RECORDED' : 'NO ACTS RECORDED YET'),
        K.tight(K.L(rows.length + ' OF ' + all.length, 'hint'))];
    }, 'READING ACTS');
  }
  function receipt(ctx, h) {
    Shell.float({ w: 320, h: 300, scrim: true, render(fit, close) {
      const body = K.col();
      fit.append(K.sec(actName(h.action), K.kv('WHEN', when(h.ts_ms)), K.kv('WHO', h.player_id || '—'), K.kv('ATTEMPT', int(h.attempt)), K.kv('RESULT', OUTCOME[h.outcome] || words(h.outcome), BAD.has(h.outcome) ? 'destructive' : 'primary'), K.kv('TOOK', fin(h.duration_ms) ? int(h.duration_ms) + ' MS' : '—'), h.translated || h.raw_error ? K.T(h.translated || h.raw_error) : null),
        body, K.sp(), K.row(K.sp(), K.btn('DONE', 'secondary', close)));
      if (!/^[0-9A-Fa-f]{64}$/.test(h.tx_hash || '')) return void body.append(K.empty('NO CHAIN RECEIPT'));
      body.append(K.loading('READING THE RECEIPT'));
      S.transactionReceipt(h.tx_hash).then(r => { if (!body.isConnected) return; body.replaceChildren(K.sec('RECEIPT', K.kv('BLOCK', int(r.height)), K.kv('GAS', int(r.gas_used)), K.kv('CODE', int(r.code), Number(r.code) ? 'destructive' : 'primary'), el(K.up(r.hash), 'hint'), r.error ? K.T(r.error) : null)); },
        e => { if (body.isConnected) body.replaceChildren(K.failed(why(e))); });
    } });
  }
  /* One raid, after the fact. The planet's record holds every fleet that came and went in the week: the owner's own
     fleet coming home, and earlier raids. `raid` (viz.rs newest_raid) names the newest raid's fleet and when it ran:
     it begins at the RAIDING fleet's arrival, and only what happened inside it is this raid. */
  function afterAction(ctx, planet) {
    if (planet && !PLANET.test(planet)) return void ctx.host.append(head('HISTORY', '#lab/history'), K.failed('Not a planet id'));
    const p = pane(ctx, () => S.timeline(planet ? { window: '7d', scope: 'armada', planet } : { window: '7d', scope: 'armada' }), d => {
      setTimeout(() => { if (ctx.alive()) learnNames(ctx, () => p.paint()); }, 0);
      const raid = d.raid || null, names = d.names || {}, where = d.planet || planet;
      const lo = raid && fin(raid.from_ms) ? Number(raid.from_ms) : raid && fin(raid.after_ms) ? Number(raid.after_ms) + 1 : -Infinity, hi = raid && fin(raid.to_ms) ? Number(raid.to_ms) : Infinity;
      const inRaid = t => Number(t) >= lo && Number(t) <= hi;
      const marks = (d.lanes || []).flatMap(l => (l.marks || []).map(m => Object.assign({ ambit: l.ambit }, m))).filter(m => inRaid(m.t_ms)).sort((a, b) => a.t_ms - b.t_ms);
      const ends = (d.ends || []).filter(e => inRaid(e.t_ms)), end = ends.slice().sort((a, b) => b.t_ms - a.t_ms)[0];
      const fleets = (d.fleet || []).filter(f => inRaid(f.t_ms)), proofs = (d.proof || []).filter(pr => inRaid(pr.from_ms));
      /* Who: a name where one is known (the id stays in the title and opens the dossier), else the id. */
      const pname = id => { const n = (names.players || {})[id] || known.players[id] || nameOf(id); return n ? K.up(Shell.named(n, id)) : String(id || '—'); };
      const gname = id => (id ? K.up(nameOf(id) || (names.guilds || {})[id] || id) : '');
      const who = id => { if (!PLAYER.test(id || '')) return K.L('—'); const a = obj(id, pname(id)); a.title = id; return a; };
      const raider = (raid && raid.raider) || (end && end.raider), defender = (raid && raid.defender) || (end && end.defender), owner = d.planet_owner || defender;
      const side = (raid && raid.side) || (end && end.side) || 'neither';
      /* TEST IN SIM carries this raid over: its planet, and its raider when one is named (the simulator's raid mode). */
      const simRoute = PLANET.test(where || '') ? '#sim/raid/' + where + (PLAYER.test(raider || '') ? '/' + raider : '') : '#sim';
      const live = !!(raid && raid.live);
      const result = end ? K.B(K.raidEnd(end.status).result, end.outcome === 'landed' && end.side === 'us' || end.outcome !== 'landed' && end.side === 'them' ? 'solid' : end.side === 'neither' ? 'default' : 'destructive') : K.B(live ? 'UNDER WAY' : 'NO END YET', 'warning');
      const guildOf = g => (g ? K.link(gname(g), () => Shell.dossier(g), 'hint') : null);
      const back = head('HISTORY', '#lab/history', K.L('RAID'), who(raider), guildOf(raid && raid.raider_guild), K.L('ON', 'hint'), who(defender), guildOf(raid && raid.defender_guild), result);
      if (!marks.length && !end && !fleets.length && !raid) return [head('HISTORY', '#lab/history', K.L('RAID'), where ? K.place(where, (names[where] || {}).name, { link: () => Shell.dossier(where), says: 'Open ', room: true }) : K.L('—')), K.empty('NO RAID IN THE RECORD')];
      const people = K.flow(K.L('PLANET', 'hint'), where ? K.place(where, (names[where] || {}).name, { link: () => Shell.dossier(where), says: 'Open ', room: true }) : K.L('—'), owner && owner !== defender ? K.L('OWNER', 'hint') : null, owner && owner !== defender ? who(owner) : null,
        owner && owner !== defender && d.planet_owner_guild ? guildOf(d.planet_owner_guild) : null, raid && raid.fleet ? K.L('RAIDING FLEET', 'hint') : null, raid && raid.fleet ? K.el('span', 'sui-text-label in-id', raid.fleet) : null);
      /* Losses, both ways, by struct: a target destroyed, a blocker destroyed in front of a shot, and an attacker
         destroyed by the answer to its own volley (a counter, the planet's cannon). `ours` is the side in scope. */
      const lost = { us: new Map(), them: new Map() }, other = sd => (sd === 'us' ? 'them' : 'us');
      const lose = (sd, id, type, how, t) => { const key = id || type || 'unknown-' + lost[sd].size; if (!lost[sd].has(key)) lost[sd].set(key, { id, type, how, t }); };
      for (const m of marks) {
        const firing = m.side === 'us' ? 'us' : 'them';
        if (m.destroyed) lose(other(firing), m.target_struct, m.target_type, '', m.t_ms);
        if (m.blocker_destroyed) lose(other(firing), m.blocker_struct, m.blocker_type, 'BLOCKING', m.t_ms);
        if (m.attacker_destroyed) lose(firing, m.attacker_struct, m.attacker_type, 'RETURN FIRE', m.t_ms);
      }
      const fleet = new Map();
      const hull = (id, type) => { const key = id || type; if (!fleet.has(key)) fleet.set(key, { id, type, shots: 0, damage: 0 }); return fleet.get(key); };
      for (const m of marks) {
        if (m.side === 'us') { const h = hull(m.attacker_struct, m.attacker_type); h.shots++; if (fin(m.hp_before) && fin(m.hp_after)) h.damage += Math.max(0, m.hp_before - m.hp_after); }
        else { hull(m.target_struct, m.target_type); if (m.blocker_struct) hull(m.blocker_struct, m.blocker_type); }
      }
      const hulls = [...fleet.values()], beats = [];
      const fleetWord = f => { const o = f.owner && (names.players || {})[f.owner]; return (o ? K.up(Shell.named(o, f.owner)) + ' · ' : '') + 'FLEET ' + f.fleet; };
      for (const f of fleets) beats.push([f.t_ms, fleetWord(f) + ' ' + K.up(f.kind), '']);
      for (const pr of proofs) { beats.push([pr.from_ms, 'RAID PROOF STARTED', '']); if (pr.to_ms && !pr.live) beats.push([pr.to_ms, 'RAID PROOF FINISHED', '']); }
      for (const [sd, list] of Object.entries(lost)) for (const x of list.values()) beats.push([x.t, (sd === 'us' ? 'LOST OUR ' : 'DESTROYED THEIR ') + (x.type ? K.structName(x.type) : 'STRUCT') + (x.id ? ' ' + x.id : '') + (x.how ? ' · ' + x.how : ''), sd === 'us' ? 'warning' : '']);
      for (const e of ends) beats.push([e.t_ms, K.raidEnd(e.status).result + (fin(e.seized_ore_g) ? ' · ' + int(e.seized_ore_g) + ' ORE TAKEN' : ''), '']);
      beats.sort((a, b) => a[0] - b[0]);
      /* Each day the raid touched is named once, above its first line; the lines under it carry the time alone. */
      const hm = ms => { const t = new Date(Number(ms)); return String(t.getHours()).padStart(2, '0') + ':' + String(t.getMinutes()).padStart(2, '0'); };
      const story = []; let seen = '';
      for (const b of beats.slice(0, 40)) {
        const dd = day(b[0]);
        if (dd !== seen) { story.push(K.L(dd, 'hint')); seen = dd; }
        const line = K.tight(K.L(hm(b[0]), 'hint'), K.whole(b[1], b[2])); line.style.alignItems = 'flex-start';
        story.push(line);
      }
      const took = raid && fin(raid.took_ms) ? K.span(Number(raid.took_ms) / 1000) : live && fin(raid.from_ms) ? K.ago(Number(raid.from_ms)) : '—';
      const onUs = side === 'them';
      return [back, people,
        K.grid(4, K.stat('ORE TAKEN', end && fin(end.seized_ore_g) ? int(end.seized_ore_g) : '—', side === 'us' ? 'BY US' : onUs ? 'FROM US' : '', onUs ? 'destructive' : 'primary'), K.stat(live ? 'RUNNING' : 'TOOK', took, raid && raid.from === 'first_shot' ? 'FROM THE FIRST SHOT' : ''),
          K.stat('YOU LOST', int(lost.us.size), 'STRUCTS', lost.us.size ? 'warning' : ''), K.stat('THEY LOST', int(lost.them.size), 'STRUCTS', lost.them.size ? 'primary' : '')),
        K.grid(2,
          K.sec('YOUR FLEET', hulls.length ? wraps(K.table([['STRUCT', 38], ['SHOTS', 17], ['DAMAGE', 21], ['END', 24]], hulls.map(h => { const gone = lost.us.get(h.id || h.type); return [K.whole((h.type ? K.structName(h.type) : 'STRUCT') + (h.id ? ' ' + h.id : '')), int(h.shots), int(h.damage), gone ? K.B('LOST', 'destructive') : K.B('ALIVE')]; }))) : K.empty('NO SHOTS RECORDED')),
          K.sec('HOW IT WENT', story.length ? story : K.empty('NO BEATS RECORDED'))),
        K.flow(where ? K.link('WATCH ON THE MAP', () => Shell.map(where)) : null, K.link('TEST IN SIM', simRoute), where ? K.link('THIS PLANET', () => Shell.dossier(where)) : null)];
    }, 'READING THE RAID');
  }

  /* ── The room ────────────────────────────────────────────────────────── */
  /* An object's page is no tab of Intel: it opens over whatever room is in front (shell.js, dossier.js). */
  const OWNS = { charts: 'stats', grass: 'stats', operations: 'history', sound: 'stats', trace: 'stats' };
  /* The words History writes a line in, for the other pages that show the same lines (the dossier's RECENT). */
  window.IntelWords = { said, sentence, fold: foldLines};
  Shell.register('lab', {
    title: 'Intel',
    about: 'stats, history',
    subs: [['stats', 'STATS'], ['history', 'HISTORY']],
    owns: part => OWNS[part] || null,
    render(ctx) {
      const r = ctx.rest;
      /* The sounds, the live stream and the charts are System's: their old addresses go there. */
      const p = location.hash.replace(/^#/, '').split('/').slice(1), to = p[0] === 'sound' || p[0] === 'trace' ? 'settings/settings/sound' : p[0] === 'grass' ? 'settings/' + (p[1] === 'watches' ? 'settings/alerts' : 'signals')
        : p[0] === 'charts' || (p[0] === 'stats' && p[1] === 'charts') ? ['settings/signals', ...p.slice(p[0] === 'stats' ? 1 : 0)].join('/') : null;
      if (to) return void setTimeout(() => { if (ctx.alive()) { try { history.replaceState(history.state, '', '#' + to); } catch (e) { return Shell.go('#' + to); } ctx.refresh(); } }, 0);
      if (ctx.sub === 'stats') return r[0] === 'contest' ? contest(ctx) : stats(ctx);
      return history(ctx);
    },
  });
})();
