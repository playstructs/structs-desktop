/* Battle Simulator: setup → deploy → battle ⇄ paused → debrief.
 *
 * ONE window: the game's real map in the middle at full height (raidview.html
 * in a frame, served by simulator-host.js over bridge.js — the same board,
 * Action Bar, animations and battle log a live raid uses), and a SUI panel on
 * each side drawn with the desktop kit (console/kit.js) that carries what the
 * step needs. The map runs `embed=1&hud=0`: its corner HUD stands down and it
 * tells this page what is selected (`rv-select`). Popped out, the panels
 * stand down instead and the map takes the window with its own HUD and rails.
 *
 *   setup    the map shows both fleets as configured and is where a slot is
 *            picked; left = encounter, round, matchup; right = the slot.
 *   battle   simulator-chain.js (structsd's combat, block by block) behind
 *            the host; left = you, right = the opponent and the log.
 *   debrief  the final map dimmed under the verdict; tallies and next moves.
 *
 * The battle's rules are simulator-chain.js; the people around a battle are
 * simulator-social.js; a planet's raid runs are simulator-raid.js.
 */
(function () {
  'use strict';
  const K = window.Kit;
  const Chain = window.SimulatorChain, Ai = window.SimulatorAi, Host = window.SimulatorHost, Setup = window.SimulatorSetup;
  const SimCode = window.StructsSimCode;
  const $ = id => document.getElementById(id);
  const AMBITS = Chain.AMBITS;
  const TYPES = Setup.types, COMMAND_ID = Setup.commandId;
  const YOU = { id: '1-1', fleetId: '9-1', name: 'You', pfp: '{"background":3,"arms":12,"body":21,"neck":4,"head":33}' };
  const CPU = { id: '1-2', fleetId: '9-2', fleetName: 'Computer', pfp: '{"background":5,"arms":7,"body":40,"neck":8,"head":61}' };
  const SIDES = ['player', 'computer'];
  const LEVELS = ['easy', 'difficult', 'hard'];
  const PRESETS = [
    { id: 'easy', name: 'Easy', enemy: '4 STRUCTS' }, { id: 'difficult', name: 'Difficult', enemy: '8 STRUCTS' },
    { id: 'hard', name: 'Hard', enemy: '12 STRUCTS' }, { id: 'random', name: 'Random', enemy: '6 TO 16' },
  ];
  const BLOCK_TIMES = [{ ms: 2000, name: '2 S' }, { ms: 6000, name: '6 S' }];
  const MAX_CHARGE = 30, COUNTDOWN = 3, DEBRIEF_DELAY_MS = 2500, LOG_SHOWN = 12;
  const STEPS = ['setup', 'battle', 'debrief'];
  const PAGE = 'raidview.html';
  const DRAFT_KEY = 'structs.console.simulator.draft.v1';   // one saved setup, on this device

  const { clone, layout, validate, reside, swapped, swappedConfig, fits, unitId } = Setup;
  const settings = { preset: 'difficult', difficulty: 'difficult', blockMs: Host.BLOCK_MS, charge: { player: 9, computer: 9 } };
  let seed = 'spearpoint';
  let draft = [], selection = null, picking = null;
  let board = null, boardIds = {};            // setup: the host that serves the draft, and chain id → unit id
  let host = null, initial = null, startHeight = 0, deploying = false, countdown = 0;
  // The running battle's block time: its config's, or a live match's own (a
  // match runs at 4 s, which a battle link cannot hold).
  let runMs = Host.BLOCK_MS;
  let screen = 'setup', popped = false, raid = null;
  const tabs = { setup: 'slot', battle: 'log', debrief: 'result' };
  let fullLog = false, battleSel = null, armed = null, lastShot = {};
  let endAsk = null, autoPaused = false, debriefShown = false, debriefPosted = false, stepTo = null;
  let toastTimer, clockTimer, countdownTimer, debriefTimer, frameSeq = 0;
  let social = null;

  const cap = s => String(s).charAt(0).toUpperCase() + String(s).slice(1);
  const up = K.up;
  const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');
  const format = ms => { const s = Math.floor(ms / 1000); return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };
  const typeName = id => { const n = TYPES[id] ? TYPES[id].type : 'Struct'; return n === 'Command Ship' ? 'CMD SHIP' : up(n); };
  const blockName = ms => { const b = BLOCK_TIMES.find(x => x.ms === ms); return b ? b.name : (ms / 1000) + ' S'; };

  /* ── The window ─────────────────────────────────────────────────────────── */

  function panel(id, label) {
    const p = K.el('div', 'sui-panel sui-theme-player');
    p.id = id; p.setAttribute('aria-label', label);
    const chunk = K.el('div', 'sui-panel-chunk sui-mod-grow sui-mod-shrink');
    const top = K.el('div', 'sui-screen sui-screen-full-width'), nav = K.el('div', 'sui-screen-nav');
    const items = K.el('div', 'sui-screen-nav-items'), right = K.el('div', 'sui-screen-nav-right');
    nav.append(items, right); top.append(nav);
    const mid = K.el('div', 'sui-screen sui-screen-full-width');
    mid.style.flexGrow = '1'; mid.style.minHeight = '0';
    const body = K.el('div', 'sui-page-body-screen sx-body'), fit = K.el('div', 'sx-fit');
    body.append(fit); mid.append(body); chunk.append(top, mid);
    p.append(K.el('div', 'sui-panel-edge-left'), chunk, K.el('div', 'sui-panel-edge-right'));
    return { panel: p, items, right, fit };
  }
  const root = $('sx-root');
  const left = panel('sim-left', 'Battle'), right = panel('sim-right', 'Selection');
  const mid = K.el('div'); mid.id = 'sim-mid';
  const frame = K.el('iframe'); frame.id = 'board'; frame.title = 'Battle map'; frame.src = 'about:blank';
  const dim = K.el('div'); dim.id = 'sim-dim'; dim.hidden = true;
  const over = K.el('div'); over.id = 'sim-over';
  const pop = K.el('a', 'bx'); pop.id = 'sim-pop'; pop.href = '#'; pop.setAttribute('role', 'button');
  pop.setAttribute('aria-label', 'Pop the map out'); pop.append(K.ic('link-out'));
  const popbar = K.el('div'); popbar.id = 'sim-popbar';
  mid.append(frame, dim, over, pop, popbar);
  const shell = K.el('div'); shell.id = 'sim-frame';
  shell.append(left.panel, mid, right.panel);
  const toast = K.el('div'); toast.id = 'message'; toast.setAttribute('role', 'status'); toast.setAttribute('aria-live', 'polite');
  root.append(shell, toast);
  // The right panel: what changes with the map, then what must not be rebuilt
  // under a hand (the launch keys, a half-typed line).
  const rightTop = K.stack(), rightFoot = K.stack(), leftTop = K.stack(), leftFoot = K.stack();
  rightTop.id = 'sim-right-top'; rightFoot.id = 'sim-right-foot'; leftTop.id = 'sim-left-top'; leftFoot.id = 'sim-left-foot';
  right.fit.append(rightTop, rightFoot);
  left.fit.append(leftTop, leftFoot);
  /* The left panel is given as one list: what follows its last spacer is the
   * foot, which stays in view while the rest scrolls. */
  function layLeft(nodes) {
    const flat = [nodes].flat(Infinity).filter(n => n != null && n !== false);
    let cut = -1;
    flat.forEach((n, i) => { if (n.classList && n.classList.contains('sp')) cut = i; });
    K.put(leftTop, cut < 0 ? flat : flat.slice(0, cut));
    K.put(leftFoot, cut < 0 ? [] : flat.slice(cut + 1));
  }
  function paintLeft(key, build) {
    if (left.fit._key === key) return;
    left.fit._key = key;
    layLeft(build());
  }

  function message(text) {
    K.put(toast, K.alert(up(text), 'default', 'info'));
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.replaceChildren(), 4500);
  }
  function portrait(attrs, size) {
    const p = K.pp(null, size);
    try {
      if (attrs && window.StructsPfp) { p.replaceChildren(); p.classList.remove('sx-icon'); window.StructsPfp.fillPortrait(p, typeof attrs === 'string' ? attrs : JSON.stringify(attrs)); }
    } catch (e) { p.replaceChildren(); }
    if (!p.childElementCount) { p.classList.add('sx-icon'); p.append(K.ic('member')); }
    return p;
  }
  /* A panel body is rebuilt only when what it shows changed: a block lands
   * every two seconds and a rebuild under the pointer would swallow a click. */
  function paint(node, key, build) {
    if (node._key === key) return;
    node._key = key;
    K.put(node, build());
  }
  const repaint = node => { node._key = null; };

  /* One dialog at a time, centred over the window: Share, Post to…, Play
   * live. `build(fit, close)` fills it; Escape and the scrim close it. */
  let dialog = null;
  function openDialog(title, build, onClose) {
    if (dialog) dialog.close();
    const p = panel('sim-dialog', title), scrim = K.el('div');
    scrim.id = 'sim-scrim';
    p.panel.setAttribute('role', 'dialog'); p.panel.setAttribute('aria-modal', 'true');
    p.items.append(K.el('span', 'sui-screen-nav-item sui-mod-active', up(title)));
    const x = K.el('a', 'sui-screen-nav-close'); x.href = '#'; x.setAttribute('role', 'button'); x.setAttribute('aria-label', 'Close'); x.append(K.ic('close', 'md'));
    p.right.append(x);
    const before = document.activeElement;
    const me = {
      fit: p.fit,
      close() {
        if (dialog !== me) return;
        dialog = null;
        p.panel.remove(); scrim.remove();
        if (onClose) onClose();
        if (before && before.focus && document.contains(before)) before.focus();
      },
    };
    x.addEventListener('click', e => { e.preventDefault(); me.close(); });
    scrim.addEventListener('click', () => me.close());
    dialog = me;
    root.append(scrim, p.panel);
    build(p.fit, me.close);
    const first = p.fit.querySelector('input:not([readonly])');
    if (first) first.focus();
    return me;
  }

  /* ── Reading a fleet ───────────────────────────────────────────────────── */

  function weapons(t) {
    return ['primaryWeapon', 'secondaryWeapon'].filter(ws => { const w = Chain.weaponField(t, ws, ''); return w && w !== 'noActiveWeaponry'; });
  }
  const reachFrom = (t, ws, from) => AMBITS.filter(to => Chain.canTargetAmbit(t, ws, from, to));
  function typeReach(t, from) {
    const out = {};
    weapons(t).forEach(ws => reachFrom(t, ws, from).forEach(a => { out[a] = true; }));
    return AMBITS.filter(a => out[a]);
  }
  function reachOf(side, units) {
    const out = {};
    units.forEach(u => { if (u.side === side) typeReach(TYPES[u.type], u.ambit).forEach(a => { out[a] = true; }); });
    return AMBITS.filter(a => out[a]);
  }
  const sics = list => list.map(a => K.sic(a));
  const close = row => { row.classList.add('sim-close'); return row; };
  /* A name gives way (…) before its row runs out. */
  const named = (text, tone) => { const n = K.L(text, tone); n.classList.add('el'); n.title = text; return n; };
  const readiness = units => Setup.readiness(units, settings.charge.player);
  const sideOf = s => draft.filter(u => u.side === s);

  /* ── The map ───────────────────────────────────────────────────────────── */

  const frameWin = () => frame.contentWindow;
  function mapUrl(planet, sim) {
    return PAGE + '?planet=' + encodeURIComponent(planet) + '&label=sim' + (sim ? '&sim=1' : '') + (popped ? '' : '&embed=1&hud=0') + '&r=' + (++frameSeq);
  }
  function loadMap() {
    if (screen === 'raid') { frame.src = raid && raid.planet ? mapUrl(raid.planet, false) : 'about:blank'; return; }
    const chain = host ? host.chain : board ? board.chain : null;
    frame.src = chain ? mapUrl(chain.planetId || '2-1', true) : 'about:blank';
  }
  /* The setup board: the draft as a chain nobody has started, served to the
   * Map Viewer by a host of its own. Nothing on it can be acted on — the
   * roster it answers holds no key — so the map selects and the panels edit. */
  function serveDraft() {
    if (host || screen !== 'setup') return;
    let chain;
    const cfg = currentConfig();
    try { chain = Setup.chainFrom(cfg, YOU, CPU); } catch (e) { return; }
    const fresh = !board;
    if (board) board.destroy();
    boardIds = {};
    Object.keys(cfg.chainIds || {}).forEach(id => { boardIds[cfg.chainIds[id]] = id; });
    board = new Host({ chain, you: YOU, cpu: cpuFace(null, cfg), label: 'sim', frame: frameWin, comms: commsInvoke });
    const answer = board.invoke.bind(board);
    board.invoke = (cmd, args) => {
      if (cmd === 'mcp_roster') return { rows: [] };
      if (cmd === 'mcp_struct_act') throw new Error('Error: the battle has not started');
      return answer(cmd, args);
    };
    if (fresh) loadMap();
    else board.emit('raid-snapshot', { generation: board.generation, snapshot: board.snapshot() });
  }
  function dropBoard() { if (board) { board.destroy(); board = null; } }
  function cpuFace(live, cfg) {
    if (live) return { id: CPU.id, name: live.guest.name, pfp: live.guest.pfp, label: live.guest.name + '’s fleet' };
    const them = social && social.opponentName();
    return them ? { id: CPU.id, name: them, pfp: null, label: them + '’s fleet' }
      : { id: CPU.id, name: CPU.fleetName + ' · ' + cfg.difficulty, pfp: CPU.pfp };
  }
  /* A planet as it was read, for raid mode: the real map of it, still. */
  function serveSnapshot(snapshot) {
    const h = {
      label: 'sim',
      post(msg) {
        const w = frameWin(), origin = String(location.origin || '');
        if (w) try { w.postMessage(msg, origin && origin !== 'null' ? origin : '*'); } catch (e) { /* frame gone */ }
      },
      invoke(cmd, args) {
        if (cmd === 'events_listening') return null;
        if (cmd === 'mcp_raid_state') return { generation: 1, snapshot, catalog: [] };
        if (cmd === 'mcp_roster') return { rows: [] };
        if (cmd === 'mcp_raid_log') return { rows: [], players: {} };
        if (/^sound_(config_get|bytes|trace)$/.test(cmd)) {
          const T = window.__TAURI__;
          if (!T || !T.core) throw new Error('no sound runtime');
          return T.core.invoke(cmd, args);
        }
        throw new Error(cmd + ' is not part of the simulator');
      },
      onMessage(ev) {
        const m = ev.data;
        if (!m || m.structs !== 'bridge' || m.kind !== 'invoke' || !frameWin() || ev.source !== frameWin()) return;
        Promise.resolve().then(() => h.invoke(m.cmd, m.args || {})).then(
          value => h.post({ structs: 'bridge', kind: 'result', id: m.id, ok: true, value: value === undefined ? null : value }),
          e => h.post({ structs: 'bridge', kind: 'result', id: m.id, ok: false, error: String((e && e.message) || e) }));
      },
      destroy() { window.removeEventListener('message', h.onMessage); },
    };
    window.addEventListener('message', h.onMessage);
    return h;
  }

  /* What the map says is selected. Only the frame this page made is heard. */
  window.addEventListener('message', ev => {
    if (!frameWin() || ev.source !== frameWin()) return;
    const m = ev.data;
    if (!m || typeof m !== 'object') return;
    if (m.type === 'rv-select') onSelect(typeof m.struct === 'string' ? m.struct : null, typeof m.tile === 'string' ? m.tile : null);
    else if (m.type === 'rv-armed') { armed = m.struct ? { struct: String(m.struct), action: String(m.action || ''), weapon: String(m.weapon || '') } : null; if (screen === 'battle') renderBattle(); }
  });
  /* 'fleet|defender|land|3' · 'cmd|attacker|space' (or its 'cmdblk' twin, the
   * command column's other row) → a slot of the draft. */
  function slotOfTile(key) {
    const p = String(key || '').split('|');
    const side = p[1] === 'defender' ? 'player' : p[1] === 'attacker' ? 'computer' : null;
    if (!side || AMBITS.indexOf(p[2]) < 0) return null;
    if (p[0] === 'cmd' || p[0] === 'cmdblk') return { side, ambit: p[2], slot: 0, command: true };
    const slot = Number(p[3]);
    if (p[0] !== 'fleet' || !Number.isInteger(slot) || slot < 0 || slot > 3) return null;
    return { side, ambit: p[2], slot, command: false };
  }
  const slotOfUnit = u => ({ side: u.side, ambit: u.ambit, slot: u.slot, command: u.type === COMMAND_ID });
  function unitAt(sel) {
    if (!sel) return null;
    return draft.find(u => u.side === sel.side && u.ambit === sel.ambit && (sel.command ? u.type === COMMAND_ID : u.type !== COMMAND_ID && u.slot === sel.slot)) || null;
  }
  function onSelect(structId, tile) {
    if (screen === 'battle' || screen === 'debrief') {
      battleSel = structId;
      if (screen === 'battle') renderBattle();
      return;
    }
    if (screen !== 'setup') return;
    const u = structId ? draft.find(v => v.id === boardIds[structId]) : null;
    const sel = u ? slotOfUnit(u) : tile ? slotOfTile(tile) : null;
    if (picking) { land(sel, u); return; }
    selection = sel;
    if (sel) tabs.setup = 'slot';
    renderSetup();
  }

  /* ── Setup: editing the draft ──────────────────────────────────────────── */

  function currentConfig() {
    return { units: clone(draft), seed, difficulty: settings.difficulty, preset: settings.preset, blockMs: settings.blockMs, charge: clone(settings.charge) };
  }
  const fixed = () => !!social && social.locked();
  function changed() { serveDraft(); renderSetup(); }
  function loadLayout() { draft = layout(settings.preset, seed); selection = null; picking = null; changed(); }
  function pickPreset(id) {
    settings.preset = id;
    // Random rolls a fresh battle on every press, selected or not.
    if (id === 'random') seed = Math.random().toString(36).slice(2, 10);
    else settings.difficulty = id;
    loadLayout();
  }
  /* Put a type in the selected slot (null empties it). The slot's id does not
   * depend on the type, so anything guarding it keeps guarding it. */
  function place(typeId) {
    if (!selection || fixed()) return;
    const u = unitAt(selection);
    if (typeId == null) {
      if (!u || u.type === COMMAND_ID) return;
      draft = draft.filter(v => v !== u);
      draft.forEach(v => { if (v.protects === u.id) v.protects = null; });
    } else if (u) {
      if (u.type === COMMAND_ID) return;
      u.type = typeId;
      if (!TYPES[typeId].canDefend) u.protects = null;
    } else if (!selection.command) {
      draft.push({ id: unitId(selection.side, typeId, selection.ambit, selection.slot), side: selection.side, type: typeId, ambit: selection.ambit, slot: selection.slot, protects: null });
    }
    changed();
  }
  /* A pick waiting on the map: whom a struct defends, or where the command
   * ship goes. The next thing selected on the map answers it; anything the
   * pick cannot land on calls it off. */
  function arm(action) { const u = unitAt(selection); if (u && !fixed()) { picking = { action, id: u.id }; renderSetup(); } }
  function land(sel, target) {
    const u = draft.find(v => v.id === picking.id);
    const action = picking.action;
    picking = null;
    if (u && sel && sel.side === u.side) {
      if (action === 'defend' && target && target !== u) u.protects = target.id;
      else if (action === 'move' && fits(TYPES[u.type], sel.ambit)) { u.ambit = sel.ambit; selection = slotOfUnit(u); }
    }
    changed();
  }
  function mirror() {
    const mine = sideOf('player');
    draft = mine.concat(mine.map(u => reside(u, 'computer')));
    settings.charge.computer = settings.charge.player;
    changed();
  }
  function swap() {
    draft = swapped(draft);
    settings.charge = { player: settings.charge.computer, computer: settings.charge.player };
    selection = null; picking = null;
    changed();
  }
  /* Your own fleet as it stands, onto your side of the board: the roster's
   * first row is the player, its fleet read the way a raid reads one. */
  function loadMyFleet(link) {
    const T = window.__TAURI__;
    if (!T || !T.core) { message('Your fleet is not reachable from here'); return; }
    K.disable(link, true);
    T.core.invoke('mcp_roster', {}).then(r => {
      const rows = (r && r.rows) || [];
      const me = rows.find(x => x && x.role === 'primary') || rows[0];
      if (!me || !/^1-\d{1,9}$/.test(String(me.player_id))) throw new Error('No player to read a fleet from');
      const fleetId = /^9-\d{1,9}$/.test(String(me.fleet_id)) ? String(me.fleet_id) : '9-' + String(me.player_id).slice(2);
      return T.core.invoke('mcp_raid_state', { planetId: null, fleetId }).then(d => {
        const all = ((d && d.snapshot && d.snapshot.structs) || []).filter(s => s && s.category === 'fleet' && String(s.owner) === String(me.player_id) && !s.destroyed);
        const ids = {}, mine = [];
        all.forEach(s => {
          const type = Number(s.type_id), t = TYPES[type], ambit = String(s.ambit || '').toLowerCase();
          const slot = type === COMMAND_ID ? 0 : Number(s.slot);
          if (!t || AMBITS.indexOf(ambit) < 0 || !fits(t, ambit) || !Number.isInteger(slot) || slot < 0 || slot > 3) return;
          const id = unitId('player', type, ambit, slot);
          if (mine.some(u => u.id === id)) return;
          ids[String(s.id)] = id;
          mine.push({ id, side: 'player', type, ambit, slot, protects: null, _ward: s.protects ? String(s.protects) : null });
        });
        mine.forEach(u => { const w = u._ward && ids[u._ward]; delete u._ward; if (w && w !== u.id && TYPES[u.type].canDefend) u.protects = w; });
        const next = mine.concat(sideOf('computer'));
        validate(next);
        draft = next; selection = null; picking = null;
        changed();
        message('Fleet loaded');
      });
    }).catch(e => message(String((e && e.message) || e).replace(/^Error:\s*/, ''))).then(() => K.disable(link, false));
  }

  /* Readiness: the first thing that stops a start, else the warnings, else
   * what the battle is. A live lobby's is the two players', not the fleet's. */
  function ready() {
    const list = readiness(draft);
    const block = list.find(c => c.blocking), warns = list.filter(c => !c.blocking);
    const n = side => sideOf(side).length;
    const to = social.addressed();
    let detail;
    if (social.isChallenge() && social.locked()) {
      const v = social.view(), top = v && v.ladder && v.ladder[0];
      detail = top && top.outcome && top.outcome.time ? 'best ' + top.outcome.time : social.battleName();
    } else if (social.isLive()) detail = 'with ' + (social.opponentName() || 'Guest');
    else if (to) detail = 'for ' + to.name;
    else detail = n('player') + ' v ' + n('computer') + ' · charge ' + settings.charge.player;
    let tone = block ? 'destructive' : warns.length ? 'warning' : 'solid';
    let head = block ? 'Can’t start' : warns.length ? plural(warns.length, 'warning') : 'Ready';
    detail = block ? block.text : warns.length ? warns[0].text : detail;
    const lob = !block && social.lobby();
    if (lob) {
      const other = lob.other || social.opponentName() || 'a guest';
      tone = lob.role === 'watch' || lob.mine ? 'solid' : 'warning';
      head = lob.role === 'watch' ? 'Watching' : lob.mine && lob.theirs ? 'Starting' : lob.mine ? 'Ready' : lob.other ? 'Not ready' : 'Waiting';
      detail = lob.role === 'watch' ? social.battleName() : lob.mine && !lob.theirs ? 'waiting for ' + other
        : !lob.other ? 'for ' + other : 'with ' + other;
    }
    return { tone, head, detail, block: !!block, all: list.map(c => c.text).join('; ') };
  }

  /* ── Setup: the panels ─────────────────────────────────────────────────── */

  function matchupSec() {
    const you = sideOf('player'), them = sideOf('computer');
    const row = (icon, label, a, b) => K.tight(icon, K.L(label), K.sp(), K.L(String(a)), K.L(String(b), 'destructive'));
    return K.sec('MATCHUP · ' + you.length + ' V ' + them.length,
      AMBITS.map(a => row(K.sic(a), up(a), you.filter(u => u.ambit === a).length, them.filter(u => u.ambit === a).length)));
  }
  let matchupBox = null;
  function chargeRow(side, label, name) {
    const bat = K.el('span');
    const lit = () => K.put(bat, K.bat(K.charge(settings.charge[side])));
    lit();
    const set = (v, write) => {
      settings.charge[side] = Math.max(0, Math.min(MAX_CHARGE, Math.round(Number(v)) || 0));
      if (write) f.field.value = String(settings.charge[side]);
      lit();
      serveDraft(); renderSetupRight();
    };
    const f = K.input(name, '', String(settings.charge[side]), v => set(v, false));
    f.classList.add('sim-num');
    f.field.id = side === 'player' ? 'charge-player' : 'charge-cpu';
    f.field.inputMode = 'numeric'; f.field.maxLength = 2; f.field.autocomplete = 'off';
    f.field.addEventListener('change', () => set(f.field.value, true));
    const key = (icon, word, d) => { const a = K.link('', () => set(settings.charge[side] + d, true)); a.replaceChildren(K.ic(icon)); a.setAttribute('aria-label', word + ' ' + name.toLowerCase()); return a; };
    const row = K.tight(K.L(label, 'hint'), K.sp(), bat, key('subtract', 'Less', -1), f, key('add', 'More', 1));
    row.classList.add('sim-close'); row.firstChild.classList.add('el');
    return row;
  }
  function setupLeft() {
    const out = [];
    const locked = social.setupPanel();
    if (locked) {
      out.push(locked, K.tight(K.sp(), tag(K.link('SHARE', openShare), 'share')));
      return out;
    }
    const to = social.addressed();
    if (to) {
      const strip = K.tight(portrait(to.pfp_attrs, 22), K.col(K.L('FOR ' + up(to.name), 'primary'), K.L('DIRECT', 'hint')), K.sp(), tag(K.link('CLEAR', () => social.leave()), 'addressed-clear'));
      strip.id = 'addressed';
      strip.lastChild.setAttribute('aria-label', 'Stop setting this up for ' + to.name);
      out.push(strip);
    }
    if (social.canRelock()) out.push(K.tight(tag(K.link('BACK TO THE CHALLENGE', () => social.relock()), 'relock')));
    const enc = K.grid(2, PRESETS.map(p => {
      const on = settings.preset === p.id;
      const a = K.el('a', 'bx sim-enc' + (on ? ' sx-on' : ''));
      a.href = '#'; a.setAttribute('role', 'button'); a.setAttribute('aria-pressed', String(on)); a.dataset.value = p.id;
      a.append(K.L(up(p.name), on ? 'primary' : ''), K.L(p.enemy, 'hint'));
      a.addEventListener('click', e => { e.preventDefault(); pickPreset(p.id); });
      return a;
    }));
    enc.classList.add('sx-close'); enc.id = 'encounters';
    out.push(K.sec('ENCOUNTER', enc));
    const level = tag(K.chips(LEVELS.map(lv => K.chip(up(lv), settings.difficulty === lv, () => { settings.difficulty = lv; changed(); }))), 'ai-level');
    const time = tag(K.chips(BLOCK_TIMES.map(b => K.chip(b.name, settings.blockMs === b.ms, () => setBlockMs(b.ms)))), 'block-time');
    const field = K.entry('Battle seed', '', seed);
    field.field.id = 'seed'; field.field.maxLength = 60; field.field.spellcheck = false; field.field.autocomplete = 'off';
    field.field.addEventListener('input', () => { seed = field.field.value; });
    field.field.addEventListener('change', () => { seed = field.field.value; if (settings.preset === 'random') loadLayout(); else changed(); });
    level.dataset.chips = 'level'; level.classList.add('sx-nowrap'); time.classList.add('sx-nowrap');
    out.push(K.sec('ROUND',
      K.tight(K.L('OPPONENT', 'hint')), level,
      K.tight(K.L('BLOCK TIME', 'hint'), K.sp(), time),
      chargeRow('player', 'YOUR CHARGE', 'Your opening charge'),
      chargeRow('computer', 'THEIR CHARGE', 'Their opening charge'),
      K.tight(K.L('SEED', 'hint'), field, tag(K.link('ROLL', () => { seed = Math.random().toString(36).slice(2, 10); if (settings.preset === 'random') loadLayout(); else changed(); }), 'reseed'))));
    out.push(matchupBox = matchupSec());
    out.push(K.sp(), K.tight(tag(K.link('MIRROR', mirror), 'mirror'), tag(K.link('SWAP', swap), 'swap'), K.sp(), tag(K.link('SHARE', openShare), 'share')));
    return out;
  }
  function tag(node, id) { node.id = id; return node; }
  function setBlockMs(ms) {
    settings.blockMs = Number(ms);
    if (host) host.setBlockMs(settings.blockMs);
    if (screen === 'setup') renderSetup(); else { repaint(over); renderBattle(); }
  }

  const whereOf = sel => up(sel.ambit) + (sel.command ? ' · COMMAND' : ' · SLOT ' + (sel.slot + 1));
  function typeFacts(t, ambit) {
    const rows = [K.kv('HEALTH', String(t.maxHealth)), K.kv('COUNTERS', t.counterAttack ? 'YES · ' + t.counterAttack : 'NO', t.counterAttack ? 'primary' : null)];
    if (t.unitDefenses && !/^no[A-Z]/.test(t.unitDefenses)) {
      const how = K.L(up(t.unit_defenses_label || t.unitDefenses.replace(/([a-z])([A-Z])/g, '$1 $2')));
      how.classList.add('el');
      rows.push(K.tight(K.L('EVADES', 'hint'), K.sp(), how));
    }
    weapons(t).forEach(ws => {
      const name = t[ws === 'secondaryWeapon' ? 'secondary_weapon_label' : 'primary_weapon_label'] || String(Chain.weaponField(t, ws, '')).replace(/([a-z])([A-Z])/g, '$1 $2');
      /* A weapon's name is read whole ("CHIMERA MISSILES"): it wraps beside its damage, never an ellipsis. */
      const label = K.L(up(name), 'hint'); label.classList.add('sim-wrap'); label.style.flex = '1 1 0'; label.title = name; label.dataset.weapon = '1';
      rows.push(K.tight(label, K.sp(), K.L((Chain.weaponField(t, ws, 'Damage') || 0) + ' DMG'), K.bat(K.charge(Chain.weaponField(t, ws, 'Charge') || 0))));
    });
    const reach = typeReach(t, ambit);
    rows.push(K.tight(K.L('REACHES', 'hint'), K.sp(), reach.length ? sics(reach) : K.L('NOTHING')));
    return rows;
  }
  function slotTab() {
    if (!selection) return [K.empty('NO SLOT SELECTED')];
    const u = unitAt(selection), lock = fixed(), out = [];
    const foe = selection.side === 'computer';
    const head = K.tight(K.sic(selection.ambit), K.col(named(whereOf(selection), foe ? 'destructive' : ''), named(u ? typeName(u.type) : 'EMPTY', u ? '' : 'hint')), K.sp(),
      lock ? K.B('FIXED', 'warning') : u && u.type !== COMMAND_ID ? tag(K.link('REMOVE', () => place(null), 'destructive'), 'slot-remove') : null);
    head.id = 'slot-head';
    out.push(head);
    const pick = picking && u && picking.id === u.id ? picking.action : null;
    if (selection.command) {
      if (!u) {
        const cmd = draft.find(v => v.side === selection.side && v.type === COMMAND_ID);
        if (!lock && cmd && fits(TYPES[cmd.type], selection.ambit)) {
          out.push(K.tight(tag(K.link('MOVE CMD SHIP HERE', () => { cmd.ambit = selection.ambit; changed(); }), 'slot-move-here')));
        }
        return out;
      }
    } else if (!lock) {
      const list = K.col(Object.keys(TYPES).map(Number).filter(id => id !== COMMAND_ID && fits(TYPES[id], selection.ambit)).map(id => {
        const on = !!u && u.type === id;
        /* A struct's name is read whole: a long one ("MOBILE ARTILLERY") takes a second line, never an ellipsis. */
        const name = K.L(typeName(id), on ? 'primary' : ''); name.classList.add('sim-name'); name.title = TYPES[id].type;
        const b = K.bxrow(name, K.sp(), sics(typeReach(TYPES[id], selection.ambit)), on ? K.L('PICKED', 'primary') : K.link('ADD', () => place(id)));
        b.dataset.type = String(id);
        if (on) b.classList.add('sx-on');
        return b;
      }));
      list.id = 'slot-types';
      out.push(list);
    }
    if (!u) return out;
    const t = TYPES[u.type];
    const facts = typeFacts(t, u.ambit);
    if (t.canDefend) {
      const ward = u.protects ? draft.find(v => v.id === u.protects) : null;
      if (pick === 'defend') {
        facts.push(K.tight(K.L('DEFENDS', 'hint'), K.sp(), K.link('CANCEL', () => { picking = null; renderSetup(); })), K.tight(K.B('PICK ON THE MAP', 'warning')));
      } else {
        const pickIt = lock ? null : tag(K.link(ward ? 'CHANGE' : 'PICK', () => arm('defend')), 'slot-defend');
        facts.push(close(K.tight(K.L('DEFENDS', 'hint'), K.sp(), named(ward ? typeName(ward.type) : 'NO ONE YET'), ward ? null : pickIt)));
        if (ward && !lock) facts.push(K.tight(K.sp(), pickIt, K.link('CLEAR', () => { u.protects = null; changed(); })));
      }
    }
    facts.push(K.kv('DEFENDED BY', String(draft.filter(v => v.protects === u.id).length)));
    out.push(K.sec(typeName(u.type), facts));
    if (!lock) {
      if (u.type === COMMAND_ID) {
        out.push(K.tight(pick === 'move' ? [K.B('PICK A BAND', 'warning'), K.sp(), K.link('CANCEL', () => { picking = null; renderSetup(); })]
          : [tag(K.link('MOVE', () => arm('move')), 'slot-move')]));
      }
    }
    return out;
  }
  function fleetList(title, units, tone, onPick, more) {
    const rows = AMBITS.flatMap(a => units.filter(u => u.ambit === a).sort(Setup.fleetOrder).map(u => {
      const sel = !!selection && unitAt(selection) === u;
      const r = K.tight(K.sic(u.ambit), named(typeName(u.type), tone), K.sp(), u.protects ? K.ic('defend', 'sm', 'text-hint') : null);
      r.classList.add('sim-row'); r.setAttribute('role', 'button'); r.tabIndex = 0;
      if (sel) r.setAttribute('aria-current', 'true');
      r.addEventListener('click', () => onPick(u));
      r.addEventListener('keydown', e => { if (e.key === 'Enter') onPick(u); });
      return r;
    }));
    return K.sec(title + ' · ' + units.length, rows.length ? rows : K.empty('NO STRUCTS'), more);
  }
  function fleetTab() {
    const pick = u => { selection = slotOfUnit(u); tabs.setup = 'slot'; renderSetup(); };
    const facts = side => {
      const list = sideOf(side), r = reachOf(side, draft);
      return [K.tight(K.L('REACH', 'hint'), K.sp(), r.length ? sics(r) : K.L('NOTHING')),
        K.kv('GUARDED', String(list.filter(u => draft.some(v => v.protects === u.id)).length)),
        K.kv('OPEN SLOTS', String(16 - list.filter(u => u.type !== COMMAND_ID).length))];
    };
    const body = K.stack(fleetList('YOUR FLEET', sideOf('player'), '', pick, facts('player')),
      fleetList(up(social.opponentName() || 'Computer'), sideOf('computer'), 'destructive', pick, facts('computer')));
    body.classList.add('sim-scroll'); body.style.flex = '1';
    return [body];
  }
  /* A planet to raid, by id: simulator-raid.js reads it and runs its raid. */
  function raidTab() {
    const f = K.entry('Planet', '2-…', '');
    f.field.id = 'raid-planet'; f.field.autocomplete = 'off'; f.field.spellcheck = false;
    const go = () => {
      const id = f.field.value.trim();
      if (!/^2-\d{1,9}$/.test(id) || !window.SimRaidView) { message('That is not a planet'); return; }
      window.SimRaidView.open({ planet: id });
    };
    f.field.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
    return [K.sec('RAID A PLANET', K.tight(f, tag(K.btn('SIMULATE', 'secondary', go), 'raid-open')))];
  }
  function tabRow(key, list) {
    const row = K.chips(list.map(([id, label]) => K.chip(label, tabs[key] === id, () => { tabs[key] = id; fullLog = false; render(); })));
    row.id = 'sim-tabs';
    return row;
  }
  function renderSetupRight() {
    const talk = social.talkNodes();
    if (tabs.setup === 'talk' && !talk) tabs.setup = 'slot';
    if (tabs.setup === 'raid' && fixed()) tabs.setup = 'slot';
    const list = [['slot', 'SLOT'], ['fleet', 'FLEET']].concat(talk ? [['talk', talk.label]] : [], fixed() ? [] : [['raid', 'RAID']]);
    K.put(rightTop, tabRow('setup', list), tabs.setup === 'fleet' ? fleetTab() : tabs.setup === 'talk' ? talk.thread : tabs.setup === 'raid' ? raidTab() : slotTab());
    const r = ready(), start = social.startState();
    const go = K.btn(start ? start.label : 'START BATTLE', 'primary', () => { if (social.onStart()) return; begin(); }, r.block || !!(start && start.disabled));
    go.id = 'start'; go.style.alignSelf = 'stretch'; go.style.textAlign = 'center';
    const detail = K.L(up(r.detail), 'hint'); detail.classList.add('sim-wrap'); detail.title = r.all || r.detail;
    const checks = K.tight(K.B(up(r.head), r.tone), detail);
    checks.id = 'checks'; checks.classList.add('sim-top');
    const to = social.addressed(), foot = [];
    if (tabs.setup === 'talk' && talk && talk.composer) foot.push(talk.composer);
    foot.push(checks);
    if (to) foot.push(tag(K.btn('SEND TO ' + up(to.name), 'secondary', () => social.sendNow($('send-to'))), 'send-to'));
    foot.push(go);
    const links = [];
    if (!social.isLive()) links.push(tag(K.link(to ? 'PLAY ' + up(to.name) + ' LIVE' : 'PLAY LIVE', () => { if (!ready().block) social.openPlay(); }), 'play-live'));
    links.push(K.sp());
    if (!fixed()) links.push(tag(K.link('LOAD MY FLEET', () => loadMyFleet($('load-fleet'))), 'load-fleet'));
    const under = K.tight(links);
    under.classList.add('sim-close');
    foot.push(under);
    keep(rightFoot, foot);
  }
  /* The foot is set in place: a node already there stays where it is, so a
   * half-typed line keeps its caret. */
  function keep(host, nodes) {
    const want = nodes.filter(Boolean);
    Array.from(host.children).forEach(n => { if (want.indexOf(n) < 0) n.remove(); });
    want.forEach((n, i) => { if (host.children[i] !== n) host.insertBefore(n, host.children[i] || null); });
  }
  function renderSetup() {
    if (screen !== 'setup') return;
    if (selection && !selection.command && (selection.slot < 0 || selection.slot > 3)) selection = null;
    if (picking && !draft.some(u => u.id === picking.id)) picking = null;
    left.fit._key = null;
    layLeft(setupLeft());
    renderSetupRight();
    renderNav();
  }

  /* ── The nav: the steps, and what the round is ─────────────────────────── */

  function stepOpen(step) {
    if (step === 'setup') return screen === 'debrief' && !social.liveRole();
    if (step === 'battle') return screen === 'debrief' && !!host;
    if (step === 'debrief') return screen === 'battle' && !!host && !!host.finished;
    return false;
  }
  const STEP_GO = { setup: () => toSetup(false), battle: () => setScreen('battle'), debrief: () => showDebrief() };
  function renderNav() {
    const m = social.mode();
    document.title = 'Structs · ' + cap(m.text.toLowerCase());
    if (screen === 'raid') {
      K.put(left.items, K.el('span', 'sui-screen-nav-item sui-mod-active', 'RAID'));
      K.put(right.items, (n => { if (K.places && K.placeText(raid.planet) !== raid.planet) n.title = K.placeText(raid.planet, null, true); return n; })(K.el('span', 'sui-screen-nav-item sui-mod-active', up(K.places && K.placeText(raid.planet) !== raid.planet ? K.placeText(raid.planet) : raid.title))));
      return;
    }
    const at = STEPS.indexOf(screen);
    K.put(left.items, STEPS.map((s, i) => {
      const here = i === at, open = !here && stepOpen(s);
      const a = K.el('a', 'sui-screen-nav-item' + (here ? ' sui-mod-active' : ''), s === 'setup' && social.isLive() ? 'LOBBY' : up(s));
      a.href = '#'; a.dataset.step = s;
      if (here) a.setAttribute('aria-current', 'step');
      if (!here && !open) a.setAttribute('aria-disabled', 'true');
      a.addEventListener('click', e => { e.preventDefault(); if (stepOpen(s)) STEP_GO[s](); });
      return a;
    }));
    const mode = K.el('span', 'sui-screen-nav-item sui-mod-active', up(m.text));
    mode.id = 'sim-mode'; mode.dataset.tone = m.tone;
    K.put(right.items, mode);
    document.body.classList.toggle('sim-live', social.isLive());
  }
  function setScreen(name) {
    screen = name;
    document.body.dataset.screen = name;
    if (name !== 'battle') endAsk = null;
    fullLog = false;
    [left.fit, rightTop, over].forEach(repaint);
    render();
  }
  function render() {
    renderNav();
    renderPopbar();
    if (screen === 'setup') renderSetup();
    else if (screen === 'battle') renderBattle();
    else if (screen === 'debrief') renderDebrief();
    renderOver();
  }

  /* ── Battle ────────────────────────────────────────────────────────────── */

  const chainFromDraft = config => Setup.chainFrom(config, YOU, CPU);
  function stopBattle() {
    autoPaused = false;
    if (host) { host.destroy(); host = null; }
    clearInterval(clockTimer); clearInterval(countdownTimer); clearTimeout(debriefTimer); debriefTimer = null;
    deploying = false; endAsk = null; battleSel = null; armed = null; lastShot = {};
  }
  function begin() { if (!ready().block) start(); }
  /* `live` (simulator-social.js): { role: 'host'|'guest'|'watch', host, guest,
   * send, attach(host), remote(r) } — a battle with a person on the other
   * side. The host runs it with no computer; a guest or a watcher replays
   * the host's ticks through a RemoteHost (simulator-live.js). */
  function start(config, live) {
    try {
      config = config || currentConfig();
      validate(config.units);
      stopBattle(); dropBoard();
      initial = clone(config);
      runMs = (live && live.blockMs) || config.blockMs;
      settings.blockMs = config.blockMs; settings.difficulty = config.difficulty; settings.charge = clone(config.charge);
      const chain = chainFromDraft(config);
      initial.chainIds = config.chainIds;
      startHeight = chain.height;
      const onChange = () => { if (screen === 'battle') renderBattle(); renderOver(); watchEnd(); };
      if (live && live.role !== 'host') {
        // The opening board, from the code, until the host's first tick.
        const probe = new Host({ chain, you: YOU, cpu: { id: CPU.id, name: live.guest.name, pfp: live.guest.pfp }, label: 'probe', frame: () => null });
        const opening = probe.snapshot();
        probe.destroy();
        const types = {};
        window.SimulatorTypes.types.forEach(t => { types[t.id] = Host.spectatorType(t); });
        host = new window.SimLive.RemoteHost({
          frame: frameWin, label: 'sim', role: live.role, initial: opening, types,
          players: { host: live.host, guest: live.guest }, send: live.send, onChange, comms: commsInvoke,
        });
        live.remote(host);
      } else {
        host = new Host({
          chain, you: YOU, cpu: cpuFace(live, config), label: 'sim', blockMs: runMs,
          ai: live ? null : new Ai(CPU.id, config.difficulty, config.seed),
          frame: frameWin, onChange, comms: commsInvoke,
        });
        // What was last fired, and at whom: the map's own action, as it is sent.
        const act = host.act.bind(host);
        host.act = (player, action, a) => {
          const said = act(player, action, a);
          if (action === 'attack' && a) lastShot[a.attacker_id] = { target: a.target_id, weapon: a.weapon };
          return said;
        };
        if (live) live.attach(host);
      }
      debriefShown = false; debriefPosted = false;
      tabs.battle = social.talkNodes() ? 'talk' : 'log';
      setScreen('battle');
      loadMap();
      if (live && live.role === 'watch') deploying = false;
      // A guest's matchup reads from its own side, as its board does.
      else if (live && live.role === 'guest') deploy(swappedConfig(config));
      else deploy(config);
      clockTimer = setInterval(tick, 250);
      render();
    } catch (e) { message(e.message); }
  }
  /* Engagement: the two fleets, the objective, then a 3·2·1 and the first block. */
  function deploy(config) {
    deploying = true;
    countdown = COUNTDOWN;
    const cmd = config.units.find(u => u.side === 'computer' && u.type === COMMAND_ID);
    const guards = cmd ? config.units.filter(u => u.side === 'computer' && u.protects === cmd.id).map(u => typeName(u.type)).filter((n, i, all) => all.indexOf(n) === i) : [];
    deploy.facts = {
      you: config.units.filter(u => u.side === 'player').length, them: config.units.filter(u => u.side === 'computer').length,
      charge: config.charge, level: social.isLive() ? 'LIVE' : up(config.difficulty),
      objective: cmd ? up(cmd.ambit) + ' · ' + TYPES[cmd.type].maxHealth + ' HEALTH' + (guards.length ? ' · GUARDED BY ' + guards.join(' AND ') : '') : '',
    };
    countdownTimer = setInterval(() => {
      countdown--;
      if (countdown > 0) { renderOver(); return; }
      clearInterval(countdownTimer);
      deploying = false;
      if (host) host.start();
      render();
    }, 1000);
  }
  function resume() {
    autoPaused = false;
    if (host && !host.finished) host.start();
    render();
  }
  function pause() {
    if (!host || host.finished || deploying || social.isLive()) return;
    if (!host.running) { resume(); return; }
    autoPaused = false;
    host.stop();
    render();
  }
  /* End battle: a forfeit, so it asks first. A solo battle holds still while
   * it asks, and picks up again on Cancel unless it was already paused; a
   * live one runs on the host's clock for two people and does not stop. A
   * watcher only leaves, which costs nothing, so it never asks. */
  function end() {
    if (deploying) return;
    if (social.liveRole() === 'watch') { social.leave(); toSetup(true); return; }
    if (!host || host.finished || endAsk) return;
    endAsk = { wasRunning: !social.isLive() && host.running };
    if (endAsk.wasRunning) host.stop();
    render();
  }
  function endCancel() {
    const was = endAsk && endAsk.wasRunning;
    endAsk = null;
    if (was && host && !host.finished) host.start();
    render();
  }
  function endConfirm() {
    endAsk = null;
    if (host && !host.finished) host.forfeit();
    render(); watchEnd();
  }
  function toSetup(fresh) {
    stopBattle();
    if (initial) {
      draft = clone(initial.units);
      settings.charge = clone(initial.charge); settings.blockMs = initial.blockMs; settings.difficulty = initial.difficulty;
    }
    picking = null; selection = null;
    screen = 'setup';
    // A new encounter starts from the preset as the list shows it, opponent
    // included; editing fleets keeps everything the round had.
    if (fresh) { if (settings.preset !== 'random') settings.difficulty = settings.preset; draft = layout(settings.preset, seed); }
    dropBoard();
    setScreen('setup');
    serveDraft();
  }
  /* The battle as the map last showed it, from this window's side. */
  function snap() {
    if (!host) return null;
    try { return host.snapshot ? host.snapshot() : host.raw ? host.view(host.raw) : null; } catch (e) { return null; }
  }
  const held = () => !!host && !host.running && !host.finished && !deploying && !social.isLive();
  function watchEnd() {
    const done = host && host.finished;
    if (done && !debriefShown && !debriefTimer) {
      clearInterval(clockTimer);
      debriefTimer = setTimeout(() => { debriefTimer = null; showDebrief(); }, done.forfeit ? 0 : DEBRIEF_DELAY_MS);
    }
  }
  /* The clock is the only thing that moves between blocks. */
  let clockNodes = [];
  function tick() {
    if (!host) return;
    const t = format(host.elapsedMs());
    clockNodes = clockNodes.filter(n => n.isConnected);
    clockNodes.forEach(n => { if (n.textContent !== t) n.textContent = t; });
    if (social.isLive()) renderBattle();
    watchEnd();
  }
  function clockLabel(toneName) { const n = K.L(host ? format(host.elapsedMs()) : '00:00', toneName || 'hint'); clockNodes.push(n); return n; }

  function who(face, name, toneName, charge, count, sub, flip) {
    const a = K.tight(face, K.col(K.L(up(name), toneName), K.bat(K.charge(charge))));
    a.style.alignSelf = 'auto';
    const b = K.col(K.L(count), K.L(sub, 'hint'));
    b.classList.add(flip ? 'sx-start' : 'sx-end');
    const row = flip ? K.row(b, K.sp(), a) : K.row(a, K.sp(), b);
    row.classList.add('sim-who');
    return row;
  }
  const hp = s => (s.health == null ? '—' : s.health) + '/' + (s.max_health || '—');
  function unitRows(list, toneName) {
    const order = (a, b) => (b.is_command ? 1 : 0) - (a.is_command ? 1 : 0) || AMBITS.indexOf(a.ambit) - AMBITS.indexOf(b.ambit) || a.slot - b.slot;
    return list.slice().sort(order).map(s => {
      const low = !s.destroyed && s.health != null && s.max_health > 0 && s.health * 3 <= s.max_health;
      const r = K.tight(K.sic(s.ambit), named(up(s.type_name === 'Command Ship' ? 'CMD SHIP' : s.type_name), s.destroyed ? 'hint' : toneName), K.sp(),
        s.destroyed ? K.L('LOST', 'destructive') : K.L(hp(s), low ? 'destructive' : ''));
      if (battleSel === s.id) r.setAttribute('aria-current', 'true');
      r.classList.add('sim-row'); r.dataset.struct = s.id;
      return r;
    });
  }
  function selectedSec(s, all) {
    if (!s) return null;
    const rows = [K.kv('HEALTH', s.destroyed ? 'DESTROYED' : (s.health == null ? '—' : s.health) + ' OF ' + (s.max_health || '—'), s.destroyed ? 'destructive' : null)];
    if (armed && armed.struct === s.id) {
      const t = TYPES[s.type_id], ws = /^secondary/.test(armed.weapon) ? 'secondaryWeapon' : 'primaryWeapon';
      const word = armed.action !== 'attack' ? armed.action : t ? (Chain.weaponField(t, ws, 'Control') === 'guided' ? 'guided' : 'ballistic') : armed.weapon;
      rows.push(K.kv('ARMED', up(String(word).replace(/_/g, ' ')), 'primary'));
    }
    const shot = lastShot[s.id], target = shot && all.find(x => x.id === shot.target);
    if (target) rows.push(K.kv('TARGET', up(target.type_name), 'destructive'));
    const ward = s.protects && all.find(x => x.id === s.protects);
    if (ward) rows.push(K.kv('DEFENDS', up(ward.type_name)));
    if (s.hidden) rows.push(K.kv('STEALTH', 'HIDDEN', 'warning'));
    return K.sec(up(s.type_name), rows);
  }
  function logRows(limit) {
    const rows = (host && host.logRows) || [];
    const list = rows.slice().reverse().slice(0, limit);
    if (!list.length) return [K.empty('NO EVENTS YET')];
    return list.map(r => K.T(Math.max(0, (Number(r.block) || startHeight) - startHeight) + ' · ' + String(r.detail || '')));
  }
  function phase() {
    const live = social.isLive();
    if (deploying) return ['DEPLOYING', 'warning'];
    if (host.finished) return ['BATTLE OVER', 'default'];
    if (live) return host.running ? ['LIVE', 'destructive'] : ['WAITING', 'warning'];
    if (!host.running) return ['PAUSED', 'warning'];
    return social.matches(initial) ? ['CHALLENGE', 'warning'] : ['SIMULATION', 'warning'];
  }
  function renderBattle() {
    if (screen !== 'battle' || !host || !initial) return;
    const s = snap() || { structs: [] }, all = s.structs || [];
    const mine = all.filter(x => x.side === 'defender'), theirs = all.filter(x => x.side === 'attacker');
    const st = host.standing(), fielded = host.fielded || {};
    const live = social.isLive(), role = social.liveRole(), f = host.finished;
    const block = Math.max(0, host.chain.height - startHeight);
    const them = social.opponentName() || 'Computer';
    const sel = battleSel ? all.find(x => x.id === battleSel) : null;
    const ph = phase(), talk = social.talkNodes(), conn = social.connection(), offer = social.drawOffer();
    if (tabs.battle === 'talk' && !talk) tabs.battle = 'log';
    const facts = live ? social.facts() : null;

    const leftKey = JSON.stringify([s.owner_charge, st[YOU.id], fielded[YOU.id], sel, armed, sel && lastShot[sel.id], mine.map(x => [x.id, x.health, x.destroyed]), !!f, host.running, deploying, role, facts, offer, block]);
    paintLeft(leftKey, () => {
      const out = [who(portrait(s.owner_pfp || YOU.pfp, 28), role === 'watch' ? s.owner_name || 'Host' : 'You', 'primary', s.owner_charge, (st[YOU.id] || 0) + ' OF ' + (fielded[YOU.id] || 0), 'STANDING', false)];
      if (live) {
        out.push(K.tight(clockLabel(), K.sp(), K.L('BLOCK ' + block + ' · ' + Math.round(runMs / 1000) + ' S', 'hint')));
        out.push(tag(K.sec('LIVE BATTLE', facts.map(r => K.kv(r[0], r[1], r[2]))), 'live-facts'));
      }
      out.push(selectedSec(sel && sel.side === 'defender' ? sel : null, all));
      out.push(tag(K.sec((role === 'watch' ? up(s.owner_name || 'Host') : 'YOUR FLEET') + ' · ' + mine.filter(x => !x.destroyed).length, unitRows(mine, '')), 'fleet-you'));
      out.push(K.sp());
      if (f) out.push(K.tight(K.sp(), tag(K.btn('DEBRIEF', 'primary', showDebrief), 'to-debrief')));
      else if (role === 'watch') out.push(K.tight(K.sp(), tag(K.btn('LEAVE', 'secondary', end, deploying), 'end')));
      else if (live) {
        out.push(K.row(tag(K.btn(offer === 'sent' ? 'DRAW OFFERED' : 'OFFER A DRAW', 'secondary', () => social.offerDraw(), deploying || !!offer), 'draw'), K.sp(),
          tag(K.btn('RESIGN', 'destructive', end, deploying), 'end')));
      } else {
        out.push(K.row(tag(K.btn(host.running || deploying ? 'PAUSE' : 'RESUME', 'secondary', pause, deploying), 'pause'), K.sp(), tag(K.btn('END', 'destructive', end, deploying), 'end')));
      }
      return out;
    });

    const tabList = (talk ? [['talk', talk.label]] : []).concat([['log', 'LOG'], ['fleet', 'FLEET']]);
    const logLen = ((host.logRows) || []).length;
    const rightKey = JSON.stringify([s.raider_charge, st[CPU.id], fielded[CPU.id], ph, block, tabs.battle, fullLog, tabs.battle === 'log' ? logLen : 0, tabs.battle === 'talk' && talk ? talk.key : 0,
      tabs.battle === 'fleet' ? [theirs.map(x => [x.id, x.health, x.destroyed]), sel] : 0, conn, initial.difficulty, settings.blockMs, live]);
    paint(rightTop, rightKey, () => {
      const out = [who(live ? portrait(s.raider_pfp, 28) : K.ibox('computer', 'accent-destructive', 28), them, 'destructive', s.raider_charge, (st[CPU.id] || 0) + ' OF ' + (fielded[CPU.id] || 0), 'STANDING', true)];
      out.push(tag(K.tight(K.L('BLOCK ' + block, 'hint'), K.sp(), tag(K.B(ph[0], ph[1]), 'sim-phase')), 'sim-status'));
      if (!live) {
        out.push(K.tight(clockLabel(), K.sp(), K.L(up(initial.difficulty) + ' · ' + blockName(settings.blockMs), 'hint')));
        if (social.matches(initial)) {
          const name = K.L(up(social.battleName()), 'hint'); name.classList.add('el');
          out.push(K.tight(name, K.sp(), best() ? K.L('BEST ' + best(), 'warning') : null));
        }
      } else if (conn) out.push(K.tight(K.sp(), K.L(up(conn.text), conn.state === 'bad' ? 'destructive' : conn.state === 'warn' ? 'warning' : 'primary')));
      out.push(tabRow('battle', tabList));
      const body = K.stack(tabs.battle === 'talk' && talk ? talk.thread
        : tabs.battle === 'fleet' ? [selectedSec(sel && sel.side === 'attacker' ? sel : null, all), K.sec(up(them) + ' · ' + theirs.filter(x => !x.destroyed).length, unitRows(theirs, 'destructive'))]
        : logRows(fullLog ? 400 : LOG_SHOWN));
      body.classList.add('sim-scroll'); body.style.flex = '1';
      out.push(body);
      return out;
    });
    const foot = [];
    if (tabs.battle === 'talk' && talk && talk.composer) foot.push(talk.composer);
    else if (tabs.battle === 'log') {
      const links = battleLinks.cache || (battleLinks.cache = battleLinks());
      links.full.hidden = fullLog || logLen <= LOG_SHOWN;
      links.rematch.hidden = live || !!f;
      foot.push(links.row);
    }
    keep(rightFoot, foot);
  }
  function battleLinks() {
    const full = tag(K.link('FULL LOG', () => { fullLog = true; renderBattle(); }), 'full-log');
    const rematch = tag(K.link('REMATCH', () => { if (initial) start(initial); }), 'rematch');
    return { full, rematch, row: K.tight(full, K.sp(), rematch) };
  }
  function best() { const v = social.view(); const lad = (v && v.ladder) || []; return lad[0] && lad[0].outcome ? lad[0].outcome.time : null; }

  /* ── The cards over the map ────────────────────────────────────────────── */

  function card(cls, kids) { const b = K.bx(kids); if (cls) b.className += ' ' + cls; return b; }
  /* Two keys side by side, one under the other where the map is narrow. */
  const keys = (...kids) => { const r = K.row(...kids); r.classList.add('sim-keys'); return r; };
  function renderOver() {
    dim.hidden = screen !== 'debrief';
    if (screen === 'battle' && deploying) {
      const d = deploy.facts, them = social.opponentName() || 'Computer';
      paint(over, 'deploy' + countdown, () => tag(card('sx-center', [
        K.L('ENGAGEMENT', 'hint'),
        close(K.row(K.col(K.L('YOU', 'primary'), K.L(plural(d.you, 'STRUCT').toUpperCase(), 'hint'), K.bat(K.charge(d.charge.player))), K.sp(), K.L('VS', 'hint'), K.sp(),
          K.col(named(up(them), 'destructive'), K.L(d.level + ' · ' + d.them, 'hint'), K.bat(K.charge(d.charge.computer))))),
        K.L('DESTROY THE ENEMY COMMAND SHIP', 'warning'), d.objective ? K.L(d.objective, 'hint') : null,
        tag(K.D(String(countdown), 'primary'), 'countdown'),
      ]), 'deploy'));
      const c = $('countdown');
      if (c) { c.setAttribute('role', 'timer'); c.setAttribute('aria-label', 'Battle starts in ' + countdown); }
      return;
    }
    if (screen === 'battle' && endAsk && host) {
      const st = host.standing(), fielded = host.fielded || {};
      paint(over, 'end', () => tag(card('sx-bad', [
        K.L(social.isLive() ? 'RESIGN' : 'END BATTLE', 'destructive'),
        K.L('COUNTS AS A FORFEIT' + (fielded[YOU.id] ? ' · ' + (st[YOU.id] || 0) + '/' + fielded[YOU.id] + ' STANDING' : ''), 'hint'),
        keys(tag(K.btn('CANCEL', 'secondary', endCancel), 'end-cancel'), K.sp(), tag(K.btn(social.isLive() ? 'RESIGN' : 'END BATTLE', 'destructive', endConfirm), 'end-confirm')),
      ]), 'end-dialog'));
      const no = $('end-cancel');
      if (no && document.activeElement !== no) no.focus();
      return;
    }
    if (screen === 'battle' && host && social.drawOffer() === 'theirs' && !host.finished) {
      paint(over, 'draw', () => tag(card('sx-warn', [
        K.L(up(social.opponentName() || 'They') + ' OFFERS A DRAW', 'warning'),
        keys(tag(K.btn('DECLINE', 'secondary', () => social.answerDraw(false)), 'draw-no'), K.sp(), tag(K.btn('ACCEPT', 'primary', () => social.answerDraw(true)), 'draw-yes')),
      ]), 'draw-ask'));
      return;
    }
    if (screen === 'battle' && held()) {
      paint(over, 'paused' + settings.blockMs, () => tag(card('sx-center', [
        K.D('PAUSED', 'warning'),
        K.tight(tag(clockLabel(), 'paused-clock'), K.sp(), tag(K.L('BLOCK ' + Math.max(0, host.chain.height - startHeight), 'hint'), 'pause-block')),
        K.tight(K.L('BLOCK TIME', 'hint'), K.sp(), tag(K.chips(BLOCK_TIMES.map(b => K.chip(b.name, settings.blockMs === b.ms, () => setBlockMs(b.ms)))), 'pause-block-time')),
        tag(K.btn('RESUME', 'primary', resume), 'resume'),
        close(K.tight(tag(K.link('REMATCH', () => { if (initial) start(initial); }), 'pause-rematch'), K.sp(), tag(K.link('EDIT FLEETS', () => toSetup(false)), 'pause-edit'))),
        K.tight(K.sp(), tag(K.link('END BATTLE', end, 'destructive'), 'pause-end')),
      ]), 'paused'));
      const go = $('resume');
      if (go) go.style.alignSelf = 'stretch';
      return;
    }
    if (screen === 'debrief' && verdict) {
      paint(over, 'verdict' + JSON.stringify(verdict), () => tag(card('sx-center' + (verdict.word === 'defeat' ? ' sx-bad' : verdict.word === 'draw' ? ' sx-warn' : ''), [
        tag(K.D(up(verdict.word), verdict.word === 'victory' ? 'primary' : verdict.word === 'defeat' ? 'destructive' : 'warning'), 'verdict'),
        tag(K.L(up(verdict.reason)), 'reason'), tag(K.L(verdict.meta, 'hint'), 'debrief-meta'),
      ]), 'verdict-box'));
      return;
    }
    paint(over, '', () => []);
  }

  /* ── Debrief ───────────────────────────────────────────────────────────── */

  let verdict = null, debrief = null;
  function showDebrief() {
    if (!host || !host.finished) return;
    debriefShown = true;
    const s = host.summary(), f = s.finished;
    const word = f.winner === 'you' ? 'victory' : f.winner === 'cpu' ? 'defeat' : 'draw';
    const them = social.opponentName();
    const reason = f.gone ? (f.winner === 'you' ? (them || 'The other side') + ' left the battle' : 'The connection dropped')
      : f.forfeit ? (f.winner === 'you' ? (them || 'They') + ' ended the battle' : 'You ended the battle')
      : word === 'draw' && (f.agreed || social.drawAgreed()) ? 'Draw agreed'
      : them ? (word === 'victory' ? them + '’s command ship destroyed' : word === 'defeat' ? 'Your command ship destroyed' : 'Both command ships destroyed')
      : word === 'victory' ? 'Computer command ship destroyed'
      : word === 'defeat' ? 'Your command ship destroyed'
      : f.stalemate === 'quiet' ? 'Stalemate · ' + Host.QUIET_BLOCKS + ' blocks without a hit'
      : f.stalemate === 'moves' ? 'Stalemate · ' + Host.QUIET_MOVES + ' command ship moves without a hit'
      : 'Both command ships destroyed';
    const blocks = Math.max(0, f.height - startHeight), liveRole = social.liveRole();
    verdict = { word, reason, meta: plural(blocks, 'BLOCK').toUpperCase() + ' · ' + format(s.elapsedMs) + (liveRole ? ' · ' + Math.round(runMs / 1000) + ' S' : ' · ' + up(initial.difficulty)) };
    // The next moves. One step easier after a defeat, one harder otherwise.
    const at = LEVELS.indexOf(initial.difficulty), easier = word === 'defeat' && at > 0;
    stepTo = LEVELS[at + (easier ? -1 : 1)] || null;
    debrief = { s, word, blocks, easier, them: them || 'Computer' };
    tabs.debrief = 'result';
    setScreen('debrief');
    // The run is reported once: coming back from the log only redraws.
    const code = resultCode();
    if (code && !debriefPosted) { debriefPosted = true; social.debrief(initial, code); }
    render();
  }
  /* Each fleet as it fielded, the destroyed ones marked. The battle config
   * is in the host's orientation, so a live guest's own side is 'computer'. */
  function fielded(side, toneName) {
    const ids = initial.chainIds || Setup.chainIdMap(initial), dead = {};
    (debrief.s.kills || []).forEach(k => { dead[k.struct_id] = true; });
    const units = initial.units.filter(u => u.side === side).sort(Setup.fleetOrder);
    return { left: units.filter(u => !dead[ids[u.id]]).length, rows: units.map(u => {
      const gone = !!dead[ids[u.id]];
      return K.tight(K.sic(u.ambit), named(typeName(u.type), gone ? 'hint' : toneName), K.sp(), gone ? K.L('LOST', 'destructive') : null);
    }) };
  }
  /* First blood, every command ship, and the latest kills — five at most. */
  function turningPoints(kills) {
    if (!kills.length) return [];
    const pick = [kills[0]];
    kills.forEach(k => { if (k.command && pick.indexOf(k) < 0) pick.push(k); });
    for (let i = kills.length - 1; i > 0 && pick.length < 5; i--) if (pick.indexOf(kills[i]) < 0) pick.push(kills[i]);
    pick.sort((a, b) => a.height - b.height || kills.indexOf(a) - kills.indexOf(b));
    return pick.map(k => {
      const lostYours = k.owner === YOU.id;
      const yours = k.by_type ? k.by_owner === YOU.id : !lostYours;
      const what = k.by_type ? (yours ? 'Your ' : 'Their ') + k.by_type + ' destroyed ' + (lostYours ? 'your ' : 'their ') + k.type
        : (lostYours ? 'Your ' : 'Their ') + k.type + ' was destroyed';
      return (k.height - startHeight) + ' · ' + (k === kills[0] ? 'First kill: ' : '') + what + '.';
    });
  }
  function renderDebrief() {
    if (screen !== 'debrief' || !debrief || !initial) return;
    const s = debrief.s, liveRole = social.liveRole();
    const stat = id => (s.stats && s.stats[id]) || {};
    const you = stat(YOU.id), cpu = stat(CPU.id);
    const lost = id => (s.lost && s.lost[id]) || 0, of = id => (s.fielded && s.fielded[id]) || 0;
    const mineSide = liveRole === 'guest' ? 'computer' : 'player';
    const fixedRun = social.isChallenge() && social.locked();
    const guestSide = liveRole === 'guest' || liveRole === 'watch';
    const leftKey = JSON.stringify(['d', debrief.word, debrief.blocks, liveRole, fixedRun, debrief.them]);
    paintLeft(leftKey, () => {
      const tallies = K.grid(2, K.stat('YOU LOST', String(lost(YOU.id)), 'OF ' + of(YOU.id), lost(YOU.id) ? 'warning' : 'primary'),
        K.stat('THEY LOST', String(lost(CPU.id)), 'OF ' + of(CPU.id), 'primary'), K.stat('DAMAGE', String(you.damage || 0)), K.stat('TAKEN', String(cpu.damage || 0)));
      tallies.classList.add('sx-close'); tallies.id = 'tallies';
      /* Two figures a row: whose each is stands over its column. */
      const cell = (text, tone) => { const n = K.L(text, tone); n.classList.add('sim-tally'); return n; };
      const row = (label, key) => K.tight(K.L(label, 'hint'), K.sp(), cell(String(you[key] || 0)), cell(String(cpu[key] || 0), 'destructive'));
      const heads = K.tight(K.sp(), cell('YOU', 'hint'), cell(up(debrief.them), 'hint')); heads.id = 'tally-heads'; heads.lastChild.title = up(debrief.them);
      const out = [tallies, K.sec('TALLY', heads, row('ATTACKS', 'attacks'), row('SHOTS EVADED', 'evaded'), row('DEFENDER BLOCKS', 'blocked'), row('COUNTER DAMAGE', 'countered'))];
      let top = null;
      const by = s.byStruct || {};
      Object.keys(by).forEach(id => {
        const b = by[id];
        if (b.owner !== YOU.id || !b.type || !(b.kills > 0 || b.damage > 0)) return;
        if (!top || b.kills > top.kills || (b.kills === top.kills && b.damage > top.damage)) top = b;
      });
      if (top) out.push(tag(K.sec('TOP STRUCT', K.tight(K.L(up(top.type)), K.sp(), K.L(top.damage + ' DAMAGE', 'primary')), K.kv('KILLS', String(top.kills))), 'db-mvp'));
      const a = fielded(mineSide, ''), b = fielded(mineSide === 'player' ? 'computer' : 'player', 'destructive');
      out.push(tag(K.sec('SURVIVORS · ' + a.left, a.rows), 'db-you'), tag(K.sec(up(debrief.them) + ' · ' + b.left + ' LEFT', b.rows), 'db-them'));
      out.push(K.sp());
      const again = tag(K.btn(guestSide ? 'NEW ENCOUNTER' : liveRole === 'host' && social.opponentName() ? 'REMATCH ' + up(social.opponentName()) : 'REMATCH', 'primary', rematch), 'db-rematch');
      out.push(K.row(liveRole || fixedRun ? null : tag(K.btn('EDIT', 'secondary', () => toSetup(false)), 'db-edit'), K.sp(), again));
      return out;
    });
    const post = social.postNodes(), ladder = social.ladderSec(), talk = social.talkNodes();
    const points = turningPoints(s.kills || []);
    if (tabs.debrief === 'talk' && !talk) tabs.debrief = 'result';
    const list = [['result', 'RESULT'], ['log', 'LOG']].concat(talk ? [['talk', talk.label]] : []);
    const x = shared();
    const rightKey = JSON.stringify(['d', tabs.debrief, debrief.word, post.key, ladder ? ladder.key : 0, talk && tabs.debrief === 'talk' ? talk.key : 0, liveRole, fixedRun, stepTo]);
    paint(rightTop, rightKey, () => {
      const out = [tabRow('debrief', list)];
      if (tabs.debrief === 'log') { const b = K.stack(logRows(400)); b.classList.add('sim-scroll'); b.style.flex = '1'; out.push(b); return out; }
      if (tabs.debrief === 'talk') { out.push(talk.thread); return out; }
      if (post.nodes.length) out.push(tag(K.stack(post.nodes), 'db-post'));
      if (ladder) out.push(tag(ladder.node, 'db-challenge'));
      out.push(tag(K.sec('TURNING POINTS · ' + points.length, points.length ? points.map(p => K.T(p)) : K.empty('NO STRUCTS DESTROYED')), 'moments'));
      let link = '';
      try { link = SimCode.link(shareConfig(x.config)) + (x.result ? '/' + x.result : ''); } catch (e) { link = ''; }
      out.push(K.sec('SHARE', linkText(link, 'db-link'), K.tight(tag(K.link('COPY LINK', () => copyFor(x.config, x.result, x.line)), 'db-copy'), K.sp(), tag(K.link('POST TO MESSAGES', shareResult), 'db-post-to'))));
      const next = [];
      if (stepTo && !liveRole && !fixedRun) next.push(tag(K.link(debrief.easier ? 'TRY ' + up(stepTo) : 'TRY ' + up(stepTo), () => { const c = clone(initial); c.difficulty = stepTo; start(c); }), 'db-harder'));
      if (!liveRole && !fixedRun) next.push(tag(K.link('SWAP SIDES', () => start(swappedConfig(initial))), 'db-swap'));
      if (!guestSide) next.push(tag(K.link('NEW ENCOUNTER', () => { social.leave(); toSetup(true); }), 'db-new'));
      if (next.length) out.push(K.sec('NEXT', next));
      out.push(K.sp(), K.tight(tag(K.link('FULL BATTLE LOG', () => { tabs.debrief = 'log'; render(); }), 'show-log')));
      return out;
    });
    keep(rightFoot, tabs.debrief === 'talk' && talk && talk.composer ? [talk.composer] : []);
  }
  function rematch() {
    const role = social.liveRole();
    if (role === 'guest' || role === 'watch') { social.leave(); toSetup(true); return; }
    if (social.rematch()) return;
    start(initial);
  }

  /* How this battle went, as the results code (simcode.js): what a
   * challenge's ladder ranks. */
  function runResult() {
    if (!host || !host.finished) return null;
    const s = host.summary(), f = s.finished;
    const tally = id => { const t = s.stats[id] || {}; return { lost: s.lost[id], attacks: t.attacks, damage: t.damage, evaded: t.evaded, blocked: t.blocked, countered: t.countered }; };
    return {
      winner: f.winner === 'you' ? 'player' : f.winner === 'cpu' ? 'computer' : 'draw',
      forfeit: !!f.forfeit, stalemate: f.stalemate || null,
      blocks: Math.max(0, f.height - startHeight), seconds: Math.round(s.elapsedMs / 1000),
      stats: { player: tally(YOU.id), computer: tally(CPU.id) },
    };
  }
  function resultCode() {
    const r = runResult();
    if (!r) return null;
    try { return SimCode.encodeResult(r); } catch (e) { return null; }
  }

  /* ── Sharing ───────────────────────────────────────────────────────────── */

  /* A battle travels as https://structs.app/sim/<code> (simcode.js — the same
   * encoding the site decodes). Pasting takes that link, a structs:// one, a
   * bare code, or the older JSON layout codes. */
  const shareConfig = config => ({ version: 3, seed: config.seed, difficulty: config.difficulty, blockMs: config.blockMs, charge: config.charge, units: config.units });
  const battleLink = config => SimCode.link(shareConfig(config));
  function copyText(text, done, title) {
    const fallback = () => openDialog(title, fit => {
      const f = K.entry(title, '', text); f.field.readOnly = true; f.field.id = 'layout-code';
      K.add(fit, [f]);
      setTimeout(() => f.field.select(), 0);
    });
    try { navigator.clipboard.writeText(text).then(() => message(done), fallback); } catch (e) { fallback(); }
  }
  function copyLink(config) {
    try { copyText(battleLink(config), 'Battle link copied', 'Battle link'); } catch (e) { message('This battle cannot be shared: ' + e.message); }
  }
  function resultLine() {
    const s = host.summary(), f = s.finished;
    const word = f.winner === 'you' ? 'Victory' : f.winner === 'cpu' ? 'Defeat' : 'Draw';
    const blocks = Math.max(0, f.height - startHeight);
    const vs = social.isLive() ? social.opponentName() || 'a player' : cap(initial.difficulty);
    return [word + ' vs ' + vs, format(s.elapsedMs), plural(blocks, 'block'), 'lost ' + s.lost[YOU.id] + ' of ' + s.fielded[YOU.id]].join(' · ');
  }
  /* What the debrief's Share hands on. A live battle goes as its line and
   * the battle from your side, with no results code: that code reads You
   * against the Computer. A watcher's line would be someone else's. */
  function shared() {
    const role = social.liveRole();
    return { config: role === 'guest' ? swappedConfig(initial) : initial, result: role ? null : resultCode(), line: role === 'watch' ? '' : resultLine() };
  }
  function shareResult() {
    if (!host || !host.finished || !initial) return;
    const x = shared();
    social.openPost(x.config, x.result, x.line);
  }
  function copyFor(config, result, line) {
    if (!result && !line) { copyLink(config); return; }
    try { copyText((line ? line + ' — ' : '') + battleLink(config) + (result ? '/' + result : ''), 'Result copied', 'Share result'); }
    catch (e) { message('This battle cannot be shared: ' + e.message); }
  }
  /* A battle's link, whole: it wraps onto as many lines as it needs and can be selected, in its own case (a
   * one-line field showed only its start). */
  function linkText(link, id) {
    const n = K.T(String(link || '').replace(/^https?:\/\//, '') || '—');
    n.classList.add('sim-link'); n.id = id; n.setAttribute('aria-label', 'Battle link');
    return n;
  }
  /* Share, from setup: the battle's link to copy, a room to post it to, and
   * a link to paste in its place. */
  function openShare() {
    openDialog('Share', (fit, close) => {
      let link = '';
      try { link = battleLink(currentConfig()); } catch (e) { link = ''; }
      const out = linkText(link, 'share-link');
      const code = K.entry('Paste a battle', 'STRUCTS.APP/SIM/…', '');
      code.field.id = 'layout-code'; code.field.autocomplete = 'off'; code.field.spellcheck = false;
      const load = () => { try { applyConfig(parsePasted(code.field.value.trim())); close(); message('Battle loaded'); } catch (e) { message(e.message); } };
      code.field.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); load(); } });
      K.add(fit, [K.sec('THIS BATTLE', out, K.tight(tag(K.link('COPY LINK', () => { close(); copyLink(currentConfig()); }), 'export'), K.sp(),
        tag(K.link('POST TO MESSAGES', () => { close(); social.openPost(currentConfig(), null); }), 'post-to'))),
      K.sec('PASTE A BATTLE', code, K.tight(K.sp(), tag(K.btn('LOAD BATTLE', 'primary', load), 'code-load'))),
      K.sec('SAVED SETUP', K.tight(tag(K.link('SAVE', () => {
        try { window.localStorage.setItem(DRAFT_KEY, SimCode.encode(shareConfig(currentConfig()))); message('Setup saved on this device'); }
        catch (e) { message('Not saved — ' + e.message); }
      }), 'draft-save'), K.sp(), tag(K.link('RESTORE', () => {
        let saved = null;
        try { saved = window.localStorage.getItem(DRAFT_KEY); } catch (e) { saved = null; }
        const c = saved && SimCode.decode(saved);
        if (!c) { message(saved ? 'The saved setup does not hold a battle' : 'No saved setup on this device'); return; }
        try { applyConfig(c); close(); message('Setup restored'); } catch (e) { message(e.message); }
      }), 'draft-restore')))]);
    });
  }
  /* Whatever was pasted → a version-3 config, or an error saying why not. */
  function parsePasted(text) {
    if (text.length > 20000) throw Error('That is too long to be a battle');
    const code = SimCode.codeFrom(text);
    if (code) {
      const d = SimCode.decode(code);
      if (!d) throw Error('That link does not hold a battle');
      return d;
    }
    let c;
    try { c = JSON.parse(text); } catch (e) { throw Error('Paste a structs.app/sim link'); }
    if ((c.version !== 2 && c.version !== 3) || typeof c.seed !== 'string' || c.seed.length > 60) throw Error('Invalid layout code');
    return c;
  }
  /* A config (decoded link or JSON) onto the setup board. Throws if illegal. */
  function applyConfig(c) {
    if (!Ai.LEVELS[c.difficulty]) throw Error('Invalid layout code');
    const charge = c.version === 3 ? c.charge : { player: 9, computer: 9 };
    if (!charge || SIDES.some(s => !Number.isInteger(charge[s]) || charge[s] < 0 || charge[s] > MAX_CHARGE)) throw Error('Invalid layout code');
    const blockMs = c.version === 3 ? c.blockMs : Host.BLOCK_MS;
    if (!BLOCK_TIMES.some(b => b.ms === blockMs)) throw Error('Invalid layout code');
    validate(c.units);
    draft = c.units.map(u => ({ id: u.id, side: u.side, type: u.type, ambit: u.ambit, slot: u.slot, protects: u.protects || null }));
    seed = c.seed;
    settings.difficulty = c.difficulty; settings.blockMs = blockMs; settings.charge = { player: charge.player, computer: charge.computer };
    selection = null; picking = null;
    changed();
  }
  function backToSetup() {
    if (raid) leaveRaid();
    if (host || screen !== 'setup') { stopBattle(); screen = 'setup'; setScreen('setup'); }
    picking = null; selection = null;
  }
  /* A structs://sim/<code> link: the window opens with `?sim=<code>`, or, when
   * it is already open, the app calls Simulator.openLink(code). Either way the
   * battle lands on the setup board — a battle in progress is left for it. */
  function openLink(code) {
    const c = SimCode.decode(code);
    if (!c) { message('That link does not hold a battle'); return false; }
    const ctx = social.context();
    if (ctx && ctx.battle !== code) social.leave();
    try {
      backToSetup();
      applyConfig(c);
      message('Battle loaded from a link');
      return true;
    } catch (e) { message(e.message); return false; }
  }

  /* The Map Viewer's own Comms rail, beside the popped-out battle (raidview-
   * comms.js in sim mode): the room the simulator gives it — a live battle's,
   * or the challenge's thread — and its reads and sends for that room alone.
   * `undefined` is "not a Comms command". */
  function commsInvoke(cmd, args) {
    const T = window.__TAURI__;
    if (cmd === 'matrix_state' || cmd === 'mcp_inventory') {
      if (!T || !T.core) throw new Error('Comms is not reachable from here');
      return T.core.invoke(cmd, cmd === 'mcp_inventory' ? { player: 'primary' } : {});
    }
    if (cmd !== 'sim_comms_room' && cmd !== 'matrix_timeline' && cmd !== 'matrix_send') return undefined;
    const t = social.talk();
    if (cmd === 'sim_comms_room') return t ? t.room : null;
    if (!t || !args || args.roomId !== t.room.room_id) throw new Error('That is not this battle’s room.');
    return cmd === 'matrix_timeline' ? t.timeline() : t.send(String(args.body || ''), args.msgtype || null);
  }
  function toFrame(name, payload) {
    const h = host || board;
    if (h && h.post) h.post({ structs: 'bridge', kind: 'event', name, payload });
  }
  (function () {
    const T = window.__TAURI__;
    if (T && T.event && T.event.listen) T.event.listen('matrix::state', e => toFrame('matrix::state', e && e.payload));
  })();

  /* ── Popped out ────────────────────────────────────────────────────────── */

  function setPopped(on) {
    popped = !!on;
    if (popped) document.body.setAttribute('data-popped', ''); else document.body.removeAttribute('data-popped');
    loadMap();
    render();
  }
  function renderPopbar() {
    if (!popped) { paint(popbar, '', () => []); return; }
    const battle = screen === 'battle' && host && !host.finished;
    const role = social.liveRole(), live = social.isLive();
    paint(popbar, JSON.stringify([screen, !!battle, host && host.running, deploying, role, live]), () => {
      const dock = K.link('DOCK', () => setPopped(false)); dock.id = 'sim-dock'; dock.setAttribute('aria-label', 'Put the map back beside its panels');
      const out = [K.L(up(social.mode().text), 'hint'), K.B(up(screen === 'raid' ? 'RAID' : screen), 'solid')];
      if (battle && !live) out.push(K.link(host.running || deploying ? 'PAUSE' : 'RESUME', pause));
      if (battle) out.push(K.link(role === 'watch' ? 'LEAVE' : live ? 'RESIGN' : 'END', end, 'destructive'));
      if (screen === 'battle' && host && host.finished) out.push(K.link('DEBRIEF', showDebrief));
      out.push(dock);
      return out;
    });
  }
  pop.addEventListener('click', e => { e.preventDefault(); setPopped(true); });

  /* ── Raid mode (simulator-raid.js draws into the panels) ───────────────── */

  let raidHost = null;
  function enterRaid(o) {
    stopBattle(); dropBoard();
    if (raidHost) { raidHost.destroy(); raidHost = null; }
    raid = { planet: String(o.planet), title: 'PLANET ' + o.planet };
    /* The planet by its name once it is known (kit.js K.places): the nav item is drawn again when it arrives. */
    if (K.places && !K.places.known(raid.planet)) { const asked = raid.planet; K.places.need([asked]).then(() => { if (raid && raid.planet === asked && K.placeText(asked) !== asked) renderNav(); }); }
    screen = 'raid'; document.body.dataset.screen = 'raid';
    [left.fit, rightTop, over].forEach(repaint);
    keep(rightFoot, []); layLeft([]);
    renderNav(); renderPopbar(); renderOver();
    return {
      left: leftTop, foot: leftFoot, right: rightTop,
      map(snapshot) {
        if (raidHost) raidHost.destroy();
        raidHost = snapshot ? serveSnapshot(snapshot) : null;
        loadMap();
      },
      leave: leaveRaid,
    };
  }
  function leaveRaid() {
    if (!raid) return;
    raid = null;
    if (raidHost) { raidHost.destroy(); raidHost = null; }
    screen = 'setup';
    setScreen('setup');
    serveDraft();
  }

  /* ── Wiring ────────────────────────────────────────────────────────────── */

  social = window.SimSocial({
    cap, message, portrait, dialog: openDialog,
    shareConfig, currentConfig, copyFor,
    screen: () => screen,
    initial: () => initial,
    renderAll: () => { if (screen === 'setup') serveDraft(); render(); },
    /* The challenge's thread arrived or moved: the readiness and the status read its best. */
    renderReady: () => render(),
    startLive: (cfg, live) => start(cfg, live),
    swapped: swappedConfig,
    summary: () => (host ? host.summary() : {}),
    /* Something new was said where the popped-out rail is listening: it re-reads. */
    talkChanged: (roomId, messages) => toFrame('matrix::timeline', { room_id: roomId, messages: messages || [{ self: false }] }),
    /* The guest is gone or gave up: the host's side wins. */
    concede: gone => {
      if (!host || host.finished) return;
      host.finished = { winner: 'you', height: host.chain.height, gone: !!gone, forfeit: !gone };
      host.stop();
      watchEnd();
    },
    /* Both players agreed to a draw: the host calls it. */
    agreeDraw: () => {
      if (!host || host.finished) return;
      host.finished = { winner: 'draw', height: host.chain.height, agreed: true };
      host.stop();
      watchEnd();
    },
    loadChallenge: cfg => {
      backToSetup();
      try { applyConfig(cfg); } catch (e) { message(e.message); }
    },
  });

  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    if (dialog) { dialog.close(); return; }
    if (endAsk) { endCancel(); return; }
    if (screen === 'battle' && held()) { resume(); return; }
    if (picking) { picking = null; renderSetup(); return; }
    if (popped) setPopped(false);
  });
  /* A hidden window holds the battle; coming back picks it up again. macOS
   * reports a window as hidden when another one covers it, not only when it
   * is minimized, so a pause the player did not ask for must not outlive the
   * cover — a battle the player paused stays paused. A live battle runs on
   * the host's clock for two people: nobody's window being covered stops it. */
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (social.isLive()) return;
      if (host && host.running) { autoPaused = true; host.stop(); }
    } else if (autoPaused) {
      autoPaused = false;
      if (host && !host.finished && !deploying) host.start();
    }
  });
  window.addEventListener('beforeunload', () => { if (social.isLive()) social.leave(); stopBattle(); dropBoard(); });

  window.Simulator = {
    getHost: () => host, getLayout: () => draft, getSettings: () => settings, getSeed: () => seed, screen: () => screen,
    layout, validate, readiness, start, toSetup, showDebrief, openLink, pause, end,
    takeContext: () => social.take(), social, runResult, comms: commsInvoke,
    popOut: setPopped, raid: { enter: enterRaid, leave: leaveRaid },
  };
  draft = layout(settings.preset, seed);
  setScreen('setup');
  serveDraft();
  const linked = /[?&]sim=([A-Za-z0-9_-]{4,2000})/.exec(location.search || '');
  if (linked) openLink(linked[1]);
  social.take();
})();
