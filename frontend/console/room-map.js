/* Structs Desktop — map windows.
 *
 * Any time the app shows a planet or a fleet it shows the game's REAL map:
 * the Map Viewer page (../raidview.html) framed in the middle of the room,
 * with a panel each side drawn from the same observation. Nothing of the map
 * is redrawn here. The frame runs `embed=1&hud=0`: it keeps the board, tile
 * selection, both action bars and every animation, and leaves the readings to
 * the panels.
 *
 *   #map/<planet-or-fleet-id>            the context is decided from the data
 *   #map/<id>/log                        opens on the battle log
 *   #map/<id>/struct/<struct-id>         opens with that struct selected
 *   #map/sim                             opens the simulator window
 *
 * The frame has no desktop connection of its own (bridge.js): it asks this
 * window to invoke and to listen for it, by message. Only the frame this room
 * made is answered, and only the commands the Map Viewer really calls.
 */
(function () {
  'use strict';
  const K = window.Kit, Shell = window.Shell;
  const PLANET = /^2-\d{1,9}$/, FLEET = /^9-\d{1,9}$/, STRUCT = /^5-\d{1,9}$/;
  const ACTIVE = new Set(['initiated', 'ongoing', 'shieldsVulnerable']);
  const AMBITS = ['space', 'air', 'land', 'water'];
  const AMBIT_BITS = { space: 16, air: 8, land: 4, water: 2 };
  const PAGE = (() => { try { return new URL('../raidview.html', document.currentScript.src).href; } catch (e) { return '../raidview.html'; } })();

  const ROOT = PAGE.replace(/raidview\.html$/, '');

  /* What the framed Map Viewer may ask this window to run: every command the
     page calls with its rails hidden. Nothing that writes to Comms. */
  const FRAME_CMDS = new Set(['events_listening', 'mcp_roster', 'mcp_inventory', 'mcp_raid_state', 'mcp_raid_log', 'mcp_struct_act',
    'mcp_dossier_window', 'mcp_raid_room', 'matrix_state', 'matrix_object_room', 'matrix_object_chatter', 'matrix_timeline',
    'sound_config_get', 'sound_bytes', 'sound_trace']);

  const invoke = (command, args) => {
    const core = window.__TAURI__ && window.__TAURI__.core;
    return core ? core.invoke(command, args || {}) : Promise.reject(new Error('Desktop connection unavailable.'));
  };
  const words = s => K.up(String(s || '').replace(/([a-z])([A-Z])/g, '$1 $2').replaceAll('_', ' '));
  const has = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k);

  /* The game's shield countdown (ShieldStatusComponent / DifficultyEstimator,
     as frontend/shield-readout.js ports it): how many blocks until the raid
     proof's difficulty has decayed far enough to be expected solved. */
  const needed = new Map();
  function blocksNeeded(range) {
    range = Math.max(Number(range) || 0, 1);
    if (needed.has(range)) return needed.get(range);
    let expected = 0, ahead = 0;
    while (expected < 1 && ahead < 30000) {
      const difficulty = ahead <= 1 ? 64 : Math.max(1, 64 - Math.floor(Math.log10(ahead) / Math.log10(range) * 63));
      expected += 6000 / Math.pow(16, difficulty);
      ahead++;
    }
    needed.set(range, ahead);
    return ahead;
  }
  function proofOf(s, height) {
    if (!ACTIVE.has(s.raid_status) || s.owner_defenses_secure !== false || !Number(s.block_start_raid) || !Number(height)) return null;
    const range = Math.max(Number(s.planetary_shield) || 0, 1), total = blocksNeeded(range), age = Math.max(height - s.block_start_raid, 0);
    /* The chain's own seconds a block where the observation carries them; the game's six otherwise. */
    const secs = Number(s.simraid && s.simraid.block_secs) > 0 ? Number(s.simraid.block_secs) : 6;
    /* What the raid proof must show now: leading zeros, falling as the raid ages across the shield's range. */
    const zeros = age <= 1 ? 64 : Math.max(1, 64 - Math.floor(Math.log10(age) / Math.log10(range) * 63));
    return { pct: Math.min(100, Math.round(age / total * 100)), seconds: Math.round(Math.max(total - age, 0) * secs), zeros, range };
  }
  /* A countdown: minutes and seconds under an hour, the kit's one way of writing a length of time past it. */
  const span = seconds => (seconds >= 3600 ? K.span(seconds) : K.clock(seconds));
  /* ChargeCalculator: raw charge → the five-chunk battery. */
  const chargeLevel = K.charge;
  function portrait(attrs, size) {
    const p = K.pp(null, size);
    try {
      if (attrs && window.StructsPfp && window.StructsPfp.fillPortrait) { p.replaceChildren(); p.classList.remove('sx-icon'); window.StructsPfp.fillPortrait(p, attrs, null, ROOT); }
    } catch (e) { p.replaceChildren(K.ic('member')); p.classList.add('sx-icon'); }
    if (!p.childElementCount) { p.classList.add('sx-icon'); p.append(K.ic('member')); }
    return p;
  }
  const health = u => (u.health == null ? '—' : u.health) + '/' + (u.max_health || '—');
  const hurt = u => u.health != null && u.max_health > 0 && u.health * 3 <= u.max_health;
  function stateOf(u) {
    if (u.destroyed) return ['DESTROYED', 'destructive'];
    if (!u.built) return ['BUILDING', 'warning'];
    if (!u.online) return ['OFFLINE', 'warning'];
    if (u.hidden) return ['HIDDEN', 'warning'];
    if (u.defending) return ['DEFENDING', 'solid'];
    return ['ONLINE', 'default'];
  }
  function shieldOf(s) {
    if (s.owner_defenses_secure === true) return ['SECURE', 'primary'];
    if (s.owner_defenses_secure === false) return ACTIVE.has(s.raid_status) ? ['BREACHED', 'destructive'] : ['VULNERABLE', 'warning'];
    return ['—', null];
  }
  const byPlace = (a, b) => AMBITS.indexOf(a.ambit) - AMBITS.indexOf(b.ambit) || (a.slot || 0) - (b.slot || 0);

  /* ── The simulator ───────────────────────────────────────────────────── */
  function sim(ctx) {
    const S = ctx.S, status = K.col();
    const open = async () => {
      status.replaceChildren(K.loading('OPENING'));
      try { await S.openSimulator(); if (ctx.alive()) status.replaceChildren(K.alert('SIMULATOR OPENED', 'default', 'success')); }
      catch (e) { if (ctx.alive()) status.replaceChildren(K.failed(e, open)); }
    };
    ctx.host.append(K.sec('SIMULATOR', K.row(K.ibox('computer'), K.L('BATTLE SIMULATOR'), K.sp(), K.btn('OPEN', 'primary', open)), status));
    open();
  }

  function render(ctx) {
    const S = ctx.S, id = ctx.rest[0] || '';
    if (id === 'sim') return sim(ctx);
    if (!PLANET.test(id) && !FLEET.test(id)) {
      ctx.host.append(K.empty('NO PLANET OR FLEET CHOSEN'), K.link('RAIDS', '#armada/raids'));
      return;
    }
    const kind = FLEET.test(id) ? 'fleet' : 'planet', target = kind === 'fleet' ? { fleetId: id } : { planetId: id };
    const web = window.__BOARD_WEB__ === true;
    const label = (web ? 'board:web-map' : 'board:console-map') + Math.random().toString(36).slice(2, 14).padEnd(12, '0');
    const st = {
      snap: null, reason: '', err: null, reading: true, me: '', height: 0, detached: '', feed: null,
      sel: ctx.rest[1] === 'struct' && STRUCT.test(ctx.rest[2] || '') ? ctx.rest[2] : null,
      tab: ctx.rest[1] === 'log' ? 'log' : 'main', log: null, logErr: null, logFor: '', names: {},
      raids: null, where: null, moving: false, moveErr: null, dest: '',
    };
    let dead = false, reads = 0, timer = null;
    const stops = [];

    /* ── Layout: a panel each side, the real map between them ──────────── */
    const host = ctx.host;
    const left = K.el('div'), right = K.el('div'), mid = K.el('div');
    left.setAttribute('aria-label', 'Planet'); right.setAttribute('aria-label', 'Selection');
    const frame = K.el('iframe');
    frame.title = 'Map of ' + kind + ' ' + id;
    frame.src = PAGE + '?' + kind + '=' + encodeURIComponent(id) + '&label=' + encodeURIComponent(label) + '&embed=1&hud=0' + (st.sel ? '#struct=' + st.sel : '');
    const popStatus = K.col();
    popStatus.style.position = 'absolute'; popStatus.style.left = 'var(--spacing-md)'; popStatus.style.right = '36px'; popStatus.style.top = 'var(--spacing-md)';
    const pop = K.el('a', 'bx');
    pop.href = '#'; pop.setAttribute('role', 'button'); pop.setAttribute('aria-label', 'Pop the map out into its own window');
    pop.style.position = 'absolute'; pop.style.right = 'var(--spacing-md)'; pop.style.top = 'var(--spacing-md)'; pop.style.width = pop.style.height = '22px';
    pop.style.padding = '0'; pop.style.alignItems = pop.style.justifyContent = 'center'; pop.style.background = 'var(--surface-default)'; pop.style.color = 'var(--accent-secondary)';
    pop.append(K.ic('link-out'));
    pop.addEventListener('click', async e => {
      e.preventDefault();
      if (pop.hasAttribute('aria-disabled')) return;
      K.disable(pop, true); popStatus.replaceChildren();
      try { await S.openMap(id); } catch (error) { if (ctx.alive()) popStatus.replaceChildren(K.failed(error)); }
      K.disable(pop, false);
    });
    mid.append(frame, popStatus, pop);
    K.cols3(host, left, mid, right);

    /* ── Reading ───────────────────────────────────────────────────────── */
    function accept(value) {
      value = value || {};
      const s = value.snapshot;
      if (s && s.planet_observed === false) { st.snap = null; st.reason = s.warning || 'Planet observation unavailable.'; }
      else if (s && s.planet_id) {
        if (st.snap && st.snap.planet_id === s.planet_id && (st.snap.fetched_at_ms || 0) > (s.fetched_at_ms || 0)) return;
        if (!Array.isArray(s.structs)) s.structs = [];
        st.snap = s; st.reason = ''; st.detached = '';
        if (Number(s.height) > st.height) st.height = Number(s.height);
        if (st.sel && !s.structs.some(u => u.id === st.sel)) st.sel = null;
        if (st.tab === 'log' && st.logFor !== s.planet_id) readLog();
      } else { st.snap = null; st.reason = value.reason || 'No observation yet.'; }
      st.err = null; st.reading = false;
      paint();
    }
    async function read() {
      const mine = ++reads;
      try {
        const value = await (kind === 'fleet' ? S.fleetState(id) : S.raidState(id));
        if (dead || mine !== reads) return;
        accept(value);
      } catch (e) {
        if (dead || mine !== reads) return;
        st.err = e; st.reading = false; paint();
      }
    }
    function soon() { clearTimeout(timer); timer = setTimeout(read, 1500); }
    async function readLog() {
      const planet = st.snap && st.snap.planet_id;
      if (!planet) return;
      st.logFor = planet; st.log = null; st.logErr = null; paint();
      try {
        const r = await S.raidLog(planet);
        if (dead || st.logFor !== planet) return;
        st.log = Array.isArray(r && r.rows) ? r.rows : []; st.logPartial = !!(r && r.partial);
        learn(r && r.players);
      } catch (e) { if (dead || st.logFor !== planet) return; st.logErr = e; }
      paint();
    }
    /* Names the log and the raid list know: {pid: {name}}. */
    function learn(players) {
      if (!players || typeof players !== 'object') return;
      for (const pid of Object.keys(players)) { const n = players[pid] && players[pid].name; if (typeof n === 'string' && n.trim()) st.names[pid] = n.trim(); }
    }
    /* The raids the app knows of (live and finished), for the headline of this planet's last one. Optional. */
    async function readRaids() {
      try { const r = await S.raids(); if (dead) return; st.raids = Array.isArray(r && r.raids) ? r.raids : []; paint(); }
      catch (e) { if (!dead) st.raids = []; return; }
      /* The list names players by id: the two sides of this place's raids are looked up once, by their cards. */
      const here = st.snap ? st.snap.planet_id : id, ids = new Set();
      for (const x of st.raids) if (x && x.planet_id === here) for (const pid of [x.attacker, x.defender]) if (/^1-\d{1,9}$/.test(String(pid || '')) && !st.names[pid]) ids.add(pid);
      if (!ids.size || !S.objectSummaries) return;
      try {
        const cards = await S.objectSummaries([...ids].slice(0, 8));
        if (dead) return;
        for (const c of (cards && cards.refs) || []) if (c && ids.has(c.id) && typeof c.title === 'string' && c.title.trim()) st.names[c.id] = c.title.trim();
        paint();
      } catch (e) { /* the ids stand in */ }
    }

    /* ── The live feed, shared with the frame under one label ──────────── */
    const E = window.__TAURI__ && window.__TAURI__.event;
    function listen(name, fn, into) {
      if (!E || !E.listen) return;
      Promise.resolve(E.listen(name, fn)).then(un => { if (typeof un !== 'function') return; if (dead) un(); else (into || stops).push(un); }).catch(() => {});
    }
    const scoped = name => name + '::' + label;
    listen(scoped('raid-snapshot'), e => accept(e.payload));
    listen(scoped('raid-delta'), soon);
    listen(scoped('raid-target-moved'), () => { st.detached = ''; soon(); });
    listen(scoped('raid-detached'), e => { st.detached = (e.payload && e.payload.reason) || 'No live location.'; paint(); });
    listen(scoped('raid-block'), e => { const h = Number(e.payload && e.payload.height); if (h > st.height) { st.height = h; if (st.snap && proofOf(st.snap, h)) paint(); } });
    listen(scoped('raid-log'), e => {
      const rows = e.payload && e.payload.rows;
      learn(e.payload && e.payload.players);
      if (!Array.isArray(rows) || !st.log) return;
      for (const r of rows) st.log.unshift(r);
      if (st.tab === 'log') paint();
    });
    let renewing = false;
    async function watch() {
      if (dead || renewing) return;
      renewing = true;
      try {
        const r = await invoke('mcp_raid_view_watch', { ...target, label });
        if (!r || r.ok !== true) throw new Error('Watch acknowledgement unavailable.');
        if (dead) invoke('mcp_raid_view_unwatch', { ...target, label }).catch(() => {});
        else if (st.feed) { st.feed = null; paint(); }
      } catch (e) { if (!dead) { st.feed = e; paint(); } }
      renewing = false;
    }
    watch();
    const lease = web ? setInterval(watch, 20000) : null;

    /* ── The frame's desktop connection ────────────────────────────────── */
    const frameSubs = new Set(), frameStops = [];
    function tell(msg) {
      const mine = String(location.origin || '');
      try { frame.contentWindow.postMessage(msg, mine === 'null' || !mine ? '*' : mine); } catch (e) { /* the frame is gone */ }
    }
    function onMessage(ev) {
      if (dead || !frame.contentWindow || ev.source !== frame.contentWindow) return;
      const mine = String(location.origin || '');
      if (!(ev.origin === mine || (mine === 'null' && (ev.origin === 'null' || ev.origin === '')))) return;
      const m = ev.data;
      if (!m || typeof m !== 'object') return;
      if (m.type === 'rv-select') {
        const next = typeof m.struct === 'string' && STRUCT.test(m.struct) ? m.struct : null;
        if (next !== st.sel) { st.sel = next; if (next && st.tab !== 'main') st.tab = 'main'; paint(); }
        /* The map builds the struct's action bar just after it says what is selected: read its acts then. */
        setTimeout(() => { if (!dead && st.sel === next) paint(); }, 60);
        return;
      }
      if (m.structs !== 'bridge') return;
      if (m.kind === 'invoke') {
        const command = String(m.cmd || '');
        if (!FRAME_CMDS.has(command)) { tell({ structs: 'bridge', kind: 'result', id: m.id, ok: false, error: command + ' is not available to an embedded page' }); return; }
        invoke(command, m.args || {}).then(value => {
          tell({ structs: 'bridge', kind: 'result', id: m.id, ok: true, value: value === undefined ? null : value });
          if (command === 'mcp_struct_act' && !dead) soon();
        }, e => tell({ structs: 'bridge', kind: 'result', id: m.id, ok: false, error: String((e && e.message) || e) }));
      } else if (m.kind === 'listen') {
        const name = String(m.name || '');
        if (!name || name.length > 120 || frameSubs.has(name)) return;
        frameSubs.add(name);
        listen(name, e => tell({ structs: 'bridge', kind: 'event', name, payload: e && e.payload }), frameStops);
      }
    }
    window.addEventListener('message', onMessage);

    ctx.cleanup(() => {
      dead = true;
      clearTimeout(timer); if (lease) clearInterval(lease);
      window.removeEventListener('message', onMessage);
      for (const un of stops.splice(0).concat(frameStops.splice(0))) { try { un(); } catch (e) { /* already gone */ } }
      invoke('mcp_raid_view_unwatch', { ...target, label }).catch(() => {});
      frame.src = 'about:blank';
      host.classList.remove('sx-full');
    });

    /* ── Acts ──────────────────────────────────────────────────────────── */
    function select(structId) {
      st.sel = structId; st.tab = 'main';
      try { const R = frame.contentWindow && frame.contentWindow.RaidView; if (R && R.showStruct) R.showStruct(structId); } catch (e) { /* the frame is not ready */ }
      paint();
    }
    function setTab(tab) {
      st.tab = tab;
      if (tab === 'log' && st.snap && st.logFor !== st.snap.planet_id) return readLog();
      paint();
    }
    function room() {
      const planet = st.snap ? st.snap.planet_id : id;
      if (typeof Shell.objectRoom === 'function') return Shell.objectRoom(kind === 'fleet' ? id : planet);
      Shell.go('#comms');
    }
    /* Move a fleet: the fleet's place is read, the ticket says from where to where, and the signed move is
       refused if the fleet moved in between (S.moveFleet reads it again). `player` owns the fleet. */
    async function moveFleet(player, destination) {
      if (st.moving) return;
      st.moving = true; st.moveErr = null; paint();
      try {
        if (!/^1-\d{1,9}$/.test(String(player || ''))) throw new Error('Account unavailable.');
        if (!PLANET.test(String(destination || ''))) throw new Error('A planet id is needed: 2-…');
        const before = await S.fleetPosition(player);
        if (!ctx.alive()) return;
        if (!before || !FLEET.test(String(before.fleet_id || ''))) throw new Error('No fleet to move.');
        if (before.at === destination) throw new Error('Fleet ' + before.fleet_id + ' is already at ' + destination + '.');
        await Shell.ticket({
          title: 'Move the fleet', verb: 'MOVE',
          rows: [['fleet', before.fleet_id], ['of', nameOf(player) === player ? player : nameOf(player) + ' ' + player], ['from', before.at || '—'], ['to', destination, 'primary'],
            before.home ? ['home', before.home + (destination === before.home ? ' · RETURNING' : '')] : null],
          sign: async () => {
            const r = await S.moveFleet({ player, before, destination }, () => ctx.alive());
            return { message: typeof r === 'string' && r.trim() ? r.split('\n')[0].slice(0, 80) : 'Fleet moving' };
          },
        });
      } catch (e) { st.moveErr = e; }
      st.moving = false;
      if (ctx.alive()) { paint(); read(); }
    }
    async function recall(fleet, planet) {
      if (st.recalling) return;
      st.recalling = true; st.refused = null; paint();
      try {
        const [account, preview] = await Promise.all([S.accountContext(), S.previewRaidReturn(fleet)]);
        if (!ctx.alive()) return;
        if (!preview || preview.act !== 'raid_call_off') throw new Error('Return preview unavailable.');
        if (preview.refusal) throw new Error(preview.refusal.words || 'No active raid can return from this selection.');
        if (preview.fleet !== fleet || preview.planet !== planet) throw new Error('The raid changed. Read it again.');
        const rows = [['fleet', fleet], ['leaves', planet, 'destructive']];
        for (const e of Array.isArray(preview.effect) ? preview.effect : []) rows.push([e.label, e.value, e.warn ? 'warning' : null]);
        if (preview.signs_words) rows.push(['signs', preview.signs_words, 'primary']);
        await Shell.ticket({
          title: 'Recall the fleet', rows, verb: 'RECALL', tone: 'destructive',
          sign: async () => {
            const r = await S.returnRaidFleet({ fleet, planet, operator: account && account.player_id, preview }, () => true);
            if (!r || r.ok !== true) throw new Error((r && r.refusal && r.refusal.words) || 'Return outcome unavailable. Check the fleet before trying again.');
            return { message: (r.result && r.result.words) || 'Fleet recalled' };
          },
        });
      } catch (e) { st.refused = e; }
      st.recalling = false;
      if (ctx.alive()) { paint(); read(); }
    }

    /* ── Pieces ────────────────────────────────────────────────────────── */
    const mine = pid => !!pid && (pid === st.me || has(st.snap && st.snap.local_owners, pid));
    function nameOf(pid) {
      const s = st.snap || {};
      if (!pid) return '—';
      if (pid === st.me) return 'You';
      if (s.local_owners && s.local_owners[pid]) return s.local_owners[pid];
      /* Another player: their id alone while names are hidden (M-22). */
      return Shell.named((pid === s.owner && s.owner_name) || (pid === s.raider_id && s.raider_name) || st.names[pid] || pid, pid);
    }
    function contextOf(s) {
      const raid = ACTIVE.has(s.raid_status);
      if (!mine(s.owner) && ((raid && mine(s.raider_id)) || s.structs.some(u => u.category === 'fleet' && u.owner !== s.owner && mine(u.owner)))) return 'fleet';
      if (mine(s.owner)) return 'own';
      return raid ? 'watch' : 'planet';
    }
    /* A struct's name, from the one table every screen uses (K.structName): whole in a list, the fixed short
       form where several are named on one line. */
    const typeName = u => u.type_name || ((st.snap.struct_types || {})[String(u.type_id)] || {}).class_name || '';
    const full = u => (typeName(u) ? K.structName(typeName(u)) : u.id);
    const short = u => (typeName(u) ? K.structName(typeName(u), true) : u.id);
    const wrapped = n => { n.style.whiteSpace = 'normal'; n.style.overflowWrap = 'anywhere'; return n; };
    /* A list row holds the fixed short form (it always fits; the full name is its title and the panel's heading);
       two of a kind on one board are told apart by their id, in the hint colour. */
    function unit(u, right) {
      const name = K.el('span', 'sui-text-label', short(u));
      name.title = full(u) + ' ' + u.id; name.style.flex = 'none';
      const twin = st.snap.structs.some(x => x !== u && x.category === u.category && x.owner === u.owner && typeName(x) === typeName(u));
      const r = K.tight(K.sic(AMBITS.includes(u.ambit) ? u.ambit : 'space'), name, twin ? K.L(u.id, 'hint') : null, K.sp(), right);
      r.setAttribute('aria-label', full(u) + ' ' + u.id + ', ' + K.up(u.ambit || '') + (right && right.textContent ? ', ' + right.textContent : ''));
      r.style.gap = 'var(--spacing-sm)'; r.style.cursor = 'pointer';
      r.tabIndex = 0; r.setAttribute('role', 'button'); r.dataset.struct = u.id;
      if (u.id === st.sel) { r.classList.add('sx-on'); r.setAttribute('aria-pressed', 'true'); }
      r.addEventListener('click', () => select(u.id));
      r.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(u.id); } });
      return r;
    }
    function who(name, pfp, charge, standing, sub, t) {
      const n = K.el('span', 'sui-text-label el' + (t ? ' sui-text-' + t : ''), K.up(name));
      const a = K.col(n, K.bat(chargeLevel(charge))); a.style.gap = '2px';
      const b = K.col(K.L(standing), K.L(sub, 'hint')); b.classList.add('sx-flush'); b.style.alignItems = 'flex-end'; b.style.flex = 'none';
      const r = K.row(portrait(pfp, 28), a, K.sp(), b);
      r.style.minHeight = '30px';
      return r;
    }
    const standing = list => list.filter(u => !u.destroyed).length + ' OF ' + list.length;
    function head(s, hostile, sub, t) {
      const names = K.col(K.L('PLANET ' + s.planet_id), K.el('span', 'sui-text-label el sui-text-' + (t || 'hint'), sub));
      names.classList.add('sx-flush'); names.style.flex = '1';
      const r = K.row(K.ibox('planet', hostile ? 'accent-destructive' : null), names);
      r.style.minHeight = '28px';
      return r;
    }
    function notices(s) {
      return [
        st.feed ? K.failed(st.feed, watch) : null,
        st.detached ? K.alert(K.up(st.detached).slice(0, 80), 'warning') : null,
        s && s.warning ? K.alert(K.up(s.warning).slice(0, 80), 'warning') : null,
      ];
    }
    /* A live raid: both sides by name, and the clock. On your own planet the clock is yours to answer in. */
    function raidSec(s, title) {
      const p = proofOf(s, st.height), theirs = !mine(s.raider_id), onUs = theirs && mine(s.owner);
      const sides = K.L(K.up(nameOf(s.raider_id)) + ' RAIDS ' + K.up(nameOf(s.owner)), theirs ? 'destructive' : 'primary');
      sides.style.whiteSpace = 'normal';
      const sec = K.sec(title, sides, K.kv('STATE', words(s.raid_status)),
        p ? [K.kv('PROOF', p.pct + '%'), K.bar(p.pct, theirs ? 'accent-destructive' : null),
          K.kv('PROOF NEEDS', p.zeros + (p.zeros === 1 ? ' ZERO' : ' ZEROS') + ' · RANGE ' + K.num(p.range)),
          K.kv(onUs ? 'RESPOND WITHIN' : theirs ? 'TIME LEFT' : 'READY IN', span(p.seconds), theirs ? 'destructive' : null)] : null,
        onUs ? K.tight(K.link('DEFEND', '#armada/orders/defend'), K.sp(), K.link('RALLY THE GUILD', '#guild/command/rally')) : null);
      if (theirs) sec.classList.add('sx-bad');
      return sec;
    }
    /* The last raid here that has ended: who raided whom, how it ended and why, as a headline. */
    function lastRaid(s) {
      const done = (st.raids || []).filter(r => r && r.planet_id === s.planet_id && !r.live && r.status).sort((a, b) => (Number(b.updated_ms) || 0) - (Number(a.updated_ms) || 0))[0];
      if (!done || ACTIVE.has(s.raid_status)) return null;
      const end = K.raidEnd(done.status), ore = Number(done.seized_ore) || 0, us = done.our_side;
      const good = (us === 'attacker' && end.won === 'raider') || (us === 'defender' && end.won === 'defender');
      const bad = (us === 'attacker' && end.won === 'defender') || (us === 'defender' && end.won === 'raider');
      const who = v => K.up(/^1-\d{1,9}$/.test(String(v || '')) ? nameOf(v) : String(v || '—'));
      const sides = K.L(who(done.attacker) + ' RAIDED ' + who(done.defender)); sides.style.whiteSpace = 'normal';
      return K.sec('LAST RAID' + (Number(done.updated_ms) > 0 ? ' · ' + K.ago(Number(done.updated_ms)) + ' AGO' : ''), sides,
        K.kv('RESULT', end.result, good ? 'primary' : bad ? 'destructive' : null),
        end.cause ? wrapped(K.L(end.cause, 'hint')) : null,
        ore > 0 ? K.kv('ORE TAKEN', K.num(ore), us === 'defender' ? 'destructive' : null) : null,
        K.tight(K.link('AFTER ACTION', '#lab/history/raid/' + s.planet_id)));
    }
    /* What the map's own action bar offers for the selected struct, by NAME (on the map they are icon tiles
       whose names are tooltips). A press here presses the tile there, so the act is the map's own. */
    function frameActs(structId) {
      let doc = null;
      try { doc = frame.contentDocument; } catch (e) { doc = null; }
      if (!doc || !doc.querySelectorAll) return [];
      const out = [], seen = new Set();
      for (const a of doc.querySelectorAll('[data-action][data-struct="' + structId + '"]')) {
        const name = (a.getAttribute('title') || a.getAttribute('aria-label') || a.getAttribute('data-action') || '').trim(), key = a.getAttribute('data-action') + '|' + name;
        if (!name || seen.has(key)) continue;
        seen.add(key);
        out.push({ name, live: a.tagName === 'A' && !a.classList.contains('sui-mod-disabled'), on: /sui-mod-active/.test(a.className), press: () => a.click() });
      }
      return out;
    }
    /* Until a struct is picked the right-hand panel holds the place itself: who owns it and what stands on it. */
    function summarySec(s) {
      const planetary = s.structs.filter(u => u.category === 'planet'), alive = planetary.filter(u => !u.destroyed);
      const ships = s.structs.filter(u => u.category === 'fleet' && !u.destroyed);
      const slots = s.slots || {}, open = s.open_planet_slots || {};
      const rows = AMBITS.filter(a => Number(slots[a]) > 0 || alive.some(u => u.ambit === a)).map(a => {
        const n = alive.filter(u => u.ambit === a).length, free = Array.isArray(open[a]) ? open[a].length : null;
        const r = K.tight(K.sic(a), K.L(K.up(a)), K.sp(), K.L(n + (Number(slots[a]) > 0 ? ' OF ' + slots[a] : '') + (free ? ' · ' + free + ' OPEN' : '')));
        r.style.gap = 'var(--spacing-sm)';
        return r;
      });
      const off = alive.filter(u => u.built && !u.online).length, building = alive.filter(u => !u.built).length, damaged = alive.filter(hurt).length, lost = planetary.length - alive.length;
      const owner = /^1-\d{1,9}$/.test(String(s.owner || '')) ? K.link(K.up(nameOf(s.owner)) + (nameOf(s.owner) === s.owner ? '' : ' ' + s.owner), () => Shell.dossier(s.owner)) : '—';
      return K.sec('PLANET ' + s.planet_id,
        K.kv('OWNER', owner),
        s.owner_energy ? K.kv('OWNER POWER', K.up(String(s.owner_energy)) + (s.owner_overloaded ? ' · OFFLINE' : ''), s.owner_overloaded ? 'warning' : null) : null,
        rows,
        K.kv('ONLINE', (alive.length - off - building) + ' OF ' + alive.length, off ? 'warning' : null),
        building ? K.kv('BUILDING', String(building), 'warning') : null,
        damaged ? K.kv('DAMAGED', String(damaged), 'destructive') : null,
        lost ? K.kv('DESTROYED', String(lost), 'destructive') : null,
        K.kv('FLEETS HERE', (Array.isArray(s.fleets) ? s.fleets.length : 0) + (ships.length ? ' · ' + ships.length + ' STRUCTS' : '')));
    }
    /* The doors of the place: its messages, its dossier, and your fleet's way here. */
    function doors(s, here) {
      const away = !here && st.me;
      return K.sec(kind === 'fleet' ? 'THIS FLEET' : 'THIS PLANET',
        K.tight(K.link('MESSAGES', room)),
        mine(s.owner) ? K.tight(K.link('POWER', '#energy')) : null,
        K.tight(K.link('DOSSIER', () => Shell.dossier(kind === 'fleet' ? id : s.planet_id))),
        away ? K.tight(K.disable(K.link('MOVE FLEET HERE', () => moveFleet(st.me, s.planet_id)), st.moving)) : null,
        st.moving ? K.loading('READING THE FLEET') : st.moveErr ? K.failed(st.moveErr, null, true) : null);
    }
    function structSec(s, u) {
      const type = (s.struct_types || {})[String(u.type_id)], state = stateOf(u);
      const guards = s.structs.filter(x => x.protects === u.id && !x.destroyed), ward = u.protects && s.structs.find(x => x.id === u.protects);
      const reach = type ? AMBITS.filter(a => ((type.primary_weapon_ambits | type.secondary_weapon_ambits) & AMBIT_BITS[a]) !== 0) : [];
      return K.sec(full(u) + (full(u) === u.id ? '' : ' ' + u.id),
        K.kv('HEALTH', u.destroyed ? 'DESTROYED' : (u.health == null ? '—' : u.health) + ' OF ' + (u.max_health || '—'), u.destroyed || hurt(u) ? 'destructive' : null),
        K.kv('STATE', state[0], state[1] === 'default' || state[1] === 'solid' ? 'primary' : state[1]),
        mine(u.owner) ? null : K.kv('OWNER', K.up(nameOf(u.owner))),
        K.kv('AMBIT', K.up(u.ambit)),
        reach.length ? K.kv('REACHES', reach.map(K.up).join(' · ')) : null,
        type && u.category === 'planet' && type.build_draw > 0 ? K.kv('DRAWS', K.add(K.L(''), [K.watts(type.build_draw * 1000)])) : null,
        type ? K.kv('WILL COUNTER', type.counter_attack > 0 ? 'YES' : 'NO', type.counter_attack > 0 ? 'warning' : null) : null,
        K.kv(mine(u.owner) ? 'DEFENDED BY' : 'BLOCKED BY', guards.length ? guards.map(short).join(' · ') : 'NO ONE'),
        ward ? K.kv('DEFENDS', short(ward)) : null,
        acts(u),
        K.tight(K.link('DOSSIER', () => Shell.dossier(u.id))));
    }
    /* The struct's acts, named. One that cannot be done now is listed in the hint colour, not hidden. */
    function acts(u) {
      const list = frameActs(u.id);
      if (!list.length) return null;
      const line = K.chips(K.L('ACTS', 'hint'));
      for (const a of list) {
        if (a.live) line.append(K.name(K.chip(K.up(a.name), a.on, a.press), K.up(a.name) + ', ' + full(u)));
        else { const off = K.B(K.up(a.name)); off.classList.add('sui-mod-disabled'); off.setAttribute('aria-disabled', 'true'); off.title = 'NOT NOW'; line.append(off); }
      }
      return line;
    }
    function logView() {
      if (st.logErr) return K.failed(st.logErr, readLog);
      if (!st.log) return K.loading('READING THE LOG');
      if (!st.log.length) return K.empty('NO ACTIVITY YET');
      const out = []; let day = '';
      for (const r of st.log.slice(0, 60)) {
        if (r.date && r.date !== day) { day = r.date; out.push(K.L(K.up(day), 'hint')); }
        out.push(K.P((r.time ? String(r.time).slice(0, 5) + ' · ' : '') + said(r), r.kind === 'combat' && r.target && mine(r.target) ? 'warning' : r.category === 'raid_status' ? 'accent' : null));
      }
      if (st.logPartial) out.push(K.L('OLDER ROWS UNAVAILABLE', 'hint'));
      return out;
    }
    /* One log row in words: who did it by name, structs by their names (the id only where the struct is not
       on the map any more), and a raid's end as its result. */
    function said(r) {
      const s = st.snap || { structs: [] }, who = r.actor ? nameOf(r.actor) : '', raw = String(r.detail || '');
      const label = sid => { const u = s.structs.find(x => x.id === sid); return u && typeName(u) ? K.structName(typeName(u), true) : sid; };
      /* "Tank 5-88" already names its type: the id is dropped; a bare "5-88" becomes the name. */
      const named = text => text.replace(/(?:([A-Za-z][A-Za-z. ]*?) )?\b(5-\d{1,9})\b/g, (m, type, sid) => {
        const u = s.structs.find(x => x.id === sid);
        if (type && /[A-Z]/.test(type[0]) && !/^(fleet|by|for|on|to)$/i.test(type.trim())) return type.trim();
        return (type ? type + ' ' : '') + (u ? label(sid) : sid);
      });
      const by = who && who !== r.actor ? who : r.actor || '';
      let m;
      if (r.category === 'struct_defense_add' && (m = /^(\S+) now defends (\S+)$/.exec(raw))) return (by ? by + ': ' : '') + label(m[1]) + ' guards ' + label(m[2]);
      if (r.category === 'struct_defense_remove' && (m = /^(\S+) stopped defending (\S+)$/.exec(raw))) return (by ? by + ': ' : '') + label(m[1]) + ' no longer guards ' + label(m[2]);
      if (r.category === 'raid_status' && (m = /^raid (\w+)(?: by fleet (\S+))?(?: — seized ([\d.,]+) ore)?/.exec(raw))) {
        const end = K.raidEnd(m[1]);
        return 'Raid by ' + (by || 'fleet ' + (m[2] || '—')) + ' on ' + nameOf(s.owner) + ': ' + end.result.toLowerCase() + (end.cause ? ' · ' + end.cause.toLowerCase() : '') + (m[3] ? ' · ' + m[3] + ' ore taken' : '');
      }
      if (r.category === 'fleet_arrive') return (by || 'Fleet ' + ((/fleet (\S+)/.exec(raw) || [])[1] || '')) + (by ? "'s fleet" : '') + ' arrived';
      if (r.category === 'fleet_depart') return (by || 'Fleet ' + ((/fleet (\S+)/.exec(raw) || [])[1] || '')) + (by ? "'s fleet" : '') + ' left';
      const text = named(raw) || words(r.category).toLowerCase();
      return (by && r.category !== 'shield_change' && r.category !== 'block_raid_start' ? by + ': ' : '') + text;
    }
    function tabs(first) {
      const t = K.tight(); t.style.gap = 'var(--spacing-sm)'; t.setAttribute('role', 'tablist');
      for (const [tab, name] of [['main', first], ['log', 'LOG']]) {
        const a = K.el('a'); a.href = '#'; a.setAttribute('role', 'tab'); a.setAttribute('aria-selected', String(st.tab === tab));
        a.append(K.B(name, st.tab === tab ? 'solid' : 'default'));
        a.addEventListener('click', e => { e.preventDefault(); setTab(tab); });
        t.append(a);
      }
      return t;
    }

    /* ── Painting ──────────────────────────────────────────────────────── */
    function paint() {
      if (dead) return;
      const keep = [left.scrollTop, right.scrollTop], s = st.snap;
      if (st.reading) { left.replaceChildren(K.loading('READING THE ' + K.up(kind))); right.replaceChildren(); return; }
      if (st.err) { left.replaceChildren(K.failed(st.err, () => { st.reading = true; paint(); read(); })); right.replaceChildren(); return; }
      if (!s) {
        left.replaceChildren(); K.add(left, [K.row(K.ibox(kind === 'fleet' ? 'fleet-tile' : 'planet'), K.L(K.up(kind) + ' ' + id)), K.empty(K.up(st.reason).slice(0, 80)), notices(null),
          K.btn('READ AGAIN', 'secondary', () => { st.reading = true; paint(); read(); })]);
        right.replaceChildren();
        return;
      }
      const context = contextOf(s), raid = ACTIVE.has(s.raid_status), shield = shieldOf(s);
      const planetary = s.structs.filter(u => u.category === 'planet').sort(byPlace);
      const fleetOf = pid => s.structs.filter(u => u.category === 'fleet' && u.owner === pid).sort(byPlace);
      const sel = st.sel && s.structs.find(u => u.id === st.sel);
      const L = [], R = [];

      if (context === 'own') {
        const open = Object.values(s.open_planet_slots || {}).reduce((n, list) => n + (Array.isArray(list) ? list.length : 0), 0);
        const stats = K.sec('PLANET', K.kv('SHIELD', shield[0], shield[1]), K.kv('ORE', K.num(s.stored_ore)),
          s.open_planet_slots ? K.kv('OPEN SLOTS', String(open)) : null);
        L.push(head(s, raid, 'YOURS' + (mine(s.owner) && s.owner !== st.me ? ' · ' + K.up(nameOf(s.owner)) : ''), 'primary'), notices(s),
          raid ? raidSec(s, 'RAID ON YOU') : lastRaid(s), stats,
          K.sec('STRUCTS · ' + planetary.length, planetary.length ? planetary.map(u => { const x = stateOf(u); return unit(u, K.B(x[0], x[1])); }) : K.empty('NO STRUCTS YET')),
          K.sp());
        R.push(tabs(sel ? 'STRUCT' : 'PLANET'));
        if (st.tab === 'log') R.push(logView());
        else R.push(sel ? structSec(s, sel) : summarySec(s), doors(s, st.where ? st.where.at === s.planet_id : true));
      } else if (context === 'fleet') {
        const raiding = raid && mine(s.raider_id), pid = raiding ? s.raider_id : (s.structs.find(u => u.category === 'fleet' && u.owner !== s.owner && mine(u.owner)) || {}).owner;
        const fleetId = kind === 'fleet' ? id : raiding ? s.raiding_fleet : null, ours = fleetOf(pid);
        const command = s.structs.find(u => u.is_command && u.owner === s.owner), target = sel && !mine(sel.owner) ? sel : null;
        const badges = K.tight(K.B(raiding ? 'RAIDING' : 'STATIONED', raiding ? 'destructive' : 'default'), K.sp(), fleetId ? K.L('FLEET ' + fleetId, 'hint') : null);
        const recallBtn = raiding && fleetId ? K.disable(K.btn('RECALL', 'destructive', () => recall(fleetId, s.planet_id)), !!st.recalling) : null;
        const status = st.recalling ? K.loading('READING THE RAID') : st.refused ? K.failed(st.refused) : null;
        L.push(head(s, true, K.up(nameOf(s.owner)) + ' ' + (s.owner || '')), badges, notices(s),
          K.sec('PLANET', K.kv('SHIELD', shield[0], shield[1]), K.kv('ORE', K.num(s.stored_ore)),
            K.kv('CMD SHIP', command ? (command.destroyed ? 'DESTROYED' : (command.health == null ? '—' : command.health) + ' OF ' + (command.max_health || '—')) : 'AWAY', 'primary')),
          raid ? raidSec(s, 'RAID PROOF') : null,
          target ? structSec(s, target) : null,
          status, K.sp(), K.row(recallBtn, K.sp(), K.btn('CLUSTER', 'secondary', '#cluster/cluster')));
        R.push(tabs('FLEET'));
        if (st.tab === 'log') R.push(logView());
        else R.push(who(pid === st.me ? 'YOU' : nameOf(pid), pid === s.raider_id ? s.raider_pfp : null, pid === s.raider_id ? s.raider_charge : null, standing(ours), 'IN THE FLEET', 'primary'),
          sel && mine(sel.owner) ? structSec(s, sel) : null,
          K.sec('YOUR FLEET · ' + ours.length, ours.length ? ours.map(u => unit(u, K.L(u.destroyed ? 'LOST' : health(u), u.destroyed || hurt(u) ? 'destructive' : null))) : K.empty('NO STRUCTS HERE')),
          /* The fleet's next place: a planet id, then the ticket. A raid is left by RECALL, not by a move. */
          pid && !raiding ? K.sec('MOVE FLEET', K.row(K.entry('Destination planet', '2-…', st.dest, v => { st.dest = v.trim(); }), K.disable(K.btn('MOVE', 'secondary', () => moveFleet(pid, st.dest)), st.moving)),
            st.moving ? K.loading('READING THE FLEET') : st.moveErr ? K.failed(st.moveErr, null, true) : null) : null,
          K.sp(), K.tight(K.link('MESSAGES', room), K.sp(), K.link('DOSSIER', () => Shell.dossier(kind === 'fleet' ? id : s.planet_id))));
      } else {
        const raiders = s.raider_id ? fleetOf(s.raider_id) : [], home = s.structs.filter(u => u.owner === s.owner);
        const badges = K.tight(K.B(raid ? 'WATCHING' : 'VISITING'), K.sp(), raid ? K.B('LIVE', 'destructive') : null);
        L.push(head(s, raid, K.up(nameOf(s.owner)) + ' ' + (s.owner || '')), badges, notices(s),
          K.sec('PLANET', K.kv('SHIELD', shield[0], shield[1]), K.kv(raid ? 'ORE AT RISK' : 'ORE', K.num(s.stored_ore)), K.kv('STRUCTS', String(planetary.filter(u => !u.destroyed).length))),
          raid ? raidSec(s, 'RAID') : lastRaid(s),
          K.sec('SIDES', who(nameOf(s.owner), s.owner_pfp, s.owner_charge, standing(home), 'DEFENDING', 'primary'),
            s.raider_id ? who(nameOf(s.raider_id), s.raider_pfp, s.raider_charge, standing(raiders), 'RAIDING', 'destructive') : null),
          K.sp());
        R.push(tabs(sel ? 'STRUCT' : 'PLANET'));
        if (st.tab === 'log') R.push(logView());
        else R.push(sel ? structSec(s, sel) : summarySec(s),
          K.sec('ON THE PLANET · ' + planetary.length, planetary.length ? planetary.map(u => unit(u, K.L(u.destroyed ? 'LOST' : health(u), u.destroyed || hurt(u) ? 'destructive' : null))) : K.empty('NO STRUCTS SEEN')),
          raiders.length ? K.sec('RAIDING FLEET · ' + raiders.length, raiders.map(u => unit(u, K.L(u.destroyed ? 'LOST' : health(u), u.destroyed || hurt(u) ? 'destructive' : null)))) : null,
          doors(s, st.where ? st.where.at === s.planet_id : true));
      }
      left.replaceChildren(); K.add(left, L);
      right.replaceChildren(); K.add(right, R);
      left.scrollTop = keep[0]; right.scrollTop = keep[1];
    }

    paint();
    S.accountContext().then(a => {
      if (dead || !a || !a.player_id) return;
      st.me = a.player_id; if (st.snap) paint();
      /* Where your own fleet is, so the map can offer to bring it here. Optional. */
      if (S.fleetPosition) Promise.resolve().then(() => S.fleetPosition(st.me)).then(w => { if (!dead && w && w.fleet_id) { st.where = w; paint(); } }).catch(() => {});
    }).catch(() => {});
    read().then(readRaids);
  }

  Shell.register('map', { title: 'Map', about: 'A planet or a fleet on the map', subs: [], render });
  /* Every door to a planet or fleet lands here; the pop-out is on the map. */
  Shell.map = target => Shell.go('#map/' + encodeURIComponent(String(target)));
})();
