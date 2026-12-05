// The hangar (r24 Phase 6C; board S2 frame 1): Military › Force opens on the
// armada in the game's own sprites, each group on its ambit's ground.
//
//   · Raiders: one ship per raider fleet, drawn as its Command Ship, in a wedge
//     on the space tile; the raiders that are not ready (a hull hit, dark,
//     building, down) are numbered on the sky and named in the key under it,
//     so nothing covers the art. The head says the group in CANON's words:
//     `Raiders 142 · 140 ready · 2 not ready`, and its last 24 h.
//   · Your bay: the primary's fleet, its hulls with HP chunks, and the one act
//     that waits on you here (Needs you's Guard row, signed in place).
//   · Productive: a field of rigs on the land; the plates are the counts.
//   · Decoys: the readiness checks.
//
// Every number is read (viz_wall, mcp_roster, mcp_armada_structs, viz_record);
// one not read is not drawn, never 0. The art is the webapp's (img/structs,
// img/tiles); faces are the players' on-chain portraits (StructsPfp). Names and
// portrait attributes are player text: set as text, portraits validated.
//
//   window.Hangar = { model(input), render(host, opts) → Promise, unmount(host),
//                     wedge(n, rows), state }
(function () {
  'use strict';
  if (window.Hangar) return;

  var doc = document;
  var SEP = ' · ';
  var GROUPS = [['raider', 'Raiders', '⌘1'], ['productive', 'Productive', '⌘2'], ['decoy', 'Decoys', '⌘3']];
  var SKY_ROWS = 11;
  var FIELD_MAX = 36;   // rigs drawn on the Productive field (art; the plates carry the counts)
  var ART = {
    cmd: ['img/structs/cmd-ship/cmd-ship-struct-base.png', 'img/structs/cmd-ship/cmd-ship-top-weapon.png'],
    cmdDmg: ['img/structs/cmd-ship/cmd-ship-struct-dmg.png', 'img/structs/cmd-ship/cmd-ship-top-weapon.png'],
    rig: ['img/structs/extractor/extractor-struct-base.png', 'img/structs/extractor/extractor-top-drill.png'],
    building: ['img/structs/deployment-indicator/deployment-indicator.gif'],
  };
  var TILE = { space: 'img/tiles/space/space-2-2-middle-middle.png', land: 'img/tiles/land/land-2-2-middle-middle.png' };

  var H = { host: null, data: null, readAt: 0, reading: null, model: null };

  // ── Small parts ──────────────────────────────────────────────────────────
  function el(tag, cls, text) {
    var n = doc.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = String(text);
    return n;
  }
  function put(host, parts) {
    (Array.isArray(parts) ? parts : [parts]).forEach(function (p) {
      if (p == null || p === false) return;
      host.appendChild(typeof p === 'string' || typeof p === 'number' ? doc.createTextNode(String(p)) : p);
    });
    return host;
  }
  function str(v) { return v == null ? '' : String(v); }
  function num(v) { if (v == null || v === '') return null; var n = Number(v); return isFinite(n) ? n : null; }
  function commas(n) { return Math.round(Math.abs(Number(n))).toLocaleString('en-US'); }
  function invoke(cmd, args) {
    var T = window.__TAURI__;
    if (!T || !T.core || typeof T.core.invoke !== 'function') return Promise.reject('no bridge');
    try { return Promise.resolve(T.core.invoke(cmd, args || {})); } catch (e) { return Promise.reject(e); }
  }
  function read0(cmd, args) { return invoke(cmd, args).then(function (v) { return v; }, function () { return null; }); }
  function scopeArg() { var Sc = window.StructsScope; var a = Sc && Sc.feedArgs ? Sc.feedArgs() : {}; return a.scope || 'armada'; }
  function chargeLevel(c) {
    var V = window.StructsVerbs;
    if (c == null) return null;
    return V && V.chargeLevel ? V.chargeLevel(Number(c)) : Math.max(0, Math.min(5, Number(c)));
  }
  function keycap(key) {
    var T = window.Ticket;
    return T && T.keycaps ? T.keycaps(key, { d: doc }) : el('span', 'hint', key.replace('⌘', 'Cmd '));
  }
  function age(ms) { var s = Math.max(0, Math.round((Date.now() - (ms || Date.now())) / 1000)); return s < 60 ? s + ' s' : Math.round(s / 60) + ' min'; }

  /* A sprite: the hull and its layers stacked at one origin, drawn at `size`
   * px (a whole fraction or multiple of the 128 px canvas). */
  function sprite(layers, size, cls, alt) {
    // The hull fills its canvas's central half, so the box is half the image
    // (hangar.css draws the image at twice the box, centred).
    var box = el('span', 'hg-sp sz' + size + (cls ? ' ' + cls : ''));
    if (alt) { box.setAttribute('role', 'img'); box.setAttribute('aria-label', alt); } else box.setAttribute('aria-hidden', 'true');
    layers.forEach(function (src) {
      var im = el('img');
      im.src = src;
      im.alt = '';
      box.appendChild(im);
    });
    return box;
  }
  /* HP chunks: one per hit point, the lost ones hollow. */
  function chunks(hp, max) {
    var c = el('span', 'hg-hp');
    c.setAttribute('aria-hidden', 'true');
    for (var i = 0; i < max; i++) c.appendChild(el('i', i < hp ? 'on' : null));
    return c;
  }
  function face(pfp) {
    var f = el('span', 'pfp hg-face');
    f.setAttribute('aria-hidden', 'true');
    if (window.StructsPfp) window.StructsPfp.fillPortrait(f, pfp == null ? null : str(pfp));
    return f;
  }
  function nav(kind, id) { var C = window.Command; if (C && C.openDossier) C.openDossier(kind, id); }
  function nameLink(name, id) {
    var a = el('a', 't ref', name);
    a.href = 'javascript:void(0)';
    a.addEventListener('click', function (e) { e.preventDefault(); nav('player', id); });
    return a;
  }

  // ══════════════════════════════════════════════════════════════════════════
  // The model (pure: tests call it)
  // ══════════════════════════════════════════════════════════════════════════
  /* The wedge: column k from the tip holds min(rows, 2k + 1) ships, centred;
   * fills tip-first until n are placed. Answers [{col, row}] in grid lines
   * (1-based), the tip on the right. */
  function wedge(n, rows) {
    rows = rows || SKY_ROWS;
    var cols = [];
    var left = n;
    for (var k = 0; left > 0; k++) {
      var h = Math.min(rows, 2 * k + 1, left);
      cols.push(h);
      left -= h;
    }
    var out = [], C = cols.length, mid = Math.floor(rows / 2);
    cols.forEach(function (h, k) {
      var top = mid - Math.floor(h / 2);
      for (var r = 0; r < h; r++) out.push({ col: C - k, row: top + r + 1 });
    });
    return out;
  }

  function groupOf(c) { var g = str(c && c.group); return g === 'bait' ? 'decoy' : g; }
  /* What keeps a raider out of the formation, in CANON's words; null = ready. */
  function notReadyWords(c, hit) {
    var f = c.ready || {};
    if (c.dark) return { key: 'dark', words: 'dark' + SEP + 'blocked by power' };
    if (f.cmd === 'building') return { key: 'building', words: 'Command Ship building' };
    if (f.cmd != null && f.cmd !== 'online' && f.cmd !== 'offline') return { key: 'down', words: 'Command Ship down' };
    if (f.cmd === 'offline') return { key: 'down', words: 'Command Ship offline' };
    if (hit) return { key: 'hit', words: hit.type + ' ' + hit.hp + ' of ' + hit.hp_max };
    return null;
  }

  /* input: {wall, roster, structs (rows), record, primary (player id)} */
  function model(input) {
    input = input || {};
    var cells = ((input.wall && input.wall.cells) || []).filter(Boolean);
    var rows = (input.roster && input.roster.rows) || [];
    var byId = {};
    rows.forEach(function (r) { if (r && r.player_id) byId[str(r.player_id)] = r; });
    var primary = str(input.primary || (rows.filter(function (r) { return r && r.role === 'primary'; })[0] || {}).player_id);
    var structs = (input.structs || []).filter(Boolean);
    // The worst-hit hull per owner (whole ids only).
    var hitBy = {};
    structs.forEach(function (s) {
      var hp = num(s.hp), max = num(s.hp_max);
      if (hp == null || max == null || hp >= max || hp <= 0) return;
      var o = str(s.owner), was = hitBy[o];
      if (!was || hp / max < was.hp / was.hp_max) hitBy[o] = { type: str(s.type) || 'struct', id: str(s.id), hp: hp, hp_max: max };
    });
    var X = window.Armada;
    var ready = function (c) { var r = X && X.readiness ? X.readiness(c.ready) : null; return !!r && r.pass === 4 && !c.dark; };
    var g = { raider: [], productive: [], decoy: [], primary: [] };
    cells.forEach(function (c) {
      var k = str(c.id) === primary ? 'primary' : groupOf(c);
      if (g[k]) g[k].push(c);
    });
    // Raiders: the formation and the named (not ready, then hit).
    var named = [];
    g.raider.forEach(function (c) {
      var w = notReadyWords(c, hitBy[str(c.id)]);
      if (w) named.push({ id: str(c.id), name: str(c.name || (byId[c.id] || {}).name || c.id), pfp: (byId[c.id] || {}).pfp_attrs || null, key: w.key, words: w.words, notReady: w.key !== 'hit' || !ready(c), hit: hitBy[str(c.id)] || null });
    });
    var RANK = { hit: 0, dark: 1, down: 2, building: 3 };
    named.sort(function (a, b) { return (RANK[a.key] - RANK[b.key]) || (a.name < b.name ? -1 : 1); });
    named.forEach(function (n, i) { n.n = i + 1; });
    var notReadyN = g.raider.filter(function (c) { return c.dark || (!ready(c) && !!c.ready && c.ready.cmd != null); }).length;
    var oreRaiders = g.raider.filter(function (c) { return num(c.stored_ore_g) != null; });
    var rec = input.record || null;
    var raiders = {
      count: g.raider.length,
      ready: g.raider.filter(ready).length,
      notReady: notReadyN,
      named: named,
      formation: g.raider.length - named.length,
      ore: oreRaiders.length ? oreRaiders.reduce(function (t, c) { return t + num(c.stored_ore_g); }, 0) : null,
      landed: rec && rec.raids_by && num(rec.raids_by.landed) != null ? num(rec.raids_by.landed) : null,
      lost: rec && num(rec.hulls_lost) != null ? num(rec.hulls_lost) : null,
    };
    var subs = {};
    ((input.wall && input.wall.substations) || []).forEach(function (s) { if (s && s.id) subs[str(s.id)] = s; });
    var darkP = g.productive.filter(function (c) { return c.dark; });
    var productive = {
      count: g.productive.length,
      dark: darkP.length,
      darkSub: darkP.length && darkP.every(function (c) { return c.substation === darkP[0].substation; }) ? str(darkP[0].substation) : null,
      waiting: rows.length ? g.productive.filter(function (c) { var r = byId[str(c.id)]; return r && r.refine_eta_s != null; }).length : null,
    };
    var decoys = { count: g.decoy.length, ready: g.decoy.filter(ready).length };
    // The bay: the primary's fleet.
    var me = byId[primary] || {};
    var cell = g.primary[0] || null;
    var mine = structs.filter(function (s) { return str(s.owner) === primary && s.location !== 'planet'; });
    var cs = mine.filter(function (s) { return /^Command Ship$/.test(str(s.type)); })[0] || null;
    var bay = primary ? {
      id: primary, name: str(me.name || (cell && cell.name) || primary), fleet: str(me.fleet_id || ''), planet: str(me.planet_id || ''),
      home: cell && cell.ready ? cell.ready.home === true : null,
      charge: chargeLevel(me.charge != null ? me.charge : (cell && cell.ready ? cell.ready.charge : null)),
      guarded: cell && cell.ready ? cell.ready.guarded === true : null,
      cs: cs, hulls: mine.filter(function (s) { return s !== cs; }),
    } : null;
    return { total: cells.length, raiders: raiders, productive: productive, decoys: decoys, bay: bay, subs: subs };
  }

  // ══════════════════════════════════════════════════════════════════════════
  // Drawing
  // ══════════════════════════════════════════════════════════════════════════
  function groupHead(key, label, cap, count, words, tail) {
    var h = el('div', 'hg-gh');
    var t = h.appendChild(el('span', 'lbl-s'));
    put(t, [label + ' ' + commas(count)]);
    // Text spaces between the parts, so the head reads as one line.
    h.appendChild(doc.createTextNode(' '));
    h.appendChild(keycap(cap));
    if (words.length) {
      h.appendChild(doc.createTextNode(' '));
      var w = h.appendChild(el('span', 'xs hg-w'));
      words.forEach(function (p, i) {
        if (i) w.appendChild(doc.createTextNode(SEP));
        w.appendChild(typeof p === 'string' ? doc.createTextNode(p) : p);
      });
    }
    if (tail && tail.length) {
      h.appendChild(doc.createTextNode(' '));
      h.appendChild(el('span', 'grow'));
      h.appendChild(el('span', 'xs hint', tail.join(SEP)));
    }
    return h;
  }
  function ground(cls, tile) {
    var g = el('div', 'hg-ground ' + cls);
    g.style.backgroundImage = 'url(' + tile + ')';
    return g;
  }

  function raidersGroup(m) {
    var R = m.raiders;
    var sec = el('section', 'hg-g hg-raiders');
    sec.setAttribute('data-group', 'raider');
    sec.tabIndex = -1;
    var words = [commas(R.ready) + ' ready'];
    if (R.notReady) words.push(el('span', 'warn', R.notReady + ' not ready'));
    var tail = [];
    if (R.landed != null || R.ore != null || R.lost != null) {
      tail.push('24 h');
      if (R.landed != null) tail.push(commas(R.landed) + ' landed');
      if (R.ore != null) tail.push(commas(R.ore) + ' ore to refine');
      if (R.lost != null) tail.push(commas(R.lost) + ' lost');
    }
    sec.appendChild(groupHead('raider', 'Raiders', '⌘1', R.count, words, tail));
    var said = 'Raiders, ' + R.count + ' players. ' + R.ready + ' ready, ' + R.notReady + ' not ready.'
      + (R.landed != null ? ' Last 24 hours: ' + R.landed + ' landed' + (R.ore != null ? ', ' + commas(R.ore) + ' ore to refine' : '') + (R.lost != null ? ', ' + R.lost + ' lost' : '') + '.' : '');
    sec.setAttribute('aria-label', said);
    // The sky: the formation, then the named on its edge.
    var sky = sec.appendChild(ground('hg-sky', TILE.space));
    var form = sky.appendChild(el('div', 'hg-wedge'));
    form.setAttribute('role', 'img');
    form.setAttribute('aria-label', commas(R.formation) + ' raider fleets in formation');
    wedge(R.formation).forEach(function (p) {
      var s = sprite(ART.cmd, 16, 'far');
      s.style.gridColumn = String(p.col);
      s.style.gridRow = String(p.row);
      form.appendChild(s);
    });
    var near = sky.appendChild(el('div', 'hg-near'));
    R.named.forEach(function (n) {
      var cell = near.appendChild(el('span', 'hg-n ' + n.key));
      cell.setAttribute('data-named', n.id);
      var art = n.key === 'building' ? ART.building : (n.key === 'hit' && n.hit && /^Command Ship$/.test(n.hit.type) ? ART.cmdDmg : ART.cmd);
      cell.appendChild(sprite(art, 32, null, null));
      cell.appendChild(el('span', 'hg-num lbl-s', String(n.n)));
    });
    // The key under the sky: number, face, name, state.
    if (R.named.length) {
      var key = sec.appendChild(el('ol', 'hg-key'));
      key.setAttribute('aria-label', 'Named raiders');
      R.named.forEach(function (n) {
        var li = key.appendChild(el('li', 'hg-k'));
        li.setAttribute('data-named', n.id);
        li.appendChild(el('span', 'hg-num lbl-s', String(n.n)));
        li.appendChild(doc.createTextNode(' '));
        li.appendChild(face(n.pfp));
        var who = li.appendChild(el('span', 'who'));
        who.appendChild(nameLink(n.name, n.id));
        who.appendChild(doc.createTextNode(' '));
        who.appendChild(el('span', 's2' + (n.key === 'dark' ? ' warn' : ''), n.words));
      });
    }
    return sec;
  }

  function bayPanel(m) {
    var B = m.bay;
    var sec = el('section', 'hg-g hg-bay');
    sec.setAttribute('data-group', 'primary');
    var h = sec.appendChild(el('div', 'hg-gh'));
    h.appendChild(el('span', 'lbl-s', B.name));
    var w = [];
    if (B.fleet) w.push('fleet ' + B.fleet + (B.home === true ? ' home' : (B.home === false ? ' away' : '')));
    if (B.planet) w.push(B.planet);
    if (B.charge != null) w.push('charge ' + B.charge + ' of 5');
    if (w.length) sec.appendChild(el('p', 'xs hint hg-sub', w.join(SEP)));
    var dock = sec.appendChild(ground('hg-dock', TILE.space));
    B.hulls.forEach(function (s) {
      var c = dock.appendChild(el('span', 'hg-hull'));
      c.setAttribute('data-struct', str(s.id));
      if (num(s.hp_max)) c.appendChild(chunks(num(s.hp), num(s.hp_max)));
      var art = window.StructsRef && window.StructsRef.art ? window.StructsRef.art({ type: s.type, id: s.id }) : null;
      if (art && num(s.hp) < num(s.hp_max)) art = art.replace('-struct-base.png', '-struct-dmg.png');
      c.appendChild(art ? sprite([art], 32, null, str(s.type) + ' ' + str(s.id) + ', HP ' + s.hp + ' of ' + s.hp_max) : el('span', 'xs', str(s.type)));
    });
    if (B.cs) {
      var c = dock.appendChild(el('span', 'hg-hull hg-flag'));
      c.setAttribute('data-struct', str(B.cs.id));
      if (num(B.cs.hp_max)) c.appendChild(chunks(num(B.cs.hp), num(B.cs.hp_max)));
      var hurt = num(B.cs.hp) < num(B.cs.hp_max);
      c.appendChild(sprite(hurt ? ART.cmdDmg : ART.cmd, 64, null, 'Command Ship ' + str(B.cs.id) + ', HP ' + B.cs.hp + ' of ' + B.cs.hp_max + (B.guarded === false ? ', unguarded' : '')));
      if (B.guarded === false) c.appendChild(el('span', 'hg-tag lbl-s', 'unguarded'));
    }
    // The one act that waits on you here: Needs you's row for your Command Ship.
    var N = window.StructsNeeds, FL = window.FeedLine;
    var row = N && N.rows ? N.rows().filter(function (r) {
      var s = r && r.subject || {};
      return (B.cs && str(s.id) === str(B.cs.id)) || (r && r.kind === 'unguarded' && str(s.owner) === B.id);
    })[0] : null;
    if (row && FL && FL.need) {
      var slot = sec.appendChild(el('div', 'hg-act'));
      slot.setAttribute('data-ticket-slot', '');
      var nr = FL.need(row, { selected: true, from: 'military', nav: nav, onPlan: function (x) { if (N.press) N.press(x, { how: 'click', host: slot, slot: slot, form: 'res', from: 'military' }); } });
      var pg = nr.querySelector('.pg');
      if (pg) slot.appendChild(pg);
      sec.setAttribute('data-need', str(row.key));
    }
    return sec;
  }

  function productivePanel(m) {
    var P = m.productive;
    var sec = el('section', 'hg-g hg-prod');
    sec.setAttribute('data-group', 'productive');
    sec.tabIndex = -1;
    var words = [];
    if (P.dark) {
      var sub = P.darkSub ? (m.subs[P.darkSub] && m.subs[P.darkSub].name) || null : null;
      words.push(el('span', 'warn', P.dark + ' dark' + (sub ? SEP + sub : '')));
    }
    sec.appendChild(groupHead('productive', 'Productive', '⌘2', P.count, words));
    sec.setAttribute('aria-label', 'Productive, ' + P.count + ' players' + (P.waiting != null ? ', ' + P.waiting + ' waiting to refine' : '') + (P.dark ? ', ' + P.dark + ' dark' : ''));
    sec.appendChild(doc.createTextNode(' '));
    var field = sec.appendChild(ground('hg-field', TILE.land));
    var rigs = field.appendChild(el('div', 'hg-rigs'));
    rigs.setAttribute('aria-hidden', 'true');
    for (var i = 0; i < Math.min(P.count, FIELD_MAX); i++) rigs.appendChild(sprite(ART.rig, 32, i < P.dark ? 'dark' : null));
    field.appendChild(doc.createTextNode(' '));
    var plates = field.appendChild(el('div', 'hg-plates'));
    if (P.waiting != null) plates.appendChild(el('span', 'hg-plate xs', commas(P.waiting) + ' waiting to refine'));
    return sec;
  }

  function decoyPanel(m) {
    var D = m.decoys;
    var sec = el('section', 'hg-g hg-decoy');
    sec.setAttribute('data-group', 'decoy');
    sec.tabIndex = -1;
    sec.appendChild(groupHead('decoy', 'Decoys', '⌘3', D.count, []));
    var words = D.count && D.ready === D.count ? '4 of 4 checks' : commas(D.count - D.ready) + ' not ready';
    sec.setAttribute('aria-label', 'Decoys, ' + D.count + ' players, ' + words);
    sec.appendChild(doc.createTextNode(' '));
    var g = sec.appendChild(ground('hg-field', TILE.land));
    g.appendChild(sprite(ART.cmd, 32, null));
    g.appendChild(doc.createTextNode(' '));
    g.appendChild(el('span', 'hg-plate xs', words));
    return sec;
  }

  function legend() {
    var l = el('p', 'xs hint hg-legend');
    l.appendChild(el('span', null, 'one ship = one raider fleet, drawn as its Command Ship'));
    [['hit', 'hit'], ['dark', 'dark (power)'], ['building', 'building'], ['hp', 'HP chunks']].forEach(function (x) {
      var s = l.appendChild(el('span', 'hg-lg ' + x[0]));
      s.appendChild(el('i'));
      s.appendChild(doc.createTextNode(x[1]));
    });
    return l;
  }

  function draw(host, m) {
    host.textContent = '';
    host.classList.add('hg');
    var p = host.appendChild(el('div', 'pnl hg-pnl'));
    p.setAttribute('role', 'group');
    p.setAttribute('aria-label', 'Hangar, ' + commas(m.total) + ' captains by group');
    var h = p.appendChild(el('div', 'pnl-h'));
    h.appendChild(el('h2', 't', 'Hangar' + SEP + commas(m.total) + ' captains'));
    h.appendChild(el('span', 'xs hint', age(H.readAt)));
    var b = p.appendChild(el('div', 'pnl-b col hg-body'));
    if (!m.total) { b.appendChild(window.PixelKit ? window.PixelKit.noRecord(doc) : el('span', 'hint', 'no record yet')); return; }
    if (m.raiders.count) b.appendChild(raidersGroup(m));
    var row = b.appendChild(el('div', 'hg-row'));
    if (m.bay) row.appendChild(bayPanel(m));
    if (m.productive.count) row.appendChild(productivePanel(m));
    if (m.decoys.count) row.appendChild(decoyPanel(m));
    b.appendChild(legend());
  }

  /* ⌘1–3 select a group anywhere in the hangar. */
  function onKey(e) {
    // The Armada's ⌘n recalls a saved group first (armada.js); the hangar takes what is left.
    if (e.defaultPrevented || !(e.metaKey || e.ctrlKey) || !/^[123]$/.test(e.key) || !H.host || !H.host.isConnected || H.host.classList.contains('hidden')) return;
    var g = GROUPS[Number(e.key) - 1][0];
    var sec = H.host.querySelector('[data-group="' + g + '"]');
    if (!sec) return;
    e.preventDefault();
    sec.focus();
  }

  function readAll(force) {
    if (H.reading) return H.reading;
    if (!force && H.data && Date.now() - H.readAt < 20000) return Promise.resolve(H.data);
    var me = (window.Command && window.Command.primaryId) || null;
    H.reading = Promise.all([
      read0('viz_wall', { scope: scopeArg(), group_by: 'behaviour' }),
      read0('mcp_roster', { refreshIfOlderMs: 120000 }),
      read0('mcp_armada_structs', { sort: 'hp_share', page: 0, page_size: 500 }),
      read0('viz_record', { window: '24h', scope: scopeArg() }),
    ]).then(function (r) {
      var rows = (r[1] && r[1].rows) || [];
      var primary = me || str((rows.filter(function (x) { return x && x.role === 'primary'; })[0] || {}).player_id);
      // The bay reads the primary's own hulls (one owner filters in Rust).
      var own = primary ? read0('mcp_armada_structs', { sort: 'hp_share', filter: { owner: primary }, page: 0, page_size: 100 }) : Promise.resolve(null);
      return own.then(function (o) {
        var seen = {}, structs = [];
        (((r[2] && r[2].rows) || []).concat((o && o.rows) || [])).forEach(function (s) { if (s && s.id && !seen[s.id]) { seen[s.id] = true; structs.push(s); } });
        H.data = { wall: r[0], roster: r[1], structs: structs, record: r[3], primary: primary };
        H.readAt = Date.now();
        H.reading = null;
        return H.data;
      });
    }, function () { H.reading = null; return H.data; });
    return H.reading;
  }

  function render(host, opts) {
    H.host = host;
    if (!host.firstChild) host.appendChild(el('p', 'hint p8', 'Reading the hangar')).setAttribute('role', 'status');
    if (!H.keyed) { doc.addEventListener('keydown', onKey); H.keyed = true; }
    return readAll(opts && opts.force).then(function (d) {
      if (H.host !== host) return;
      H.model = model(d || {});
      draw(host, H.model);
    });
  }
  function unmount(host) {
    if (host && host !== H.host) return;
    H.host = null;
  }

  window.Hangar = { model: model, render: render, unmount: unmount, wedge: wedge, state: H, refresh: function () { H.readAt = 0; return H.host ? render(H.host, { force: true }) : Promise.resolve(); } };
})();
