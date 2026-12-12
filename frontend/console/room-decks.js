/* Structs Desktop — Decks.
 *
 * A deck is a saved layout of cards (the backend's workspaces). Each card is a
 * small live reading with its age and one action that leads into a room.
 *
 *   #decks                      the active deck (or the library when none)
 *   #decks/<name>               a deck
 *   #decks/<name>/share         share it: codes, seats, open a code
 *   #decks/library              the card library and every saved deck
 *   #decks/saved/<name>[/…]     the old route, still opened by other windows
 */
(function () {
  'use strict';
  const K = window.Kit, Shell = window.Shell;
  const TABS = 4, OLD_MS = 5 * 60000, EVERY_MS = 15000;
  const LAST = 'structs.decks.last';
  const titles = new Map();
  let indexCache = null;

  /* ── Small local pieces ───────────────────────────────────────────────── */
  const center = (...kids) => { const r = K.tight(...kids); r.style.justifyContent = 'center'; return r; };
  const act = (text, to, tone) => K.tight(K.link(text, to, tone));
  const hhmm = ms => { const d = new Date(ms); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
  const pct = (a, b) => (Number(b) > 0 ? Math.round((Number(a) / Number(b)) * 100) : null);
  const fin = v => (v != null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null);
  function coin(a) {
    const e = Number.isFinite(Number(a.exponent)) ? Number(a.exponent) : 0;
    if (a.amount_p != null && Number.isFinite(Number(a.amount_p))) return Number(a.amount_p) / 10 ** e;
    if (a.amount_exact != null && Number.isFinite(Number(a.amount_exact))) return Number(a.amount_exact) / 10 ** e;
    return fin(a.amount);
  }
  const fill = K.put;
  const count = v => (fin(v) == null ? '—' : K.num(v));
  const STAT_SECTIONS = { trends: 'TRENDS', universe: 'GALAXY', players: 'PLAYERS', raids: 'RAIDS', guilds: 'GUILDS' };
  const iconLink = (icon, label, fn) => { const a = K.link('', fn); a.replaceChildren(K.ic(icon)); a.setAttribute('aria-label', label); return a; };

  /* ── The card kinds ───────────────────────────────────────────────────────
     read(card, env) → data; draw(data, card, env) → {kids, action: [TEXT, hash|fn], tone, empty}.
     `types` are the saved card types a kind draws; the first is what a new card saves as. */
  const KINDS = [
    { id: 'raid', label: 'LIVE RAID', cat: 'MILITARY', scope: 'RAIDS', types: ['raids'], key: () => 'raids',
      read: (c, env) => env.S.raids(),
      draw(d) {
        const all = Array.isArray(d && d.raids) ? d.raids : null;
        if (!all) throw Error('Raid readings unavailable');
        const live = all.filter(r => r.live);
        if (!live.length) return { empty: 'NO LIVE RAID', action: ['RAIDS', '#armada/raids'] };
        const r = live.find(x => x.our_side === 'defender') || live.find(x => x.our_side && x.our_side !== 'none') || live[0];
        const ours = r.our_side === 'defender', shield = r.shield && fin(r.shield.planetary_shield);
        return {
          tone: ours ? 'destructive' : '',
          kids: [K.kv(K.up(r.planet_id), ours ? 'ON US' : r.our_side === 'attacker' ? 'OURS' : 'WATCHING', ours ? 'destructive' : ''),
            K.kv('SHIELD', shield == null ? '—' : K.num(shield)), K.kv('ATTACKER', K.up(r.attacker || '—')), K.kv('DEFENDER', K.up(r.defender || '—')),
            K.kv('LIVE RAIDS', String(live.length))],
          action: ['WATCH', '#spectator/planet/' + encodeURIComponent(r.planet_id)],
        };
      } },
    { id: 'power', label: 'POWER', cat: 'INDUSTRY', scope: 'ARMADA', types: ['energy'], key: () => 'energy',
      read: (c, env) => env.S.energy(),
      seat(st) {
        const load = fin(st.power && st.power.load), cap = fin(st.power && st.power.capacity);
        if (load == null || cap == null) throw Error('Owner power unavailable');
        return this.draw({ draw_mw: load, supply_mw: cap });
      },
      draw(d) {
        const supply = fin(d && d.supply_mw), used = fin(d && d.draw_mw);
        if (supply == null || used == null) throw Error('Power readings unavailable');
        const p = pct(used, supply), head = fin(d.headroom_mw) == null ? supply - used : fin(d.headroom_mw), tight = p != null && p >= 90;
        const top = K.row(K.D('', tight ? 'warning' : ''), K.L('OF', 'hint'), K.watts(supply));
        top.firstChild.append(K.watts(used));
        const kids = [top, K.bar(p || 0, tight ? 'text-warning' : ''), K.kv('HEADROOM', K.watts(head))];
        if (tight) kids[2].lastChild.classList.add('sui-text-warning');
        if (fin(d.rented_mw)) kids.push(K.kv('RENTED', K.watts(d.rented_mw)));
        if (fin(d.shared_mw)) kids.push(K.kv('SHARED', K.watts(d.shared_mw)));
        return { kids, tone: tight ? 'warning' : '', action: ['POWER', '#energy'] };
      } },
    { id: 'orders', label: 'ORDERS', cat: 'INDUSTRY', scope: 'ALL ORDERS', types: ['page'], params: { page: 'config:loops' }, key: () => 'orders',
      match: c => c.params && c.params.page === 'config:loops',
      read: (c, env) => env.S.orders(),
      seat(st) {
        const o = st.orders || {};
        return { kids: [K.kv('RUNNING', fin(o.running) == null ? '—' : String(o.running)), K.kv('HOLDING', fin(o.holding) == null ? '—' : String(o.holding), o.holding ? 'warning' : ''),
          K.kv('BLOCKED', fin(o.blocked) == null ? '—' : String(o.blocked), o.blocked ? 'destructive' : ''),
          Array.isArray(st.blocked_by) && st.blocked_by.length ? K.kv('BY', K.up(st.blocked_by.join(' '))) : null] };
      },
      draw(d) {
        const rows = Array.isArray(d && d.orders) ? d.orders : null;
        if (!rows) throw Error('Orders unavailable');
        if (!rows.length) return { empty: 'NO ORDERS YET', action: ['ORDERS', '#armada/orders'] };
        const rank = { blocked: 0, holding: 1, running: 2 }, mod = { blocked: 'destructive', holding: 'warning' };
        const top = rows.slice().sort((a, b) => (rank[a.state] ?? 3) - (rank[b.state] ?? 3)).slice(0, 3);
        const running = d.counts && fin(d.counts.running) != null ? d.counts.running : rows.filter(r => r.state === 'running').length;
        return { kids: [...top.map(r => { const n = K.L(K.up(r.name || r.id)); n.classList.add('el'); return K.bxrow(n, K.sp(), K.B(K.up(r.state || '—'), mod[r.state])); }), K.tight(K.L(running + ' RUNNING', 'hint'))],
          tone: top[0].state === 'blocked' ? 'destructive' : '', action: ['ALL', '#armada/orders'] };
      } },
    { id: 'proofs', label: 'PROOFS', cat: 'INDUSTRY', scope: 'THIS MACHINE', types: ['pow', 'tasks', 'solve'], key: () => 'work',
      read: (c, env) => env.S.operations(),
      draw(d) {
        const n = d && d.counts;
        if (!n) throw Error('Proof readings unavailable');
        const tasks = Array.isArray(d.tasks) ? d.tasks : [], run = tasks.find(t => t.status === 'running');
        const hps = Array.isArray(d.pow_stats) && d.pow_stats.length ? fin(d.pow_stats[0].est_hashrate_hps) : null;
        if (!fin(n.running) && !fin(n.waiting) && !fin(n.completed)) return { empty: 'NO PROOFS YET', action: ['QUEUE', '#cluster/queue'] };
        const kids = [K.row(K.D(K.num(n.running)), K.L('RUNNING', 'hint')), K.kv('WAITING', K.num(n.waiting), fin(n.waiting) ? 'warning' : '')];
        if (run) kids.push(K.kv(K.up(run.task_type || 'PROOF'), fin(run.percent_complete) == null ? '—' : Math.round(run.percent_complete) + '%'), K.bar(run.percent_complete));
        else kids.push(K.kv('DONE', K.num(n.completed)));
        kids.push(K.kv('HASH RATE', hps == null ? '—' : (hps / 1e6 >= 100 ? Math.round(hps / 1e6) : (hps / 1e6).toFixed(1)) + ' MH/S'));
        return { kids, action: ['QUEUE', '#cluster/queue'] };
      } },
    { id: 'cluster', label: 'CLUSTER', cat: 'INDUSTRY', scope: 'YOUR CLUSTER', types: ['crew'], key: () => 'cluster',
      read: (c, env) => env.S.cluster(),
      draw(d) {
        if (!d || !Array.isArray(d.links)) throw Error('Cluster unavailable');
        const bus = d.bus || {};
        return { kids: [K.row(K.B(d.helping ? 'CONTRIBUTING' : 'NOT CONTRIBUTING', d.helping ? 'default' : 'warning')), K.kv('NODE', bus.node_stalled ? 'STALLED' : 'IN SYNC', bus.node_stalled ? 'warning' : 'primary'),
          K.kv('LINKS', String(d.links.length)), K.kv('HELPED', fin(d.helped) == null ? '—' : K.num(d.helped)),
          K.kv('SIGNED', fin(bus.signed_this_hour) == null ? '—' : K.num(bus.signed_this_hour) + (fin(bus.ceiling) == null ? '' : ' OF ' + K.num(bus.ceiling)))],
          tone: bus.node_stalled ? 'warning' : '', action: ['CLUSTER', '#cluster/cluster'] };
      } },
    { id: 'wallet', label: 'ALPHA', cat: 'INDUSTRY', scope: 'ONE PLAYER', types: ['wallet'], key: c => 'wallet:' + ((c.params && c.params.id) || 'primary'),
      async read(c, env) {
        const want = String((c.params && c.params.id) || 'primary');
        if (want !== 'primary' && !/^1-\d{1,9}$/.test(want)) throw Error('Set a player id');
        const player = want === 'primary' ? (await env.account()).player_id : want;
        if (!player) throw Error('No active player');
        const inv = await env.S.transferInventory(player);
        if (!inv || !inv.player || inv.player.player_id !== player || !Array.isArray(inv.assets)) throw Error('Balances did not match the player');
        return inv;
      },
      draw(d) {
        if (d.bank_error) throw Error(d.bank_error);
        if (!d.assets.length) return { empty: 'NOTHING HELD', action: ['VAULT', '#energy/vault'] };
        const alpha = d.assets.find(a => a.denom === 'ualpha' && !a.retained), kept = d.assets.find(a => a.denom === 'ualpha' && a.retained), ore = d.assets.find(a => a.denom === 'ore');
        const kids = [K.row(K.D(alpha ? K.num(coin(alpha)) : '—'), K.L('ALPHA', 'hint'))];
        for (const a of d.assets.filter(a => /^uguild\./.test(a.denom) && !a.retained).slice(0, 2)) kids.push(K.kv(K.up(a.display_name || a.guild_tag || a.denom), K.num(coin(a))));
        if (ore) kids.push(K.kv('ORE', K.num(coin(ore))));
        if (kept) kids.push(K.kv('NOT IN VAULT', K.num(coin(kept)), 'warning'));
        return { kids, action: ['VAULT', '#energy/vault'] };
      } },
    { id: 'targets', label: 'TARGETS', cat: 'MILITARY', scope: 'RAID SCAN', types: ['targets'], key: () => 'war',
      read: (c, env) => env.S.combatRelationships(),
      draw(d) {
        const all = Array.isArray(d && d.targets) ? d.targets : null;
        if (!all) throw Error('Target scan unavailable');
        const open = all.filter(t => !t.blocked_by).sort((a, b) => (fin(b.score) ?? -1) - (fin(a.score) ?? -1));
        if (!open.length) return { empty: all.length ? 'NO TARGET IN REACH' : 'NO TARGETS YET', action: ['RAIDS', '#armada/raids'] };
        const t = open[0];
        return { kids: [K.kv('IN REACH', String(open.length)), K.kv('BEST', K.up(t.planet_id), 'primary'),
          K.kv('ORE', fin(t.stored_ore) == null ? '—' : K.num(t.stored_ore)), K.kv('SHIELD', fin(t.planetary_shield) == null ? '—' : K.num(t.planetary_shield)),
          K.kv('PROOF', fin(t.raid_minutes) == null ? '—' : Number(t.raid_minutes).toFixed(1) + ' MIN')],
          action: ['RAIDS', '#armada/raids'] };
      } },
    { id: 'chart', label: 'CHART', cat: 'CHARTS', scope: 'ANY SERIES', types: ['chart'], badge: ['EDITOR', 'warning'], key: c => 'chart:' + JSON.stringify(c.params || {}),
      async read(c, env) {
        const p = c.params || {};
        let series = null;
        try { series = typeof p.series === 'string' ? JSON.parse(p.series) : p.series; } catch (e) { series = null; }
        if (!Array.isArray(series) || !series.length || series.some(s => !s || typeof s.source !== 'string' || typeof s.metric !== 'string')) return { unset: true };
        const seconds = Number(p.window) > 0 ? Number(p.window) : 86400;
        const d = await env.S.chartSeries(series, seconds);
        if (!d || !Array.isArray(d.series) || d.series.length !== series.length || d.series[0].source !== series[0].source || d.series[0].metric !== series[0].metric) throw Error('Chart did not match its series');
        return { d, seconds, mode: p.mode };
      },
      draw(r) {
        if (r.unset) return { empty: 'NO SERIES SET', action: ['EDIT', '#lab/charts'] };
        const s = r.d.series[0], vals = (s.values || []).map(v => (Number.isFinite(Number(v)) ? Number(v) : 0));
        if (!vals.length || !fin(s.samples)) return { empty: 'NO SAMPLES YET', action: ['EDIT', '#lab/charts'] };
        const span = r.seconds >= 86400 ? Math.round(r.seconds / 86400) + 'D' : r.seconds >= 3600 ? Math.round(r.seconds / 3600) + 'H' : Math.round(r.seconds / 60) + 'M';
        const last = vals[vals.length - 1], shown = Math.abs(last) > 0 && Math.abs(last) < 10 ? String(Number(last.toPrecision(3))) : K.num(last);
        return { kids: [K.row(K.D(shown), K.L(K.up(s.unit || ''), 'hint')), r.mode === 'bars' ? K.bars(vals.slice(-24), 44, '', 'Chart') : K.stepline(vals, 44, '', 'Chart'),
          K.tight(K.L(K.up(s.metric), 'hint'), K.sp(), K.L(span, 'hint'))], action: ['EDIT', '#lab/charts'] };
      } },
    { id: 'needs', label: 'NEEDS YOU', cat: 'SYSTEM', scope: 'EVERY ROOM', types: ['next'], key: () => 'needs',
      read: (c, env) => env.S.needsYou(),
      draw(d) {
        const rows = Array.isArray(d) ? d : d && (d.rows || d.items);
        if (!Array.isArray(rows)) throw Error('Needs you unavailable');
        if (!rows.length) return { empty: 'NOTHING NEEDS YOU' };
        const count = fin(d.count) == null ? rows.length : d.count, kids = [K.row(K.D(String(count), 'warning'), K.L('WAITING', 'hint'))];
        for (const r of rows.slice(0, 3)) { const l = K.tight(K.L(K.up(r.title || r.key || '—'))); l.firstChild.classList.add('el'); kids.push(l); }
        return { kids, tone: 'warning', action: ['OPEN', () => Shell.needs()] };
      } },
    { id: 'status', label: 'SYSTEM', cat: 'SYSTEM', scope: 'THIS APP', types: ['health'], key: () => 'health',
      read: (c, env) => env.S.networkHealth(),
      draw(d) {
        const v = d && d.verdict;
        if (!v || !Array.isArray(v.parts)) throw Error('Status unavailable');
        const sick = v.parts.filter(p => p.state && p.state !== 'ok'), bad = sick.some(p => p.state === 'stopped');
        const kids = [K.row(K.B(K.up(v.word || d.status || '—'), bad ? 'destructive' : sick.length ? 'warning' : 'default'), K.sp(), K.L(K.up(v.ok_of || ''), 'hint'))];
        for (const p of sick.slice(0, 4)) kids.push(K.kv(K.up(p.name), K.up(p.word || p.state), p.state === 'stopped' ? 'destructive' : 'warning'));
        return { kids, tone: bad ? 'destructive' : sick.length ? 'warning' : '', action: ['STATUS', '#settings/status'] };
      } },
    { id: 'signing', label: 'SIGNING', cat: 'SYSTEM', scope: 'YOUR QUEUE', types: ['queue'], key: () => 'tx',
      read: (c, env) => env.S.transactionSnapshot(),
      draw(d) {
        if (!d || (d.queue == null && d.queue_error)) throw Error(d && d.queue_error ? d.queue_error : 'Signing queue unavailable');
        const q = d.queue || {}, waiting = (q.action_queue || []).length + (q.immediate_queue || []).length, hist = Array.isArray(d.history) ? d.history : [];
        const refused = hist.filter(h => h.outcome === 'failed').length;
        return { kids: [K.row(K.D(String(waiting)), K.L('WAITING', 'hint')), K.kv('SENDING', q.in_flight && q.in_flight.type_short ? K.up(q.in_flight.type_short) : '—'),
          K.kv('REFUSED · LAST ' + hist.length, String(refused), refused ? 'warning' : '')], action: ['SIGNING', '#settings/status/signing'] };
      } },
    { id: 'market', label: 'MARKET', cat: 'INDUSTRY', scope: 'ENERGY', types: ['market'], key: () => 'market',
      read: (c, env) => env.S.energyMarket(),
      draw(d) {
        if (!d || !Array.isArray(d.providers)) throw Error('Market unavailable');
        if (!d.providers.length) return { empty: 'NO OFFERS YET', action: ['MARKET', '#energy/market'] };
        return { kids: [K.kv('BEST · KW DAY', fin(d.best_alpha_per_kw_day) == null ? '—' : K.num(d.best_alpha_per_kw_day), 'primary'), K.kv('MEDIAN', fin(d.median_alpha_per_kw_day) == null ? '—' : K.num(d.median_alpha_per_kw_day)),
          K.kv('OFFERS', String(d.providers.length)), K.kv('OPEN', K.watts(d.open_capacity_mw))], action: ['MARKET', '#energy/market'] };
      } },
    { id: 'people', label: 'PEOPLE', cat: 'SYSTEM', scope: 'PLAYING NOW', types: ['people'], key: () => 'stats',
      read: (c, env) => env.S.gameStats(),
      draw(d) {
        const t = d && d.totals;
        if (!t || typeof t !== 'object') throw Error('Game stats unavailable');
        const live = Array.isArray(t.live_players) ? t.live_players : [];
        if (fin(t.live_1h) == null && fin(t.live_24h) == null && !live.length) return { empty: 'NOT READ YET', action: ['STATS', '#lab/stats'] };
        const since = b => (fin(b) == null ? '—' : b * 5.3 < 90 ? 'NOW' : b * 5.3 < 5400 ? Math.round(b * 5.3 / 60) + 'M' : Math.round(b * 5.3 / 3600) + 'H');
        return { kids: [K.row(K.D(count(t.live_1h), 'primary'), K.L('HERE THIS HOUR', 'hint')),
          ...live.slice(0, 3).map(p => { const r = K.kv(K.up(p.username || p.player_id || '—').slice(0, 16), since(p.ago_blocks)); if (/^1-\d{1,9}$/.test(p.player_id || '')) { r.tabIndex = 0; r.setAttribute('role', 'button'); r.addEventListener('click', () => Shell.dossier(p.player_id)); } return r; }),
          K.kv('TODAY', count(t.live_24h))], action: ['STATS', '#lab/stats'] };
      } },
    { id: 'feed', label: 'FEED', cat: 'SYSTEM', scope: 'WHAT HAPPENED', types: ['feed'], key: () => 'feed',
      read: (c, env) => env.S.recentActivity(12),
      draw(d) {
        const lines = Array.isArray(d && d.lines) ? d.lines : null;
        if (!lines) throw Error('Activity unavailable');
        if (!lines.length) return { empty: 'NOTHING YET', action: ['HISTORY', '#lab/history'] };
        const bad = lines.slice(0, 5).some(l => l.severity === 'critical');
        return { kids: lines.slice(0, 5).map(l => { const w = K.L(K.up(l.words || '—'), l.severity === 'critical' ? 'destructive' : l.severity === 'warning' ? 'warning' : ''); w.classList.add('el'); w.style.flex = '1'; return K.tight(K.L(fin(l.t_ms) == null ? '—' : hhmm(l.t_ms), 'hint'), w); }),
          tone: bad ? 'destructive' : '', action: ['HISTORY', '#lab/history'] };
      } },
    { id: 'stats', label: 'STATS', cat: 'CHARTS', scope: 'THE GALAXY', types: ['stats'], key: () => 'stats',
      title: c => STAT_SECTIONS[(c.params && c.params.section) || ''] || 'GALAXY',
      read: (c, env) => env.S.gameStats(),
      draw(d, card) {
        const t = d && d.totals;
        if (!t || typeof t !== 'object') throw Error('Game stats unavailable');
        if (!Object.keys(t).length) return { empty: 'NOT READ YET', action: ['STATS', '#lab/stats'] };
        const section = (card.params && card.params.section) || 'universe';
        if (section === 'trends') {
          const vals = (Array.isArray(d.series) ? d.series : []).map(p => fin(p && p.chain_tx)).filter(v => v != null);
          return { kids: [K.row(K.D(vals.length ? count(vals[vals.length - 1]) : '—'), K.L('ACTS / BLOCK', 'hint')), vals.length > 1 ? K.stepline(vals.slice(-100), 44, '', 'Chain acts per block') : null, K.kv('BLOCK', count(d.block_height))], action: ['STATS', '#lab/stats'] };
        }
        if (section === 'players') return { kids: [K.row(K.D(count(t.live_1h), 'primary'), K.L('HERE THIS HOUR', 'hint')), K.kv('TODAY', count(t.live_24h)), K.kv('NEW · 7 DAYS', count(t.new_players_7d)), K.kv('KNOWN', count(t.players_known))], action: ['STATS', '#lab/stats'] };
        if (section === 'raids') {
          const live = fin(t.raids_active);
          return { kids: [K.row(K.D(count(live), live ? 'destructive' : ''), K.L('LIVE RAIDS', 'hint')), K.kv('FLEETS AWAY', count(t.fleets_away_now)), K.kv('ON STATION', count(t.fleets_on_station)), K.kv('LOST TODAY', count(t.destroyed_24h))], action: ['RAIDS', '#armada/raids'] };
        }
        if (section === 'guilds') {
          const rows = Array.isArray(d.guilds) ? d.guilds.slice(0, 5) : [];
          if (!rows.length) return { empty: 'NO GUILDS READ YET', action: ['BEST', '#lab/stats/best'] };
          return { kids: rows.map(g => K.kv(K.up(g.name || g.guild_id || '—').slice(0, 14), fin(g.members) == null ? '—' : K.num(g.members))), action: ['BEST', '#lab/stats/best'] };
        }
        return { kids: [K.kv('PLAYERS', count(t.players)), K.kv('GUILDS', count(t.guilds)), K.kv('PLANETS', count(t.planets_total)), K.kv('STRUCTS', count(t.structs_total)), K.kv('FLEETS', count(t.fleets_total))], action: ['GALAXY', '#lab/stats/galaxy'] };
      } },
  ];
  /* Saved card types this window has no reading for: their name and the room that holds them. */
  const OTHER = { banks: ['GUILD BANKS', '#guild/token'], gt: ['GUILD TOKEN', '#guild/token'], guild: ['GUILD', '#guild'], members: ['MEMBERS', '#guild/members'], guildmember: ['MEMBERS', '#guild/members'],
    guildinbox: ['INBOX', '#guild/inbox'], guildset: ['GUILD', '#guild'], guildadmin: ['GUILD', '#guild'], rank: ['RANK', '#guild'], armada: ['ARMADA', '#armada/roster'], replication: ['REPLICATE', '#armada/replicate'],
    halt: ['POWER MARGINS', '#energy/grid'], substation: ['GRID', '#energy/grid'], substations: ['GRID', '#energy/grid'], provider: ['OFFERS', '#energy/offers'], providers: ['OFFERS', '#energy/offers'], book: ['AGREEMENTS', '#energy/market'],
    vetoes: ['PROTECTED', '#guild/diplomacy'], grudges: ['RIVALS', '#guild/diplomacy'], posture: ['WAR ORDERS', '#armada/orders'], incidents: ['INCIDENTS', '#armada/raids'], crewpay: ['BOUNTIES', '#cluster/cluster'],
    results: ['RESULTS', '#settings/status/signing'], sounds: ['SOUND', '#settings/sound'], deliver: ['SEND', '#energy/vault'], record: ['RECORD', '#lab/record'], tally: ['RECORD', '#lab/record'], player: ['PLAYER', '#lab/lookup'],
    inspector: ['OBJECT', '#lab/lookup'], watchlist: ['OBJECTS', '#lab/lookup'], planet: ['PLANET', '#armada/raids'], map: ['MAP', '#armada/raids'], log: ['ACTIVITY', '#armada/raids'], fleet: ['FLEET', '#armada/roster'], build: ['BUILD', '#armada/orders'], page: ['SETTINGS', '#armada/behaviours'],
    brownout: ['POWER MARGINS', '#energy/grid'], fuel: ['POWER', '#energy'], allocations: ['GRID', '#energy/grid'], grid: ['GRID', '#energy/grid'], ore: ['ARMADA', '#armada/roster'], sheet: ['GUILD', '#guild'], found: ['GUILD', '#guild'],
    onboarding: ['TELEMETRY', '#lab/telemetry'], contest: ['STATS', '#lab/stats'], standings: ['STATS', '#lab/stats'] };
  /* Where a saved card without a reading leads: its own subject when it names one, else its room. */
  const SUBJECT = /^\d{1,2}-\d{1,9}$/;
  function doorOf(card) {
    const other = Object.prototype.hasOwnProperty.call(OTHER, card.type) ? OTHER[card.type] : null;
    if (!other) return null;
    const id = card.params && SUBJECT.test(String(card.params.id || '')) ? String(card.params.id) : '';
    if (id && (card.type === 'record' || card.type === 'tally') && /^1-/.test(id)) return { name: other[0], id, to: '#lab/record/' + id };
    if (id && (card.type === 'planet' || card.type === 'map')) return { name: other[0], id, to: () => Shell.map(id) };
    if (id && (card.type === 'player' || card.type === 'guild' || card.type === 'sheet')) return { name: other[0], id, to: () => Shell.dossier(id) };
    if (id && card.type === 'inspector') return { name: other[0], id, to: '#lab/lookup/object/' + id };
    return { name: other[0], id: '', to: other[1] };
  }
  const kindOf = card => KINDS.find(k => k.types.includes(card.type) && (!k.match || k.match(card))) || null;
  const cardTitle = card => { const k = kindOf(card); return K.up(card.title || (k && k.title && k.title(card)) || (k || {}).label || (doorOf(card) || { name: card.type }).name); };

  /* ── One card: frame, age, states ─────────────────────────────────────── */
  function mountCard(card, env, opts) {
    opts = opts || {};
    const kind = kindOf(card), node = K.card(cardTitle(card), 134), age = node.state, tools = node.tools, body = node.body;
    age.textContent = opts.age || 'LOADING';
    node.dataset.card = card.id;
    let good = 0, state = 'loading', busy = false;
    const paint = tone => node.tone(tone || '');
    function tick() {
      if (opts.age) return;
      if (state === 'loading') { age.textContent = 'LOADING'; return; }
      if (state === 'door' || state === 'retired') { age.textContent = state === 'door' ? 'LINK' : 'RETIRED'; return; }
      if (state === 'none' || state === 'down') { age.textContent = 'OFF'; return; }
      const ms = Date.now() - good;
      age.textContent = ms < 2000 ? 'NOW' : K.ago(good);
      const old = ms > OLD_MS;
      age.className = 'sui-text-label sui-text-' + (old ? 'warning' : 'hint');
      if (old && state === 'live') { state = 'old'; paint('warning'); body.append(K.tight(K.L('OLD · ' + K.ago(good), 'warning'), K.sp(), K.link('READ AGAIN', () => { env.forget(kind.key(card)); refresh(); }))); }
    }
    function show(out) {
      if (out.empty) fill(body, K.sp(), center(K.L(out.empty, 'hint')), out.action ? center(K.link(out.action[0], out.action[1])) : null, K.sp());
      else fill(body, out.kids, K.sp(), out.action ? act(out.action[0], out.action[1]) : null);
      paint(out.tone);
    }
    async function refresh() {
      if (busy) return;
      if (!kind || (env.seat && !kind.seat)) {
        /* No reading here: a shared seat says so; a known card is a way into its subject or room; a retired one can go. */
        const door = doorOf(card);
        if (env.seat) { state = 'none'; fill(body, K.sp(), center(K.L('NOT SHARED', 'hint')), K.sp()); }
        else if (door) { state = 'door'; fill(body, K.sp(), door.id ? center(K.L(door.id, 'primary')) : null, center(K.link('OPEN ' + door.name, door.to)), K.sp()); }
        else { state = 'retired'; paint('warning'); fill(body, K.sp(), center(K.L(K.up(card.type || 'CARD'), 'hint')), opts.remove ? center(K.link('REMOVE', opts.remove, 'destructive')) : null, K.sp()); }
        tick(); return;
      }
      busy = true;
      if (!good) { body.replaceChildren(K.sp(), center(K.loading('READING')), K.sp()); state = 'loading'; tick(); }
      try {
        const out = env.seat ? kind.seat(await env.seatStatus()) : kind.draw(await env.once(kind.key(card), () => kind.read(card, env)), card, env);
        if (!env.alive()) return;
        good = Date.now(); state = 'live'; show(out);
      } catch (e) {
        if (!env.alive()) return;
        state = 'down'; paint('destructive');
        const words = K.L(K.up(String((e && e.message) || e || 'Unavailable')).slice(0, 60), 'destructive'); words.classList.add('el');
        body.replaceChildren(K.sp(), center(K.ic('alert', 'md', 'accent-destructive'), words), center(K.L(good ? 'LAST GOOD ' + hhmm(good) : 'NEVER READ', 'hint')), center(K.link('READ AGAIN', () => { env.forget(kind.key(card)); refresh(); })), K.sp());
      } finally { busy = false; if (env.alive()) tick(); }
    }
    return { node, tools, refresh, tick, card };
  }

  function makeEnv(ctx, seat) {
    let reads = new Map(), account = null, seatRead = null;
    return {
      S: ctx.S, seat: seat || null, alive: ctx.alive,
      once(key, fn) { if (!reads.has(key)) reads.set(key, fn()); return reads.get(key); },
      account() { return account || (account = ctx.S.accountContext()); },
      seatStatus() { return seatRead || (seatRead = ctx.S.deckSeat(seat).then(r => r.status)); },
      turn() { reads = new Map(); seatRead = null; },
      forget(key) { reads.delete(key); seatRead = null; },
    };
  }

  /* ── The index, the sub-tabs ──────────────────────────────────────────── */
  function readIndex(S, fresh) {
    if (fresh || !indexCache || Date.now() - indexCache.at > 2000) {
      const p = S.decks();
      indexCache = { at: Date.now(), p };
      p.catch(() => { if (indexCache && indexCache.p === p) indexCache = null; });
    }
    return indexCache.p;
  }
  async function nameDecks(S, index, names) {
    await Promise.all(names.map(async n => {
      const t = index.titles && Object.prototype.hasOwnProperty.call(index.titles, n) ? index.titles[n] : null;
      if (t) { titles.set(n, t); return; }
      if (titles.has(n)) return;
      try { const d = await S.deck(n); titles.set(n, d.title || n); } catch (e) { titles.set(n, n); }
    }));
  }
  const titleOf = n => titles.get(n) || n;
  const path = () => location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
  const safe = n => typeof n === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(n);
  const lastDeck = () => { try { return localStorage.getItem(LAST) || ''; } catch (e) { return ''; } };

  const def = {
    title: 'Decks', about: 'Saved layouts of live cards', subs: [['library', 'LIBRARY']],
    render(ctx) {
      ctx.load(() => readIndex(ctx.S), index => {
        const p = path();
        let want = p[1] === 'saved' ? p[2] : p[1], rest = p[1] === 'saved' ? p.slice(3) : p.slice(2);
        if (!want) want = index.names.includes(index.active) ? index.active : index.names.includes(lastDeck()) ? lastDeck() : index.names[0] || 'library';
        if (want !== 'library' && !index.names.includes(want)) return [K.empty('THIS DECK IS NOT SAVED HERE'), K.tight(K.link('LIBRARY', '#decks/library'))];
        const shown = index.names.slice(0, TABS);
        if (want !== 'library' && !shown.includes(want)) shown[shown.length - 1] = want;
        const slot = K.stack();
        nameDecks(ctx.S, index, shown).then(() => {
          if (!ctx.alive()) return;
          const subs = shown.map(n => [n, K.up(titleOf(n)).slice(0, 16)]).concat([['library', 'LIBRARY']]);
          const target = '#decks/' + encodeURIComponent(want) + (p[1] === 'saved' ? '' : rest.map(r => '/' + encodeURIComponent(r)).join(''));
          const retab = JSON.stringify(subs) !== JSON.stringify(def.subs);
          if (retab || location.hash !== target) {
            if (location.hash !== target) history.replaceState(history.state, '', target);
            return retab ? Shell.setSubs('decks', subs) : ctx.refresh();
          }
          if (want === 'library') library(ctx, slot, index);
          else if (rest[0] === 'share') share(ctx, slot, want);
          else deckView(ctx, slot, want);
        });
        return slot;
      }, 'READING DECKS');
    },
  };

  /* ── A deck ───────────────────────────────────────────────────────────── */
  async function deckView(ctx, host, name) {
    host.replaceChildren(K.loading('READING DECK'));
    let deck;
    try { deck = await ctx.S.deck(name); } catch (e) { if (ctx.alive()) host.replaceChildren(K.failed(e, ctx.refresh)); return; }
    if (!ctx.alive()) return;
    try { localStorage.setItem(LAST, name); } catch (e) { /* private mode */ }
    const seat = deck.seat && deck.seat.owner ? deck.seat : null, env = makeEnv(ctx, seat);
    const tabs = Array.isArray(deck.tabs) ? deck.tabs.filter(t => t && t.key) : [];
    let tab = tabs.length ? tabs[0].key : null, draft = null, mounted = [], saving = false;
    const status = K.col(), tabRow = K.tight(), gridHost = K.col(), foot = K.row(), seatHost = K.col();
    const field = K.input('Command', 'COMMAND · POWER · ORDERS · CHART', '', v => find(v));
    field.style.flex = '1';
    const cmd = K.row(K.ic('chevron-right', 'md', 'accent-primary'), field, K.L('⌘K', 'hint'));
    fill(host, seat ? seatHost : cmd, tabs.length > 1 ? tabRow : null, status, gridHost, foot);

    const cardsNow = () => (draft || deck).cards.filter(c => tab === null || (c.tab || tabs[0].key) === tab);
    function drawTabs() {
      tabRow.replaceChildren(...tabs.map(t => { const a = K.link(K.up(t.label || t.key), () => { tab = t.key; drawTabs(); drawGrid(); }, t.key === tab ? 'primary' : 'hint'); if (t.key === tab) a.setAttribute('aria-current', 'true'); return a; }));
    }
    function drawGrid() {
      const list = cardsNow();
      mounted = [];
      if (!list.length) { fill(gridHost, K.empty('NO CARDS YET'), seat ? null : K.tight(K.link('ADD CARD', '#decks/library'))); drawFoot(); return; }
      env.turn();
      const g = K.grid(3, ...list.map(c => {
        const m = mountCard(c, env, { remove: seat || draft ? null : () => removeCard(c) });
        if (draft) {
          const all = draft.cards, at = () => all.indexOf(c);
          const swap = d => { const i = at(), peers = cardsNow(), j = all.indexOf(peers[peers.indexOf(c) + d]); if (j < 0) return; all[i] = all[j]; all[j] = c; drawGrid(); };
          m.tools.append(iconLink('chevron-left', 'Move ' + cardTitle(c) + ' earlier', () => swap(-1)), iconLink('chevron-right', 'Move ' + cardTitle(c) + ' later', () => swap(1)),
            iconLink('close', 'Take ' + cardTitle(c) + ' off the deck', () => { all.splice(at(), 1); drawGrid(); }));
        }
        mounted.push(m); m.refresh();
        return m.node;
      }));
      g.style.gap = 'var(--spacing-md)';
      gridHost.replaceChildren(g);
      drawFoot();
    }
    function drawFoot() {
      const n = (draft || deck).cards.length, changed = draft && JSON.stringify(draft.cards) !== JSON.stringify(deck.cards);
      if (seat) { foot.replaceChildren(K.L(n + ' CARDS · SHARED SEAT', 'hint'), K.sp(), K.link('POP OUT', popOut)); return; }
      if (draft) {
        const save = K.btn('SAVE', 'primary', () => write({ ...deck, cards: draft.cards }));
        K.disable(save, !changed || saving);
        foot.replaceChildren(K.L(n + ' CARDS · ' + (changed ? 'NOT SAVED' : 'ARRANGING'), changed ? 'warning' : 'hint'), K.sp(), K.link('CANCEL', () => { draft = null; drawGrid(); }), save);
        return;
      }
      foot.replaceChildren(K.L(n + ' CARDS · SAVED', 'hint'), K.sp(), K.link('ADD CARD', () => field.field.focus()), K.link('ARRANGE', () => { draft = { cards: deck.cards.slice() }; drawGrid(); }),
        K.link('SHARE DECK', '#decks/' + encodeURIComponent(name) + '/share'), K.link('POP OUT', popOut));
    }
    function removeCard(c) {
      return Shell.ticket({ title: 'Remove card', tone: 'destructive', verb: 'REMOVE', rows: [['card', cardTitle(c)], ['deck', titleOf(name)]],
        sign: async () => { await ctx.S.saveDeck(name, deck, { ...deck, cards: deck.cards.filter(x => x.id !== c.id) }); indexCache = null; return { message: 'Removed' }; },
      }).then(done => { if (done && ctx.alive()) ctx.refresh(); });
    }
    async function popOut() {
      status.replaceChildren();
      try { await ctx.S.openWorkspaceWindow('decks/saved/' + name); } catch (e) { if (ctx.alive()) status.replaceChildren(K.failed(e)); }
    }
    async function write(next) {
      if (saving) return;
      saving = true; drawFoot(); status.replaceChildren(K.loading('SAVING'));
      try { await ctx.S.saveDeck(name, deck, next); indexCache = null; if (ctx.alive()) ctx.refresh(); }
      catch (e) { saving = false; if (ctx.alive()) { status.replaceChildren(K.failed(e)); drawFoot(); } }
    }
    /* The command line: find a card kind, see it live, pin it. */
    function find(q) {
      const n = q.trim().toLowerCase();
      if (!n) { drawGrid(); return; }
      mounted = []; foot.replaceChildren();
      const hits = KINDS.filter(k => k.label.toLowerCase().includes(n) || k.cat.toLowerCase().includes(n) || k.scope.toLowerCase().includes(n));
      if (!hits.length) { gridHost.replaceChildren(K.empty('NO CARD BY THAT NAME')); return; }
      const side = K.stack();
      const pick = i => {
        const k = hits[i], card = { id: 'preview', type: k.types[0], params: { ...(k.params || {}) } };
        [...left.children].forEach((r, j) => r.classList.toggle('sx-on', i === j));
        env.turn();
        const m = mountCard(card, env, { age: 'PREVIEW' });
        const pin = K.btn('PIN TO DECK', 'primary', () => { K.disable(pin, true); write({ ...deck, cards: deck.cards.concat([newCard(k, tab)]) }); });
        side.replaceChildren(m.node, K.row(K.sp(), pin));
        m.refresh();
      };
      const left = K.col(...hits.map((k, i) => { const r = K.bxrow(K.B('CARD'), K.L(k.label), K.sp(), K.L(k.scope, 'hint')); r.tabIndex = 0; r.setAttribute('role', 'button'); r.addEventListener('click', () => pick(i)); r.addEventListener('keydown', e => { if (e.key === 'Enter') pick(i); }); return r; }));
      gridHost.replaceChildren(K.grid('minmax(0, 1fr) 216px', left, side));
      pick(0);
    }

    if (seat) seatPanel(ctx, seatHost, seat, env, () => { env.turn(); mounted.forEach(m => m.refresh()); });
    drawTabs(); drawGrid();
    const second = setInterval(() => mounted.forEach(m => m.tick()), 1000);
    const cycle = setInterval(() => { if (document.hidden || draft) return; env.turn(); mounted.forEach(m => m.refresh()); }, EVERY_MS);
    ctx.cleanup(() => { clearInterval(second); clearInterval(cycle); });
  }
  function newCard(kind, tab) {
    const card = { id: kind.id + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), type: kind.types[0], params: { ...(kind.params || {}) }, w: 1 };
    if (tab) card.tab = tab;
    return card;
  }

  /* A deck opened with its owner's seat: the owner's readings, and their Orders if the code allows. */
  function seatPanel(ctx, host, seat, env, again) {
    const who = K.up(seat.name || seat.owner) + ' ' + seat.owner;
    async function load() {
      host.replaceChildren(K.loading('ASKING ' + who));
      let st;
      try { st = await env.seatStatus(); } catch (e) { if (ctx.alive()) host.replaceChildren(K.failed(e, () => { env.turn(); load(); again(); })); return; }
      if (!ctx.alive()) return;
      const held = Array.isArray(st.held_by_seat) ? st.held_by_seat.filter(x => typeof x === 'string' && x) : [];
      const row = K.row(K.L('SEAT', 'hint'), K.L(who, 'primary'), K.B(st.can_hold === true ? 'CAN HOLD ORDERS' : 'READS ONLY', st.can_hold === true ? 'default' : 'warning'),
        K.sp(), held.length ? K.L('HELD · ' + K.up(held.join(' ').replace(/_/g, ' ')), 'warning') : null);
      const acts = K.tight(K.sp());
      if (st.can_hold === true) {
        const hold = (scope, title, ids) => Shell.ticket({
          title, tone: scope === 'resume' ? '' : 'destructive', verb: scope === 'resume' ? 'RESUME' : 'HOLD',
          rows: [['owner', who], ['code', seat.code], ['orders', ids ? ids.join(' ').replace(/_/g, ' ') : scope === 'all' ? 'ALL' : 'THOSE THAT SPEND CHARGE']],
          sign: () => ctx.S.deckSeatAction(seat, scope, ids, ctx.alive),
        }).then(done => { if (done && ctx.alive()) { env.turn(); load(); again(); } });
        if (held.length) acts.append(K.link('RESUME', () => hold('resume', 'Resume held Orders', held)));
        acts.append(K.link('STAND DOWN', () => hold('stand_down', 'Stand down'), 'destructive'), K.link('HOLD ALL', () => hold('all', 'Hold all Orders'), 'destructive'));
      }
      host.replaceChildren(row, ...(st.can_hold === true ? [acts] : []));
    }
    load();
  }

  /* ── Share a deck ─────────────────────────────────────────────────────── */
  function share(ctx, host, name) {
    const back = '#decks/' + encodeURIComponent(name);
    const head = K.row(K.back(K.up(titleOf(name)), back), K.L('SHARE'));
    const top = K.col(), left = K.stack(), right = K.stack(), status = K.col();
    host.replaceChildren(head, top, status, K.grid(2, left, right));
    let deck = null;

    async function codes() {
      top.replaceChildren(K.loading('READING CODES')); left.replaceChildren();
      let layout, shares, rooms, account;
      try { [layout, shares, rooms, account] = await Promise.all([ctx.S.deck(name), ctx.S.deckShares(), ctx.S.deckRooms().catch(() => ({ rooms: [] })), ctx.S.accountContext()]); }
      catch (e) { if (ctx.alive()) top.replaceChildren(K.failed(e, codes)); return; }
      if (!ctx.alive()) return;
      deck = layout;
      if (!Array.isArray(shares && shares.shares)) { top.replaceChildren(K.failed('Shared codes were not returned', codes)); return; }
      const mine = shares.shares.filter(s => s.deck === name && !s.revoked_ms);
      const revoke = s => Shell.ticket({ title: 'Revoke code', tone: 'destructive', verb: 'REVOKE', rows: [['code', s.code], ['who', s.grantee_name || s.grantee || s.room_label || s.room_id || '—'], ['deck', titleOf(name)]],
        sign: () => ctx.S.revokeDeck(s.code) }).then(done => { if (done && ctx.alive()) codes(); });
      const table = mine.length ? K.table([['CODE', 34], ['WHO', 30], ['SEES', 16], ['CAN HOLD', 20]],
        mine.map(s => [s.code, K.up(s.grantee_name || s.grantee || s.room_label || '—'), s.seat === 'owner' ? 'LIVE' : 'OWN DATA', s.can_hold ? K.B('ORDERS') : K.B('NO', 'warning')]),
        { doors: (r, i) => K.link('REVOKE', () => revoke(mine[i]), 'destructive') }) : K.empty('NO CODES YET');

      const guildRooms = (rooms.rooms || []).filter(r => r && r.kind === 'guild' && r.room);
      const plan = { to: guildRooms.length ? guildRooms[0].room : 'direct', seat: 'opener', can_hold: false };
      const player = K.input('Player id', '1-42', '');
      const holdBox = K.chk('CAN HOLD MY ORDERS', false, v => { plan.can_hold = v; });
      const sync = () => {
        player.hidden = plan.to !== 'direct';
        const i = holdBox.querySelector('input');
        i.disabled = !(plan.seat === 'owner' && plan.to === 'direct');
        if (i.disabled) { i.checked = false; plan.can_hold = false; }
      };
      const make = K.btn('NEW CODE', 'primary', () => {
        const to = plan.to === 'direct' ? player.field.value.trim() : plan.to;
        if (plan.to === 'direct' && !/^1-\d{1,9}$/.test(to)) { status.replaceChildren(K.alert('ENTER A PLAYER ID LIKE 1-42', 'warning')); return; }
        if (to === account.player_id) { status.replaceChildren(K.alert('CHOOSE ANOTHER PLAYER', 'warning')); return; }
        if (!layout.cards.length) { status.replaceChildren(K.alert('ADD A CARD BEFORE SHARING', 'warning')); return; }
        status.replaceChildren();
        const label = plan.to === 'direct' ? to : (guildRooms.find(r => r.room === to) || {}).label || to;
        Shell.ticket({ title: 'Share deck', verb: 'PUBLISH', rows: [['deck', titleOf(name)], ['to', label], ['sees', plan.seat === 'owner' ? 'MY LIVE DATA' : 'THEIR OWN DATA'], ['can hold orders', plan.can_hold ? 'YES' : 'NO', plan.can_hold ? 'warning' : ''], ['cards', String(layout.cards.length)]],
          sign: async () => { const v = await ctx.S.shareDeck({ operator: account.player_id, name, to, seat: plan.seat, can_hold: plan.can_hold, layout }); return { message: 'DECK ' + v.code }; },
        }).then(done => { if (done && ctx.alive()) codes(); });
      });
      const dest = K.radios('deck-to', guildRooms.map(r => [r.room, K.up(r.label || r.room)]).concat([['direct', 'ONE PLAYER']]), plan.to, v => { plan.to = v; sync(); });
      const sees = K.radios('deck-seat', [['opener', 'THEIR OWN DATA'], ['owner', 'MY LIVE DATA']], plan.seat, v => { plan.seat = v; sync(); });
      const form = layout.seat ? K.empty('SHARED BY ITS OWNER') : K.sec('NEW CODE · ' + layout.cards.length + ' CARDS', K.L('TO', 'hint'), ...dest, player, K.L('SEES', 'hint'), ...sees, holdBox, K.row(K.sp(), make));
      form.classList.add('sx-flush');
      sync();
      top.replaceChildren(K.sec('CODES · ' + mine.length, table));
      left.replaceChildren(form);
    }

    function opener() {
      const field = K.input('Paste a code', 'PASTE A CODE', ''), out = K.col();
      field.style.flex = '1';
      const open = async () => {
        out.replaceChildren(K.loading('OPENING'));
        let record;
        try { record = await ctx.S.importDeck(field.field.value); } catch (e) { if (ctx.alive()) out.replaceChildren(K.failed(e)); return; }
        if (!ctx.alive()) return;
        const add = K.btn('ADD TO MY DECKS', 'primary', async () => {
          K.disable(add, true);
          try { const saved = await ctx.S.acceptDeck(record); indexCache = null; if (ctx.alive()) ctx.go('#decks/' + encodeURIComponent(saved.name)); }
          catch (e) { if (ctx.alive()) { K.disable(add, false); out.append(K.failed(e)); } }
        });
        out.replaceChildren(K.kv('DECK', K.up(record.title || record.code)), K.kv('CARDS', String(record.cards.length)), K.kv('FROM', K.up((record.from && (record.from.name || record.from.player)) || '—')),
          K.kv('SEES', record.seat && record.seat.kind === 'owner' ? 'OWNER LIVE DATA' : 'YOUR OWN DATA'), K.row(K.sp(), add));
      };
      field.field.addEventListener('keydown', e => { if (e.key === 'Enter') open(); });
      right.replaceChildren(K.sec('OPEN A CODE', K.row(field, K.link('OPEN', open)), out));
    }
    codes(); opener();
  }

  /* ── The library: every card kind, every saved deck ───────────────────── */
  function library(ctx, host, index) {
    const cats = ['ALL', ...new Set(KINDS.map(k => k.cat))];
    let cat = 'ALL', q = '';
    const left = K.col(), tiles = K.col(), count = K.L('', 'hint'), status = K.col(), mine = K.col();
    const target = index.names.includes(lastDeck()) ? lastDeck() : index.names.includes(index.active) ? index.active : index.names[0] || '';
    const field = K.input('Find a card', 'FIND A CARD', '', v => { q = v.trim().toLowerCase(); draw(); });
    field.style.flex = '1';
    async function pin(kind, link) {
      if (!target) { status.replaceChildren(K.alert('MAKE A DECK FIRST', 'warning')); return; }
      if (link.hasAttribute('aria-disabled')) return;
      link.setAttribute('aria-disabled', 'true'); status.replaceChildren(K.loading('PINNING'));
      try {
        const deck = await ctx.S.deck(target);
        const tab = Array.isArray(deck.tabs) && deck.tabs.length ? deck.tabs[0].key : null;
        await ctx.S.saveDeck(target, deck, { ...deck, cards: deck.cards.concat([newCard(kind, tab)]) });
        indexCache = null;
        if (ctx.alive()) ctx.go('#decks/' + encodeURIComponent(target));
      } catch (e) { if (ctx.alive()) { link.removeAttribute('aria-disabled'); status.replaceChildren(K.failed(e)); } }
    }
    function draw() {
      left.replaceChildren(...cats.map(c => {
        const n = c === 'ALL' ? KINDS.length : KINDS.filter(k => k.cat === c).length, r = K.bxrow(K.L(c, c === cat ? 'primary' : ''), K.sp(), K.L(String(n), 'hint'));
        if (c === cat) r.classList.add('sx-on'); else r.style.borderColor = 'transparent';
        r.tabIndex = 0; r.setAttribute('role', 'button');
        r.addEventListener('click', () => { cat = c; draw(); });
        r.addEventListener('keydown', e => { if (e.key === 'Enter') { cat = c; draw(); } });
        return r;
      }));
      const hits = KINDS.filter(k => (cat === 'ALL' || k.cat === cat) && (!q || k.label.toLowerCase().includes(q) || k.scope.toLowerCase().includes(q)));
      count.textContent = hits.length + ' OF ' + KINDS.length;
      if (!hits.length) { tiles.replaceChildren(K.empty('NO CARD BY THAT NAME')); return; }
      const g = K.grid(3, ...hits.map(k => { const l = K.link('PIN', () => pin(k, l)); l.setAttribute('aria-label', 'Pin ' + k.label + (target ? ' to ' + titleOf(target) : '')); return K.bx(K.tight(K.L(k.label)), K.tight(K.B((k.badge || ['LIVE'])[0], (k.badge || [])[1]), K.sp(), l), K.L(k.scope, 'hint')); }));
      g.style.gap = 'var(--spacing-md)';
      tiles.replaceChildren(g);
    }
    function decks() {
      const name = K.input('Deck name', 'NAME A NEW DECK', '');
      name.style.flex = '1';
      const make = K.link('NEW DECK', async () => {
        const title = name.field.value.trim();
        if (!title || make.hasAttribute('aria-disabled')) return;
        make.setAttribute('aria-disabled', 'true'); status.replaceChildren(K.loading('SAVING'));
        try { const saved = await ctx.S.saveDeck(null, null, { title: title.slice(0, 40), tabs: [], cards: [] }); indexCache = null; titles.set(saved.name, title.slice(0, 40)); if (ctx.alive()) ctx.go('#decks/' + encodeURIComponent(saved.name)); }
        catch (e) { if (ctx.alive()) { make.removeAttribute('aria-disabled'); status.replaceChildren(K.failed(e)); } }
      });
      const remove = n => Shell.ticket({ title: 'Delete deck', tone: 'destructive', verb: 'DELETE', rows: [['deck', titleOf(n)]],
        sign: () => ctx.S.deleteDeck(n) }).then(done => { if (done && ctx.alive()) { indexCache = null; titles.delete(n); ctx.refresh(); } });
      const rows = index.names.map(n => { const t = K.L(K.up(titleOf(n)), n === target ? 'primary' : ''); t.classList.add('el'); return K.bxrow(t, K.sp(), K.link('OPEN', '#decks/' + encodeURIComponent(n)), K.link('SHARE', '#decks/' + encodeURIComponent(n) + '/share'), index.names.length > 1 ? K.link('DELETE', () => remove(n), 'destructive') : null); });
      mine.replaceChildren(K.sec('MY DECKS · ' + index.names.length, ...(rows.length ? rows : [K.empty('NO DECKS YET')]), K.row(name, make), K.tight(K.link('OPEN A CODE', target ? '#decks/' + encodeURIComponent(target) + '/share' : '#decks/library'))));
    }
    host.replaceChildren(K.grid('128px minmax(0, 1fr)', left, K.stack(K.row(field, count), status, tiles, mine)));
    draw();
    nameDecks(ctx.S, index, index.names).then(() => { if (ctx.alive()) decks(); });
  }

  Shell.register('decks', def);
})();
