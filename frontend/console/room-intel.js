/* Structs Desktop — Intel: game stats, telemetry, the GRASS stream, history, the service record.
 *
 * Routes (the root is `lab`, the rail calls it INTEL):
 *   #lab/stats[/galaxy|economy|engine|best]     game stats (mcp_game_stats_snapshot)
 *   #lab/stats/charts[/saved/<name>]            chart builder, one saved chart   (also #lab/charts…)
 *   #lab/stats/charts/providers/<10-a,10-b>     provider rates side by side
 *   #lab/stats/contest                          Sector Blitz, only while a contest runs
 *   #lab/telemetry[/join|learn|stay|leaving]    cohorts, real players only       (also #lab/growth/…)
 *   #lab/telemetry/data[/history]               data health                      (also #lab/network[/history])
 *   #lab/grass[/watches]                        live frames; what tells you
 *   #lab/history[/me|armada|guild]              what happened                    (also #lab/operations/…)
 *   #lab/history/hour                           what changed in the last hour
 *   #lab/history/acts                           every signed act and its result
 *   #lab/history/raid[/<planet>]                after action: one raid
 *   #lab/record[/<player>]                      service record
 *   #lab/record/hulls[/<player>]                hull tally
 *   #lab/lookup[/find/<q>|/object/<id>]         find a player, read one object
 *   #lab/sound, #lab/trace                      → #settings/sound
 *
 * Absent is not zero: a reading the backend did not send is drawn as —.
 */
(function () {
  'use strict';
  const K = window.Kit, Shell = window.Shell, S = window.ConsoleServices;
  const plainDossier = Shell.dossier;
  const OBJ = /^\d{1,2}-\d{1,9}$/, PLAYER = /^1-\d{1,9}$/, PLANET = /^2-\d{1,9}$/;
  const KIND = { 0: 'GUILD', 1: 'PLAYER', 2: 'PLANET', 3: 'REACTOR', 4: 'SUBSTATION', 5: 'STRUCT', 6: 'ALLOCATION', 7: 'INFUSION', 9: 'FLEET', 10: 'PROVIDER', 11: 'AGREEMENT' };
  const ui = { best: 'alpha', tw: '30', bucket: '', week: '', grass: 'all', hist: 'all', quiet: 40, issues: false, hulls: 'combat', hullPage: 0, health: '24h',
    chart: { from: 'armada', metric: 'ore_mined', window: 604800, mode: 'line', player: '' } };

  /* ── Small pieces ────────────────────────────────────────────────────── */
  const fin = v => v != null && v !== '' && typeof v !== 'boolean' && Number.isFinite(Number(v));
  const int = v => (fin(v) ? Math.round(Number(v)).toLocaleString('en-US') : '—');
  const big = v => (fin(v) ? K.num(v) : '—');
  const short = v => (fin(v) && Math.abs(Number(v)) >= 10000 && Math.abs(Number(v)) < 1e5 ? (Number(v) / 1e3).toFixed(1) + 'K' : big(v));
  /* An Alpha amount that arrives in μAlpha: the figure and the α mark (K.alpha), or — when there is no reading. */
  const alpha = (u, t) => (fin(u) ? K.alpha(Number(u) / 1e6, t) : '—');
  /* A tile whose large figure is Alpha: the display number, then the mark that keeps its case. */
  function alphaStat(label, v, sub, t) {
    const b = K.stat(label, fin(v) ? short(v) : '—', sub, t);
    if (fin(v)) { const m = K.el('span', 'sx-a', '\u03b1'); m.setAttribute('aria-hidden', 'true'); b.children[1].append(m); b.children[1].setAttribute('aria-label', short(v) + ' Alpha'); }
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
  const rate = r => (fin(r) ? Math.round(Number(r) * 100) + '%' : '—');
  const val = r => (r && r.status === 'fulfilled' ? r.value : null);
  const why = e => String((e && e.message) || e || 'Unavailable').replace(/^Guild API \d+ \S+: /, '');
  const words = s => K.up(String(s == null ? '' : s).replace(/[_.]+/g, ' ').trim());
  const state = s => words(String(s == null ? '' : s).replace(/([a-z])([A-Z])/g, '$1 $2'));
  const el = (text, t) => { const l = K.L(text, t); l.classList.add('el'); if (text) l.title = String(text); return l; };
  /* A cell that gives way with an ellipsis at a width, so its table never scrolls sideways. */
  const clipped = (text, px, t) => { const l = el(text, t); l.style.display = 'block'; l.style.maxWidth = px + 'px'; return l; };
  function when(ms) {
    if (!fin(ms)) return '—';
    const d = new Date(Number(ms)), now = new Date();
    const hm = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    if (d.toDateString() === now.toDateString()) return hm;
    return K.up(d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })) + ' ' + hm;
  }
  const day = ms => (fin(ms) ? K.up(new Date(Number(ms)).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })) : '—');
  /* A length of time the one way the kit writes it (45 S · 9 MIN · 3 H · 64 D). */
  const span = sec => (fin(sec) ? K.span(sec) : '—');
  /* A label that wraps between words instead of being cut. */
  const wrap = (text, t) => { const l = K.L(text, t); l.style.whiteSpace = 'normal'; l.style.overflowWrap = 'anywhere'; l.style.minWidth = '0'; return l; };
  /* A read that has not answered in `ms` settles as a failure with a retry: no part of a screen reads forever. */
  const within = (promise, ms, what) => new Promise((ok, no) => { const t = setTimeout(() => no(new Error(what + ' did not answer in ' + K.span(ms / 1000).toLowerCase())), ms); Promise.resolve(promise).then(v => { clearTimeout(t); ok(v); }, e => { clearTimeout(t); no(e); }); });
  const chip = K.chip, chips = K.chips;
  /* A count with its noun in the right number: 1 GUILD, 3 GUILDS. */
  const count = (n, one, many) => int(n) + ' ' + (Number(n) === 1 ? one : many);
  /* A server address, a URL or a file path, in its own case (a path is case-sensitive) and whole: it wraps, never cut. */
  const address = (text, t) => { const a = K.P(String(text == null || text === '' ? '—' : text), t); a.dataset.asWritten = '1'; return a; };
  const head = (backText, backHash, ...kids) => K.row(K.back(backText, backHash), ...kids);
  const meter = (name, value, pct, color) => K.col(K.tight(K.L(name), K.sp(), K.L(value, 'hint')), K.bar(pct == null ? 0 : pct, color));
  /* A table whose rows are PEOPLE: the row opens that person, and it ends with the map of their planet (when the row
     names one) and the message door. */
  /* "NAME 1-N"; while names are hidden (M-22) another player is their id alone. */
  const person = (name, id) => { const n = Shell.named(name || '', id); return n && n !== id ? n + ' ' + id : String(id || ''); };
  const peopleRows = list => ({ onRow: i => Shell.dossier(list[i].player_id), doors: (r, i) => K.personDoors(list[i].player_id, list[i].planet_id, list[i].name || list[i].username) });
  /* A found player's guild: its name (or its tag) where one is known, the id on the title; the id alone when not. */
  function guildCell(pl) {
    const id = pl.guild_id || '', nm = pl.guild_name || known.guilds[id] || pl.guild_tag || pl.tag || '';
    if (!id) return '—';
    const l = K.L(K.up(nm || id)); l.classList.add('el'); if (nm) l.title = nm + ' · ' + id;
    return l;
  }
  const obj = (id, label) => (OBJ.test(id || '') ? K.link(label || id, () => Shell.dossier(id)) : K.L(label || id || '—'));
  const stage = (name, n, sub, t) => K.stat(name, n, sub, t);
  /* A table whose columns keep their share of the width: long cells end in an ellipsis instead of pushing sideways. */
  function fit(wrap) {
    const t = wrap.firstChild;
    t.style.tableLayout = 'fixed';
    for (const c of t.querySelectorAll('th, td')) { c.style.overflow = 'hidden'; c.style.textOverflow = 'ellipsis'; }
    return wrap;
  }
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
    foot.dataset.chartScale = '1';
    return [plot(vals, kind, h, color, label), foot];
  }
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
    ctx.host.append(chips(...STAT_VIEWS.map(([id, label]) => chip(label, id === view, '#lab/stats' + (id === 'overview' ? '' : '/' + id))), blitz, K.sp(), K.link('CHARTS', '#lab/stats/charts')));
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
    if (view === 'best') acct().then(() => p.paint());
    if (view === 'economy') pane(ctx, () => S.raids(), raidsNow, 'READING RAIDS');
  }
  const ring = (s, key) => (s.series || []).map(p => (p ? p[key] : null));
  const last = vals => { const v = clean(vals); return v.length ? v[v.length - 1] : null; };
  function week(s, key) {
    const rows = (s.history && s.history[key]) || [], out = [];
    for (const r of rows) { if (fin(r && r.sum)) out.push(Number(r.sum)); else if (out.length) out.push(out[out.length - 1]); }
    return out;
  }
  const STAT_DRAW = {
    overview(s) {
      const t = s.totals || {}, live = s.liveness || [], hours = live.map(r => r && r.live_1h), days = live.map(r => r && r.live_24h), h = 54, blocks = 'LAST ' + int((s.series || []).length) + ' BLOCKS', wattText = v => K.watts(v).textContent;
      return [K.grid(3,
        card('ACTS PER BLOCK', int(last(ring(s, 'chain_tx'))), 'NOW', scaled(ring(s, 'chain_tx'), 'line', h, null, 'Chain acts per block', blocks)),
        card('PLAYERS ACTIVE', int(t.live_24h), 'TODAY', scaled(hours.slice(-24), 'bars', h, null, 'Players active per hour', 'LAST ' + Math.min(24, hours.length) + ' H')),
        card('RAIDS', int(t.raids_active), 'LIVE NOW', scaled(ring(s, 'raids'), 'line', h, 'accent-destructive', 'Raids live at each block', blocks)),
        card('ALPHA SENDS / BLOCK', int(last(ring(s, 'transfers'))), 'NOW', scaled(ring(s, 'transfers'), 'line', h, 'accent-secondary', 'Alpha sends per block', blocks)),
        card('STRUCTS', short(t.structs_total), 'NOW', scaled(ring(s, 'structs'), 'line', h, null, 'Structs in the galaxy', blocks, short)),
        card('POWER DRAWN', K.watts(t.structs_draw), 'GALAXY', scaled(week(s, 'structs_load').length > 1 ? week(s, 'structs_load') : ring(s, 'draw'), 'line', h, null, 'Power drawn by structs', week(s, 'structs_load').length > 1 ? '7 DAYS' : blocks, wattText)),
        card('PLAYERS ACTIVE · 7 DAYS', int(last(days)), 'A DAY', scaled(days, 'line', h, null, 'Players active a day over 7 days', '7 DAYS')),
        card('STORED ORE · 7 DAYS', short(last(week(s, 'ore'))), 'AT RISK', scaled(week(s, 'ore'), 'line', h, 'text-warning', 'Stored ore over 7 days', '7 DAYS', short)),
        card('COMBAT / BLOCK', int(last(ring(s, 'combat'))), 'NOW', scaled(ring(s, 'combat'), 'bars', h, 'accent-destructive', 'Combat per block', blocks))),
      K.flow(K.L('HERE THIS HOUR', 'hint'), K.L(int(t.live_1h), 'primary'), K.L('TODAY', 'hint'), K.L(int(t.live_24h)), K.L('KNOWN', 'hint'), K.L(int(t.players_known)), K.L('STRUCTS DESTROYED TODAY', 'hint'), K.L(int(t.destroyed_24h)), K.sp(), K.L('BLOCK ' + int(s.block_height), 'hint'))];
    },
    galaxy(s) {
      const t = s.totals || {}, ours = last(ring(s, 'our_tx')), all = last(ring(s, 'chain_tx')), blocks = 'LAST ' + int((s.series || []).length) + ' BLOCKS';
      return [tightGrid(6, K.stat('PLAYERS', short(t.players)), K.stat('GUILDS', int(t.guilds)), K.stat('PLANETS', short(t.planets_total)), K.stat('FLEETS', short(t.fleets_total), fin(t.fleets_away_now) ? int(t.fleets_away_now) + ' AWAY' : ''), K.stat('STRUCTS', short(t.structs_total)), K.stat('DESTROYED', int(t.destroyed_24h), 'STRUCTS · TODAY')),
        K.grid(3,
          card('CHAIN ACTS / BLOCK', int(all), 'NOW', scaled(ring(s, 'chain_tx'), 'line', 36, null, 'Chain acts per block', blocks)),
          card('OURS / BLOCK', int(ours), pctOf(ours, all), scaled(ring(s, 'our_tx'), 'line', 36, 'accent-secondary', 'Our acts per block', blocks)),
          card('LIVE RAIDS', int(t.raids_active), 'NOW', scaled(ring(s, 'raids'), 'line', 36, 'accent-destructive', 'Raids live at each block', blocks)),
          card('ALPHA SENDS / BLOCK', int(last(ring(s, 'transfers'))), 'NOW', scaled(ring(s, 'transfers'), 'line', 36, null, 'Alpha sends per block', blocks)),
          card('COMBAT / BLOCK', int(last(ring(s, 'combat'))), 'NOW', scaled(ring(s, 'combat'), 'bars', 36, 'accent-destructive', 'Combat per block', blocks)),
          card('GAME EVENTS / BLOCK', int(last(ring(s, 'events'))), 'NOW', scaled(ring(s, 'events'), 'line', 36, null, 'Game events per block', blocks))),
        K.flow(K.L('HERE THIS HOUR', 'hint'), K.L(int(t.live_1h), 'primary'), K.L('TODAY', 'hint'), K.L(int(t.live_24h)), K.L('NEW · 7 DAYS', 'hint'), K.L(int(t.new_players_7d)), K.sp(), K.link('CHART ANY OF THESE', '#lab/stats/charts'))];
    },
    economy(s) {
      const blocks = 'LAST ' + int((s.series || []).length) + ' BLOCKS', wattText = v => K.watts(v).textContent, t = s.totals || {}, withOre = t.planets_with_ore, dry = t.planets_exhausted, grid = power(t.player_capacity), drawn = power(t.structs_draw);
      /* Four tiles across the whole room, each a short number with its unit on the line under it. */
      const tiles = tightGrid(4, K.stat('ORE IN GROUND', short(t.ground_ore), 'ORE'), K.stat('STORED ORE', short(t.stored_ore), 'ORE · AT RISK', 'warning'), alphaStat('ALPHA INFUSED', fin(t.total_alpha) ? Number(t.total_alpha) / 1e6 : null, 'GALAXY'),
        K.stat('GRID', grid[0], [grid[1], drawn[1] ? 'DRAWN ' + drawn[0] + drawn[1] : ''].filter(Boolean).join(' · ')));
      const eco = K.grid(2, card('STORED ORE · 7 DAYS', short(last(week(s, 'ore'))), '', scaled(week(s, 'ore'), 'line', 44, 'text-warning', 'Stored ore over 7 days', '7 DAYS', short)),
        card('STRUCTS DRAW · 7 DAYS', K.watts(last(week(s, 'structs_load'))), '', scaled(week(s, 'structs_load'), 'line', 44, null, 'Power drawn by structs over 7 days', '7 DAYS', wattText)));
      const side = K.stack(
        K.sec('RAID PRESSURE', K.kv('LIVE NOW', int(t.raids_active), Number(t.raids_active) > 0 ? 'destructive' : ''), K.kv('FLEETS AWAY', int(t.fleets_away_now)), K.kv('ON STATION', int(t.fleets_on_station)),
          scaled(ring(s, 'raid_starts'), 'bars', 36, 'accent-destructive', 'Raids armed per block', blocks), K.link('ALL LIVE RAIDS', '#armada/raids')),
        K.sec('ORE', K.kv('WITH ORE', int(withOre)), fin(withOre) && fin(dry) ? K.kv('PLANETS', int(Number(withOre) + Number(dry))) : null, K.kv('RIGS MINING', int(t.rigs_mining)), K.kv('RIGS REFINING', int(t.rigs_refining))));
      return [tiles, K.grid('minmax(0, 1fr) 200px', eco, side)];
    },
    engine(s) {
      const blocks = 'LAST ' + int((s.series || []).length) + ' BLOCKS', t = s.totals || {}, cap = last(ring(s, 'gate_cap')), flight = last(ring(s, 'gate_in_flight')), levels = Array.isArray(t.charge_levels) ? t.charge_levels : null;
      const left = K.stack(
        tightGrid(4, stage('QUEUED', int(last(ring(s, 'gate_queued'))), 'TO SIGN'), stage('IN FLIGHT', int(flight), fin(cap) ? 'OF ' + int(cap) : ''), stage('WAITING', int(last(ring(s, 'pool_pending'))), 'PROOFS'), stage('RUNNING', int(last(ring(s, 'pool_running'))), 'PROOFS', 'primary')),
        K.grid(2, card('OURS / BLOCK', int(last(ring(s, 'our_tx'))), pctOf(last(ring(s, 'our_tx')), last(ring(s, 'chain_tx'))), scaled(ring(s, 'our_tx'), 'line', 40, 'accent-secondary', 'Our acts per block', blocks)),
          card('PROOFS SOLVED / BLOCK', int(last(ring(s, 'proofs'))), 'NOW', scaled(ring(s, 'proofs'), 'bars', 40, null, 'Proofs solved per block', blocks)),
          card('SIGNING QUEUE', int(last(ring(s, 'gate_queued'))), 'QUEUED', scaled(ring(s, 'gate_queued'), 'line', 40, 'text-warning', 'Signing queue depth', blocks)),
          card('ORE CYCLES / BLOCK', int(last(ring(s, 'mine_starts'))), 'MINE', scaled(ring(s, 'mine_starts'), 'bars', 40, null, 'Ore cycles per block', blocks))));
      const right = K.stack(
        K.sec('WHAT LIMITS US', K.kv('SIGNING', fin(flight) && fin(cap) ? int(flight) + ' OF ' + int(cap) : '—', fin(flight) && fin(cap) && Number(flight) >= Number(cap) ? 'warning' : 'primary'), K.kv('QUEUED', int(last(ring(s, 'gate_queued')))), K.kv('PROOFS WAITING', int(last(ring(s, 'pool_pending')))), K.link('SIGNING', '#settings/status/signing'), K.link('WORK', '#cluster/engine')),
        K.sec('OURS BY CHARGE', levels ? [K.bars(levels.map(v => Number(v) || 0), 36, null, 'Our players by charge level'), K.tight(K.L('0', 'hint'), K.sp(), K.L('5', 'hint'))] : K.empty('NOT READ YET')));
      return K.grid('minmax(0, 1fr) 200px', left, right);
    },
    best(s) {
      const energy = new Map((s.guild_energy || []).map(e => [e.guild_id, e]));
      const guilds = (s.guilds || []).slice(0, 10), me = account || {};
      const metric = ['alpha', 'ore', 'structs_load'].includes(ui.best) ? ui.best : 'alpha';
      const players = ((s.players_top && s.players_top[metric]) || []).slice(0, 12);
      const show = v => (metric === 'alpha' ? alpha(v) : metric === 'ore' ? big(v) : K.watts(v));
      const mine = (id, text) => (id && id === me.player_id || id && id === me.guild_id ? el(text, 'primary') : el(text));
      /* A guild's finished planets are counted by the slow tier. Until one guild has a count, every row carries the
         engine's placeholder: the column is left out rather than drawn as a row of zeros. */
      const counted = guilds.some(g => fin(g.planets_complete) && Number(g.planets_complete) > 0);
      const cols = [['GUILD', counted ? 30 : 38], ['MEMBERS', counted ? 16 : 20], counted ? ['PLANETS DONE', 18] : null, ['CAPACITY', counted ? 16 : 20], ['ALPHA INFUSED', counted ? 20 : 22]].filter(Boolean);
      return [
        K.sec('BEST GUILDS', guilds.length ? K.table(cols,
          guilds.map(g => [mine(g.guild_id, K.up(g.name || g.guild_id)), int(g.members), counted ? int(g.planets_complete) : null, energy.has(g.guild_id) ? K.watts(energy.get(g.guild_id).capacity) : '—', alpha(g.alpha)].filter(c => c !== null)),
          { onRow: i => Shell.dossier(guilds[i].guild_id) }) : K.empty('NO GUILDS READ YET')),
        K.sec('BEST PLAYERS', players.length ? K.table([['', 8], ['PLAYER', 36], ['GUILD', 32], [metric === 'alpha' ? 'ALPHA HELD' : metric === 'ore' ? 'ORE' : 'POWER', 24]],
          players.map(r => ['#' + int(r.rank), mine(r.player_id, K.up(person(r.username, r.player_id))), el(K.up(r.guild_name || '—')), show(r.value)]),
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

  /* ── Chart builder ───────────────────────────────────────────────────── */
  const WINDOWS = [[86400, '24 H'], [604800, '7 D'], [2592000, '30 D']];
  const FROMS = [['galaxy', 'THE GALAXY'], ['guild', 'MY GUILD'], ['armada', 'MY ARMADA'], ['me', 'ME'], ['player', 'ONE PLAYER']];
  /* The words after a chart's figure. An Alpha figure carries its own mark (K.alpha), so its unit is only what it is per. */
  const unitWord = u => ({ power: 'W', mw: 'W', alpha: '', ore: 'ORE', rate: '/ KW / DAY', ratio: '/ TOKEN', pct: '%' }[u] || '');
  const plain = v => (Number(v) % 1 && Math.abs(Number(v)) < 100 ? Number(v).toFixed(2) : K.num(v));
  /* A chart reading: text, or for an Alpha unit the K.alpha node. */
  function reading(v, unit, t) {
    if (!fin(v)) return '—';
    if (unit === 'power' || unit === 'mw') return K.watts(v).textContent;
    if (unit === 'alpha') return alpha(v, t);
    if (unit === 'rate' || unit === 'ratio') return K.alpha(Number(v), t, { exact: Math.abs(Number(v)) < 1 });
    return plain(v);
  }
  const shown = (v, t) => (v && v.nodeType ? v : K.L(v, t));
  function seriesCard(s, res, mode, windowS) {
    if (!s || s.error) return K.sec(K.up((s && (s.label || s.metric)) || 'SERIES'), K.failed((s && s.error) || 'Series unavailable'));
    const vals = clean(s.values), unit = unitWord(s.unit), label = WINDOWS.find(w => w[0] === Number(windowS));
    if (!vals.length) return K.sec(K.up(s.label || s.metric), K.empty('NO SAMPLES IN THIS WINDOW'));
    return K.sec(K.up(s.label || s.metric) + (label ? ' · ' + label[1] : ''),
      K.row((r => (r.nodeType ? K.add(K.D(''), [r]) : K.D(r)))(reading(s.last != null ? s.last : vals[vals.length - 1], s.unit)), K.L(unit ? unit + ' · LAST' : 'LAST', 'hint'), K.sp(), K.L(int(s.samples_in_window) + ' SAMPLES', 'hint')),
      vals.length > 1 ? (mode === 'bars' ? K.bars(bin(vals, 40, 'last'), 120, null, s.label) : K.stepline(vals, 120, null, s.label)) : K.empty('ONE SAMPLE'),
      K.tight(K.L(day(res.start_ms), 'hint'), K.sp(), K.L('LOW', 'hint'), shown(reading(Math.min(...vals), s.unit, 'hint'), 'hint'), K.L('HIGH', 'hint'), shown(reading(Math.max(...vals), s.unit, 'hint'), 'hint'), K.sp(), K.L(day(res.end_ms), 'hint')));
  }
  async function readSeries(requests, windowS) {
    const res = await S.chartSeries(requests, windowS);
    if (!res || !Array.isArray(res.series) || res.series.length !== requests.length) throw new Error('Chart response does not match the selected series.');
    return res;
  }
  function charts(ctx, rest) {
    if (rest[0] === 'saved') return savedChart(ctx, rest.slice(1).join('/'));
    if (rest[0] === 'providers') {
      const ids = String(rest[1] || '').split(',').filter(id => /^10-\d{1,9}$/.test(id)).slice(0, 8);
      ctx.host.append(head('CHARTS', '#lab/stats/charts', K.L('PROVIDER RATES · 7 D')));
      if (!ids.length) return void ctx.host.append(K.empty('NO PROVIDERS NAMED'));
      return void pane(ctx, () => readSeries(ids.map(id => ({ source: 'provider', metric: 'rate', subject: id })), 604800), res => res.series.map(s => seriesCard(s, res, 'line', 604800)), 'READING RATES');
    }
    const c = ui.chart;
    ctx.host.append(head('STATS', '#lab/stats', K.L('CHART BUILDER')));
    pane(ctx, async () => { const [catalog, saved, me] = await Promise.all([S.chartCatalog(), S.savedCharts().catch(() => null), acct()]); return { catalog, saved, me }; }, (d, p) => {
      const source = c.from === 'player' ? 'activity' : 'ledger';
      const metrics = (((d.catalog && d.catalog.sources) || []).find(x => x.source === source) || {}).metrics || [];
      if (!metrics.some(m => m.metric === c.metric)) c.metric = metrics.length ? metrics[0].metric : '';
      const subject = c.from === 'player' ? c.player : c.from === 'guild' ? (d.me && d.me.guild_id ? 'guild:' + d.me.guild_id : null) : c.from;
      const who = K.input('Player ID', '1-194', c.player, v => { c.player = v.trim(); });
      who.field.addEventListener('change', () => p.paint());
      const out = K.col(); out.classList.add('sx-gap');
      const request = [{ source, metric: c.metric, subject }];
      const ready = c.metric && (c.from !== 'player' || PLAYER.test(c.player)) && (c.from !== 'guild' || subject);
      if (!ready) out.append(K.empty(c.from === 'player' ? 'NAME A PLAYER ID' : c.from === 'guild' ? 'YOU ARE IN NO GUILD' : 'NOTHING TO MEASURE'));
      else {
        out.append(K.loading('READING THE SERIES'));
        readSeries(request, c.window).then(res => { if (ctx.alive() && out.isConnected) out.replaceChildren(seriesCard(res.series[0], res, c.mode, c.window)); },
          e => { if (ctx.alive() && out.isConnected) out.replaceChildren(K.failed(why(e), () => p.paint())); });
      }
      const set = (k, v) => { c[k] = v; p.paint(); };
      const name = K.input('Chart name', 'NAME THIS CHART', '');
      const status = K.col();
      const save = K.btn('SAVE', 'secondary', async () => {
        const title = name.field.value.trim();
        if (!title) return void status.replaceChildren(K.alert('NAME THE CHART FIRST', 'warning'));
        K.disable(save, true);
        try {
          const before = (Array.isArray(d.saved) ? d.saved : []).find(r => r.name === title) || null;
          await S.changeSavedChart({ action: 'save', name: title, before, params: { series: JSON.stringify(request), window: String(c.window), mode: c.mode, scale: 'linear', index: '0', name: title } }, () => ctx.alive());
          if (ctx.alive()) p.read();
        } catch (e) { if (ctx.alive()) { status.replaceChildren(K.failed(why(e))); K.disable(save, false); } }
      });
      if (!ready) K.disable(save, true);
      const list = Array.isArray(d.saved) ? d.saved : null;
      const drop = r => Shell.ticket({ title: 'Delete chart', rows: [['chart', r.name]], verb: 'DELETE', tone: 'destructive', sign: () => S.changeSavedChart({ action: 'delete', name: r.name, before: r }, () => true).then(() => ({ message: 'Deleted' })) }).then(ok => { if (ok && ctx.alive()) p.read(); });
      return K.grid('200px minmax(0, 1fr)',
        K.stack(K.sec('FROM', K.radios('ix-from', FROMS, c.from, v => set('from', v)), c.from === 'player' ? who : null),
          K.sec('MEASURE', metrics.length ? K.radios('ix-metric', metrics.map(m => [m.metric, words(m.label || m.metric)]), c.metric, v => set('metric', v)) : K.empty('NOTHING TO MEASURE'))),
        K.stack(chips(...WINDOWS.map(([w, label]) => chip(label, c.window === w, () => set('window', w))), K.sp(), chip('LINE', c.mode !== 'bars', () => set('mode', 'line')), chip('BARS', c.mode === 'bars', () => set('mode', 'bars'))),
          out, K.row(name, save), status,
          K.sec('SAVED' + (list ? ' · ' + list.length : ''), list == null ? K.failed('Saved charts unavailable') : list.length ? list.map(r => K.tight(K.link(K.up(r.name), '#lab/stats/charts/saved/' + encodeURIComponent(r.name)), r.word ? K.L(r.word, 'hint') : null, K.sp(), K.link('DELETE', () => drop(r), 'destructive'))) : K.empty('NO SAVED CHARTS'))));
    }, 'READING THE CATALOGUE');
  }
  function savedChart(ctx, raw) {
    const name = String(raw || '');
    ctx.host.append(head('CHARTS', '#lab/stats/charts', el(K.up(name))));
    if (!/^[\p{L}\p{N} _-]{1,40}$/u.test(name)) return void ctx.host.append(K.failed('Invalid saved chart name.'));
    pane(ctx, async () => {
      const list = await S.savedCharts(), rec = (Array.isArray(list) ? list : []).find(r => r.name === name);
      if (!rec) throw new Error('Saved chart "' + name + '" was not found.');
      const params = rec.params || {};
      let series = []; try { series = JSON.parse(params.series || '[]'); } catch (e) { series = []; }
      if (!Array.isArray(series) || !series.length) return { rec, template: params.template || true };
      const windowS = Math.max(60, Math.min(2592000, Number(params.window) || 86400));
      return { rec, windowS, mode: params.mode === 'bars' ? 'bars' : 'line', res: await readSeries(series.slice(0, 8).map(s => ({ source: s.source, metric: s.metric, subject: s.subject == null ? null : s.subject })), windowS) };
    }, d => (d.template ? K.empty(typeof d.template === 'string' ? 'BUILT-IN CHART ' + K.up(d.template) : 'THIS CHART HAS NO SERIES') : d.res.series.map(s => seriesCard(s, d.res, d.mode, d.windowS))), 'READING THE CHART');
  }

  /* ── TELEMETRY: real players only; signup and training are read per server ── */
  /* The fifth view's route is still `leaving`; on screen it is QUIET: a state a player is in, not a judgement of them. */
  const TEL = [['pirate', 'FUNNEL'], ['join', 'JOIN'], ['learn', 'LEARN'], ['stay', 'STAY'], ['leaving', 'QUIET'], ['data', 'DATA']];
  const OLD_TEL = { acquisition: 'join', activation: 'learn', retention: 'stay' };
  const stepName = key => words(String(key || '').replace(/^(signup|tutorial)\./, '').replace(/cmd_ship/g, 'command ship').replace(/\./g, ' · ').replace(/_/g, ' ')).replace(/ · /g, ' · ');
  /* How far a player who has gone quiet had got: each name is the last first they reached. */
  const LEFT = [['never_acted', 'NOT STARTED'], ['acted_only', 'FIRST ACTION'], ['mined_only', 'FIRST ORE'], ['refined_no_raid', 'FIRST ALPHA'], ['raided_no_refine', 'FIRST RAID'], ['activated', 'REFINED AND RAIDED'], ['not_read', 'NOT READ']];
  function telemetry(ctx) {
    let view = ctx.rest[0] === 'growth' ? (OLD_TEL[ctx.rest[1]] || 'pirate') : ctx.rest[0] === 'network' ? 'data' : ctx.rest[0];
    if (!TEL.some(t => t[0] === view)) view = 'pirate';
    const history = (ctx.rest[0] === 'network' && ctx.rest[1] === 'history') || (ctx.rest[0] === 'data' && ctx.rest[1] === 'history');
    ctx.host.append(chips(...TEL.map(([id, label]) => chip(label, id === view, '#lab/telemetry' + (id === 'pirate' ? '' : '/' + id))), K.sp(), view === 'data' ? null : K.link('BY SERVER', '#lab/telemetry/join')));
    if (view === 'data') return history ? healthHistory(ctx) : dataHealth(ctx);
    let fresh = false;
    const p = pane(ctx, () => { const f = fresh; fresh = false; return S.growthTelemetry({}, f); }, d => {
      const seg = (d.segments || [])[0];
      if (!seg) return K.empty('NO TELEMETRY YET');
      const out = TEL_DRAW[view](seg, d, p);
      learnGuilds(ctx, () => p.paint());
      return out;
    }, 'READING TELEMETRY');
  }
  /* A guild by the name the telemetry answer has for it; else by its card (the cards the dossier and the map read,
     `matrix_refs`: at most 8 ids a call, each id asked once); its id only when neither names it (T3). */
  const GUILD_ID = /^0-\d{1,9}$/, GUILD_NAMES = new Map(), guildAsk = new Set();
  const guildWord = (d, id) => {
    const g = ((d && d.guilds) || []).find(x => x.id === id);
    if (g && (g.name || g.tag)) return K.up(g.name || g.tag);
    if (GUILD_NAMES.get(id)) return K.up(GUILD_NAMES.get(id));
    if (GUILD_ID.test(id || '') && !GUILD_NAMES.has(id)) guildAsk.add(id);
    return String(id || '—');
  };
  /* Ask for the names the last drawing missed; `then` runs once if any landed. */
  function learnGuilds(ctx, then) {
    const want = [...guildAsk].slice(0, 24);
    guildAsk.clear();
    if (!want.length || !S.objectSummaries) return;
    for (const id of want) GUILD_NAMES.set(id, '');
    const asks = [];
    for (let i = 0; i < want.length; i += 8) asks.push(Promise.resolve().then(() => S.objectSummaries(want.slice(i, i + 8))).then(v => {
      let got = 0;
      for (const c of (v && v.refs) || []) if (c && GUILD_NAMES.has(c.id) && typeof c.title === 'string' && c.title.trim() && c.title.trim() !== c.id) { GUILD_NAMES.set(c.id, c.title.trim()); got++; }
      return got;
    }, () => 0));
    Promise.all(asks).then(n => { if (ctx.alive() && n.some(Boolean)) then(); });
  }
  const cohort = (seg, days) => ((seg.pirate_cohorts && seg.pirate_cohorts.windows) || []).find(w => String(w.days) === String(days));
  function leftOut(d) {
    const crawl = d.crawl || {}, servers = d.servers || [], heard = servers.filter(s => !s.error).length;
    return K.sec('DATA', K.kv('SERVERS HEARD', servers.length ? heard + ' OF ' + servers.length : '—', servers.length && heard === servers.length ? 'primary' : 'warning'),
      K.kv('REPLICANTS LEFT OUT', int(crawl.replicants && crawl.replicants.known)), K.kv(crawl.tests && crawl.tests.left_out === false ? 'TEST ACCOUNTS COUNTED' : 'TEST ACCOUNTS LEFT OUT', crawl.tests && Array.isArray(crawl.tests.players) ? int(crawl.tests.players.length) : '—'), K.link('DATA HEALTH', '#lab/telemetry/data'));
  }
  const TEL_DRAW = {
    pirate(seg, d, p) {
      const w = cohort(seg, ui.tw) || cohort(seg, 'all') || {}, weeks = ((seg.pirate_cohorts && seg.pirate_cohorts.weeks) || []).slice(-5).reverse(), left = seg.left || {}, f = left.furthest || {};
      const step = (name, v) => meter(name, fin(v) ? int(v) + ' · ' + pctOf(v, w.joined) : '—', share(v, w.joined));
      const kept = (wk, k) => (wk['retained_w' + k] == null ? '—' : pctOf(wk['retained_w' + k], wk.joined));
      return K.grid(2,
        K.sec('NEW PLAYERS · ' + (ui.tw === 'all' ? 'ALL' : ui.tw + ' DAYS'),
          chips(...[['1', '1 D'], ['7', '7 D'], ['30', '30 D'], ['all', 'ALL']].map(([id, label]) => chip(label, ui.tw === id, () => { ui.tw = id; p.paint(); }))),
          meter('JOINED', int(w.joined), fin(w.joined) && Number(w.joined) > 0 ? 100 : 0), step('TOOK AN ACTION', w.acted), step('MINED ORE', w.mined), step('REFINED ALPHA', w.refined), step('STARTED A RAID', w.raided), step('REFINED AND RAIDED', w.activated), step('PLAYING NOW', w.playing)),
        K.stack(
          K.sec('STILL PLAYING', weeks.length ? K.table([['JOINED', 30], ['', 14], ['WEEK 1', 18], ['WEEK 2', 18], ['WEEK 4', 20]], weeks.map(wk => [K.up(String(wk.week || '').slice(5)), int(wk.joined), kept(wk, 1), kept(wk, 2), kept(wk, 4)])) : K.empty('NO JOIN WEEKS YET'), K.link('ALL WEEKS', '#lab/telemetry/stay')),
          K.sec('QUIET · ' + int(left.days) + ' DAYS', K.kv('PLAYERS', int(left.left)), K.kv('NOT STARTED', int(f.never_acted)), K.kv('REFINED AND RAIDED', int(f.activated)), K.link('WHO', '#lab/telemetry/leaving')),
          leftOut(d)));
    },
    join(seg, d) {
      const ps = seg.pirate_server, steps = ((seg.signup && seg.signup.steps) || []).slice().sort((a, b) => (a.order || 0) - (b.order || 0)), cov = seg.coverage, servers = d.servers || [];
      const state = s => (s.error ? K.B('SILENT', 'destructive') : s.no_telemetry ? K.B('EMPTY', 'warning') : K.B('HEARD'));
      return K.grid('minmax(0, 1fr) 220px',
        K.stack(
          K.sec('SIGNUP STEPS' + (seg.shared_server ? ' · SERVER SHARED BY ' + int(seg.shared_server.guilds) : ''), steps.length ? [
            steps.filter(st => fin(st.reached)).length > 1 ? [K.bars(steps.filter(st => fin(st.reached)).map(st => Number(st.reached)), 40, null, 'Players who reached each signup step, first to last'), K.tight(K.L('FIRST STEP', 'hint'), K.sp(), K.L('LAST STEP', 'hint'))] : null,
            fit(K.table([['STEP', 40], ['REACHED', 22], ['STOPPED', 16], ['WENT ON', 22]],
              steps.map(st => [el(stepName(st.key)), int(st.reached), st.dropped == null ? '—' : int(st.dropped), st.previous == null && st.next == null ? 'OPTIONAL' : rate(st.retained)])))] : K.empty('NO SIGNUP STEPS RECORDED')),
          K.sec('BY SERVER · ' + servers.length, servers.length ? fit(K.table([['SERVER', 40], ['BEGAN', 18], ['SIGNED', 20], ['', 22]],
            servers.map(s => [address(s.api || s.host), int(s.started), int(s.signed_up), state(s)]))) : K.empty('NO SERVER ANSWERED'))),
        K.stack(
          K.sec('SIGNUPS', ps ? [K.table([['LAST', 24], ['STARTED', 38], ['SIGNED', 38]], (ps.windows || []).map(w => [fin(w.days) ? K.span(Number(w.days) * 86400) : '—', int(w.started), int(w.signed_up)]).concat([['ALL', int(ps.all && ps.all.started), int(ps.all && ps.all.signed_up)]])), K.kv('SINCE', K.up(ps.since || '—'))] : K.empty('NO SIGNUP COUNTS')),
          K.sec('SIGNUP RECORDS', cov ? [K.kv('SINCE', K.up(cov.since || '—')), K.kv('JOINED', int(cov.joined)), K.kv('WITH A RECORD', int(cov.tracked) + ' · ' + rate(cov.rate)), ...((cov.guilds || []).length > 1 ? cov.guilds.slice(0, 6).map(g => meter(guildWord(d, g.guild), int(g.tracked) + ' OF ' + int(g.joined), share(g.tracked, g.joined))) : [])] : K.empty('NO RECORDS YET')),
          K.sec('TIME TO SIGN UP', K.kv('HALF UNDER', span(seg.durations && seg.durations.signup && seg.durations.signup.p50)), K.kv('NINE IN TEN UNDER', span(seg.durations && seg.durations.signup && seg.durations.signup.p90)))));
    },
    learn(seg, d) {
      const t = seg.tutorial || {}, steps = (seg.player_steps || []).slice().sort((a, b) => (a.order || 0) - (b.order || 0)), w = cohort(seg, 'all') || {}, impact = d.tutorial_impact || [];
      const mile = (name, count, days) => [name, int(w[count]), pctOf(w[count], w.joined), days && fin(w[days]) ? Number(w[days]).toFixed(1) + ' D' : '—'];
      const group = { finished: 'COMPLETED', quit: 'STARTED', skipped: 'SKIPPED', none: 'NO RECORD', all: 'ALL' };
      const reach = steps.filter(st => fin(st.reached));
      /* Two counts of training, each with what it counts (D17): the offers this server recorded, and the players who
         joined since signups were first recorded. They are not the same people, so they need not agree. */
      const cov = seg.coverage;
      return [K.L('TRAINING OFFERS ON RECORD', 'hint'), tightGrid(4, K.stat('OFFERED', int(t.offered)), K.stat('COMPLETED', int(t.completed), rate(t.completion_rate), 'primary'), K.stat('SKIPPED', int(t.declined), rate(t.decline_rate)), K.stat('PART WAY', int(t.left), rate(t.quit_rate))),
        K.grid(2,
          K.sec('COMBAT TRAINING', steps.length ? [reach.length > 1 ? K.bars(reach.map(st => Number(st.reached)), 36, null, 'Players who reached each training step, first to last') : null, wraps(K.table([['STEP', 43], ['REACHED', 19], ['STOPPED', 19], ['WENT ON', 19]], steps.map(st => [K.whole(stepName(st.key)), int(st.reached), int(st.furthest), rate(st.retained)])))] : K.empty('NO TRAINING STEPS RECORDED')),
          K.stack(
            K.sec('FIRSTS · EVERY PLAYER WHO JOINED', K.table([['FIRST', 46], ['PLAYERS', 18], ['', 14], ['MEDIAN', 22]], [mile('ACTION', 'acted'), mile('MINED ORE', 'mined', 'days_to_mine'), mile('REFINED ALPHA', 'refined', 'days_to_refine'), mile('RAID', 'raided', 'days_to_raid'), mile('REFINED AND RAIDED', 'activated', 'days_to_activate')])),
            K.sec('AFTER TRAINING · PLAYERS JOINED' + (cov && cov.since ? ' SINCE ' + K.up(cov.since) : ''), impact.length ? K.table([['TRAINING', 34], ['PLAYERS', 18], ['REFINED AND RAIDED', 28], ['HERE 7 D', 20]], impact.map(g => [group[g.key] || K.up(g.label || g.key), int(g.players), pctOf(g.activated, g.players), pctOf(g.active_7d, g.players)])) : K.empty('NO TRAINING RECORDS'))))];
    },
    stay(seg, d, p) {
      const pc = seg.pirate_cohorts || {}, weeks = (pc.weeks || []).slice().reverse(), au = seg.active_users || {}, played = (seg.played && seg.played.days) || [], sticky = (seg.pirate && seg.pirate.stickiness) || {};
      const kept = (wk, k) => (wk['retained_w' + k] == null ? '—' : pctOf(wk['retained_w' + k], wk.joined));
      const open = weeks.find(wk => wk.week === ui.week && Array.isArray(wk.players)), people = (au.players || []).slice(0, 8);
      /* The cohort chart: of each join week (oldest first), the share still playing a week later. */
      const cohorts = (pc.weeks || []).filter(wk => wk.retained_w1 != null && fin(wk.joined) && Number(wk.joined) > 0);
      return K.grid('minmax(0, 1fr) 220px',
        K.stack(
          cohorts.length > 1 ? K.sec('STILL PLAYING AFTER A WEEK · BY JOIN WEEK', K.bars(cohorts.map(wk => Number(wk.retained_w1) / Number(wk.joined) * 100), 40, null, 'Share of each join week still playing a week later'),
            K.tight(K.L(K.up(cohorts[0].week || ''), 'hint'), K.sp(), K.L('HIGH ' + Math.round(Math.max(...cohorts.map(wk => Number(wk.retained_w1) / Number(wk.joined) * 100))) + '%', 'hint'), K.sp(), K.L(K.up(cohorts[cohorts.length - 1].week || ''), 'hint'))) : null,
          K.sec('JOIN WEEKS', weeks.length ? K.table([['JOINED', 22], ['', 12], ['W1', 13], ['W2', 13], ['W4', 13], ['W8', 13], ['NOW', 14]], weeks.map(wk => [K.up(wk.week || '—'), int(wk.joined), kept(wk, 1), kept(wk, 2), kept(wk, 4), kept(wk, 8), int(wk.playing)]),
            { on: weeks.indexOf(open), onRow: i => { ui.week = weeks[i].week === ui.week ? '' : weeks[i].week; p.paint(); } }) : K.empty('NO JOIN WEEKS YET')),
          open ? K.sec('JOINED ' + K.up(open.week) + ' · ' + open.players.length, open.players.length ? K.table([['PLAYER', 40], ['JOINED', 24], ['WEEK 1', 36]], open.players.slice(0, 20).map(pl => [obj(pl.player_id, K.up(person(pl.name, pl.player_id))), K.up(pl.joined || '—'), words({ recorded: 'REFINED AND RAIDED', no_record: 'NOT YET', unknown: 'NOT READ' }[pl.week_one_activation] || '—')]), peopleRows(open.players.slice(0, 20))) : K.empty('NO PLAYERS LISTED')) : null,
          K.sec('STILL HERE · ' + int(au.total), people.length ? K.table([['PLAYER', 40], ['DAYS OF 30', 20], ['RAIDS', 16], ['LAST SEEN', 24]], people.map(pl => [obj(pl.player_id, K.up(person(pl.name, pl.player_id))), int(pl.played_30), int(pl.raids), K.ago(pl.last_ms)]), peopleRows(people)) : K.empty('NO ACTIVE PLAYERS READ'))),
        K.stack(
          K.sec('HERE', K.kv('TODAY', int(au.within && au.within['1']), 'primary'), K.kv('7 DAYS', int(au.within && au.within['7'])), K.kv('30 DAYS', int(au.within && au.within['30'])), K.kv('DAILY OF MONTHLY', pctOf(sticky.dau, sticky.mau))),
          K.sec('DAYS PLAYED OF 30', played.some(v => Number(v) > 0) ? [K.bars(played.map(v => Number(v) || 0), 40, null, 'Players by days played in the last 30'), K.tight(K.L('1', 'hint'), K.sp(), K.L('30', 'hint'))] : K.empty('NOT READ YET')),
          leftOut(d)));
    },
    leaving(seg, d, p) {
      const left = seg.left || {}, f = left.furthest || {}, who = left.who || {}, life = seg.lifecycle || {};
      const pick = LEFT.some(b => b[0] === ui.bucket && (who[b[0]] || []).length) ? ui.bucket : (LEFT.find(b => (who[b[0]] || []).length) || [''])[0];
      const all = who[pick] || [], list = all.slice(0, ui.quiet);
      /* The backend lists at most 200 players of a group (pirate.rs LEFT_LISTED); the group's size is `furthest`.
         The header is the real size; the foot says how many of them are listed (D17). */
      const size = fin(f[pick]) && Number(f[pick]) >= all.length ? Number(f[pick]) : all.length, seenAny = list.some(pl => pl.last_ms);
      const gname = id => (id ? guildWord(d, id) : '—');
      return K.grid('220px minmax(0, 1fr)',
        K.stack(
          K.sec('QUIET ' + int(left.days) + ' DAYS · ' + int(left.left), fin(left.left) && Number(left.left) > 0 ? K.bars(LEFT.map(([key]) => Number(f[key]) || 0), 32, 'accent-secondary', 'Quiet players by the last first they reached') : null,
            LEFT.map(([key, label]) => { const m = meter(label, int(f[key]), share(f[key], left.left), 'accent-secondary'); if ((who[key] || []).length) { m.tabIndex = 0; m.setAttribute('role', 'button'); m.style.cursor = 'pointer'; m.addEventListener('click', () => { ui.bucket = key; p.paint(); }); } return m; })),
          K.sec('EVERYONE', K.kv('HERE TODAY', int(life.today), 'primary'), K.kv('THIS WEEK', int(life.week)), K.kv('THIS MONTH', int(life.month)), K.kv('QUIET LONGER', int(life.gone)), K.kv('NOT STARTED', int(life.never)))),
        K.sec(pick ? (LEFT.find(b => b[0] === pick) || ['', ''])[1] + ' · ' + int(size) : 'WHO', list.length ? K.table([['PLAYER', seenAny ? 40 : 46], ['GUILD', seenAny ? 22 : 30], ['JOINED', seenAny ? 18 : 24], seenAny ? ['LAST SEEN', 20] : null].filter(Boolean), list.map(pl => [obj(pl.player_id, K.up(person(pl.name, pl.player_id))), (g => { g.title = pl.guild_id || ''; return g; })(el(gname(pl.guild_id))), day(pl.joined_ms), seenAny ? (pl.last_ms ? K.ago(pl.last_ms) : '—') : null].filter(c => c !== null)), peopleRows(list)) : K.empty('NO PLAYERS LISTED'),
          all.length ? K.tight(K.L('1–' + list.length + ' OF ' + int(all.length) + (size > all.length ? ' LISTED · ' + int(size) + ' IN ALL' : ''), 'hint'), K.sp(), all.length > list.length ? K.link('MORE', () => { ui.quiet += 40; p.paint(); }) : null) : null));
    },
  };

  /* ── Data health ─────────────────────────────────────────────────────── */
  const STATE_MOD = { ok: 'default', degraded: 'warning', stopped: 'destructive' };
  function dataHealth(ctx) {
    ctx.host.append(K.row(K.L('DATA'), K.sp(), K.link('HISTORY', '#lab/telemetry/data/history')));
    const grid = K.grid('minmax(0, 1fr) 210px'), main = K.stack(), side = K.stack();
    grid.append(main, side); ctx.host.append(grid);
    const health = pane(ctx, () => S.networkHealth(), h => {
      const v = h.verdict || {}, parts = Array.isArray(v.parts) ? v.parts : [], g = h.grass || {}, chain = h.chain || {};
      return [K.row(K.B(K.up(v.word || h.status || '—'), v.verdict === 'ok' || h.status === 'ok' ? 'solid' : STATE_MOD[v.verdict || h.status] || 'warning'), K.L(K.up(v.ok_of || ''), 'hint'), K.sp(), K.L('BLOCK ' + int(chain.live_head), 'hint')),
        parts.length ? fit(K.table([['SOURCE', 26], ['READING', 40], ['FOR', 12], ['STATE', 22]], parts.map(pt => [K.up(pt.name || pt.key), (() => { const n = el(K.up((pt.words || []).join(' · '))); n.title = (pt.words || []).join(' · '); return n; })(), pt.since_ms || pt.at_ms ? K.ago(pt.since_ms || pt.at_ms) : '—', K.B(K.up(pt.word || pt.state || '—'), STATE_MOD[pt.state] || 'default')]))) : K.empty('NO SOURCES REPORTED'),
        K.sec('STREAM', K.kv('LAST FRAME', fin(g.last_msg_age_s) ? span(g.last_msg_age_s) : '—'), K.kv('DROPPED', int(g.slow_consumer_drops), Number(g.slow_consumer_drops) > 0 ? 'warning' : 'primary'), K.kv('RECONNECTS', int(g.reconnects)), K.kv('NODE BEHIND', fin(chain.lag) ? int(chain.lag) + ' BLOCKS' : '—', chain.stalled || chain.state === 'stalled' ? 'destructive' : chain.state === 'behind' ? 'warning' : ''), K.kv('RECORDS DROPPED', int(h.telemetry_dropped)))];
    }, 'READING SOURCES', main);
    every(ctx, 15000, () => health.read(true));
    let fresh = false;
    const tel = pane(ctx, () => { const f = fresh; fresh = false; return S.growthTelemetry({}, f); }, d => {
      const servers = d.servers || [], crawl = d.crawl || {}, noApi = (d.guilds || []).filter(g => g.status === 'no_api');
      const cov = ((d.segments || [])[0] || {}).coverage;
      const host = s => address(s.api || s.host);
      return [K.sec('HEARD FROM', servers.length ? servers.map(s => K.tight(host(s), K.sp(), s.error ? K.B('NO ANSWER', 'destructive') : s.no_telemetry ? K.B('NO RECORD', 'warning') : K.B(count((s.guilds || []).length, 'GUILD', 'GUILDS')))) : K.empty('NO SERVER ANSWERED'),
        cov && (cov.guilds || []).length ? [K.L('SIGNUPS WITH A RECORD · BY GUILD', 'hint'), ...cov.guilds.slice(0, 5).map(g => meter(guildWord(d, g.guild), pctOf(g.tracked, g.joined), share(g.tracked, g.joined), share(g.tracked, g.joined) < 90 ? 'text-warning' : ''))] : null),
      K.sec('LEFT OUT OF THE COUNTS', K.kv('REPLICANTS', int(crawl.replicants && crawl.replicants.known)), K.kv('TEST ACCOUNTS', crawl.tests && Array.isArray(crawl.tests.players) ? String(crawl.tests.players.length) : '—'), K.kv('NO GUILD SERVER', int(noApi.reduce((a, g) => a + (Number(g.players) || 0), 0))), K.kv('READ', d.generated_ms ? K.ago(d.generated_ms) + ' AGO' : '—'))];
    }, 'READING SERVERS', side);
    const status = K.col();
    const bundle = K.link('SAVE LOG BUNDLE', async () => {
      if (bundle.hasAttribute('aria-disabled')) return;
      bundle.setAttribute('aria-disabled', 'true'); status.replaceChildren(K.loading('SAVING'));
      try { const r = await S.exportLogBundle(); if (ctx.alive()) status.replaceChildren(K.alert('SAVED · ' + (fin(r && r.mb) ? r.mb + ' MB' : 'DONE'), 'default', 'success'), address((r && r.path) || '', 'hint')); }
      catch (e) { if (ctx.alive()) status.replaceChildren(K.failed(why(e))); }
      bundle.removeAttribute('aria-disabled');
    });
    side.append(K.sec('DO', K.link('READ AGAIN', () => { fresh = true; health.read(); tel.read(); }), bundle, status));
  }
  function healthHistory(ctx) {
    const periods = ['1h', '8h', '24h', '7d'];
    ctx.host.append(head('DATA', '#lab/telemetry/data', K.L('HISTORY'), K.sp(), ...periods.map(pd => chip(K.up(pd).replace(/^(\d+)/, '$1 '), ui.health === pd, () => { ui.health = pd; Shell.go(location.hash); }))));
    pane(ctx, () => S.networkHealthHistory(ui.health), h => {
      const v = Array.isArray(h.verdict) ? h.verdict : [], count = k => v.filter(x => x === k).length, changes = (h.verdict_changes || []).slice(-10).reverse(), faults = (h.faults || []).slice(-10).reverse();
      const refused = (h.signatures || []).reduce((a, s) => a + ((s.outcomes && s.outcomes.refused) || []).reduce((x, y) => x + (Number(y) || 0), 0), 0);
      return [tightGrid(4, K.stat('OK', pctOf(count('ok'), v.length), int(count('ok')) + ' OF ' + v.length, 'primary'), K.stat('DEGRADED', int(count('degraded')), 'INTERVALS', count('degraded') ? 'warning' : ''), K.stat('STOPPED', int(count('stopped')), 'INTERVALS', count('stopped') ? 'destructive' : ''), K.stat('NO READING', int(count(null)), 'INTERVALS')),
        v.length > 1 ? K.sec('HEALTH · ' + K.up(h.window || ui.health).replace(/^(\d+)(?=[A-Z])/, '$1 '), K.bars(bin(v.map(x => ({ ok: 1, degraded: 2, stopped: 3 }[x] || 0)), 48, 'last'), 30, null, 'Health by interval: taller is worse'), K.tight(K.L(when(h.from_ms), 'hint'), K.sp(), K.L('REFUSED ' + int(refused), 'hint'), K.sp(), K.L(when(h.now_ms), 'hint'))) : null,
        K.grid(2, K.sec('CHANGES', changes.length ? K.table([['WHEN', 45], ['STATE', 55]], changes.map(c => [when(c.t_ms), K.B(K.up(c.verdict), STATE_MOD[c.verdict] || 'default')])) : K.empty('NO CHANGE')),
          K.sec('FAULTS', faults.length ? K.table([['WHEN', 35], ['WHAT', 65]], faults.map(f => [when(f.t_ms), el(K.up(f.words), f.severity === 'error' ? 'destructive' : 'warning')])) : K.empty('NO FAULTS')))];
    }, 'READING HEALTH HISTORY');
  }

  /* ── GRASS: the live frames ──────────────────────────────────────────── */
  const HOT = new Set(['struct_attack', 'raid_status', 'block_raid_start', 'seized', 'forfeited']), WARM = new Set(['struct_defense_add', 'struct_defense_remove', 'shield_change']);
  const SKIP = /(_p|_exact|_old)$|^(seq|time|updated_at|chain_id|event_index|msg_index|tx_index|id|native|async|object_type|owner_type|attribute_type|counterparty_owner_type|counterparty_owner_id|counterparty_guild_id|block|is_vault|direction|rawLog)$/;
  /* The stream's own event names and field names, in plain words. A name not listed is split into its words. */
  const EVENT = { lastAction: 'LAST ACTION', structsLoad: 'LOAD', load: 'LOAD', capacity: 'CAPACITY', connectionCapacity: 'CONNECTION CAPACITY', connectionCount: 'CONNECTIONS', power: 'POWER', fuel: 'FUEL', ore: 'ORE HELD',
    struct_status: 'STRUCT STATE', struct_health: 'STRUCT HEALTH', struct_block_build_start: 'BUILD STARTED', struct_block_ore_mine_start: 'MINING STARTED', struct_block_ore_refine_start: 'REFINING STARTED',
    struct_attack: 'ATTACK', struct_defense_add: 'GUARD SET', struct_defense_remove: 'GUARD CLEARED', shield_change: 'SHIELD', raid_status: 'RAID', block_raid_start: 'RAID STARTED', fleet_arrive: 'FLEET ARRIVED', fleet_depart: 'FLEET LEFT',
    tx_settled: 'ACT SETTLED', sent: 'SENT', received: 'RECEIVED', mined: 'MINED', refined: 'REFINED', minted: 'MINTED', infused: 'INFUSED', seized: 'ORE TAKEN', forfeited: 'ORE LOST', player_consensus: 'PLAYER', block: 'BLOCK' };
  const FIELD = { block_height: 'BLOCK', height: 'BLOCK', planet_id: 'PLANET', player_id: 'PLAYER', struct_id: 'STRUCT', fleet_id: 'FLEET', guild_id: 'GUILD', owner_id: 'OWNER', object_id: 'OBJECT', health: 'HEALTH', status: 'STATE',
    value: 'NOW', amount: 'AMOUNT', denom: 'ASSET', counterparty: 'WITH ADDRESS', counterparty_player_id: 'WITH', address: 'ADDRESS', action: 'ACT', signer: 'SIGNED BY', transactionHash: 'ACT ID', code: 'CODE', error: 'REFUSAL', planetary_shield: 'SHIELD' };
  const POWER_ATTR = new Set(['structsLoad', 'load', 'capacity', 'connectionCapacity', 'power']);
  const split = k => words(String(k == null ? '' : k).replace(/([a-z])([A-Z])/g, '$1 $2'));
  const eventName = c => EVENT[c] || split(c);
  const fieldName = k => FIELD[k] || split(k);
  /* Names the stream's lookups know (mcp_grass_recent → lookups; grass-lookups adds to them live). */
  const known = { players: {}, structs: {}, guilds: {}, addresses: {}, denoms: {} };
  function learn(l) { if (!l || typeof l !== 'object') return; for (const k of Object.keys(known)) if (l[k] && typeof l[k] === 'object') Object.assign(known[k], l[k]); }
  const none = v => v == null || v === '' || v === 'noPlayer' || v === 'noGuild';
  /* An id as a player reads it: the name where one is known, else its kind and id. Never cut: the caller wraps it. */
  function named(id) {
    id = String(id == null ? '' : id);
    /* An address the app knows is its player; the primary's own was labelled "primary" by older builds: it is YOU. */
    if (!OBJ.test(id)) return known.addresses[id] ? (/^primary$/i.test(known.addresses[id]) || (account && account.player_id && String(known.addresses[id]).endsWith('(' + account.player_id + ')')) ? 'YOU' : K.up(known.addresses[id])) : ADDRESS.test(id) ? K.up(id.slice(0, 11) + '…' + id.slice(-4)) : K.up(id);
    const kind = id.split('-')[0];
    if (kind === '1' && known.players[id]) return K.up(known.players[id]);
    if (kind === '0' && known.guilds[id]) return K.up(known.guilds[id]);
    /* A planet by its name (kit.js K.places). One a pushed frame names for the first time is asked about; the next paint has it. */
    if (kind === '2') { if (K.places.name(id)) return K.up(K.places.name(id)); if (!K.places.known(id)) K.places.need([id]); }
    if (kind === '5' && known.structs[id]) return K.up(known.structs[id]) + ' ' + id;
    return (KIND[kind] || 'OBJECT') + ' ' + id;
  }
  const ADDRESS = /^structs1[0-9a-z]{20,}$/;
  /* A denom as the app names it: ualpha is ALPHA, a guild token by its registered name. Never the chain's code. */
  const denomWord = dn => { const reg = known.denoms[dn]; return K.up((reg && (reg.display_name || reg.base_name)) || (dn === 'ualpha' ? 'Alpha' : String(dn || '').replace(/^uguild\./, 'guild token '))); };
  function frameId(f) {
    const d = f.detail || {}, ids = String(f.subject || '').split('.').filter(t => OBJ.test(t));
    return d.struct_id || (/^fleet/.test(f.category || '') && d.fleet_id) || (/^raid|raid_start$/.test(f.category || '') && d.planet_id) || d.object_id || d.owner_id || d.player_id || d.planet_id || ids[0] || null;
  }
  function frameSubject(f) {
    if (f.subject === 'consensus') return 'CONSENSUS';
    const d = f.detail || {}, id = frameId(f);
    if (OBJ.test(id || '')) return named(id);
    if (d.signer) return named(d.signer);
    /* An inventory frame that names no player (T-05): the subject is whose inventory it is, by its address; the
       denom is in the amount, never here. */
    const toks = String(f.subject || '').split('.'), addr = [d.address, ...toks].find(x => ADDRESS.test(x || ''));
    if (addr) return named(addr);
    const guild = toks.find(x => /^0-\d{1,9}$/.test(x));
    if (toks[1] === 'inventory') return guild ? named(guild) : toks[2] ? denomWord(toks[2]) + ' INVENTORY' : 'INVENTORY';
    return words(String(f.subject || '').replace(/^\/?structs\.(structs\.)?/, '').split(/[. ]/).slice(0, 2).join(' '));
  }
  function statusWord(v) { const n = Number(v); return !Number.isFinite(n) ? words(v) : n & 32 ? 'DESTROYED' : n & 4 ? 'ONLINE' : n & 2 ? 'OFFLINE' : n & 1 ? 'BUILDING' : '—'; }
  const actWord = a => words(String(a || '—').replace(/^\/structs\.structs\.Msg/, '').replace(/^\/.*\.Msg/, '').replace(/([a-z])([A-Z])/g, '$1 $2'));
  /* An amount of an asset: Alpha through K.alpha, any other by the name the app knows it by. */
  function amount(d, t) {
    const sign = d.direction === 'debit' ? '-' : '+', v = fin(d.amount_p) && d.denom === 'ualpha' ? Number(d.amount_p) / 1e6 : Number(d.amount);
    if (d.denom === 'ualpha') { const a = K.alpha(v, t, { exact: Math.abs(v) < 1000 }); a.prepend(sign); return a; }
    const reg = known.denoms[d.denom];
    return K.L(sign + K.num(v) + ' ' + denomWord(d.denom), t);
  }
  /* What a frame says, in a line: a node, or text. */
  function frameDetail(f) {
    const d = f.detail || {}, c = f.category, arrow = (a, b) => a + ' → ' + b;
    if (c === 'block') return 'BLOCK ' + int(d.height);
    if (d.denom && fin(d.amount)) { const who = [d.counterparty_player_id, d.counterparty].find(x => !none(x)); return who ? K.tight(amount(d), wrap((d.direction === 'debit' ? 'TO ' : 'FROM ') + named(who), 'hint')) : amount(d); }
    if (d.attribute_type || fin(d.value)) {
      if (c === 'lastAction') return 'BLOCK ' + int(d.value);
      if (POWER_ATTR.has(c) || POWER_ATTR.has(d.attribute_type)) return arrow(K.watts(fin(d.value_old_p) ? d.value_old_p : d.value_old).textContent, K.watts(fin(d.value_p) ? d.value_p : d.value).textContent);
      return fin(d.value_old) ? arrow(int(d.value_old), int(d.value)) : int(d.value);
    }
    if (c === 'raid_status') return state(d.status) + (PLAYER.test(d.player_id || '') ? ' · ' + named(d.player_id) : '');
    if (PLANET.test(d.destination || '')) return 'TO ' + planetWord(d.destination);
    if (c === 'struct_status') return fin(d.status_old) ? arrow(statusWord(d.status_old), statusWord(d.status)) : statusWord(d.status);
    if (c === 'struct_health') return fin(d.health_old) ? arrow(int(d.health_old), int(d.health)) : int(d.health);
    if (c === 'shield_change') return fin(d.planetary_shield_old) ? arrow(int(d.planetary_shield_old), int(d.planetary_shield)) : int(d.planetary_shield);
    if (c === 'struct_attack') return Array.isArray(d.eventAttackShotDetail) ? d.eventAttackShotDetail.length + ' SHOTS' + (d.eventAttackShotDetail.some(x => x && x.targetDestroyed) ? ' · KILL' : '') : 'ATTACK';
    if (c === 'tx_settled') return actWord(d.action) + ' · ' + (d.error ? K.up(d.error) : Number(d.code) ? 'REFUSED' : K.up(d.status || 'SETTLED'));
    if (PLANET.test(d.planet_id || '')) return planetWord(d.planet_id);
    for (const k of Object.keys(d)) if (!SKIP.test(k) && !/_id$|Id$/.test(k) && k !== 'block_height' && (typeof d[k] === 'string' || typeof d[k] === 'number')) return fieldName(k) + ' ' + (k === 'denom' ? denomWord(d[k]) : ADDRESS.test(String(d[k])) ? named(d[k]) : K.up(d[k]));
    return '—';
  }
  /* One field of a frame, in full: an id by its name, power in watts, a block with its commas. */
  /* A planet in the raw stream: its name and its id ("OYMOP MAJOR · 2-223"), or PLANET and the id when it has no name. */
  const planetWord = id => { const nm = named(id); return /^PLANET /.test(nm) ? nm : nm + ' · ' + id; };
  function fieldValue(f, k, v) {
    if (k === 'status' && f.category === 'struct_status') return statusWord(v);
    if (k === 'block_height' || k === 'height' || (k === 'value' && f.category === 'lastAction')) return int(v);
    if (k === 'action') return actWord(v);
    if (k === 'denom') return denomWord(v);
    if (k === 'value' && (POWER_ATTR.has(f.category) || POWER_ATTR.has((f.detail || {}).attribute_type))) return K.watts(fin(f.detail.value_p) ? f.detail.value_p : v).textContent;
    if (typeof v === 'number') return Number.isInteger(v) ? int(v) : String(v);
    if (typeof v === 'boolean') return v ? 'YES' : 'NO';
    if (OBJ.test(String(v))) { const nm = named(v), kind = KIND[String(v).split('-')[0]] || 'OBJECT'; return nm === kind + ' ' + v ? String(v) : nm.indexOf(v) < 0 ? nm + ' · ' + v : nm; }
    return known.addresses[v] || ADDRESS.test(String(v)) ? named(v) : K.up(v);
  }
  function frameTokens(f) {
    const out = new Set(String(f.subject || '').split('.'));
    const walk = v => { if (typeof v === 'string') out.add(v); else if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === 'object') Object.values(v).forEach(walk); };
    walk(f.detail);
    return out;
  }
  const frameKey = f => f.timestamp + '|' + f.category + '|' + f.subject;
  const frameBlock = f => { const d = f.detail || {}; return d.block_height || d.height || d.block || (f.category === 'lastAction' ? d.value : null); };
  function grass(ctx) {
    if (ctx.rest[0] === 'watches') return watches(ctx);
    const st = { rows: [], held: [], paused: false, pick: null, stamps: [], me: account || {} };
    const table = K.col(), frame = K.col(), stream = K.col(), flow = K.col(), bar = K.col();
    ctx.host.append(K.grid('minmax(0, 1fr) 200px', K.stack(bar, table), K.stack(frame, stream, flow)));
    const shown = () => { const id = ui.grass === 'mine' ? st.me.player_id : ui.grass === 'guild' ? st.me.guild_id : null; return ui.grass === 'all' ? st.rows : id ? st.rows.filter(f => frameTokens(f).has(id)) : []; };
    function paintBar() {
      const now = Date.now(); st.stamps = st.stamps.filter(t => now - t < 10000);
      bar.replaceChildren(chips(K.B(st.paused ? 'PAUSED' : 'LIVE', st.paused ? 'warning' : 'solid'), K.L((st.stamps.length / 10).toFixed(1) + ' / S', 'hint'), st.paused && st.held.length ? K.L('+' + st.held.length, 'warning') : null, K.sp(),
        ...[['mine', 'MINE'], ['guild', 'GUILD'], ['all', 'ALL']].map(([id, label]) => chip(label, ui.grass === id, () => { ui.grass = id; paint(); })),
        K.link(st.paused ? 'RESUME' : 'PAUSE', () => { st.paused = !st.paused; if (!st.paused) { st.rows = st.held.concat(st.rows).slice(0, 400); st.held = []; } paint(); })));
    }
    /* The picked frame, whole: short readings on one line, long ones under their name, nothing cut. */
    function paintFrame() {
      const f = st.pick;
      if (!f) return void frame.replaceChildren(K.sec('FRAME', K.empty('PICK A FRAME')));
      const d = f.detail || {}, keys = Object.keys(d).filter(k => !SKIP.test(k) && d[k] != null && d[k] !== '' && typeof d[k] !== 'object' && !none(d[k])), planet = [d.planet_id, ...frameTokens(f)].find(t => PLANET.test(t || '')), id = frameId(f);
      const line = (name, value, t) => (String(value).length <= 12 ? K.kv(name, value, t) : (() => { const c = K.col(K.L(name, 'hint'), wrap(value, t)); c.classList.add('sx-flush'); return c; })());
      const acts = chips(planet ? K.link('MAP', () => Shell.map(planet)) : null, OBJ.test(id || '') ? K.link('DOSSIER', () => Shell.dossier(id)) : null,
        K.link('COPY', () => { try { navigator.clipboard.writeText(JSON.stringify(f, null, 1)); } catch (e) { /* no clipboard here */ } }));
      frame.replaceChildren(K.sec('FRAME', line('EVENT', eventName(f.category), HOT.has(f.category) ? 'destructive' : WARM.has(f.category) ? 'warning' : ''), line('AT', when(f.timestamp)),
        ...keys.map(k => line(fieldName(k), fieldValue(f, k, d[k]))), acts));
    }
    function paintFlow() {
      const a = st.rows.filter(f => f.detail && f.detail.denom === 'ualpha' && fin(f.detail.amount)).slice(0, 12).reverse();
      const sum = dir => a.filter(f => (f.detail.direction === 'debit') === (dir === 'out')).reduce((x, f) => x + Number(f.detail.amount), 0);
      flow.replaceChildren(K.sec('ALPHA BY FRAME', a.length ? [K.bars(a.map(f => Number(f.detail.amount)), 32, null, 'Alpha by frame'), K.kv('IN', K.alpha(sum('in'), 'primary')), K.kv('OUT', K.alpha(sum('out')))] : K.empty('NO ALPHA FRAMES SEEN')));
    }
    function paint() {
      if (!ctx.alive()) return;
      paintBar();
      const rows = shown().slice(0, 40);
      const cell = v => (v && v.nodeType ? v : wrap(v));
      const t = rows.length ? K.table([['BLOCK', 17], ['SUBJECT', 30], ['EVENT', 23], ['DETAIL', 30]], rows.map(f => {
        const tone = HOT.has(f.category) ? 'destructive' : WARM.has(f.category) ? 'warning' : '';
        return [int(frameBlock(f)), wrap(frameSubject(f)), wrap(eventName(f.category), tone), cell(frameDetail(f))];
      }), { on: rows.indexOf(st.pick), onRow: i => { st.pick = rows[i]; paintFrame(); paint(); } }) : null;
      /* The columns keep their share of the width and a long cell wraps between words: no cell is cut. */
      if (t) wraps(t);
      table.replaceChildren(t || K.empty(st.loaded ? (ui.grass === 'all' ? 'NO FRAMES YET' : 'NO FRAMES FOR THIS FILTER') : 'READING FRAMES'));
      paintFlow();
    }
    const soon = throttle(ctx, 500, paint);
    paint(); paintFrame();
    S.grassRecent(300).then(r => {
      if (!ctx.alive()) return;
      learn(r && r.lookups);
      const seen = new Set(st.rows.map(frameKey));
      st.rows = st.rows.concat(((r && r.events) || []).slice().reverse().filter(f => !seen.has(frameKey(f)))).sort((a, b) => b.timestamp - a.timestamp).slice(0, 400);
      st.loaded = true; paint();
    }, e => { if (ctx.alive()) { st.loaded = true; paint(); table.prepend(K.failed(why(e), () => Shell.go(location.hash))); } });
    acct().then(a => { st.me = a || {}; soon(); });
    listen(ctx, 'grass-event', f => { if (!f || typeof f !== 'object') return; st.stamps.push(Date.now()); if (st.paused) { st.held.unshift(f); if (st.held.length > 400) st.held.pop(); } else { st.rows.unshift(f); if (st.rows.length > 400) st.rows.pop(); } soon(); });
    listen(ctx, 'grass-lookups', l => { learn(l); soon(); });
    every(ctx, 2000, paintBar);
    const health = pane(ctx, () => S.networkHealth(), h => {
      const g = h.grass || {};
      return K.sec('STREAM', K.kv('STATE', g.connected == null ? '—' : g.connected ? 'CONNECTED' : 'NOT CONNECTED', g.connected ? 'primary' : g.connected == null ? '' : 'destructive'), K.kv('LAST FRAME', fin(g.last_msg_age_s) ? span(g.last_msg_age_s) : '—'), K.kv('THIS MINUTE', int(g.msgs_last_minute)), K.kv('DROPPED', int(g.slow_consumer_drops), Number(g.slow_consumer_drops) > 0 ? 'warning' : 'primary'), K.kv('RECONNECTS', int(g.reconnects)), g.last_error ? wrap(K.up(g.last_error), 'destructive') : null, K.link('WATCHES', '#lab/grass/watches'));
    }, 'READING THE STREAM', stream);
    every(ctx, 10000, () => health.read(true));
  }
  function watches(ctx) {
    ctx.host.append(head('GRASS', '#lab/grass', K.L('WATCHES')));
    const p = pane(ctx, () => S.notificationRoutes(), d => {
      const rows = (d && d.rows) || [], cues = new Map(((d && d.cues) || []).map(c => [c.id, c.label]));
      if (!rows.length) return K.empty('NO WATCHES');
      const status = K.col();
      const rule = r => {
        const a = (r.dests && r.dests.alert) || {}, on = !!a.on, muted = Number(r.mute_until_ms) > Date.now();
        const then = Object.keys(r.dests || {}).filter(k => r.dests[k] && r.dests[k].on).map(K.up).concat(r.cue ? ['SOUND ' + K.up(cues.get(r.cue) || r.cue)] : []).join(' + ') || '—';
        const flip = K.el('a'); flip.href = '#'; flip.setAttribute('role', 'switch'); flip.setAttribute('aria-checked', String(on)); flip.setAttribute('aria-label', 'Alert for ' + r.label);
        flip.append(muted ? K.B('MUTED', 'warning') : on ? K.B('ON') : K.B('OFF', 'warning'));
        const locked = a.allowed === false || a.locked;
        if (locked) flip.setAttribute('aria-disabled', 'true');
        flip.addEventListener('click', async e => {
          e.preventDefault();
          if (flip.hasAttribute('aria-disabled')) return;
          flip.setAttribute('aria-disabled', 'true');
          try { await S.notifyRouteSet(r.row, 'alert', !on); if (ctx.alive()) p.read(); }
          catch (err) { if (ctx.alive()) { status.replaceChildren(K.failed(why(err))); flip.removeAttribute('aria-disabled'); } }
        });
        const b = K.bxrow(K.col(el(K.up(r.label)), el(then, 'hint')), flip);
        b.firstChild.classList.add('sx-flush'); b.firstChild.style.flex = '1'; b.style.padding = 'var(--spacing-xs) var(--spacing-md)';
        return b;
      };
      const groups = (d.groups && d.groups.length ? d.groups : [...new Set(rows.map(r => r.group))]);
      return [status, K.grid(2, ...groups.map(g => { const list = rows.filter(r => r.group === g); return list.length ? K.sec(K.up(g || 'WATCHES') + ' · ' + list.length, list.map(rule)) : null; }))];
    }, 'READING WATCHES');
    listen(ctx, 'notify-routes', () => p.read(true));
  }

  /* ── HISTORY ─────────────────────────────────────────────────────────── */
  /* Two groups, each named once: what kind of line, and whose. No word is in both (T12). */
  const HIST = [['all', 'ALL'], ['raids', 'RAIDS'], ['orders', 'ORDERS'], ['guild', 'GUILD ACTS'], ['agent', 'AGENT'], ['you', 'BY HAND'], ['access', 'ACCESS']];
  const WHOSE = [['me', 'MINE'], ['armada', 'ARMADA'], ['guild', 'OUR GUILD']];
  const isRaid = l => /^raid/.test(String(l.route || '')) || /^raid:/.test(l.fold_key || '') || !!(l.subject && l.subject.kind === 'raid');
  const raidPlanet = l => [(/^raid:(2-\d+)$/.exec(l.fold_key || '') || [])[1], l.subject && l.subject.id, l.door && l.door.id, ...((l.refs || []).map(r => r.id))].find(id => PLANET.test(id || ''));
  const onUs = l => l.actor === 'THEM' || String(l.route || '') === 'raid_on_us';
  /* The web board being switched on or off is a kind of its own: it is not an agent acting on the game. */
  const isAccess = l => !!((l.subject && l.subject.kind === 'system' && l.subject.id === 'access') || (l.door && l.door.id === 'system/access'));
  /* Tone by kind: a raid on us is red, a warning amber, everything routine the body colour. */
  const lineTone = l => (onUs(l) ? 'destructive' : l.severity === 'important' ? 'warning' : '');
  /* The backend writes each line as a sentence. Its internal words are put the way the Console says them. */
  /* An optional plural the backend left open, "4 player(s)", is closed by its number: 1 PLAYER, 4 PLAYERS. */
  const plural = text => text.replace(/(\d[\d,.]*)(\s*[α]?\s+)((?:[A-Za-z/:'-]+ ){0,2}?)([A-Za-z]+)\((s|es)\)/g, (m, n, gap, mid, word, tail) => n + gap + mid + word + (Number(n.replace(/,/g, '')) === 1 ? '' : tail)).replace(/\((s|es)\)/g, '$1');
  const SAY = [[/ → cleared[;,]? \(?falls back to its role(?:'s built-in)?\)?/gi, ' → its role'], [/\bvirtual player(s?)\b/gi, 'Replicant$1'], [/\bprofile\b/gi, 'behaviour'], [/\btx\b/gi, 'signing'], [/\bcrew\b/gi, 'Cluster'], [/\bpherals?\b/gi, 'Cluster member'], [/\bweb dashboard\b/gi, 'web board']];
  const said = text => SAY.reduce((t, [re, to]) => t.replace(re, to), plural(String(text == null ? '' : text)));
  const ALPHA_IN = /(\d[\d,]*(?:\.\d+)?)\s*([KMB])?\s*α/gi, SCALE = { K: 1e3, M: 1e6, B: 1e9 };
  const alphaOf = m => Number(m[1].replace(/,/g, '')) * (SCALE[(m[2] || '').toUpperCase()] || 1);
  /* The Alpha a line says it moved: the first amount in its words. */
  function moved(l) { ALPHA_IN.lastIndex = 0; const m = ALPHA_IN.exec(String((l && l.words) || '')); return m && Number.isFinite(alphaOf(m)) ? alphaOf(m) : null; }
  /* Who is behind an id, from the names the backend sent with the lines (feed.rs names_for): a player by name, a
     planet or fleet by its owner, a struct by what it is, a guild by name. The id is kept where it tells two
     things apart (a planet, a struct); a bare id is shown only when nothing is known. */
  function idWord(id, names) {
    const n = (names && names[id]) || {}, kind = String(id).split('-')[0];
    const own = n.owner ? K.up(Shell.named(n.owner_name || n.owner, n.owner)) : '';
    if (kind === '1') return n.name ? K.up(Shell.named(n.name, id)) : known.players[id] ? K.up(Shell.named(known.players[id], id)) : id;
    if (kind === '0') return n.name ? K.up(n.name) : known.guilds[id] ? K.up(known.guilds[id]) : id;
    /* A planet by its own name where it has one (the lines' names carry it; so does K.places), after its owner. */
    if (kind === '2') { const pn = K.placeText(id, n.name); return pn !== id ? (own ? own + ' · ' : '') + K.up(pn) : own ? own + ' · PLANET ' + id : id; }
    if (kind === '9') return own ? own + ' · FLEET ' + id : id;
    if (kind === '5') return (n.type ? K.structName(n.type) + ' ' : '') + id;
    return id;
  }
  /* A line's words in the label face, whole (it wraps; nothing is cut): every Alpha amount is drawn by K.alpha and
     every id says who is behind it. The sentence as the backend wrote it is the title. */
  const WORD_IN = /(\d[\d,]*(?:\.\d+)?)\s*([KMB])?\s*α|(?<![\w.-])(\d{1,2}-\d{1,9})(?![\w-])/gi;
  function sentence(text, t, names) {
    const src = said(text), out = K.whole('', t); let at = 0, m;
    out.textContent = '';
    WORD_IN.lastIndex = 0;
    while ((m = WORD_IN.exec(src))) {
      out.append(src.slice(at, m.index));
      if (m[3]) { const w = idWord(m[3], names), lead = w.split(' · ')[0]; out.append(w !== m[3] && !/^\d/.test(lead) && src.toUpperCase().includes(m[3].startsWith('5-') ? w.slice(0, -m[3].length).trim() : lead) ? m[3] : w); }
      else out.append(K.alpha(alphaOf(m), t));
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
  const shape = l => [l.actor, l.order || '', (l.subject && l.subject.id) || '', isAccess(l) ? 'access' : String(l.words || '').replace(/\d[\d,.]*/g, '#')].join('|');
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
      if (r[1] === 'proofs') return void setTimeout(() => { if (ctx.alive()) Shell.go('#cluster/queue'); }, 0);
      const at = k => { const i = r.indexOf(k, 1); return i > 0 ? r[i + 1] : null; };
      return feed(ctx, { order: at('order'), subject: at('player') || at('subject'), actor: r[1] === 'agents' ? 'AGENT' : null, fixed: r.length > 1 });
    }
    if (r[0] === 'acts') return acts(ctx);
    if (r[0] === 'raid') return afterAction(ctx, r[1]);
    return feed(ctx, { scope: ['me', 'armada', 'guild'].includes(r[0]) ? r[0] : 'me', hour: r[0] === 'hour' });
  }
  /* A line's own way back, through the ticket: an Order revision, a hold or resume, one struct act. */
  function undo(ctx, l, again) {
    const inv = l.inverse || {}, does = String(inv.label || 'Undo').replace(/^Undo \((.*)\)$/, '$1');
    return Shell.ticket({ title: 'Undo', verb: /^undo$/i.test(does) ? 'UNDO' : K.up(does),
      rows: [['undoes', said(l.words)], l.subject && l.subject.label ? ['on', l.subject.label] : null, fin(inv.charge) ? ['charge', int(inv.charge)] : null, fin(inv.until_block) ? ['from block', int(inv.until_block)] : null].filter(Boolean),
      sign: async () => { await S.undoAct(inv); return { message: 'Sent' }; } }).then(ok => { if (ok && ctx.alive()) again(); return ok; });
  }
  function feed(ctx, o) {
    const st = { until: null, open: new Set() };
    const filter = o.fixed ? 'all' : ui.hist, PAGE = 200;
    const title = o.order ? 'ORDER ' + K.up(o.order) : o.actor ? 'AGENT' : o.subject ? K.up(o.subject) : null;
    ctx.host.append(o.fixed ? head('HISTORY', '#lab/history', K.L(title + (o.order && o.subject ? ' · ' + o.subject : '')))
      : chips(K.L('SHOW', 'hint'), ...HIST.map(([id, label]) => chip(label, id === filter, () => { ui.hist = id; Shell.go(location.hash); })), K.sp(),
        K.L('WHOSE', 'hint'), ...WHOSE.map(([id, label]) => chip(label, !o.hour && o.scope === id, '#lab/history/' + id)),
        chip('LAST HOUR', !!o.hour, o.hour ? '#lab/history' : '#lab/history/hour')));
    const p = pane(ctx, async () => {
      const args = { limit: PAGE };
      if (o.scope) { const me = o.scope === 'guild' ? await acct() : null; if (o.scope === 'guild' && !(me && me.guild_id)) return { lines: [], none: 'YOU ARE IN NO GUILD' }; args.scope = o.scope === 'guild' ? 'guild:' + me.guild_id : o.scope; }
      const actor = o.order ? 'ORDER ' + o.order : o.actor || { orders: 'ORDER', guild: 'GUILD', agent: 'AGENT', access: 'AGENT', you: 'YOU' }[filter];
      if (actor) args.actor = actor;
      if (o.subject) args.subject = { kind: PLAYER.test(o.subject) ? 'player' : 'object', id: o.subject };
      if (o.hour) args.since_ms = Date.now() - 3600000;
      if (st.until) args.until_ms = st.until;
      const res = await S.feed(args);
      if (res && res.error) throw new Error(res.error);
      return res;
    }, d => {
      let lines = (d.lines || []).filter(l => !l.quiet);
      if (st.until) lines = lines.filter(l => !l.pinned);
      const full = lines.length >= PAGE - 10, oldest = lines.reduce((m, l) => Math.min(m, Number(l.t_ms) || m), Infinity);
      if (filter === 'raids') lines = lines.filter(isRaid);
      /* AGENT is every line whose BY is AGENT, the web board being switched on and off included: the same rows ALL
         shows under that name (D5). ACCESS narrows to those switches alone. */
      if (filter === 'access') lines = lines.filter(isAccess);
      /* A raid is never under the routine lines: the latest are drawn first, above the rest. */
      const top = filter === 'all' && !st.until ? lines.filter(isRaid).slice(0, 3) : [];
      const groups = foldLines(lines.filter(l => !top.includes(l))).slice(0, 60);
      const names = d.names || {};
      /* WHERE: who or whose, by name; the id is the title and opens the dossier. */
      const whereWord = sub => { const w = idWord(sub.id, names); return w !== sub.id ? w : K.up(known.players[sub.id] || sub.label || sub.id); };
      const where = l => { const sub = l.subject || (l.door && OBJ.test(l.door.id || '') ? l.door : null); return sub && OBJ.test(sub.id || '') ? (a => { a.title = sub.id; a.classList.add('sx-whole'); return a; })(obj(sub.id, whereWord(sub))) : sub && sub.kind === 'order' ? K.link(K.up(sub.label || sub.id), '#armada/orders/' + encodeURIComponent(String(sub.id).toLowerCase().replace(/\s+/g, '_'))) : el(K.up((sub && (sub.label || sub.id)) || '—')); };
      /* A folded row's Alpha is the sum over its lines, and says over how many: its words are the newest line's. */
      const alphaCell = (v, n) => (v == null ? '' : n > 1 ? K.tight(K.alpha(v), K.L('IN ' + n, 'hint')) : K.alpha(v));
      const then = (l, g) => {
        const planet = isRaid(l) && raidPlanet(l);
        if (planet) return K.link('AFTER ACTION', '#lab/history/raid/' + planet);
        if (l.inverse && l.inverse.act) return K.link(/^redo$/i.test(l.inverse.label || '') ? 'REDO' : 'UNDO', () => undo(ctx, l, () => p.read()));
        if (l.door && l.door.kind === 'map' && OBJ.test(l.door.id || '')) return K.link('MAP', () => Shell.map(l.door.id));
        /* One count for a folded row: the ×N beside its words is the N this opens. */
        const more = g ? (g.rows.length > 1 ? g.rows.length : (l.lines || []).length) : 0;
        return more ? K.L(st.open.has(g.key) ? 'HIDE' : 'SHOW ' + more, 'accent') : '';
      };
      const what = (l, n) => (n > 1 ? K.tight(sentence(l.words, lineTone(l), names), K.B('×' + n)) : sentence(l.words, lineTone(l), names));
      const line = (l, g) => [g && g.rows.length > 1 ? K.L('LAST ' + when(l.t_ms)) : when(l.t_ms), el(K.up(l.order || (l.actor === 'REGISTRY' ? 'SYSTEM' : l.actor) || '—'), 'hint'), what(l, g ? g.rows.length : 1), alphaCell(g ? g.rows.reduce((a, x) => (moved(x) == null ? a : (a || 0) + moved(x)), null) : moved(l), g ? g.rows.length : 1), where(l), then(l, g)];
      const under = l => [K.L(when(l.t_ms), 'hint'), '', sentence(l.words, 'hint', names), alphaCell(moved(l)), '', ''];
      const rows = [], of = [];
      for (const g of groups) {
        rows.push(line(g.head, g)); of.push(g);
        if (st.open.has(g.key)) for (const l of (g.rows.length > 1 ? g.rows : g.head.lines || [])) { rows.push(under(l)); of.push(null); }
      }
      const cols = [['WHEN', 13], ['BY', 12], ['WHAT', 40], ['ALPHA', 10], ['WHERE', 12], ['', 13]];
      const toggle = i => { const g = of[i]; if (!g || !(g.rows.length > 1 || (g.head.lines || []).length)) return; if (st.open.has(g.key)) st.open.delete(g.key); else st.open.add(g.key); p.paint(); };
      const shownLines = groups.reduce((n, g) => n + g.rows.length, 0) + top.length;
      return [top.length ? K.sec('RAIDS · LATEST', wraps(K.table(cols, top.map(l => line(l, null))))) : null,
        rows.length ? wraps(K.table(cols, rows, { onRow: toggle })) : top.length ? null : K.empty(d.none || (st.until ? 'NOTHING OLDER' : o.hour ? 'NOTHING IN THE LAST HOUR' : 'NOTHING RECORDED YET')),
        K.tight(K.L(shownLines + ' LINES' + (groups.length + top.length < shownLines ? ' IN ' + (groups.length + top.length) + ' ROWS' : '') + (o.hour ? ' · LAST HOUR' : '') + (st.until ? ' · BEFORE ' + when(st.until + 1) : ''), 'hint'), o.fixed ? null : K.link('ACTS', '#lab/history/acts'), o.fixed ? null : K.link('LAST RAID', '#lab/history/raid'), K.sp(), st.until ? K.link('NEWEST', () => { st.until = null; st.open.clear(); p.read(); }) : null, full && Number.isFinite(oldest) ? K.link('OLDER', () => { st.until = oldest - 1; st.open.clear(); p.read(); }) : null)];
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
    pane(ctx, () => S.timeline(planet ? { window: '7d', scope: 'armada', planet } : { window: '7d', scope: 'armada' }), d => {
      const raid = d.raid || null, names = d.names || {}, where = d.planet || planet;
      const lo = raid && fin(raid.from_ms) ? Number(raid.from_ms) : raid && fin(raid.after_ms) ? Number(raid.after_ms) + 1 : -Infinity, hi = raid && fin(raid.to_ms) ? Number(raid.to_ms) : Infinity;
      const inRaid = t => Number(t) >= lo && Number(t) <= hi;
      const marks = (d.lanes || []).flatMap(l => (l.marks || []).map(m => Object.assign({ ambit: l.ambit }, m))).filter(m => inRaid(m.t_ms)).sort((a, b) => a.t_ms - b.t_ms);
      const ends = (d.ends || []).filter(e => inRaid(e.t_ms)), end = ends.slice().sort((a, b) => b.t_ms - a.t_ms)[0];
      const fleets = (d.fleet || []).filter(f => inRaid(f.t_ms)), proofs = (d.proof || []).filter(pr => inRaid(pr.from_ms));
      /* Who: a name where one is known (the id stays in the title and opens the dossier), else the id. */
      const pname = id => { const n = (names.players || {})[id]; return n ? K.up(Shell.named(n, id)) : String(id || '—'); };
      const gname = id => (id ? K.up((names.guilds || {})[id] || id) : '');
      const who = id => { if (!PLAYER.test(id || '')) return K.L('—'); const a = obj(id, pname(id)); a.title = id; return a; };
      const raider = (raid && raid.raider) || (end && end.raider), defender = (raid && raid.defender) || (end && end.defender), owner = d.planet_owner || defender;
      const side = (raid && raid.side) || (end && end.side) || 'neither';
      /* TEST IN SIM carries this raid over: its planet, and its raider when one is named (the simulator's raid mode). */
      const simRoute = PLANET.test(where || '') ? '#sim/raid/' + where + (PLAYER.test(raider || '') ? '/' + raider : '') : '#sim';
      const live = !!(raid && raid.live);
      const result = end ? K.B(K.raidEnd(end.status).result, end.outcome === 'landed' && end.side === 'us' || end.outcome !== 'landed' && end.side === 'them' ? 'solid' : end.side === 'neither' ? 'default' : 'destructive') : K.B(live ? 'UNDER WAY' : 'NO END YET', 'warning');
      const guildOf = g => (g ? K.link(gname(g), () => Shell.dossier(g), 'hint') : null);
      const back = head('HISTORY', '#lab/history', K.L('RAID'), who(raider), guildOf(raid && raid.raider_guild), K.L('ON', 'hint'), who(defender), guildOf(raid && raid.defender_guild), result);
      if (!marks.length && !end && !fleets.length && !raid) return [head('HISTORY', '#lab/history', K.L('RAID · ' + (where || '—'))), K.empty('NO RAID IN THE RECORD')];
      const people = K.flow(K.L('PLANET', 'hint'), where ? K.place(where, (names[where] || {}).name, { link: () => Shell.dossier(where), says: 'Dossier of ', room: true }) : K.L('—'), owner && owner !== defender ? K.L('OWNER', 'hint') : null, owner && owner !== defender ? who(owner) : null,
        owner && owner !== defender && d.planet_owner_guild ? guildOf(d.planet_owner_guild) : null, raid && raid.fleet ? K.L('RAIDING FLEET', 'hint') : null, raid && raid.fleet ? K.L(raid.fleet) : null);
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

  /* ── RECORD ──────────────────────────────────────────────────────────── */
  const LADDER = { d: [1, 10, 50, 250, 1000, 5000], rare: [1, 3, 10, 25, 50, 100], damage: [10, 100, 500, 2000, 10000, 50000], ore: [1e3, 1e4, 1e5, 1e6, 1e7, 1e8], alpha: [1e6, 1e7, 1e8, 1e9, 1e10, 1e11], feat: [1] };
  const AWARDS = [['raids_won', 'RAIDS WON', 'raid', 'd'], ['ore_seized', 'ORE TAKEN', 'ore-ready', 'ore'], ['raids_repelled', 'RAIDS REPELLED', 'defend', 'd'], ['kills', 'STRUCTS DESTROYED', 'wreckage', 'd'], ['cmd_kills', 'COMMAND SHIPS DESTROYED', 'cmd-post', 'rare'], ['counter_kills', 'COUNTER KILLS', 'counter', 'rare'],
    ['damage_dealt', 'DAMAGE DEALT', 'dmg', 'damage'], ['damage_blocked', 'DAMAGE BLOCKED', 'kinetic-barrier', 'damage'], ['ore_mined', 'ORE EXTRACTED', 'mine', 'ore'], ['alpha_refined', 'ALPHA REFINED', 'refine', 'alpha'], ['structs_built', 'STRUCTS BUILT', 'deploy', 'd'], ['planets_drained', 'PLANETS DRAINED', 'planet', 'rare'],
    ['feat_breach_kill', 'BREACH KILL', 'planetary-shield', 'feat'], ['feat_double_tap', 'DOUBLE TAP', 'cmd-post', 'feat'], ['feat_payback', 'PAYBACK', 'enemy-tile', 'feat'], ['feat_dry_well', 'DRY WELL', 'undiscovered-ore', 'feat']];
  const counter = (d, key) => (d.counters && Object.prototype.hasOwnProperty.call(d.counters, key) && fin(d.counters[key]) ? Number(d.counters[key]) : null);
  function record(ctx) {
    const r = ctx.rest;
    if (r[0] === 'lookup') return lookup(ctx, r.slice(1));
    const hulls = r[0] === 'hulls', named = hulls ? r[1] : r[0];
    if (named && !PLAYER.test(named)) return void ctx.host.append(K.failed(named + ' is not a player id'), K.link('YOUR RECORD', '#lab/record'));
    if (hulls) return void pane(ctx, async () => {
      const me = await acct(), id = named || (me && me.player_id);
      if (!id) throw new Error('No player selected.');
      return { id, own: !!(me && me.player_id === id), ach: achievements(id, await S.playerAchievements(id)) };
    }, (d, p) => drawHulls(d, p), 'READING THE RECORD');
    /* Four reads of very different speed. Each part is drawn when its own read lands: who it is first, then the
       tallies, the ranks and the head to head, each with its own reading or failure. `undefined` = still reading. */
    const d = { id: named || null, own: false, ach: undefined, profile: undefined, snap: undefined, harm: undefined, err: {} };
    const slot = K.stack(K.loading('READING THE RECORD')), find = K.input('Find a player', 'NAME OR 1-194', ''), found = K.col();
    ctx.host.append(slot);
    /* Typing lists the players found; Enter opens the first of them (or the id as typed). */
    const sug = { q: '', list: null, turn: 0 };
    const pickOf = pl => '#lab/record/' + pl.player_id;
    async function look(q, thenPick) {
      const turn = ++sug.turn;
      found.replaceChildren(K.loading('LOOKING'));
      try {
        const res = await S.playerSearch(q);
        if (!ctx.alive() || turn !== sug.turn) return;
        const list = ((res && res.results) || []).filter(pl => PLAYER.test(pl.player_id || '')).slice(0, 6);
        sug.q = q; sug.list = list;
        if (thenPick && list.length) return Shell.go(pickOf(list[0]));
        found.replaceChildren(...(list.length ? list.map((pl, i) => K.tight(K.link(K.up(pl.username || pl.player_id), pickOf(pl), i ? 'accent' : 'primary'), K.sp(), K.L(pl.player_id, 'hint'))) : [K.empty('NO PLAYER FOUND')]));
      } catch (err) { if (ctx.alive() && turn === sug.turn) found.replaceChildren(K.failed(why(err), () => look(q, thenPick), true)); }
    }
    let typing = null;
    ctx.cleanup(() => clearTimeout(typing));
    find.field.addEventListener('input', () => {
      clearTimeout(typing);
      const q = find.field.value.trim();
      if (q.length < 2 || PLAYER.test(q)) { sug.turn++; sug.list = null; found.replaceChildren(); return; }
      typing = setTimeout(() => { if (ctx.alive()) look(q, false); }, 300);
    });
    find.field.addEventListener('keydown', e => {
      if (e.key !== 'Enter') return;
      e.preventDefault(); clearTimeout(typing);
      const q = find.field.value.trim();
      if (!q) return;
      if (PLAYER.test(q)) return Shell.go('#lab/record/' + q);
      if (sug.q === q && sug.list && sug.list.length) return Shell.go(pickOf(sug.list[0]));
      look(q, true);
    });
    const paint = () => {
      if (!ctx.alive()) return;
      const held = slot.contains(document.activeElement) && document.activeElement === find.field;
      try { const out = drawRecord(d, { find, found, again }); slot.replaceChildren(); K.add(slot, [out]); } catch (e) { slot.replaceChildren(K.failed(e)); }
      if (held) find.field.focus();
    };
    /* Each part settles: its reading, or a failure with a retry. One that does not answer in `WAIT[key]` is a
       failure too, so no line of the record reads forever. The tallies last drawn for this player stay on screen
       while they are read again. */
    const WAIT = { ach: 45000 * patience(), profile: 20000 * patience(), snap: 20000 * patience(), harm: 30000 * patience() };
    const part = (key, read) => {
      const kept = key === 'ach' ? tallied.get(d.id) : undefined;
      d[key] = kept; delete d.err[key];
      return within(Promise.resolve().then(read), WAIT[key], RECORD_PART[key]).then(v => { d[key] = v == null ? null : v; if (key === 'ach' && v) tallied.set(d.id, v); }, e => { if (d[key] === undefined || d[key] === null) { d[key] = null; d.err[key] = why(e); } }).then(paint);
    };
    const READS = { ach: () => S.playerAchievements(d.id).then(a => achievements(d.id, a)), profile: () => S.playerProfile(d.id), snap: () => S.gameStats(), harm: () => S.harm('30d') };
    function again(key) { if (key === 'ach') tallied.delete(d.id); part(key, READS[key]); paint(); }
    acct().then(me => {
      if (!ctx.alive()) return;
      d.id = named || (me && me.player_id) || null;
      if (!d.id) return void slot.replaceChildren(K.failed('No player selected.'));
      d.own = !!(me && me.player_id === d.id);
      for (const key of d.own ? ['ach', 'profile', 'snap', 'harm'] : ['ach', 'profile', 'snap']) part(key, READS[key]);
      paint();
    });
  }
  /* The tallies last read, by player, for this session. */
  const tallied = new Map();
  const RECORD_PART = { ach: 'The tallies', profile: 'The player', snap: 'The ranks', harm: 'The head to head' };
  function achievements(id, a) {
    if (!a || a.player_id !== id || !Array.isArray(a.hulls)) throw new Error('Service record unavailable.');
    return a;
  }
  function drawRecord(d, ui2) {
    const a = d.ach || {}, c = key => counter(a, key), who = (d.profile && d.profile.entity && d.profile.entity.Player) || {}, guild = d.profile && d.profile.guild;
    const isAlpha = key => key.startsWith('alpha_');
    const n = key => (c(key) == null ? '—' : key.startsWith('ore_') ? big(c(key)) : isAlpha(key) ? alpha(c(key)) : int(c(key)));
    const sub = (label, key, after) => (c(key) == null ? '' : isAlpha(key) ? label : label + ' ' + n(key) + (after ? ' ' + after : ''));
    /* A tile and the reading under it; an Alpha reading under it is drawn by K.alpha. */
    const tile = (label, key, under, underKey, t, after) => { const b = K.stat(label, n(key), sub(under, underKey, after), t); if (isAlpha(underKey) && c(underKey) != null) b.lastChild.append(' ', alpha(c(underKey), 'hint')); return b; };
    const tops = (d.snap && d.snap.players_top) || {}, rank = key => { const row = (tops[key] || []).find(x => x.player_id === d.id); return row ? '#' + int(row.rank) : '—'; };
    /* One part of the record: still reading, failed in the backend's words, or drawn. */
    const partOf = (key, what, draw) => (d[key] === undefined ? K.loading(what) : d.err[key] ? K.failed(d.err[key], () => ui2.again(key), true) : draw());
    const awards = AWARDS.map(([key, name, icon, ladder]) => { const v = c(key), rungs = LADDER[ladder], tier = v == null ? 0 : rungs.filter(x => v >= x).length; return { key, name, icon, v, tier, next: rungs[tier] || null, feat: ladder === 'feat' }; });
    const earned = awards.filter(x => x.tier > 0);
    const award = x => {
      const tail = x.tier && (x.feat || !x.next) ? K.B('EARNED', 'solid') : (() => { const w = K.el('div'); w.style.width = '70px'; w.append(K.bar(x.v == null || !x.next ? 0 : x.v / x.next * 100)); return K.tight(x.tier ? K.B('TIER ' + x.tier, 'solid') : null, w); })();
      const b = K.bxrow(K.ibox(x.icon, x.tier ? 'accent-primary' : 'accent-secondary'), K.col(el(x.name), x.v == null ? el('NOT RECORDED', 'hint') : x.feat ? el(x.tier ? 'DONE' : 'NOT YET', 'hint') : K.add(el('', 'hint'), [isAlpha(x.key) ? alpha(x.v, 'hint') : n(x.key), x.next ? ' OF ' : null, x.next ? (isAlpha(x.key) ? alpha(x.next, 'hint') : big(x.next)) : null])), tail);
      b.children[1].classList.add('sx-flush'); b.children[1].style.flex = '1'; b.style.padding = 'var(--spacing-xs) var(--spacing-sm)';
      return b;
    };
    const against = ((d.harm && d.harm.guilds) || []).map(g => ({ g, by: Number(g.raids_by && g.raids_by.landed) || 0, on: Number(g.raids_on && g.raids_on.landed) || 0 })).filter(x => x.by + x.on > 0).sort((x, y) => (y.by + y.on) - (x.by + x.on)).slice(0, 5);
    const unread = Object.keys(a.unavailable || {});
    const ourGuild = d.harm && Array.isArray(d.harm.ours) && d.harm.ours.length > 1 ? 'OUR GUILDS' : 'OUR GUILD';
    const name = d.own ? 'YOU' : (n => (n === d.id ? '' : K.up(n)))(Shell.named(who.name || '', d.id));
    /* Whose record this is: one player's own acts, from their first block. A raid a Replicant ran is in that
       Replicant's record, and in Armada ▸ Raids, not here. */
    const scope = K.tight(K.L((d.own ? 'YOU ALONE' : d.id + ' ALONE') + ' · SINCE THE FIRST BLOCK', 'hint'), K.sp(), d.own ? K.link('WHOLE ARMADA · 24 H', '#armada/raids') : null);
    const tallies = [].concat(partOf('ach', 'READING THE TALLIES', () => [scope,
      tightGrid(3, tile('RAIDS WON', 'raids_won', 'OF', 'raids_launched', '', 'STARTED'), tile('ORE TAKEN', 'ore_seized', 'LOST', 'ore_forfeited'), tile('DESTROYED', 'kills', 'LOST', 'structs_lost'),
        tile('ORE MINED', 'ore_mined', 'REFINED', 'alpha_refined'), tile('DAMAGE DEALT', 'damage_dealt', 'TAKEN', 'damage_taken'), tile('REPELLED', 'raids_repelled', 'BUILT', 'structs_built', 'primary')),
      K.L('AWARDS · ' + earned.length + ' OF ' + awards.length, 'hint'), ...earned.concat(awards.filter(x => !x.tier)).map(award)]));
    const left = K.col(
      K.row(K.pp(who.pfpClientRenderAttributes || null, 32), K.col(K.L((name ? name + ' ' : '') + d.id), d.profile === undefined ? K.loading('READING') : el(K.up((guild && (guild.name || guild.tag)) || who.guildId || 'NO GUILD'), 'hint')), K.sp(), rank('alpha') !== '—' ? K.B(rank('alpha') + ' BY ALPHA', 'solid') : null, d.own ? null : K.link('YOUR RECORD', '#lab/record')),
      ...tallies);
    left.firstChild.classList.add('sx-flush');
    const right = K.stack(
      /* The head to head is the whole guild's, not this player's (mcp_harm: `ours` are our guilds): its title says
         so (D3). Each rival's name has a line of its own and is read whole (L1). */
      d.own ? K.sec(ourGuild + ' · RAIDS · 30 DAYS', partOf('harm', 'READING', () => (against.length ? against.map(x => { const row = K.col(K.link(K.up(x.g.name || x.g.guild_id), () => Shell.dossier(x.g.guild_id)), K.tight(K.L(int(x.by) + ' WON', x.by > x.on ? 'primary' : ''), K.sp(), K.L(int(x.on) + ' LOST', x.by < x.on ? 'destructive' : 'hint'))); row.firstChild.classList.add('sx-whole'); row.firstChild.title = x.g.guild_id; row.classList.add('sx-flush'); return row; }) : K.empty(d.harm ? 'NO RAIDS EITHER WAY' : 'NOT READ')))) : null,
      K.sec('WHERE ' + (d.own ? 'YOU RANK' : 'THEY RANK'), partOf('snap', 'READING', () => [K.kv('ALPHA', rank('alpha')), K.kv('ORE', rank('ore')), K.kv('POWER', rank('structs_load'))])),
      d.ach ? K.sec('RECORD', K.kv('COMBAT', a.coverage && a.coverage.combat === 'full' ? 'RECORDED' : 'NOT RECORDED', a.coverage && a.coverage.combat === 'full' ? 'primary' : 'warning'), ...unread.map(k => K.kv(k === 'ledger' ? 'ALPHA' : words(k), 'NOT READ', 'warning')), K.kv('BLOCK', int(a.height))) : null,
      K.col(K.link('HULL TALLY', '#lab/record/hulls' + (d.own ? '' : '/' + d.id)), K.link('HISTORY', '#lab/operations/player/' + d.id), K.link('DOSSIER', () => Shell.dossier(d.id))),
      K.sec('SEE ANOTHER PLAYER', ui2.find, ui2.found));
    return K.grid('minmax(0, 1fr) 200px', left, right);
  }
  function drawHulls(d, p) {
    const all = d.ach.hulls, num = v => (fin(v) ? Number(v) : null);
    let rows = ui.hulls === 'combat' ? all.filter(h => num(h.kills) != null || num(h.damage) != null) : all.slice();
    if (ui.hulls === 'lost') rows = all.slice().sort((x, y) => (num(y.lost) || 0) - (num(x.lost) || 0));
    const per = 11, pages = Math.max(1, Math.ceil(rows.length / per)), page = Math.min(ui.hullPage, pages - 1), shown = rows.slice(page * per, page * per + per);
    const total = key => { const v = all.map(h => num(h[key])).filter(x => x != null); return v.length ? int(v.reduce((x, y) => x + y, 0)) : '—'; };
    /* BUILT per hull counts the builds whose struct the guild can still name (achievements.rs name_built_hulls: a
       struct destroyed since is no longer an object, so its build has no type). LOST counts every one destroyed.
       The two are not parts of one whole, so LOST is never written "OF" BUILT (D2), and a hull whose named builds
       are fewer than its losses has no kills-each figure: its denominator is known to be short. */
    const sumBuilt = all.map(h => num(h.built)).filter(x => x != null).reduce((x, y) => x + y, 0), everBuilt = counter(d.ach, 'structs_built');
    const partial = everBuilt != null && sumBuilt < everBuilt;
    const each = h => (num(h.kills) != null && num(h.built) > 0 && num(h.built) >= (num(h.lost) || 0) ? num(h.kills) / num(h.built) : null);
    const traded = all.filter(h => each(h) != null), best = traded.slice().sort((x, y) => each(y) - each(x))[0], worst = traded.filter(h => num(h.lost) > 0).sort((x, y) => each(x) - each(y))[0];
    const side = (title, h, t) => K.sec(title, h ? [K.tight(K.L(K.structName(h.type))), K.kv('KILLS EACH', each(h).toFixed(1), t), K.kv(partial ? 'BUILT · TYPE KNOWN' : 'BUILT', int(h.built)), K.kv('LOST', int(h.lost), t === 'warning' && num(h.lost) ? 'destructive' : '')] : K.empty('NOT ENOUGH COMBAT'));
    const ambits = (d.ach.ambits && d.ach.ambits.kills) || {};
    const set = (k, v) => { ui[k] = v; if (k === 'hulls') ui.hullPage = 0; p.paint(); };
    return K.grid('minmax(0, 1fr) 200px',
      K.stack(chips(K.back('RECORD', '#lab/record' + (d.own ? '' : '/' + d.id)), K.L(d.own ? 'HULLS' : 'HULLS · ' + d.id), K.sp(), chip('COMBAT', ui.hulls === 'combat', () => set('hulls', 'combat')), chip('ALL ' + all.length, ui.hulls === 'all', () => set('hulls', 'all')), chip('LOST MOST', ui.hulls === 'lost', () => set('hulls', 'lost'))),
        shown.length ? K.table([['HULL', 36], [partial ? 'BUILT · KNOWN' : 'BUILT', 18], ['LOST', 12], ['KILLS', 12], ['DAMAGE', 22]], shown.map(h => [el(K.structName(h.type)), int(h.built), num(h.lost) ? K.L(int(h.lost), 'destructive') : int(h.lost), best && h === best ? K.L(int(h.kills), 'primary') : int(h.kills), int(h.damage)])) : K.empty(all.length ? 'NO COMBAT RECORDED' : 'NO HULLS RECORDED'),
        K.tight(K.L(rows.length ? (page * per + 1) + '–' + (page * per + shown.length) + ' OF ' + rows.length : '0', 'hint'), K.sp(), page > 0 ? K.link('BACK', () => set('hullPage', page - 1)) : null, page < pages - 1 ? K.link('NEXT', () => set('hullPage', page + 1)) : null)),
      K.stack(side('BEST HULL', best, 'primary'), worst && worst !== best ? side('WORST TRADE', worst, 'warning') : null,
        K.sec('TOTAL · SINCE THE FIRST BLOCK', K.kv('BUILT', everBuilt != null ? int(everBuilt) : total('built')), partial ? K.kv('TYPE KNOWN', int(sumBuilt)) : null, K.kv('LOST', total('lost')), K.kv('KILLS', total('kills')), ...['space', 'air', 'land', 'water'].filter(k => fin(ambits[k])).map(k => K.tight(K.sic(k), K.L(K.up(k), 'hint'), K.sp(), K.L(int(ambits[k]))))),
        K.link('TEST IN THE SIMULATOR', '#sim')));
  }

  /* ── Lookup: find a player, read one object ──────────────────────────── */
  /* A planet, as a player reads one (W15): who owns it, its shield and ore, whether it is open and whether it is
     being raided, then what stands in each ambit. The chain's own fields are under CHAIN RECORD, shut until asked for. */
  const LIVE_RAID = new Set(['initiated', 'ongoing', 'shieldsVulnerable']);
  function planetSummary(id, rec, body, main, seen, o) {
    const attrs = body.planetAttributes || {}, grid = body.gridAttributes || {}, s = seen || {};
    const owner = PLAYER.test(s.owner || '') ? s.owner : PLAYER.test(main.owner || '') ? main.owner : '';
    const ownerName = s.owner_name ? K.up(Shell.named(s.owner_name, owner)) : '';
    const shield = fin(s.planetary_shield) ? s.planetary_shield : fin(attrs.planetaryShield) ? attrs.planetaryShield : null;
    const ore = fin(s.stored_ore) ? s.stored_ore : null, ground = fin(grid.ore) ? grid.ore : null;
    const raid = String(s.raid_status || ''), live = LIVE_RAID.has(raid), end = raid ? K.raidEnd(raid) : null;
    const armed = fin(attrs.blockStartRaid) && Number(attrs.blockStartRaid) > 0 ? Number(attrs.blockStartRaid) : fin(s.block_start_raid) && Number(s.block_start_raid) > 0 ? Number(s.block_start_raid) : null;
    const ownerLink = owner ? (a => { a.title = owner; return a; })(obj(owner, ownerName ? ownerName + ' ' + owner : owner)) : K.L('UNCLAIMED', 'hint');
    /* The planet by the name its own record carries (kept for every other screen), its id beside it. */
    K.places.set(id, main.name || K.places.name(id));
    const head = K.flow(K.places.name(id) ? K.place(id, null, { link: false, room: true }) : K.L('PLANET ' + id), live ? K.B('UNDER RAID', 'destructive') : seen ? K.B('NO RAID') : null,
      s.owner_defenses_secure === false ? K.B('OPEN', 'warning') : s.owner_defenses_secure === true ? K.B('SECURE') : null, s.owner_overloaded ? K.B('OWNER OFFLINE', 'warning') : null, main.status ? K.L(K.up(main.status), 'hint') : null);
    const ambits = ['space', 'air', 'land', 'water'].filter(a => Array.isArray(main[a]));
    const slots = a => (fin(main[a + 'Slots']) ? Number(main[a + 'Slots']) : main[a].length), held = a => main[a].filter(x => OBJ.test(x || ''));
    const fleets = Array.isArray(s.fleets) ? s.fleets.filter(x => OBJ.test(x || '')) : null;
    const raw = o.scalars(main).filter(k => !/ttributes$/.test(k)), rawAttrs = o.scalars(attrs), rawGrid = o.scalars(grid);
    return [head, K.grid('minmax(0, 1fr) 220px',
      K.stack(
        K.sec('PLANET', K.kv('OWNER', ownerLink), K.kv('SHIELD', shield == null ? '—' : int(shield)), K.kv('ORE STORED', ore == null ? '—' : int(ore), ore ? 'warning' : ''), K.kv('ORE IN THE GROUND', ground == null ? '—' : int(ground)),
          fleets ? K.kv('FLEETS HERE', fleets.length ? K.flow(...fleets.slice(0, 6).map(x => obj(x))) : '0') : null),
        K.sec('RAID', !seen ? K.kv('STATE', 'NOT READ', 'warning') : raid ? [K.kv('STATE', end.result + (end.cause ? ' · ' + end.cause : ''), live ? 'destructive' : ''),
          PLAYER.test(s.raider_id || '') ? K.kv('BY', (a => { a.title = s.raider_id; return a; })(obj(s.raider_id, s.raider_name ? K.up(Shell.named(s.raider_name, s.raider_id)) + ' ' + s.raider_id : s.raider_id))) : null,
          OBJ.test(s.raiding_fleet || '') ? K.kv('FLEET', obj(s.raiding_fleet)) : null, armed ? K.kv('PROOF FROM BLOCK', int(armed)) : null] : K.kv('STATE', 'NO RAID'),
          K.link('AFTER ACTION', '#lab/history/raid/' + id)),
        ambits.length ? K.sec('STRUCTS', ambits.map(a => K.tight(K.sic(a), K.L(K.up(a), 'hint'), K.L(held(a).length + ' OF ' + slots(a), 'hint'), K.sp(), ...held(a).slice(0, 6).map(x => obj(x))))) : null),
      K.stack(
        K.sec('DO', K.link('OPEN ON THE MAP', () => Shell.map(id)), K.link('DOSSIER', () => Shell.dossier(id)), owner ? K.link('OWNER RECORD', '#lab/record/' + owner) : null, K.link('HISTORY', '#lab/operations/subject/' + id), K.kv('BLOCK', int(rec.height))),
        K.sec('CHAIN RECORD', o.open.raw ? [...raw.map(k => K.kv(o.label(k), o.show(k, main[k]))), ...rawAttrs.map(k => K.kv(o.label(k), o.show(k, attrs[k]))), ...rawGrid.map(k => K.kv(o.label(k), o.show(k, grid[k])))] : null,
          K.link(o.open.raw ? 'HIDE' : 'SHOW ' + (raw.length + rawAttrs.length + rawGrid.length) + ' FIELDS', () => { o.open.raw = !o.open.raw; o.again(); }))))];
  }
  const POWER_KEYS = new Set(['capacity', 'load', 'structsLoad', 'connectionCapacity', 'power', 'connectionCapacityMaximum']);
  function lookup(ctx, rest) {
    const q0 = rest[0] === 'find' ? rest.slice(1).join('/') : '';
    const find = K.input('Find', 'NAME OR ID · 1-194 · 2-223', q0);
    const run = () => { const q = find.field.value.trim(); if (q) Shell.go(OBJ.test(q) ? '#lab/lookup/object/' + q : '#lab/lookup/find/' + encodeURIComponent(q)); };
    find.field.addEventListener('keydown', e => { if (e.key === 'Enter') run(); });
    ctx.host.append(K.row(K.L('LOOKUP'), find, K.btn('FIND', 'secondary', run)));
    if (rest[0] === 'object') {
      const id = rest[1] || '';
      if (!OBJ.test(id)) return void ctx.host.append(K.failed('Use an exact object ID'));
      /* A planet's page is its own summary (W15), with DOSSIER one press away: the float is not laid over it. */
      if (!PLANET.test(id) && window.Dossier && Shell.dossier !== plainDossier) setTimeout(() => { if (ctx.alive()) Shell.dossier(id); }, 0);
      /* A planet is read twice: its chain record, and what the app observes there now (owner, shield, raid). The
         second is the summary a player came for; when it cannot be read the record is still drawn. */
      const isPlanet = PLANET.test(id), open = { raw: !isPlanet };
      pane(ctx, async () => { const [recs, seen] = await Promise.all([S.objectRecords([id]), isPlanet ? Promise.resolve().then(() => S.raidState(id)).catch(() => null) : null]); return Object.assign({}, recs, { seen: seen && seen.snapshot ? seen.snapshot : null }); }, (d, p) => {
        const rec = ((d && d.records) || []).find(x => x.id === id);
        if (!rec) return K.empty('NO RECORD RETURNED');
        if (rec.absent) return K.empty('NO SUCH OBJECT · ' + id);
        if (rec.error) return K.failed(rec.error);
        const body = rec.record || {}, mainKey = Object.keys(body).find(k => body[k] && typeof body[k] === 'object' && !Array.isArray(body[k]) && body[k].id === id) || Object.keys(body)[0], main = body[mainKey] || {};
        const scalars = o => Object.keys(o || {}).filter(k => o[k] !== '' && o[k] != null && typeof o[k] !== 'object');
        const show = (k, v) => (OBJ.test(String(v)) && String(v) !== id ? obj(String(v)) : POWER_KEYS.has(k) && fin(v) ? K.watts(v) : /^structs1[0-9a-z]{20,}$/.test(String(v)) ? address(v) : K.whole(K.up(v)));
        const label = k => words(k.replace(/([a-z])([A-Z])/g, '$1 $2'));
        if (isPlanet) return planetSummary(id, rec, body, main, d.seen, { open, again: () => p.paint(), scalars, show, label });
        const grid = body.gridAttributes || {}, kind = id.split('-')[0];
        const lists = Object.keys(main).filter(k => Array.isArray(main[k]) && main[k].some(x => OBJ.test(x || '')));
        return K.grid('minmax(0, 1fr) 220px',
          K.stack(K.sec((KIND[kind] || 'OBJECT') + ' ' + id, scalars(main).filter(k => !/ttributes$/.test(k)).slice(0, 14).map(k => K.kv(label(k), show(k, main[k])))),
            lists.length ? K.sec('HOLDS', lists.map(k => K.tight(K.L(K.up(k), 'hint'), K.sp(), ...main[k].filter(x => OBJ.test(x || '')).slice(0, 6).map(x => obj(x))))) : null),
          K.stack(scalars(grid).length ? K.sec('GRID', scalars(grid).slice(0, 9).map(k => K.kv(words(k.replace(/([a-z])([A-Z])/g, '$1 $2')), show(k, grid[k])))) : null,
            K.sec('DO', kind === '1' ? [K.link('SERVICE RECORD', '#lab/record/' + id), K.link('HISTORY', '#lab/operations/player/' + id)] : null, kind === '9' ? K.link('OPEN ON THE MAP', () => Shell.map(id)) : null, kind !== '1' ? K.link('HISTORY', '#lab/operations/subject/' + id) : null, K.kv('BLOCK', int(rec.height)))));
      }, 'READING ' + id);
      return;
    }
    if (!q0) return void ctx.host.append(K.empty('NAME A PLAYER OR AN OBJECT'));
    pane(ctx, () => S.playerSearch(q0), d => {
      const list = (d && d.results) || [];
      return list.length ? K.table([['PLAYER', 40], ['ID', 20], ['GUILD', 20], ['PLANET', 20]], list.map(pl => [el(K.up(Shell.named(pl.username || '—', pl.player_id))), pl.player_id, guildCell(pl), pl.planet_id ? K.place(pl.planet_id, pl.planet_name, { link: false }) : '—']), { onRow: i => Shell.go('#lab/lookup/object/' + list[i].player_id), doors: peopleRows(list).doors }) : K.empty('NO PLAYER FOUND');
    }, 'LOOKING');
  }

  /* ── The room ────────────────────────────────────────────────────────── */
  const OWNS = { growth: 'telemetry', network: 'telemetry', charts: 'stats', lookup: 'record', operations: 'history', sound: 'stats', trace: 'stats' };
  Shell.register('lab', {
    title: 'Intel',
    about: 'stats, telemetry, grass, history, record',
    subs: [['stats', 'STATS'], ['telemetry', 'TELEMETRY'], ['grass', 'GRASS'], ['history', 'HISTORY'], ['record', 'RECORD']],
    owns: part => OWNS[part] || null,
    render(ctx) {
      const r = ctx.rest;
      if (r[0] === 'sound' || r[0] === 'trace') return void setTimeout(() => { if (ctx.alive()) Shell.go('#settings/sound'); }, 0);
      if (ctx.sub === 'stats') return r[0] === 'charts' ? charts(ctx, r.slice(1)) : r[0] === 'contest' ? contest(ctx) : stats(ctx);
      if (ctx.sub === 'telemetry') return telemetry(ctx);
      if (ctx.sub === 'grass') return grass(ctx);
      if (ctx.sub === 'history') return history(ctx);
      return record(ctx);
    },
  });
})();
