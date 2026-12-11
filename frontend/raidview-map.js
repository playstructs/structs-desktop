// P5-M — the Map's commander layer over the raid viewer (DESIGN §5e planet map,
// §8c race readout; boards B7 and K0 parts 18, 20, 24, 27).
//
// raidview.js keeps the game's own board and choreography (MapComponent parity);
// this file adds what the Map says on top of it, and nothing it draws is a
// number the app cannot read or compute:
//
//   · four bands always: a band with no slots and no structs shrinks to its seam;
//     a band the raiding group can't reach FOLDS to one strip of its structs as
//     text with HP (the raid's reach, the same fold in every seat);
//   · `+N` for structs the board has no tile for (Enter opens them in flow);
//   · ordinal chips (StructsRef: slot + 1, the id on hover), one name template
//     per slot, one map-mark per state, `role=grid` with a roving tab stop;
//   · the race readout: the gate first, then the proof (difficulty at the raid
//     clock's age against the live shield, a done range from our own raid
//     task's hash rate), the threat, the odds from SimRaid when it is loaded,
//     levers only where SimRaid and board prices can price them, the end band;
//   · seats: commander (we sign for the raider), defender (we sign for the
//     planet's owner), spectator (neither: neutral, no Net, no lever).
//
// raidview.js hands its internals over once (`RaidMap.attach(ctx)`) and calls
// `bandPlan` / `foldStrip` / `isFolded` from buildGrid and placeStructs, then
// `decorate`, `syncSelection` and `render` after each rebuild, selection or
// frame. Player-supplied words (names) only ever reach the page as text.
(function () {
  'use strict';
  if (window.RaidMap) return;

  var AMBITS = ['space', 'air', 'land', 'water'];
  var NAME = { space: 'Space', air: 'Air', land: 'Land', water: 'Water' };
  var TERMINAL = { attackerDefeated: 1, attackerRetreated: 1, raidSuccessful: 1, demilitarized: 1 };
  var BLOCK_S = 5.3;            // seconds per block: measured (Rust energy_card::BLOCK_SECS, game_stats); boards drew 5.9
  var RUNS = 20;                // the readout's odds are "n of 20"
  var SEP = ' · ';
  var NB = ' ';            // no-break space inside "5 → 0"
  var RESPONSE_SCAN_BLOCKS = 3; // Response scans every 20 s (auto_response.rs), ~3.4 blocks

  var ctx = null;
  var doc = document;

  // What this window remembers about the raid it is watching. A fresh window
  // on an ended raid remembers nothing, so it draws no end band.
  function freshMem() {
    return { key: null, planet: null, owner: null, ownerName: '', raider: null, raiderName: '', fleet: null,
      reach: null, lastOre: null, firstOdds: null, lastOdds: null, wasOdds: null, firstNet: null,
      startDead: {}, ended: null, seat: null, gateWord: null };
  }
  var mem = freshMem();
  var ext = { prices: null, pricesAt: 0, rate: null, rateAt: 0, response: null, responseAt: 0, busy: {}, done: {} };
  var plan = null;              // the band plan of the last grid build
  var moreOpen = {};            // `+N` groups held open, by key
  var focusKey = null;          // the roving tab stop
  var lever = null;             // the filled lever of the last render: {shooter, run}
  var oddsMemo = {};

  function S() { return ctx ? ctx.state : {}; }
  function snap() { return S().snapshot || null; }
  function el(tag, cls, text) {
    var n = doc.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = String(text);
    return n;
  }
  function str(v) { return v == null ? '' : String(v); }
  function num(v) { var n = Number(v); return v == null || v === '' || !isFinite(n) ? null : n; }
  function commas(n) { return Math.round(Number(n)).toLocaleString('en-US'); }
  function amb(s) { return str(s && s.ambit).toLowerCase(); }
  function isTerminal(st) { return !!TERMINAL[st]; }
  function controlled(pid) { var c = S().controlled; return !!(pid && c && c[pid]); }
  function controlledIds() { return Object.keys(S().controlled || {}); }
  function typeRec(s) { return (ctx && ctx.typeOf && ctx.typeOf(s)) || {}; }
  function hpOf(s) { return ctx && ctx.currentHealth ? ctx.currentHealth(s) : (s.health != null ? s.health : s.max_health); }
  function height() { var sn = snap(); return num(S().height) || num(sn && sn.height) || 0; }
  function chargeOf(pid) { return ctx && ctx.chargeOfPlayer ? ctx.chargeOfPlayer(pid) : null; }
  function levelOf(c) { return ctx && ctx.chargeLevelOf ? ctx.chargeLevelOf(c) : Math.max(0, Math.min(5, Number(c) || 0)); }
  function sufficient(c, need) { return ctx && ctx.chargeSufficient ? ctx.chargeSufficient(c, need) : Number(c) >= Number(need); }
  function invoke(cmd, args) {
    var T = window.__TAURI__;
    if (!T || !T.core) return Promise.reject('no bridge');
    try { return Promise.resolve(T.core.invoke(cmd, args || {})); } catch (e) { return Promise.reject(e); }
  }

  // ── Who is who ─────────────────────────────────────────────────────────────
  function nameOf(pid) {
    var sn = snap() || {};
    if (!pid) return '';
    if (pid === sn.owner && sn.owner_name) return str(sn.owner_name);
    if (pid === sn.raider_id && sn.raider_name) return str(sn.raider_name);
    if (pid === mem.owner && mem.ownerName) return mem.ownerName;
    if (pid === mem.raider && mem.raiderName) return mem.raiderName;
    return pid;
  }
  function refCtx(sn) {
    var names = {};
    if (sn.owner) names[sn.owner] = nameOf(sn.owner);
    if (sn.raider_id) names[sn.raider_id] = nameOf(sn.raider_id);
    if (mem.raider) names[mem.raider] = nameOf(mem.raider);
    return { me: controlledIds(), names: names, siblings: sn.structs || [] };
  }
  function sref(s, sn, opts) {
    var R = window.StructsRef;
    var c = Object.assign(refCtx(sn), opts || {});
    if (R) return R.sref(s, c);
    return el('span', 'sref', (s && s.type_name) || 'Struct');
  }
  function word(s, sn) {
    var R = window.StructsRef;
    if (!R) return str(s.type_name) || 'Struct';
    return R.label(s, { owner: false, siblings: (sn || snap() || {}).structs || [] });
  }

  /* The seat: commander when this install signs for the raider, defender when
   * it signs for the planet's owner, spectator otherwise. */
  function seatOf(sn) {
    var raider = (sn && sn.raider_id) || mem.raider;
    if (controlled(raider)) return 'commander';
    if (sn && controlled(sn.owner)) return 'defender';
    return 'spectator';
  }
  function raidLive(sn) {
    var st = S();
    if (!sn || sn.sim) return false;
    var fleet = st.raidingFleet || sn.raiding_fleet;
    return !!fleet && !isTerminal(st.raidStatus || sn.raid_status);
  }
  function destroyedIds(sn) {
    var out = {};
    (sn.structs || []).forEach(function (s) { if (s.destroyed) out[s.id] = true; });
    return out;
  }
  function defCS(sn) {
    return (sn.structs || []).filter(function (s) {
      return s.side === 'defender' && s.is_command && (!sn.owner || s.owner === sn.owner);
    })[0] || null;
  }
  function atkCS(sn) {
    return (sn.structs || []).filter(function (s) { return s.side === 'attacker' && s.is_command; })[0] || null;
  }

  /* Reach = the union of the raiding group's online weapon ambits (DESIGN §8b;
   * `local` is the shooter's own ambit). */
  function weaponReach(s) {
    var t = typeRec(s), out = [];
    var masks = [t.primary_weapon_ambits, t.secondary_weapon_ambits];
    masks.forEach(function (m) {
      (ctx && ctx.ambitsOfMask ? ctx.ambitsOfMask(m) : []).forEach(function (a) {
        a = a === 'local' ? amb(s) : a;
        if (a && out.indexOf(a) < 0) out.push(a);
      });
    });
    return out;
  }
  function raidReach(sn) {
    var out = {}, any = false;
    (sn.structs || []).forEach(function (s) {
      if (s.side !== 'attacker' || s.destroyed || s.online === false || s.built === false) return;
      weaponReach(s).forEach(function (a) { out[a] = true; any = true; });
    });
    return any ? out : null;
  }

  /* Remember the raid while it is live, so its end can be told. */
  function track(sn) {
    if (!sn || sn.sim) return;
    var st = S();
    if (mem.planet && mem.planet !== sn.planet_id) { mem = freshMem(); oddsMemo = {}; moreOpen = {}; }
    if (raidLive(sn)) {
      var fleet = st.raidingFleet || sn.raiding_fleet;
      var key = sn.planet_id + '|' + fleet;
      if (mem.key !== key) {
        mem = freshMem();
        mem.key = key; mem.planet = sn.planet_id; mem.fleet = fleet;
        mem.startDead = destroyedIds(sn);
        oddsMemo = {};
      }
      mem.ended = null;
      mem.owner = sn.owner || mem.owner;
      mem.ownerName = sn.owner_name ? str(sn.owner_name) : mem.ownerName;
      mem.raider = sn.raider_id || mem.raider;
      mem.raiderName = sn.raider_name ? str(sn.raider_name) : mem.raiderName;
      var r = raidReach(sn);
      if (r) mem.reach = r;
      if (num(sn.stored_ore) != null) mem.lastOre = num(sn.stored_ore);
      mem.seat = seatOf(sn);
    } else if (mem.key && !mem.ended) {
      var status = st.raidStatus || sn.raid_status;
      if (isTerminal(status)) mem.ended = { status: status, structs: (sn.structs || []).slice() };
    }
    if (!mem.planet) mem.planet = sn.planet_id;
  }

  // ── The bands ──────────────────────────────────────────────────────────────
  /* Every ambit, always: 'full' (the game's two tile rows), 'seam' (no slots and
   * no structs: the seam row alone) or 'fold' (out of the raid's reach). */
  function bandPlan(sn) {
    if (!sn || sn.sim) { plan = null; return null; }
    track(sn);
    var reach = (raidLive(sn) || mem.ended) ? mem.reach : null;
    var out = {};
    AMBITS.forEach(function (a) {
      var has = (sn.structs || []).some(function (s) { return amb(s) === a; });
      var slots = sn.slots && sn.slots[a] != null ? num(sn.slots[a]) : null;
      if (reach && !reach[a]) out[a] = 'fold';
      else if (slots === 0 && !has) out[a] = 'seam';
      else out[a] = 'full';
    });
    plan = out;
    return out;
  }
  function isFolded(s) { return !!(plan && plan[amb(s)] === 'fold'); }

  function hpWords(s) {
    var h = hpOf(s), m = num(s.max_health);
    return h != null && m ? 'HP ' + h + ' of ' + m : '';
  }
  // Defender's command, planetary, fleet; then the raider's fleet and command —
  // the order the board draws its columns in.
  function drawnRank(s) {
    var col = s.side === 'attacker' ? (s.is_command ? 4 : 3) : (s.is_command ? 0 : (s.category === 'planet' ? 1 : 2));
    return col * 1000 + (num(s.slot) || 0);
  }
  function byDrawn(a, b) { return drawnRank(a) - drawnRank(b) || (str(a.id) < str(b.id) ? -1 : 1); }

  /* One dark strip: the band's name, then each struct as its ref and its HP,
   * each a gridcell named with the slot template. */
  function foldStrip(ambit, sn) {
    var row = el('div', 'rv-amb rv-fold amb fold ' + ambit);
    row.setAttribute('data-ambit', ambit);
    var inner = el('div', 'rv-fold-in');
    inner.appendChild(el('span', 'rv-fold-lbl sui-text-label', NAME[ambit]));
    var list = (sn.structs || []).filter(function (s) { return amb(s) === ambit; }).sort(byDrawn);
    list.forEach(function (s, i) {
      if (i) inner.appendChild(el('span', 'rv-fold-sep', SEP));
      var c = el('span', 'rv-fold-cell sui-text-paragraph' + (s.side === 'attacker' ? ' them' : ''));
      c.setAttribute('data-sid', s.id);
      c.appendChild(sref(s, sn, { owner: false }));
      var hp = hpWords(s);
      if (hp) c.appendChild(el('span', 'rv-fold-hp', ' ' + hp));
      c.addEventListener('click', function () { selectSid(s.id); });
      inner.appendChild(c);
    });
    row.appendChild(inner);
    return row;
  }

  // ── Names (DESIGN §5e: one generated template) ─────────────────────────────
  function cap(w) { return w ? w.charAt(0).toUpperCase() + w.slice(1) : w; }
  function slotName(s, sn) {
    var parts = [word(s, sn), s.id];
    var own = controlled(s.owner) ? 'yours' : (nameOf(s.owner) ? nameOf(s.owner) + "'s" : '');
    if (own) parts.push(own);
    parts.push(cap(amb(s)));
    if (s.destroyed) parts.push('destroyed');
    else if (s.online === false) parts.push('offline');
    var hp = hpWords(s);
    if (hp) parts.push(hp);
    var all = sn.structs || [];
    if (s.protects) {
      var ward = all.filter(function (o) { return o.id === s.protects; })[0];
      if (ward) parts.push('guards ' + word(ward, sn));
    }
    var guards = all.filter(function (o) { return o.protects === s.id && !o.destroyed; });
    if (guards.length) parts.push('guarded by ' + guards.map(function (g) { return word(g, sn); }).join(' and '));
    if (lever && lever.shooter === s.id) parts.push('Attack’s shooter');
    return parts.join(', ');
  }
  function chargeWords(pid) {
    var c = chargeOf(pid);
    return c == null ? '' : nameOf(pid) + ' charge ' + levelOf(c) + ' of 5';
  }
  function gridName(sn, seat) {
    var head = 'Map' + SEP + 'Planet ' + sn.planet_id;
    var who = [];
    var raider = sn.raider_id || (raidLive(sn) ? mem.raider : null);
    if (seat === 'commander') who = [raider, sn.owner];
    else if (raider) who = [sn.owner, raider];
    else who = [sn.owner];
    var bits = who.filter(Boolean).map(chargeWords).filter(Boolean);
    return [head].concat(bits).join('; ');
  }

  // ── The grid: roles, chips, +N, keyboard ──────────────────────────────────
  function gridCells(map) { return Array.prototype.slice.call(map.querySelectorAll('[role=gridcell]')); }
  function cellKey(n) { return n.getAttribute('data-sid') ? 'sid:' + n.getAttribute('data-sid') : 'more:' + n.getAttribute('data-more'); }
  function colOf(n) {
    var cell = n.closest ? n.closest('.rv-cell') : null;
    if (!cell || !cell.parentNode) return 1e6;
    var i = Array.prototype.indexOf.call(cell.parentNode.children, cell);
    var row = cell.parentNode, band = row.parentNode;
    var r = band ? Array.prototype.indexOf.call(band.children, row) : 0;
    return i * 10 + r;
  }
  function bandsOf(map) {
    return Array.prototype.slice.call(map.querySelectorAll('[role=row]')).map(function (row) {
      var cells = Array.prototype.slice.call(row.querySelectorAll('[role=gridcell]'));
      var placed = cells.filter(function (c) { return c.closest('.rv-cell'); });
      var rest = cells.filter(function (c) { return !c.closest('.rv-cell'); });
      placed.sort(function (a, b) { return colOf(a) - colOf(b); });
      return { row: row, cells: placed.concat(rest) };
    }).filter(function (b) { return b.cells.length; });
  }

  function chipFor(s, sn) {
    var R = window.StructsRef;
    var n = R ? R.ordinal(s, sn.structs || []) : null;
    var shooter = lever && lever.shooter === s.id;
    if (n == null && !shooter) return null;
    var chip = el('span', 'rv-ord tag ord' + (shooter ? ' shoot' : ''), n == null ? '⌘↵' : String(n));
    chip.title = s.id;
    chip.setAttribute('aria-hidden', 'true');
    return chip;
  }

  function moreGroups(sn) {
    var groups = {};
    (sn.structs || []).forEach(function (s) {
      if (isFolded(s)) return;
      if (doc.getElementById(ctx.domId('slot', s.id))) return;
      var key = s.side + '|' + amb(s);
      (groups[key] = groups[key] || []).push(s);
    });
    Object.keys(groups).forEach(function (k) { groups[k].sort(byDrawn); });
    return groups;
  }
  function moreHost(side, ambit) {
    var tiles = ctx.tileAnchors ? ctx.tileAnchors() : {};
    return tiles['fleet|' + side + '|' + ambit + '|0'] || tiles['cmd|' + side + '|' + ambit] || null;
  }
  function moreSlot(s, sn, ambit) {
    var c = el('div', 'rv-more-slot slot' + (s.side === 'attacker' ? ' them' : ''));
    c.setAttribute('data-sid', s.id);
    if (ctx.tileUrl) c.style.backgroundImage = 'url("' + ctx.tileUrl(ambit, 2, 'middle') + '")';
    var hud = el('div', 'rv-hudbox');
    var hp = el('div', 'rv-hp');
    var h = hpOf(s), m = num(s.max_health) || 0;
    for (var i = 0; i < m; i++) hp.appendChild(el('span', 'rv-seg' + (i < h ? ' on' : '')));
    hud.appendChild(hp);
    c.appendChild(hud);
    var art = window.StructsRef ? window.StructsRef.art(s) : null;
    if (art) { var img = el('img', 'rv-more-art'); img.src = art; img.alt = ''; c.appendChild(img); }
    var chip = chipFor(s, sn);
    if (chip) c.appendChild(chip);
    c.addEventListener('click', function () { selectSid(s.id); });
    return c;
  }

  function decorate() {
    var sn = snap();
    var map = doc.getElementById('rv-map');
    if (!ctx || !sn || !map || sn.sim) return;
    var hadGridFocus = map.contains(doc.activeElement);
    var seat = seatOf(sn);
    var raidish = raidLive(sn) || !!mem.ended;
    map.setAttribute('role', 'grid');
    map.setAttribute('aria-label', gridName(sn, seat));
    map.classList.toggle('lanes', raidish);
    map.classList.toggle('ntr', raidish && seat === 'spectator');
    Array.prototype.forEach.call(map.querySelectorAll('.rv-row, .rv-cell, .rv-mount'), function (n) { n.setAttribute('role', 'none'); });
    Array.prototype.forEach.call(map.querySelectorAll('.rv-transition, .rv-fog, .rv-band, #rv-defweb, .rv-empty, .rv-fold-lbl, .rv-fold-sep'), function (n) {
      n.setAttribute('aria-hidden', 'true');
    });
    Array.prototype.forEach.call(map.querySelectorAll('.rv-amb'), function (row) {
      row.setAttribute('role', 'row');
      row.setAttribute('aria-label', NAME[row.getAttribute('data-ambit')] || '');
    });
    // Old chips and +N go; the board rebuilt or the shooter moved.
    Array.prototype.forEach.call(map.querySelectorAll('.rv-ord, .rv-more, .rv-more-row'), function (n) { n.remove(); });

    (sn.structs || []).forEach(function (s) {
      var wrap = doc.getElementById(ctx.domId('slot', s.id));
      if (!wrap) return;
      wrap.setAttribute('role', 'gridcell');
      wrap.setAttribute('data-sid', s.id);
      wrap.setAttribute('aria-label', slotName(s, sn));
      wrap.classList.add('slot');
      wrap.classList.toggle('them', seat !== 'spectator' && !controlled(s.owner));
      var chip = chipFor(s, sn);
      if (chip) wrap.appendChild(chip);
    });
    Array.prototype.forEach.call(map.querySelectorAll('.rv-fold-cell'), function (c) {
      var s = (sn.structs || []).filter(function (x) { return x.id === c.getAttribute('data-sid'); })[0];
      if (!s) return;
      c.setAttribute('role', 'gridcell');
      c.setAttribute('aria-label', slotName(s, sn));
    });

    // `+N`: the structs the board has no tile for, one cell per side and band.
    var groups = moreGroups(sn);
    Object.keys(groups).forEach(function (key) {
      var side = key.split('|')[0], ambit = key.split('|')[1], list = groups[key];
      var host = moreHost(side, ambit);
      var row = map.querySelector('.rv-amb[data-ambit="' + ambit + '"]');
      if (!host || !row) return;
      var open = !!moreOpen[key];
      var b = el('div', 'rv-more slot more' + (open ? ' open' : ''), open ? '▴' : '+' + list.length);
      b.setAttribute('data-more', key);
      b.setAttribute('role', 'gridcell');
      b.setAttribute('aria-expanded', open ? 'true' : 'false');
      var words = list.map(function (s) { return word(s, sn) + ', ' + s.id; }).join('; ');
      b.setAttribute('aria-label', open
        ? 'Hide ' + list.length + ': ' + list.map(function (s) { return word(s, sn); }).join(', ')
        : list.length + ' more structs' + SEP + NAME[ambit] + (side === 'attacker' ? ' attacker' : '') + ' fleet: ' + words);
      b.addEventListener('click', function (e) { e.stopPropagation(); toggleMore(key); });
      host.appendChild(b);
      if (open) {
        var more = el('div', 'rv-more-row');
        more.setAttribute('data-more-of', key);
        list.forEach(function (s) {
          var c = moreSlot(s, sn, ambit);
          c.setAttribute('role', 'gridcell');
          c.setAttribute('aria-label', slotName(s, sn));
          more.appendChild(c);
        });
        // In flow, after the band's tile rows: it pushes the bands below down.
        row.appendChild(more);
      }
    });
    syncSelection();
    if (hadGridFocus && !map.contains(doc.activeElement)) focusCurrent(true);
  }

  // Stream updates change Structs in place between snapshots. Keep every visible
  // representation current without replacing the focused tile or its controls.
  function refreshCells(id) {
    var sn = snap();
    if (!sn || sn.sim) return;
    doc.querySelectorAll('#rv-map [role="gridcell"][data-sid]').forEach(function (cell) {
      var sid = cell.dataset.sid;
      if (id && sid !== id) return;
      var unit = S().structsById[sid];
      if (!unit) return;
      var label = slotName(unit, sn);
      if (cell.getAttribute('aria-label') !== label) cell.setAttribute('aria-label', label);
      var hp = cell.querySelector('.rv-fold-hp');
      if (hp) {
        var text = ' ' + hpWords(unit);
        if (hp.textContent !== text) hp.textContent = text;
      }
      if (cell.classList.contains('rv-more-slot')) {
        var health = hpOf(unit);
        cell.querySelectorAll('.rv-seg').forEach(function (segment, index) {
          segment.classList.toggle('on', index < health);
        });
      }
    });
  }

  function toggleMore(key) {
    moreOpen[key] = !moreOpen[key];
    focusKey = 'more:' + key;
    decorate();
    focusCurrent();
  }

  /* One mark per state: the game's own focus ring is the selected mark on a
   * board tile; aria-selected says it; `+N` holding the selection carries the
   * held one's chip. */
  function syncSelection() {
    var map = doc.getElementById('rv-map');
    var sn = snap();
    if (!map || !sn) return;
    var sel = S().selectedId || null;
    var cells = gridCells(map);
    cells.forEach(function (c) {
      var on = !!sel && c.getAttribute('data-sid') === sel;
      c.setAttribute('aria-selected', on ? 'true' : 'false');
      c.classList.toggle('sel', on);
    });
    Array.prototype.forEach.call(map.querySelectorAll('.rv-more'), function (b) {
      var key = b.getAttribute('data-more');
      var held = null;
      if (sel && !moreOpen[key]) {
        held = (moreGroups(sn)[key] || []).filter(function (s) { return s.id === sel; })[0] || null;
      }
      b.classList.toggle('sel', !!held);
      b.setAttribute('aria-selected', held ? 'true' : 'false');
      var old = b.querySelector('.rv-ord');
      if (old) old.remove();
      if (held) { var chip = chipFor(held, sn); if (chip) b.appendChild(chip); }
    });
    // The roving tab stop: the cell keyboard focus last held, else the
    // selection, else the first cell in drawn order.
    var keys = cells.map(cellKey);
    if (!focusKey || keys.indexOf(focusKey) < 0) {
      focusKey = sel && keys.indexOf('sid:' + sel) >= 0 ? 'sid:' + sel : null;
      if (!focusKey) {
        var bands = bandsOf(map);
        focusKey = bands.length ? cellKey(bands[0].cells[0]) : null;
      }
    }
    cells.forEach(function (c) { c.setAttribute('tabindex', cellKey(c) === focusKey ? '0' : '-1'); });
  }

  function focusCurrent(preventScroll) {
    var map = doc.getElementById('rv-map');
    if (!map || !focusKey) return;
    var n = gridCells(map).filter(function (c) { return cellKey(c) === focusKey; })[0];
    if (n) {
      gridCells(map).forEach(function (c) { c.setAttribute('tabindex', c === n ? '0' : '-1'); });
      try { n.focus({ preventScroll: !!preventScroll }); } catch (e) { n.focus(); }
    }
  }

  function focusStruct(id, preventScroll) {
    var groups = moreGroups(snap());
    var key = Object.keys(groups).find(function (k) {
      return groups[k].some(function (s) { return s.id === id; });
    });
    if (key && !moreOpen[key]) {
      moreOpen[key] = true;
      decorate();
    }
    focusKey = 'sid:' + id;
    focusCurrent(preventScroll);
  }

  function selectSid(sid) {
    if (!ctx || !sid) return;
    if (S().selectedId === sid) return;          // one key, one effect: Enter selects, never clears
    ctx.selectStruct(sid);
  }
  function activate(cell, shift) {
    var sid = cell.getAttribute('data-sid');
    if (shift && sid) {
      invoke('mcp_dossier_window', { kind: 'struct', id: sid }).catch(function () {});
      return;
    }
    if (cell.getAttribute('data-more')) { toggleMore(cell.getAttribute('data-more')); return; }
    if (!sid) return;
    // An armed action (Attack, Guard) takes the slot as its target, exactly as
    // a click on the tile does.
    if (S().pending && cell.parentNode && cell.classList.contains('rv-struct-wrap')) {
      cell.parentNode.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      return;
    }
    selectSid(sid);
  }

  function onKey(e) {
    var map = doc.getElementById('rv-map');
    var cell = e.target && e.target.closest ? e.target.closest('[role=gridcell]') : null;
    if (!map || !cell || !map.contains(cell)) return;
    var k = e.key;
    if (k === 'Enter' || k === ' ' || k === 'Spacebar') {
      e.preventDefault();
      activate(cell, e.shiftKey && k === 'Enter');
      return;
    }
    if (k === 'Escape') {
      var open = Object.keys(moreOpen).filter(function (x) { return moreOpen[x]; });
      if (open.length) { moreOpen = {}; focusKey = 'more:' + open[0]; decorate(); focusCurrent(); }
      return;
    }
    var bands = bandsOf(map);
    var bi = -1, ci = -1;
    bands.forEach(function (b, i) { var j = b.cells.indexOf(cell); if (j >= 0) { bi = i; ci = j; } });
    if (bi < 0) return;
    var next = null;
    if (k === 'ArrowRight') next = bands[bi].cells[Math.min(ci + 1, bands[bi].cells.length - 1)];
    else if (k === 'ArrowLeft') next = bands[bi].cells[Math.max(ci - 1, 0)];
    else if (k === 'Home') next = bands[bi].cells[0];
    else if (k === 'End') next = bands[bi].cells[bands[bi].cells.length - 1];
    else if (k === 'ArrowDown' || k === 'ArrowUp') {
      var to = bands[bi + (k === 'ArrowDown' ? 1 : -1)];
      if (to) next = to.cells[Math.min(ci, to.cells.length - 1)];
      else next = cell;
    } else return;
    e.preventDefault();
    if (!next) return;
    focusKey = cellKey(next);
    focusCurrent();
  }

  // ── Reads the readout needs (each optional: a failed read leaves its row out)
  function refreshExt() {
    var sn = snap();
    if (!sn || sn.sim || (!raidLive(sn) && !mem.ended)) return;
    var now = Date.now();
    function read(key, cmd, args, ms, apply) {
      if (ext.busy[key] || now - (ext[key + 'At'] || 0) < ms) return;
      ext.busy[key] = true;
      ext[key + 'At'] = now;
      invoke(cmd, args).then(function (v) { apply(v); }, function () {})
        .then(function () { ext.busy[key] = false; ext.done[key] = true; render(); });
    }
    read('prices', 'mcp_board_prices', {}, 60000, function (v) { ext.prices = v && Array.isArray(v.rows) ? v.rows : null; });
    if (seatOf(sn) === 'commander') {
      read('rate', 'list_hash_tasks', {}, 15000, function (v) {
        var t = ((v && v.tasks) || []).filter(function (x) {
          return /raid/i.test(str(x.task_type)) && x.target_id === sn.planet_id && num(x.hashrate) > 0;
        })[0];
        ext.rate = t ? num(t.hashrate) * 1000 : null;     // the hasher reports hashes per millisecond
      });
    }
    if (seatOf(sn) === 'defender') {
      read('response', 'mcp_orders_status', {}, 30000, function (v) {
        var r = ((v && v.orders) || []).filter(function (o) { return o.id === 'response'; })[0];
        ext.response = r ? { on: !!r.on, autonomy: str(r.autonomy) } : null;
      });
    }
  }
  /* Board prices (mcp_board_prices rows {item, alpha}), read the way
   * SimRaid's price book reads them: ore → α, and a struct by `struct:<type
   * id>` or its type name. */
  function orePrice() {
    var hit = (ext.prices || []).filter(function (r) {
      return /^ore(?:to)?(?:alpha)?$/.test(str(r && r.item).toLowerCase().replace(/[^a-z]/g, ''));
    })[0];
    return hit ? num(hit.alpha) : null;
  }
  function structPrice(s) {
    var id = str(s.type_id), name = str(s.type_name);
    var hit = (ext.prices || []).filter(function (r) {
      var k = str(r && r.item).trim();
      var m = /^(?:struct|type)[:\s]*(\d+)$/i.exec(k);
      return (m && m[1] === id) || k === id || (name && k === name);
    })[0];
    return hit ? num(hit.alpha) : null;
  }

  // ── Time words (DESIGN §8c "A wait in time") ──────────────────────────────
  function secs(blocks) { return Math.max(0, Math.round(blocks * BLOCK_S)); }
  function halfMin(s) { var m = Math.round(s / 30) / 2; return m % 1 ? m.toFixed(1) : String(m); }
  function waitOne(blocks) { var s = secs(blocks); return s < 60 ? '~' + s + ' s' : '~' + halfMin(s) + ' min'; }
  function waitRange(a, b) {
    var sa = secs(a), sb = secs(b);
    return sb < 120 ? '~' + sa + '–' + sb + ' s' : '~' + halfMin(sa) + '–' + halfMin(sb) + ' min';
  }

  // ── The gate (DESIGN §8b: the defender's Command Ship offline, destroyed or
  // absent, or their fleet off station) ───────────────────────────────────────
  function gateOf(sn) {
    var cs = defCS(sn), secure = sn.owner_defenses_secure;
    if (secure === true) return { open: false, word: 'shields up', cs: cs };
    if (cs && cs.destroyed) return { open: true, locked: true, word: 'window locked', cs: cs };
    if (cs && cs.online === false) return { open: true, offline: true, word: 'window open', cs: cs };
    if (!cs && secure === false) return { open: true, away: true, word: 'window open' };
    if (secure === false) return { open: true, word: 'window open', cs: cs };
    return { open: null, cs: cs };
  }

  // ── The Simulator's raid runs (simraid.js) ────────────────────────────────
  // One engine prints every number below: the proof's difficulty and done
  // range, the odds of 20, Net. The seed is the raid's own (planet and raid
  // clock), so the Simulator opened on this raid reproduces the same n.
  function SR() { var x = window.SimRaid; return x && typeof x.run === 'function' ? x : null; }
  function seedOf(sn) {
    var carry = sn.simraid || {};
    return carry.seed != null ? str(carry.seed) : str(sn.planet_id) + '@' + (num(sn.block_start_raid) || 0);
  }
  function simSeat(seat) { return seat === 'defender' ? 'defender' : 'attacker'; }
  function simOpts(sn, seat, extra) {
    var o = { runs: RUNS, seed: seedOf(sn), seat: simSeat(seat), block_secs: BLOCK_S };
    if (ext.prices) o.prices = ext.prices;
    if (seat === 'commander' && ext.rate) o.hash_rate = ext.rate;
    if (seat === 'defender') {
      // The defender is this seat. Response on auto answers every scan; else
      // the one watching is awake now.
      var R = ext.response;
      o.defender = R && R.on && R.autonomy === 'auto' ? { mode: 'auto' } : { mode: 'human', awake_at: height() };
    }
    return Object.assign(o, extra || {});
  }
  function runSim(sn, seat, extra, tag) {
    var E = SR();
    if (!E || !sn) return null;
    var opts = simOpts(sn, seat, extra);
    var k = (tag || 'now') + '|' + sn.planet_id + '|' + (sn.fetched_at_ms || '') + '|' + height() + '|'
      + JSON.stringify(S().liveHealth || {}) + '|' + JSON.stringify(opts);
    if (Object.prototype.hasOwnProperty.call(oddsMemo, k)) return oddsMemo[k];
    // SimRaid reads its extra inputs (capacity, load, fleet away, the
    // defender's reaction) from a `sim` block. raidview.js reads `sim` as the
    // Battle Simulator's flag, so the Map carries that block as `simraid`.
    var input = sn.simraid ? Object.assign({}, sn, { sim: sn.simraid }) : sn;
    var r = null;
    try { r = E.run(input, opts); } catch (e) { r = null; }
    var out = r ? {
      n: num(r.lands_first), of: num(r.of) || RUNS, seed: opts.seed,
      net: num(r.net_alpha), atRisk: num(r.at_risk_alpha),
      proof: r.proof || null, losses: r.losses || [], gaps: r.gaps || [],
    } : null;
    oddsMemo[k] = out;
    return out;
  }
  function hasOdds(o) { return !!(o && o.n != null); }
  /* A copy of the snapshot with what one shot changes (live health folded in). */
  function withStructs(sn, patches) {
    var copy = Object.assign({}, sn);
    copy.structs = (sn.structs || []).map(function (s) {
      var base = Object.assign({}, s, { health: hpOf(s) });
      return patches[s.id] ? Object.assign(base, patches[s.id]) : base;
    });
    return copy;
  }

  /* The proof line: difficulty at the raid clock's age against the live shield;
   * the done range only from a real hash rate (our own raid task's). */
  function proofOf(sn, seat, g, o) {
    if (!g.open) return null;
    var start = num(sn.block_start_raid) || 0, h = height();
    if (!start || !h || h < start) return null;
    var E = SR();
    if (!E) return null;
    var st = S();
    var range = num(st.planetaryShield != null ? st.planetaryShield : sn.planetary_shield) || 0;
    var age = h - start;
    var out = { start: start, h: h, age: age, range: range, d: E.difficulty(age, range), done: null };
    if (seat === 'commander' && ext.rate) {
      out.done = (o && o.proof && o.proof.done) || E.doneRange({ shield: range, clock_start: start, from: h + 1, hash_rate: ext.rate, block_secs: BLOCK_S });
    }
    return out;
  }

  // ── Levers ─────────────────────────────────────────────────────────────────
  function reaches(shooter, target) {
    var t = typeRec(shooter);
    var list = ctx && ctx.ambitsOfMask ? ctx.ambitsOfMask(t.primary_weapon_ambits) : [];
    return ctx && ctx.ambitsContain ? ctx.ambitsContain(list, target.ambit, shooter.ambit) : false;
  }
  function damage(shooter) { return num(typeRec(shooter).primary_weapon_damage) || 0; }
  function shotCost(shooter) { return num(typeRec(shooter).primary_weapon_charge) || 0; }
  function counterOf(target, shooter) {
    var t = typeRec(target);
    return num(amb(target) === amb(shooter) ? t.counter_attack_same_ambit : t.counter_attack) || 0;
  }
  function readyAt(pid, cost) {
    var c = chargeOf(pid);
    if (c == null) return null;
    for (var b = 0; b < 64; b++) if (sufficient(c + b, cost)) return height() + b;
    return null;
  }
  /* The first ready defender in the target's ambit takes the volley (§8b). */
  function blockerOf(sn, target) {
    return (sn.structs || []).filter(function (o) {
      return o.protects === target.id && !o.destroyed && o.online !== false && amb(o) === amb(target);
    })[0] || null;
  }
  function pickShooter(sn, side, target, mustKill) {
    var hp = hpOf(target);
    var cand = (sn.structs || []).filter(function (s) {
      return s.side === side && controlled(s.owner) && !s.destroyed && s.online !== false && s.built !== false
        && reaches(s, target) && damage(s) > 0 && (!mustKill || damage(s) >= hp);
    });
    // A plan never puts a counter on the gate's own Command Ship unless nothing else can shoot.
    // The healthiest hull first (it survives a counter), then slot order — SimRaid's own pick.
    cand.sort(function (a, b) {
      return (a.is_command ? 1 : 0) - (b.is_command ? 1 : 0) || (hpOf(b) || 0) - (hpOf(a) || 0) || (num(a.slot) || 0) - (num(b.slot) || 0);
    });
    return cand[0] || null;
  }
  function shotLabel(sn, target, shooter) {
    var h = hpOf(target), after = Math.max(0, h - damage(shooter));
    // A shot that waits for charge prints the battery it will have then.
    var c = chargeOf(shooter.owner), ready = readyAt(shooter.owner, shotCost(shooter));
    if (c != null && ready != null && ready > height()) c += ready - height();
    var numbered = window.StructsRef && window.StructsRef.ordinal(shooter, sn.structs || []) != null;
    return 'Attack ' + word(target, sn) + ' ' + target.id + SEP + word(shooter, sn) + (numbered ? ', ' : ' ') + shooter.id
      + SEP + 'HP ' + h + NB + '→' + NB + after
      + (c == null ? '' : SEP + 'charge ' + nameOf(shooter.owner) + ' ' + levelOf(c) + NB + '→' + NB + '0');
  }
  function fire(target, shooter, label) {
    if (!ctx || !ctx.act) return;
    ctx.act(shooter, 'attack', { attacker_id: shooter.id, target_id: target.id, weapon: 'primary' }, label, { cost: shotCost(shooter) });
  }

  /* Commander: the lock — the shot that kills the gate's Command Ship while it
   * is offline, priced by the Simulator's 'lock' runs. */
  function lockLever(sn, g, o) {
    if (!g.offline || !g.cs || !hasOdds(o) || o.net == null) return null;
    var shooter = pickShooter(sn, 'attacker', g.cs, true);
    if (!shooter) return null;
    var after = runSim(sn, 'commander', { plan: 'lock' }, 'lock');
    if (!hasOdds(after) || after.net == null) return null;
    return {
      shooter: shooter, target: g.cs, label: shotLabel(sn, g.cs, shooter), ready: readyAt(shooter.owner, shotCost(shooter)),
      price: 'locks the window' + SEP + 'lands first ' + o.n + NB + '→' + NB + after.n + ' of ' + after.of
        + SEP + 'Net ~' + commas(o.net) + NB + '→' + NB + '~' + commas(after.net) + ' α',
    };
  }
  /* Defender: one shot at the raider's Command Ship (or first at its
   * same-ambit blocker), as Response fires it; priced as the α at risk it
   * saves less the shooter, should the counter kill it. */
  function defendLever(sn, o) {
    var cs = atkCS(sn);
    if (!cs || cs.destroyed || !hasOdds(o) || o.atRisk == null) return null;
    var target = blockerOf(sn, cs) || cs;
    var shooter = pickShooter(sn, 'defender', target, false);
    if (!shooter || (shooter.is_command && damage(shooter) < hpOf(target))) return null;
    var h = hpOf(target), hAfter = Math.max(0, h - damage(shooter));
    var counter = hAfter > 0 ? counterOf(target, shooter) : 0;   // a killing shot draws no target counter
    var sh = hpOf(shooter), shAfter = Math.max(0, sh - counter);
    var patch = {};
    patch[target.id] = hAfter === 0 ? { health: 0, destroyed: true } : { health: hAfter };
    if (counter) patch[shooter.id] = shAfter === 0 ? { health: 0, destroyed: true } : { health: shAfter };
    var next = withStructs(sn, patch);
    next.owner_last_action = height();            // the shot spends the owner's battery
    next.owner_charge = 0;
    var after = runSim(next, 'defender', null, 'defend:' + shooter.id + '>' + target.id);
    if (!hasOdds(after) || after.atRisk == null) return null;
    var lost = 0;
    if (shAfter === 0) { lost = structPrice(shooter); if (lost == null) return null; }
    var net = o.atRisk - after.atRisk - lost;
    var ready = readyAt(shooter.owner, shotCost(shooter));
    var bits = [];
    if (ready != null && ready > height()) bits.push('at ' + commas(ready) + SEP + 'in ' + waitOne(ready - height()));
    var R = ext.response;
    var auto = !!(R && R.on && R.autonomy === 'auto');
    if (auto) bits.push('or Response fires it by ~' + commas(Math.max(ready || height(), height()) + RESPONSE_SCAN_BLOCKS));
    bits.push(hAfter === 0 && target === cs ? 'ends the raid' : 'lands ' + o.n + NB + '→' + NB + after.n + ' of ' + after.of);
    bits.push('Net ~' + commas(net) + ' α');
    return {
      shooter: shooter, target: target, label: shotLabel(sn, target, shooter), ready: ready, price: bits.join(SEP),
      counter: counter ? 'countered' + SEP + word(shooter, sn) + ' HP ' + sh + NB + '→' + NB + shAfter : null,
      // An advise (or unknown-off) Response waits: what waiting costs, unsigned.
      waiting: R && !auto ? 'waiting' + SEP + '~' + commas(o.atRisk) + ' α at risk' : null,
    };
  }

  function leverRow(L, filled, sn) {
    var row = el('div', 'lev');
    var live = L.ready == null || L.ready <= height();
    var b = el('button', 'sui-screen-btn' + (filled && live ? ' sui-mod-primary' : '') + (live ? '' : ' sui-mod-disabled'));
    b.type = 'button';
    b.textContent = L.label + (filled && live ? ' ⌘↵' : '');
    if (!live) {
      b.setAttribute('aria-disabled', 'true');
      b.setAttribute('aria-label', L.label + ', available at block ' + commas(L.ready));
    } else {
      b.addEventListener('click', function () { fire(L.target, L.shooter, L.label); });
    }
    row.appendChild(b);
    row.appendChild(el('span', 's2', L.price));
    return row;
  }

  // ── The readout ────────────────────────────────────────────────────────────
  function line(cls, parts) {
    var p = el('p', cls);
    parts.filter(function (x) { return x != null && x !== ''; }).forEach(function (x, i) {
      if (i) p.appendChild(doc.createTextNode(SEP));
      p.appendChild(typeof x === 'string' ? doc.createTextNode(x) : x);
    });
    return p;
  }
  function frag(nodes) {
    var span = el('span', 'nw');
    nodes.forEach(function (n) { span.appendChild(typeof n === 'string' ? doc.createTextNode(n) : n); });
    return span;
  }
  function headParts(sn, seat, g) {
    var parts = [seat === 'defender' ? 'Raid on us' : 'Raid ' + sn.planet_id];
    if (g.word) parts.push(g.word);
    var cs = g.cs;
    if (g.open === false && cs) parts.push(frag([sref(cs, sn), ' online']), 'on station');
    else if (g.offline && cs) {
      parts.push(frag([sref(cs, sn), ' offline']));
      var hp = hpWords(cs);
      if (hp) parts.push(hp);
    } else if (g.away) parts.push('fleet away');
    return parts;
  }
  function oddsLine(seat, o, locked) {
    var words = seat === 'defender' ? 'the raid lands in ' : (locked ? 'lands first in ' : 'proof lands first in ');
    var p = el('p', 'odds sui-text-display', words + o.n + ' of ' + o.of);
    if (mem.wasOdds != null && mem.wasOdds !== o.n) {
      p.classList.add('chg');
      p.appendChild(el('span', 'was', SEP + 'was ' + mem.wasOdds));
    }
    return p;
  }
  /* The scoreboard's two sides (redesign D): who, then their battery in
   * words. Left is you (or the defender, for a spectator), right is them. */
  function sides(sn, seat) {
    var raider = sn.raider_id || mem.raider;
    var L = el('div', 'sb-l'), R = el('div', 'sb-r');
    if (!raider) return [L, R];
    var left, right, lp, rp;
    if (seat === 'spectator') {
      left = ['Defender', nameOf(sn.owner)]; lp = sn.owner;
      right = ['Attacker', nameOf(raider)]; rp = raider;
    } else {
      lp = seat === 'commander' ? raider : sn.owner; rp = seat === 'commander' ? sn.owner : raider;
      left = ['You', nameOf(lp)];
      right = ['Them', nameOf(rp)].concat(seat === 'defender' && (S().raidingFleet || mem.fleet) ? ['fleet ' + (S().raidingFleet || mem.fleet)] : []);
    }
    L.appendChild(el('p', 'who sui-text-label', left.join(SEP)));
    R.appendChild(el('p', 'who sui-text-label', right.join(SEP)));
    [[L, lp], [R, rp]].forEach(function (x) {
      var c = chargeOf(x[1]);
      if (c != null) x[0].appendChild(el('p', 's2 sui-text-paragraph', 'charge ' + levelOf(c) + ' of 5'));
    });
    return [L, R];
  }

  /* The raid's end (r24 6A, P1:1 = S2:4's grammar): the band, the head, then the
   * payoff as three beats in CANON's order (ore taken · the contest while one runs ·
   * the one Next line), Broke · by our fire, and his own act in its own group. Ore
   * is ore: never priced in α (CANON r6). Focus lands once on `After action ›`. */
  function endBand(sn, seat, box) {
    var e = mem.ended, st = e.status;
    var won = st === 'raidSuccessful';
    var P = window.Payoff, W = P && P.words;
    var bandWord = { raidSuccessful: 'Raid landed', attackerDefeated: 'Attacker defeated', attackerRetreated: 'Attacker left', demilitarized: 'Raid voided' }[st];
    var outcome = { raidSuccessful: 'landed', attackerDefeated: 'attacker defeated', attackerRetreated: 'attacker left', demilitarized: 'voided' }[st];
    box.classList.add('end');
    if (seat === 'spectator') {
      var winner = won ? nameOf(mem.raider) : (st === 'attackerDefeated' ? nameOf(mem.owner) : '');
      bandWord = winner ? winner + ' wins' : bandWord;
    }
    var bandP = el('p', 'band sui-text-display', bandWord);
    bandP.setAttribute('role', 'status');
    box.appendChild(bandP);
    var lost = lostOf(sn, seat);
    var head = seat === 'spectator' && won ? 'Raid ' + mem.planet + SEP + nameOf(mem.raider) + ' landed' : 'Raid ' + mem.planet + SEP + outcome;
    var hd = [head];
    if (seat === 'commander') {
      if (sn.height != null) hd.push('block ' + commas(sn.height));
      if (mem.raider) hd.push(nameOf(mem.raider));
      if (mem.fleet) hd.push('fleet ' + mem.fleet + (won ? ' home' : ''));
      hd.push(lost.words);
    }
    box.appendChild(line('hd sui-text-paragraph', hd));
    var ore = won ? mem.lastOre : 0;
    var emptied = won && sn.stored_ore != null && Number(sn.stored_ore) === 0;
    var beats = el('ul', 'p1-beats');
    beats.setAttribute('aria-label', 'What the landing won');
    if (ore != null && (won || seat !== 'commander')) {
      // Payoff's words when it has loaded; the same words until then.
      var taken = W ? W.oreTaken(ore, emptied, 'his') : commas(ore) + ' ore taken' + (emptied ? SEP + 'his store emptied' : '');
      var li = el('li', 'odds sui-text-display', taken);
      if (won && ore && seat !== 'defender') li.appendChild(el('span', 'hint', SEP + nameOf(mem.owner) + ' −' + commas(ore)));
      beats.appendChild(li);
    }
    if (beats.firstChild) box.appendChild(beats);
    // The kill is a headline (DESIGN §8c r22): Broke · by our fire, with what it means.
    var structs = (e.structs || []).concat(sn.structs || []);
    var killed = structs.filter(function (s) { return s.is_command && s.destroyed && !mem.startDead[s.id]; })[0];
    if (killed) {
      var broke = el('div', 'p1-broke');
      broke.setAttribute('role', 'group');
      broke.setAttribute('aria-label', seat === 'defender' ? 'Broke, by their fire' : 'Broke, by our fire');
      broke.appendChild(line('odds sui-text-display', [frag([sref(killed, sn), ' destroyed']), seat === 'commander' && won ? 'he can\'t shut the window' : null, seat === 'commander' ? lost.words : null]));
      box.appendChild(broke);
    } else if (seat === 'defender') {
      box.appendChild(line('s2 sui-text-paragraph', [lost.words]));
    }
    if (seat !== 'commander' || !won) return;
    // The one Next line (S2:4): the raider's queue and its pace, read once; and his
    // own act during the raid in its own group, never under our fire.
    var next = box.appendChild(el('p', 's2 sui-text-paragraph p1-next'));
    var own = box.appendChild(el('div', 'p1-own'));
    own.setAttribute('role', 'group');
    own.setAttribute('aria-label', 'His own act');
    var doors = box.appendChild(el('p', 'p1-doors'));
    var aa = doors.appendChild(el('a', 'door', 'After action '));
    aa.href = 'javascript:void(0)';
    aa.appendChild(el('span', 'opn v-dir', '›')).setAttribute('aria-hidden', 'true');
    aa.setAttribute('data-after', mem.planet || '');
    aa.addEventListener('click', function (ev) { ev.preventDefault(); withPayoff(function (PO) { PO.open(mem.planet); }); });
    endReads(next, own);
    // Focus lands once on After action ›, after the band's polite status (CANON r7).
    if (!mem.afterFocused) {
      mem.afterFocused = true;
      setTimeout(function () { try { aa.focus({ preventScroll: true }); } catch (x) { try { aa.focus(); } catch (y) { /* gone */ } } }, 0);
    }
  }
  /* payoff.js (the words and the reads) loads on demand, only in the raid window
   * itself: a framed card (embed=1) never draws an end band, so it never loads it. */
  var payoffLoading = null;
  function withPayoff(cb) {
    if (window.Payoff) { cb(window.Payoff); return; }
    if (doc.documentElement.hasAttribute('data-embed')) return;
    if (!payoffLoading) {
      payoffLoading = [];
      var sc = doc.createElement('script');
      sc.src = 'payoff.js';
      sc.onload = function () { var q = payoffLoading; payoffLoading = null; q.forEach(function (f) { if (window.Payoff) f(window.Payoff); }); };
      doc.head.appendChild(sc);
    }
    payoffLoading.push(cb);
  }
  /* The raider's queue and the planet's erasures, read once per raid end (Payoff.landing). */
  function endReads(next, own) {
    var fill = function (P) {
      var r = mem.endRead, W = P.words;
      if (!r) return;
      next.textContent = '';
      var q = r.queue != null ? W.queue(r.queue, r.refineries) : null;
      if (q) {
        next.appendChild(doc.createTextNode('Next' + SEP + q + SEP));
        var d = next.appendChild(el('a', 'door', 'Refining pace '));
        d.href = 'javascript:void(0)';
        d.appendChild(el('span', 'opn v-dir', '›')).setAttribute('aria-hidden', 'true');
        d.addEventListener('click', function (ev) { ev.preventDefault(); P.goCommand('power', 'harvest'); });
        if (r.queue) next.appendChild(el('span', 'pill warn', 'raidable: ' + nameOf(mem.raider) + ' now holds ' + commas(r.queue) + ' ore'));
      }
      own.textContent = '';
      (r.own || []).forEach(function (x) {
        var w = W.ownAct(x, r.block_ms);
        if (w) own.appendChild(line('s2 sui-text-paragraph', ['His own act', w]));
      });
    };
    withPayoff(function (P) {
      if (mem.endRead) { fill(P); return; }
      if (mem.endReading || !mem.planet) return;
      mem.endReading = true;
      P.landing(mem.planet, mem.raider).then(function (r) { mem.endRead = r; fill(P); });
    });
  }
  function lostOf(sn, seat) {
    var mineSide = seat === 'commander' ? 'attacker' : 'defender';
    var dead = (sn.structs || []).concat((mem.ended && mem.ended.structs) || []).filter(function (s) {
      return s.side === mineSide && s.destroyed && !mem.startDead[s.id];
    });
    var seen = {}, list = [];
    dead.forEach(function (s) { if (!seen[s.id]) { seen[s.id] = true; list.push(s); } });
    if (!list.length) return { words: 'lost none', priced: 0 };
    var priced = 0;
    list.forEach(function (s) { var v = structPrice(s); priced = priced == null || v == null ? null : priced + v; });
    return { words: 'lost ' + list.map(function (s) { return word(s, sn); }).join(', '), priced: priced };
  }

  var lastSays = '';
  function say(text) {
    var live = doc.getElementById('rv-race-live');
    if (!live || !text || text === lastSays) return;
    lastSays = text;
    live.textContent = text;
  }

  /* Re-render the readout; the lever's shooter wears the filled chip on the
   * map, so a change of shooter redraws the chips too. */
  function render() {
    var before = lever && lever.shooter;
    renderRace();
    if ((lever && lever.shooter) !== before) decorate();
  }
  function renderRace() {
    var box = doc.getElementById('rv-race');
    var mv = doc.getElementById('rv-move');
    var sn = snap();
    if (!box) return;
    box.innerHTML = '';
    box.className = 'race';
    // Your move lives in the bar under the board (redesign D); it shows only
    // when there is a move to show.
    if (mv) { mv.innerHTML = ''; mv.className = 'race-move hidden'; }
    var mvBox = mv || box;
    lever = null;
    // A Terminal card (`embed=1`) frames the board alone: no readout, no reads.
    var embedded = doc.documentElement.hasAttribute('data-embed');
    if (!ctx || !sn || sn.sim || embedded) { box.classList.add('hidden'); return; }
    track(sn);
    var live = raidLive(sn);
    if (!live && !mem.ended) { box.classList.add('hidden'); return; }
    refreshExt();
    var seat = mem.seat || seatOf(sn);
    if (seat === 'spectator') box.classList.add('ntr');
    if (seat === 'defender') box.classList.add('def');
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', seat === 'defender' ? 'Raid on us, ' + (mem.planet || sn.planet_id) : 'Raid on ' + (mem.planet || sn.planet_id));

    if (!live) { endBand(sn, seat, box); return; }

    var g = gateOf(sn);
    // The scoreboard: you · the race · them. The race column leads with the
    // gate, then the odds (the headline), the proof, the threat.
    var side = sides(sn, seat);
    var mid = el('div', 'sb-c');
    box.appendChild(side[0]);
    box.appendChild(mid);
    box.appendChild(side[1]);
    mid.appendChild(line('hd sui-text-paragraph', headParts(sn, seat, g)));

    // Proof odds only while the gate is open; the defender's odds are the raid's.
    // Not before this seat's reads have answered: odds run on a guessed rate
    // and then corrected would read as an odds change.
    var settled = ext.done.prices && (seat !== 'commander' || ext.done.rate) && (seat !== 'defender' || ext.done.response);
    var o = settled && (g.open || seat === 'defender') ? runSim(sn, seat) : null;
    if (!hasOdds(o)) o = null;
    var pr = proofOf(sn, seat, g, o);
    if (o) {
      if (!mem.firstOdds) mem.firstOdds = o;
      if (mem.lastOdds && mem.lastOdds.n !== o.n) mem.wasOdds = mem.lastOdds.n;
      mem.lastOdds = o;
    }
    var net = seat === 'commander' && o ? o.net : null;
    if (net != null && mem.firstNet == null) mem.firstNet = net;

    var pl = null;
    if (pr) {
      pl = el('div', 'pl sui-text-paragraph');
      if (pr.done) {
        var total = Math.max(1, pr.done.to - pr.start), tickAt = (pr.done.from - pr.start) / total;
        var bar = el('span', 'pr');
        bar.setAttribute('role', 'img');
        bar.setAttribute('aria-label', 'Raid clock ' + pr.age + ' of ' + total + ' blocks; proof done between blocks '
          + commas(pr.done.from) + ' and ' + commas(pr.done.to));
        var trackEl = el('i');
        var fill = el('b');
        fill.style.width = Math.min(100, Math.round(pr.age / total * 100)) + '%';
        var tick = el('u');
        tick.style.left = Math.min(100, Math.round(tickAt * 100)) + '%';
        trackEl.appendChild(fill); trackEl.appendChild(tick);
        bar.appendChild(trackEl);
        bar.appendChild(el('span', 'n', pr.age + ' of ' + total + ' blocks'));
        pl.appendChild(bar);
      }
      var words = ['proof', 'difficulty ' + pr.d];
      if (pr.done) {
        words.push('done ~' + commas(pr.done.from) + '–' + commas(pr.done.to));
        words.push('in ' + waitRange(Math.max(0, pr.done.from - pr.h), Math.max(0, pr.done.to - pr.h)));
      }
      if (net != null) words.push('Net ~' + commas(net) + ' α');
      pl.appendChild(line('w', words));
    }

    // The threat: what truly races the proof, only when its actor can do it now.
    var threat = null;
    if (seat !== 'defender' && g.offline && g.cs) {
      var oc = chargeOf(sn.owner), need = num(typeRec(g.cs).activate_charge) || 2;
      if (oc != null && sufficient(oc, need) && sn.owner_overloaded === false) {
        var threat = line('pill' + (seat === 'commander' ? ' them' : '') + ' sui-text-paragraph',
          [frag([sref(g.cs, sn), ' can reactivate']), 'charge ' + levelOf(oc) + ' of 5']);
      }
    }

    if (o) mid.appendChild(oddsLine(seat, o, g.locked));
    if (pl) mid.appendChild(pl);
    if (threat) mid.appendChild(threat);

    if (seat === 'commander') {
      var L = lockLever(sn, g, o);
      if (L) { lever = { shooter: L.shooter.id }; mvBox.appendChild(leverRow(L, true, sn)); }
    } else if (seat === 'defender') {
      var D = defendLever(sn, o);
      if (D) {
        lever = { shooter: D.shooter.id };
        mvBox.appendChild(leverRow(D, true, sn));
        if (D.counter) mvBox.appendChild(el('p', 's2 sui-text-paragraph', D.counter));
        if (D.waiting) mvBox.appendChild(el('p', 's2 sui-text-paragraph', D.waiting));
      }
    }
    if (mv && mv.firstChild) mv.classList.remove('hidden');

    var says = [box.querySelector('.hd') ? box.querySelector('.hd').textContent : ''];
    var oddsN = box.querySelector('.odds');
    if (oddsN && oddsN.classList.contains('chg')) says = [oddsN.textContent.replace(/ · was \d+$/, '')];
    say(says.join('. '));
  }

  /* ⌘↵ / Ctrl+Enter signs the filled lever (one press, one shot). */
  function onGlobalKey(e) {
    if (e.key !== 'Enter' || !(e.metaKey || e.ctrlKey)) return;
    var t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    var b = doc.querySelector('#rv-move .lev .sui-screen-btn.sui-mod-primary, #rv-race .lev .sui-screen-btn.sui-mod-primary');
    if (!b) return;
    e.preventDefault();
    b.click();
  }

  function attach(c) {
    ctx = c;
    var params = new URLSearchParams(location.search || '');
    var planet = params.get('planet'), fleet = params.get('fleet');
    if (!params.get('sim') && (planet || fleet)) doc.title = 'Map' + SEP + (planet ? 'Planet ' + planet : 'Fleet ' + fleet);
    var map = doc.getElementById('rv-map');
    if (map) {
      map.addEventListener('keydown', onKey);
      map.addEventListener('focusin', function (e) {
        var cell = e.target && e.target.closest ? e.target.closest('[role=gridcell]') : null;
        if (cell) focusKey = cellKey(cell);
      });
    }
    doc.addEventListener('keydown', onGlobalKey);
    window.addEventListener('resize', unzoom);
    // The board zooms to fit (setBoardScale); the Map's words on it (fold
    // strips, chips, `+N`) are read at 1:1, so they carry the inverse.
    if (map && window.MutationObserver) {
      new MutationObserver(unzoom).observe(map, { attributes: true, attributeFilter: ['style'] });
    }
  }
  function unzoom() {
    var map = doc.getElementById('rv-map');
    if (!map) return;
    var z = parseFloat(map.style.zoom) || 1;
    var u = Math.max(1, 1 / z);
    var v = String(u);
    if (map.style.getPropertyValue('--rv-unzoom') !== v) map.style.setProperty('--rv-unzoom', v);
    foldWidth(map, z * u);
  }
  /* A folded band's words stay inside the part of the board you can see
   * (redesign D): the strip is sticky at the left edge and no wider than the
   * view, in its own (zoomed) units. It ran off the window's edge and under
   * the location chip when the board was wider than the window. */
  function foldWidth(map, scale) {
    var sc = doc.getElementById('rv-scroll');
    if (!sc || !map) return;
    var cs = window.getComputedStyle ? window.getComputedStyle(sc) : null;
    var pad = cs ? (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0) : 0;
    var w = Math.max(0, sc.clientWidth - pad) / (scale || 1);
    var v = Math.floor(w) + 'px';
    if (w > 0 && map.style.getPropertyValue('--rv-fold-w') !== v) map.style.setProperty('--rv-fold-w', v);
  }

  window.RaidMap = {
    attach: attach,
    bandPlan: bandPlan,
    foldStrip: foldStrip,
    isFolded: isFolded,
    decorate: decorate,
    refreshCells: refreshCells,
    syncSelection: syncSelection,
    focusStruct: focusStruct,
    render: render,
    // Pure pieces, for the harness.
    waitRange: waitRange,
    waitOne: waitOne,
    gateOf: gateOf,
    seatOf: seatOf,
    slotName: slotName,
    _mem: function () { return mem; },
    _ext: ext,
    _reset: function () { mem = freshMem(); oddsMemo = {}; moreOpen = {}; focusKey = null; },
  };
})();
