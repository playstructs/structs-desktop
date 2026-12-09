// Characters and history (r24 Phase 6A, board H1 frames 1–4 and 4r).
//
// Every line here is a record the app already keeps (feed lines, the rollup, the
// registry, the influence tape); nothing is narrated that the record cannot back.
//
//   StructsHistory.logCard(o)        Now › Log (H1:1): since you left · 24h · 7d · 14d,
//                                     Names (the cast and the filter), the night by
//                                     watch with its tally, the machine folded into
//                                     `n more` at the end of each watch. One card kept
//                                     across Now's redraws. o = {nav, leftAt}
//   StructsHistory.filter(id[, kind]) press a name: the Log narrows to its lines, and
//                                     a rival's page (H1:2) or one of ours' service
//                                     record (H1:3) draws beside it
//   StructsHistory.rival(host, id)    the rival's record (vitals, between us 14 d, his
//                                     guild 14 d, the Target reason)
//   StructsHistory.service(host, id)  a replicant's service record (14 d, callsign, hulls)
//   StructsHistory.chronicle(host, gid)  a guild's week (H1:4, 4r): tally, four lanes,
//                                     the week's turning points
//   StructsHistory.guildPage(box, gid, overview)  Overview · Chronicle on a guild's page
//   StructsHistory.model / rivalModel / serviceModel / chronicleModel  pure (tests)
//
// The name `StructsHistory` (never `History`: that is the browser's own).
//
// SECURITY. Names, guild names and other players' words are drawn as text only.
(function () {
  'use strict';
  if (window.StructsHistory) return;

  var doc = document;
  var NB = ' ';
  var SEP = NB + '· ';
  var DAY = 86400000;
  var WINDOWS = [['since', 'Since you left'], ['24h', '24h'], ['7d', '7d'], ['14d', '14d']];
  var WIN_MS = { '24h': DAY, '7d': 7 * DAY, '14d': 14 * DAY };
  var NAMES_SHOWN = 6;

  // ── small parts ──────────────────────────────────────────────────────────
  function el(tag, cls, text) {
    var n = doc.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = String(text);
    return n;
  }
  function put(host, parts) {
    (Array.isArray(parts) ? parts : [parts]).forEach(function (p) {
      if (p == null || p === false) return;
      host.appendChild(typeof p === 'object' && p.nodeType ? p : doc.createTextNode(String(p)));
    });
    return host;
  }
  function str(v) { return v == null ? '' : String(v); }
  function num(v) { if (v == null || v === '') return null; var n = Number(v); return isFinite(n) ? n : null; }
  function commas(n) { return Math.round(Math.abs(Number(n))).toLocaleString('en-US'); }
  function invoke(cmd, args) {
    var T = window.__TAURI__;
    if (!T || !T.core || typeof T.core.invoke !== 'function') return Promise.reject(new Error('no app'));
    return T.core.invoke(cmd, args || {});
  }
  function read0(cmd, args) { return invoke(cmd, args).then(function (v) { return v; }, function () { return null; }); }
  function door(words, fn, name) {
    var a = el('a', 'door');
    a.href = 'javascript:void(0)';
    put(a, [words, NB]);
    var o = a.appendChild(el('span', 'opn v-dir', '›'));
    o.setAttribute('aria-hidden', 'true');
    if (name) a.setAttribute('aria-label', name);
    a.addEventListener('click', function (e) { e.preventDefault(); fn(); });
    return a;
  }
  /* A list item in a role=list row (no bullets: the kit's rows are flex). */
  function li(list, cls, text) { list.setAttribute('role', 'list'); var n = list.appendChild(el('span', cls, text)); n.setAttribute('role', 'listitem'); return n; }
  function btn(cls, text) { var b = el('button', cls, text); b.type = 'button'; return b; }
  function clockNow() { var C = window.StructsClock; return C && C.now ? Number(C.now()) : Date.now(); }
  function two(n) { return (n < 10 ? '0' : '') + n; }
  function hhmm(ms) { var d = new Date(Number(ms)); return two(d.getHours()) + ':' + two(d.getMinutes()); }
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function dayWord(ms) { var d = new Date(Number(ms)); return MON[d.getMonth()] + ' ' + d.getDate(); }
  function lastMs(l) { return Number((l && l.span && l.span.to_ms) || (l && l.t_ms) || 0); }
  function FL() { return window.FeedLine || null; }
  function cmd() { return window.Command || null; }
  var uid = 0;
  function newId(p) { uid += 1; return 'hist-' + p + '-' + uid; }
  function hours(blocks, bms) { var P = window.Payoff; return P && P.words ? P.words.hours(blocks, bms) : null; }
  function sayStatus(node, words) { if (node && node.textContent !== words) node.textContent = words; }

  // ── who a line names (the cast) ─────────────────────────────────────────
  var PERSON = { player: 1, replicant: 1, guild: 1 };
  function namesIn(l) {
    var out = [], seen = {};
    [l && l.subject].concat((l && l.refs) || []).forEach(function (r) {
      if (!r || !PERSON[r.kind] || r.id == null) return;
      var id = str(r.id);
      if (seen[id]) return;
      seen[id] = true;
      out.push({ id: id, kind: r.kind, label: str(r.label || r.id) });
    });
    return out;
  }
  /* Every name the lines carry, counted by the lines that name it, most first,
   * ties newest first (H1:1 note 5). Pure. */
  function cast(lines) {
    var by = {};
    (lines || []).forEach(function (l) {
      namesIn(l).forEach(function (n) {
        var c = by[n.id] || (by[n.id] = { id: n.id, kind: n.kind, label: n.label, n: 0, last: 0 });
        c.n += 1;
        c.last = Math.max(c.last, lastMs(l));
      });
    });
    return Object.keys(by).map(function (k) { return by[k]; }).sort(function (a, b) { return b.n - a.n || b.last - a.last; });
  }
  function names(l, id) { return namesIn(l).some(function (n) { return n.id === id; }) || /* a raid fold names its planet's people */ ((l && l.lines) || []).some(function (c) { return names(c, id); }); }

  // ── the Log model (pure) ─────────────────────────────────────────────────
  /* lines → {watches, cast, count, shown} for a window [from, to] and an optional name. */
  function model(lines, o) {
    o = o || {};
    var F = FL();
    // A line stamped a moment past the clock (a result line just signed) still shows.
    var ls = (lines || []).filter(function (l) { return l && !l.quiet && lastMs(l) >= (o.from || 0); });
    var all = ls;
    if (o.name) ls = ls.filter(function (l) { return names(l, o.name); });
    var to = o.to == null ? null : ls.reduce(function (t, l) { return Math.max(t, lastMs(l)); }, o.to);
    var ws = F && F.watches ? F.watches(ls, { from: o.from, to: to }) : [];
    var shown = ws.reduce(function (t, w) { return t + w.kept.length; }, 0);
    return { watches: ws, cast: cast(all), count: ls.length, shown: shown };
  }

  // ── the Log card (H1:1) ─────────────────────────────────────────────────
  var L = {
    card: null, body: null, status: null, win: 'since', name: null, nameKind: null, nameLabel: null,
    lines: null, readAt: 0, reading: null, opened: {}, expanded: {}, more: false, nav: null, aside: null, contest: null, widened: false,
  };
  function leftAt() { var F = window.StructsFeed; return F && F.leftAt ? F.leftAt() : null; }
  function fromOf(win) {
    var now = clockNow();
    if (win === 'since') { var l = leftAt(); return l != null ? l : now - DAY; }
    return now - (WIN_MS[win] || DAY);
  }
  function winWords() {
    if (L.win === 'since') { var l = leftAt(); return 'since ' + (l != null ? hhmm(l) : 'you left'); }
    return L.win.replace(/d$/, ' d').replace(/h$/, ' h');
  }
  function readLines() {
    var args = { since_ms: Math.floor(fromOf(L.win)), limit: 1000 };
    if (L.name) args.subject = { kind: L.nameKind || null, id: L.name };
    var key = JSON.stringify(args);
    if (L.lines && L.key === key && Date.now() - L.readAt < 30000) return Promise.resolve(L.lines);
    return read0('mcp_feed_lines', args).then(function (r) {
      var lines = Array.isArray(r) ? r : ((r && r.lines) || null);
      if (!lines) { var F = window.StructsFeed; lines = F ? F.lines() : []; }
      L.lines = lines; L.key = key; L.readAt = Date.now();
      return lines;
    });
  }
  /* The read window's lines plus every line the app sent since (StructsFeed's live
   * copy: a result line, a fold that grew), one per id, the newer copy winning. */
  function merged() {
    var F = window.StructsFeed, by = {}, out = [];
    (L.lines || []).concat(F && F.lines ? F.lines() : []).forEach(function (l) {
      if (!l || l.id == null) return;
      var k = str(l.id);
      if (by[k] == null) { by[k] = out.length; out.push(l); } else out[by[k]] = l;
    });
    return out;
  }
  function windowSeg() {
    var row = el('div', 'rowx g8 hist-win');
    var seg = row.appendChild(el('div', 'seg sm xs'));
    seg.setAttribute('role', 'radiogroup');
    seg.setAttribute('aria-label', 'Window');
    WINDOWS.forEach(function (w, i) {
      var b = seg.appendChild(btn(null, w[1]));
      b.setAttribute('role', 'radio');
      b.setAttribute('data-win', w[0]);
      var on = L.win === w[0];
      b.setAttribute('aria-checked', on ? 'true' : 'false');
      b.tabIndex = on ? 0 : -1;
      b.addEventListener('click', function () { setWindow(w[0]); });
      b.addEventListener('keydown', function (e) {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        e.preventDefault();
        setWindow(WINDOWS[(i + (e.key === 'ArrowRight' ? 1 : WINDOWS.length - 1)) % WINDOWS.length][0], true);
      });
    });
    return row;
  }
  function namesRow(c) {
    var g = el('div', 'rowx g8 hist-names');
    g.setAttribute('role', 'group');
    var lab = g.appendChild(el('span', 'lbl-s hint', L.name ? 'Names' : 'Names' + SEP + c.length));
    lab.id = newId('names');
    g.setAttribute('aria-labelledby', lab.id);
    var list = L.name ? c.filter(function (x) { return x.id === L.name; }) : c;
    if (L.name && !list.length) list = [{ id: L.name, kind: L.nameKind, label: L.nameLabel || L.name, n: 0 }];
    var shown = L.more || L.name ? list : list.slice(0, NAMES_SHOWN);
    shown.forEach(function (x) {
      var b = g.appendChild(btn('chip hist-name', x.label + ' ' + x.n));
      b.setAttribute('data-name', x.id);
      b.setAttribute('aria-pressed', L.name === x.id ? 'true' : 'false');
      b.setAttribute('aria-label', x.label + ', ' + x.n + ' line' + (x.n === 1 ? '' : 's'));
      b.addEventListener('click', function () { if (L.name === x.id) clearName(); else filter(x.id, x.kind, x.label); });
    });
    if (!L.name && list.length > NAMES_SHOWN && !L.more) {
      var m = g.appendChild(btn('lb', (list.length - NAMES_SHOWN) + ' more'));
      m.setAttribute('aria-expanded', 'false');
      m.addEventListener('click', function () { L.more = true; draw(); });
    }
    if (L.name) {
      var cl = g.appendChild(btn('lb', 'Clear'));
      cl.setAttribute('data-clear', '');
      cl.setAttribute('aria-label', 'Clear name filter, ' + (L.nameLabel || L.name) + '; the window stays as it is');
      cl.addEventListener('click', clearName);
    }
    return g;
  }
  function markContest(listEl, lines) {
    lines.forEach(function (l) {
      if (str(l.actor) !== 'REGISTRY' || !(FL() && FL().isContestLine(l))) return;
      var n = listEl.querySelector('.fl[data-line="' + str(l.id).replace(/"/g, '') + '"]');
      if (n) n.setAttribute('data-ctx', 'contest');
    });
  }
  function watchBlock(w) {
    var F = FL();
    var g = el('section', 'col hist-watch');
    g.setAttribute('role', 'group');
    var h = g.appendChild(el('div', 'rowx g8 hist-wh'));
    var h3 = h.appendChild(el('h3', 'lbl', w.words));
    h3.id = newId('w');
    h3.title = w.name;
    g.setAttribute('aria-labelledby', h3.id);
    g.setAttribute('data-watch', w.words);
    if (w.head) h.appendChild(el('p', 'xs hint hist-tally', w.head));
    var open = !!L.opened[w.from];
    var kept = open ? w.lines : w.kept;
    if (kept.length) {
      var list = F.list(kept, { arranged: true, expanded: L.expanded, nav: L.nav || undefined, label: w.words, stk: true });
      markContest(list, kept);
      began(list, kept);
      g.appendChild(list);
    }
    if (w.folded.length) {
      var b = g.appendChild(btn('lb hist-more', open ? 'Hide ' + w.folded.length + ' lines' : w.folded.length + ' more'));
      b.setAttribute('aria-expanded', open ? 'true' : 'false');
      b.setAttribute('aria-label', (open ? 'Hide ' : 'Show ') + w.folded.length + ' more lines, ' + w.words);
      b.setAttribute('data-fold-watch', String(w.from));
      b.addEventListener('click', function () { L.opened[w.from] = !open; draw(); var x = L.card && L.card.querySelector('[data-fold-watch="' + w.from + '"]'); if (x) try { x.focus(); } catch (e) { /* jsdom */ } });
    }
    return g;
  }
  /* A rival's first raid on us in the window reads `where it began` (H1:2), with its
   * door to the review against doctrine. */
  function began(listEl, lines) {
    if (!L.name || L.nameKind === 'guild') return;
    var raids = lines.filter(function (l) { return str(l.actor) === 'THEM' && /\braided\b/.test(str(l.words)) && names(l, L.name); });
    var first = raids[raids.length - 1];
    if (!first || raids.length < 1 || !isFirstEver(first)) return;
    var n = listEl.querySelector('.fl[data-line="' + str(first.id).replace(/"/g, '') + '"]');
    if (!n) return;
    n.classList.add('hist-began');
    var w = n.querySelector('.fl-w');
    // After the actor word and its space: `THEM where it began Kestrin raided …`.
    if (w) w.insertBefore(el('span', 'xs hint hist-began-w', 'where it began '), w.childNodes[2] || null);
    var ctl = n.querySelector('.ctl');
    // r24 6D: the review opens pinned at this raid (its planet, and its block when the line has one).
    if (ctl) ctl.appendChild(door('Review against doctrine', function () {
      var Dc = window.Doctrine, refs = [first.subject].concat(first.refs || []).filter(Boolean);
      var planet = (refs.filter(function (r) { return r.kind === 'planet'; })[0] || {}).id || (/\b2-\d+\b/.exec(str(first.words)) || [])[0];
      var height = num(first.block) != null ? num(first.block) : (first.more && num(first.more.block));
      if (Dc && Dc.pin && planet) Dc.pin({ planet: planet, height: height });
      var C = cmd(); if (C && C.go) C.go('military', 'doctrine');
    }, 'Review against doctrine'));
  }
  function isFirstEver(l) {
    var R = L.rival;
    if (!R || !R.grudge) return true;
    var fs = num(R.grudge.first_seen_ms);
    return fs == null || Math.abs(lastMs(l) - fs) < 2 * DAY || l.t_ms <= fs + 2 * DAY;
  }
  function draw() {
    if (!L.card) return;
    var F = FL();
    var b = L.body;
    b.textContent = '';
    var mdl = model(merged(), { from: fromOf(L.win), to: clockNow(), name: L.name });
    L.model = mdl;
    var who = L.name ? (L.nameLabel || L.name) : null;
    var h2 = L.card.querySelector('h2');
    h2.textContent = 'Log' + SEP + (who ? who + SEP + (L.widened ? 'widened to ' : '') + winWords() : winWords());
    sayStatus(L.status, 'Log, ' + (who ? who + ', ' : '') + (L.win === 'since' ? winWords() : winWords().replace(' d', ' days').replace(' h', ' hours')) + ', ' + mdl.count + ' line' + (mdl.count === 1 ? '' : 's'));
    b.appendChild(windowSeg());
    b.appendChild(namesRow(mdl.cast));
    var main = b.appendChild(el('div', L.name ? 'grid2 ait hist-split' : 'col hist-main'));
    var col = main.appendChild(el('div', 'col hist-log'));
    if (!F || !mdl.watches.length) col.appendChild(el('p', 'xs hint', L.lines ? 'Nothing ' + winWords() : 'Reading the Log'));
    mdl.watches.forEach(function (w) { col.appendChild(watchBlock(w)); });
    if (L.win === 'since' && !L.name && leftAt() != null) col.appendChild(el('p', 'xs hint hist-left', hhmm(leftAt()) + SEP + 'you left'));
    if (L.name && L.nameKind !== 'guild') {
      var aside = main.appendChild(el('aside', 'pnl hist-aside'));
      aside.setAttribute('aria-label', 'Record: ' + (who || L.name));
      if (isOurs(L.name)) service(aside, L.name); else rival(aside, L.name);
    }
    applyContest(L.card);
  }
  function applyContest(root) {
    var P = window.PixelKit;
    if (!P || !P.contest || !root) return;
    if (L.contest == null) {
      L.contest = false;
      read0('mcp_contest').then(function (v) { L.contest = !!(v && v.running); P.contest(root, L.contest); });
    }
    P.contest(root, L.contest === true);
  }
  if (window.StructsEvents && window.StructsEvents.listen) window.StructsEvents.listen('contest-changed', function (e) {
    L.contest = !!(e && e.payload && e.payload.running);
    if (L.card) applyContest(L.card);
  });
  var OURS = null;
  function isOurs(id) { return !!(OURS && OURS[str(id)]); }
  function readOurs() {
    if (OURS) return Promise.resolve(OURS);
    return read0('mcp_roster').then(function (r) {
      if(!r || !Array.isArray(r.rows)) return null;
      OURS = {};
      ((r && r.rows) || []).forEach(function (x) { if (x && x.player_id) OURS[str(x.player_id)] = x; });
      return OURS;
    });
  }
  function refresh() {
    var at = L.win + '|' + (L.name || '');
    L.pending = at;
    return Promise.all([readLines(), readOurs()]).then(function () {
      if (L.pending !== at) return;
      // A name with no line in the window widens it to 14 d (H1:2 note 1).
      if (L.name && L.win !== '14d' && !(L.lines || []).some(function (l) { return lastMs(l) >= fromOf(L.win); })) {
        L.win = '14d'; L.widened = true; return refresh();
      }
      draw();
    });
  }
  function setWindow(w, focus) {
    L.win = w; L.widened = false;
    draw();
    refresh().then(function () { if (focus && L.card) { var b = L.card.querySelector('[data-win="' + w + '"]'); if (b) try { b.focus(); } catch (e) { /* jsdom */ } } });
  }
  function filter(id, kind, label) {
    L.name = str(id); L.nameKind = kind || null; L.nameLabel = label || null; L.rival = null; L.widened = false;
    draw();
    return refresh().then(function () { var b = L.card && L.card.querySelector('[data-name="' + L.name + '"]'); if (b) try { b.focus(); } catch (e) { /* jsdom */ } });
  }
  function clearName() {
    L.name = null; L.nameKind = null; L.nameLabel = null; L.rival = null; L.widened = false;
    draw();
    return refresh().then(function () { var b = L.card && L.card.querySelector('.hist-names [data-name]'); if (b) try { b.focus(); } catch (e) { /* jsdom */ } });
  }
  /* The Log card, one element kept across Now's redraws. */
  function logCard(o) {
    o = o || {};
    if (o.nav) L.nav = function (kind, id) {
      // A name on a line presses it in Names (H1:2); ⇧ or a non-person opens its Dossier.
      if (PERSON[kind]) { var lab = null; ((L.model && L.model.cast) || []).forEach(function (c) { if (c.id === str(id)) lab = c.label; }); filter(id, kind, lab); return; }
      o.nav(kind, id);
    };
    if (!L.card) {
      var c = L.card = el('section', 'pnl span3 sitrep-stream hist-logcard');
      var h = c.appendChild(el('div', 'pnl-h'));
      var h2 = h.appendChild(el('h2', 't', 'Log'));
      h2.id = newId('h');
      h2.tabIndex = -1;
      c.setAttribute('aria-labelledby', h2.id);
      h.appendChild(el('span', 'xs hint', 'newest first'));
      h.appendChild(el('span', 'grow'));
      L.status = h.appendChild(el('span', 'sr'));
      L.status.setAttribute('role', 'status');
      L.status.setAttribute('aria-live', 'polite');
      L.body = c.appendChild(el('div', 'pnl-b col'));
    }
    draw();
    refresh();
    return L.card;
  }

  // ── a rival's page (H1:2) ───────────────────────────────────────────────
  /* rivalModel({id, lines, rival, primaryPlanet, floor, now}) → the record's facts. Pure. */
  function rivalModel(o) {
    var id = str(o.id), now = o.now || clockNow();
    var lines = (o.lines || []).filter(function (l) { return names(l, id); });
    var onUs = lines.filter(function (l) { return str(l.actor) === 'THEM' && /\braided\b/.test(str(l.words)); });
    var planetOf = function (l) { var m = /\braided (2-\d+)\b/.exec(str(l.words)); return m ? m[1] : null; };
    var vsYou = onUs.filter(function (l) { return o.primaryPlanet && planetOf(l) === o.primaryPlanet; });
    var ore = 0, oreRead = false;
    onUs.forEach(function (l) { var m = /([\d,]+) ore taken/.exec(str(l.words)); if (m) { ore += Number(m[1].replace(/,/g, '')); oreRead = true; } });
    var byUs = (o.lines || []).filter(function (l) { return str(l.actor) === 'ORDER' && /^(raid|patrol)$/i.test(str(l.order)) && names(l, id); });
    var his = lines.filter(function (l) { return /\bhis [A-Z][A-Za-z ]* destroyed\b/.test(str(l.words)); }).length;
    var hit = lines.filter(function (l) { return /\byour [A-Z][A-Za-z ]* \d+ → \d+/.test(str(l.words)); }).length;
    var newest = onUs.concat(byUs).reduce(function (t, l) { return Math.max(t, lastMs(l)); }, 0);
    var restUntil = newest ? newest + DAY : null;
    var reasons = [];
    if (restUntil && restUntil > now) reasons.push('resting to ' + dayWord(restUntil) + ' ' + hhmm(restUntil));
    var stored = o.rival && o.rival.now ? num(o.rival.now.stored_ore_g) : null;
    if (stored != null && num(o.floor) != null && stored < num(o.floor)) reasons.push(commas(stored) + ' ore, below your ' + commas(o.floor) + ' floor');
    var outcomes = {};
    onUs.forEach(function (l) {
      var m = /\b(landed|repelled|attacker left)\b/.exec(str(l.words));
      var k = m ? m[1] : (/ore taken/.test(str(l.words)) ? 'landed' : 'other');
      outcomes[k] = (outcomes[k] || 0) + 1;
    });
    var lastYou = vsYou.reduce(function (t, l) { return Math.max(t, Number(l.t_ms) || 0); }, 0);
    return {
      id: id, lines: lines, on_us: onUs.length, by_us: byUs.length, vs_you: vsYou.length, vs_you_last: lastYou || null,
      vs_armada: onUs.length, ore: oreRead ? ore : null, his_destroyed: his, ours_hit: hit, outcomes: outcomes,
      rest_until: restUntil, reasons: reasons, stored: stored,
    };
  }
  function guildRaids(lines, members, rivalId) {
    var set = {};
    (members || []).forEach(function (m) { set[str(m)] = true; });
    var on = {}, by = {};
    // Oldest first, so a list of raiders reads in the order they went.
    (lines || []).slice().sort(function (a, b) { return lastMs(a) - lastMs(b); }).forEach(function (l) {
      var a = str(l.actor), w = str(l.words);
      if (a === 'THEM' && /\braided\b/.test(w)) {
        var who = namesIn(l).filter(function (n) { return set[n.id]; })[0];
        if (who) on[who.label] = (on[who.label] || 0) + 1;
      }
      if (a === 'ORDER' && /^(raid|patrol)$/i.test(str(l.order)) && namesIn(l).some(function (n) { return set[n.id]; })) {
        var raider = l.subject && l.subject.label ? str(l.subject.label) : namesIn(l)[0] ? namesIn(l)[0].label : '';
        by[raider] = (by[raider] || 0) + 1;
      }
    });
    void rivalId;
    return { on: on, by: by };
  }
  function sumOf(o) { return Object.keys(o).reduce(function (t, k) { return t + o[k]; }, 0); }
  function kvList(rows) {
    var dl = el('dl', 'kv');
    rows.forEach(function (r) { if (!r || r[1] == null || r[1] === '') return; dl.appendChild(el('dt', null, r[0])); put(dl.appendChild(el('dd')), r[1]); });
    return dl;
  }
  var recordReads = new WeakMap();
  function beginRecord(host) {
    var token={}; recordReads.set(host,token); host.classList.add('hist-player-record'); return token;
  }
  function recordNotice(host, missing, retry) {
    host.appendChild(el('p','hint hist-record-coverage','Recorded activity · last 14 days · up to 1,000 events per read.'));
    if(!missing.length) return;
    var notice=host.appendChild(el('div','hist-read-error')); notice.setAttribute('role','status');
    notice.appendChild(el('p',null,missing.join(', ') + ' unavailable.'));
    var button=notice.appendChild(btn('btn','Retry record'));
    button.addEventListener('click',function() { button.disabled=true; retry(); });
  }
  function rival(host, id, o) {
    o = o || {};
    var recordRead=beginRecord(host); host.setAttribute('data-record-player', id);
    host.textContent = '';
    host.appendChild(el('p', 'xs hint', 'Reading the record'));
    return Promise.all([
      read0('mcp_rival', { player: id }),
      o.lines ? Promise.resolve(o.lines) : read0('mcp_feed_lines', { since_ms: clockNow() - 14 * DAY, subject: { id: id }, limit: 1000 }).then(function (r) { return r && Array.isArray(r.lines) ? r.lines : null; }),
      read0('mcp_erasures', { player: id, window: '14d' }),
      read0('mcp_war_bundle'),
      readOurs(),
      read0('mcp_feed_lines', { since_ms: clockNow() - 14 * DAY, limit: 1000 }),
    ]).then(function (r) {
      if(recordReads.get(host)!==recordRead) return null;
      var R = r[0] || {}, lines = r[1] || [], er = (r[2] && r[2].rows) || [], bms = r[2] && r[2].block_ms;
      L.rival = R;
      var primary = Object.keys(OURS || {}).map(function (k) { return OURS[k]; }).filter(function (x) { return x.role === 'primary'; })[0] || null;
      var floor = r[3] && r[3].raid ? num(r[3].raid.min_ore) : null;   // Raid's ore floor
      var m = rivalModel({ id: id, lines: lines, rival: R, primaryPlanet: primary && primary.planet_id, floor: floor });
      var blocks = er.filter(function (x) { return x.kv && str(x.kv.attacker) === id; }).reduce(function (t, x) { return t + (num(x.kv.blocks) || 0); }, 0);
      host.textContent = '';
      var name = str(R.name || id);
      var h = host.appendChild(el('div', 'pnl-h'));
      var h2 = h.appendChild(el('h2', 't', name));
      h2.tabIndex = -1;
      if (R.grudge) h.appendChild(el('span', 'pill them', 'Rival'));
      var sub = host.appendChild(el('p', 'xs hint'));
      put(sub, [el('span', 'id', id), R.guild ? SEP + str(R.guild.name || R.guild.guild_id) + ' ' : '', R.guild ? el('span', 'id', str(R.guild.guild_id)) : '', R.now && R.now.fleet_id ? SEP + 'fleet ' + R.now.fleet_id : '']);
      recordNotice(host, [r[0]==null?'Rival details':null,r[1]==null?'Player activity':null,r[2]==null?'Mining losses':null,r[5]==null?'Guild activity':null].filter(Boolean),function(){rival(host,id,o);});
      var vit = host.appendChild(el('div', 'rowx g8 xs hist-vitals v-list'));
      vit.setAttribute('aria-label', 'Vitals');
      if (m.stored != null) li(vit, null, commas(m.stored) + ' ore');
      if(r[1]!=null) li(vit, 'hist-vsyou', 'vs you' + SEP + m.vs_you + ' raid' + (m.vs_you === 1 ? '' : 's') + (primary && primary.planet_id ? ' on ' + primary.planet_id : '') + (m.vs_you_last ? SEP + hhmm(m.vs_you_last) : ''));
      if(r[1]!=null) li(vit, 'hist-vsarmada', 'vs the armada' + SEP + m.vs_armada + ' raid' + (m.vs_armada === 1 ? '' : 's') + SEP + '14 d');
      var b = host.appendChild(el('div', 'pnl-b col'));
      b.appendChild(el('h3', 'lbl', 'Between us' + SEP + 'armada' + SEP + '14 d'));
      var outs = Object.keys(m.outcomes).map(function (k) { return k + ' ' + m.outcomes[k]; }).join(SEP);
      b.appendChild(kvList([
        ['Raids', r[1]==null ? 'Unavailable' : m.on_us + ' on us' + SEP + m.by_us + ' by us' + (outs ? ' (' + outs + ')' : '')],
        ['From us', [m.ore != null ? commas(m.ore) + ' ore' : null, blocks ? hours(blocks, bms) + ' of mining' : null].filter(Boolean).join(SEP) || null],
        ['Hulls', r[1]==null ? 'Unavailable' : 'his ' + m.his_destroyed + ' destroyed' + SEP + 'ours ' + m.ours_hit + ' hit'],
        ['Standing', r[0]==null ? 'Unavailable' : R.grudge ? 'Rival' + SEP + (str(R.grudge.source) === 'auto' ? 'auto since ' : 'since ') + dayWord(num(R.grudge.first_seen_ms) || clockNow()) : 'none'],
      ]));
      if (R.guild && R.guild.guild_id) {
        var gr = guildRaids(r[5] && r[5].lines ? r[5].lines : lines, R.guild.members, id);
        var gname = str(R.guild.name || R.guild.guild_id);
        b.appendChild(el('h3', 'lbl', gname + SEP + '14 d'));
        var onW = Object.keys(gr.on).sort(function (a, c) { return gr.on[c] - gr.on[a]; }).map(function (k) { return k + ' ' + gr.on[k]; });
        var byW = Object.keys(gr.by).filter(Boolean);
        b.appendChild(kvList([
          ['On us', r[5]==null ? 'Unavailable' : sumOf(gr.on) + (onW.length ? SEP + onW.join(SEP) : '')],
          ['By us', r[5]==null ? 'Unavailable' : sumOf(gr.by) + (byW.length ? SEP + byW.join(', ') : '')],
        ]));
      }
      var bar = host.appendChild(el('div', 'col hist-target'));
      if (m.reasons.length) bar.appendChild(el('p', 'xs hint hist-reason', 'Target: ' + m.reasons.join(SEP)));
      var row = bar.appendChild(el('div', 'rowx g8'));
      var t = row.appendChild(btn('btn', 'Target ▸'));
      if (m.reasons.length) { t.setAttribute('aria-disabled', 'true'); t.classList.add('dis'); t.setAttribute('aria-description', m.reasons.join(', ')); }
      else t.addEventListener('click', function () { var C = cmd(); if (C && C.go) C.go('military', 'targets'); });
      row.appendChild(door('Dossier', function () { var C = cmd(); if (C && C.openDossier) C.openDossier('player', id); }, 'Dossier, ' + name));
      return m;
    });
  }

  // ── a replicant's service record (H1:3) ─────────────────────────────────
  function serviceModel(o) {
    var id = str(o.id);
    var lines = (o.lines || []).filter(function (l) { return names(l, id); });
    var raids = lines.filter(function (l) { return str(l.actor) === 'ORDER' && /^(raid|patrol)$/i.test(str(l.order)) && l.subject && str(l.subject.id) === id; });
    var outcomes = {}, ore = 0;
    raids.forEach(function (l) {
      var w = str(l.words), m = /\b(landed|defeated|voided|left)\b/.exec(w);
      var k = m ? m[1] : 'other';
      outcomes[k] = (outcomes[k] || 0) + 1;
      var o2 = /landed\s*·\s*([\d,]+) ore/.exec(w);
      if (o2) ore += Number(o2[1].replace(/,/g, ''));
    });
    var raided = lines.filter(function (l) { return str(l.actor) === 'THEM' && /\braided\b/.test(str(l.words)); });
    return { id: id, lines: lines, raids: raids.length, outcomes: outcomes, ore: ore, raided: raided.length };
  }
  var ORDER_OUT = ['landed', 'defeated', 'voided', 'left'];
  function service(host, id, o) {
    o = o || {};
    var recordRead=beginRecord(host); host.setAttribute('data-record-player', id);
    host.textContent = '';
    host.appendChild(el('p', 'xs hint', 'Reading the record'));
    return Promise.all([
      read0('mcp_service_record', { player: id }),
      o.lines ? Promise.resolve(o.lines) : read0('mcp_feed_lines', { since_ms: clockNow() - 14 * DAY, subject: { id: id }, limit: 1000 }).then(function (r) { return r && Array.isArray(r.lines) ? r.lines : null; }),
      readOurs(),
    ]).then(function (r) {
      if(recordReads.get(host)!==recordRead) return null;
      var S = r[0] || {}, reg = S.registry || {}, now = S.now || {}, ros = (OURS || {})[id] || {};
      var m = serviceModel({ id: id, lines: r[1] || [] });
      host.textContent = '';
      var name = str(reg.name || ros.name || id);
      var h = host.appendChild(el('div', 'pnl-h'));
      var h2 = h.appendChild(el('h2', 't', name));
      h2.tabIndex = -1;
      var R = window.StructsRef;
      var role = str(reg.role || ros.role);
      var roleWord = role ? role.charAt(0).toUpperCase() + role.slice(1) : null;
      var sub = host.appendChild(el('p', 'xs hint'));
      put(sub, [el('span', 'id', id), roleWord ? SEP + roleWord : '', now.planet_id || ros.planet_id ? SEP + 'planet ' + (now.planet_id || ros.planet_id) : '']);
      var hulls = (now.structs || []).filter(function (s) { return s && !s.is_destroyed && /fleet/i.test(str(s.location_type)); });
      var typeWord = function (t) { var x = R && R.type ? R.type(t) : null; return (x && (x.word || x.name)) || str(t); };
      var lost = S.lost || [];
      recordNotice(host, [r[0]==null?'Service details':null,r[1]==null?'Player activity':null].filter(Boolean),function(){service(host,id,o);});
      var vit = host.appendChild(el('div', 'rowx g8 xs hist-vitals v-list'));
      vit.setAttribute('aria-label', 'Vitals');
      if (now.fleet_id || ros.fleet_id) li(vit, null, (now.fleet_id || ros.fleet_id) + ' fleet');
      var weak = hulls.filter(function (s) { return num(s.health) != null && num(s.max_health) != null; }).sort(function (a, c) { return a.health / a.max_health - c.health / c.max_health; })[0];
      if (weak && weak.health < weak.max_health) li(vit, null, 'weakest ' + typeWord(weak.type) + SEP + 'HP ' + weak.health + ' of ' + weak.max_health);
      if (lost.length) li(vit, null, lost.length + ' hull' + (lost.length === 1 ? '' : 's') + ' lost' + SEP + hhmm(num(lost[0].t_ms)));
      var b = host.appendChild(el('div', 'pnl-b col'));
      b.appendChild(el('h3', 'lbl', 'Service' + SEP + '14 d'));
      var outs = ORDER_OUT.filter(function (k) { return m.outcomes[k]; }).map(function (k) { return m.outcomes[k] + ' ' + k; }).join(', ');
      var born = num(reg.created_at_ms);
      b.appendChild(kvList([
        ['Raids', r[1]==null ? 'Unavailable' : m.raids + (outs ? SEP + outs : '')],
        ['Ore taken', m.raids ? commas(m.ore) + SEP + 'to its refining queue' : null],
        [(ros.planet_id || now.planet_id || 'Its planet'), m.raided ? 'raided ' + m.raided + (m.raided === 1 ? ' time' : ' times') : null],
        ['Callsign', reg.name ? name + (born ? ' since ' + dayWord(born) : '') + (reg.never_renamed ? SEP + 'never renamed' : '') : null],
      ]));
      b.appendChild(el('h3', 'lbl', 'Hulls'));
      var dl = b.appendChild(el('dl', 'kv hist-hulls'));
      hulls.forEach(function (s) {
        dl.appendChild(el('dt', null, typeWord(s.type)));
        dl.appendChild(el('dd', null, str(s.id) + (num(s.health) != null ? SEP + 'HP ' + s.health + (num(s.max_health) != null ? ' of ' + s.max_health : '') : '')));
      });
      if (lost.length) {
        dl.appendChild(el('dt', 'hint', 'lost'));
        dl.appendChild(el('dd', 'hint', lost.map(function (x) { return typeWord(x.type); }).join(', ')));
      }
      if (!hulls.length && !lost.length) b.appendChild(el('p', 'xs hint', r[0]==null ? 'Hull data unavailable' : 'no hulls read'));
      var row = host.appendChild(el('div', 'rowx g8'));
      if (/^2-\d+$/.test(str(now.planet_id || ros.planet_id))) row.appendChild(door('Map', function () { var C = cmd(); if (C && C.openDossier) C.openDossier('planet', str(now.planet_id || ros.planet_id)); }, 'Map, ' + name));
      row.appendChild(door('Armada', function () { var C = cmd(); if (C && C.go) C.go('war', 'structs'); }, 'Armada, Structs'));
      return m;
    });
  }

  // ── a guild's week (H1:4, 4r) ───────────────────────────────────────────
  function dayStart(ms) { var d = new Date(Number(ms)); d.setHours(0, 0, 0, 0); return d.getTime(); }
  /* chronicleModel({slots, members_now, lines, gains, now, from}) → {days, tally}. Pure. */
  function chronicleModel(o) {
    var now = o.now || clockNow(), from = o.from || now - 7 * DAY;
    var days = [];
    for (var t = dayStart(from); t <= now; t += DAY) days.push({ t: t, by: 0, landed: 0, on: 0, onOut: {}, ore_lost: 0, joins: 0, points: null, heard: false });
    var dayOf = function (ms) { for (var i = days.length - 1; i >= 0; i--) if (ms >= days[i].t) return days[i]; return null; };
    var heardAny = false;
    (o.slots || []).forEach(function (s) {
      var d = dayOf(num(s.slot_ms));
      if (!d) return;
      var m = s.metrics || {};
      d.heard = true; heardAny = true;
      ['landed', 'defeated', 'left', 'voided'].forEach(function (k) { d.by += num(m['raids_by_' + k]) || 0; });
      d.landed += num(m.raids_by_landed) || 0;
      ['landed', 'repelled', 'left', 'voided'].forEach(function (k) { var v = num(m['raids_on_' + k]) || 0; d.on += v; if (v) d.onOut[k] = (d.onOut[k] || 0) + v; });
      d.ore_lost += num(m.ore_seized_out) || 0;
    });
    (o.written || []).forEach(function (s) { var d = dayOf(num(s)); if (d) { d.heard = true; heardAny = true; } });
    var joins = (o.lines || []).filter(function (l) { return str(l.actor) === 'GUILD' && /\bjoined\b/.test(str(l.words)); });
    joins.forEach(function (l) { var d = dayOf(l.t_ms); if (d) d.joins += 1; });
    var mNow = num(o.members_now);
    var after = 0;
    for (var i = days.length - 1; i >= 0; i--) { days[i].members = mNow == null ? null : mNow - after; after += days[i].joins; }
    // Contest points per day: points now less the gains after the day (the tape's).
    var pNow = num(o.points_now), pStart = null;
    if (pNow != null) {
      pStart = pNow - (o.gains || []).filter(function (g) { return g.at_ms >= from; }).reduce(function (t2, g) { return t2 + g.points; }, 0);
      var gains = (o.gains || []).slice().sort(function (a, b) { return b.at_ms - a.at_ms; });
      for (var k = days.length - 1; k >= 0; k--) {
        var end = days[k].t + DAY;
        var later = gains.filter(function (g) { return g.at_ms >= end; }).reduce(function (t2, g) { return t2 + g.points; }, 0);
        days[k].points = pNow - later;
      }
    }
    var sum = function (f) { return days.reduce(function (t2, d) { return t2 + f(d); }, 0); };
    var onOut = {};
    days.forEach(function (d) { Object.keys(d.onOut).forEach(function (k) { onOut[k] = (onOut[k] || 0) + d.onOut[k]; }); });
    var tally = heardAny ? {
      by: sum(function (d) { return d.by; }), landed: sum(function (d) { return d.landed; }), on: sum(function (d) { return d.on; }),
      ore_lost: sum(function (d) { return d.ore_lost; }), members: joins.length, on_out: onOut,
    } : null;
    return { days: days, tally: tally, heard: heardAny, points_start: pStart, points_now: pNow };
  }
  function tallyWords(T) {
    if (!T) return null;
    return ['by us ' + commas(T.by), commas(T.landed) + ' landed', 'on us ' + commas(T.on), commas(T.ore_lost) + ' ore lost', (T.members >= 0 ? '+' : '') + T.members + ' members'].join(SEP);
  }
  /* The four lanes over the week's days (V1's parts, one 2-px grid). */
  function chronicleChart(mdl) {
    var wrap=el('div','hist-daily-scroll');
    wrap.tabIndex=0; wrap.setAttribute('role','region'); wrap.setAttribute('aria-label','Daily Chronicle comparison');
    var table=wrap.appendChild(el('table','hist-daily'));
    table.appendChild(el('caption',null,'Daily comparison · 7 days'));
    var head=table.appendChild(el('thead')).appendChild(el('tr'));
    var first=head.appendChild(el('th',null,'Metric')); first.scope='col';
    mdl.days.forEach(function(d) { var th=head.appendChild(el('th',null,dayWord(d.t))); th.scope='col'; });
    var body=table.appendChild(el('tbody'));
    [
      {label:'Estimated members',key:'members'},
      {label:'Raids by us',key:'by',observed:true},
      {label:'Raids landed',key:'landed',observed:true},
      {label:'Raids on us',key:'on',observed:true},
      {label:'Sector Blitz points',key:'points',contest:true}
    ].forEach(function(metric) {
      var row=body.appendChild(el('tr'));
      if(metric.contest) row.setAttribute('data-ctx','contest');
      var title=row.appendChild(el('th',null,metric.label)); title.scope='row';
      var values=mdl.days.map(function(d) { return metric.observed && !d.heard ? null : d[metric.key]; });
      var max=Math.max.apply(null,values.filter(function(v) { return v!=null; }).concat([1]));
      values.forEach(function(value) {
        var cell=row.appendChild(el('td'));
        if(value==null) { cell.appendChild(el('span','hint','Not observed')); return; }
        cell.appendChild(el('span','hist-daily-value',commas(value)));
        var track=cell.appendChild(el('span','hist-daily-track')); track.setAttribute('aria-hidden','true');
        var fill=track.appendChild(el('span')); fill.style.width=Math.max(0,value/max*100)+'%';
      });
    });
    wrap.appendChild(el('p','hint hist-daily-note','Bars compare days within each row. First and last days are partial. Member estimates use the current count and recorded joins; points use current standings and recorded gains.'));
    return wrap;
  }
  function chronicleTable(mdl) {
    var P = window.PixelKit;
    var rows = mdl.days.map(function (d) { return [dayWord(d.t), d.members == null ? 'Not observed' : String(d.members), d.heard ? String(d.by) : 'Not observed', d.heard ? String(d.landed) : 'Not observed', d.heard ? String(d.on) : 'Not observed', d.points == null ? 'Not observed' : commas(d.points)]; });
    return P && P.table ? P.table(doc, { caption: 'Chronicle by day', cols: ['Day', 'Estimated members', 'By us', 'Landed', 'On us', 'Points'], rows: rows }) : null;
  }
  var CHRON_KEEP = function (l) {
    var a = str(l.actor), w = str(l.words);
    if (a === 'GUILD' || a === 'THEM') return true;
    if (a === 'ORDER') return /^(raid|patrol)$/i.test(str(l.order)) && /\b(landed|erased|destroyed)\b/.test(w);
    if (a === 'REGISTRY') return /\b(Sector Blitz|dark)\b/.test(w);
    return false;
  };
  function chronicle(host, gid, o) {
    o = o || {};
    host.textContent = '';
    var card = host.appendChild(el('section', 'pnl hist-chron'));
    card.setAttribute('data-guild', gid);
    var h = card.appendChild(el('div', 'pnl-h'));
    var h2 = h.appendChild(el('h2', 't', 'Chronicle' + SEP + '7 d'));
    h2.tabIndex = -1;
    var tally = h.appendChild(el('p', 'xs hist-chron-tally'));
    h.appendChild(el('span', 'grow'));
    var tb = h.appendChild(btn('lb', 'Table'));
    tb.setAttribute('aria-pressed', 'false');
    var b = card.appendChild(el('div', 'pnl-b col'));
    b.appendChild(el('p', 'hint xs', 'Reading the week'));
    var now = clockNow(), from = now - 7 * DAY;
    return Promise.all([
      read0('mcp_chronicle', { guild: gid, window: '7d' }),
      read0('mcp_feed_lines', { since_ms: from, scope: 'guild:' + gid, limit: 1000 }),
      read0('mcp_contest'),
    ]).then(function (r) {
      var ch = r[0] || {}, lines = (r[1] && r[1].lines) || [], running = r[2] && r[2].running;
      var tape = running ? read0('terminal_influence_tape', { contest: Number(running.contest_id), limit: 1000 }) : Promise.resolve(null);
      var stand = running ? read0('terminal_influence', { path: 'contests/' + running.contest_id + '/standings', query: null }) : Promise.resolve(null);
      return Promise.all([tape, stand]).then(function (x) {
        var gains = [];
        ((x[0] && x[0].events) || []).forEach(function (e) {
          // Only what the standings already count (a gain after now is not in them yet).
          (e.gains || []).forEach(function (g) { if (str(g.guild_id) === gid && (num(e.at_ms) || 0) <= now) gains.push({ at_ms: num(e.at_ms) || 0, points: num(g.points) || 0 }); });
        });
        var overall = {};
        ((x[1] && x[1].data) || []).forEach(function (row) { overall[str(row.guild_id)] = num(row.overall_points); });
        var pNow = x[0] != null && overall[gid] != null ? overall[gid] : null;
        var rank = pNow == null ? null : 1 + Object.keys(overall).filter(function (k) { return overall[k] > pNow; }).length;
        var mdl = chronicleModel({ slots: ch.slots, written: ch.written, members_now: r[1] != null ? ch.members_now : null, lines: lines, gains: gains, points_now: pNow, now: now, from: from });
        b.textContent = '';
        var missing=[];
        if(r[0]==null) missing.push('Daily metrics');
        if(r[1]==null) missing.push('Event history');
        if(r[2]==null || (running && (x[0]==null || x[1]==null))) missing.push('Contest history');
        if(missing.length) {
          var notice=b.appendChild(el('div','hist-read-error')); notice.setAttribute('role','status');
          notice.appendChild(el('p',null,missing.join(', ') + ' unavailable. The view may be incomplete.'));
          var retry=notice.appendChild(btn('btn','Retry history'));
          retry.addEventListener('click',function() { retry.disabled=true; chronicle(host,gid,o); });
        }
        var tw = tallyWords(mdl.tally);
        tally.textContent = '';
        if (tw) put(tally, tw); else tally.appendChild(window.PixelKit ? window.PixelKit.noRecord(doc) : el('span', 'hint', 'no record yet'));
        if (pNow != null) {
          var first = mdl.points_start;
          var cw = tally.appendChild(el('span', null, SEP + 'Sector Blitz ' + (first != null && first !== pNow ? commas(first) + ' → ' : '') + commas(pNow) + (rank ? ', ' + (rank <= 3 ? ['first', 'second', 'third'][rank - 1] : rank + 'th') : '')));
          cw.setAttribute('data-ctx', 'contest');
        }
        var chart = chronicleChart(mdl);
        var table = chronicleTable(mdl);
        if (chart) b.appendChild(chart);
        if (table) { b.appendChild(table); if (window.PixelKit && window.PixelKit.tableToggle && chart) window.PixelKit.tableToggle(tb, chart, table); }
        var kept = lines.filter(CHRON_KEEP).sort(function (a, c) { return lastMs(c) - lastMs(a); });
        var cols = b.appendChild(el('div', 'grid2 ait hist-chron-lines'));
        var half = Math.ceil(kept.length / 2);
        [kept.slice(0, half), kept.slice(half)].forEach(function (part, i) {
          var colEl = cols.appendChild(el('div', 'col'));
          if (!part.length) return;
          var lst = FL() ? FL().list(part, { arranged: true, label: i ? 'The week, older' : 'The week, newest', stk: true, nav: o.nav }) : null;
          if (lst) { markContest(lst, part); colEl.appendChild(lst); }
        });
        if (!kept.length && r[1]!=null) b.appendChild(el('p', 'xs hint', 'No turning points in 7 d'));
        var P = window.PixelKit;
        if (P && P.contest) P.contest(card, !!running);
        return mdl;
      });
    });
  }
  /* A guild's page (H1:4): Overview · Chronicle beside it. `overview(host)` draws the page as it was. */
  var GP = { sub: 'overview' };
  function guildPage(box, gid, overview, o) {
    o = o || {};
    if (o.sub) GP.sub = o.sub;
    var tabs = box.appendChild(el('div', 'tabs hist-gtabs'));
    tabs.setAttribute('role', 'tablist');
    tabs.setAttribute('aria-label', 'Guild ' + gid);
    var body = box.appendChild(el('div', 'col'));
    [['overview', 'Overview'], ['chronicle', 'Chronicle']].forEach(function (t) {
      var b = tabs.appendChild(btn(GP.sub === t[0] ? 'on' : null, t[1]));
      b.setAttribute('role', 'tab');
      b.setAttribute('data-gtab', t[0]);
      b.setAttribute('aria-selected', GP.sub === t[0] ? 'true' : 'false');
      b.addEventListener('click', function () { GP.sub = t[0]; box.textContent = ''; guildPage(box, gid, overview, o); });
    });
    if (GP.sub === 'chronicle') return chronicle(body, gid, o);
    return overview(body);
  }

  // `#/guild/chronicle` (command.js ROOMS moves it to Your guilds) opens the
  // guild page on its Chronicle; read before Command rewrites the hash.
  function chronicleRoute() { if (/^#\/guild\/chronicle(\/|$)/.test(location.hash || '')) GP.sub = 'chronicle'; }
  chronicleRoute();
  window.addEventListener('hashchange', chronicleRoute);

  window.StructsHistory = {
    logCard: logCard,
    filter: filter,
    clear: clearName,
    setWindow: setWindow,
    rival: rival,
    service: service,
    chronicle: chronicle,
    guildPage: guildPage,
    model: model,
    cast: cast,
    rivalModel: rivalModel,
    serviceModel: serviceModel,
    chronicleModel: chronicleModel,
    tallyWords: tallyWords,
    state: L,
    reset: function () { L.card = null; L.lines = null; L.name = null; L.win = 'since'; L.opened = {}; OURS = null; GP.sub = 'overview'; },
  };
})();
