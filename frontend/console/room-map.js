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
    const total = blocksNeeded(s.planetary_shield), age = Math.max(height - s.block_start_raid, 0);
    return { pct: Math.min(100, Math.round(age / total * 100)), seconds: Math.max(total - age, 0) * 6 };
  }
  function span(seconds) {
    if (seconds >= 3600) return Math.floor(seconds / 3600) + 'H ' + Math.floor(seconds % 3600 / 60) + 'M';
    return K.clock(seconds);
  }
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
      } catch (e) { if (dead || st.logFor !== planet) return; st.logErr = e; }
      paint();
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
      const s = st.snap;
      if (!pid) return '—';
      if (pid === s.owner && s.owner_name) return s.owner_name;
      if (pid === s.raider_id && s.raider_name) return s.raider_name;
      return (s.local_owners && s.local_owners[pid]) || pid;
    }
    function contextOf(s) {
      const raid = ACTIVE.has(s.raid_status);
      if (!mine(s.owner) && ((raid && mine(s.raider_id)) || s.structs.some(u => u.category === 'fleet' && u.owner !== s.owner && mine(u.owner)))) return 'fleet';
      if (mine(s.owner)) return 'own';
      return raid ? 'watch' : 'planet';
    }
    /* A row is narrow: the game's own short class name where it is known. */
    function short(u) {
      const type = (st.snap.struct_types || {})[String(u.type_id)];
      return K.up((type && type.class_abbreviation) || u.type_name || u.id);
    }
    function unit(u, right) {
      const name = K.el('span', 'sui-text-label el', short(u));
      name.title = (u.type_name || '') + ' ' + u.id;
      const r = K.tight(K.sic(AMBITS.includes(u.ambit) ? u.ambit : 'space'), name, K.sp(), right);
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
    function raidSec(s, title) {
      const p = proofOf(s, st.height), theirs = !mine(s.raider_id);
      const sec = K.sec(title, K.kv('BY', K.up(nameOf(s.raider_id)), theirs ? 'destructive' : 'primary'), K.kv('STATE', words(s.raid_status)),
        p ? [K.kv('PROOF', p.pct + '%'), K.bar(p.pct, theirs ? 'accent-destructive' : null), K.kv(theirs ? 'TIME LEFT' : 'READY IN', span(p.seconds), theirs ? 'destructive' : null)] : null);
      if (theirs) sec.classList.add('sx-bad');
      return sec;
    }
    function structSec(s, u) {
      const type = (s.struct_types || {})[String(u.type_id)], state = stateOf(u);
      const guards = s.structs.filter(x => x.protects === u.id && !x.destroyed), ward = u.protects && s.structs.find(x => x.id === u.protects);
      const reach = type ? AMBITS.filter(a => ((type.primary_weapon_ambits | type.secondary_weapon_ambits) & AMBIT_BITS[a]) !== 0) : [];
      return K.sec(K.up(u.type_name || 'STRUCT') + ' ' + u.id,
        K.kv('HEALTH', u.destroyed ? 'DESTROYED' : (u.health == null ? '—' : u.health) + ' OF ' + (u.max_health || '—'), u.destroyed || hurt(u) ? 'destructive' : null),
        K.kv('STATE', state[0], state[1] === 'default' || state[1] === 'solid' ? 'primary' : state[1]),
        mine(u.owner) ? null : K.kv('OWNER', K.up(nameOf(u.owner))),
        K.kv('AMBIT', K.up(u.ambit)),
        reach.length ? K.kv('REACHES', reach.map(K.up).join(' · ')) : null,
        type && u.category === 'planet' && type.build_draw > 0 ? K.kv('DRAWS', K.add(K.L(''), [K.watts(type.build_draw * 1000)])) : null,
        type ? K.kv('WILL COUNTER', type.counter_attack > 0 ? 'YES' : 'NO', type.counter_attack > 0 ? 'warning' : null) : null,
        K.kv(mine(u.owner) ? 'DEFENDED BY' : 'BLOCKED BY', guards.length ? guards.map(short).join(' · ') : 'NO ONE'),
        ward ? K.kv('DEFENDS', short(ward)) : null,
        K.tight(K.link('DOSSIER', () => Shell.dossier(u.id))));
    }
    function logView() {
      if (st.logErr) return K.failed(st.logErr, readLog);
      if (!st.log) return K.loading('READING THE LOG');
      if (!st.log.length) return K.empty('NO ACTIVITY YET');
      const out = []; let day = '';
      for (const r of st.log.slice(0, 60)) {
        if (r.date && r.date !== day) { day = r.date; out.push(K.L(K.up(day), 'hint')); }
        out.push(K.T((r.time ? r.time + ' · ' : '') + (r.detail || words(r.category)), r.kind === 'combat' && r.target && mine(r.target) ? 'warning' : null));
      }
      if (st.logPartial) out.push(K.L('OLDER ROWS UNAVAILABLE', 'hint'));
      return out;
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
        L.push(head(s, raid, 'YOURS' + (mine(s.owner) && s.owner !== st.me ? ' · ' + K.up(nameOf(s.owner)) : ''), 'primary'), notices(s), stats,
          raid ? raidSec(s, 'RAID') : null,
          K.sec('STRUCTS · ' + planetary.length, planetary.length ? planetary.map(u => { const x = stateOf(u); return unit(u, K.B(x[0], x[1])); }) : K.empty('NO STRUCTS YET')),
          K.sp());
        R.push(tabs('STRUCT'));
        if (st.tab === 'log') R.push(logView());
        else R.push(sel ? structSec(s, sel) : K.empty('SELECT A STRUCT'),
          K.sec('THIS PLANET', K.tight(K.link('ITS ROOM', room)), K.tight(K.link('POWER', '#energy')), K.tight(K.link('DOSSIER', () => Shell.dossier(s.planet_id)))));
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
          K.sp(), K.tight(K.link('ITS ROOM', room)));
      } else {
        const raiders = s.raider_id ? fleetOf(s.raider_id) : [], home = s.structs.filter(u => u.owner === s.owner);
        const badges = K.tight(K.B(raid ? 'WATCHING' : 'VISITING'), K.sp(), raid ? K.B('LIVE', 'destructive') : null);
        L.push(head(s, raid, K.up(nameOf(s.owner)) + ' ' + (s.owner || '')), badges, notices(s),
          K.sec('PLANET', K.kv('SHIELD', shield[0], shield[1]), K.kv(raid ? 'ORE AT RISK' : 'ORE', K.num(s.stored_ore)), K.kv('STRUCTS', String(planetary.filter(u => !u.destroyed).length))),
          raid || s.raid_status ? raidSec(s, 'RAID') : null,
          K.sec('SIDES', who(nameOf(s.owner), s.owner_pfp, s.owner_charge, standing(home), 'DEFENDING', 'primary'),
            s.raider_id ? who(nameOf(s.raider_id), s.raider_pfp, s.raider_charge, standing(raiders), 'RAIDING', 'destructive') : null),
          K.sp(), K.tight(K.link('ITS ROOM', room), K.sp(), K.link('DOSSIER', () => Shell.dossier(s.planet_id))));
        R.push(tabs('STRUCT'));
        if (st.tab === 'log') R.push(logView());
        else R.push(sel ? structSec(s, sel) : K.empty('SELECT A STRUCT'),
          K.sec('ON THE PLANET · ' + planetary.length, planetary.length ? planetary.map(u => unit(u, K.L(u.destroyed ? 'LOST' : health(u), u.destroyed || hurt(u) ? 'destructive' : null))) : K.empty('NO STRUCTS SEEN')),
          raiders.length ? K.sec('RAIDING FLEET · ' + raiders.length, raiders.map(u => unit(u, K.L(u.destroyed ? 'LOST' : health(u), u.destroyed || hurt(u) ? 'destructive' : null)))) : null);
      }
      left.replaceChildren(); K.add(left, L);
      right.replaceChildren(); K.add(right, R);
      left.scrollTop = keep[0]; right.scrollTop = keep[1];
    }

    paint();
    S.accountContext().then(a => { if (!dead && a && a.player_id) { st.me = a.player_id; if (st.snap) paint(); } }).catch(() => {});
    read();
  }

  Shell.register('map', { title: 'Map', about: 'A planet or a fleet on the map', subs: [], render });
  /* Every door to a planet or fleet lands here; the pop-out is on the map. */
  Shell.map = target => Shell.go('#map/' + encodeURIComponent(String(target)));
})();
