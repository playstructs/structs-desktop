// The Now room's charts and counts (r24 Phase 5N; board N1, frames 1–5): the
// Day card and the live count, beside Sitrep's Needs you and Since you left.
//
//   NowRoom.dayCard(opts)        → the Day card (one element, kept across Sitrep's
//                                  redraws); reads viz_day for the scope and window
//       opts.nav(kind, id)       a ref's Dossier · opts.leftAt  when you left (ms)
//       opts.needs()             the Needs-you rows (a guild's join requests lead)
//   NowRoom.refresh()            read again (scope picked, a new line)
//   NowRoom.liveCount(raids, scope, who) → n, or null when not read (pure)
//   NowRoom.glyphOf(marker)      the kit glyph a viz_day marker draws with (pure)
//   NowRoom.flat(samples, from)  → {value, flat, since} of a ring series (pure)
//
// The Day (N1:1): net ore and net α stepped over the window (V1's parts, PixelKit),
// three marker lanes (By us · On us · Hulls), the readouts beside the now end and
// the one live count, `0 live ›`, of raids involving the scope, by us or on us. A
// marker is a button: hover or focus puts its own feed line in the readout row under
// the axis (N1:2); ← → walk time, ↑ ↓ change lane, Enter pins, Esc unpins.
// Under a guild scope whose day did not move (N1:4) the card collapses to its
// readouts and the one event: members, vault, join requests, raids.
//
// Every figure is the app's: a value it did not read is absent, never 0. Player
// words (names, guild names) are text.
(function () {
  'use strict';
  if (window.NowRoom) return;

  var doc = document;
  var SEP = ' · ';
  var WINDOW_WORD = { '1h': '1 h', '8h': '8 h', '24h': '24 h', '7d': '7 d', '30d': '30 d' };
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  // The board's geometry in chart px (one chart px = 2 CSS px): N1:1's 1,120 × 216.
  var G = { w: 560, x0: 50, plot: 436, ore: [3, 21], alpha: [29, 47], lanes: 51, rd: 498 };
  var LANES = [['by_us', 'By us'], ['on_us', 'On us'], ['hulls', 'Hulls']];
  // A marker's glyph (glyphs.js): the chain's attackerRetreated is one glyph, `left`.
  var GLYPH = {
    'by_us:landed': 'landed', 'by_us:defeated': 'defeated', 'by_us:voided': 'voided', 'by_us:left': 'left',
    'on_us:landed': 'landed_on_us', 'on_us:repelled': 'repelled', 'on_us:attacker_left': 'left', 'on_us:voided': 'voided',
    'hulls:lost': 'lost', 'hulls:hit': 'hit', 'hulls:rebuild_started': 'building', 'hulls:rebuilt': 'rebuilt',
  };
  var LEGEND = ['landed', 'landed_on_us', 'defeated', 'voided', 'repelled', 'left', 'hit', 'lost', 'building', 'rebuilt'];
  var PHRASE = {
    'by_us:landed': 'raid by us, landed', 'by_us:defeated': 'raid by us, defeated', 'by_us:voided': 'raid by us, voided', 'by_us:left': 'raid by us, left',
    'on_us:landed': 'raid on us, landed', 'on_us:repelled': 'raid on us, repelled', 'on_us:attacker_left': 'raid on us, attacker left', 'on_us:voided': 'raid on us, voided',
    'hulls:lost': 'hull lost', 'hulls:hit': 'hull hit', 'hulls:rebuild_started': 'rebuild started', 'hulls:rebuilt': 'rebuilt',
  };

  function el(tag, cls, text) {
    var n = doc.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = String(text);
    return n;
  }
  function put(n, parts) {
    (Array.isArray(parts) ? parts : [parts]).forEach(function (p) { if (p == null) return; n.appendChild(p.nodeType ? p : doc.createTextNode(String(p))); });
    return n;
  }
  function str(v) { return v == null ? '' : String(v); }
  function num(v) { return v == null || v === '' || !isFinite(Number(v)) ? null : Number(v); }
  function cur(w) { return el('span', 'cur', w); }
  function two(n) { return (n < 10 ? '0' : '') + n; }
  function hhmm(ms) { var d = new Date(Number(ms)); return two(d.getHours()) + ':' + two(d.getMinutes()); }
  function dayWord(ms) { var d = new Date(Number(ms)); return MONTHS[d.getMonth()] + ' ' + d.getDate(); }
  function grp(n) { return Math.round(Math.abs(n)).toLocaleString('en-US'); }
  function signed(n, dec) {
    var a = Math.abs(n), s = dec ? a.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec }) : grp(a);
    return (n < 0 ? '−' : n > 0 ? '+' : '') + s;
  }
  function invoke(cmd, args) {
    var T = window.__TAURI__;
    var core = T && (T.core || T.tauri);
    if (!core || typeof core.invoke !== 'function') return Promise.reject('no app');
    try { return Promise.resolve(core.invoke(cmd, args || {})); } catch (e) { return Promise.reject(e); }
  }
  function now() {
    try { if (window.StructsClock && typeof window.StructsClock.now === 'function') return Number(window.StructsClock.now()); } catch (e) { /* the wall */ }
    return Date.now();
  }
  function scopeKey() { return window.StructsScope ? window.StructsScope.get() : 'armada'; }
  function scopeWord(k) { return window.StructsScope ? window.StructsScope.word(k) : 'Armada'; }
  function guildOf(k) { var m = /^guild:(\d+-\d+)$/.exec(str(k)); return m ? m[1] : null; }

  // ── pure readings ───────────────────────────────────────────────────────
  function glyphOf(m) { return GLYPH[str(m && m.lane) + ':' + str(m && m.kind)] || null; }
  /* The live raids involving the scope, by us or on us. `who`: {me, team?, members?}.
   * Ids match whole (1-195 is not 1-1950). null = the raids were not read. */
  function liveCount(raids, scope, who) {
    if (!Array.isArray(raids)) return null;
    who = who || {};
    var g = guildOf(scope);
    if (g && !who.members) return null;
    var has = function (set, id) { return id != null && set && set.indexOf(str(id)) >= 0; };
    return raids.filter(function (r) {
      if (!r || !r.live) return false;
      if (scope === 'galaxy') return true;
      if (scope === 'me') return who.me != null && (str(r.attacker) === str(who.me) || str(r.defender) === str(who.me));
      if (g) return has(who.members, r.attacker) || has(who.members, r.defender);
      return r.our_side != null && r.our_side !== 'none';
    }).length;
  }
  /* A ring series ({ts_ms, <key>}) over the window: its last value, whether it held
   * all window, and the first sample's time when the ring starts inside the window. */
  function flat(samples, key, from) {
    var rows = (samples || []).filter(function (r) { return r && num(r[key]) != null; });
    if (!rows.length) return { value: null };
    var inWin = rows.filter(function (r) { return Number(r.ts_ms) >= from; });
    var before = rows.filter(function (r) { return Number(r.ts_ms) < from; }).pop();
    var seen = (before ? [before] : []).concat(inWin);
    var last = num(rows[rows.length - 1][key]);
    var same = seen.every(function (r) { return num(r[key]) === last; });
    return { value: last, flat: same, all: !!before, since: seen.length ? Number(seen[0].ts_ms) : null, first: seen.length ? num(seen[0][key]) : null };
  }
  function nice(v) {
    v = Math.max(Math.abs(v), 1);
    var p = Math.pow(10, Math.floor(Math.log10(v)));
    var m = [1, 2, 5, 10].filter(function (k) { return k * p >= v; })[0];
    return m * p;
  }

  // ── reads ───────────────────────────────────────────────────────────────
  var R = { raids: null, raidsAt: 0, roster: null, banks: null, banksAt: 0, members: {}, reqLines: {} };
  function readRaids() {
    if (R.raidsAt && now() - R.raidsAt < 30000) return Promise.resolve(R.raids);
    R.raidsAt = now();
    return invoke('mcp_raids').then(function (d) { R.raids = (d && Array.isArray(d.raids)) ? d.raids : null; return R.raids; }, function () { R.raids = null; return null; });
  }
  function readRoster() {
    if (R.roster) return Promise.resolve(R.roster);
    return invoke('mcp_roster').then(function (d) { R.roster = (d && d.rows) || []; return R.roster; }, function () { return []; });
  }
  function primary() {
    var rows = R.roster || [];
    if (window.StructsRef && window.StructsRef.primary) { try { var p = window.StructsRef.primary(rows); if (p) return p; } catch (e) { /* fall through */ } }
    return rows.filter(function (r) { return r && r.role === 'primary'; })[0] || null;
  }
  function readBanks() {
    if (R.banks && now() - R.banksAt < 60000) return Promise.resolve(R.banks);
    return invoke('terminal_guild_banks').then(function (d) { R.banks = d || null; R.banksAt = now(); return R.banks; }, function () { return null; });
  }
  function readMembers(gid) {
    if (R.members[gid]) return Promise.resolve(R.members[gid]);
    return invoke('terminal_guild_members', { guildId: gid }).then(function (d) {
      var rows = Array.isArray(d) ? d : (d && (d.members || d.rows)) || [];
      R.members[gid] = rows.map(function (r) { return str(r && (r.player_id || r.id)); }).filter(Boolean);
      return R.members[gid];
    }, function () { return null; });
  }
  /* A guild's join requests in the window: GUILD lines the scoped feed reads. */
  function readRequests(scope, from) {
    return invoke('mcp_feed_lines', { since_ms: Math.round(from), limit: 200, scope: scope, actor: 'GUILD' }).then(function (d) {
      var lines = (d && Array.isArray(d.lines)) ? d.lines : [];
      return lines.filter(function (l) { return l && (l.route === 'join_request' || /\basked to join\b/.test(str(l.words))); });
    }, function () { return null; });
  }

  // ── the Day card ────────────────────────────────────────────────────────
  var D = { el: null, win: '24h', scope: null, data: null, err: null, at: 0, seq: 0, opts: {}, cur: 0, pinned: false, live: null,
    guild: null, collapse: false, readout: null, hits: [], tableOn: false, fns: [], cursor: null, w: 0 };

  function dayCard(opts) {
    D.opts = opts || {};
    if (!D.el) {
      D.el = el('section', 'pnl span3 now-day');
      D.el.setAttribute('data-card', 'day');
      // A scope picked redraws Now (sitrep.js), which asks for this card again: the
      // scope differs from the one read, so it reads again (one read per pick).
      // The plot re-bins to its width (N1:9 at 200%): redraw when the window resizes.
      var t = null;
      window.addEventListener('resize', function () {
        if (t) clearTimeout(t);
        t = setTimeout(function () { t = null; if (D.el && D.el.isConnected && D.data && D.el.clientWidth !== D.w) draw(); }, 150);
      });
    }
    var k = scopeKey();
    if (k !== D.scope || !D.at || now() - D.at > 60000) refresh();
    else if (!D.el.firstChild) draw();
    return D.el;
  }
  function refresh() {
    var k = scopeKey(), w = D.win, seq = ++D.seq;
    var changed = k !== D.scope;
    D.scope = k;
    D.at = now();
    if (changed) { D.data = null; D.guild = null; D.cur = 0; D.pinned = false; }
    var g = guildOf(k);
    var reads = [
      invoke('viz_day', { window: w, scope: k }).then(function (v) { return v; }, function (e) { return { __err: str(e) }; }),
      readRaids(), readRoster(),
      g ? readMembers(g) : Promise.resolve(null),
      g ? readBanks() : Promise.resolve(null),
    ];
    return Promise.all(reads).then(function (r) {
      if (seq !== D.seq) return;
      var v = r[0];
      D.err = v && v.__err ? v.__err : null;
      D.data = v && !v.__err ? v : null;
      var me = primary();
      D.live = liveCount(R.raids, k, { me: me && me.player_id, members: r[3] });
      D.guild = g ? guildDay(g, r[4], D.data) : null;
      if (g && D.data) {
        return readRequests(k, Number(D.data.from_ms)).then(function (reqs) { if (seq !== D.seq) return; if (D.guild) D.guild.reqs = reqs; draw(); });
      }
      draw();
    });
  }
  /* What a guild's day holds: members and vault from the bank ring (A8's hourly
   * sample), the token from the bank row. */
  function guildDay(gid, banks, v) {
    var from = v ? Number(v.from_ms) : now() - 864e5;
    var ring = banks && banks.history ? banks.history[gid] : null;
    var bank = banks && Array.isArray(banks.banks) ? banks.banks.filter(function (b) { return b && str(b.guild_id) === gid; })[0] : null;
    return { id: gid, from: from, members: flat(ring, 'members', from), vault: flat(ring, 'vault_ualpha', from), bank: bank || null, reqs: null };
  }
  function markers(v) {
    return ((v && v.markers) || []).filter(function (m) { return glyphOf(m) && LANES.some(function (L) { return L[0] === m.lane; }); });
  }
  function quiet(gd, v) {
    if (!gd) return false;
    var moved = function (s) { return s && s.value != null && !s.flat; };
    if (moved(gd.members) || moved(gd.vault)) return false;
    if (!v) return true;
    var t = v.totals || {};
    if ((num(t.ore_net_g) || 0) !== 0 || (num(t.alpha_net_ualpha) || 0) !== 0) return false;
    return markers(v).length === 0;
  }

  function head() {
    var K = window.PixelKit;
    var v = D.data;
    var title = ['Day', SEP, scopeWord(D.scope)];
    var h = K.head(doc, { title: title, scope: null, ladder: { on: D.win, onPick: function (key) { D.win = key; D.cur = 0; D.pinned = false; refresh(); } }, more: false });
    var t = h.querySelector('h2');
    var after = t.nextSibling;
    if (v) h.insertBefore(el('span', 'xs hint', dayWord(v.from_ms) + ' ' + hhmm(v.from_ms) + ' – ' + dayWord(v.now_ms) + ' ' + hhmm(v.now_ms)), after);
    var left = D.opts.leftAt != null ? Number(D.opts.leftAt) : null;
    if (v && left != null && left >= Number(v.from_ms) && left <= Number(v.now_ms) && !D.collapse) {
      var lg = K.legend(doc, { aria: 'Rules', items: [{ mark: K.swatch(doc, function (s) { [0, 2, 4, 6].forEach(function (y) { s.rect(3, y, 1, 1, 'v-fh'); }); }), word: 'you left ' + hhmm(left) }] });
      lg.classList.add('xs');
      h.insertBefore(lg, after);
    }
    return h;
  }
  function draw() {
    paintBrief();
    var host = D.el;
    if (!host || !window.PixelKit) return;
    var focused = doc.activeElement && host.contains(doc.activeElement) ? doc.activeElement.getAttribute('data-mark') : null;
    host.innerHTML = '';
    D.hits = [];
    D.collapse = !!(D.guild && quiet(D.guild, D.data));
    host.setAttribute('data-scope', str(D.scope));
    host.toggleAttribute('data-collapsed', D.collapse);
    host.appendChild(head());
    var body = el('div', 'pnl-b v-pb');
    host.appendChild(body);
    var v = D.data;
    if (!v) { body.appendChild(window.PixelKit.noRecord(doc)); return; }
    if (D.collapse) collapsed(body, v);
    else chart(body, v);
    if (focused != null) { var f = host.querySelector('[data-mark="' + focused + '"]'); if (f) { try { f.focus(); } catch (e) { /* fine */ } } }
  }

  // The chart (N1:1): two panes, three lanes, readouts at the now end.
  function chart(body, v) {
    var K = window.PixelKit;
    var starts = (v.bins || []).map(Number);
    var n = starts.length;
    var bin = Number(v.bin_ms) || 600000;
    var width = D.el.clientWidth || 0;
    D.w = width;
    var plot = width > 0 && width < G.w * 2 + 48 ? Math.max(120, Math.floor((width - 48) / 2) - G.x0 - 70) : G.plot;
    var col = Math.max(1, Math.floor(plot / Math.max(1, n)));
    var k = 1;
    while (col < 2 && k < 12) { k += 1; col = Math.max(1, Math.floor(plot / Math.ceil(n / k))); }
    var pick = function (arr) { if (k === 1) return arr; var o = []; for (var i = k - 1; i < arr.length + k - 1; i += k) o.push(arr[Math.min(i, arr.length - 1)]); return o; };
    var oreV = pick((v.ore_net_g || []).map(num));
    var alV = pick((v.alpha_net_ualpha || []).map(function (x) { var y = num(x); return y == null ? null : y / 1e6; }));
    var a = K.axis({ start: starts[0], bin: bin * k, n: Math.ceil(n / k), x0: G.x0, col: col, now: Number(v.now_ms) });
    var marks = markers(v);
    // Lane layout first: the chart is as tall as its lanes stack.
    var lanes = LANES.map(function (L) {
      var ms = marks.filter(function (m) { return m.lane === L[0]; }).map(function (m) { return { t: Number(m.t_ms), glyph: glyphOf(m), src: m }; });
      return { key: L[0], label: L[1], marks: ms, rows: K.layoutLane(a, ms).rows };
    });
    var y = G.lanes;
    lanes.forEach(function (L) { L.top = y; y += L.rows * K.LANE; });
    var axisY = y + 3, H = y + 12;
    var totals = v.totals || {};
    var oreT = num(totals.ore_net_g), alT = num(totals.alpha_net_ualpha);
    var label = 'Day, ' + scopeWord(D.scope) + ', ' + WINDOW_WORD[D.win] + ': ore net ' + (oreT == null ? 'no record' : signed(oreT)) + ', alpha net ' + (alT == null ? 'no record' : signed(alT / 1e6)) + '.';
    var c = K.chart(doc, { w: G.w, h: H, label: label });
    c.el.setAttribute('data-chart', 'day');
    var s = c.svg;
    var tk = K.ticks(a, { label: 44 });
    var pane = function (vals, top, bot, unit) {
      var real = vals.filter(function (x) { return x != null; });
      var hi = nice(Math.max.apply(null, real.concat([0, 1])));
      var lo = Math.min.apply(null, real.concat([0])) < 0 ? -nice(Math.min.apply(null, real)) : 0;
      var mid = Math.round((top + bot) / 2);
      K.drawGrid(s, a, { rows: [top, mid, bot], ticks: tk, top: top - 1, bottom: bot + 1 });
      var r = K.drawStep(s, a, { top: top, bottom: bot, min: lo, max: hi, values: vals, fill: unit === 'ore' ? 'sparse' : null });
      c.lab([signed(hi) + ' ', cur(unit)], G.x0 - 4, top, 'rm xs hint');
      c.lab(signed((hi + lo) / 2), G.x0 - 4, mid, 'rm xs hint');
      c.lab(signed(lo), G.x0 - 4, bot, 'rm xs hint');
      return r;
    };
    var ore = pane(oreV, G.ore[0], G.ore[1], 'ore');
    var al = pane(alV, G.alpha[0], G.alpha[1], 'α');
    c.lab('Net' + SEP + 'ore', G.x0 + 4, G.ore[0] - 1, 'lbl-s hint');
    c.lab(['Net' + SEP, cur('α')], G.x0 + 4, G.alpha[0] - 1, 'lbl-s hint');
    var left = D.opts.leftAt != null ? Number(D.opts.leftAt) : null;
    if (left != null && left >= starts[0] && left <= Number(v.now_ms)) K.drawCursor(s, a.at(left), 0, y);
    K.drawNow(s, a.at(Number(v.now_ms)), 0, y + 1);
    lanes.forEach(function (L) {
      var r = K.drawLane(s, a, { top: L.top, marks: L.marks });
      L.placed = r.placed;
      c.lab(L.label, G.x0 - 4, L.top + 6, 'rm xs hint');
    });
    tk.forEach(function (t) { c.lab(t.text, t.x, axisY, 'c xs hint'); });
    if (tk.now) c.lab('now ' + tk.now.text, tk.now.x, axisY, 'xs');
    c.lab(tk.edge, G.x0 - 4, axisY, 'r xs hint');
    // The readouts at the now end, then the one live count.
    var rd = function (value, unit, words, yy, sm) {
      var d = el('div', 'v-rd');
      // A figure and its unit are one phrase in either reading direction (N1:7, <bdi>).
      d.appendChild(put(el('span', 'v-rv' + (sm ? ' sm' : '')), value == null ? [] : [put(el('bdi'), [value + ' ', cur(unit)])]));
      if (value == null) d.firstChild.appendChild(el('span', 'hint', 'no record'));
      d.appendChild(el('span', 'xs hint', words));
      return c.node(d, G.rd, yy);
    };
    rd(oreT == null ? null : signed(oreT), 'ore', 'held' + SEP + 'net' + SEP + WINDOW_WORD[D.win], 0, true);
    rd(alT == null ? null : signed(alT / 1e6), 'α', 'net' + SEP + WINDOW_WORD[D.win], 26, false);
    if (D.live != null) c.lab(liveDoor(D.live), G.x0 + a.width + 4, G.lanes + K.LANE + 6, 'm');
    // The markers: one roving tab stop over buttons on the glyphs.
    var all = [];
    lanes.forEach(function (L, li) { (L.placed || []).forEach(function (p) { all.push({ L: L, li: li, p: p }); }); });
    all.sort(function (x, z) { return x.p.mark.t - z.p.mark.t || x.li - z.li; });
    var rdo = K.readout(doc, { id: 'now-day-rd-' + D.seq, w: G.w });
    rdo.hidden = true;
    D.readout = rdo;
    if (D.cur >= all.length) D.cur = 0;
    all.forEach(function (o, i) {
      var b = el('button', 'v-hit');
      b.type = 'button';
      b.tabIndex = i === D.cur ? 0 : -1;
      b.setAttribute('data-mark', String(i));
      b.setAttribute('data-glyph', o.p.mark.glyph);
      b.setAttribute('data-lane', o.L.key);
      b.setAttribute('aria-label', markName(o.p.mark.src));
      b.setAttribute('aria-describedby', rdo.id);
      b.style.left = ((o.p.x - 1) * 2) + 'px';
      b.style.top = ((o.L.top + o.p.row * K.LANE) * 2) + 'px';
      var show = function () {
        D.cur = i;
        all.forEach(function (x, j) { x.btn.tabIndex = j === i ? 0 : -1; });
        // The dotted crosshair at the marker's minute (N1:2); its words go to the readout row.
        if (D.cursor && D.cursor.parentNode) D.cursor.parentNode.removeChild(D.cursor);
        if (K.drawCursor(s, a.at(o.p.mark.t), 0, y)) D.cursor = s.el.lastChild;
        readoutFor(o.p.mark.src, v, marks, oreV, alV, a);
      };
      b.addEventListener('mouseenter', show);
      b.addEventListener('focus', show);
      b.addEventListener('click', function () { show(); D.pinned = true; rdo.setAttribute('data-pinned', ''); });
      b.addEventListener('keydown', function (e) { onMarkKey(e, i, all); });
      o.btn = b;
      c.el.appendChild(b);
      D.hits.push(b);
    });
    c.el.setAttribute('role', 'group');
    c.el.setAttribute('aria-label', 'Day, ' + scopeWord(D.scope) + ', markers');
    var brk = K.brk(doc, c.el);
    body.appendChild(brk);
    body.appendChild(rdo);
    body.appendChild(legend(marks));
    var tbl = K.table(doc, { caption: 'Day, ' + scopeWord(D.scope) + ', ' + WINDOW_WORD[D.win], cols: ['Time', 'Net ore', 'Net α'],
      rows: starts.map(function (t, i) { var o = num((v.ore_net_g || [])[i]), q = num((v.alpha_net_ualpha || [])[i]); return [hhmm(t), o == null ? 'no record' : signed(o), q == null ? 'no record' : signed(q / 1e6, 1)]; }) });
    body.appendChild(tbl);
    var tb = D.el.querySelector('.pnl-h > button.lb');
    if (tb) K.tableToggle(tb, brk, tbl);
    void ore; void al;
  }
  function liveDoor(n) {
    var a = el('a', 'door');
    a.href = '#';
    a.setAttribute('data-live', String(n));
    a.setAttribute('aria-label', liveName(n));
    put(a, [n + ' live ']);
    var o = el('span', 'opn v-dir', '›');
    o.setAttribute('aria-hidden', 'true');
    a.appendChild(o);
    a.addEventListener('click', function (e) {
      e.preventDefault();
      var k = D.scope, me = primary();
      var live = (R.raids || []).filter(function (r) { return r && r.live && (k === 'galaxy' || r.our_side !== 'none'); });
      var at = live.length ? str(live[0].planet_id) : str(me && me.planet_id);
      if (at) invoke('mcp_raid_view_open', { planetId: at }).catch(function () { return null; });
    });
    return a;
  }
  function liveName(n) {
    var who = D.scope === 'me' ? 'you' : D.scope === 'galaxy' ? 'the galaxy' : guildOf(D.scope) ? scopeWord(D.scope) : 'our armada';
    var blk = window.NowRoom.block;
    return n + ' live, raids involving ' + who + ', by us or on us' + (blk ? ', at block ' + Number(blk).toLocaleString('en-US') : '') + ', Map';
  }
  function legend(marks) {
    var G2 = window.StructsGlyphs, K = window.PixelKit;
    var n = {};
    marks.forEach(function (m) { var g = glyphOf(m); n[g] = (n[g] || 0) + (Number(m.count) || 1); });
    var items = LEGEND.filter(function (g) { return n[g]; }).map(function (g) { return { mark: G2.swatch(doc, g), word: G2.get(g).word + SEP + n[g] }; });
    return K.legend(doc, { aria: 'Markers', items: items });
  }
  function lineOf(id) {
    if (id == null || !window.StructsFeed) return null;
    var hit = null;
    var walk = function (ls) { (ls || []).forEach(function (l) { if (hit || !l) return; if (str(l.id) === str(id)) hit = l; else if (Array.isArray(l.lines)) walk(l.lines); }); };
    walk(window.StructsFeed.lines());
    return hit;
  }
  function markName(m) {
    var line = lineOf(m.line_id);
    var t = line && line.span ? hhmm(line.span.from_ms) + ' to ' + hhmm(line.span.to_ms) : hhmm(m.t_ms);
    var words = line && window.FeedLine ? window.FeedLine.words(line) : str(m.words);
    var phrase = PHRASE[m.lane + ':' + m.kind];
    return [t, words, phrase + (Number(m.count) > 1 ? ', ' + m.count : '')].filter(Boolean).join(', ');
  }
  function readoutFor(m, v, marks, oreV, alV, a) {
    var K = window.PixelKit, FL = window.FeedLine;
    var line = lineOf(m.line_id);
    var node;
    if (line && FL) node = FL.node(line, { nav: D.opts.nav });
    else {
      node = el('div', 'fl');
      node.appendChild(el('span', 'tm', hhmm(m.t_ms)));
      node.appendChild(el('span', 'ic n'));
      node.appendChild(el('span', 'fl-w', str(m.words) || PHRASE[m.lane + ':' + m.kind]));
      node.appendChild(el('span'));
    }
    node.removeAttribute('role');
    var i = Math.max(0, Math.min(oreV.length - 1, a.binOf(Number(m.t_ms))));
    var t = Number(m.t_ms);
    var count = function (lane, kinds) { return marks.filter(function (x) { return x.lane === lane && kinds.indexOf(x.kind) >= 0 && Number(x.t_ms) <= t; }).reduce(function (s, x) { return s + (Number(x.count) || 1); }, 0); };
    var lost = count('hulls', ['lost']), rebuilt = count('hulls', ['rebuilt']), started = count('hulls', ['rebuild_started']);
    var vals = [hhmm(t)];
    if (oreV[i] != null) vals.push(K.kv(doc, 'ore net', signed(oreV[i])));
    if (alV[i] != null) vals.push(K.kv(doc, 'α net', signed(alV[i], 1)));
    vals.push('hulls ' + lost + ' lost' + SEP + rebuilt + ' rebuilt' + SEP + Math.max(0, started - rebuilt) + ' building');
    D.readout.hidden = false;
    D.readout.set({ line: node, values: vals });
    D.readout.setAttribute('data-mark-at', String(t));
  }
  function onMarkKey(e, i, all) {
    var rtl = e.target.closest && e.target.closest('[dir="rtl"]');
    var k = e.key, j = null;
    if (k === 'ArrowRight' || k === 'ArrowLeft') { j = i + ((k === 'ArrowRight') !== !!rtl ? 1 : -1); }
    else if (k === 'ArrowUp' || k === 'ArrowDown') {
      var li = all[i].li + (k === 'ArrowDown' ? 1 : -1), t = all[i].p.mark.t, best = null;
      all.forEach(function (o, x) { if (o.li === li && (best == null || Math.abs(o.p.mark.t - t) < Math.abs(all[best].p.mark.t - t))) best = x; });
      j = best;
    } else if (k === 'Enter') {
      e.preventDefault();
      D.pinned = true;
      D.readout.setAttribute('data-pinned', '');
      return;
    } else if (k === 'Escape') {
      if (D.pinned) { e.preventDefault(); D.pinned = false; D.readout.removeAttribute('data-pinned'); }
      return;
    } else return;
    e.preventDefault();
    if (j == null || j < 0 || j >= all.length) return;
    all[j].btn.focus();
  }

  // The collapsed day of a guild that did not move (N1:4): its readouts and the one event.
  function collapsed(body, v) {
    var K = window.PixelKit, gd = D.guild, word = scopeWord(D.scope);
    var row = el('div', 'rowx fw g24 now-rds');
    row.setAttribute('role', 'list');
    row.setAttribute('aria-label', 'Day, ' + word);
    var item = function (value, words, key) {
      var d = el('div', 'now-rd');
      d.setAttribute('role', 'listitem');
      d.setAttribute('data-rd', key);
      d.appendChild(put(el('span', 'v-rv'), put(el('bdi'), value)));
      d.appendChild(el('span', 'xs hint', words.filter(Boolean).join(SEP)));
      row.appendChild(d);
    };
    var span = function (s) { return s.flat ? (s.all ? 'all day' : 'since ' + hhmm(s.since)) : (s.first != null ? 'from ' + grp(s.first) : null); };
    if (gd.members.value != null) item(grp(gd.members.value), ['members', span(gd.members)], 'members');
    if (gd.vault.value != null) {
      var b = gd.bank, tok = b && num(b.supply) != null ? num(b.supply) / 1e6 : null, per = b && num(b.ratio) != null ? num(b.ratio) : null;
      item([grp(gd.vault.value / 1e6) + ' ', cur('α')], ['vault', span(gd.vault), tok != null ? grp(tok) + ' tokens' : null, per != null ? per.toFixed(2) + ' α per token' : null], 'vault');
    }
    var reqs = gd.reqs;
    if (reqs) item(String(reqs.length), [reqs.length === 1 ? 'join request' : 'join requests'].concat(reqs.length ? [reqs.map(function (l) { return hhmm(l.t_ms); }).slice(0, 3).join(', ')] : []), 'requests');
    var mc = v.marker_counts || {};
    var sum = function (o) { return Object.keys(o || {}).reduce(function (s, x) { return s + (Number(o[x]) || 0); }, 0); };
    item(String(sum(mc.by_us) + sum(mc.on_us)), ['raids by or on ' + word, D.live == null ? null : (D.live ? D.live + ' live' : 'none live')], 'raids');
    body.appendChild(row);
    // The one lane: the requests, at their minute.
    var starts = (v.bins || []).map(Number);
    var a = K.axis({ start: starts[0], bin: Number(v.bin_ms) || 600000, n: starts.length, x0: G.x0, col: Math.max(1, Math.floor(G.plot / Math.max(1, starts.length))), now: Number(v.now_ms) });
    var marks = (reqs || []).map(function (l) { return { t: Number(l.t_ms), line: l }; });
    var c = K.chart(doc, { w: G.w, h: 26, label: 'Day, ' + word + ': ' + (reqs ? reqs.length + ' join request' + (reqs.length === 1 ? '' : 's') : 'no record') + '.' });
    c.el.setAttribute('data-chart', 'requests');
    var s = c.svg, tk = K.ticks(a, { label: 44 });
    var L = K.layoutLane(a, marks);
    K.drawGrid(s, a, { rows: [12], ticks: tk, top: 0, bottom: 12, base: false });
    K.drawNow(s, a.at(Number(v.now_ms)), 0, 13);
    L.placed.forEach(function (p) { s.rect(p.x + 2, 3, 6, 6, 'v-fsc'); });
    c.lab('Requests', G.x0 - 4, 6, 'rm xs hint');
    tk.forEach(function (t) { c.lab(t.text, t.x, 15, 'c xs hint'); });
    if (tk.now) c.lab('now ' + tk.now.text, tk.now.x, 15, 'xs');
    c.lab(tk.edge, G.x0 - 4, 15, 'r xs hint');
    var rdo = K.readout(doc, { id: 'now-day-rd-' + D.seq, w: G.w });
    rdo.hidden = true;
    D.readout = rdo;
    L.placed.forEach(function (p, i) {
      var b = el('button', 'v-hit');
      b.type = 'button';
      b.tabIndex = i === 0 ? 0 : -1;
      b.setAttribute('data-mark', String(i));
      b.setAttribute('aria-label', hhmm(p.mark.t) + ', ' + (window.FeedLine ? window.FeedLine.words(p.mark.line) : str(p.mark.line.words)));
      b.setAttribute('aria-describedby', rdo.id);
      b.style.left = ((p.x - 1) * 2) + 'px';
      b.style.top = '0px';
      var show = function () { rdo.hidden = false; var nd = window.FeedLine ? window.FeedLine.node(p.mark.line, { nav: D.opts.nav }) : el('div', 'fl', str(p.mark.line.words)); nd.removeAttribute('role'); rdo.set({ line: nd, values: [hhmm(p.mark.t)] }); };
      b.addEventListener('mouseenter', show);
      b.addEventListener('focus', show);
      c.el.appendChild(b);
      D.hits.push(b);
    });
    body.appendChild(K.brk(doc, c.el));
    body.appendChild(rdo);
    var sw = K.swatch(doc, function (q) { q.rect(1, 1, 6, 6, 'v-fsc'); });
    body.appendChild(K.legend(doc, { aria: 'Markers', items: [{ mark: sw, word: 'join request' + SEP + (reqs ? reqs.length : 0) }] }));
  }

  // ── The brief (r25 A, "Alerts at the edge"): the headline, the window's three
  // numbers and your machines. Three sizes only (28 · 16 · 12), one fact per line,
  // the game's ladders. The alerts beside it are Sitrep's Needs you and Since you left.
  var WIN_HEAD = { '1h': 'Last hour', '8h': 'Last 8 hours', '24h': 'Last 24 hours', '7d': 'Last 7 days', '30d': 'Last 30 days' };
  // Each Order in the words a player uses for what it does (System's two are Health's).
  var VERB = { harvest: 'Mining', build: 'Building', infuse: 'Infusing', sweep: 'Sweeping', replicate: 'Replicating',
    cluster_work: 'Cluster work', cluster_sign: 'Cluster signing', defend: 'Defending', response: 'Responding',
    raid: 'Raiding', patrol: 'Patrolling', rebuild_losses: 'Rebuilding' };
  var NOUN = { signed: 'builds' };
  var B = { head: null, brief: null, opts: {}, hooked: false, seq: 0 };

  function words(n, one, many) { return n === 1 ? one : grp(n) + ' ' + many; }
  /* The one sentence the room leads with (pure). m: {needs, onUs, blocked, stuck (the one
   * blocked machine line), running, replicants}. */
  function headline(m) {
    m = m || {};
    var first = m.onUs > 0 ? (m.onUs === 1 ? 'A raid on you is live.' : grp(m.onUs) + ' raids on you are live.')
      : m.needs > 0 ? (m.needs === 1 ? 'One thing needs you.' : grp(m.needs) + ' things need you.')
      : 'Quiet.';
    var second = m.blocked > 0 ? (m.blocked === 1 && m.stuck ? m.stuck.name + ' is ' + m.stuck.words + '.' : m.blocked === 1 ? 'One machine is stuck.' : grp(m.blocked) + ' machines are stuck.')
      : m.running > 0 && m.replicants > 0 ? words(m.replicants, 'One replicant', 'replicants') + ' working.'
      : m.running > 0 ? words(m.running, 'One machine', 'machines') + ' running.'
      : '';
    return second ? first + ' ' + second : first;
  }
  function awayWords(ms) {
    var m = Math.round(ms / 60000);
    if (m < 60) return words(Math.max(1, m), '1 minute', 'minutes');
    var h = Math.round(m / 60);
    if (h < 48) return words(h, '1 hour', 'hours');
    return words(Math.round(h / 24), '1 day', 'days');
  }
  /* A signed figure on its ladder: +3.69Kg, −310α (never a bare 0 for unread). */
  function ladder(v, kind) {
    var U = window.StructsUnits;
    if (v == null || !U) return null;
    var f = kind === 'ore' ? U.fmtOre : kind === 'alpha' ? U.fmtAlpha : U.fmtWatts;
    return (v < 0 ? '−' : v > 0 ? '+' : '') + f(Math.abs(v));
  }
  /* Power used over the scope's own rows: you (the primary) or the armada (every row
   * with a capacity). A guild's or the galaxy's power is not ours to read here: null. */
  function powerOf(scope) {
    var rows = R.roster;
    if (!rows) return null;
    var list = scope === 'me' ? [primary()] : scope === 'armada' ? rows : [];
    var load = 0, cap = 0, seen = false;
    list.forEach(function (r) {
      var c = r && num(r.capacity), l = r && num(r.load);
      if (c == null || l == null) return;
      cap += c; load += l; seen = true;
    });
    if (!seen || !(cap > 0)) return null;
    return { pct: Math.round(100 * load / cap), free: Math.max(0, cap - load) };
  }
  function orderKey(r) { return str(r && r.id).toLowerCase().replace(/^auto_/, ''); }
  function rateWords(b) {
    var n = b && num(b.used);
    if (!(n > 0)) return null;
    var noun = str(b.unit).replace(/\/h$/, '') || 'acts';
    noun = NOUN[noun] || noun;
    if (n === 1) noun = noun.replace(/s$/, '');
    return grp(n) + ' ' + noun + ' an hour';
  }
  /* One Order as a machine line (pure): null when it is switched off or System's. */
  function machineOf(r) {
    if (!r) return null;
    var room = str(r.room).toLowerCase();
    if (room === 'system') return null;
    var key = orderKey(r);
    var name = VERB[key] || str(r.name).split(' · ')[0];
    var st = str(r.state).toLowerCase();
    var held = 'on' in r ? !!r.hold : st === 'holding';
    if ('on' in r && !r.on && !r.hold) return null;
    if (held) return { id: str(r.id), name: name, tone: 'off', words: 'held until you resume' };
    if (st === 'blocked') return { id: str(r.id), name: name, tone: 'warn', words: 'blocked' + (r.blocked_by ? ' by ' + str(r.blocked_by) : '') + (r.blocked_detail ? SEP + str(r.blocked_detail) : '') };
    if (r.waits) return { id: str(r.id), name: name, tone: 'wait', words: 'waiting: ' + str(r.waits) };
    return { id: str(r.id), name: name, tone: 'ok', words: rateWords(r.budget) || 'running' };
  }
  function machines() {
    var O = window.Orders;
    if (!O || !O.live || !O.live()) return null;
    return O.rows().map(machineOf).filter(Boolean);
  }
  function onUs() {
    if (!Array.isArray(R.raids)) return 0;
    return R.raids.filter(function (r) { return r && r.live && r.our_side === 'defender'; }).length;
  }
  function hook() {
    if (B.hooked) return;
    B.hooked = true;
    if (window.Orders && window.Orders.on) window.Orders.on(paintBrief);
  }
  /* The room's head: the one sentence, then block · time · how long you were away. */
  function nowHead(opts) {
    B.opts = Object.assign({}, B.opts, opts || {});
    if (!B.head) {
      B.head = el('header', 'now-head');
      B.head.setAttribute('data-card', 'head');
    }
    hook();
    paintHead();
    return B.head;
  }
  function paintHead() {
    var h = B.head;
    if (!h) return;
    h.innerHTML = '';
    var ms = machines() || [];
    var reps = (R.roster || []).filter(function (r) { return r && r.role !== 'primary' && r.player_id; }).length;
    var t = el('h2', 'big now-t1', headline({ needs: Number(B.opts.needs) || 0, onUs: onUs(),
      blocked: ms.filter(function (m) { return m.tone === 'warn'; }).length, stuck: ms.filter(function (m) { return m.tone === 'warn'; })[0] || null,
      running: ms.filter(function (m) { return m.tone === 'ok' || m.tone === 'wait'; }).length, replicants: reps }));
    h.appendChild(t);
    var left = B.opts.leftAt != null ? Number(B.opts.leftAt) : null;
    var sub = [window.NowRoom.block ? 'Block ' + grp(window.NowRoom.block) : null, hhmm(now()),
      left != null && now() - left >= 60000 ? 'you were away ' + awayWords(now() - left) : null].filter(Boolean);
    h.appendChild(el('p', 'now-sub', sub.join(SEP)));
  }
  /* The window's numbers and the machines: one element, kept across Sitrep's redraws. */
  function brief(opts) {
    B.opts = Object.assign({}, B.opts, opts || {});
    if (!B.brief) {
      B.brief = el('div', 'now-main');
      B.brief.setAttribute('data-card', 'brief');
    }
    hook();
    if (!R.roster) readRoster().then(paintBrief);
    if (!R.raidsAt) readRaids().then(paintBrief);
    drawBrief();
    return B.brief;
  }
  function paintBrief() { drawBrief(); paintHead(); }
  function tile(label, value, sub, key) {
    var t = el('div', 'now-tile');
    t.setAttribute('role', 'listitem');
    t.setAttribute('data-tile', key);
    t.appendChild(el('span', 'lbl-s hint', label));
    if (value == null) t.appendChild(el('span', 'now-t2 hint', 'no record'));
    else t.appendChild(put(el('span', 'big now-big'), el('bdi', null, value)));
    if (sub) t.appendChild(el('span', 'now-t2 hint', sub));
    return t;
  }
  function drawBrief() {
    var host = B.brief;
    if (!host) return;
    host.innerHTML = '';
    var v = D.scope === scopeKey() ? D.data : null;
    var tot = (v && v.totals) || {};
    var sec = el('section', 'now-sec');
    var lid = 'now-win-' + (++B.seq);
    var lab = el('h3', 'lbl-s hint now-lbl', WIN_HEAD[D.win] || 'Last 24 hours');
    lab.id = lid;
    sec.appendChild(lab);
    var tiles = el('div', 'now-tiles');
    tiles.setAttribute('role', 'list');
    tiles.setAttribute('aria-labelledby', lid);
    tiles.appendChild(tile('Ore held', ladder(num(tot.ore_net_g), 'ore'), null, 'ore'));
    tiles.appendChild(tile('Alpha', ladder(num(tot.alpha_net_ualpha), 'alpha'), null, 'alpha'));
    var p = powerOf(D.scope || scopeKey());
    if (p) tiles.appendChild(tile('Power used', p.pct + '%', window.StructsUnits.fmtWatts(p.free) + ' free', 'power'));
    sec.appendChild(tiles);
    host.appendChild(sec);
    var ms = machines();
    if (!ms || !ms.length) return;
    var ms2 = el('section', 'now-sec');
    var mid = 'now-mach-' + B.seq;
    var ml = el('h3', 'lbl-s hint now-lbl', 'Your machines');
    ml.id = mid;
    ms2.appendChild(ml);
    var g = el('div', 'now-mach');
    g.setAttribute('role', 'list');
    g.setAttribute('aria-labelledby', mid);
    ms.forEach(function (m) {
      var r = el('div', 'now-m');
      r.setAttribute('role', 'listitem');
      r.setAttribute('data-order', m.id);
      r.setAttribute('data-tone', m.tone);
      var dot = el('span', 'now-dot ' + m.tone);
      dot.setAttribute('aria-hidden', 'true');
      r.appendChild(dot);
      var a = el('a', 'now-t2 hi', m.name);
      a.href = '#';
      a.addEventListener('click', function (e) { e.preventDefault(); if (B.opts.nav) B.opts.nav('order', m.id); });
      r.appendChild(a);
      r.appendChild(el('span', 'now-t2', m.words));
      g.appendChild(r);
    });
    ms2.appendChild(g);
    host.appendChild(ms2);
  }

  // The block the live count is read at (its name says it): the GRASS block frame.
  if (window.StructsEvents) {
    window.StructsEvents.listen('grass-event', function (e) {
      var ev = e && e.payload;
      if (!ev || str(ev.category) !== 'block') return;
      var d = ev.detail;
      if (typeof d === 'string') { try { d = JSON.parse(d); } catch (x) { d = null; } }
      var h = d && Number(d.height);
      if (!(isFinite(h) && h > 0)) return;
      window.NowRoom.block = h;
      if (B.head && B.head.isConnected) paintHead();
      var a = D.el && D.el.querySelector('a.door[data-live]');
      if (a) a.setAttribute('aria-label', liveName(Number(a.getAttribute('data-live'))));
    });
  }

  window.NowRoom = {
    dayCard: dayCard,
    head: nowHead,
    brief: brief,
    headline: headline,
    machineOf: machineOf,
    refresh: refresh,
    liveCount: liveCount,
    glyphOf: glyphOf,
    flat: flat,
    block: null,
    state: function () { return { win: D.win, scope: D.scope, live: D.live, collapse: D.collapse, data: D.data, guild: D.guild }; },
    /* Forget what was read (a test, or a fresh window). */
    reset: function () { R.raids = null; R.raidsAt = 0; R.roster = null; R.banks = null; R.banksAt = 0; R.members = {}; D.at = 0; },
  };
})();
