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
 *
 * The map window (map-window.html, the `raid-*` windows) is this same screen
 * standing alone: it calls `ConsoleMap.mount(ctx, solo)` and is handed the same
 * frame and the same pieces, laid out under its own title strip (`solo`, below).
 * That window may read and may press the map's own acts; it never signs a
 * fleet move, a raid or a recall, so those are left out of it.
 */
(function () {
  'use strict';
  const K = window.Kit, Shell = window.Shell;
  const PLANET = /^2-\d{1,9}$/, FLEET = /^9-\d{1,9}$/, STRUCT = /^5-\d{1,9}$/;
  /* A planet as it is said (kit.js K.places): its name, with its id where there is room; its id alone when unnamed. A fleet id is said as it is. */
  const pt = (id, room) => K.placeText(id, null, room);
  const ACTIVE = new Set(['initiated', 'ongoing', 'shieldsVulnerable']);
  const AMBITS = ['space', 'air', 'land', 'water'];
  const AMBIT_BITS = { space: 16, air: 8, land: 4, water: 2 };
  const PAGE = (() => { try { return new URL('../raidview.html', document.currentScript.src).href; } catch (e) { return '../raidview.html'; } })();

  const ROOT = PAGE.replace(/raidview\.html$/, '');
  /* The map window's page: what a `raid-*` window loads, and what the pop-out opens in a browser. */
  const WINDOW_PAGE = ROOT + 'console/map-window.html';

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
  const health = u => (u.health == null ? '—' : u.health) + ' OF ' + (u.max_health || '—');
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

  /* solo (the map window only): {label?, attached?, place({left, mid, right, log, frame}), painted(view), messages()}.
       label + attached: the desktop app already feeds that window under its own label, so nothing is watched here.
       place: the window arranges the three hosts and the log drawer. painted: what the title strip needs, after
       every paint. messages: opens the window's own Messages. Returns {frame, select, log(open), read, view()}. */
  function render(ctx, solo) {
    solo = solo || null;
    const S = ctx.S, id = ctx.rest[0] || '';
    if (id === 'sim' && !solo) return sim(ctx);
    if (!PLANET.test(id) && !FLEET.test(id)) {
      ctx.host.append(K.empty('NO PLANET OR FLEET CHOSEN'), K.link('RAIDS', '#armada/raids'));
      return;
    }
    const kind = FLEET.test(id) ? 'fleet' : 'planet', target = kind === 'fleet' ? { fleetId: id } : { planetId: id };
    const web = window.__BOARD_WEB__ === true;
    const attached = !!(solo && solo.attached && solo.label);
    const label = attached ? String(solo.label) : (web ? 'board:web-map' : 'board:console-map') + Math.random().toString(36).slice(2, 14).padEnd(12, '0');
    const st = {
      snap: null, reason: '', err: null, reading: true, me: '', height: 0, detached: '', feed: null,
      sel: ctx.rest[1] === 'struct' && STRUCT.test(ctx.rest[2] || '') ? ctx.rest[2] : null,
      tab: ctx.rest[1] === 'log' ? 'log' : 'main', log: null, logErr: null, logFor: '', names: {},
      raids: null, where: null, moving: false, moveErr: null, dest: '', place: null,
    };
    let dead = false, reads = 0, timer = null;
    const stops = [];

    /* ── Layout: a panel each side, the real map between them ──────────── */
    const host = ctx.host;
    const left = K.el('div'), right = K.el('div'), mid = K.el('div'), logHost = K.el('div');
    left.setAttribute('aria-label', 'Planet'); right.setAttribute('aria-label', 'Selection'); logHost.setAttribute('aria-label', 'Battle log');
    let lastView = null;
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
      try {
        /* In a browser there is no window to open on this screen: the map window's page opens in a tab of its own. */
        if (web) { if (!window.open(WINDOW_PAGE + '?' + kind + '=' + encodeURIComponent(id), '_blank', 'noopener')) throw new Error('The browser blocked the new tab.'); }
        else await S.openMap(id);
      } catch (error) { if (ctx.alive()) popStatus.replaceChildren(K.failed(error)); }
      K.disable(pop, false);
    });
    if (solo) { mid.append(frame); solo.place({ left, mid, right, log: logHost, frame }); }
    else { mid.append(frame, popStatus, pop); K.cols3(host, left, mid, right); }

    /* ── Reading ───────────────────────────────────────────────────────── */
    function accept(value) {
      value = value || {};
      const s = value.snapshot;
      if (s && s.planet_observed === false) { st.snap = null; st.reason = s.warning || 'Planet observation unavailable.'; }
      else if (s && s.planet_id) {
        if (st.snap && st.snap.planet_id === s.planet_id && (st.snap.fetched_at_ms || 0) > (s.fetched_at_ms || 0)) return;
        if (!Array.isArray(s.structs)) s.structs = [];
        st.snap = s; st.reason = ''; st.detached = '';
        /* The planet's name (kit.js K.places): the snapshot's own, else asked for once; the map is painted again when it arrives. */
        if (s.planet_name) K.places.set(s.planet_id, s.planet_name);
        else if (!K.places.known(s.planet_id)) K.places.need([s.planet_id]).then(() => { if (!dead && K.places.name(s.planet_id)) paint(); });
        if (Number(s.height) > st.height) st.height = Number(s.height);
        if (st.sel && !s.structs.some(u => u.id === st.sel)) st.sel = null;
        if ((solo || st.tab === 'log') && st.logFor !== s.planet_id) readLog();
      } else { st.snap = null; st.reason = value.reason || 'No observation yet.'; }
      st.err = null; st.reading = false;
      paint();
      if (st.snap) readPlace();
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
    /* The planet's own record, for what the map's observation does not carry: whether it is still a place.
       A planet that has been mined out ("complete") holds nothing and no fleet may move to it (the chain's
       FleetMove refuses a destination that is not active). Read once per planet; optional. */
    async function planetRecord(planet) {
      if (!S.objectRecords || !PLANET.test(String(planet || ''))) return null;
      const r = await S.objectRecords([planet]), rec = ((r && r.records) || []).find(x => x && x.id === planet);
      if (!rec || rec.absent) return { id: planet, absent: true };
      const p = (rec.record && (rec.record.Planet || rec.record.planet)) || {};
      if (p.name) K.places.set(planet, p.name);   /* the chain record's own name */
      return { id: planet, status: String(p.status || ''), owner: String(p.owner || ''), minedOut: String(p.status || '').toLowerCase() === 'complete' };
    }
    async function readPlace() {
      const planet = st.snap && st.snap.planet_id;
      if (!planet || (st.place && st.place.id === planet)) return;
      try { const rec = await planetRecord(planet); if (!dead && rec && st.snap && st.snap.planet_id === planet) { st.place = rec; paint(); } } catch (e) { /* the map stands without it */ }
    }
    const minedOut = s => !!(st.place && s && st.place.id === s.planet_id && st.place.minedOut);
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
      if (solo || st.tab === 'log') paint();
    });
    let renewing = false;
    async function watch() {
      if (dead || renewing || attached) return;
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
    const lease = web && !attached ? setInterval(watch, 20000) : null;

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
      if (!attached) invoke('mcp_raid_view_unwatch', { ...target, label }).catch(() => {});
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
      if (solo) return solo.messages();
      const planet = st.snap ? st.snap.planet_id : id;
      if (typeof Shell.objectRoom === 'function') return Shell.objectRoom(kind === 'fleet' ? id : planet);
      Shell.go('#comms');
    }
    /* Move a fleet: the fleet's place and the destination's record are read; the ticket says from where to
       where, whether the move is a RAID (the place is another player's) and that home is left open; and the signed
       move is refused if the fleet moved in between (S.moveFleet reads it again). `player` owns the fleet.
       A replicant that may raid is sent as a raid (the path Armada ▸ Raids uses: the app then runs its shots and its
       raid proof); your own fleet's raid proof is the game window's; any other move starts none, and says so. */
    async function moveFleet(player, destination) {
      if (st.moving) return;
      st.moving = true; st.moveErr = null; paint();
      try {
        if (!/^1-\d{1,9}$/.test(String(player || ''))) throw new Error('Account unavailable.');
        if (!PLANET.test(String(destination || ''))) throw new Error('A planet id is needed: 2-…');
        const [before, rec] = await Promise.all([S.fleetPosition(player), planetRecord(destination).catch(() => null)]);
        if (!ctx.alive()) return;
        if (!before || !FLEET.test(String(before.fleet_id || ''))) throw new Error('No fleet to move.');
        if (before.at === destination) throw new Error('Fleet ' + before.fleet_id + ' is already at ' + pt(destination, true) + '.');
        if (rec && rec.absent) throw new Error('Planet ' + pt(destination, true) + ' is not on the chain.');
        if (rec && rec.minedOut) throw new Error('Planet ' + pt(destination, true) + ' is mined out. No fleet can move there.');
        const s = st.snap, owner = rec && /^1-\d{1,9}$/.test(rec.owner) ? rec.owner : s && s.planet_id === destination ? s.owner : '';
        const home = before.home || '', leaving = !!home && before.at === home && destination !== home;
        const raid = destination !== home && !!owner && !mine(owner);
        const whose = owner ? (nameOf(owner) === owner ? owner : K.up(nameOf(owner)) + ' ' + owner) : '';
        const rows = [['fleet', before.fleet_id], ['of', nameOf(player) === player ? player : nameOf(player) + ' ' + player], ['from', before.at ? pt(before.at, true) : '—'], ['to', pt(destination, true), 'primary'],
          raid ? ['this is', 'A RAID ON ' + whose, 'destructive'] : null];
        /* A replicant that may raid goes as a raid. */
        let plan = null;
        if (raid && player !== st.me && S.previewRaid && S.submitRaid) {
          try { plan = await S.previewRaid(destination, player); } catch (e) { plan = null; }
          if (!ctx.alive()) return;
          if (plan && (plan.act !== 'raid' || plan.planet !== destination || plan.raider !== player)) plan = null;
        }
        if (plan && !plan.refusal) {
          for (const e of Array.isArray(plan.effect) ? plan.effect : []) if (e && e.label) rows.push([e.label, e.value, e.warn || /^home$/i.test(e.label) ? 'warning' : null]);
          if (plan.signs_words) rows.push(['signs', plan.signs_words, 'primary']);
          await Shell.ticket({
            title: 'Raid ' + pt(destination), verb: 'RAID', tone: 'destructive', w: 340, rows,
            sign: async () => {
              const r = await S.submitRaid({ planet: destination, raider: player, operator: st.me, preview: plan }, () => ctx.alive());
              if (!r || r.ok !== true) throw new Error((r && r.refusal && r.refusal.words) || 'Raid outcome unavailable. Check the fleet before trying again.');
              return { message: (r.result && r.result.words) || 'Raid sent' };
            },
          });
        } else {
          if (leaving) rows.push(['home', pt(home) + ' OPEN WHILE ' + before.fleet_id + ' IS AWAY', 'warning']);
          else if (home) rows.push(['home', pt(home, true) + (destination === home ? ' · RETURNING' : '')]);
          if (raid) rows.push(['raid proof', player === st.me ? 'RUN BY THE GAME WINDOW' : 'NOT STARTED BY THIS MOVE', player === st.me ? null : 'warning']);
          if (raid && plan && plan.refusal && plan.refusal.words) rows.push(['as a raid', plan.refusal.words, 'warning']);
          rows.push(['signs', '1 MOVE', 'primary']);
          await Shell.ticket({
            title: raid ? 'Move the fleet · raid' : 'Move the fleet', verb: 'MOVE', tone: raid ? 'destructive' : null, rows,
            sign: async () => {
              const r = await S.moveFleet({ player, before, destination }, () => ctx.alive());
              return { message: typeof r === 'string' && r.trim() ? r.split('\n')[0].slice(0, 80) : 'Fleet moving' };
            },
          });
        }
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
        const rows = [['fleet', fleet], ['leaves', pt(planet, true), 'destructive']];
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
      const name = K.el('span', 'sui-text-label el', short(u));
      name.title = full(u) + ' ' + u.id; name.style.flex = '0 1 auto';
      const twin = st.snap.structs.some(x => x !== u && x.category === u.category && x.owner === u.owner && typeName(x) === typeName(u));
      /* The ambit mark and the state keep their size; the name gives way first, then the twin's id. */
      const mark = K.sic(AMBITS.includes(u.ambit) ? u.ambit : 'space'), tid = twin ? K.L(u.id, 'hint') : null;
      mark.style.flex = 'none'; if (tid) { tid.classList.add('el'); tid.style.flex = '0 2 auto'; }
      if (right && right.style) right.style.flex = 'none';
      const r = K.tight(mark, name, tid, K.sp(), right);
      r.classList.add('mp-unit');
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
      n.title = K.up(name);
      const a = K.col(n, K.bat(chargeLevel(charge))); a.style.gap = '2px';
      const b = K.col(K.L(standing), K.L(sub, 'hint')); b.classList.add('sx-flush'); b.style.alignItems = 'flex-end'; b.style.flex = 'none';
      const r = K.row(portrait(pfp, 28), a, K.sp(), b);
      r.style.minHeight = '30px';
      return r;
    }
    const standing = list => list.filter(u => !u.destroyed).length + ' OF ' + list.length;
    /* The way back to the screen that led here, and the map's own title. */
    function wayBack() {
      const b = K.back('BACK', () => { if (window.history.length > 1) window.history.back(); else Shell.go('#armada/raids'); });
      b.classList.add('mp-back'); b.setAttribute('aria-label', 'Back to the screen before the map');
      return b;
    }
    /* A planet in a heading: "OYMOP MAJOR · 2-223", or PLANET and its id when it has no name. */
    const placeHead = pid => (K.places.name(pid) ? K.up(pt(pid, true)) : 'PLANET ' + pid);
    function titled(text) {
      /* Words go to sentence case; a planet's name keeps its own ("Map · Oymop Major · 2-223"). */
      const low = text[0] + text.slice(1).toLowerCase(), pid = (/ · (2-\d{1,9})$/.exec(text) || [])[1], pn = pid && K.places.name(pid);
      const where = 'Map · ' + (pn ? pn + ' · ' + pid : low);
      try { if (document.title !== 'Structs · ' + where) document.title = 'Structs · ' + where; } catch (e) { /* the tab keeps its title */ }
      return K.heading(K.L(text), 2);
    }
    function head(s, hostile, sub, t) {
      const names = K.col(titled(placeHead(s.planet_id)), K.el('span', 'sui-text-label el sui-text-' + (t || 'hint'), sub));
      names.classList.add('sx-flush'); names.style.flex = '1';
      const r = K.row(K.ibox('planet', hostile ? 'accent-destructive' : null), names);
      r.style.minHeight = '28px';
      return [wayBack(), r];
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
      if (ACTIVE.has(s.raid_status)) return null;
      /* The card keeps its place while the raids are read, so nothing under it jumps when it arrives. */
      const held = (...kids) => { const c = K.sec(...kids); c.classList.add('mp-last'); return c; };
      if (st.raids == null) return held('LAST RAID', K.loading('READING', { quiet: true }));
      const done = (st.raids || []).filter(r => r && r.planet_id === s.planet_id && !r.live && r.status).sort((a, b) => (Number(b.updated_ms) || 0) - (Number(a.updated_ms) || 0))[0];
      if (!done) return held('LAST RAID', K.empty('NONE ON RECORD'));
      const end = K.raidEnd(done.status), ore = Number(done.seized_ore) || 0, us = done.our_side;
      const good = (us === 'attacker' && end.won === 'raider') || (us === 'defender' && end.won === 'defender');
      const bad = (us === 'attacker' && end.won === 'defender') || (us === 'defender' && end.won === 'raider');
      const who = v => K.up(/^1-\d{1,9}$/.test(String(v || '')) ? nameOf(v) : String(v || '—'));
      const sides = K.L(who(done.attacker) + ' RAIDED ' + who(done.defender)); sides.style.whiteSpace = 'normal';
      return held('LAST RAID' + (Number(done.updated_ms) > 0 ? ' · ' + K.ago(Number(done.updated_ms)) + ' AGO' : ''), sides,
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
    function summarySec(s, title, ownerless) {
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
      return K.sec(title || placeHead(s.planet_id),
        ownerless ? null : K.kv('OWNER', owner),
        minedOut(s) ? K.kv('STATE', 'MINED OUT', 'warning') : null,
        s.owner_energy ? K.kv('OWNER POWER', K.wattsPair(s.owner_energy) + (s.owner_overloaded ? ' · OFFLINE' : ''), s.owner_overloaded ? 'warning' : null) : null,
        rows,
        K.kv('STRUCTS ONLINE', (alive.length - off - building) + ' OF ' + alive.length, off ? 'warning' : null),
        building ? K.kv('BUILDING', String(building), 'warning') : null,
        damaged ? K.kv('DAMAGED', String(damaged), 'destructive') : null,
        lost ? K.kv('DESTROYED', String(lost), 'destructive') : null,
        /* A fleet's ships stand in its slots; its Command Ship stands outside them. Said apart, so this agrees
           with a dossier's "16 OF 16 SLOTS". */
        K.kv('FLEETS HERE', (Array.isArray(s.fleets) ? s.fleets.length : 0) + (ships.length ? ' · ' + fleetCount(ships) : '')));
    }
    function fleetCount(ships) {
      const cmd = ships.filter(u => u.is_command).length, slots = ships.length - cmd;
      return [slots ? slots + ' IN SLOTS' : '', cmd ? (cmd > 1 ? cmd + ' ' : '') + 'CMD SHIP' + (cmd > 1 ? 'S' : '') : ''].filter(Boolean).join(' + ');
    }
    /* The doors of the place: its messages, its dossier, and your fleet's way here. */
    function doors(s, here) {
      const away = !here && st.me;
      return K.sec(kind === 'fleet' ? 'THIS FLEET' : 'THIS PLANET',
        solo ? null : K.tight(K.link('MESSAGES', room)),
        mine(s.owner) ? K.tight(K.link('POWER', '#energy')) : null,
        K.tight(K.link('DOSSIER', () => Shell.dossier(kind === 'fleet' ? id : s.planet_id))),
        away && minedOut(s) ? K.kv('MOVE FLEET HERE', 'NO · MINED OUT', 'hint') : away ? K.tight(K.disable(K.link('MOVE FLEET HERE', () => moveFleet(st.me, s.planet_id)), st.moving)) : null,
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

    /* ── The map window: the same pieces under its own title strip ─────── */
    /* The one truthful state of the place. */
    function placeState(s) {
      if (minedOut(s)) return ['MINED OUT', 'warning'];
      if (ACTIVE.has(s.raid_status)) return ['RAID LIVE', 'destructive'];
      if (s.owner_defenses_secure === false) return ['SHIELD DOWN', 'warning'];
      return ['QUIET', 'default'];
    }
    /* A side as a card that opens its dossier. */
    function card(pid, pfp, charge, list, sub, t) {
      const r = who(pid === st.me ? 'YOU' : nameOf(pid), pfp, charge, standing(list), sub, t);
      r.classList.add('mw-card'); r.tabIndex = 0; r.setAttribute('role', 'button'); r.dataset.player = pid;
      r.setAttribute('aria-label', K.up(nameOf(pid)) + ' ' + pid + ', ' + sub + ', dossier');
      const open = () => Shell.dossier(pid);
      r.addEventListener('click', open);
      r.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
      return r;
    }
    function paintSolo() {
      const keep = [left.scrollTop, right.scrollTop], s = st.snap;
      const view = { kind, id, snap: s, me: st.me, reading: st.reading, error: st.err, reason: s ? '' : st.reason, sel: null, right: null, raid: false,
        log: st.log, logOpen: st.tab === 'log', names: st.names, mine, nameOf };
      const out = () => { lastView = view; solo.painted(view); };
      const again = () => { st.reading = true; paint(); read(); };
      logHost.replaceChildren(); right.replaceChildren();
      if (st.reading) { left.replaceChildren(K.loading('READING THE ' + K.up(kind))); return out(); }
      if (st.err) { left.replaceChildren(K.failed(st.err, again, true)); return out(); }
      if (!s) { left.replaceChildren(); K.add(left, [K.empty(K.up(st.reason).slice(0, 80)), notices(null), K.btn('READ AGAIN', 'secondary', again)]); return out(); }
      const context = contextOf(s), raid = ACTIVE.has(s.raid_status), shield = minedOut(s) ? ['MINED OUT', 'warning'] : shieldOf(s);
      const planetary = s.structs.filter(u => u.category === 'planet').sort(byPlace), alive = planetary.filter(u => !u.destroyed);
      const fleetOf = pid => s.structs.filter(u => u.category === 'fleet' && u.owner === pid).sort((a, b) => (b.is_command ? 1 : 0) - (a.is_command ? 1 : 0) || byPlace(a, b));
      const shipRow = u => unit(u, K.L(u.destroyed ? 'LOST' : health(u), u.destroyed || hurt(u) ? 'destructive' : null));
      const stateRow = u => { const x = stateOf(u); return unit(u, K.B(x[0], x[1])); };
      const sel = st.sel && s.structs.find(u => u.id === st.sel);
      const home = s.structs.filter(u => u.owner === s.owner), homeFleet = s.owner ? fleetOf(s.owner) : [];
      /* The fleets of everyone else standing here: a raider's, or one of yours on someone else's planet. */
      const visitors = [...new Set(s.structs.filter(u => u.category === 'fleet' && u.owner !== s.owner).map(u => u.owner))];
      const p = raid ? proofOf(s, st.height) : null, theirs = raid && !mine(s.raider_id), onUs = theirs && mine(s.owner);
      const clock = p ? [onUs ? 'RESPOND WITHIN' : theirs ? 'TIME LEFT' : 'READY IN', span(p.seconds), theirs ? 'destructive' : null] : null;
      const L = [notices(s),
        s.owner ? card(s.owner, s.owner_pfp, s.owner_charge, home, mine(s.owner) ? 'YOURS' : 'OWNER', mine(s.owner) ? 'primary' : null) : null,
        K.sec('PLANET', K.kv(minedOut(s) ? 'STATE' : 'SHIELD', shield[0], shield[1]), K.kv(raid && !mine(s.raider_id) ? 'ORE AT RISK' : 'ORE', K.num(s.stored_ore)),
          clock ? K.kv(clock[0], clock[1], clock[2]) : null,
          onUs ? K.tight(K.link('DEFEND', '#armada/orders/defend'), K.sp(), K.link('RALLY THE GUILD', '#guild/command/rally')) : null),
        summarySec(s, 'STRUCTS', true),
        raid ? null : lastRaid(s),
        K.sec('PLANET STRUCTS · ' + planetary.length, planetary.length ? planetary.map(context === 'own' ? stateRow : shipRow) : K.empty(context === 'own' ? 'NO STRUCTS YET' : 'NO STRUCTS SEEN')),
        homeFleet.length ? K.sec((mine(s.owner) ? 'YOUR FLEET · ' : 'OWNER\u2019S FLEET · ') + fleetCount(homeFleet), homeFleet.map(shipRow)) : null,
        visitors.map(pid => { const ships = fleetOf(pid); return K.sec((mine(pid) ? 'YOUR FLEET · ' : pid === s.raider_id ? 'RAIDING FLEET · ' : 'FLEET OF ' + K.up(nameOf(pid)) + ' · ') + fleetCount(ships), ships.map(shipRow)); }),
        doors(s, true)];
      const R = [];
      if (sel) R.push(structSec(s, sel));
      else if (raid) R.push(raidSec(s, context === 'own' ? 'RAID ON YOU' : context === 'fleet' ? 'RAID PROOF' : 'RAID'),
        K.sec('SIDES', s.owner ? who(nameOf(s.owner), s.owner_pfp, s.owner_charge, standing(home), 'DEFENDING', 'primary') : null,
          s.raider_id ? who(mine(s.raider_id) && s.raider_id === st.me ? 'YOU' : nameOf(s.raider_id), s.raider_pfp, s.raider_charge, standing(fleetOf(s.raider_id)), 'RAIDING', 'destructive') : null));
      if (st.tab === 'log') K.add(logHost, [logView()]);
      left.replaceChildren(); K.add(left, L);
      K.add(right, R);
      left.scrollTop = keep[0]; right.scrollTop = keep[1];
      Object.assign(view, { context, raid, sel: sel ? sel.id : null, right: sel ? 'struct' : raid ? 'raid' : null, state: placeState(s), minedOut: minedOut(s),
        owner: s.owner || '', ownerName: s.owner ? nameOf(s.owner) : '', clock,
        /* The left panel in one line, for a window too narrow to hold it. */
        line: [[minedOut(s) ? 'STATE' : 'SHIELD', shield[0], shield[1]], ['ORE', K.num(s.stored_ore)], s.owner_energy ? ['POWER', K.wattsPair(s.owner_energy), s.owner_overloaded ? 'warning' : null] : null,
          ['STRUCTS', alive.length + ' OF ' + planetary.length], ['FLEETS', String(Array.isArray(s.fleets) ? s.fleets.length : 0)], clock].filter(Boolean) });
      out();
    }

    /* ── Painting ──────────────────────────────────────────────────────── */
    function paint() {
      if (dead) return;
      if (solo) return paintSolo();
      const keep = [left.scrollTop, right.scrollTop], s = st.snap;
      if (st.reading) { left.replaceChildren(wayBack(), K.row(K.ibox(kind === 'fleet' ? 'fleet-tile' : 'planet'), titled(kind === 'planet' ? placeHead(id) : K.up(kind) + ' ' + id)), K.loading('READING THE ' + K.up(kind))); right.replaceChildren(); return; }
      if (st.err) { left.replaceChildren(wayBack(), K.failed(st.err, () => { st.reading = true; paint(); read(); }, true)); right.replaceChildren(); return; }
      if (!s) {
        left.replaceChildren(); K.add(left, [wayBack(), K.row(K.ibox(kind === 'fleet' ? 'fleet-tile' : 'planet'), titled(kind === 'planet' ? placeHead(id) : K.up(kind) + ' ' + id)), K.empty(K.up(st.reason).slice(0, 80)), notices(null),
          K.btn('READ AGAIN', 'secondary', () => { st.reading = true; paint(); read(); })]);
        right.replaceChildren();
        return;
      }
      /* A mined-out planet is not VULNERABLE: it holds nothing, and it says so where the shield would be. */
      const context = contextOf(s), raid = ACTIVE.has(s.raid_status), shield = minedOut(s) ? ['MINED OUT', 'warning'] : shieldOf(s);
      const shieldKv = () => K.kv(minedOut(s) ? 'STATE' : 'SHIELD', shield[0], shield[1]);
      const shipRow = u => unit(u, K.L(u.destroyed ? 'LOST' : health(u), u.destroyed || hurt(u) ? 'destructive' : null));
      const planetary = s.structs.filter(u => u.category === 'planet').sort(byPlace);
      const fleetOf = pid => s.structs.filter(u => u.category === 'fleet' && u.owner === pid).sort(byPlace);
      const sel = st.sel && s.structs.find(u => u.id === st.sel);
      const L = [], R = [];

      const homeFleet = fleetOf(s.owner).sort((a, b) => (b.is_command ? 1 : 0) - (a.is_command ? 1 : 0) || byPlace(a, b));
      if (context === 'own') {
        const open = Object.values(s.open_planet_slots || {}).reduce((n, list) => n + (Array.isArray(list) ? list.length : 0), 0);
        const stats = K.sec('PLANET', shieldKv(), K.kv('ORE', K.num(s.stored_ore)),
          s.open_planet_slots ? K.kv('OPEN SLOTS', String(open)) : null);
        L.push(head(s, raid, 'YOURS' + (mine(s.owner) && s.owner !== st.me ? ' · ' + K.up(nameOf(s.owner)) : ''), 'primary'), notices(s),
          raid ? raidSec(s, 'RAID ON YOU') : lastRaid(s), stats,
          K.sec('PLANET STRUCTS · ' + planetary.length, planetary.length ? planetary.map(u => { const x = stateOf(u); return unit(u, K.B(x[0], x[1])); }) : K.empty('NO STRUCTS YET')),
          /* The owner's own fleet while it is home: every ship, the Command Ship first, each one selectable. */
          homeFleet.length ? K.sec('YOUR FLEET · ' + fleetCount(homeFleet), homeFleet.map(shipRow)) : K.sec('YOUR FLEET', K.empty(st.where && st.where.at && st.where.at !== s.planet_id ? 'AWAY · AT ' + K.up(pt(st.where.at)) : 'NOT HERE')),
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
          K.sec('PLANET', shieldKv(), K.kv('ORE', K.num(s.stored_ore)),
            K.kv('CMD SHIP', command ? (command.destroyed ? 'DESTROYED' : (command.health == null ? '—' : command.health) + ' OF ' + (command.max_health || '—')) : 'AWAY', 'primary')),
          raid ? raidSec(s, 'RAID PROOF') : null,
          target ? structSec(s, target) : null,
          status, K.sp(), K.row(recallBtn, K.sp(), K.btn('CLUSTER', 'secondary', '#cluster/cluster')));
        R.push(tabs('FLEET'));
        if (st.tab === 'log') R.push(logView());
        else R.push(who(pid === st.me ? 'YOU' : nameOf(pid), pid === s.raider_id ? s.raider_pfp : null, pid === s.raider_id ? s.raider_charge : null, standing(ours), 'IN THE FLEET', 'primary'),
          sel && mine(sel.owner) ? structSec(s, sel) : null,
          K.sec('YOUR FLEET · ' + (ours.length ? fleetCount(ours) : '0'), ours.length ? ours.map(shipRow) : K.empty('NO STRUCTS HERE')),
          /* The fleet's next place: a planet id, then the ticket. A raid is left by RECALL, not by a move. */
          pid && !raiding ? K.sec('MOVE FLEET', K.row(K.entry('Destination planet', '2-…', st.dest, v => { st.dest = v.trim(); }), K.disable(K.btn('MOVE', 'secondary', () => moveFleet(pid, st.dest)), st.moving)),
            st.moving ? K.loading('READING THE FLEET') : st.moveErr ? K.failed(st.moveErr, null, true) : null) : null,
          K.sp(), K.tight(K.link('MESSAGES', room), K.sp(), K.link('DOSSIER', () => Shell.dossier(kind === 'fleet' ? id : s.planet_id))));
      } else {
        const raiders = s.raider_id ? fleetOf(s.raider_id) : [], home = s.structs.filter(u => u.owner === s.owner);
        const badges = K.tight(K.B(raid ? 'WATCHING' : 'VISITING'), minedOut(s) ? K.B('MINED OUT', 'warning') : null, K.sp(), raid ? K.B('LIVE', 'destructive') : null);
        L.push(head(s, raid, K.up(nameOf(s.owner)) + ' ' + (s.owner || '')), badges, notices(s),
          K.sec('PLANET', shieldKv(), K.kv(raid ? 'ORE AT RISK' : 'ORE', K.num(s.stored_ore)), K.kv('PLANET STRUCTS', String(planetary.filter(u => !u.destroyed).length))),
          raid ? raidSec(s, 'RAID') : lastRaid(s),
          K.sec('SIDES', who(nameOf(s.owner), s.owner_pfp, s.owner_charge, standing(home), 'DEFENDING', 'primary'),
            s.raider_id ? who(nameOf(s.raider_id), s.raider_pfp, s.raider_charge, standing(raiders), 'RAIDING', 'destructive') : null),
          K.sp());
        R.push(tabs(sel ? 'STRUCT' : 'PLANET'));
        if (st.tab === 'log') R.push(logView());
        else R.push(sel ? structSec(s, sel) : summarySec(s),
          K.sec('PLANET STRUCTS · ' + planetary.length, planetary.length ? planetary.map(shipRow) : K.empty('NO STRUCTS SEEN')),
          homeFleet.length ? K.sec('OWNER\u2019S FLEET · ' + fleetCount(homeFleet), homeFleet.map(shipRow)) : null,
          raiders.length ? K.sec('RAIDING FLEET · ' + fleetCount(raiders), raiders.map(shipRow)) : null,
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
      /* Where your own fleet is, so the map can offer to bring it here. Optional. (The map window moves no fleet.) */
      if (S.fleetPosition && !solo) Promise.resolve().then(() => S.fleetPosition(st.me)).then(w => { if (!dead && w && w.fleet_id) { st.where = w; paint(); } }).catch(() => {});
    }).catch(() => {});
    read().then(readRaids);
    return { frame, select, read, view: () => lastView, log(open) { setTab(open ? 'log' : 'main'); } };
  }

  /* The same screen for the map window: ConsoleMap.mount({host, rest: [id], S, K, alive, cleanup}, solo). */
  window.ConsoleMap = { mount: (ctx, solo) => render(ctx, solo || {}), page: WINDOW_PAGE };
  Shell.register('map', { title: 'Map', about: 'A planet or a fleet on the map', subs: [], render: ctx => { render(ctx); } });
  /* Every door to a planet or fleet lands here; the pop-out is on the map. */
  Shell.map = target => Shell.go('#map/' + encodeURIComponent(String(target)));
})();
