// FeedLine — the one feed line (DESIGN §1 rule 6, §2e, K0 part 7), and the two
// sources every surface reads it from: StructsFeed (the attributed feed) and
// StructsNeeds (Needs you, §3a). Sitrep, ⌘K, a Dossier's Activity and a result
// line all draw a line through FeedLine.node, so a line reads the same, word for
// word, wherever it appears.
//
// ── The line ───────────────────────────────────────────────────────────────
//   FeedLine.node(line, opts)  → div.fl
//       time · actor · subject ref · words · one door or line button, the
//       inverse last. A THEM act on you that is still unopened is `.fl.pin` (gold
//       edge); a raid fold carries `Show N lines` (aria-expanded) and unfolds its
//       lines newest first under it.
//   FeedLine.list(lines, opts) → div.feed[role=list] (folds open in place)
//   FeedLine.need(row, opts)   → div.row (a Needs-you row: art · title · reason ·
//                                 plan group; only the selected row's plan is filled)
//   FeedLine.text(lineOrNode)  → the words a line reads, whitespace folded
//   FeedLine.words(line, opts) → actor + words only (what a result line says)
//   FeedLine.arrange(lines)    → pinned (unopened THEM) first, then newest first
//   opts: { doc, me (id or ids: their structs say "your"), nav(kind, id),
//           block (the frame's block, for a dim inverse), result (true: the
//           line just signed, .fl.sel with role=status), open (a fold drawn open),
//           onToggle(line), onDoor(door, line), onInverse(inverse, line) }
//
// A FeedLine is the contract's (PHASE2_BRIEF): {id, t_ms, block?, span?:{from_ms,
// to_ms}, actor, order?, subject?:{kind,id,label}, words, door?:{label,kind,id},
// inverse?:{label,act,args,charge?,until_block?}, pinned?, severity?}, plus:
//   refs?   [{kind, id, label?, type?, slot?, owner?, owner_name?}] — the objects
//           its words name. A struct is named in `words` by its bare id and drawn
//           with StructsRef (icon + type word, "your"/"Kestrin's" from its owner;
//           the id only in the title, §2e). A labelled ref (and the subject) is a
//           link to its Dossier at the first place its label appears. Any other
//           whole id is drawn as an id.
//   lines?  a raid fold's own lines, newest first ("Show 4 lines").
//
// ── The sources ────────────────────────────────────────────────────────────
//   StructsFeed  — mcp_feed_lines / mcp_feed_mark_seen / mcp_feed_open / AppEvent FeedLine
//   StructsNeeds — mcp_needs_you / AppEvent NeedsYouChanged
//   Both are OWNED by one window (Command calls .start()); a page framed in
//   it (the ⌘K palette) reads the owner's copy, so every count is one count.
//   API at the bottom of this file.
//
// SECURITY. Words, labels and names are other players' words: everything here
// is built with textContent / setAttribute, never innerHTML.
(function () {
  'use strict';
  if (window.FeedLine) return;

  var SEP = ' · ';
  var ACTORS = ['YOU', 'AGENT', 'ORDER', 'GUILD', 'THEM', 'REGISTRY'];
  var ACTOR_WORD = { YOU: 'You', AGENT: 'Agent', ORDER: 'Order', GUILD: 'Guild', THEM: 'Them', REGISTRY: 'Registry' };
  var DOSSIER_KINDS = { player: 1, replicant: 1, guild: 1, planet: 1, fleet: 1, struct: 1, substation: 1, reactor: 1,
    provider: 1, agreement: 1, raid: 1, order: 1, behaviour: 1 };
  var FEED_EVENT = 'feed-line';
  var NEEDS_EVENT = 'needs-you-changed';

  function str(v) { return v == null ? '' : String(v); }
  function el(doc, tag, cls, text) {
    var n = doc.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = String(text);
    return n;
  }
  function invoke(cmd, args) {
    var T = window.__TAURI__;
    if (!T || !T.core || typeof T.core.invoke !== 'function') return Promise.reject('no bridge');
    try { return Promise.resolve(T.core.invoke(cmd, args || {})); } catch (e) { return Promise.reject(e); }
  }
  /* The frame's clock. A window that pins its clock (the harness draws the §8c
   * morning at 07:13) defines StructsClock.now; everything else reads the wall. */
  function now() {
    try { if (window.StructsClock && typeof window.StructsClock.now === 'function') return Number(window.StructsClock.now()); } catch (e) { /* the wall */ }
    return Date.now();
  }
  function two(n) { return (n < 10 ? '0' : '') + n; }
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function hhmm(ms) { var d = new Date(Number(ms)); return two(d.getHours()) + ':' + two(d.getMinutes()); }
  /* A log line prints its time, never a block (§1.6). A past day prints `Nov 28`. */
  function stamp(ms) {
    if (!ms) return '';
    if (now() - Number(ms) >= 24 * 3600e3) { var d = new Date(Number(ms)); return MON[d.getMonth()] + ' ' + d.getDate(); }
    return hhmm(ms);
  }
  function timeOf(line) {
    if (line && line.span && line.span.from_ms && line.span.to_ms && hhmm(line.span.from_ms) !== hhmm(line.span.to_ms)) {
      return stamp(line.span.from_ms) + '–' + hhmm(line.span.to_ms);
    }
    return stamp(line && (line.t_ms || (line.span && line.span.to_ms)));
  }
  // The newest moment a line speaks for: a fold's last line.
  function lastMs(line) { return Number((line && line.span && line.span.to_ms) || (line && line.t_ms) || 0); }

  // ── Where a link goes ──────────────────────────────────────────────────
  /* Command in this window, or Command as the parent of this frame (⌘K). */
  function commandWin() {
    try { if (window.Command && typeof window.Command.openDossier === 'function') return window; } catch (e) { /* not ours */ }
    try {
      var p = window.parent;
      if (p && p !== window && p.Command && typeof p.Command.openDossier === 'function') return p;
    } catch (e) { /* a cross-origin host */ }
    return null;
  }
  function openDossier(kind, id, opts) {
    var w = commandWin();
    if (!w) return false;
    if (w === window) { window.Command.openDossier(kind, id, opts); return true; }
    // From a frame (the palette): the parent closes the palette and opens the pane.
    var mine = String(location.origin || '');
    try { w.postMessage({ structs: 'command', act: 'dossier', kind: kind, id: id }, mine === 'null' || !mine ? '*' : mine); } catch (e) { return false; }
    return true;
  }
  function defaultNav(kind, id) { return openDossier(kind, id); }
  function defaultDoor(door) {
    var kind = str(door && door.kind), id = str(door && door.id);
    if (kind === 'map') return invoke('mcp_raid_view_open', id.indexOf('9-') === 0 ? { fleetId: id } : { planetId: id }).catch(function () { return null; });
    if (kind === 'room') return invoke('matrix_open', { subject: id || null, draft: null }).catch(function () { return null; });
    if (kind === 'log') return openDossier('order', id, { tab: 'activity' });
    // r24 6A (P1:3): a raid's `Record ›` opens its After action in Military › Raids.
    if (kind === 'raid' && str(door.label) === 'Record' && /^2-\d+$/.test(id)) {
      var cw = commandWin(), PO = (cw && cw.Payoff) || window.Payoff;
      if (PO && PO.open) { PO.open(id, { window: '30d' }); return true; }
    }
    // A place in Command (`Power ›`, `Health ›`): `section` or `section/tab` (feed.rs
    // Door::section), or a room's key; Command.go opens it in its room (r24 S1).
    if (kind === 'section') {
      var w = commandWin(), m = /^([a-z]+)(?:\/([A-Za-z0-9_-]+))?$/.exec(id);
      if (w && m && typeof w.Command.go === 'function') { w.Command.go(m[1], m[2] || null); return true; }
      return null;
    }
    if (DOSSIER_KINDS[kind]) return openDossier(kind, id);
    return null;
  }
  /* An inverse signs an act: it is a Ticket's to run (§5c), never this file's. */
  function ticket() {
    try { if (window.Ticket) return window.Ticket; } catch (e) { /* none */ }
    try { var p = window.parent; if (p && p !== window && p.Ticket) return p.Ticket; } catch (e) { /* cross-origin */ }
    return null;
  }
  /* The Ticket's act names (ticket.js) for the chain message names a source may
   * use (needs_you.rs and feed.rs speak mcp_struct_act's `defend`,
   * `defense_clear`). */
  function ticketAct(act, args) {
    args = Object.assign({}, args || {});
    if (act === 'defend') return { act: 'guard', args: args };
    // Args stay in mcp_struct_act's shape (Clear guard names its guard as defender_id); ticket.js reads both.
    if (act === 'defense_clear') return { act: 'clear_guard', args: args };
    return { act: act, args: args };
  }
  function defaultInverse(inv, line) {
    // P3-O: an Order's or the signer's inverse (orders_resume, orders_hold,
    // signer_pause, orders_revert, orders_redo) is a local act of Orders
    // (orders.js), never a struct act: route it there (this window's or its host's).
    var O = null;
    try { O = window.Orders || (window.parent && window.parent !== window ? window.parent.Orders : null); } catch (e) { O = null; }
    if (O && O.handlesInverse && O.handlesInverse(inv && inv.act)) { Promise.resolve(O.inverse(inv, line)).catch(function () { return null; }); return true; }
    var T = ticket();
    if (!T || typeof T.press !== 'function') return false;
    var a = ticketAct(inv.act, inv.args);
    Promise.resolve(T.press({ act: a.act, args: a.args, label: inv.label, key: 'enter', subject: line && line.subject }, 'click', {})).catch(function () { return null; });
    return true;
  }

  // ── Words: refs, struct names and ids inside a run of text ──────────────
  function isIdCh(c) { return /[0-9A-Za-z-]/.test(c || ''); }
  function isWordCh(c) { return /[0-9A-Za-z]/.test(c || ''); }
  /* Every whole id in `text` (never a substring of a longer id: 1-195 is not in
   * 1-1950). */
  function idsIn(text) {
    var out = [], re = /\d+-\d+/g, m;
    while ((m = re.exec(text))) {
      var a = m.index, b = a + m[0].length;
      if (isIdCh(text.charAt(a - 1)) || isIdCh(text.charAt(b))) continue;
      out.push({ start: a, end: b, id: m[0] });
    }
    return out;
  }
  function labelAt(text, label) {
    if (!label) return -1;
    var from = 0;
    for (;;) {
      var at = text.indexOf(label, from);
      if (at < 0) return -1;
      if (!isWordCh(text.charAt(at - 1)) && !isWordCh(text.charAt(at + label.length))) return at;
      from = at + 1;
    }
  }
  // The words a struct's type goes by: the chain's name, the drawn word, the line's own.
  function typeWords(ref) {
    var out = [];
    var add = function (w) { w = str(w); if (w && out.indexOf(w) < 0) out.push(w); };
    add(ref.type || ref.type_name);
    var R = window.StructsRef, t = R && R.type(structOf(ref));
    if (t) { add(t.name); add(t.word); }
    return out.sort(function (a, b) { return b.length - a.length; });
  }
  function structOf(ref) {
    return { id: str(ref.id), type: ref.type || ref.type_name, slot: ref.slot, owner: ref.owner, locationId: ref.location || ref.locationId };
  }
  function namesOf(refs, extra) {
    var map = {};
    (refs || []).forEach(function (r) {
      if (!r) return;
      if (r.owner && r.owner_name) map[str(r.owner)] = str(r.owner_name);
      if ((r.kind === 'player' || r.kind === 'replicant') && r.id && r.label) map[str(r.id)] = str(r.label);
    });
    return function (id) { return map[id] || (extra && (typeof extra === 'function' ? extra(id) : extra[id])) || ''; };
  }
  /* Draw `text` into `parent`: struct ids as StructsRef names, labelled refs as
   * links (a.ref), every other whole id as `.id`. Text stays text. */
  function wordsInto(parent, text, refs, ctx) {
    var doc = ctx.doc;
    text = str(text);
    refs = (refs || []).filter(function (r) { return r && r.id != null; });
    var marks = [];
    function free(a, b) { return marks.every(function (m) { return b <= m.start || a >= m.end; }); }
    var ids = idsIn(text);
    // 1. A struct named by its id is its icon and type word (§2e). A type word
    //    already in front of the id (`Starfighter 5-9040`, `Command Ship · 5-9021`)
    //    is the same name said twice: the struct's name takes both.
    ids.forEach(function (hit) {
      var r = refs.filter(function (x) { return x.kind === 'struct' && str(x.id) === hit.id; })[0];
      if (!r) return;
      var start = hit.start;
      typeWords(r).some(function (w) {
        return [' · ', ' '].some(function (sep) {
          var a = hit.start - sep.length - w.length;
          if (a < 0 || text.slice(a, hit.start) !== w + sep || isWordCh(text.charAt(a - 1))) return false;
          start = a;
          return true;
        });
      });
      if (free(start, hit.end)) marks.push({ start: start, end: hit.end, struct: r });
    });
    // 2. A labelled object is a link to its Dossier where its label first appears.
    refs.forEach(function (r) {
      if (r.kind === 'struct' || !r.label) return;
      var label = str(r.label);
      var at = labelAt(text, label);
      if (at >= 0 && free(at, at + label.length)) marks.push({ start: at, end: at + label.length, ref: r });
    });
    // 3. Any other whole id is an id.
    ids.forEach(function (hit) { if (free(hit.start, hit.end)) marks.push({ start: hit.start, end: hit.end, id: hit.id }); });
    marks.sort(function (a, b) { return a.start - b.start; });
    var names = namesOf(refs, ctx.names);
    var at = 0;
    // Inside a plan button (caps) a unit keeps its own case: `α`, `kW` (kit .cur).
    function plain(t) {
      if (!ctx.cur) { parent.appendChild(doc.createTextNode(t)); return; }
      t.split(/(α|kW|MH\/s)/).forEach(function (part, i) {
        if (!part) return;
        parent.appendChild(i % 2 ? el(doc, 'span', 'cur', part) : doc.createTextNode(part));
      });
    }
    marks.forEach(function (m) {
      if (m.start > at) plain(text.slice(at, m.start));
      if (m.struct) parent.appendChild(srefNode(m.struct, ctx, names));
      else if (m.ref) parent.appendChild(refLink(m.ref, text.slice(m.start, m.end), ctx));
      else parent.appendChild(el(doc, 'span', 'id', m.id));
      at = m.end;
    });
    if (at < text.length) plain(text.slice(at));
    return parent;
  }
  function srefNode(ref, ctx, names) {
    var R = window.StructsRef;
    if (!R) return el(ctx.doc, 'span', 'sref', ref.type || ref.id);
    var n = R.sref(structOf(ref), { doc: ctx.doc, me: ctx.me, names: names, owner: ctx.owner === false ? false : undefined });
    return n;
  }
  function refLink(r, words, ctx) {
    var a = el(ctx.doc, 'a', 'ref', words);
    a.href = '#';
    var kind = str(r.kind);
    a.setAttribute('data-kind', kind);
    a.setAttribute('data-id', str(r.id));
    a.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      (ctx.nav || defaultNav)(kind, str(r.id));
    });
    return a;
  }
  function refsOf(line) {
    var out = [];
    if (line.subject && line.subject.id != null) out.push(line.subject);
    (line.refs || []).forEach(function (r) { out.push(r); });
    return out;
  }

  // ── The line ───────────────────────────────────────────────────────────
  function actorClass(line) {
    var a = str(line.actor);
    if (a === 'THEM') return 'them';
    if (a === 'YOU') return 'you';
    if (a === 'AGENT') return 'sec';
    if (a === 'REGISTRY' && line.severity === 'important') return 'warn';
    return 'act';
  }
  function dotClass(line) {
    var a = str(line.actor);
    if (a === 'THEM') return 'them';
    if (a === 'YOU') return 'you';
    return line.severity === 'important' ? 'w' : 'n';
  }
  function ctxOf(opts) {
    opts = opts || {};
    var me = opts.me !== undefined ? opts.me : StructsFeed.me();
    return { doc: opts.doc || document, me: me, names: opts.names, nav: opts.nav, owner: opts.owner };
  }
  /* The body: actor word, the Order's name for an ORDER line, the words. */
  function body(line, ctx) {
    var doc = ctx.doc;
    var span = el(doc, 'span', 'fl-w');
    var actor = str(line.actor);
    if (actor) {
      span.appendChild(el(doc, 'span', actorClass(line), actor));
      span.appendChild(doc.createTextNode(' '));
    }
    var words = str(line.words);
    if (actor === 'ORDER' && line.order) {
      var name = str(line.order);
      span.appendChild(refLink({ kind: 'order', id: name }, name, ctx));
      if (words && !/^\s/.test(words)) span.appendChild(doc.createTextNode(' '));
    }
    wordsInto(span, words, refsOf(line), ctx);
    return span;
  }
  function foldCount(line) { return Array.isArray(line.lines) ? line.lines.length : 0; }
  function inverseNode(inv, line, opts, ctx) {
    var doc = ctx.doc;
    var b = el(doc, 'button', 'lb');
    b.type = 'button';
    var label = str(inv.label || 'Undo');
    var wait = inv.until_block != null && (opts.block == null || Number(opts.block) < Number(inv.until_block));
    if (wait) {
      // The battery can't pay yet: dim, with its block (§5c Inverses).
      b.className = 'lb na';
      b.setAttribute('aria-disabled', 'true');
      b.textContent = label + SEP + 'at block ' + Number(inv.until_block).toLocaleString('en-US');
      b.setAttribute('aria-label', label + ', available at block ' + Number(inv.until_block).toLocaleString('en-US'));
      return b;
    }
    b.textContent = label;
    b.addEventListener('click', function (e) {
      e.stopPropagation();
      (opts.onInverse || defaultInverse)(inv, line);
    });
    return b;
  }
  function doorNode(door, line, opts, ctx) {
    var a = el(ctx.doc, 'a', 'door');
    a.href = '#';
    a.appendChild(ctx.doc.createTextNode(str(door.label) + ' '));
    a.appendChild(el(ctx.doc, 'span', 'opn', '›'));
    a.setAttribute('data-door', str(door.kind));
    a.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      (opts.onDoor || defaultDoor)(door, line);
    });
    return a;
  }
  /* A door that would repeat a ref already in the line is dropped (§1.6). */
  function doorRepeats(line) {
    var d = line.door;
    if (!d || d.kind === 'map' || d.kind === 'room' || d.kind === 'log') return false;
    return refsOf(line).some(function (r) { return r.label && str(r.id) === str(d.id) && str(r.kind) === str(d.kind); });
  }
  function moreMenu(items, label, ctx) {
    var doc = ctx.doc;
    var wrap = el(doc, 'span', 'rel');
    var b = el(doc, 'button', 'door more', '⋯');
    b.type = 'button';
    b.setAttribute('aria-haspopup', 'menu');
    b.setAttribute('aria-expanded', 'false');
    b.setAttribute('aria-label', label + ', more');
    wrap.appendChild(b);
    var menu = null;
    b.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      if (menu) { wrap.removeChild(menu); menu = null; b.setAttribute('aria-expanded', 'false'); return; }
      menu = el(doc, 'div', 'menu fl-menu');
      menu.setAttribute('role', 'menu');
      items.forEach(function (it) {
        var a = el(doc, 'button', null, it.label);
        a.type = 'button';
        a.setAttribute('role', 'menuitem');
        if (it.key) a.appendChild(keycaps(doc, it.key));
        a.addEventListener('click', function (ev) { ev.stopPropagation(); wrap.removeChild(menu); menu = null; b.setAttribute('aria-expanded', 'false'); it.run(); });
        menu.appendChild(a);
      });
      wrap.appendChild(menu);
      b.setAttribute('aria-expanded', 'true');
    });
    return wrap;
  }

  /* ── P6-C: Tell ‹room› ▸ (DESIGN §7) ──────────────────────────────────
   * The line's subject, in the one Ping Ticket, Post in on the named room.
   * Drawn only when the guild's room is known (StructsPing.tellRoom()), never
   * as a door on the line. The Ticket opens under the line. */
  function tellItem(line, n, opts, ctx) {
    var P = typeof window !== 'undefined' ? window.StructsPing : null;
    var room = P && P.tellRoom && P.tellRoom();
    var subj = refsOf(line)[0];
    if (!room || !room.room || !subj || subj.id == null || opts.result) return null;
    return { label: 'Tell ' + str(room.label) + ' \u25b8', run: function () {
      var d = ctx.doc;
      var box = d.createElement('div');
      box.className = 'tk-host';
      if (n.parentNode) n.parentNode.insertBefore(box, n.nextSibling);
      P.open({ host: box, from: 'feed', subject: { kind: str(subj.kind), id: str(subj.id), name: subj.label ? str(subj.label) : null },
        room: room.room, roomLabel: room.label, roomAudience: room.audience,
        onClose: function () { if (box.parentNode) box.parentNode.removeChild(box); },
        slot: function () { var s = d.createElement('div'); s.className = 'tk-res'; if (n.parentNode) n.parentNode.insertBefore(s, n.nextSibling); return s; },
      }).catch(function () { if (box.parentNode) box.parentNode.removeChild(box); });
    } };
  }

  function node(line, opts) {
    opts = opts || {};
    var ctx = ctxOf(opts);
    var doc = ctx.doc;
    line = line || {};
    var folds = foldCount(line);
    var open = !!opts.open;
    var pinned = !!line.pinned && !StructsFeed.isOpened(line.id) && !open;
    var n = el(doc, 'div', 'fl' + (pinned ? ' pin' : '') + (opts.result ? ' sel' : ''));
    n.setAttribute('role', 'listitem');
    if (line.id != null) n.setAttribute('data-line', str(line.id));
    n.setAttribute('data-actor', str(line.actor));
    if (opts.result) n.tabIndex = -1;
    n.appendChild(el(doc, 'span', 'tm', timeOf(line)));
    n.appendChild(el(doc, 'span', 'ic ' + dotClass(line)));
    var b = body(line, ctx);
    if (opts.result) b.setAttribute('role', 'status');
    n.appendChild(b);
    var ctl = el(doc, 'span', 'ctl');
    if (folds) {
      var t = el(doc, 'button', 'lb dis', (open ? 'Hide ' : 'Show ') + folds + ' line' + (folds === 1 ? '' : 's'));
      t.type = 'button';
      t.setAttribute('aria-expanded', open ? 'true' : 'false');
      t.setAttribute('data-fold', str(line.id));
      t.addEventListener('click', function (e) { e.stopPropagation(); if (opts.onToggle) opts.onToggle(line); });
      ctl.appendChild(t);
    }
    var door = line.door && !doorRepeats(line) ? line.door : null;
    // P6-C: every line's ⋯ holds `Tell ‹room› ▸`, named by the room (§7), once the guild's room is known.
    var tell = tellItem(line, n, opts, ctx), told = false;
    // A refusal's chain words and code live under the line's ⋯ only (§5c Refusal).
    if (line.more && (line.more.code != null || line.more.words)) {
      var m = line.more;
      var copy = 'Copy code' + (m.code != null ? ' ' + str(m.code) : '') + (m.words ? SEP + str(m.words) : '');
      ctl.appendChild(moreMenu([{ label: copy, run: function () {
        var t = copy.replace(/^Copy code\s*/, '');
        try { navigator.clipboard.writeText(t).catch(function () { return null; }); } catch (e) { /* no clipboard */ }
      } }].concat(tell ? [tell] : []), FeedLine.words(line, opts), ctx));
      told = true;
    }
    if (line.inverse) {
      // An act by YOU or AGENT ends on its inverse; its door waits under ⋯.
      if (door) { ctl.appendChild(moreMenu([{ label: str(door.label) + ' ›', run: function () { (opts.onDoor || defaultDoor)(door, line); } }].concat(tell && !told ? [tell] : []), FeedLine.words(line, opts), ctx)); told = true; }
      ctl.appendChild(inverseNode(line.inverse, line, opts, ctx));
    } else if (door) {
      ctl.appendChild(doorNode(door, line, opts, ctx));
    }
    if (tell && !told) ctl.appendChild(moreMenu([tell], FeedLine.words(line, opts), ctx));
    n.appendChild(ctl.childNodes.length ? ctl : el(doc, 'span'));
    return n;
  }

  /* Pinned first (a THEM act on you, unopened), then newest first; a fold
   * sorts by its last line. */
  function arrange(lines) {
    return (lines || []).slice().sort(function (a, b) {
      var pa = a.pinned && !StructsFeed.isOpened(a.id) ? 1 : 0, pb = b.pinned && !StructsFeed.isOpened(b.id) ? 1 : 0;
      if (pa !== pb) return pb - pa;
      return lastMs(b) - lastMs(a);
    });
  }

  /* A list of lines. A fold opens in place: its line says Hide N lines and its
   * lines follow as a nested list, newest first; opening marks it opened, so it
   * loses its pin and sorts by its last line. */
  function list(lines, opts) {
    opts = opts || {};
    var doc = (opts.doc || document);
    var wrap = el(doc, 'div', 'feed' + (opts.stk ? ' stk' : ''));
    wrap.setAttribute('role', 'list');
    if (opts.label) wrap.setAttribute('aria-label', opts.label);
    var openIds = opts.expanded || {};
    function draw(focusId) {
      wrap.innerHTML = '';
      (opts.arranged ? lines : arrange(lines)).forEach(function (line) {
        var isOpen = !!openIds[str(line.id)];
        var n = node(line, Object.assign({}, opts, {
          open: isOpen,
          onToggle: function (l) {
            var id = str(l.id);
            openIds[id] = !openIds[id];
            if (openIds[id]) StructsFeed.markOpened(id);
            if (opts.onToggle) opts.onToggle(l, openIds[id]);
            else draw(id);
          },
        }));
        wrap.appendChild(n);
        if (isOpen && foldCount(line)) {
          var holder = el(doc, 'div', 'fold-in');
          holder.setAttribute('role', 'listitem');
          var inner = el(doc, 'div', 'feed');
          inner.setAttribute('role', 'list');
          inner.setAttribute('aria-label', FeedLine.words(line, opts).replace(/^\S+\s/, '') + ', ' + foldCount(line) + ' lines');
          line.lines.slice().sort(function (a, b) { return lastMs(b) - lastMs(a); }).forEach(function (c) { inner.appendChild(node(c, opts)); });
          holder.appendChild(inner);
          wrap.appendChild(holder);
        }
        if (focusId != null && str(line.id) === focusId) {
          n.tabIndex = -1;
          var btn = n.querySelector('[data-fold]');
          try { (btn || n).focus(); } catch (e) { /* fine */ }
        }
      });
    }
    draw(null);
    wrap._redraw = draw;
    return wrap;
  }

  // ── r24 6A (H1:1): the Log by watch ────────────────────────────────────
  // A watch is four clock hours (the naval watches: Middle 00–04, Morning 04–08,
  // Forenoon 08–12, Afternoon 12–16, Dog 16–20, First 20–24). Its head is its clock
  // times only, clipped to the window (`04:00–07:13`); the naval name is the
  // heading's title. Its tally rides on the same row, the same string seen and spoken.
  var WATCH_NAMES = ['Middle', 'Morning', 'Forenoon', 'Afternoon', 'Dog', 'First'];
  function watchStart(ms) { var d = new Date(Number(ms)); d.setHours(Math.floor(d.getHours() / 4) * 4, 0, 0, 0); return d.getTime(); }
  function watchName(ms) { return WATCH_NAMES[Math.floor(new Date(Number(ms)).getHours() / 4)] + ' watch'; }
  var RAID_ORDERS = { raid: 1, patrol: 1 };
  /* What the Log keeps in view: people (every voice and request, every raid both
   * ways, your and the agent's acts) and the contest's lines. The machine folds
   * into `n more` at the end of its watch (Harvest, Infuse, rebuilds, the grid's
   * REGISTRY lines, Damage control). Pure. */
  function keptInLog(l) {
    if (!l) return false;
    var a = str(l.actor);
    if (a === 'THEM' || a === 'GUILD' || a === 'YOU' || a === 'AGENT') return true;
    if (a === 'ORDER') return !!RAID_ORDERS[str(l.order).toLowerCase()];
    if (a === 'REGISTRY') return isContestLine(l);
    return false;
  }
  function isContestLine(l) { return /\b(Sector Blitz|contest)\b/i.test(str(l && l.words)); }
  var OUTCOMES = ['attacker left', 'landed', 'defeated', 'voided', 'repelled', 'left'];
  function outcomeOf(w) {
    w = str(w);
    for (var i = 0; i < OUTCOMES.length; i++) if (new RegExp('(^|[·\\s])' + OUTCOMES[i] + '(\\s|$|·|,)').test(w)) return OUTCOMES[i];
    return null;
  }
  function numIn(re, w) { var m = re.exec(str(w)); return m ? Number(m[1].replace(/,/g, '')) : null; }
  /* A watch's tally (CANON H1:1): `by us 2 · 2 hulls lost · 53 mined`, `by us 1 landed
   * · on us 2 · 0 ore lost · 62 refined`, `by us 1 defeated · 1 Command Ship lost ·
   * 54 mined`. Raids by us name their outcome when they share one; on us carries the
   * ore lost; hulls name their type when there is one. A part with nothing is left
   * out (never a `0` invented). Pure. */
  function watchHead(lines) {
    var by = [], on = [], oreLost = 0, oreRead = false, hulls = 0, hullType = null, mined = null, refined = null;
    (lines || []).forEach(function (l) {
      var w = str(l.words), a = str(l.actor);
      if (a === 'ORDER' && RAID_ORDERS[str(l.order).toLowerCase()]) {
        var o = outcomeOf(w);
        if (o) by.push(o);
      }
      if (a === 'THEM' && /\braided\b/.test(w)) {
        on.push(outcomeOf(w));
        var t = numIn(/([\d,]+) ore taken/, w);
        if (t != null) { oreLost += t; oreRead = true; }
        else if (/\b(repelled|attacker left)\b/.test(w)) oreRead = true;
      }
      if (a !== 'THEM') {
        var n = numIn(/(\d+) hulls lost/, w);
        if (n != null) { hulls += n; hullType = null; }
        else {
          var m = /\b((?:[A-Z][a-z]+ )*[A-Z][a-z]+) lost\b/.exec(w);
          if (m && !/\bhulls?\b/i.test(m[1])) { hulls += 1; hullType = hulls === 1 ? m[1] : null; }
        }
      }
      if (a === 'ORDER' && str(l.order).toLowerCase() === 'harvest') {
        var mi = numIn(/([\d,]+) (?:mine|mined)\b/i, w), re = numIn(/([\d,]+) (?:refine|refined)\b/i, w);
        if (mi != null) mined = (mined || 0) + mi;
        if (re != null) refined = (refined || 0) + re;
      }
    });
    var parts = [];
    if (by.length) {
      var same = by.every(function (o) { return o === by[0]; });
      parts.push('by us ' + by.length + (same ? ' ' + by[0] : ''));
    }
    if (on.length) {
      parts.push('on us ' + on.length);
      if (oreRead) parts.push(oreLost.toLocaleString('en-US') + ' ore lost');
    }
    if (hulls) parts.push(hulls === 1 && hullType ? '1 ' + hullType + ' lost' : hulls + ' hull' + (hulls === 1 ? '' : 's') + ' lost');
    if (mined != null) parts.push(mined.toLocaleString('en-US') + ' mined');
    if (refined != null) parts.push(refined.toLocaleString('en-US') + ' refined');
    return parts.join(SEP);
  }
  /* The window's lines by watch, newest watch first: [{from, to, name, words, lines,
   * kept, folded, head}]. `o.from`/`o.to` clip the oldest and newest watch
   * (`22:40–00:00`, `04:00–07:13`). A fold sorts by its last line. Pure. */
  function watches(lines, o) {
    o = o || {};
    var by = {};
    (lines || []).forEach(function (l) {
      var t = lastMs(l);
      if (!t) return;
      var k = watchStart(t);
      (by[k] = by[k] || []).push(l);
    });
    return Object.keys(by).map(Number).sort(function (a, b) { return b - a; }).map(function (k) {
      var ls = by[k].slice().sort(function (a, b) { return lastMs(b) - lastMs(a); });
      var from = o.from != null && o.from > k ? Number(o.from) : k;
      var end = k + 4 * 3600000;
      var to = o.to != null && o.to < end ? Number(o.to) : end;
      var endWord = to === end && new Date(end).getHours() === 0 ? '00:00' : hhmm(to);
      return {
        from: from, to: to, name: watchName(k), words: hhmm(from) + '–' + endWord,
        lines: ls, kept: ls.filter(keptInLog), folded: ls.filter(function (l) { return !keptInLog(l); }), head: watchHead(ls),
      };
    });
  }

  function fold(s) { return str(s).replace(/[\s ]+/g, ' ').trim(); }
  /* What a line reads: its time, its words, then each control, one space
   * apart (the columns are cells, not words, so textContent runs them together). */
  function text(x, opts) {
    var n = x && x.nodeType ? x : node(x, opts);
    if (!n.classList || !n.classList.contains('fl')) return fold(n.textContent);
    var parts = [];
    [].forEach.call(n.children, function (c) {
      if (c.classList.contains('ctl')) [].forEach.call(c.children, function (k) { parts.push(k.textContent); });
      else parts.push(c.textContent);
    });
    return fold(parts.join(' '));
  }
  function words(line, opts) {
    var ctx = ctxOf(opts);
    return fold(body(line || {}, ctx).textContent);
  }

  // ── A Needs-you row (§3a) ─────────────────────────────────────────────
  var ICON = 'img/sui/icon/';
  function leadArt(row, ctx) {
    var doc = ctx.doc;
    var s = row.subject || {};
    var lead = el(doc, 'span', 'lead');
    var src = null;
    if (s.kind === 'struct' && window.StructsRef) src = window.StructsRef.art(structOf(s));
    else if (s.kind === 'raid') src = ICON + 'icon-enemy-indicator.png';
    else if (s.kind === 'substation' || s.kind === 'reactor' || /^(infuse|rent|feed|power)/i.test(str(row.plan && row.plan.act))) src = ICON + 'icon-energy.png';
    else if (s.kind === 'player' || s.kind === 'guild' || s.kind === 'replicant') src = ICON + 'icon-players.png';
    if (s.pfp != null && window.StructsPfp && (s.kind === 'player' || s.kind === 'replicant')) {
      var f = el(doc, 'span', 'pfp');
      window.StructsPfp.fillPortrait(f, s.pfp);
      lead.appendChild(f);
      return lead;
    }
    if (!src) return null;
    var im = el(doc, 'img');
    im.src = src;
    im.alt = '';
    lead.appendChild(im);
    return lead;
  }
  var KEYCAP = { enter: 1, 'cmd-enter': 1 };
  /* r24 K3: the caps in words (`Cmd` `Enter`, spoken "Command Enter signs"), drawn by the
   * Ticket's one keycap part; never a ⌘ ↵ glyph the pixel font lacks. */
  function keycaps(doc, key, o) {
    var T = typeof window !== 'undefined' ? window.Ticket : null;
    if (T && T.keycaps) return T.keycaps(key, Object.assign({ d: doc }, o || {}));
    // ticket.js loads first in every window that draws a feed line; this is its shape
    var keys = el(doc, 'span', 'v-keys');
    keys.setAttribute('dir', 'ltr');
    (key === 'cmd-enter' ? ['Cmd', 'Enter'] : [key === 'enter' ? 'Enter' : String(key)]).forEach(function (w, i) { if (i) keys.appendChild(doc.createTextNode(' ')); keys.appendChild(el(doc, 'kbd', 'kbd v-key', w)); });
    return keys;
  }
  function structRefs(row) {
    return [row.subject].concat(row.refs || []).filter(function (r) { return r && r.kind === 'struct'; });
  }
  /* The plan on its button: words (struct ids named), the charge it spends, then
   * its keycap on the selected row (↵ reversible, ⌘↵ no Undo) or ▸ when it opens
   * its Ticket (§5c Keys). */
  function planButton(row, opts, ctx) {
    var doc = ctx.doc;
    var plan = row.plan || {};
    var sel = !!opts.selected && !opts.plain;
    var b = el(doc, 'button', 'btn wrap' + (sel ? ' pri' : ''));
    b.type = 'button';
    b.setAttribute('data-plan', str(row.key));
    var pl = el(doc, 'span', 'pl');
    // The battery is drawn once, as its own part: a label that already says it
    // (`… · charge Vesk 5 → 0`) gives it up to plan.charge.
    var label = str(plan.label);
    if (plan.charge) label = label.replace(/\s*·\s*charge\s.*$/, '');
    wordsInto(pl, label, structRefs(row), Object.assign({}, ctx, { owner: false, cur: true }));
    b.appendChild(pl);
    var tail = pl;
    if (plan.charge) {
      var c = plan.charge;
      var cp = el(doc, 'span', 'pl');
      cp.appendChild(el(doc, 'span', 'val', 'charge ' + str(c.owner_name || c.owner) + ' ' + str(c.from) + ' → ' + str(c.to)));
      b.appendChild(doc.createTextNode(' '));
      b.appendChild(cp);
      tail = cp;
    }
    if (plan.key === 'open') { tail.appendChild(doc.createTextNode(' ')); tail.appendChild(el(doc, 'span', 'opn', '▸')); }
    else if (sel && KEYCAP[plan.key]) { tail.appendChild(doc.createTextNode(' ')); tail.appendChild(keycaps(doc, plan.key, { signs: true })); }
    b.addEventListener('click', function (e) {
      e.stopPropagation();
      if (opts.onPlan) opts.onPlan(row);
      else StructsNeeds.press(row, { how: 'click', from: opts.from || 'sitrep' });
    });
    return b;
  }
  function need(row, opts) {
    opts = opts || {};
    var ctx = ctxOf(opts);
    var doc = ctx.doc;
    row = row || {};
    var r = el(doc, 'div', 'row wrap' + (opts.selected ? ' sel' : ''));
    r.setAttribute('role', opts.role || 'listitem');
    r.setAttribute('data-need', str(row.key));
    // A row names its structs (§2e); its words are not links: ⇧↵ and ⋯ open the Dossier.
    var refs = structRefs(row);
    // Next rows (plain, never counted) carry no art (B2:6, K0 part 23).
    var art = opts.plain ? null : leadArt(row, ctx);
    if (art) r.appendChild(art);
    var who = el(doc, 'span', 'who');
    var t = el(doc, 'span', 't');
    wordsInto(t, str(row.title), refs, Object.assign({}, ctx, { owner: false }));
    // A row that leads with the sprite names its struct without a second icon (kit r20).
    if (art) [].slice.call(t.querySelectorAll('.sref > img')).forEach(function (im) { im.parentNode.removeChild(im); });
    who.appendChild(t);
    if (row.reason) who.appendChild(wordsInto(el(doc, 'span', 's2'), str(row.reason), refs, Object.assign({}, ctx, { owner: false })));
    r.appendChild(who);
    var pg = el(doc, 'span', 'pg');
    // r24 6E: a guild rally's doors (Raid ▸ a claim · Contribute · Watch · Can't) and a War plan's.
    var GC = window.GuildCommand;
    if (!(GC && GC.rowDoors && GC.rowDoors(row, pg, opts, ctx))) pg.appendChild(planButton(row, opts, ctx));
    // An agent's question has no Dossier: its Ticket is the whole of it.
    if (!opts.plain && row.subject && row.subject.id != null && row.subject.kind !== 'agent') {
      var s = row.subject;
      pg.appendChild(moreMenu([{ label: 'Dossier', key: '⇧↵', run: function () { (ctx.nav || defaultNav)(str(s.kind), str(s.id)); } }], fold(t.textContent), ctx));
    }
    r.appendChild(pg);
    return r;
  }

  /* A Dossier's Activity tab (dossier.js): the lines about one object from the
   * attributed feed (mcp_feed_lines by subject), drawn as everywhere else; the
   * kind's own reader while the app has no feed. */
  function activityTab(kind, id, fallback, o) {
    o = o || {};
    return function (panel, nav) {
      return invoke('mcp_feed_lines', { subject: { kind: str(kind), id: str(id) }, limit: 50 }).then(function (d) {
        var lines = (d && Array.isArray(d.lines)) ? d.lines.filter(Boolean) : [];
        if (!lines.length) { panel.appendChild(el(panel.ownerDocument || document, 'p', 'xs hint', 'No activity')); return; }
        panel.appendChild(list(lines, { doc: panel.ownerDocument || document, me: o.me && o.me.length ? o.me : undefined, nav: o.nav || nav, label: 'Activity' }));
      }, function () { return fallback ? fallback(panel, nav) : null; });
    };
  }

  window.FeedLine = {
    activityTab: activityTab,
    ACTORS: ACTORS,
    ACTOR_WORD: ACTOR_WORD,
    EVENT: FEED_EVENT,
    node: node,
    render: node,
    list: list,
    need: need,
    text: text,
    words: words,
    arrange: arrange,
    time: timeOf,
    watches: watches,          // r24 6A: the Log by watch (H1:1)
    watchHead: watchHead,
    keptInLog: keptInLog,
    isContestLine: isContestLine,
    wordsInto: function (parent, t, refs, opts) { return wordsInto(parent, t, refs, ctxOf(opts)); },
  };

  // ══════════════════════════════════════════════════════════════════════
  // The sources. One owner per app window (Command); a framed page reads it.
  // ══════════════════════════════════════════════════════════════════════
  function hostOf(name) {
    try {
      var p = window.parent;
      if (p && p !== window && p[name] && p[name].owner) return p[name];
    } catch (e) { /* cross-origin: the game window is not an owner */ }
    return null;
  }
  function emitter() {
    var fns = [];
    return {
      on: function (fn) { fns.push(fn); return function () { fns = fns.filter(function (f) { return f !== fn; }); }; },
      emit: function (v) { fns.slice().forEach(function (f) { try { f(v); } catch (e) { /* a dead frame's listener */ } }); },
    };
  }
  function listen(name, cb) {
    if (window.StructsEvents) return window.StructsEvents.listen(name, cb);
    var T = window.__TAURI__;
    if (T && T.event && typeof T.event.listen === 'function') return T.event.listen(name, cb);
    return null;
  }
  function store() { try { return window.localStorage; } catch (e) { return null; } }

  // ── StructsFeed ────────────────────────────────────────────────────────
  var OPENED_KEY = 'structs.feed.opened';
  var feed = { lines: [], leftAt: null, read: false, me: null, err: null, consumed: false };
  var feedBus = emitter();
  function readOpened() { var s = store(); try { var v = JSON.parse((s && s.getItem(OPENED_KEY)) || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; } }
  function feedSet(d) {
    d = d || {};
    // P6-S: a line whose routing row has Feed off (B14:3, `quiet`) stays in the record, not the stream.
    feed.lines = Array.isArray(d.lines) ? d.lines.filter(function (l) { return l && !l.quiet; }) : [];
    if (d.left_at_ms != null) feed.leftAt = Number(d.left_at_ms);
    feed.read = true;
    feed.err = null;
    feedBus.emit(StructsFeed.snapshot());
    try { window.dispatchEvent(new CustomEvent('structs-feed', { detail: StructsFeed.snapshot() })); } catch (e) { /* old engine */ }
  }
  /* "Since you left" keeps what the source marked worth telling (severity
   * notice or important) and every pinned THEM act on you. An Order's refused
   * act that the Order itself retries stays in the Stream (its door is Log ›;
   * Ledger counts it). Routine lines stay in the Stream. */
  function worthTelling(l) {
    if (!l) return false;
    if (l.pinned) return true;
    if (l.actor === 'ORDER' && l.door && l.door.kind === 'log') return false;
    return l.severity === 'notice' || l.severity === 'important';
  }
  /* r24 S4 · what mattered since you left (CANON r7/r8): a raid on us, a loss,
   * a landing, in that order. Read from the line's own fields: a THEM line or
   * a raid-on-us route (a raid on us), `lost` in its words (hulls lost), an
   * Order's `landed`. Pure. */
  var MATTER = ['on_us', 'loss', 'landing'];
  function mattered(l) {
    if (!l) return null;
    var w = str(l.words), route = str(l.route);
    if (l.actor === 'THEM' || route === 'raid_on_us') return 'on_us';
    if (/\blost\b/i.test(w)) return 'loss';
    if (l.actor === 'ORDER' && /\blanded\b/i.test(w)) return 'landing';
    return null;
  }
  /* The planet a line happened at, for its `Record ›` door. */
  function placeOf(l) {
    var d = l && l.door;
    if (d && (d.kind === 'map' || d.kind === 'planet' || d.kind === 'raid') && /^2-\d+$/.test(str(d.id))) return str(d.id);
    var refs = [l && l.subject].concat((l && l.refs) || []);
    for (var i = 0; i < refs.length; i++) { var r = refs[i]; if (r && (r.kind === 'planet' || r.kind === 'raid') && r.id != null) return str(r.id); }
    var m = /\b(2-\d+)\b/.exec(str(l && l.words));
    return m ? m[1] : null;
  }
  /* Since you left, led by what mattered: the newest line of each kind (a
   * raid on us, a loss, a landing), each with a `Record ›` door; the rest
   * fold into the Log. With nothing that mattered, the newest three lead.
   * → {lead, rest}; the lines are copies (the store is never changed). */
  function lead(lines) {
    lines = lines || [];
    var picked = [];
    MATTER.forEach(function (k) {
      var best = null;
      lines.forEach(function (l) { if (mattered(l) === k && picked.indexOf(l) < 0 && (!best || lastMs(l) > lastMs(best))) best = l; });
      if (best) picked.push(best);
    });
    if (!picked.length) return { lead: lines.slice(0, 3), rest: lines.slice(3) };
    var out = picked.map(function (l) {
      var at = placeOf(l);
      return Object.assign({}, l, { door: at ? { label: 'Record', kind: 'raid', id: at } : { label: 'Record', kind: 'section', id: 'military' } });
    });
    return { lead: out, rest: lines.filter(function (l) { return picked.indexOf(l) < 0; }) };
  }
  /* A feed line as a row of the older feed views (Team Ops' event feed, the
   * Terminal feed card's loops lane): {ts_ms, severity, source, message,
   * target}. The source is the Order's name, else the actor's word; the target
   * the place the line stands on (a map door, else a planet or fleet subject). */
  function entryOf(l) {
    if (!l || l.words == null) return null;
    var d = l.door, sub = l.subject;
    var target = d && d.kind === 'map' && d.id ? str(d.id)
      : sub && (sub.kind === 'planet' || sub.kind === 'fleet') && sub.id ? str(sub.id) : null;
    var sev = l.severity === 'important' || l.severity === 'notice' ? l.severity : 'info';
    var e = { ts_ms: Number(l.t_ms) || 0, severity: sev, source: l.order ? str(l.order) : str(l.actor).toLowerCase(), message: str(l.words) };
    if (target) e.target = target;
    return e;
  }
  var StructsFeed = window.StructsFeed = {
    owner: false,
    entryOf: entryOf,
    mattered: mattered,
    lead: lead,
    EVENT: FEED_EVENT,
    snapshot: function () { var h = hostOf('StructsFeed'); if (h) return h.snapshot(); return { lines: feed.lines.slice(), left_at_ms: feed.leftAt, read: feed.read }; },
    lines: function () { var h = hostOf('StructsFeed'); return h ? h.lines() : feed.lines.slice(); },
    leftAt: function () { var h = hostOf('StructsFeed'); return h ? h.leftAt() : feed.leftAt; },
    isRead: function () { var h = hostOf('StructsFeed'); return h ? h.isRead() : feed.read; },
    me: function () { var h = hostOf('StructsFeed'); return h ? h.me() : feed.me; },
    setMe: function (ids) { feed.me = ids == null ? null : (Array.isArray(ids) ? ids.map(str) : [str(ids)]); },
    /* The lines since you left, arranged (pinned first, then newest first). */
    since: function () {
      var h = hostOf('StructsFeed');
      if (h) return h.since();
      var at = feed.leftAt;
      return arrange(feed.lines.filter(function (l) { return worthTelling(l) && (at == null || lastMs(l) >= at); }));
    },
    /* Ask the app. Resolves to the snapshot; a missing command resolves empty. */
    read: function (args) {
      var h = hostOf('StructsFeed');
      if (h) return h.read(args);
      return invoke('mcp_feed_lines', Object.assign({ limit: 200 }, args || {})).then(function (d) { feedSet(d); return StructsFeed.snapshot(); },
        function (e) { feed.err = str(e); throw e; });
    },
    /* One line arrived (AppEvent FeedLine): replace by id, else add. */
    push: function (line) {
      var h = hostOf('StructsFeed');
      if (h) return h.push(line);
      if (!line || line.id == null) return;
      var id = str(line.id);
      var rest = feed.lines.filter(function (l) { return str(l.id) !== id; });
      feedSet({ lines: [line].concat(rest) });
    },
    markSeen: function (atMs) {
      var h = hostOf('StructsFeed');
      if (h) return h.markSeen(atMs);
      return invoke('mcp_feed_mark_seen', { at_ms: Math.round(atMs == null ? now() : atMs) }).then(function (d) {
        if (d && d.left_at_ms != null) feed.leftAt = Number(d.left_at_ms);
        return d;
      });
    },
    /* A fold you opened stops pinning (per viewer, this browser). */
    isOpened: function (id) { return id != null && readOpened().indexOf(str(id)) >= 0; },
    markOpened: function (id) {
      if (id == null) return;
      var h = hostOf('StructsFeed');
      if (h) return h.markOpened(id);
      var s = store(), list = readOpened().filter(function (x) { return x !== str(id); }).concat([str(id)]).slice(-200);
      try { if (s) s.setItem(OPENED_KEY, JSON.stringify(list)); } catch (e) { /* a private window keeps none */ }
      // The app keeps the pin too (mcp_feed_open), so every window drops it.
      invoke('mcp_feed_open', { id: str(id) }).catch(function () { return null; });
    },
    on: function (fn) { var h = hostOf('StructsFeed'); return h ? h.on(fn) : feedBus.on(fn); },
    set: feedSet,
    /* Since you left was drawn where the player can read it (Sitrep, ⌘K): when
     * the window is next left, that is the moment it was consumed. */
    noteRead: function () { var h = hostOf('StructsFeed'); if (h) return h.noteRead(); feed.consumed = true; },
    /* The owner: read now, take every new line, and mark the moment you leave. */
    start: function () {
      if (StructsFeed.owner) return StructsFeed.read().catch(function () { return null; });
      StructsFeed.owner = true;
      listen(FEED_EVENT, function (e) { var l = e && e.payload; if (l && l.line) l = l.line; StructsFeed.push(l); });
      // Since you left is consumed once it was drawn and the player then leaves:
      // mark that moment (mcp_feed_mark_seen), so the next visit counts from it.
      var leave = function () {
        if (!feed.consumed) return;
        feed.consumed = false;
        StructsFeed.markSeen(now()).catch(function () { return null; });
      };
      document.addEventListener('visibilitychange', function () {
        if (document.visibilityState === 'hidden') leave();
        else StructsFeed.read().catch(function () { return null; });
      });
      window.addEventListener('pagehide', leave);
      return StructsFeed.read().catch(function () { return null; });
    },
  };

  // ── StructsNeeds ───────────────────────────────────────────────────────
  var needs = { rows: [], count: 0, next: [], cleared: [], status: [], read: false };
  var needsBus = emitter();
  /* The room that answers a row, as Rust names it (needs_you.rs NeedRow.room):
   * now · industry · military · galaxy · system. No guess here: a row with
   * no room is Now's. */
  var ROOMS = ['now', 'industry', 'military', 'galaxy', 'system'];
  function roomOf(row) {
    var r = str(row && row.room);
    return ROOMS.indexOf(r) >= 0 ? r : 'now';
  }
  /* The part of its room a row is answered on (r24 S1: Command's rooms hold
   * today's sections as parts until Phase 5): Industry's rows on Power,
   * Military's in War, Guilds & Galaxy's in Guild. The rail badge is the
   * room's (`byRoom`); the part's own badge is this (`bySection`). A row may
   * still name its section. */
  var ROOM_SECTION = { now: 'sitrep', industry: 'power', military: 'war', galaxy: 'guild', system: 'system' };
  function sectionOf(row) {
    if (!row) return 'sitrep';
    if (row.section) return str(row.section);
    return ROOM_SECTION[roomOf(row)];
  }
  function needsSet(d) {
    d = d || {};
    needs.rows = Array.isArray(d.rows) ? d.rows.filter(Boolean) : [];
    needs.count = d.count != null && isFinite(Number(d.count)) ? Number(d.count) : needs.rows.length;
    needs.next = Array.isArray(d.next) ? d.next.filter(Boolean) : [];
    needs.cleared = Array.isArray(d.cleared) ? d.cleared.filter(Boolean) : [];
    // Uncounted lines under the lists (Power's trouble): never in count().
    needs.status = Array.isArray(d.status) ? d.status.filter(Boolean) : [];
    needs.read = true;
    var snap = StructsNeeds.snapshot();
    needsBus.emit(snap);
    try { window.dispatchEvent(new CustomEvent('structs-needs', { detail: snap })); } catch (e) { /* old engine */ }
  }
  var StructsNeeds = window.StructsNeeds = {
    owner: false,
    EVENT: NEEDS_EVENT,
    count: function () { var h = hostOf('StructsNeeds'); return h ? h.count() : needs.count; },
    rows: function () { var h = hostOf('StructsNeeds'); return h ? h.rows() : needs.rows.slice(); },
    /* At Needs you 0: the plain Next acts (never counted) and what was cleared. */
    next: function () { var h = hostOf('StructsNeeds'); return h ? h.next() : needs.next.slice(); },
    cleared: function () { var h = hostOf('StructsNeeds'); return h ? h.cleared() : needs.cleared.slice(); },
    isRead: function () { var h = hostOf('StructsNeeds'); return h ? h.isRead() : needs.read; },
    snapshot: function () {
      var h = hostOf('StructsNeeds');
      if (h) return h.snapshot();
      return { count: needs.count, rows: needs.rows.slice(), next: needs.next.slice(), cleared: needs.cleared.slice(), status: needs.status.slice(), read: needs.read };
    },
    /* The uncounted status lines ({key, room, subject, title, words, door}). */
    status: function () { var h = hostOf('StructsNeeds'); return h && h.status ? h.status() : needs.status.slice(); },
    section: sectionOf,
    room: roomOf,
    /* Per room: { now: 0, industry: 1, military: 1, galaxy: 2, system: 0 }. Sums to count(). */
    byRoom: function () {
      var out = { now: 0, industry: 0, military: 0, galaxy: 0, system: 0 };
      StructsNeeds.rows().forEach(function (r) { out[roomOf(r)] += 1; });
      return out;
    },
    /* Per part (a room's section): { war: 1, power: 1, guild: 2 }. Sums to count(). */
    bySection: function () {
      var out = {};
      StructsNeeds.rows().forEach(function (r) { var s = sectionOf(r); out[s] = (out[s] || 0) + 1; });
      return out;
    },
    refresh: function () {
      var h = hostOf('StructsNeeds');
      if (h) return h.refresh();
      // r24 S2: the scope tags each row (`row.scope`); it never changes a row or the count.
      var sc = window.StructsScope ? window.StructsScope.feedArgs() : {};
      return invoke('mcp_needs_you', sc).then(function (d) { needsSet(d); return StructsNeeds.snapshot(); });
    },
    on: function (fn) { var h = hostOf('StructsNeeds'); return h ? h.on(fn) : needsBus.on(fn); },
    set: needsSet,
    /* Press a row's plan: Ticket.press (ticket.js, P2-T). An Enter plan signs
     * on Enter, a ⌘↵ plan on ⌘↵ only, a click on either; a ▸ plan opens its
     * Ticket in opts.host (§5c Keys). Results land in opts.slot.
     *   opts: { how: 'enter' | 'cmd-enter' | 'click', host, slot, form, from } */
    press: function (row, opts) {
      if (window.GuildCommand && window.GuildCommand.press(row, opts || {})) return true;   // r24 6E
      var T = ticket();
      if (!T || !row || !row.plan) return false;
      opts = opts || {};
      var a = ticketAct(row.plan.act, row.plan.args);
      var plan = Object.assign({ subject: row.subject || null }, row.plan, { act: a.act, args: a.args });
      if (typeof T.press === 'function') {
        Promise.resolve(T.press(plan, opts.how || 'click', { host: opts.host, slot: opts.slot || opts.host, form: opts.form, onOpen: opts.onOpen, onClose: opts.onClose }))
          .catch(function () { return null; });
        return true;
      }
      return false;
    },
    start: function () {
      if (StructsNeeds.owner) return StructsNeeds.refresh().catch(function () { return null; });
      StructsNeeds.owner = true;
      listen(NEEDS_EVENT, function () { StructsNeeds.refresh().catch(function () { return null; }); });
      return StructsNeeds.refresh().catch(function () { return null; });
    },
  };

  /* ⌘K over the game (board.html?view=palette with no Command around it): the
   * palette asks the app for nothing at boot, so the two sources are read when
   * the host opens it — never before. */
  if (/[?&]view=palette\b/.test(location.search || '')) {
    window.addEventListener('message', function (ev) {
      var m = ev.data;
      if (!m || m.structs !== 'palette' || m.act !== 'open') return;
      var mine = String(location.origin || '');
      if (!(ev.origin === mine || (mine === 'null' && (ev.origin === 'null' || ev.origin === '')))) return;
      if (hostOf('StructsNeeds')) return;
      if (feed.me == null) {
        invoke('mcp_roster', {}).then(function (snap) {
          StructsFeed.setMe(((snap && snap.rows) || []).map(function (r) { return r && r.player_id; }).filter(Boolean));
        }).catch(function () { return null; });
      }
      StructsNeeds.refresh().catch(function () { return null; });
      StructsFeed.read().catch(function () { return null; });
    });
  }
})();
