// Ticket — the one write pattern (DESIGN §1 rule 5, §5c, §2c, §9a; boards B1:4–5d,
// K0 parts 6, 7, 14, 19).
//
// Fields → the plan on the filled button → re-check → sign → a result line with
// its block and its one inverse. One Ticket per verb, identical wherever it
// opens: the Dossier's verb bar, a ⌘K subject row, a Needs-you row.
//
// ── API ────────────────────────────────────────────────────────────────────
//   Ticket.ACTS                       the acts this file can sign today:
//                                     ['guard', 'clear_guard', 'activate', 'deactivate']
//   Ticket.handles(act)               → bool
//   Ticket.keyFor(act, {choiceLeft})  → 'enter' | 'cmd-enter' | 'open'  (§5c Keys)
//                                     enter: an act an Undo returns (or a write that
//                                     signs nothing); cmd-enter: an act no Undo returns,
//                                     or a ▲ inverse; open: a plan with a choice left (▸)
//   Ticket.plan(act, args, subject)   → Promise<Plan>: reads the objects and the
//                                     preview, draws nothing
//   Ticket.open(host, opts)           → Promise<handle>: draws the Ticket into host
//       opts.act      one of ACTS
//       opts.args     mcp_struct_act args: guard {protected_id, defender_id?};
//                     clear_guard / activate / deactivate {struct_id}; `player` optional
//       opts.subject  {kind, id, where?}   the object the verb was pressed on
//                     (a planet's Guard guards its Command Ship)
//       opts.chips    true: draw the palette's field chips (subject · verb), B1:4
//       opts.onOpen(handle)    a Ticket is drawn (the host hides what it covers)
//       opts.onClose(reason)   'cancel' | 'result'; the host's surface returns
//       opts.slot     element, or fn → element | Promise<element>: where result lines
//                     go after the Ticket closes (default: host)
//       opts.form     'fl' (a feed line, ⌘K) | 'res' (a result paragraph, pane) | 'toast'
//       opts.onResult(lineEls)  every step has landed: the host re-reads what changed
//       handle: { root, plan, state, press(), close(), refused }
//   Ticket.press(plan, how, opts)     a row's plan pressed in place (Needs you, ⌘K):
//                                     how 'enter' | 'cmd-enter' | 'click'. A plan whose
//                                     key is `open` opens its Ticket in opts.host; an
//                                     Enter plan signs on Enter, a ⌘↵ plan on ⌘↵ only.
//                                     Re-checks first; a changed state opens the Ticket
//                                     on the next valid move (B1:5a). opts: {host, slot, form}
//       A Needs-you `plan` ({label, act, args, key, charge}) is accepted as is.
//   Ticket.sign(plan, opts)           sign now (after the re-check), results into opts.slot
//   Ticket.planButton(plan)           → the plan's button, keycap by the key policy
//   Ticket.recommend(subject)         → Promise<{verb, label, plan} | null>: the act a
//                                     planet's or struct's state recommends (an
//                                     unguarded Command Ship with a ready guard)
//   Ticket.hold(button, fn, ms)       ▲ press and hold (pointer, Space, Enter); release cancels
//   Ticket.clock.block() / .set(n)    the block clock (GRASS block frames, previews, results)
//   Ticket.mount(el)                  → the kit-scoped root to draw in: el itself where
//                                     command-kit.css is linked, else a shadow root that
//                                     links it (board.html's palette has no kit)
//   Ticket.fromNeed(row, opts)        a Needs-you row's plan (feedline.js StructsNeeds.press):
//                                     opts {from, how?, event?, host?}; signs in place or
//                                     opens the Ticket by the plan's key
//   Ticket.inverse(inv, line, opts)   a feed line's inverse ({label, act, args}): signs it
//   Ticket.hosts[from] = fn(subject)  → {host, slot?, form?, chips?, onOpen?, onClose?}: where a
//                                     surface wants its Tickets and results (⌘K registers
//                                     'palette'); unnamed surfaces get the toast stack
//   Ticket.current                    the open handle, or null
//   Ticket.escAt                      ms of the last Esc an open Ticket took (the overlay
//                                     window's keyup Esc ignores it)
//   Ticket.lines()                    the result lines this window holds
//   P4-P: Ticket.chain / run / signAct / chainLine / openers — the signed acts that
//   are not struct acts (Infuse, Rent, Sell, Withdraw, Feed; P4-G Approve, Send).
//   See the block "P4-P · a signed act that is not a struct act" below.
//
// Preview (P2-R contract): `mcp_ticket_preview({act, args})` →
//   {block?, effect:[{label, value, warn?}], signs:[{msg, count}],
//    charge?:{owner, owner_id?, from, to, need, has?, blocks?, last_action_block?, full_at_block},
//    refusal?:{words, code}}
// Writes: `mcp_struct_act({player, action, args})` (defend · defense_clear ·
// activate · deactivate). Without a preview command the Ticket still draws
// from the roster's battery and the verb table's costs.
//
// SECURITY. Struct and player names are other players' words: everything is
// built with textContent / setAttribute; nothing read reaches innerHTML.
(function (root) {
  'use strict';
  if (root.Ticket) return;
  var doc = root.document;

  // Seconds per block: the app's measure (units.js), else the last one on record.
  function spb() { return root.StructsUnits && root.StructsUnits.blockSecs ? root.StructsUnits.blockSecs() : 1.5; }
  var NB = ' ';
  var SEP = NB + '· ';
  var QUIET_MS = 300;            // Enter within 300 ms of a result does nothing (§5c)

  // The acts and their struct_act verbs (players.rs ALLOWED).
  var ACTS = {
    guard: { action: 'defend', word: 'guard', title: 'Guard' },
    clear_guard: { action: 'defense_clear', word: 'clear guard', title: 'Clear guard' },
    activate: { action: 'activate', word: 'activate', title: 'Activate' },
    deactivate: { action: 'deactivate', word: 'deactivate', title: 'Deactivate' },
  };
  var CHAIN_CODES = { 2021: 'charge already used this block', 1200: 'insufficient charge' };
  // Rust names an act by its mcp_struct_act action (needs-you plans, feed inverses, P2-R).
  var ALIAS = { defend: 'guard', defense_clear: 'clear_guard' };
  function norm(act) { act = str(act); return ALIAS[act] || act; }
  // Args in the struct_act shape: Clear guard names the guard as defender_id.
  function normArgs(act, args) {
    var a = Object.assign({}, args || {});
    if (act === 'clear_guard' && a.defender_id == null && a.struct_id != null) a.defender_id = a.struct_id;
    if (act === 'clear_guard') delete a.struct_id;
    return a;
  }

  function str(v) { return v == null ? '' : String(v); }
  function num(v) { var n = Number(v); return isFinite(n) ? n : null; }
  function fmt(n) { var x = num(n); return x == null ? str(n) : Math.round(x).toLocaleString('en-US'); }
  function el(tag, cls, text) {
    var n = doc.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = String(text);
    return n;
  }
  function btn(cls, text) { var b = el('button', cls, text); b.type = 'button'; return b; }
  // Parts: strings become text, nodes are appended.
  function put(host, parts) {
    (Array.isArray(parts) ? parts : [parts]).forEach(function (p) {
      if (p == null || p === false) return;
      host.appendChild(typeof p === 'string' || typeof p === 'number' ? doc.createTextNode(String(p)) : p);
    });
    return host;
  }
  function words(n) { return n ? n.textContent.replace(/[\s ]+/g, ' ').trim() : ''; }
  function V() { return root.StructsVerbs || null; }
  function R() { return root.StructsRef || null; }
  function costOf(act) { var v = V() && V().VERBS[act]; return v && v.charge ? v.charge : 0; }
  function level(blocks) {
    if (blocks == null) return null;
    var S = V();
    if (S && S.chargeLevel) return S.chargeLevel(blocks);
    return Math.max(0, Math.min(5, blocks));
  }
  function seconds(blocks) { return Math.max(0, Math.round(blocks * spb())); }
  function inTime(blocks) {
    var s = seconds(blocks);
    return s < 30 ? '~' + s + ' s' : '~' + Math.max(1, Math.round(s / 60)) + ' min';
  }
  function inWords(blocks) {
    var s = seconds(blocks);
    if (s < 30) return 'in about ' + s + (s === 1 ? ' second' : ' seconds');
    var m = Math.max(1, Math.round(s / 60));
    return 'in about ' + m + (m === 1 ? ' minute' : ' minutes');
  }
  function hhmm() { var d = new Date(); return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); }

  // ── Reads ────────────────────────────────────────────────────────────────
  function invoke(cmd, args) {
    var T = root.__TAURI__;
    if (!T || !T.core) return Promise.reject('no bridge');
    try { return Promise.resolve(T.core.invoke(cmd, args || {})); } catch (e) { return Promise.reject(e); }
  }
  function read(cmd, args) { return invoke(cmd, args).then(function (v) { return v; }, function () { return null; }); }

  // ── The block clock ──────────────────────────────────────────────────────
  // GRASS block frames when this window gets them; else the last block a
  // preview or a result named, carried forward at the chain's pace.
  var clk = { block: 0, at: 0 };
  var clockSubs = [];
  var listening = false;
  function block() {
    if (!clk.block) return 0;
    return clk.block + Math.min(50, Math.floor((Date.now() - clk.at) / (spb() * 1000)));
  }
  function setBlock(n) {
    n = num(n);
    if (!n || n < block()) return;
    clk.block = n;
    clk.at = Date.now();
    clockSubs.slice().forEach(function (fn) { try { fn(n); } catch (e) { /* one bad sub */ } });
  }
  function listen() {
    if (listening) return;
    listening = true;
    var E = root.StructsEvents;
    if (!E || !E.listen) return;
    try {
      var p = E.listen('grass-event', function (e) {
        var ev = e && e.payload;
        if (!ev || String(ev.category) !== 'block') return;
        var d = ev.detail;
        if (typeof d === 'string') { try { d = JSON.parse(d); } catch (x) { d = null; } }
        if (d && d.height) setBlock(d.height);
      });
      if (p && p.catch) p.catch(function () {});
    } catch (e) { /* no event bus: previews and results still move the clock */ }
  }
  // Ticks while something waits on a block (a dim inverse, a queued act).
  var ticker = null;
  function wantTicks() {
    if (ticker) return;
    ticker = setInterval(function () {
      if (!waiting()) { clearInterval(ticker); ticker = null; return; }
      var b = block();
      clockSubs.slice().forEach(function (fn) { try { fn(b); } catch (e) { /* one bad sub */ } });
    }, 1000);
  }
  function waiting() { return LINES.some(function (l) { return l.dim; }) || QUEUED.length > 0; }
  function waitFor(n, q) {
    return new Promise(function (resolve, reject) {
      if (block() >= n) { resolve(block()); return; }
      var sub = function (b) {
        if (q && q.cancelled) { drop(); reject('cancelled'); return; }
        if (b >= n) { drop(); resolve(b); }
      };
      function drop() { var i = clockSubs.indexOf(sub); if (i >= 0) clockSubs.splice(i, 1); }
      clockSubs.push(sub);
      if (q) q.cancel = function () { q.cancelled = true; drop(); reject('cancelled'); };
      wantTicks();
    });
  }

  // ── Who you are, and the batteries we have emptied ───────────────────────
  var ctxP = null, ctxAt = 0;
  function context() {
    if (ctxP && Date.now() - ctxAt < 20000) return ctxP;
    ctxAt = Date.now();
    ctxP = read('mcp_roster').then(function (r) {
      var rows = (r && r.rows) || [];
      var c = { me: [], names: {}, rows: {}, primary: null };
      rows.forEach(function (x) {
        if (!x || !x.player_id) return;
        var id = str(x.player_id);
        c.me.push(id);
        c.names[id] = window.StructsRef.playerName(x) || id;
        c.rows[id] = x;
      });
      var prim = window.StructsRef.primary(rows);
      if (prim && prim.player_id) c.primary = str(prim.player_id);
      if (!c.primary && c.me.length) c.primary = c.me[0];
      return c;
    });
    return ctxP;
  }
  var LAST = {};   // player id → the block its battery was last emptied by an act signed here

  // ── The objects ──────────────────────────────────────────────────────────
  function whereOf(id, hint) {
    if (hint) return Promise.resolve(str(hint));
    return read('matrix_refs', { ids: [id] }).then(function (d) {
      var r = ((d && d.refs) || [])[0] || {};
      return str(r.planet_id || r.location || '');
    });
  }
  function snapshot(where) {
    if (!where) return Promise.resolve(null);
    var fleet = where.indexOf('9-') === 0;
    return read('mcp_raid_state', fleet ? { planetId: null, fleetId: where } : { planetId: where, fleetId: null })
      .then(function (d) { return d && d.snapshot ? d.snapshot : null; });
  }
  function structsOf(snap) {
    if (!snap) return [];
    var owner = str(snap.owner), raider = str(snap.raider_id);
    return (snap.structs || []).filter(function (s) { return s && !s.destroyed; }).map(function (s) {
      var o = str(s.owner || s.owner_id || (s.side === 'attacker' ? raider : owner));
      return Object.assign({}, s, { id: str(s.id), owner: o });
    });
  }
  function isCommand(s) {
    if (!s) return false;
    if (s.is_command) return true;
    var t = R() && R().type(s);
    return !!(t && t.id === 1);
  }
  function byId(list, id) { id = str(id); return list.filter(function (s) { return s.id === id; })[0] || null; }
  // Who can guard P: the owner's other structs there, ready ones first.
  function guardsFor(P, list) {
    if (!P) return [];
    // Planetary structs no longer defend (chain v0.21): a guard is a fleet struct.
    return list.filter(function (s) { return s.id !== P.id && s.owner === P.owner && !isCommand(s) && (!s.category || s.category === 'fleet'); })
      .sort(function (a, b) {
        var k = function (s) { return (s.online === false ? 4 : 0) + (s.protects ? 2 : 0) + (str(s.ambit) === str(P.ambit) ? 0 : 1); };
        return k(a) - k(b) || (num(a.slot) || 0) - (num(b.slot) || 0);
      });
  }

  /* Everything a plan is made of, read now: the objects, who signs, the battery.
   * F = {act, args, subject, ctx, where, snap, structs, P, D, owner, ownerName, block, preview} */
  function facts(act, args, subject) {
    act = norm(act);
    args = normArgs(act, args);
    var chainWanted = !!args.activate;
    delete args.activate;
    subject = subject || {};
    listen();
    var focusId = str(act === 'guard' ? (args.protected_id || subject.id) : (act === 'clear_guard' ? (args.defender_id || subject.id) : (args.struct_id || subject.id)));
    var hint = subject.where || args.where || (subject.kind === 'planet' || subject.kind === 'fleet' ? subject.id : null);
    return Promise.all([context(), whereOf(focusId, hint)]).then(function (r) {
      var ctx = r[0] || { me: [], names: {}, rows: {} };
      var where = r[1];
      return snapshot(where).then(function (snap) {
        var list = structsOf(snap);
        var F = { act: act, args: args, subject: subject, ctx: ctx, where: where, snap: snap, structs: list, P: null, D: null };
        if (act === 'guard') {
          var P = byId(list, args.protected_id) || (subject.kind === 'struct' ? byId(list, subject.id) : null);
          if (!P && (subject.kind === 'planet' || subject.kind === 'fleet' || !subject.kind)) {
            P = list.filter(function (s) { return isCommand(s) && (ctx.me.indexOf(s.owner) >= 0 || !ctx.me.length); })[0] || null;
          }
          F.P = P;
          F.candidates = guardsFor(P, list);
          F.D = byId(list, args.defender_id) || F.candidates[0] || null;
          if (P) args.protected_id = P.id;
          if (F.D) args.defender_id = F.D.id;
        } else if (act === 'clear_guard') {
          F.D = byId(list, args.defender_id || subject.id);
          if (F.D) { args.defender_id = F.D.id; F.P = byId(list, F.D.protects); }
        } else {
          F.D = byId(list, args.struct_id || subject.id);
          if (F.D) args.struct_id = F.D.id;
        }
        var who = (F.P || F.D || {}).owner || ctx.primary || '';
        F.owner = str(who);
        F.ownerName = ctx.names[F.owner] || (snap && str(snap.owner) === F.owner ? str(snap.owner_name) : '') || F.owner;
        args.player = args.player || F.owner || 'primary';
        F.block = block();
        // The preview takes the write's own act and args (P2-R): `defend` {player, defender_id,
        // protected_id[, activate]}; it answers {effect, signs, charge, refusal, built_at_block, exec_block}.
        F.chainWanted = chainWanted;
        var chain = act === 'guard' && ((F.D && F.D.online === false) || chainWanted);
        var pa = { act: ACTS[act] ? ACTS[act].action : act, args: Object.assign({}, args, chain ? { activate: true } : {}) };
        return read('mcp_ticket_preview', pa).then(function (pv) {
          F.preview = pv || null;
          var at = pv && (pv.built_at_block || pv.block);
          if (at) setBlock(at);
          F.block = block() || num(at) || 0;
          F.builtAt = Date.now();
          F.builtBlock = num(at) || F.block;
          return F;
        });
      });
    });
  }

  // ── The battery (§2c) ────────────────────────────────────────────────────
  function battery(F, act) {
    var need = costOf(act || F.act);
    var pv = (F.preview && F.preview.charge) || {};
    var row = F.ctx.rows[F.owner];
    var blocks = null;
    if (pv.has != null) blocks = num(pv.has);
    else if (pv.blocks != null) blocks = num(pv.blocks);
    else if (pv.last_action_block != null && F.block) blocks = F.block - num(pv.last_action_block);
    if (LAST[F.owner] != null && F.block && (blocks == null || F.block - LAST[F.owner] < blocks)) blocks = F.block - LAST[F.owner];
    if (blocks == null && row && row.charge != null) blocks = num(row.charge);
    var lvl = blocks != null ? level(blocks) : (pv.from != null ? num(pv.from) : null);
    if (lvl == null) lvl = 5;
    var have = blocks != null ? blocks : lvl;
    var wait = need ? Math.max(0, need - have) : 0;
    return {
      owner: str(pv.owner || F.ownerName), ownerId: F.owner, need: need, blocks: blocks, level: lvl, wait: wait,
      at: wait ? level(have + wait) : lvl,
      full: num(pv.full_at_block) || (F.block ? F.block + wait + 6 : null),
    };
  }

  // ── A plan: the steps, its words, its key ────────────────────────────────
  function planKey(p) { return (p.steps || []).map(function (s) { return s.act + ':' + JSON.stringify(s.args); }).join('|'); }
  function buildPlan(F) {
    var act = F.act;
    var p = { act: act, args: F.args, subject: F.subject, facts: F, steps: [], key: keyFor(act), plain: false, refusal: null };
    if (act === 'guard' && F.D && (F.D.online === false || F.chainWanted)) {
      p.steps.push({ act: 'activate', args: { player: F.args.player, struct_id: F.D.id } });
      p.chain = true;
    }
    p.steps.push({ act: act, args: F.args });
    var pv = F.preview || {};
    // Effect rows that only restate the Ticket's read rows (Guarded, By, Target…) are dropped;
    // a row whose value is not words is not drawn.
    var SAID = { Guarded: 1, By: 1, Guard: 1, Target: 1, Shooter: 1 };
    p.effect = Array.isArray(pv.effect) ? pv.effect.filter(function (e) {
      return e && e.label && !SAID[str(e.label)] && (typeof e.value === 'string' || typeof e.value === 'number');
    }) : [];
    // A plan fills only when its Effect adds no trouble (§5c Plan, K0 part 19).
    p.plain = p.effect.some(function (e) { return !!(e.warn || e.trouble); });
    p.battery = battery(F);
    // A battery short of the cost is no refusal in a Ticket: the plan signs when it can (§2c).
    var shortOnly = pv.refusal && pv.refusal.code === 'insufficient_charge' && p.battery && p.battery.wait > 0;
    if (pv.refusal && pv.refusal.words && !shortOnly) p.refusal = { words: str(pv.refusal.words), code: pv.refusal.code, full: true };
    if (act === 'guard' && !F.P) p.refusal = p.refusal || { words: 'no Command Ship here', code: null };
    if (act === 'guard' && F.P && !F.D) p.refusal = p.refusal || { words: 'nothing to guard with', code: null };
    if (act !== 'guard' && !F.D) p.refusal = p.refusal || { words: 'not found', code: null };
    p.label = planText(p);
    return p;
  }
  // The battery segment of a plan: `charge Vesk 5 → 0`, `…, 1 → 0 at +1 block`.
  function chargeWords(p) {
    var b = p.battery;
    if (!b || !b.need && !p.chain) return '';
    var who = b.owner ? b.owner + ' ' : '';
    if (p.chain) return 'charge ' + who + b.level + NB + '→' + NB + '0, 1' + NB + '→' + NB + '0';
    return 'charge ' + who + b.at + NB + '→' + NB + '0';
  }
  function chargeTail(p) {
    if (p.chain) return ' at +1 block';
    var w = p.retryWait != null ? p.retryWait : (p.battery && p.battery.wait);
    return w ? ' at +' + w + (w === 1 ? ' block' : ' blocks') : '';
  }
  function sref(s, ctx) {
    if (!s) return el('span', 'id', '—');
    var Rf = R();
    if (!Rf) return el('span', 'id', s.id);
    return Rf.sref(s, Object.assign({ doc: doc, owner: false }, ctx || {}));
  }
  function nameOf(s) { var Rf = R(); return s ? (Rf ? Rf.name(s, { owner: false }) : s.id) : ''; }
  function sibs(F) { return { siblings: F.structs }; }
  /* r24 K3 · keycaps (V1 frame 1 note 13): the kit's .kbd.v-key with its name in words,
   * never ⌘ ⇧ ↵ ⌥ (DirectiveZero draws them as ×). A chord is caps in .v-keys, left to
   * right in any direction; Ctrl stands for Cmd off a Mac. A sign key is spoken as its
   * words and "signs": "Command Enter signs" (Control Enter off a Mac).
   * keycaps('cmd-enter' | 'enter' | 'esc' | '⇧↵' | …, {d, signs}) → one node. */
  var MAC = (function () {
    var nav = root.navigator || {}, p = String(nav.platform || ''), ua = String(nav.userAgent || '');
    return p ? /Mac|iPhone|iPad|iPod/.test(p) : (/Mac|darwin/i.test(ua) || !/Win|Linux|X11|CrOS|Android/i.test(ua));
  })();
  var KEY_WORD = { '⌘': MAC ? 'Cmd' : 'Ctrl', '⇧': 'Shift', '↵': 'Enter', '⌥': MAC ? 'Option' : 'Alt', '⎋': 'Esc' };
  var KEY_SAID = { Cmd: 'Command', Ctrl: 'Control', Esc: 'Escape', Option: 'Option' };
  var KEY_PLAN = { enter: ['↵'], 'cmd-enter': ['⌘', '↵'], esc: ['Esc'], 'shift-enter': ['⇧', '↵'] };
  function keyNames(key) {
    if (KEY_PLAN[key]) return KEY_PLAN[key].map(function (k) { return KEY_WORD[k] || k; });
    var out = [], rest = str(key);
    while (rest) {
      var c = rest.charAt(0);
      if (KEY_WORD[c]) { out.push(KEY_WORD[c]); rest = rest.slice(1); continue; }
      if ('←→↑↓'.indexOf(c) >= 0) { out.push(c); rest = rest.slice(1); continue; }   // one arrow, one cap
      var m = /^[^⌘⇧↵⌥⎋←→↑↓]+/.exec(rest);
      out.push(m[0]); rest = rest.slice(m[0].length);
    }
    return out;
  }
  function keycaps(key, o) {
    o = o || {};
    var d = o.d || doc;
    var names = keyNames(key);
    var cap = function (w) { var k = d.createElement('kbd'); k.className = 'kbd v-key'; k.textContent = w; return k; };
    var said = names.map(function (w) { return KEY_SAID[w] || w; }).join(' ') + (o.signs ? ' signs' : '');
    var out;
    if (names.length === 1) out = cap(names[0]);
    else {
      // a space between caps reads in the text (`Cmd Enter`); the inline-flex chord never draws it
      out = d.createElement('span'); out.className = 'v-keys'; out.setAttribute('dir', 'ltr');
      names.forEach(function (w, i) { if (i) out.appendChild(d.createTextNode(' ')); out.appendChild(cap(w)); });
    }
    if (o.signs || names.length > 1) { out.setAttribute('role', 'img'); out.setAttribute('aria-label', said); }
    return out;
  }
  // The plan button's phrases (`.pl`), the keycap on the last.
  function planParts(p, o) {
    o = o || {};
    var F = p.facts, s = sibs(F);
    var clause = function (parts) { return put(el('span', 'clause'), parts); };
    var first = el('span', 'pl');
    if (p.retry) put(first, 'Retry');
    else if (p.chain) put(first, ['Activate ', sref(F.D, s), ', then Guard']);
    else if (p.act === 'guard') put(first, [clause(['Guard ', sref(F.P, s)]), ' ', clause(['with' + NB, sref(F.D, s)])]);
    else put(first, [ACTS[p.act].title + ' ', sref(F.D, s)]);
    var out = [first];
    var cw = chargeWords(p);
    var last = first;
    if (cw) {
      last = el('span', 'pl');
      put(last, [el('span', 'val', cw), chargeTail(p)]);
      out.push(' ', last);
    }
    if (!o.text && !p.plain && p.key !== 'open') { last.appendChild(doc.createTextNode(' ')); last.appendChild(keycaps(p.key === 'cmd-enter' ? 'cmd-enter' : 'enter', { signs: true })); }
    if (!o.text && p.key === 'open') { last.appendChild(doc.createTextNode(' ')); last.appendChild(el('span', 'opn', '▸')); }
    return out;
  }
  // The plan in words, its phrases joined by the dot the kit draws (⌘K rows, Needs you).
  function planText(p) {
    var parts = planParts(p, { text: true });
    var out = words(parts[0]);
    if (parts[2]) out += ' · ' + words(parts[2]);
    return out.replace(/\u00a0/g, ' ');
  }
  function planButton(p, o) {
    o = o || {};
    var b = btn('btn wrap' + (p.plain ? '' : ' pri') + (o.lg ? ' lg' : '') + (o.fx ? ' fx' : ''));
    put(b, planParts(p));
    b.setAttribute('data-plan', p.act);
    b.setAttribute('data-key', p.plain ? 'none' : p.key);
    return b;
  }

  /* The key policy (§5c Keys): Enter signs what an Undo returns and applies
   * what signs nothing; ⌘↵ signs what no Undo returns (and any ▲ inverse);
   * ▸ opens the Ticket of a plan with a choice left. */
  function keyFor(act, o) {
    if (o && o.choiceLeft) return 'open';
    var v = V() && V().VERBS[act];
    if (!v) return 'open';
    if (v.writes === 'local' || v.writes === 'post') return 'enter';
    if (v.inverse && !v.inverse.dz) return 'enter';
    return 'cmd-enter';
  }

  // ── Mount: a kit-scoped root ─────────────────────────────────────────────
  function kitHere() {
    var links = doc.querySelectorAll('link[rel="stylesheet"]');
    for (var i = 0; i < links.length; i++) if (/command-kit\.css(\?|$)/.test(links[i].getAttribute('href') || '')) return true;
    return false;
  }
  function mount(host) {
    if (!host) return null;
    if (kitHere() || !host.attachShadow) return host;
    // Already inside a kit root (a shadow root this file made): draw right here.
    if (host.hasAttribute && host.hasAttribute('data-ticket-root')) return host;
    if (host.getRootNode && host.getRootNode() !== doc) return host;
    var sr = host.shadowRoot;
    if (!sr) {
      sr = host.attachShadow({ mode: 'open' });
      // The four SUI sheets in their order, then the kit — as command.html links them.
      ['css/normalize.css', 'css/structicons.css', 'css/sui/sui.css', 'css/main.css', 'command-kit.css'].forEach(function (href) {
        var link = el('link');
        link.rel = 'stylesheet';
        link.href = href;
        sr.appendChild(link);
      });
      var top = el('div', 's tk-root');
      top.setAttribute('data-ticket-root', '');
      sr.appendChild(top);
    }
    return sr.querySelector('.tk-root');
  }

  // ── One fill per window (§5c) ────────────────────────────────────────────
  var held = [];
  function scopes() {
    var out = [doc];
    var hosts = doc.querySelectorAll('[data-ticket-host]');
    for (var i = 0; i < hosts.length; i++) if (hosts[i].shadowRoot) out.push(hosts[i].shadowRoot);
    return out;
  }
  function holdFills(mine) {
    scopes().forEach(function (sc) {
      var list = sc.querySelectorAll('.btn.pri');
      for (var i = 0; i < list.length; i++) {
        var b = list[i];
        if (mine && mine.contains(b)) continue;
        b.classList.remove('pri');
        b.setAttribute('data-tk-held', '');
        held.push(b);
      }
    });
  }
  function giveFills() {
    held.forEach(function (b) { if (b.hasAttribute('data-tk-held')) { b.classList.add('pri'); b.removeAttribute('data-tk-held'); } });
    held = [];
  }

  // ── The Ticket ───────────────────────────────────────────────────────────
  var current = null;
  var seq = 0;
  var quietUntil = 0;

  function open(host, opts) {
    if (host && !host.nodeType && host.act) {
      // open({act, args, subject, from, host?}): the caller names a surface, not a node.
      var o = host;
      var h = hostFor(o.from, o.subject, o);
      host = h.host;
      opts = Object.assign({}, o, { slot: o.slot || h.slot, form: o.form || h.form, chips: o.chips != null ? o.chips : h.chips, onOpen: o.onOpen || h.onOpen, onClose: o.onClose || h.onClose });
    }
    opts = Object.assign({}, opts || {});
    opts.act = norm(opts.act);
    // P4-P: a verb whose Ticket is not a struct act (Infuse, Rent, Sell, Feed …)
    // opens through its opener in the same host (a Dossier bar, a ⌘K row).
    if (!ACTS[opts.act] && OPENERS[opts.act]) {
      return Promise.resolve(OPENERS[opts.act]({ act: opts.act, args: opts.args || {}, subject: opts.subject || null, key: 'open' }, 'click',
        { host: host, slot: opts.slot, form: opts.form, onOpen: opts.onOpen, onClose: opts.onClose, onResult: opts.onResult }));
    }
    if (!ACTS[opts.act]) return Promise.reject('no Ticket for ' + opts.act);
    if (current) current.close('replaced');
    var box = mount(host);
    var t = { host: box, opts: opts, state: 'open', root: null, plan: null, alert: null, refused: null };
    t.close = function (why) { closeTicket(t, why || 'cancel'); };
    t.press = function (how) { return pressTicket(t, how || 'click'); };
    current = t;
    clearLines(box);
    return Ticket.plan(opts.act, opts.args, opts.subject).then(function (p) {
      if (current !== t) return t;
      t.plan = p;
      if (p.refusal) t.refused = { words: p.refusal.words, code: p.refusal.code, retry: false };
      draw(t);
      holdFills(t.root);
      focusFirst(t);
      return t;
    });
  }

  function closeTicket(t, why) {
    if (t.closed) return;
    t.closed = true;
    if (t.root && t.root.parentNode) t.root.parentNode.removeChild(t.root);
    if (t.chipsEl && t.chipsEl.parentNode) t.chipsEl.parentNode.removeChild(t.chipsEl);
    if (current === t) current = null;
    giveFills();
    if (why !== 'replaced' && t.opts.onClose) { try { t.opts.onClose(why); } catch (e) { /* the host's own business */ } }
  }

  function focusFirst(t) {
    var r = t.root;
    if (!r) return;
    var f = t.refused && t.refused.retry ? r.querySelector('.btns > .btn.pri') : null;
    if (!f && t.alert) f = r.querySelector('.btns > .btn');
    if (!f) f = r.querySelector('.fld .pick');
    if (!f) f = r.querySelector('.btns > .btn');
    if (f) f.focus();
  }

  function rowEff(dl, label, parts, cls) {
    var d = dl.appendChild(el('div', cls || null));
    d.appendChild(el('dt', null, label));
    put(d.appendChild(el('dd')), parts);
    return d;
  }

  function draw(t) {
    var p = t.plan, F = p.facts, s = sibs(F);
    var warn = !!(t.alert || t.refused);
    if (t.root && t.root.parentNode) t.root.parentNode.removeChild(t.root);
    var id = 'tk-h-' + (++seq);
    if (t.opts.chips && !t.chipsEl) {
      // The palette's field holds the subject and the verb as chips (B1:4).
      var c = t.chipsEl = el('div', 'cmd');
      c.appendChild(el('span', 'p', '›'));
      put(c.appendChild(el('span', 'pill you')), sref(p.act === 'guard' ? F.P : F.D, s));
      c.appendChild(el('span', 'pill you', ACTS[p.act].title));
      c.appendChild(el('span', 'grow'));
      t.host.appendChild(c);
    }
    var sec = t.root = el('section', 'pnl ' + (warn ? 'warn' : 'you'));
    sec.setAttribute('aria-labelledby', id);
    sec.setAttribute('data-ticket', p.act);
    sec.setAttribute('data-state', t.refused ? 'refused' : (t.alert ? 'recheck' : 'open'));
    var head = sec.appendChild(el('div', 'pnl-h'));
    var h2 = head.appendChild(el('h2', 't', ACTS[p.act].title));
    h2.id = id;
    head.appendChild(el('span', 'grow'));
    var hint = head.appendChild(el('span', 'xs hint'));
    put(hint, ['as ' + (F.ownerName || F.owner) + SEP, el('span', 'id', F.owner)]);
    if (t.alert) put(hint, SEP + 're-checked at block ' + fmt(t.alert.block));
    else {
      var age = Math.max(1, Math.round((Date.now() - F.builtAt) / 1000) + Math.max(0, (block() - F.builtBlock)) * 0);
      t.ageEl = el('span', null, SEP + 'built at block ' + fmt(F.builtBlock) + SEP + age + ' s');
      hint.appendChild(t.ageEl);
    }
    var body = sec.appendChild(el('div', 'pnl-b'));

    // What the Ticket fixes is a read row (dl.eff); what is chosen is a field.
    var fixed = !!t.refused;
    if (p.act === 'guard') {
      rowEff(body.appendChild(el('dl', 'eff')), 'Guard', [sref(F.P, s), F.P && F.P.health != null ? SEP + 'HP' + NB + F.P.health + NB + 'of' + NB + (F.P.max_health != null ? F.P.max_health : F.P.health) : '']);
      if (fixed || !F.candidates || F.candidates.length < 1) {
        rowEff(body.appendChild(el('dl', 'eff')), 'With', [sref(F.D, s), F.D ? SEP + (F.D.online === false ? 'offline' : 'online') : '']);
      } else {
        body.appendChild(withField(t));
      }
    } else if (p.act === 'clear_guard') {
      var dl = body.appendChild(el('dl', 'eff'));
      rowEff(dl, 'Clear guard', [sref(F.D, s)]);
      rowEff(dl, 'Guarding', [sref(F.P, s), F.P && F.P.health != null ? SEP + 'HP' + NB + F.P.health + NB + 'of' + NB + F.P.max_health : '']);
    } else {
      rowEff(body.appendChild(el('dl', 'eff')), ACTS[p.act].title, [sref(F.D, s), F.D ? SEP + (F.D.online === false ? 'offline' : 'online') : '']);
    }

    // Re-check (B1:5a): the changed fact, as an alert; nothing was sent.
    if (t.alert) {
      var a = body.appendChild(el('p', 'sm warn'));
      a.tabIndex = -1;
      put(a.appendChild(el('span')), t.alert.parts).setAttribute('role', 'alert');
    }
    // Refusal (B1:5c): the line that caused it, then the act in its own voice.
    if (t.refused) {
      if (t.refused.cause) body.appendChild(el('div', 'feed')).appendChild(t.refused.cause);
      var rp = body.appendChild(el('p', 'sm warn'));
      rp.tabIndex = -1;
      var ra = put(rp.appendChild(el('span')), t.refused.parts || refusalParts(p, t.refused));
      ra.setAttribute('role', 'alert');
      t.refusalEl = rp;
    } else {
      var eff = body.appendChild(el('dl', 'eff'));
      p.effect.forEach(function (e) {
        var lab = words(put(el('span'), refWords(e.label, F, false)));   // a dt holds words only
        rowEff(eff, lab, [put(el('span', 'val' + (e.warn ? ' warn' : '')), refWords(e.value, F, false))]);
      });
      var cr = chargeRow(p);
      if (cr) rowEff(eff, 'Charge', cr);
      rowEff(eff, 'Signs', signsWords(p));
    }

    // Buttons: the plan (or Retry), Cancel; a refusal's ⋯ holds the chain's words.
    var bs = body.appendChild(el('div', 'btns'));
    var planBtn = null;
    if (!t.refused || t.refused.retry) {
      var shown = t.refused ? retryPlan(p, t.refused) : p;
      planBtn = bs.appendChild(planButton(shown, { lg: true, fx: !!t.refused }));
      planBtn.addEventListener('click', function () { t.press('click'); });
    }
    var cancel = bs.appendChild(btn('btn'));
    put(cancel, ['Cancel ', keycaps('esc')]);
    cancel.addEventListener('click', function () { t.close('cancel'); });
    if (t.refused) bs.appendChild(refusalMore(t, body));

    sec.addEventListener('keydown', function (e) { onKey(t, e); });
    t.host.appendChild(sec);
    if (!t.shown) { t.shown = true; if (t.opts.onOpen) { try { t.opts.onOpen(t); } catch (e) { /* the host's own business */ } } }
    return sec;
  }

  function chargeRow(p) {
    var b = p.battery;
    if (!b || (!b.need && !p.chain)) return null;
    var who = b.owner || p.facts.owner;
    if (p.chain) {
      return [who + SEP + b.level + ' of 5' + NB + '→' + NB + '0, 1' + NB + '→' + NB + '0' + SEP + 'Guard at +1 block' + SEP + 'in ' + inTime(1)];
    }
    var out = who + SEP + b.at + ' of 5' + NB + '→' + NB + '0';
    if (b.wait) out += SEP + 'needs ' + b.need + SEP + 'has ' + b.level;
    if (b.full) out += SEP + 'full again at block ' + fmt(b.full) + SEP + 'in ' + inTime(Math.max(0, b.full - (p.facts.block || block())));
    return [out];
  }
  function signsWords(p) {
    var pv = p.facts.preview;
    var list = pv && Array.isArray(pv.signs) && pv.signs.length && !p.chain ? pv.signs.map(function (x) { return { msg: str(x.msg), count: num(x.count) || 1 }; })
      : p.steps.map(function (s) { return { msg: ACTS[s.act].word, count: 1 }; });
    if (!list.length) return ['none'];
    var total = list.reduce(function (a, x) { return a + x.count; }, 0);
    return [list.map(function (x) { return x.msg + ' ' + x.count; }).join(SEP) + SEP + total + (total === 1 ? ' signature' : ' signatures')];
  }

  // The With picker: a button.pick that opens a menu of menuitemradio (B1:4).
  function withField(t) {
    var p = t.plan, F = p.facts, s = sibs(F);
    var fld = el('div', 'fld');
    var lab = fld.appendChild(el('label', null, 'With'));
    var pick = fld.appendChild(btn('pick'));
    pick.id = 'tk-with-' + (++seq);
    lab.htmlFor = pick.id;
    pick.setAttribute('aria-haspopup', 'menu');
    pick.setAttribute('aria-expanded', 'false');
    var stateWord = F.D ? (F.D.online === false ? 'offline' : 'online') : '';
    pick.setAttribute('aria-label', 'With, ' + nameOf(F.D) + ', ' + stateWord + ', menu');
    put(pick, [sref(F.D, s), SEP, t.alert && F.D && F.D.online === false ? el('span', 'warn', 'offline') : stateWord, ' ▾']);
    var menu = fld.appendChild(el('div', 'menu hidden'));
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', 'With');
    (F.candidates || []).forEach(function (c) {
      var it = menu.appendChild(btn(c.id === (F.D && F.D.id) ? 'on' : null));
      it.setAttribute('role', 'menuitemradio');
      it.setAttribute('aria-checked', c.id === (F.D && F.D.id) ? 'true' : 'false');
      it.setAttribute('data-id', c.id);
      put(it, [sref(c, s), SEP + (c.online === false ? 'offline' : 'online') + (c.protects ? SEP + 'guarding' : '')]);
      it.addEventListener('click', function () { choose(t, c.id); });
    });
    var openMenu = function (on) {
      menu.classList.toggle('hidden', !on);
      pick.setAttribute('aria-expanded', on ? 'true' : 'false');
      if (on) { var sel = menu.querySelector('[aria-checked="true"]') || menu.firstChild; if (sel) sel.focus(); }
    };
    t.menuOpen = function () { return !menu.classList.contains('hidden'); };
    t.closeMenu = function () { openMenu(false); pick.focus(); };
    pick.addEventListener('click', function () { openMenu(menu.classList.contains('hidden')); });
    pick.addEventListener('keydown', function (e) {
      if (e.key === ' ' || e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); openMenu(true); }
    });
    menu.addEventListener('keydown', function (e) {
      var items = [].slice.call(menu.querySelectorAll('[role=menuitemradio]'));
      var i = items.indexOf(e.target);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault(); e.stopPropagation();
        var j = (i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
        if (items[j]) items[j].focus();
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault(); e.stopPropagation();
        if (items[i]) choose(t, items[i].getAttribute('data-id'));
      } else if (e.key === 'Escape') {
        e.preventDefault(); e.stopPropagation();
        t.closeMenu();
      }
    });
    return fld;
  }
  function choose(t, id) {
    var p = t.plan;
    var args = Object.assign({}, p.args, { defender_id: id });
    t.menuOpen = null;
    return Ticket.plan(p.act, args, p.subject).then(function (np) {
      if (t.closed) return;
      t.plan = np;
      t.alert = null;
      draw(t);
      holdFills(t.root);
      var pick = t.root.querySelector('.fld .pick');
      if (pick) pick.focus();
    });
  }

  function onKey(t, e) {
    var k = e.key;
    if (k === 'Escape') {
      e.preventDefault(); e.stopPropagation();
      if (t.menuOpen && t.menuOpen()) { t.closeMenu(); return; }
      t.close('cancel');
      return;
    }
    if (k !== 'Enter') return;
    if (e.target && e.target.getAttribute && e.target.getAttribute('role') === 'menuitemradio') return;
    // Enter on Cancel or ⋯ is that control; anywhere else it presses the plan.
    if (e.target && e.target.closest && e.target.closest('.btns') && !e.target.hasAttribute('data-plan')) return;
    e.preventDefault(); e.stopPropagation();
    t.press(e.metaKey || e.ctrlKey ? 'cmd-enter' : 'enter');
  }

  // ── Re-check, sign, result ───────────────────────────────────────────────
  function pressTicket(t, how) {
    if (t.busy || t.closed) return Promise.resolve(null);
    if (t.refused && !t.refused.retry) return Promise.resolve(null);   // nothing to press: Cancel is the way out
    var shown = t.refused ? retryPlan(t.plan, t.refused) : t.plan;
    if (how !== 'click') {
      if (shown.plain) return Promise.resolve(null);              // a plain plan is no Enter target
      if (how === 'enter' && shown.key !== 'enter') return Promise.resolve(null);
      if (how === 'cmd-enter' && shown.key !== 'cmd-enter') return Promise.resolve(null);
    }
    t.busy = true;
    if (t.refused && t.refused.retry) {
      // Retry queues for the block the charge is back (B1:5c → 5d).
      var plan = shown;
      closeTicket(t, 'result');
      return slotOf(t.opts).then(function (slot) { t.busy = false; return run(plan, slot, t.opts, { at: t.refused.backAt }); });
    }
    var before = planKey(t.plan);
    return Ticket.plan(t.plan.act, t.plan.args, t.plan.subject).then(function (np) {
      t.busy = false;
      if (t.closed) return null;
      if (np.refusal) {
        t.plan = np;
        t.refused = { words: np.refusal.words, code: np.refusal.code, retry: false };
        draw(t); holdFills(t.root); focusRefusal(t);
        return null;
      }
      if (planKey(np) !== before) {
        // The state changed: the button becomes the next valid move; nothing is sent.
        t.plan = np;
        t.alert = changedFact(t, np);
        draw(t); holdFills(t.root);
        var a = t.root.querySelector('.btns > .btn');
        if (a) a.focus();
        return null;
      }
      // The Ticket keeps the block its preview was built on (a refusal's header says it, B1:5c).
      np.facts.builtBlock = t.plan.facts.builtBlock;
      np.facts.builtAt = t.plan.facts.builtAt;
      t.plan = np;
      closeTicket(t, 'result');
      return slotOf(t.opts).then(function (slot) { return run(np, slot, t.opts, {}); });
    }, function () { t.busy = false; return null; });
  }
  function changedFact(t, np) {
    var F = np.facts;
    var b = F.block || block();
    if (np.chain && F.D) return { block: b, parts: [sref(F.D, sibs(F)), ' went offline at ' + fmt(b) + SEP + 'not signed'] };
    return { block: b, parts: ['changed at ' + fmt(b) + SEP + 'not signed'] };
  }
  function focusRefusal(t) {
    var r = t.root && t.root.querySelector('.btns > .btn.pri');
    if (r) r.focus();
    else if (t.refusalEl) t.refusalEl.focus();
  }
  function slotOf(opts) {
    var s = opts && opts.slot;
    var v = typeof s === 'function' ? s() : (s || (opts && opts.host));
    return Promise.resolve(v).then(function (x) { return mount(x) || x; });
  }

  // The result lines this window holds (one per act; the next act clears them).
  var LINES = [];
  var QUEUED = [];
  function clearLines(slot) {
    LINES = LINES.filter(function (l) {
      if (!slot || l.slot === slot) { if (l.el.parentNode) l.el.parentNode.removeChild(l.el); return false; }
      return true;
    });
  }

  /* Sign a plan's steps in order, each result drawn in `slot`; a charged step
   * after another waits one refill (a queued line it then replaces). */
  function run(plan, slot, opts, o) {
    o = o || {};
    clearLines(slot);
    var F = plan.facts;
    var form = (opts && opts.form) || 'res';
    var prevBlock = null, prevCharged = false;
    var lines = [];
    var i = 0;
    function next() {
      if (i >= plan.steps.length) {
        // What landed: the host re-reads its cards now (a Dossier re-draws, §5c Result).
        if (lines.length && opts && opts.onResult) { try { opts.onResult(lines.map(function (l) { return l.el; })); } catch (e) { /* the host's own business */ } }
        return Promise.resolve(lines);
      }
      var step = plan.steps[i++];
      var need = costOf(step.act);
      var at = null;
      if (i === 1 && o.at) at = o.at;
      else if (i === 1 && plan.battery && plan.battery.wait) at = (F.block || block()) + plan.battery.wait;
      else if (need && prevCharged && prevBlock != null) at = prevBlock + need;
      var go = function () {
        return signStep(step, plan).then(function (res) {
          prevBlock = res.block; prevCharged = !!need;
          var line = resultLine(res, form);
          place(slot, line, q && q.el);
          lines.push(line);
          return next();
        }, function (err) {
          return refuse(plan, step, err, slot, opts, q && q.el);
        });
      };
      var q = null;
      if (at && block() < at) {
        q = queuedLine(step, plan, at, form);
        place(slot, q, null);
        QUEUED.push(q);
        return waitFor(at, q).then(function () {
          QUEUED.splice(QUEUED.indexOf(q), 1);
          return go();
        }, function () {
          QUEUED.splice(QUEUED.indexOf(q), 1);
          if (q.el.parentNode) q.el.parentNode.removeChild(q.el);
          return lines;
        });
      }
      return go();
    }
    return next();
  }
  function place(slot, line, replace) {
    var node = line.el || line;
    var host = slot;
    if (line.form === 'fl') {
      host = null;
      for (var i = 0; i < slot.children.length; i++) if (slot.children[i].classList.contains('tk-res')) host = slot.children[i];
      if (!host) host = slot.appendChild(el('div', 'feed tk-res'));
    }
    if (replace && replace.parentNode) replace.parentNode.replaceChild(node, replace);
    else host.appendChild(node);
    if (line.slot === undefined) line.slot = slot;
    if (line.el) { line.slot = slot; if (LINES.indexOf(line) < 0 && line.result) LINES.push(line); }
    quietUntil = Date.now() + QUIET_MS;
    try { node.focus(); } catch (e) { /* not focusable */ }
  }

  function signStep(step, plan) {
    var F = plan.facts;
    var a = ACTS[step.act];
    var args = Object.assign({}, step.args);
    var player = args.player || F.owner || 'primary';
    delete args.player;
    return invoke('mcp_struct_act', { player: player, action: a.action, args: args }).then(function (text) {
      var m = /\bblock\s*#?\s*:?\s*([\d,]+)/i.exec(str(text)) || /\bheight\s*:?\s*([\d,]+)/i.exec(str(text));
      var b = m ? num(m[1].replace(/,/g, '')) : null;
      if (b) setBlock(b);
      b = b || block();
      if (costOf(step.act)) LAST[F.owner] = b;
      applyLocal(step, F);
      return { act: step.act, args: step.args, block: b, facts: F };
    });
  }
  // What landed, in the facts this window holds, until the next read.
  function applyLocal(step, F) {
    var D = byId(F.structs, step.args.defender_id || step.args.struct_id);
    if (step.act === 'activate' && D) D.online = true;
    if (step.act === 'deactivate' && D) D.online = false;
    if (step.act === 'guard' && D) D.protects = step.args.protected_id;
    if (step.act === 'clear_guard' && D) D.protects = null;
  }

  // ── Result lines (K0 parts 6, 14; B1:5) ──────────────────────────────────
  function resultWords(res) {
    var F = res.facts, s = Object.assign({ me: F.ctx.me.length ? F.ctx.me : [F.owner], owner: true }, sibs(F));
    var D = byId(F.structs, res.args.defender_id || res.args.struct_id);
    var P = res.act === 'guard' ? byId(F.structs, res.args.protected_id) : (res.act === 'clear_guard' ? F.P : null);
    var mk = function (x) { var Rf = R(); return x && Rf ? Rf.sref(x, Object.assign({ doc: doc }, s)) : el('span', 'id', x ? x.id : '—'); };
    var out = [];
    if (res.act === 'guard') out = ['Guarding ', mk(P), ' with' + NB, mk(D)];
    else if (res.act === 'clear_guard') out = ['Cleared guard' + SEP, mk(D), ' off ', mk(P)];
    else if (res.act === 'activate') out = ['Activated ', mk(D)];
    else out = ['Deactivated ', mk(D)];
    out.push(SEP + 'block ' + fmt(res.block));
    if (costOf(res.act)) out.push(SEP, el('span', 'val', 'charge ' + (F.ownerName || F.owner) + ' 0 of 5'));
    return out;
  }
  function inverseOf(res) {
    var F = res.facts;
    var a = res.args;
    if (res.act === 'guard') return { act: 'clear_guard', label: 'Undo (Clear guard)', args: { player: a.player, defender_id: a.defender_id }, about: byId(F.structs, a.protected_id) };
    if (res.act === 'clear_guard') return { act: 'guard', label: 'Undo (Guard)', args: { player: a.player, protected_id: F.P && F.P.id, defender_id: a.defender_id }, about: byId(F.structs, a.defender_id) };
    if (res.act === 'activate') return { act: 'deactivate', label: 'Undo (Deactivate)', args: { player: a.player, struct_id: a.struct_id }, about: byId(F.structs, a.struct_id) };
    return { act: 'activate', label: 'Undo (Activate)', args: { player: a.player, struct_id: a.struct_id }, about: byId(F.structs, a.struct_id) };
  }
  function resultLine(res, form) {
    var line = { result: res, form: form, dim: false };
    var F = res.facts;
    var status = el('span');
    status.setAttribute('role', 'status');
    var ok = status.appendChild(el('span', 'ok', '✓'));
    ok.setAttribute('aria-hidden', 'true');
    put(status, resultWords(res));
    var inv = line.inverse = inverseOf(res);
    inv.charge = costOf(inv.act);
    inv.owner = F.owner;
    inv.ownerName = F.ownerName;
    var b = line.button = btn('lb');
    b.setAttribute('data-inverse', inv.act);
    b.addEventListener('click', function () { if (!line.dim) undo(line); });
    var announce = line.announce = el('span', 'sr');
    announce.setAttribute('aria-live', 'polite');
    var n;
    if (form === 'fl') {
      n = el('div', 'fl sel fx');
      n.appendChild(el('span', 'tm', hhmm()));
      n.appendChild(el('span', 'ic you'));
      var w = n.appendChild(el('span', 'you'));
      w.appendChild(status);
      w.appendChild(doc.createTextNode(' '));
      w.appendChild(b);
      n.appendChild(el('span'));
    } else if (form === 'toast') {
      // K0 part 14: a result that lands while you are elsewhere in Command.
      n = el('div', 'toast you');
      status.className = 'xs you';
      n.appendChild(status);
      n.appendChild(el('span', 'btns')).appendChild(b);
    } else {
      n = el('p', 'res');
      n.appendChild(status);
      n.appendChild(doc.createTextNode(' '));
      n.appendChild(b);
    }
    n.appendChild(announce);
    n.tabIndex = -1;
    n.setAttribute('data-result', res.act);
    n.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && Date.now() < quietUntil) { e.preventDefault(); e.stopPropagation(); }
    });
    line.el = n;
    paintInverse(line, true);
    clockSubs.push(function () { if (line.el.isConnected !== false) paintInverse(line, false); });
    if (line.dim) wantTicks();
    return line;
  }
  /* A charged inverse is live while the signer's battery can pay; until then it
   * is the dim line button with its block and its wait (§2c, §5c Inverses). */
  function paintInverse(line, first) {
    var inv = line.inverse, b = line.button, res = line.result;
    var subj = res.act === 'guard' ? byId(res.facts.structs, res.args.protected_id) : inv.about;
    var actName = ACTS[res.act].title + ' ' + nameOf(subj);
    var last = LAST[inv.owner];
    var avail = inv.charge && last != null ? last + inv.charge : 0;
    var now = block();
    var dim = !!(inv.charge && avail && now < avail);
    var was = line.dim;
    line.dim = dim;
    b.textContent = '';
    if (dim) {
      b.className = 'lb na';
      b.setAttribute('aria-disabled', 'true');
      b.textContent = inv.label + SEP + 'at block ' + fmt(avail) + SEP + 'in ' + inTime(avail - now);
      b.setAttribute('aria-label', 'Undo ' + actName + ', available at block ' + fmt(avail) + ', ' + inWords(avail - now));
    } else {
      b.className = 'lb';
      b.removeAttribute('aria-disabled');
      put(b, inv.label);
      if (inv.charge) put(b, [SEP, el('span', 'val', inv.charge + ' charge')]);
      b.setAttribute('aria-label', inv.label + ', ' + actName + (inv.charge ? ', ' + inv.charge + ' charge' : ''));
      // Announced once, when it goes live.
      if (!first && was) line.announce.textContent = inv.label + ' available' + (inv.charge ? ', ' + inv.charge + ' charge' : '');
    }
  }
  function undo(line) {
    if (line.local) return line.local();   // P3-A: a local write's Undo (Ticket.local)
    var inv = line.inverse;
    var slot = line.slot;
    var form = line.form;
    return Ticket.plan(inv.act, inv.args, { kind: 'struct', id: inv.args.struct_id || inv.args.defender_id || inv.args.protected_id, where: line.result.facts.where })
      .then(function (p) {
        if (p.refusal) return null;
        return run(p, slot, { form: form }, {});
      });
  }

  function queuedLine(step, plan, at, form) {
    var q = { form: form, at: at };
    var n = el(form === 'fl' ? 'div' : 'p', form === 'fl' ? 'fl sel' : 'res hint');
    n.tabIndex = -1;
    var st = el('span');
    st.setAttribute('role', 'status');
    st.textContent = 'Queued' + SEP + 'signs at block ' + fmt(at) + SEP + 'in ' + inTime(Math.max(1, at - block()));
    var c = btn('lb', 'Cancel');
    c.setAttribute('aria-label', 'Cancel ' + ACTS[step.act].title + ', queued for block ' + fmt(at));
    c.addEventListener('click', function () { if (q.cancel) q.cancel(); });
    if (form === 'fl') {
      n.appendChild(el('span', 'tm', hhmm()));
      n.appendChild(el('span', 'ic n'));
      var w = n.appendChild(el('span', 'hint'));
      w.appendChild(st); w.appendChild(doc.createTextNode(' ')); w.appendChild(c);
      n.appendChild(el('span'));
    } else {
      n.appendChild(st); n.appendChild(doc.createTextNode(' ')); n.appendChild(c);
    }
    n.setAttribute('data-queued', step.act);
    q.el = n;
    return q;
  }

  // ── Refusal (§5c Refusal, §2c Race / Retry; B1:5c) ───────────────────────
  function parseRefusal(err) {
    var text = str(err && err.message || err);
    var m = /code\s*[=:]?\s*(\d+)/i.exec(text);
    var code = m ? num(m[1]) : (/already used this block/i.test(text) ? 2021 : (/insufficient charge/i.test(text) ? 1200 : null));
    var chain = CHAIN_CODES[code] || text.replace(/^Error:\s*/, '').replace(/\s*\(?code\s*[=:]?\s*\d+\)?\s*/i, '').trim();
    return { code: code, chain: chain, charge: code === 2021 || code === 1200, text: text };
  }
  /* r24 K7 · the one refusal grammar, for every Ticket refusal (CANON r3, r5, r6):
   *   ‹Act› not sent · ‹reason› · back at block N · in ~T     (+ Retry)
   * The chain's code and its own words sit under ⋯ only. A sentence the app
   * already wrote in this grammar is split into its act and its reason; words
   * that don't parse are the reason, as text, never dropped. */
  var NOT_SENT = / not sent(?:[\s\u00a0]·[\s\u00a0]|$)/;
  var BACK_AT = /(?:^|[\s\u00a0]·[\s\u00a0])back at block ([\d,]+)(?:[\s\u00a0]·[\s\u00a0]in ~[^·]*)?$/;
  var CODE_IN = /\s*\(?\bcode\s*[=:]?\s*\d+\)?/i;
  function splitRefusal(text) {
    text = str(text).replace(/^Error:\s*/, '').trim();
    var head = null, reason = text, m = NOT_SENT.exec(text);
    if (m && m.index > 0) { head = text.slice(0, m.index); reason = text.slice(m.index + m[0].length); }
    var backAt = null, b = BACK_AT.exec(reason);
    if (b) { backAt = num(b[1].replace(/,/g, '')); reason = reason.slice(0, b.index); }
    return { head: head, reason: reason.trim(), backAt: backAt };
  }
  function sentence(head, reason, backAt) {
    var out = [].concat(head, [' not sent']);
    var rs = reason == null ? [] : [].concat(reason);
    if (rs.some(function (x) { return x && (x.nodeType || str(x).trim()); })) out = out.concat([SEP], rs);
    if (backAt) {
      out.push(SEP, el('span', 'val', 'back at block ' + fmt(backAt)));
      // How long only from a block the app has read: never an invented time.
      if (block()) out.push(SEP, el('span', 'val', 'in ' + inTime(Math.max(1, backAt - block()))));
    }
    return out;
  }
  /* A refusal outside a struct Ticket (a chain act's sign, its preview, an
   * inverse, a room's own act): `act` names it when the words don't. */
  /* A walk that stopped part way is no "not sent": `‹Act› stopped at ‹step› ·
   * n of N signed · ‹reason›` (ticket_acts.rs walk), with Resume. */
  var STOPPED = /^(.+?) stopped(?: at ([^·]+?))?[\s\u00a0]·[\s\u00a0](\d+) of (\d+) signed(?:[\s\u00a0]·[\s\u00a0]([\s\S]*))?$/;
  function chainSentence(act, words) {
    listen();   // the clock its "back at block" reads
    if (words != null && typeof words !== 'string' && !(typeof words === 'number')) return { parts: partsOf(words), code: null, chain: '' };
    var text = str(words).replace(/^Error:\s*/, '').trim();
    var st = STOPPED.exec(text);
    if (st) {
      var sp = [st[1] + ' stopped' + (st[2] ? ' at ' + st[2] : ''), SEP, st[3] + ' of ' + st[4] + ' signed'];
      if (st[5] && st[5].trim()) sp.push(SEP, st[5].trim());
      return { parts: sp, code: null, chain: '', head: st[1] };
    }
    var pr = parseRefusal(text);
    var coded = pr.code != null && CODE_IN.test(text);
    var said = splitRefusal(coded ? text.replace(CODE_IN, '').replace(/\s+([,.;:])/g, '$1').trim() : text);
    var reason = said.reason || (pr.code != null ? pr.chain : '');
    var backAt = said.backAt || (pr.charge && block() ? block() + Math.max(1, costOf(norm(act))) : null);
    return { parts: sentence(said.head != null ? said.head : verbWord(norm(act)), reason, backAt), code: pr.code, chain: pr.code != null ? pr.chain : '', head: said.head != null ? said.head : verbWord(norm(act)) };
  }
  function refusalParts(p, r) {
    var F = p.facts, s = sibs(F);
    var subj = p.act === 'guard' ? F.P : F.D;
    var head = [ACTS[r.act || p.act].title + ' ', sref(subj, s)];
    // The app's words (a preview's refusal), else a sign error's own words (code under ⋯).
    var said = splitRefusal(r.words != null ? r.words : (r.charge ? '' : r.chain));
    if (r.full && said.head) head = refWords(said.head, F, false);   // Rust's act, in its own voice
    var reason = r.charge ? [el('span', 'val', 'charge 0 of 5')] : (said.reason ? refWords(said.reason, F, false) : null);
    return sentence(head, reason, r.charge ? r.backAt : said.backAt);
  }
  function retryPlan(p, r) {
    var q = Object.assign({}, p, { retry: true, retryWait: Math.max(1, (r.backAt || 0) - (r.at || block())), plain: false, key: 'enter' });
    q.battery = Object.assign({}, p.battery, { at: 1, wait: q.retryWait });
    q.chain = false;
    return q;
  }
  function refuse(plan, step, err, slot, opts, replace) {
    var r = parseRefusal(err);
    var at = block();
    r.at = at;
    r.act = step.act;
    r.backAt = at + Math.max(1, costOf(step.act));
    r.retry = r.charge;
    if (replace && replace.parentNode) replace.parentNode.removeChild(replace);
    var sub = { act: step.act, args: step.args, subject: plan.subject, facts: plan.facts };
    // The Ticket comes back, refused: its fixed fields as read rows, Retry filled.
    var host = (opts && opts.host) ? mount(opts.host) : slot;
    var t = { host: host, opts: Object.assign({}, opts || {}, { slot: slot }), state: 'refused', root: null, alert: null, refused: r };
    t.close = function (why) { closeTicket(t, why || 'cancel'); };
    t.press = function (how) { return pressTicket(t, how || 'click'); };
    t.plan = Object.assign({}, plan, { act: sub.act, args: sub.args, steps: [{ act: sub.act, args: sub.args }], chain: false });
    if (current) current.close('replaced');
    current = t;
    return causeLine(plan.facts).then(function (cause) {
      r.cause = cause;
      draw(t);
      holdFills(t.root);
      focusRefusal(t);
      return null;
    });
  }
  // The line that caused a race: the newest act by one of your surfaces that
  // spent this battery (mcp_feed_lines; P2-S's FeedLine draws it when present).
  function causeLine(F) {
    return read('mcp_feed_lines', { limit: 8 }).then(function (d) {
      var lines = (d && d.lines) || [];
      var who = F.ownerName || F.owner;
      var hit = lines.filter(function (l) {
        return l && /^(YOU|AGENT|ORDER)$/.test(str(l.actor)) && str(l.words).indexOf('charge ' + who) >= 0 && (!l.t_ms || Date.now() - num(l.t_ms) < 120000);
      })[0];
      if (!hit) return null;
      // The one feed line (feedline.js, P2-S) when it is here: word for word as Sitrep draws it.
      var FL = root.FeedLine;
      if (FL && typeof FL.node === 'function') { try { return FL.node(hit, { doc: doc, me: F.ctx.me.length ? F.ctx.me : [F.owner] }); } catch (e) { /* fall through to ours */ } }
      return feedLine(hit, F);
    });
  }
  function feedLine(l, F) {
    var n = el('div', 'fl');
    var t = l.t_ms ? new Date(num(l.t_ms)) : new Date();
    n.appendChild(el('span', 'tm', ('0' + t.getHours()).slice(-2) + ':' + ('0' + t.getMinutes()).slice(-2)));
    var actor = str(l.actor);
    n.appendChild(el('span', 'ic ' + (actor === 'YOU' ? 'you' : (actor === 'THEM' ? 'them' : 'n'))));
    var w = n.appendChild(el('span'));
    w.appendChild(el('span', actor === 'YOU' ? 'you' : (actor === 'AGENT' ? 'sec' : 'act'), actor === 'ORDER' && l.order ? 'ORDER ' + l.order : actor));
    w.appendChild(doc.createTextNode(' '));
    put(w, refWords(l.words, F, true));
    n.appendChild(el('span'));
    return n;
  }
  /* Words that name structs by id (Rust's preview, refusal and feed words):
   * each `[Type ]5-N` it knows is drawn by icon and type word, the id only in
   * its title (§2e). `own` says "your" / "Kestrin's". */
  function refWords(text, F, own) {
    text = str(text);
    var out = [], re = /(?:(Command Ship|[A-Z][A-Za-z.]+) )?\b(5-\d+)\b/g, at = 0, m;
    var s = Object.assign(own ? { me: F.ctx.me.length ? F.ctx.me : [F.owner], owner: true } : { owner: false }, sibs(F));
    while ((m = re.exec(text))) {
      var st = byId(F.structs, m[2]);
      if (!st || !R()) continue;
      out.push(text.slice(at, m.index));
      out.push(R().sref(st, Object.assign({ doc: doc }, s)));
      at = m.index + m[0].length;
    }
    out.push(text.slice(at));
    return out;
  }
  function refusalMore(t, body) {
    var r = t.refused, p = t.plan, F = p.facts;
    var subj = p.act === 'guard' ? F.P : F.D;
    var more = btn('door more', '⋯');
    more.setAttribute('aria-haspopup', 'menu');
    more.setAttribute('aria-expanded', 'false');
    more.setAttribute('aria-label', ACTS[r.act || p.act].title + ' ' + nameOf(subj) + ' not sent, more');
    var menu = body.appendChild(el('div', 'menu hidden'));
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', 'Refusal');
    if (r.code != null || r.chain) {
      var item = menu.appendChild(btn(null, (r.code != null ? 'Copy code ' + r.code + SEP : 'Copy ') + (r.chain || '')));
      item.setAttribute('role', 'menuitem');
      item.addEventListener('click', function () {
        try { root.navigator.clipboard.writeText(item.textContent.replace(/^Copy /, '')).catch(function () {}); } catch (e) { /* no clipboard */ }
        menu.classList.add('hidden'); more.setAttribute('aria-expanded', 'false'); more.focus();
      });
    }
    more.addEventListener('click', function () {
      var on = menu.classList.contains('hidden');
      menu.classList.toggle('hidden', !on);
      more.setAttribute('aria-expanded', on ? 'true' : 'false');
      if (on && menu.firstChild && menu.firstChild.focus) menu.firstChild.focus();
    });
    t.menuOpen = function () { return !menu.classList.contains('hidden'); };
    t.closeMenu = function () { menu.classList.add('hidden'); more.setAttribute('aria-expanded', 'false'); more.focus(); };
    return more;
  }

  // ── A row's plan, pressed in place (⌘K, Needs you) ───────────────────────
  function press(plan, how, opts) {
    opts = opts || {};
    how = how || 'click';
    if (plan) plan = Object.assign({}, plan, { act: norm(plan.act) });
    // P4-P: an act that is not a struct act goes to its opener (power.js, P4-G).
    if (plan && !ACTS[plan.act] && OPENERS[plan.act]) return Promise.resolve(OPENERS[plan.act](plan, how, opts));
    if (!plan || !ACTS[plan.act]) return Promise.resolve(null);
    if (how !== 'click' && Date.now() < quietUntil) return Promise.resolve(null);
    var key = plan.key || keyFor(plan.act);
    if (plan.args && plan.args.activate && key !== 'open') key = 'open';   // two acts: a choice is left (P2-R)
    if (key === 'open') return open(opts.host, { act: plan.act, args: plan.args, subject: plan.subject, slot: opts.slot, form: opts.form, chips: opts.chips, onClose: opts.onClose, onOpen: opts.onOpen });
    if (how === 'enter' && key !== 'enter') return Promise.resolve(null);
    if (how === 'cmd-enter' && key !== 'cmd-enter') return Promise.resolve(null);
    var before = plan.steps ? planKey(plan) : null;
    return Ticket.plan(plan.act, plan.args, plan.subject).then(function (np) {
      var changed = before ? planKey(np) !== before : !!np.chain;
      if (np.refusal || changed || np.plain) {
        // Not what the row promised: its Ticket opens on the next valid move.
        var t = { host: mount(opts.host || opts.slot), opts: { act: np.act, args: np.args, subject: np.subject, slot: opts.slot, form: opts.form, chips: opts.chips, onClose: opts.onClose, onOpen: opts.onOpen },
          state: 'open', root: null, alert: null, refused: np.refusal ? { words: np.refusal.words, code: np.refusal.code, retry: false } : null, plan: np };
        t.close = function (why) { closeTicket(t, why || 'cancel'); };
        t.press = function (h) { return pressTicket(t, h || 'click'); };
        if (!t.refused && changed) t.alert = changedFact(t, np);
        if (current) current.close('replaced');
        current = t;
        draw(t); holdFills(t.root); focusFirst(t);
        return null;
      }
      return slotOf({ slot: opts.slot, host: opts.host }).then(function (slot) { return run(np, slot, opts, {}); });
    });
  }

  // ── What state recommends (§5d "the filled act first") ───────────────────
  function recommend(subject) {
    if (!subject || (subject.kind !== 'planet' && subject.kind !== 'struct')) return Promise.resolve(null);
    var where = subject.kind === 'planet' ? subject.id : (subject.where || (subject.struct && subject.struct.locationId) || null);
    return Promise.all([context(), whereOf(subject.id, where)]).then(function (r) {
      var ctx = r[0];
      return snapshot(r[1]).then(function (snap) {
        var list = structsOf(snap);
        var cs = list.filter(function (s) { return isCommand(s) && ctx.me.indexOf(s.owner) >= 0; })[0];
        if (!cs || (subject.kind === 'struct' && subject.id !== cs.id)) return null;
        if (list.some(function (s) { return s.protects === cs.id; })) return null;
        var g = guardsFor(cs, list).filter(function (s) { return s.online !== false && !s.protects; })[0];
        if (!g) return null;
        return Ticket.plan('guard', { protected_id: cs.id, defender_id: g.id }, { kind: 'planet', id: r[1], where: r[1] }).then(function (p) {
          if (p.refusal || p.plain) return null;
          return { verb: 'guard', label: p.label, plan: p };
        });
      });
    }).catch(function () { return null; });
  }

  // ── ▲ press and hold (§5c ▲, K0 part 5) ──────────────────────────────────
  function hold(b, fn, ms) {
    if (inputMode() === 'confirm') return confirmFirst(b, fn);   // P6-S: Settings / Input
    ms = ms || 1000;
    if (!b.querySelector('.sr')) { var sr = b.appendChild(el('span', 'sr', ' Press and hold 1 second; release cancels.')); sr.setAttribute('data-hold', ''); }
    var timer = null, t0 = 0, raf = null;
    function paint() {
      if (!t0) return;
      var p = Math.min(100, Math.round((Date.now() - t0) / ms * 100));
      b.style.setProperty('--p', p + '%');
      raf = setTimeout(paint, 50);
    }
    function start(e) {
      if (t0) return;
      if (e && e.preventDefault) e.preventDefault();
      t0 = Date.now();
      b.classList.add('hold');
      paint();
      timer = setTimeout(function () { stop(); fn(); }, ms);
    }
    function stop() {
      t0 = 0;
      clearTimeout(timer); clearTimeout(raf);
      b.classList.remove('hold');
      b.style.removeProperty('--p');
    }
    b.addEventListener('pointerdown', start);
    b.addEventListener('pointerup', stop);
    b.addEventListener('pointerleave', stop);
    b.addEventListener('keydown', function (e) { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) start(e); });
    b.addEventListener('keyup', function (e) { if (e.key === ' ' || e.key === 'Enter') stop(); });
    b.addEventListener('click', function (e) { e.preventDefault(); });
    return { cancel: stop };
  }

  // ── P6-S · Settings / Input / Press-and-hold acts (DESIGN §2 "The ▲ gesture") ──
  // `Press and hold 1 s` (default) or `Press, then confirm`: the first press
  // arms the act (the button reads `‹act› · confirm`), a second press within
  // 5 s runs it; leaving the button disarms it. One setting for every ▲ act.
  var INPUT_KEY = 'structs.input.hold';
  function inputMode() {
    try { return window.localStorage.getItem(INPUT_KEY) === 'confirm' ? 'confirm' : 'hold'; } catch (e) { return 'hold'; }
  }
  function confirmFirst(b, fn) {
    var armed = null, cf = null;
    if (!b.querySelector('.sr[data-hold]')) { var sr = b.appendChild(el('span', 'sr', ' Press, then confirm.')); sr.setAttribute('data-hold', ''); }
    function disarm() {
      clearTimeout(armed); armed = null;
      b.classList.remove('hold');
      b.style.removeProperty('--p');
      if (cf && cf.parentNode) cf.parentNode.removeChild(cf);
      cf = null;
    }
    function press(e) {
      if (e && e.preventDefault) e.preventDefault();
      if (armed) { disarm(); fn(); return; }
      b.classList.add('hold');
      b.style.setProperty('--p', '100%');
      cf = b.appendChild(el('span', 'cf', ' · confirm'));
      armed = setTimeout(disarm, 5000);
    }
    b.addEventListener('click', press);
    b.addEventListener('blur', function () { if (armed) disarm(); });
    return { cancel: disarm };
  }

  /* An Esc an open Ticket takes (it closes the Ticket or its menu) is not the
   * overlay window's Esc: Ticket.escAt tells P2-R's overlay script (keyup) to
   * leave the window open. */
  if (doc) doc.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && current) Ticket.escAt = Date.now();
  }, true);

  // ⌘Z binds only to a live inverse (§5c Inverses).
  if (doc) doc.addEventListener('keydown', function (e) {
    if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey || String(e.key).toLowerCase() !== 'z') return;
    var line = LINES.filter(function (l) { return l.el.isConnected !== false; }).slice(-1)[0];
    if (!line || line.dim || current) return;
    e.preventDefault();
    undo(line);
  });

  /* ── Where a Ticket opens when the caller names no host ───────────────────
   * A surface registers itself: Ticket.hosts[from] = function (subject) →
   * {host, slot?, form?, chips?, onOpen?, onClose?}. ⌘K registers 'palette'
   * (board-terminal.js). Anything else lands in the toast stack (K0 part 14). */
  var HOSTS = {};
  function floatHost() {
    var f = doc.getElementById('tk-float');
    if (!f) {
      f = el('div', 'tk-float');
      f.id = 'tk-float';
      f.setAttribute('data-ticket-host', '');
      (doc.getElementById('command') || doc.body).appendChild(f);
    }
    return f;
  }
  function hostFor(from, subject, opts) {
    opts = opts || {};
    if (opts.host) return { host: opts.host, slot: opts.slot, form: opts.form || 'res', chips: opts.chips, onOpen: opts.onOpen, onClose: opts.onClose };
    var h = from && HOSTS[from];
    var got = null;
    if (typeof h === 'function') { try { got = h(subject, opts); } catch (e) { got = null; } }
    if (got && got.host) return got;
    var f = floatHost();
    return { host: f, slot: f, form: 'toast' };
  }
  function howOf(opts) {
    if (!opts) return 'click';
    if (opts.how) return opts.how;
    var e = opts.event;
    if (e && e.key === 'Enter') return e.metaKey || e.ctrlKey ? 'cmd-enter' : 'enter';
    return 'click';
  }
  /* A Needs-you row's plan (feedline.js StructsNeeds.press → here):
   * row = {key, subject, title, plan:{label, act, args, key, charge?}}
   * opts = {from: 'sitrep' | 'palette' | …, how?: 'enter'|'cmd-enter'|'click', event?, host?} */
  function fromNeed(row, opts) {
    if (!row || !row.plan || !(ACTS[norm(row.plan.act)] || OPENERS[norm(row.plan.act)])) return false;   // P4-P: openers too
    opts = opts || {};
    var plan = Object.assign({}, row.plan, { subject: row.plan.subject || row.subject || null });
    var h = hostFor(opts.from, plan.subject, opts);
    press(plan, howOf(opts), h);
    return true;
  }
  /* A feed line's inverse (feedline.js → here): inv = {label, act, args, charge?, until_block?}. */
  function inverseFrom(inv, line, opts) {
    if (inv && !ACTS[norm(inv.act)] && OPENERS[norm(inv.act)]) {   // P4-P: a chain act's inverse (Withdraw)
      var hh = hostFor(opts && opts.from, (line && line.subject) || null, opts || {});
      Promise.resolve(OPENERS[norm(inv.act)]({ act: norm(inv.act), args: inv.args || {}, subject: (line && line.subject) || null, key: keyFor(norm(inv.act)) }, 'click', hh)).catch(function () { return null; });
      return true;
    }
    if (!inv || !ACTS[norm(inv.act)]) return false;
    opts = opts || {};
    var subject = (line && line.subject) || null;
    var h = hostFor(opts.from, subject, opts);
    press({ act: norm(inv.act), args: inv.args || {}, subject: subject, key: keyFor(norm(inv.act)) }, 'click', h);
    return true;
  }

  /* ── P3-A · a local write's Ticket (§5c; B4:2, B4:4) ─────────────────────
   * The same shell for an act that signs nothing (Set behaviour, a knob, Delete
   * Order or Behaviour): fields, Effect, `Signs · none`, the plan on the button,
   * Cancel. Its result line ends `· Undo`; undoing draws the old value as a new
   * result whose inverse is Redo (⇧⌘Z). One fill per window and Esc as above.
   *   Ticket.local(host, spec) → Promise<handle {root, update(), press(how), close(why)}>
   *     spec.act       the verb key (StructsVerbs): its key policy ('enter' for a local write)
   *     spec.title     the H2 ('Set behaviour · ⌘1 Raiders')
   *     spec.as        {name, id}: the header's `as ‹name› · ‹id›`
   *     spec.grid      true: fields left, Effect right (.grid2), the buttons under both
   *     spec.fields(box, handle)  draws the fields; call handle.update() when one changes
   *     spec.preview() → Promise<{effect:[{label, value, warn?}], plan:parts, tail?:parts,
   *                    plain?:bool, signs?:words}>; parts are words, nodes or {val, warn?}
   *     spec.apply()   → Promise<{words:parts, about?:words, undo:fn → Promise<{words, redo}>}>
   *     spec.slot (element or fn) · spec.onOpen(h) · spec.onClose(why) · spec.onResult(el)
   *     spec.focus     a selector for the first focus (default: the checked radio, a pick)
   *   Ticket.localLine(slot, res) draws a result {words, about?, undo? | redo?} into slot. */
  function partsOf(v) {
    if (v == null) return [];
    return (Array.isArray(v) ? v : [v]).map(function (x) {
      if (x && typeof x === 'object' && !x.nodeType && x.val != null) {
        var sp = el('span', 'val' + (x.warn ? ' warn' : ''), x.val);
        if (x.unit) { if (!(root.StructsUnits && root.StructsUnits.isLadderUnit(x.unit))) sp.appendChild(doc.createTextNode(' ')); sp.appendChild(el('span', 'cur', x.unit)); }   // P4-P: a value with its unit (a ladder rung sits tight)
        return sp;
      }
      // P4-P: an id ({id}) and a link to its Dossier ({ref, kind, id}), as appliance.js draws them.
      if (x && typeof x === 'object' && !x.nodeType && x.ref != null) {
        var a = el('a', 'ref', x.ref);
        a.href = 'javascript:void(0)';
        if (x.kind && x.id && root.Command && root.Command.openDossier) a.addEventListener('click', function (e) { e.preventDefault(); root.Command.openDossier(x.kind, x.id); });
        return a;
      }
      if (x && typeof x === 'object' && !x.nodeType && x.id != null) return el('span', 'id', x.id);
      if (x && typeof x === 'object' && !x.nodeType) return str(x.label || x.words || '');
      return x;
    });
  }
  function localLine(slot, res) {
    slot = mount(slot) || slot;
    clearLines(slot);
    var line = { result: res, form: 'res', dim: false };
    var n = el('p', 'res');
    var status = n.appendChild(el('span'));
    status.setAttribute('role', 'status');
    status.appendChild(el('span', 'ok', '✓')).setAttribute('aria-hidden', 'true');
    put(status, partsOf(res.words));
    var inv = res.undo ? 'undo' : (res.redo ? 'redo' : null);
    if (inv) {
      n.appendChild(doc.createTextNode(' '));
      var b = n.appendChild(btn('lb', inv === 'undo' ? (res.undoLabel ? str(res.undoLabel) : 'Undo') : 'Redo'));   // P6-C: Ping's `Undo (Remove for everyone)`
      b.setAttribute('data-inverse', inv);
      var about = str(res.about || words(status).replace(/^✓\s*/, ''));
      b.setAttribute('aria-label', (inv === 'undo' ? 'Undo, ' : 'Redo, ') + about.charAt(0).toLowerCase() + about.slice(1));
      var busy = false;
      var go = function () {
        if (busy) return Promise.resolve(null);
        busy = true;
        return Promise.resolve(inv === 'undo' ? res.undo() : res.redo()).then(function (r) {
          busy = false;
          return r ? localLine(line.slot || slot, Object.assign({ act: res.act, about: res.about }, r)) : null;
        }, function () { busy = false; return null; });
      };
      b.addEventListener('click', function () { go(); });
      line.button = b;
      line.local = inv === 'undo' ? go : function () { return Promise.resolve(null); };
      line.redo = inv === 'redo' ? go : null;
    }
    n.tabIndex = -1;
    n.setAttribute('data-result', str(res.act || 'local'));
    n.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && Date.now() < quietUntil) { e.preventDefault(); e.stopPropagation(); }
    });
    line.el = n;
    place(slot, line, null);
    return line;
  }
  function local(host, spec) {
    spec = spec || {};
    if (current) current.close('replaced');
    var box = mount(host);
    var t = { host: box, opts: spec, state: 'open', root: null, plan: null, local: true, gen: 0 };
    t.close = function (why) { closeTicket(t, why || 'cancel'); };
    current = t;
    clearLines(box);
    var id = 'tk-h-' + (++seq);
    var sec = t.root = el('section', 'pnl you');
    sec.setAttribute('aria-labelledby', id);
    sec.setAttribute('data-ticket', str(spec.act || 'local'));
    sec.setAttribute('data-state', 'open');
    var head = sec.appendChild(el('div', 'pnl-h'));
    var h2 = head.appendChild(el('h2', 't', spec.title || ''));
    h2.id = id;
    head.appendChild(el('span', 'grow'));
    var hint = head.appendChild(el('span', 'xs hint'));
    if (spec.as) put(hint, ['as ' + str(spec.as.name || spec.as.id) + SEP, el('span', 'id', str(spec.as.id))]);
    var age = hint.appendChild(el('span'));
    var body = sec.appendChild(el('div', 'pnl-b'));
    var top = spec.grid ? body.appendChild(el('div', 'grid2')) : body;
    var fields = top.appendChild(el('div', 'col'));
    var eff = top.appendChild(el('dl', 'eff'));
    eff.id = 'tk-eff-' + seq;
    eff.setAttribute('aria-label', 'Effect');
    t.effectEl = eff;
    var refusal = body.appendChild(el('p', 'sm warn hidden'));
    refusal.tabIndex = -1;
    var bs = body.appendChild(el('div', 'btns'));
    var cancel = bs.appendChild(btn('btn'));
    put(cancel, ['Cancel ', keycaps('esc')]);
    cancel.addEventListener('click', function () { t.close('cancel'); });
    var planBtn = null;
    t.update = function () {
      var gen = ++t.gen;
      return Promise.resolve(spec.preview ? spec.preview() : {}).then(null, function () { return {}; }).then(function (pv) {
        if (t.closed || gen !== t.gen) return t;
        pv = pv || {};
        t.plan = pv;
        var at = block();
        age.textContent = (at ? SEP + 'built at block ' + fmt(at) : '') + SEP + '1 s';
        eff.textContent = '';
        (pv.effect || []).forEach(function (e) {
          if (!e || !e.label) return;
          rowEff(eff, str(e.label), [put(el('span', e.warn ? 'warn' : null), partsOf(e.value))]);
        });
        rowEff(eff, 'Signs', partsOf(pv.signs || 'none'));
        var plain = pv.plain != null ? !!pv.plain : (pv.effect || []).some(function (e) { return !!(e && (e.warn || e.trouble)); });
        var key = keyFor(spec.act || 'edit');
        t.key = plain ? 'none' : key;
        var b = btn('btn wrap lg' + (plain ? '' : ' pri'));
        var last = put(b.appendChild(el('span', 'pl')), partsOf(pv.plan));
        if (pv.tail != null) { b.appendChild(doc.createTextNode(' ')); last = put(b.appendChild(el('span', 'pl')), partsOf(pv.tail)); }
        if (!plain && key !== 'open') { last.appendChild(doc.createTextNode(' ')); last.appendChild(keycaps(key === 'cmd-enter' ? 'cmd-enter' : 'enter', { signs: true })); }
        b.setAttribute('data-plan', str(spec.act || 'local'));
        b.setAttribute('data-key', t.key);
        if (pv.na) { b.classList.add('na'); b.setAttribute('aria-disabled', 'true'); }   // P6-C: a plan with nothing chosen yet (Ping's dim `Post`)
        b.addEventListener('click', function () { t.press('click'); });
        var had = planBtn && planBtn === doc.activeElement;
        if (planBtn && planBtn.parentNode) bs.replaceChild(b, planBtn); else bs.insertBefore(b, cancel);
        planBtn = b;
        if (had) b.focus();
        holdFills(sec);
        return t;
      });
    };
    t.press = function (how) {
      how = how || 'click';
      if (t.busy || t.closed || !t.plan) return Promise.resolve(null);
      if (t.plan.na) return Promise.resolve(null);   // P6-C: aria-disabled plans do nothing
      if (how !== 'click') {
        if (t.key === 'none') return Promise.resolve(null);       // a plain plan is no Enter target
        if (how === 'enter' && t.key !== 'enter') return Promise.resolve(null);
        if (how === 'cmd-enter' && t.key !== 'cmd-enter') return Promise.resolve(null);
      }
      t.busy = true;
      return Promise.resolve().then(function () { return spec.apply(); }).then(function (res) {
        t.busy = false;
        closeTicket(t, 'result');
        var s = typeof spec.slot === 'function' ? spec.slot() : (spec.slot || host);
        return Promise.resolve(s).then(function (slot) {
          var line = localLine(slot, Object.assign({ act: spec.act }, res || {}));
          if (spec.onResult) { try { spec.onResult(line.el); } catch (e) { /* the host's own business */ } }
          return line;
        });
      }, function (err) {
        t.busy = false;
        refusal.textContent = '';
        put(refusal.appendChild(el('span')), [str(spec.title).split(SEP)[0] + ' not done' + SEP + str(err && err.message || err).replace(/^Error:\s*/, '')]).setAttribute('role', 'alert');
        refusal.classList.remove('hidden');
        sec.classList.remove('you'); sec.classList.add('warn');
        refusal.focus();
        return null;
      });
    };
    sec.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        e.preventDefault(); e.stopPropagation();
        if (t.menuOpen && t.menuOpen()) { t.closeMenu(); return; }
        t.close('cancel');
        return;
      }
      if (e.key !== 'Enter') return;
      var tg = e.target;
      if (tg && tg.getAttribute && /^menuitem/.test(tg.getAttribute('role') || '')) return;
      if (tg && tg.closest && tg.closest('.btns') && !tg.hasAttribute('data-plan')) return;
      e.preventDefault(); e.stopPropagation();
      t.press(e.metaKey || e.ctrlKey ? 'cmd-enter' : 'enter');
    });
    if (spec.fields) { try { spec.fields(fields, t); } catch (e) { /* a field the host could not draw */ } }
    box.appendChild(sec);
    if (spec.onOpen) { try { spec.onOpen(t); } catch (e) { /* the host's own business */ } }
    return t.update().then(function () {
      var f = spec.focus ? sec.querySelector(spec.focus) : null;
      if (!f) f = sec.querySelector('[role="radio"][aria-checked="true"]') || sec.querySelector('.fld .pick') || sec.querySelector('.btns > .btn');
      if (f) f.focus();
      return t;
    });
  }
  /* ── P4-P · a signed act that is not a struct act (Power, Guild, Ledger) ──
   * Infuse, Rent, Sell, Withdraw, Feed, Approve, Send (DESIGN §5c; B8, B10, B11,
   * B14). The same shell as above: fields, Effect, Signs, the plan with its key,
   * Cancel; a re-check at sign; a result line with its block and its one
   * inverse; a refusal in the act's voice with Retry. A sequence (Sell's
   * allocate → substation → provider → access) draws `Sell · 2 of 4 signed ·
   * block N` in the result slot while it signs, and a half-built one offers
   * `Resume` (the app resumes from the missing step).
   *
   *   Ticket.signAct(act, args, {onStep}) → Promise<res {block, done?, total?, …}>
   *     mcp_ticket_sign({act, args}) when the app has it; else the act's own
   *     command (SIGNERS below). P4-R's answer: {ok, result:{words, block},
   *     steps:[{msg, done}], line} or {ok:false, refusal:{words, code, resumable?},
   *     steps}; each step lands as the `ticket-progress` event {act, signed,
   *     total, block, done}. A refusal rejects with {refusal, res}.
   *   Ticket.chain(host, spec) → Promise<handle {root, update(), press(how), close(why)}>
   *     spec.act        the act ('sell', 'feed', …): its key policy (StructsVerbs)
   *     spec.key        override the key ('enter' | 'cmd-enter')
   *     spec.dz         the plan is ▲ press-and-hold (no keycap, no Enter) — Follow-up
   *     spec.title      H2 parts ('Sell', ['Feed · North Ring · ', {id:'4-7'}])
   *     spec.as         {name, id}: `as ‹name› · ‹id›`
   *     spec.grid       fields left, Effect right
   *     spec.fields(box, t)  draws the fields; call t.update() when one changes
   *     spec.args()     → the act's args now
   *     spec.preview(args) → Promise<{effect, signs, plan, tail, plain, refusal, total}>
   *                     default: mcp_ticket_preview({act, args}) with spec.plan(args, pv)
   *     spec.plan(args, pv) → plan parts (an array of phrases draws one .pl each)
   *     spec.result(res, args) → {words: parts, about?, inverse?: {label, act, args,
   *                     result(res) → {words}}, more?: [{parts, dz, press}]}
   *     spec.slot · spec.onOpen · spec.onClose · spec.onResult(lineEl, res)
   *   Ticket.run(spec, how, opts)  a plan pressed in place (an appliance's plan
   *     slot, a Needs-you row, ⌘K): re-check, then sign into opts.slot; a changed
   *     state (a refusal, a plain plan) opens the Ticket in opts.host instead
   *   Ticket.chainLine(slot, res, out)   draws a result {words, inverse?, more?}
   *   Ticket.openers[act] = fn(plan, how, opts)   Ticket.press / fromNeed route a
   *     plan whose act is not a struct act here (power.js registers infuse, rent,
   *     sell, withdraw_offer, feed; P4-G approve, send) */
  var OPENERS = {};
  /* A raid on us with no planned shot: Map ‹planet› opens its Map window. */
  OPENERS.map = function (plan) {
    var a = (plan && plan.args) || {};
    var id = str(a.planet_id || a.planetId || a.fleet_id || a.fleetId || (plan.subject && plan.subject.id));
    if (!id) return null;
    return invoke('mcp_raid_view_open', id.indexOf('9-') === 0 ? { fleetId: id } : { planetId: id }).catch(function () { return null; });
  };
  /* Response's advised shot (needs_you.rs shot_plan): one Ticket that names
   * shooter, target and charge, and signs mcp_struct_act attack as the
   * shooter's owner. The words are the row's own (Rust built them). */
  OPENERS.attack = function (plan, how, o) {
    o = o || {};
    var a = (plan && plan.args) || {};
    var c = plan && plan.charge;
    var who = str(a.player || 'primary');
    return local(o.host || o.slot, {
      act: 'attack',
      title: 'Attack',
      slot: o.slot || o.host,
      onOpen: o.onOpen,
      onClose: o.onClose,
      preview: function () {
        var eff = [{ label: 'Shot', value: str(plan.label).replace(/\s*·\s*charge\s.*$/, '') }];
        if (c) eff.push({ label: 'Charge', value: str(c.owner_name || c.owner) + ' ' + str(c.from) + ' → ' + str(c.to) });
        eff.push({ label: 'Signs as', value: who === 'primary' ? 'you' : who });
        return { effect: eff, plan: 'Attack', signs: '1 signature' };
      },
      apply: function () {
        return invoke('mcp_struct_act', { player: who, action: 'attack', args: { attacker_id: a.attacker_id, target_id: a.target_id, weapon: a.weapon || 'primary' } })
          .then(function () { return { words: ['Attacked' + SEP + str(a.target_id)] }; });
      },
    });
  };
  /* An agent's or a policy's question (needs_you.rs `agent:` rows; ui_bridge
   * prompts): the whole message, one radio per choice, the choice on the
   * button. Answering sends mcp_ui_response; Cancel leaves the question
   * waiting (it stays a row until it times out). The words are the asker's:
   * textContent only. */
  OPENERS.answer = function (plan, how, o) {
    o = o || {};
    var a = (plan && plan.args) || {};
    var choices = (Array.isArray(a.choices) ? a.choices : []).filter(function (c) { return c && c.label != null; });
    if (!choices.length) choices = [{ label: 'OK', value: 'ok' }];
    var pick = 0;
    var answered = false;
    return local(o.host || o.slot, {
      act: 'answer',
      title: str(a.title || 'Agent asks'),
      slot: o.slot || o.host,
      onOpen: o.onOpen,
      onClose: function (why) {
        // Esc / Cancel leaves the question open; only an answer clears it.
        if (o.onClose) { try { o.onClose(why); } catch (e) { /* the host's own business */ } }
      },
      fields: function (box, t) {
        if (a.message) {
          var p = box.appendChild(el('p', 'sm'));
          p.style.whiteSpace = 'pre-wrap';
          p.style.textAlign = 'left';
          p.textContent = str(a.message);
        }
        if (choices.length < 2) return;
        var f = box.appendChild(el('div', 'fld'));
        var lab = f.appendChild(el('label', null, 'Answer'));
        lab.id = 'tk-ans-' + (++seq);
        var seg = f.appendChild(el('div', 'seg sm'));
        seg.setAttribute('role', 'radiogroup');
        seg.setAttribute('aria-labelledby', lab.id);
        function paint() {
          seg.textContent = '';
          choices.forEach(function (c, i) {
            var b = seg.appendChild(btn(null, str(c.label)));
            b.setAttribute('role', 'radio');
            b.setAttribute('aria-checked', i === pick ? 'true' : 'false');
            b.tabIndex = i === pick ? 0 : -1;
            b.addEventListener('click', function () { choose(i, true); });
          });
        }
        function choose(i, focus) {
          pick = (i + choices.length) % choices.length;
          paint();
          if (focus) { var r = seg.querySelector('[aria-checked="true"]'); if (r) r.focus(); }
          t.update();
        }
        seg.addEventListener('keydown', function (e) {
          if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); choose(pick + 1, true); }
          else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); choose(pick - 1, true); }
        });
        paint();
      },
      preview: function () {
        return { effect: [{ label: 'Sends', value: 'your answer to the agent' }], plan: str(choices[pick].label), signs: 'none' };
      },
      apply: function () {
        if (answered) return Promise.resolve({ words: str(choices[pick].label) });
        var c = choices[pick];
        return invoke('mcp_ui_response', { response: { directive_id: str(a.directive_id), value: c.value == null ? null : c.value, cancelled: false } })
          .then(function () {
            answered = true;
            if (root.StructsNeeds && root.StructsNeeds.refresh) root.StructsNeeds.refresh().catch(function () { return null; });
            return { words: ['Answered' + SEP + str(a.title || 'Agent asks') + SEP + str(c.label)] };
          });
      },
    });
  };
  var SIGNERS = {
    infuse: function (a) {
      return ['mcp_infusion_infuse', { address: a.address, reactor_id: a.reactor_id || a.reactor || a.generator,
        amount_ualpha: a.amount_ualpha != null ? a.amount_ualpha : Math.round((num(a.alpha) || 0) * 1e6) }];
    },
    rent: function (a) {
      return ['mcp_energy_rent', { provider_id: a.provider_id || a.provider,
        capacity: a.capacity != null ? a.capacity : Math.round((num(a.watts) || 0) * 1000), duration: a.duration || a.duration_blocks }];
    },
    sell: function (a) {
      return ['mcp_energy_sell', { power_mw: Math.round((num(a.watts) || 0) * 1000), rate: a.rate,
        max_days: Math.max(1, (num(a.duration_blocks) || 0) * spb() / 86400), access: a.access || 'open' }];
    },
  };
  var stepSubs = [];
  var stepListening = false;
  function listenSteps() {
    if (stepListening) return;
    stepListening = true;
    var E = root.StructsEvents;
    if (!E || !E.listen) return;
    try {
      var hear = function (e) {
        var s = e && e.payload;
        if (!s) return;
        if (s.block) setBlock(s.block);
        // P4-R names the count `signed` (and `done` the end); an older shape said `done`.
        var st = { act: s.act, done: num(s.signed) != null ? num(s.signed) : num(s.done), total: num(s.total), block: num(s.block), words: s.words };
        stepSubs.slice().forEach(function (fn) { try { fn(st); } catch (x) { /* one bad sub */ } });
      };
      ['ticket-progress', 'ticket-step'].forEach(function (name) {
        var p = E.listen(name, hear);
        if (p && p.catch) p.catch(function () {});
      });
    } catch (e) { /* no bus: the end result still lands */ }
  }
  function missing(err) { return /not found|unknown command|no such command|no fixture/i.test(str((err && err.message) || err)); }
  function blockOf(res) {
    if (res && typeof res === 'object') {
      var b = num(res.block) || num(res.height) || num(res.block_height) || (res.result && num(res.result.block));
      if (b) return b;
    }
    var m = /\bblock\s*#?\s*:?\s*([\d,]+)/i.exec(str(res && (res.text || res.words) || (typeof res === 'string' ? res : '')));
    return m ? num(m[1].replace(/,/g, '')) : null;
  }
  function signAct(act, args, o) {
    o = o || {};
    listenSteps();
    var sub = function (s) { if (str(s.act) === str(act) && o.onStep) o.onStep(s); };
    stepSubs.push(sub);
    var done = function () { var i = stepSubs.indexOf(sub); if (i >= 0) stepSubs.splice(i, 1); };
    // P4-G: an act composed of the app's own commands (cluster.js Switch to me,
    // Rejoin: crew revokes and grants) signs through its signer, which returns a Promise.
    var composed = SIGNERS[act] && SIGNERS[act].compose;
    return (composed ? Promise.resolve().then(function () { return SIGNERS[act](args || {}); }) : invoke('mcp_ticket_sign', { act: act, args: args || {} })).then(null, function (err) {
      if (composed || !missing(err) || !SIGNERS[act]) throw err;
      var c = SIGNERS[act](args || {});
      return invoke(c[0], c[1]);
    }).then(function (res) {
      done();
      var r = (res && typeof res === 'object') ? Object.assign({}, res) : { text: str(res) };
      var b = blockOf(res);
      if (b) setBlock(b);
      r.block = b || block();
      r.act = act;
      r.args = args;
      if (Array.isArray(r.steps) && r.steps.length) {
        r.total = r.total != null ? r.total : r.steps.length;
        r.done = r.done != null ? r.done : r.steps.filter(function (x) { return x && x.done; }).length;
      }
      if (r.result && r.result.words) r.words = str(r.result.words);
      // P4-R answers a refusal (and a stopped sequence) as {ok:false, refusal}.
      if (r.ok === false) throw { refusal: r.refusal || { words: verbWord(act) + ' not sent' }, res: r };
      return r;
    }, function (err) { done(); throw err; });
  }

  function partsIn(host, p) {
    // An array of arrays draws one .pl per phrase (a plan's phrases; K0 part 5).
    if (Array.isArray(p) && p.length && Array.isArray(p[0])) {
      // In .segs: the kit draws the dot between phrases (`.btn.wrap>.segs`, §1 rule 5).
      var last = null, pls = [];
      var sg = host.appendChild(el('span', 'segs'));
      p.forEach(function (ph) { last = put(sg.appendChild(el('span', 'pl')), cloned(partsOf(ph))); pls.push(last); });
      // Follow-up: the label reads the drawn phrases; it never re-puts (and so moves) a node.
      if (host.tagName === 'BUTTON') host.setAttribute('aria-label', pls.map(words).join(', '));
      return last;
    }
    return put(host.appendChild(el('span', 'pl')), cloned(partsOf(p)));
  }
  // Follow-up: a caller's node is copied into the plan, never moved out of the caller.
  function cloned(parts) { return parts.map(function (x) { return x && x.nodeType ? x.cloneNode(true) : x; }); }
  function errWords(err) {
    if (err && err.refusal) return str(err.refusal.words || err.refusal.code);
    return str((err && err.message) || err).replace(/^Error:\s*/, '');
  }
  /* A refusal already in the act's voice (`Infuse not sent · …`) is kept whole; chainRefusal splits it into the one grammar (K7). */
  function refusalWords(subject, err) {
    var w = errWords(err);
    return err && err.refusal && w ? w : subject + ' not sent' + SEP + w;   // the app's refusal is already in the act's voice
  }
  function verbWord(act) { var v = V() && V().VERBS[act === 'withdraw_offer' ? 'withdraw' : act]; return v ? v.label : (act.charAt(0).toUpperCase() + act.slice(1)); }

  /* One result line for a chain act: words · block N, then its one inverse (a
   * line button), or a ⋯ that holds a ▲ inverse (§5c Result, Inverses). */
  function chainLine(slot, res, out, opts) {
    opts = opts || {};
    slot = mount(slot) || slot;
    if (!opts.keep) clearLines(slot);
    out = out || {};
    var line = { result: res, form: 'res', dim: false, chain: true };
    var n = el('p', 'res');
    var status = n.appendChild(el('span'));
    status.setAttribute('role', 'status');
    status.appendChild(el('span', 'ok', '✓')).setAttribute('aria-hidden', 'true');
    put(status, partsOf(out.words));
    if (res && res.block) { status.appendChild(doc.createTextNode(SEP)); status.appendChild(el('span', 'nw', 'block ' + fmt(res.block))); }
    var inv = out.inverse;
    if (inv) {
      n.appendChild(doc.createTextNode(' '));
      var b = n.appendChild(btn('lb', inv.label));
      b.setAttribute('data-inverse', inv.act);
      b.setAttribute('aria-label', inv.label + ', ' + words(status).replace(/^✓\s*/, ''));
      var busy = false;
      line.local = function () {
        if (busy) return Promise.resolve(null);
        busy = true;
        return signAct(inv.act, inv.args).then(function (r2) {
          busy = false;
          var o2 = r2.words ? { words: [r2.words] } : (inv.result ? inv.result(r2) : { words: [inv.label.replace(/^Undo \(|\)$/g, '')] });
          var l2 = chainLine(line.slot || slot, r2, o2);
          if (opts.onResult) { try { opts.onResult(l2.el, r2); } catch (e) { /* the host's own business */ } }
          return l2;
        }, function (err) {
          busy = false;
          chainRefusal(line.slot || slot, { act: inv.act, words: refusalWords(inv.label.replace(/^Undo \(|\)$/g, ''), err) });
          return null;
        });
      };
      b.addEventListener('click', function () { line.local(); });
      line.button = b;
    }
    if (out.more && out.more.length) {
      n.appendChild(doc.createTextNode(' '));
      var mb = n.appendChild(btn('door more', '⋯'));
      mb.setAttribute('aria-haspopup', 'menu');
      mb.setAttribute('aria-expanded', 'false');
      mb.setAttribute('aria-label', str(out.about || words(status).replace(/^✓\s*/, '').split(SEP)[0]) + ', more');
      mb.addEventListener('click', function () {
        var open = n.querySelector('.menu');
        if (open) { open.parentNode.removeChild(open); mb.setAttribute('aria-expanded', 'false'); return; }
        var m = el('div', 'menu fl-menu');
        m.setAttribute('role', 'menu');
        m.setAttribute('aria-label', mb.getAttribute('aria-label'));
        out.more.forEach(function (it) {
          if (it.sep) { m.appendChild(el('div', 'sep')).setAttribute('role', 'separator'); return; }
          var x = m.appendChild(btn(it.dz ? 'dz' : null));
          x.setAttribute('role', 'menuitem');
          put(x, partsOf(it.parts));
          var go = function () { if (m.parentNode) m.parentNode.removeChild(m); mb.setAttribute('aria-expanded', 'false'); if (it.press) it.press(); };
          if (it.dz) hold(x, go); else x.addEventListener('click', go);
        });
        n.style.position = 'relative';
        n.appendChild(m);
        mb.setAttribute('aria-expanded', 'true');
        var f = m.querySelector('[role="menuitem"]');
        if (f) f.focus();
      });
    }
    n.tabIndex = -1;
    n.setAttribute('data-result', str(res && res.act));
    n.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && Date.now() < quietUntil) { e.preventDefault(); e.stopPropagation(); }
    });
    line.el = n;
    place(slot, line, opts.replace || null);
    return line;
  }
  function chainRefusal(slot, r, retry, replace) {
    slot = mount(slot) || slot;
    var n = el('p', 'res warn');
    var a = n.appendChild(el('span', 'warn'));
    a.setAttribute('role', 'alert');
    var said = chainSentence(r.act, r.words);   // r24 K7: the one grammar
    put(a, said.parts);
    if (retry) {
      n.appendChild(doc.createTextNode(' '));
      var b = n.appendChild(btn('lb', retry.label || 'Retry'));
      b.setAttribute('data-retry', str(r.act));
      if (retry.name) b.setAttribute('aria-label', retry.name);
      b.addEventListener('click', function () { retry.press(); });
    }
    // The chain's code and its own words: under ⋯ only.
    if (said.code != null) {
      n.appendChild(doc.createTextNode(' '));
      n.appendChild(codeMore(n, str(said.head) + ' not sent', 'Copy code ' + said.code + (said.chain ? SEP + said.chain : '')));
    }
    n.tabIndex = -1;
    n.setAttribute('data-refusal', str(r.act));
    if (replace && replace.parentNode) replace.parentNode.replaceChild(n, replace);
    else { clearLines(slot); slot.appendChild(n); }
    LINES.push({ el: n, slot: slot, result: null, form: 'res', dim: false });
    try { n.focus(); } catch (e) { /* not focusable */ }
    return n;
  }
  /* A refusal line's ⋯: one menu item that copies the chain's code and words. */
  function codeMore(n, about, label) {
    var mb = btn('door more', '⋯');
    mb.setAttribute('aria-haspopup', 'menu');
    mb.setAttribute('aria-expanded', 'false');
    mb.setAttribute('aria-label', about + ', more');
    mb.addEventListener('click', function () {
      var open = n.querySelector('.menu');
      if (open) { open.parentNode.removeChild(open); mb.setAttribute('aria-expanded', 'false'); return; }
      var m = el('div', 'menu fl-menu');
      m.setAttribute('role', 'menu');
      m.setAttribute('aria-label', 'Refusal');
      var x = m.appendChild(btn(null, label));
      x.setAttribute('role', 'menuitem');
      x.addEventListener('click', function () {
        try { root.navigator.clipboard.writeText(label.replace(/^Copy /, '')).catch(function () {}); } catch (e) { /* no clipboard */ }
        if (m.parentNode) m.parentNode.removeChild(m);
        mb.setAttribute('aria-expanded', 'false');
        mb.focus();
      });
      n.style.position = 'relative';
      n.appendChild(m);
      mb.setAttribute('aria-expanded', 'true');
      x.focus();
    });
    return mb;
  }
  /* A sequence signing: `Sell · 2 of 4 signed · block N`, a polite status each step. */
  function progressLine(slot, act, total) {
    slot = mount(slot) || slot;
    clearLines(slot);
    var n = el('p', 'res');
    var s = n.appendChild(el('span'));
    s.setAttribute('role', 'status');
    n.setAttribute('data-progress', act);
    n.tabIndex = -1;
    slot.appendChild(n);
    var line = { el: n, slot: slot, result: null, form: 'res', dim: false };
    LINES.push(line);
    line.set = function (done, tot, b) {
      s.textContent = verbWord(act) + SEP + (done || 0) + ' of ' + (tot || total || '?') + ' signed' + (b ? SEP + 'block ' + fmt(b) : '');
      s.setAttribute('aria-label', verbWord(act) + ': ' + (done || 0) + ' of ' + (tot || total || '?') + ' signed.');
    };
    line.set(0, total, block() || null);
    try { n.focus(); } catch (e) { /* not focusable */ }
    return line;
  }

  /* Sign a chain act and draw what landed (shared by the Ticket and in-place presses). */
  function signChain(spec, args, pv, slot) {
    var act = spec.act;
    var total = num(pv && pv.signatures) || num(pv && pv.total) || stepsOf(pv);
    var prog = total > 1 ? progressLine(slot, act, total) : null;
    var lastStep = null;
    var again = function () { return signChain(spec, args, pv, slot); };
    // r24 risk 3: the app signs as the Signs as row named, or not at all.
    var sa = pv && pv.signs_as && str(pv.signs_as.id);
    if (sa && args && typeof args === 'object' && !Array.isArray(args) && args.expect_signer == null) args = Object.assign({}, args, { expect_signer: sa });
    return signAct(act, args, { onStep: function (s) { lastStep = s; if (prog) prog.set(s.done, s.total || total, s.block); } }).then(function (res) {
      var out = spec.result ? spec.result(res, args) : { words: [verbWord(act)] };
      // The app's words win (its feed line is the same words, §1 rule 6).
      if (res.words) {
        // spec.words names what the app could only number (a guild, a substation).
        var ww = spec.words ? spec.words(res.words, res, args) : res.words;
        out = Object.assign({}, out, { words: [ww] });
        if (/\bblock\s+[\d,]+/.test(ww)) res = Object.assign({}, res, { block: null });
      }
      var line = chainLine(slot, res, out, { replace: prog && prog.el, onResult: spec.onResult });
      if (spec.onResult) { try { spec.onResult(line.el, res); } catch (e) { /* the host's own business */ } }
      return { line: line, res: res };
    }, function (err) {
      var r = err && err.res;
      var tot = (r && num(r.total)) || (lastStep && lastStep.total) || total;
      var dn = r && r.done != null ? num(r.done) : (lastStep ? num(lastStep.done) : 0);
      var partial = tot > 1 && dn > 0 && dn < tot;
      var subject = spec.refusalSubject ? spec.refusalSubject(args) : verbWord(act);
      var words = refusalWords(subject, err);
      if (partial) {
        // Half-built: the app resumes from its missing step when pressed again (§8d 42).
        if (!/\bof \d+ signed\b/.test(words)) { var why = splitRefusal(words).reason; words = verbWord(act) + ' stopped' + SEP + dn + ' of ' + tot + ' signed' + (why ? SEP + why : ''); }
        chainRefusal(slot, { act: act, words: words }, { label: 'Resume', name: 'Resume ' + verbWord(act) + ', ' + dn + ' of ' + tot + ' signed', press: again }, prog && prog.el)
          .setAttribute('data-partial', dn + '/' + tot);
        return { partial: true, error: err };
      }
      chainRefusal(slot, { act: act, words: words }, { label: 'Retry', name: 'Retry ' + verbWord(act), press: again }, prog && prog.el);
      return { refused: true, error: err };
    });
  }
  function stepsOf(pv) {
    var n = 0;
    ((pv && pv.signs) || []).forEach(function (s) { n += num(s && s.count) || 0; });
    return n;
  }
  /* r24 A3: who signs, named once per signer (MODEL §4): `Ashfall Ops · 1-5124 ·
   * your founder account · Admit`. The words are the app's; the id is the .id span. */
  function signsAsParts(sa) {
    var id = str(sa && sa.id);
    var out = [];
    str(sa && sa.words).split(' · ').forEach(function (w, i) {
      if (!w) return;
      if (i) out.push(SEP);
      out.push(w === id ? el('span', 'id', w) : w);
    });
    return out;
  }
  function signsAsRows(dl, pv) {
    var list = pv && Array.isArray(pv.signs_as_list) && pv.signs_as_list.length ? pv.signs_as_list : (pv && pv.signs_as ? [pv.signs_as] : []);
    list.forEach(function (sa) { if (sa && sa.words) rowEff(dl, 'Signs as', signsAsParts(sa)); });
  }
  /* NoneHeld (r24 A3): the plan draws dim, and beside it who can, with Ping ▸
   * (`needs Corvane (Source allocation on 4-9) · Ping ▸`). Ping posts; it signs nothing. */
  function needsHeld(nh, planBtn) {
    var box = el('span', 'needs na');
    var who = str(nh.who_name || nh.who_can);
    var id = 'tk-needs-' + (++seq);
    var w = box.appendChild(el('span', null, str(nh.words) || ('needs ' + who)));
    w.id = id;
    if (planBtn) planBtn.setAttribute('aria-describedby', id);
    if (nh.who_can && root.StructsPing && root.StructsPing.open) {
      box.appendChild(doc.createTextNode(SEP));
      var p = box.appendChild(btn('lb'));
      put(p, ['Ping ', el('span', 'opn', '▸')]);
      p.setAttribute('aria-label', 'Ping ' + who + ' ' + str(nh.who_can) + ' about ' + str(nh.object));
      p.addEventListener('click', function () {
        root.StructsPing.open({ host: p.closest('.pnl') ? p.closest('.pnl').parentNode : null, from: 'ticket',
          subject: { kind: 'player', id: str(nh.who_can), name: who } });
      });
    }
    return box;
  }
  function signsWordsOf(pv) {
    if (!pv) return 'none';
    if (typeof pv.signs_words === 'string' && pv.signs_words) return pv.signs_words;   // P4-R's own words
    if (typeof pv.signs === 'string') return pv.signs;
    var list = pv.signs || [];
    if (!list.length) return 'none';
    var n = stepsOf(pv);
    var w = list.map(function (s) { return str(s.msg) + ' ' + (num(s.count) || 1); }).join(SEP);
    w += SEP + n + (n === 1 ? ' signature' : ' signatures');
    if (pv.blocks) w += SEP + pv.blocks + (pv.blocks === 1 ? ' block' : ' blocks');
    return w;
  }
  function chainPreview(spec, args) {
    if (spec.preview) return Promise.resolve(spec.preview(args));
    return invoke('mcp_ticket_preview', { act: spec.act, args: args }).then(function (pv) {
      pv = pv || {};
      if (pv.built_at_block || pv.block) setBlock(pv.built_at_block || pv.block);
      // P4-R's plan is {label, key}: the spec's phrases draw it, else its label.
      if (pv.plan && !Array.isArray(pv.plan) && typeof pv.plan === 'object') { pv.planLabel = pv.plan.label; pv.planKey = pv.plan.key; pv.plan = null; }
      if (pv.plan == null) pv.plan = spec.plan ? spec.plan(args, pv) : (pv.planLabel ? [str(pv.planLabel)] : null);
      return pv;
    }, function () { return { plan: spec.plan ? spec.plan(args, {}) : [verbWord(spec.act)] }; });
  }
  function chainKey(spec) { return spec.key || keyFor(spec.act === 'withdraw_offer' ? 'withdraw' : spec.act); }
  function isPlain(pv) { return pv.plain != null ? !!pv.plain : (pv.effect || []).some(function (e) { return !!(e && (e.warn || e.trouble)); }); }

  function chain(host, spec) {
    spec = spec || {};
    if (current) current.close('replaced');
    var box = mount(host);
    var t = { host: box, opts: spec, state: 'open', root: null, plan: null, chain: true, gen: 0 };
    t.close = function (why) { closeTicket(t, why || 'cancel'); };
    current = t;
    clearLines(box);
    // A frame draws one moment (§5c): the last result line leaves when a Ticket opens.
    if (spec.slot && spec.slot.nodeType) clearLines(mount(spec.slot) || spec.slot);
    var hid = 'tk-h-' + (++seq);
    var sec = t.root = el('section', 'pnl you');
    sec.setAttribute('aria-labelledby', hid);
    sec.setAttribute('data-ticket', str(spec.act));
    sec.setAttribute('data-state', 'open');
    var head = sec.appendChild(el('div', 'pnl-h'));
    var h2 = put(head.appendChild(el('h2', 't')), partsOf(spec.title || verbWord(spec.act)));
    h2.id = hid;
    head.appendChild(el('span', 'grow'));
    var hint = head.appendChild(el('span', 'xs hint'));
    if (spec.as) put(hint, ['as ' + str(spec.as.name || spec.as.id) + SEP, el('span', 'id', str(spec.as.id))]);
    var age = hint.appendChild(el('span'));
    var body = sec.appendChild(el('div', 'pnl-b'));
    var top = spec.grid ? body.appendChild(el('div', 'grid2')) : body;
    var fields = top.appendChild(el('div', 'col'));
    var eff = (spec.grid ? top.appendChild(el('div', 'col')) : top).appendChild(el('dl', 'eff'));
    eff.setAttribute('aria-label', 'Effect');
    t.effectEl = eff;
    var alert = body.appendChild(el('p', 'sm warn hidden'));
    alert.tabIndex = -1;
    var bs = body.appendChild(el('div', 'btns'));
    var cancel = bs.appendChild(btn('btn'));
    put(cancel, ['Cancel ', keycaps('esc')]);
    cancel.addEventListener('click', function () { t.close('cancel'); });
    var planBtn = null;
    var built = 0, builtAt = 0;
    t.update = function () {
      var gen = ++t.gen;
      var args = spec.args ? spec.args() : {};
      return chainPreview(spec, args).then(null, function () { return {}; }).then(function (pv) {
        if (t.closed || gen !== t.gen) return t;
        pv = pv || {};
        t.plan = pv; t.args = args;
        if (!built) { built = pv.built_at_block || block(); builtAt = Date.now(); }
        var secs = Math.max(1, Math.round((Date.now() - builtAt) / 1000) + 1);
        age.textContent = (built ? SEP + 'built at block ' + fmt(built) : '') + SEP + secs + ' s';
        eff.textContent = '';
        (spec.reads || []).forEach(function (e) { rowEff(eff, str(e.label), [put(el('span'), partsOf(e.value))]); });
        (pv.effect || []).forEach(function (e) {
          if (!e || !e.label) return;
          rowEff(eff, str(e.label), [put(el('span', e.warn ? 'val warn' : null), partsOf(e.value))]);
        });
        signsAsRows(eff, pv);
        rowEff(eff, 'Signs', partsOf(signsWordsOf(pv)));
        var held = !pv.none_held;   // r24 A3: NoneHeld draws the plan dim, never a target
        var plain = isPlain(pv) || !held;
        var key = chainKey(spec);
        var same = spec.same && spec.same(args);
        t.key = plain || same ? 'none' : key;
        // Follow-up: spec.dz draws the plan ▲ press-and-hold (§5c ▲): the act alone, no keycap, no Enter.
        var dz = !!spec.dz && !same && held;
        if (dz) t.key = 'hold';
        var b = btn('btn wrap lg' + (dz ? ' dz' : (plain || same ? '' : ' pri')) + (same || !held ? ' na' : ''));
        if (!held) b.setAttribute('aria-disabled', 'true');
        if (same) { put(b.appendChild(el('span', 'pl')), 'No change'); b.setAttribute('aria-disabled', 'true'); }
        else {
          var last = partsIn(b, pv.plan || (spec.plan ? spec.plan(args, pv) : verbWord(spec.act)));
          if (!dz && !plain && key !== 'open') { last.appendChild(doc.createTextNode(' ')); last.appendChild(keycaps(key === 'cmd-enter' ? 'cmd-enter' : 'enter', { signs: true })); }
        }
        b.setAttribute('data-plan', str(spec.act));
        b.setAttribute('data-key', t.key);
        if (dz) hold(b, function () { t.press('click'); });
        else if (held) b.addEventListener('click', function () { t.press('click'); });
        var had = planBtn && planBtn === doc.activeElement;
        if (planBtn && planBtn.parentNode) bs.replaceChild(b, planBtn); else bs.insertBefore(b, cancel);
        planBtn = b;
        if (t.needsEl && t.needsEl.parentNode) t.needsEl.parentNode.removeChild(t.needsEl);
        t.needsEl = held ? null : bs.insertBefore(needsHeld(pv.none_held, b), cancel);
        if (had) b.focus();
        if (pv.refusal) showAlert(pv.refusal.words || pv.refusal);
        else { alert.classList.add('hidden'); sec.classList.remove('warn'); sec.classList.add('you'); }
        holdFills(sec);
        return t;
      });
    };
    function showAlert(w) {
      alert.textContent = '';
      put(alert.appendChild(el('span')), chainSentence(spec.act, w).parts).setAttribute('role', 'alert');   // r24 K7
      alert.classList.remove('hidden');
      sec.classList.remove('you'); sec.classList.add('warn');
    }
    t.press = function (how) {
      how = how || 'click';
      if (t.busy || t.closed || !t.plan) return Promise.resolve(null);
      if (t.key === 'none' && how !== 'click') return Promise.resolve(null);   // a plain plan is no Enter target
      if (t.plan.none_held) return Promise.resolve(null);   // r24 A3: nobody you hold signs it
      if (spec.same && spec.same(t.args)) return Promise.resolve(null);
      if (how === 'enter' && t.key !== 'enter') return Promise.resolve(null);
      if (how === 'cmd-enter' && t.key !== 'cmd-enter') return Promise.resolve(null);
      t.busy = true;
      var args = t.args;
      // Re-check at sign: the objects are read again; a changed state stays open.
      return chainPreview(spec, args).then(function (pv) {
        if (pv && pv.refusal) { t.busy = false; t.plan = pv; showAlert(pv.refusal.words || pv.refusal); alert.focus(); return null; }
        closeTicket(t, 'result');
        var s = typeof spec.slot === 'function' ? spec.slot() : (spec.slot || host);
        return Promise.resolve(s).then(function (slot) { return signChain(spec, args, pv || t.plan, slot); });
      });
    };
    sec.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (t.menuOpen && t.menuOpen()) { t.closeMenu(); return; } t.close('cancel'); return; }
      if (e.key !== 'Enter') return;
      var tg = e.target;
      if (tg && tg.getAttribute && /^menuitem/.test(tg.getAttribute('role') || '')) return;
      if (tg && tg.closest && tg.closest('.btns') && !tg.hasAttribute('data-plan')) return;
      if (tg && tg.tagName === 'INPUT' && !(e.metaKey || e.ctrlKey)) return;
      e.preventDefault(); e.stopPropagation();
      t.press(e.metaKey || e.ctrlKey ? 'cmd-enter' : 'enter');
    });
    if (spec.fields) { try { spec.fields(fields, t); } catch (e) { /* a field the host could not draw */ } }
    box.appendChild(sec);
    if (spec.onOpen) { try { spec.onOpen(t); } catch (e) { /* the host's own business */ } }
    return t.update().then(function () {
      var f = spec.focus ? sec.querySelector(spec.focus) : null;
      if (!f) f = sec.querySelector('.fld input, .fld [role="checkbox"], .fld [role="radio"][aria-checked="true"], .fld .pick') || sec.querySelector('.btns > .btn');
      if (f) f.focus();
      return t;
    });
  }

  /* A plan pressed in place: re-check, then sign into opts.slot (B8:1 Infuse ⌘↵,
   * B10:1 Feed ⌘↵, the Needs-you rows). A refusal or a plan that became plain
   * opens the Ticket on the next valid move in opts.host. */
  function runChain(spec, how, opts) {
    opts = opts || {};
    how = how || 'click';
    if (how !== 'click' && Date.now() < quietUntil) return Promise.resolve(null);
    var key = chainKey(spec);
    if (how === 'enter' && key !== 'enter') return Promise.resolve(null);
    if (how === 'cmd-enter' && key !== 'cmd-enter') return Promise.resolve(null);
    var args = spec.args ? spec.args() : {};
    return chainPreview(spec, args).then(function (pv) {
      if (pv && (pv.refusal || isPlain(pv)) && opts.host) return chain(opts.host, Object.assign({}, spec, { slot: opts.slot || spec.slot }));
      if (current) current.close('replaced');
      return slotOf({ slot: opts.slot || spec.slot, host: opts.host }).then(function (slot) { return signChain(spec, args, pv, slot); });
    });
  }

  // ⇧⌘Z redoes the newest live line whose inverse is Redo (§5c Inverses, B5:4b).
  if (doc) doc.addEventListener('keydown', function (e) {
    if (!(e.metaKey || e.ctrlKey) || !e.shiftKey || e.altKey || String(e.key).toLowerCase() !== 'z') return;
    var line = LINES.filter(function (l) { return l.el.isConnected !== false; }).slice(-1)[0];
    if (!line || !line.redo || current) return;
    e.preventDefault();
    line.redo();
  });

  var Ticket = root.Ticket = {
    ACTS: Object.keys(ACTS),
    local: local,            // P3-A
    localLine: function (slot, res) { return localLine(slot, res).el; },   // P3-A
    hosts: HOSTS,
    fromNeed: fromNeed,
    inverse: inverseFrom,
    handles: function (act) { return !!ACTS[norm(act)] || !!OPENERS[norm(act)]; },
    // P4-P: signed acts that are not struct acts (Power, Guild, Ledger)
    openers: OPENERS,
    signers: SIGNERS,
    signAct: signAct,
    chain: chain,
    run: runChain,
    chainLine: function (slot, res, out, o) { return chainLine(slot, res, out, o).el; },
    chainRefusal: chainRefusal,
    float: floatHost,
    hostFor: hostFor,
    keyFor: keyFor,
    keycaps: keycaps,   // r24 K3: feedline.js and the rooms draw their caps here
    plan: function (act, args, subject) {
      act = norm(act);
      if (!ACTS[act]) return Promise.reject('no Ticket for ' + act);
      return facts(act, args, subject).then(buildPlan);
    },
    open: open,
    press: press,
    sign: function (plan, opts) { return press(Object.assign({}, plan, { key: plan.key === 'open' ? keyFor(plan.act) : plan.key }), 'click', opts); },
    planButton: function (p) { return planButton(p, {}); },
    resultLine: function (res, form) { return resultLine(res, form || 'res').el; },
    recommend: recommend,
    hold: hold,
    inputMode: inputMode,   // P6-S
    mount: mount,
    clock: { block: block, set: setBlock, listen: listen },
    lines: function () { return LINES.slice(); },
    escAt: 0,
    get current() { return current; },
    _reset: function () { ctxP = null; LAST = {}; LINES = []; QUEUED = []; quietUntil = 0; clk.block = 0; clk.at = 0; if (current) current.close('replaced'); },
  };
})(typeof window !== 'undefined' ? window : this);
