// Industry — the room (r24 Phase 5I; board I1 frames 1–7, CANON).
//
// One room for everything that makes, moves and spends energy. Its Orders band
// (Orders.band, the room's seven Orders, idle ones waiting in words) sits over
// the room's tabs: Flow · Harvest · Alpha · Power · Market · Workforce.
//   Flow       the kit flow (power.js, viz_flow), Power now, the one Feed plan
//   Harvest    the heartbeat: viz_pulse's raster, the waves Harvest logged
//              (mcp_harvest_waves, auto_harvest::wave_log) and the next wave
//   Alpha      every store you can move Alpha from (your vault, your replicants,
//              the guild treasuries you hold a right on; mcp_alpha_stores) and
//              the Send Ticket from the store you pick (C1)
//   Power      the wall per substation (power.js, viz_wall), your card, Feed ▸
//   Market     power.js's market (Rent ▸ · Sell ▸)
//   Workforce  producers by behaviour (viz_wall) and the Replicate appliance
// A thin container: the cards are power.js's, replicate.js's and send.js's.
//
// The room is command.js's ROOMS entry `industry` (its tabs, its old Power tab
// keys, the lead above the tabs); this file draws it as `CommandRoom.industry`.
//
// Player text (names, guild names) is set as text, never as markup.
(function (root) {
  'use strict';
  if (root.Industry) return;
  var doc = root.document;
  var SEP = ' · ';
  var NB = ' ';
  var TABS = [
    { key: 'overview', label: 'Overview' },
    { key: 'flow', label: 'Flow' },
    { key: 'harvest', label: 'Harvest' },
    { key: 'alpha', label: 'Alpha' },
    { key: 'power', label: 'Power' },
    { key: 'market', label: 'Market' },
    { key: 'replicate', label: 'Workforce' },
  ];
  // The Power section's old tab keys land on their room tab (command.js
  // rewrites the routes; these are the power.js view names).
  var ALIAS = { substations: 'power', infusions: 'power', agreements: 'market', wall: 'power', iflow: 'flow', workforce: 'replicate' };
  var R = { host: null, tab: 'flow', band: null, lead: null, sub: null, win: '24h', send: null };

  function str(v) { return v == null ? '' : String(v); }
  function num(v) { var n = Number(v); return v == null || v === '' || !isFinite(n) ? null : n; }
  function grp(n) { return Math.round(n).toLocaleString('en-US'); }
  function el(tag, cls, text) { var n = doc.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = String(text); return n; }
  function btn(cls, text) { var b = el('button', cls, text); b.type = 'button'; return b; }
  function put(n, parts) {
    (Array.isArray(parts) ? parts : [parts]).forEach(function (p) {
      if (p == null || p === false) return;
      n.appendChild(typeof p === 'object' && p.nodeType ? p : doc.createTextNode(String(p)));
    });
    return n;
  }
  function cur(u) { return el('span', 'cur', u); }
  function idSpan(id) { return el('span', 'id', str(id)); }
  function aval(n) { return put(el('span', 'val'), [n == null ? '—' : grp(n) + ' ', cur('α')]); }
  function invoke(cmd, args) {
    var T = root.__TAURI__;
    if (!T || !T.core) return Promise.reject('no bridge');
    try { return Promise.resolve(T.core.invoke(cmd, args || {})); } catch (e) { return Promise.reject(e); }
  }
  function read(cmd, args) { return invoke(cmd, args).then(function (v) { return v; }, function () { return null; }); }
  function K() { return root.PixelKit || null; }
  function hhmm(ms) { var d = new Date(Number(ms)); return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); }
  function now() { try { if (root.StructsClock && root.StructsClock.now) return Number(root.StructsClock.now()); } catch (e) { /* wall */ } return Date.now(); }
  function scopeArg() { var S = root.StructsScope; return S && S.get ? S.get() : 'armada'; }
  function scopeWord() { var S = root.StructsScope; return S && S.word ? S.word() : 'Armada'; }
  function winWord(k) { return str(k).replace(/^(\d+)([hd])$/, '$1' + NB + '$2'); }
  function inWords(ms) {
    var m = Math.max(0, Math.round(ms / 60000)), h = Math.floor(m / 60);
    return '~' + (h ? h + ' h ' : '') + (m % 60) + ' m';
  }
  function go(tab) { if (root.Command && root.Command.go) root.Command.go('power', tab); }
  function card(host, title, opts) {
    opts = opts || {};
    var p = host.appendChild(el('section', 'pnl' + (opts.cls ? ' ' + opts.cls : '')));
    if (opts.key) p.setAttribute('data-card', opts.key);
    if (K()) p.appendChild(K().head(doc, { title: title, age: opts.age || 'now', ladder: opts.ladder || false, table: opts.table === true, more: opts.more }));
    else put(p.appendChild(el('div', 'pnl-h')).appendChild(el('h2', 't')), title);
    return p;
  }

  // ── The band over the tabs (I1: every frame), in the room's lead ──────────
  function mountBand() {
    var lead = R.lead;
    if (!lead || !root.Orders || !root.Orders.band) return null;
    if (!R.band || !lead.contains(R.band)) {
      R.band = el('section', 'pnl ind-band');
      R.band.id = 'ind-band';
      var disclosure = el('details', 'energy-orders');
      disclosure.appendChild(el('summary', '', 'Energy Orders'));
      disclosure.appendChild(R.band);
      lead.appendChild(disclosure);
      root.Orders.band(R.band, 'industry');
      if (!root.Orders.rows().length && root.Orders.refresh) root.Orders.refresh().catch(function () { return null; });
    }
    return R.band;
  }
  function unmountBand() { if (R.band && R.band.parentNode) R.band.parentNode.remove(); R.band = null; }
  /* A tab carries its share of Needs you (I1: `Power 1`). */
  function paintTabBadges() {
    var N = root.StructsNeeds, by = N && N.bySection ? N.bySection() : {};
    Array.prototype.forEach.call(doc.querySelectorAll('#cmd-tabs [role="tab"]'), function (b) {
      var k = b.getAttribute('data-tab');
      var old = b.querySelector('.badge');
      if (old) b.removeChild(old);
      var n = k === 'power' ? (by.power || 0) : 0;
      if (n > 0) {
        var bd = b.appendChild(el('span', 'badge', n));
        bd.setAttribute('aria-hidden', 'true');
        b.setAttribute('aria-label', b.firstChild.textContent + ', ' + n + ' waiting');
      } else b.removeAttribute('aria-label');
    });
  }

  // ── Harvest: the heartbeat (I1:2; V1 frame 3) ────────────────────────────
  var TASKS = [['MINE', 'Mine'], ['REFINE', 'Refine'], ['BUILD', 'Build'], ['RAID', 'Raid']];
  function drawHarvest(host) {
    var p = card(host, ['Heartbeat' + SEP + scopeWord() + SEP + winWord(R.win)], { key: 'heartbeat', ladder: { on: R.win, onPick: function (k) { R.win = k; render(R.host, 'harvest'); } } });
    var b = p.appendChild(el('div', 'pnl-b col g8'));
    var waves = b.appendChild(el('div', 'vit'));
    waves.setAttribute('role', 'list');
    waves.setAttribute('aria-label', 'Mine waves');
    waves.setAttribute('data-part', 'waves');
    var box = b.appendChild(el('div'));
    var rd = b.appendChild(K().readout(doc, { id: 'ind-rd-hb' }));
    var chips = b.appendChild(el('div', 'vit'));
    chips.setAttribute('role', 'list');
    chips.setAttribute('data-part', 'next');
    return Promise.all([
      read('viz_pulse', { window: R.win, scope: scopeArg() }),
      read('mcp_harvest_waves', { window: R.win }),
    ]).then(function (r) {
      var P = r[0], W = (r[1] && r[1].waves) || [];
      // The waves Harvest logged: when, and how many rigs landed (the chain's count).
      var mine = W.filter(function (w) { return str(w.kind) === 'mine'; });
      if (!mine.length) waves.appendChild(K().noRecord(doc));
      var waveBody = null;
      if (doc.querySelector('.command-desktop') && mine.length) {
        waves.className = 'energy-table-wrap'; waves.setAttribute('role', 'region'); waves.tabIndex = 0;
        var waveTable = waves.appendChild(el('table', 'workspace-table'));
        var waveHead = waveTable.appendChild(el('thead')).appendChild(el('tr'));
        ['Time', 'Block', 'Landed', 'Short', 'Detail'].forEach(function (label) { waveHead.appendChild(el('th', '', label)).scope = 'col'; });
        waveBody = waveTable.appendChild(el('tbody'));
      }
      mine.forEach(function (w) {
        if (waveBody) {
          var row = waveBody.appendChild(el('tr')); row.setAttribute('data-wave', str(w.block));
          var time = row.appendChild(el('td', 'u', w.ts_ms ? hhmm(w.ts_ms) : 'Not recorded'));
          if (w.ts_ms) time.title = new Date(Number(w.ts_ms)).toLocaleString();
          row.appendChild(el('td', '', w.block == null ? 'Not recorded' : grp(w.block)));
          row.appendChild(el('td', 'val', w.landed == null ? '—' : String(w.landed)));
          row.appendChild(el('td', num(w.short) > 0 ? 'warn' : '', w.short == null ? '—' : String(w.short)));
          row.appendChild(el('td', '', str(w.words) || '—'));
          return;
        }

        var c = waves.appendChild(el('span', 'chip'));
        c.setAttribute('role', 'listitem');
        c.setAttribute('data-wave', str(w.block));
        put(c, [w.ts_ms ? el('span', 'u', hhmm(w.ts_ms)) : null, ' ', el('span', 'val', w.landed == null ? '—' : String(w.landed)),
          num(w.short) > 0 ? ' ' + w.short + ' short' : '']);
        c.setAttribute('title', str(w.words));
      });
      if (!P || !Array.isArray(P.rows) || !Array.isArray(P.bins)) { box.appendChild(K().noRecord(doc)); return; }
      var F = P.forecast || {}, nw = F.next_wave || null;
      var fc = Math.min(num(F.bins) || 0, 30);
      var a = K().axis({ start: P.bins[0], bin: P.bin_ms, n: P.bins.length, forecast: fc, x0: 36, col: 2, gutter: true, now: P.now_ms });
      var top = 24, w = a.x0 + a.width + 104;
      var c2 = K().chart(doc, { w: w, h: top + 62, label: 'Harvest heartbeat, ' + R.win + ' to ' + hhmm(P.now_ms) + ': ' + P.rows.map(function (row) { return (TASKS.filter(function (t) { return t[0] === row.task; })[0] || [0, row.task])[1] + ' ' + (row.total == null ? 'no record' : row.total); }).join(', ') + ' proofs.' });
      c2.el.setAttribute('data-chart', 'raster');
      var rows = TASKS.map(function (t) { var row = P.rows.filter(function (x) { return x.task === t[0]; })[0] || { counts: [] }; return { label: t[1], counts: row.counts || [] }; });
      var forecast = [];
      if (nw && num(nw.eta_ms) != null && num(F.first_ms) != null) {
        var i0 = P.bins.length + Math.floor((nw.eta_ms - F.first_ms) / P.bin_ms);
        if (i0 < a.total) forecast.push({ row: 0, i0: i0, i1: Math.min(a.total - 1, i0 + 1) });
      }
      K().drawRaster(c2.svg, a, { top: top, rows: rows, forecast: forecast });
      var nowX = a.x(a.n) - 1;
      K().drawNow(c2.svg, nowX, 0, top + 50);
      rows.forEach(function (row, i) { c2.lab(row.label, 32, top + i * 12 + 5, 'rm xs'); });
      K().ticks(a, { label: 44 }).forEach(function (t) { c2.lab(t.text.replace(/ .*/, ''), t.x, top + 51, 'c xs hint'); });
      c2.lab(hhmm(P.now_ms), nowX, top + 51, 'c xs');
      if (forecast.length) c2.lab('next wave' + (nw.rigs != null ? SEP + nw.rigs : ''), a.x(forecast[0].i0), top - 9, 'xs hint');
      box.appendChild(K().brk(doc, c2.el));
      var totals = P.rows.map(function (row) { return (TASKS.filter(function (t) { return t[0] === row.task; })[0] || [0, row.task])[1] + ' ' + (row.total == null ? '—' : grp(row.total)); });
      rd.set({ values: [winWord(R.win) + ' to ' + hhmm(P.now_ms)].concat(totals) });
      // The next wave: block, clock time and wait (~: the app's own block time).
      if (nw && num(nw.block) != null) {
        var ch = chips.appendChild(el('span', 'chip'));
        ch.setAttribute('role', 'listitem');
        ch.setAttribute('data-next', str(nw.block));
        put(ch, [el('span', 'u', 'next wave'), ' ', el('span', 'val', grp(nw.block)), ' · ~' + hhmm(nw.eta_ms) + ' · in ' + inWords(nw.eta_ms - (P.now_ms || now()))]);
        if (nw.rigs != null) { var rc = chips.appendChild(el('span', 'chip')); rc.setAttribute('role', 'listitem'); put(rc, [el('span', 'val', String(nw.rigs)), ' rigs']); }
      }
      if (P.total != null) { var tc = chips.appendChild(el('span', 'chip')); tc.setAttribute('role', 'listitem'); put(tc, [el('span', 'val', grp(P.total)), ' proofs' + SEP + winWord(R.win)]); }
      b.appendChild(K().legendRamp(doc, 'proofs', { label: 'Proofs per 10 minutes', extra: [
        { mark: K().swatch(doc, function (v) { v.rect(0, 0, 8, 8, K().FORECAST); }), word: 'forecast' },
        { mark: K().swatch(doc, function (v) { v.rect(0, 0, 8, 8, K().NO_FRAMES); }), word: 'no frames' }] }));
    });
  }

  // ── Alpha: the stores and the Send from one (I1:3, I1:7; C1) ─────────────
  function drawAlpha(host) {
    var grid = host.appendChild(el('div', 'grid2 energy-stores-layout'));
    var p = card(grid, ['Stores'], { key: 'stores' });
    var list = p.appendChild(el('div'));
    list.setAttribute('role', 'list');
    list.setAttribute('aria-label', 'Stores');
    var side = grid.appendChild(el('div', 'col g8'));
    var res = side.appendChild(el('div', 'ind-res'));
    res.setAttribute('data-ticket-host', '');
    var tk = side.appendChild(el('div', 'ind-tk'));
    tk.setAttribute('data-ticket-host', '');
    var io = card(host, ['In and out' + SEP + winWord(R.win)], { key: 'inout' });
    var iob = io.appendChild(el('div', 'pnl-b col g8'));
    return Promise.all([read('mcp_roster'), root.Send && root.Send.stores ? root.Send.stores() : read('mcp_alpha_stores').then(function (d) { return (d && d.guilds) || []; }),
      read('viz_flow', { window: R.win, scope: scopeArg() })]).then(function (r) {
      var rows = (r[0] && r[0].rows) || [];
      var me = root.StructsRef ? root.StructsRef.primary(rows) : null;
      var reps = rows.filter(function (x) { return x && x !== me && str(x.role) !== 'primary'; });
      var missingBalances = reps.filter(function (x) { return num(x.alpha_ualpha) == null; }).length;
      var repA = reps.reduce(function (t, x) { var v = num(x.alpha_ualpha); return v == null ? t : (t || 0) + v / 1e6; }, null);
      var guilds = (r[1] || []).slice();
      var owned = guilds.filter(function (g) { return g.role === 'owner'; }).sort(function (a, b) { return (num(b.vault_ualpha) || 0) - (num(a.vault_ualpha) || 0); });
      var member = guilds.filter(function (g) { return g.role !== 'owner'; });
      var stores = [];
      if (me) stores.push({ key: 'me', name: (root.StructsRef.playerName(me) || str(me.player_id)), id: str(me.player_id), sub: 'you', alpha: num(me.alpha_ualpha) == null ? null : num(me.alpha_ualpha) / 1e6, from: { player: str(me.player_id), name: root.StructsRef.playerName(me) || str(me.player_id) } });
      if (reps.length) stores.push({ key: 'replicants', name: 'On replicants', sub: String(reps.length) + ' Replicants', alpha: repA, partial: missingBalances });
      owned.concat(member).forEach(function (g) {
        var nm = str(g.name || g.guild_id);
        var mine = g.role === 'owner';
        stores.push({ key: 'guild:' + g.guild_id, name: mine ? nm : nm + ' treasury', id: str(g.guild_id), guild: true, member: !mine,
          sub: mine ? 'owner' : (g.owner_name ? g.owner_name + '’s guild' : 'member') + (num(g.rank) != null ? SEP + 'rank ' + g.rank : '') + (g.signs_as ? SEP + 'Treasury' + SEP + 'sends' : ''),
          alpha: num(g.vault_ualpha) == null ? null : num(g.vault_ualpha) / 1e6, dim: g.none_held ? str(g.none_held.words || 'nobody you hold can send from it') : null,
          from: { player: str(g.guild_id), name: nm + ' treasury', guild: str(g.guild_id) } });
      });
      var h2 = p.querySelector('.pnl-h h2');
      if (h2) h2.textContent = 'Stores' + SEP + stores.length;
      var desktop = !!doc.querySelector('.command-desktop'), tbody;
      if (desktop) {
        list.removeAttribute('role'); list.className = 'energy-table-wrap'; list.tabIndex = 0; list.setAttribute('role', 'region');
        var table = list.appendChild(el('table', 'workspace-table energy-stores-table'));
        var head = table.appendChild(el('thead')).appendChild(el('tr'));
        ['Store', 'Relationship', 'Alpha balance', 'Action'].forEach(function (label) { head.appendChild(el('th', '', label)).scope = 'col'; });
        tbody = table.appendChild(el('tbody'));
      }
      stores.forEach(function (st) {
        var row = (tbody || list).appendChild(el(desktop ? 'tr' : 'div', (desktop ? '' : 'row dense wrap') + (st.member ? ' hollow' : '')));
        if (!desktop) row.setAttribute('role', 'listitem');
        row.setAttribute('data-store', st.key);
        var who = row.appendChild(el(desktop ? 'td' : 'span', 'who'));
        var t = who.appendChild(el('a', 't ref'));
        t.href = 'javascript:void(0)';
        put(t, st.id ? [st.name + SEP, idSpan(st.id)] : [st.name]);
        t.addEventListener('click', function (e) {
          e.preventDefault();
          var C = root.Command;
          if (C && C.openDossier && st.id) C.openDossier(st.guild ? 'guild' : 'player', st.id);
          else if (C && C.go && st.key === 'replicants') C.go('armada', 'replicants');
        });
        (desktop ? row.appendChild(el('td')) : who).appendChild(el('span', 's2', st.sub));
        var chips = row.appendChild(el(desktop ? 'td' : 'span', 'chips'));
        put(chips.appendChild(el('span', 'chip')), [st.alpha == null ? el('span', 'hint', 'no record') : aval(st.alpha)]);
        if (st.partial) chips.appendChild(el('span', 'energy-partial hint', st.partial + ' of ' + reps.length + ' balances not read' + (st.alpha == null ? '' : '; known subtotal')));
        var actions = desktop ? row.appendChild(el('td')) : chips;
        if (!st.from) return;
        var sb = actions.appendChild(btn('btn'));
        put(sb, ['Send ', el('span', 'opn', '▸')]);
        sb.setAttribute('data-act', 'send');
        sb.setAttribute('aria-label', 'Send from ' + st.name + (st.id ? ' ' + st.id : '') + (st.dim ? ', ' + st.dim : ', opens Ticket'));
        if (st.dim) {
          sb.classList.add('na');
          sb.setAttribute('aria-disabled', 'true');
          var why = actions.appendChild(el('span', 'xs hint', st.dim));
          why.setAttribute('data-why', '');
          return;
        }
        sb.addEventListener('click', function () {
          Array.prototype.forEach.call((tbody || list).children, function (x) { x.classList.toggle('sel', x === row); });
          openSend(tk, res, st.from);
        });
      });
      // In and out, on one scale: refined in, moved to you, infused and paid out.
      var F = r[2] && root.Power && root.Power.flowOf ? root.Power.flowOf(r[2]) : null;
      if (!F) { iob.appendChild(K().noRecord(doc)); return; }
      var out = (F.infused || 0) + (F.paid || 0);
      var kv = iob.appendChild(el('dl', 'kv'));
      kv.setAttribute('data-part', 'inout');
      [['In', F.refined, 'refined'], ['Moved', F.swept, 'to ' + (me ? root.StructsRef.playerName(me) || 'you' : 'you')], ['Out', F.infused == null || F.paid == null ? null : out,
        (F.infused != null ? grp(F.infused) + ' infused' : '') + (F.paid != null ? (F.infused != null ? ' + ' : '') + grp(F.paid) + ' paid out' : '')], ['Net', F.alphaNet, scopeWord()]].forEach(function (x) {
        kv.appendChild(el('dt', null, x[0]));
        var dd = kv.appendChild(el('dd'));
        put(dd, x[1] == null ? [el('span', 'hint', 'no record')] : [put(el('span', 'val'), [(x[0] === 'Net' && x[1] > 0 ? '+' : '') + grp(x[1]) + ' ', cur('α')]), x[2] ? SEP + x[2] : '']);
      });
    });
  }
  function openSend(tk, res, from) {
    if (!root.Send || !root.Send.open) return null;
    if (R.send && R.send.close) R.send.close('replaced');
    tk.textContent = '';
    return root.Send.open(tk, { from: from, to: [], slot: function () { return res; },
      onResult: function () { R.send = null; if (R.host && R.tab === 'alpha') setTimeout(function () { render(R.host, 'alpha'); }, 0); } }).then(function (h) { R.send = h; return h; });
  }

  // ── Workforce: producers by behaviour, and Replicate (I1:6) ──────────────
  var GROUP_WORD = { productive: 'Productive', raider: 'Raider', decoy: 'Decoy', night_raider: 'Night Raider', primary: 'You', other: 'Other' };
  function drawWorkforce(host) {
    var p = card(host, ['Workforce' + SEP + scopeWord()], { key: 'workforce' });
    var b = p.appendChild(el('div', 'pnl-b col g8'));
    var groups = b.appendChild(el('div', 'col g8'));
    groups.setAttribute('role', 'list');
    groups.setAttribute('aria-label', 'Producers by behaviour');
    var rd = b.appendChild(K().readout(doc, { id: 'ind-rd-wf' }));
    var rp = card(host, ['Replicate'], { key: 'replicate' });
    var apl = rp.appendChild(el('div', 'pnl-b'));
    if (root.Replicate && root.Replicate.mount) root.Replicate.mount(apl);
    return read('viz_wall', { scope: scopeArg(), group_by: 'behaviour' }).then(function (W) {
      if (!W || !Array.isArray(W.groups)) { groups.appendChild(K().noRecord(doc)); return; }
      var total = 0, dark = 0;
      W.groups.forEach(function (g) {
        var cells = (W.cells || []).filter(function (c) { return c.key === g.key; });
        total += cells.length; dark += num(g.dark) || 0;
        var row = groups.appendChild(el('div', 'col g4'));
        row.setAttribute('role', 'listitem');
        row.setAttribute('data-group', str(g.key));
        put(row.appendChild(el('div', 'rowx g8')), [el('b', null, GROUP_WORD[g.key] || str(g.key)), ' ', el('span', 'val', grp(num(g.count) || cells.length)),
          num(g.dark) > 0 ? ' ' : null, num(g.dark) > 0 ? el('span', 'pill warn', g.dark + ' dark') : null,
          g.stored_ore_g != null ? ' ' : null, g.stored_ore_g != null ? el('span', 'xs hint', grp(g.stored_ore_g) + ' ore held') : null]);
        var cols = Math.max(10, Math.min(60, Math.ceil(Math.sqrt(cells.length * 4))));
        var chart = K().chart(doc, { w: cols * 5 + 1, h: Math.ceil(cells.length / cols) * 5 + 1, label: (GROUP_WORD[g.key] || g.key) + ', ' + cells.length + ' players, ' + (num(g.dark) || 0) + ' dark.' });
        chart.el.setAttribute('data-chart', 'wall-' + g.key);
        K().drawWall(chart.svg, { x: 0, y: 0, cols: cols, cell: 4, gap: 1, cells: cells.map(function (c) { return { level: c.level, dark: !!c.dark }; }) });
        row.appendChild(chart.el);
      });
      rd.set({ values: [grp(total) + ' in scope', dark ? el('span', 'warn', dark + ' dark') : '0 dark'] });
      b.appendChild(K().legendRamp(doc, 'headroom', { label: ' ', aria: 'Headroom', darkWord: 'dark · need above share' }));
    });
  }

  // ── The room ─────────────────────────────────────────────────────────────
  function tabOf(tab) {
    var t = ALIAS[tab] || tab;
    return TABS.some(function (x) { return x.key === t; }) ? t : 'overview';
  }
  function render(host, tab, ctx) {
    R.host = host;
    if (ctx && ctx.lead !== undefined) R.lead = ctx.lead;
    R.tab = tabOf(tab);
    host.setAttribute('data-room', 'industry');
    host.setAttribute('data-tab', R.tab);
    mountBand();
    paintTabBadges();
    if (R.send && R.send.close && R.tab !== 'alpha') { R.send.close('replaced'); R.send = null; }
    host.textContent = '';
    if (R.tab !== 'overview') host.appendChild(el('h1', 'workspace-title', 'Energy'));
    var label = TABS.filter(function (t) { return t.key === R.tab; })[0].label;
    var panel = host.appendChild(el('div', 'col g12 ind-panel'));
    panel.setAttribute('role', 'tabpanel');
    panel.setAttribute('aria-label', label);
    panel.setAttribute('data-panel', R.tab);
    var P = root.Power;
    if (R.tab === 'overview' || R.tab === 'flow' || R.tab === 'power' || R.tab === 'market') {
      R.sub = panel.appendChild(el('div', 'ind-power'));
      if (!P) return Promise.resolve(null);
      return P.render(R.sub, R.tab === 'overview' ? 'overview' : R.tab === 'flow' ? 'iflow' : R.tab === 'power' ? 'wall' : 'market', { door: function (t) { go(t); } });
    }
    if (!K()) { panel.appendChild(el('p', 'sm hint', 'no record yet')); return Promise.resolve(null); }
    if (R.tab === 'harvest') return drawHarvest(panel);
    if (R.tab === 'alpha') return drawAlpha(panel);
    return drawWorkforce(panel);
  }
  function unmount(host) {
    if (host !== R.host) return;
    unmountBand();
    if (R.sub && root.Power && root.Power.unmount) root.Power.unmount(R.sub);
    if (R.send && R.send.close) R.send.close('replaced');
    R.send = null;
    R.host = null;
    R.lead = null;
  }
  function ready() { return root.Power && root.Power.ready ? root.Power.ready() : Promise.resolve(false); }
  var NATIVE = { ready: ready, tabs: function () { return TABS.slice(); }, render: render, unmount: unmount };

  // Command draws the room through this (command.js ROOMS `industry`).
  (root.CommandRoom = root.CommandRoom || {}).industry = NATIVE;
  if (root.StructsEvents && root.StructsEvents.listen) {
    root.StructsEvents.listen('needs-you-changed', function () { if (R.host) setTimeout(paintTabBadges, 0); });
  }
  root.Industry = { TABS: TABS, render: render, unmount: unmount, native: NATIVE, state: R };
})(typeof window !== 'undefined' ? window : this);
