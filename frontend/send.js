// Send — the one Send Ticket (DESIGN §2 "Send", §5c Signs `send to 3 · 1 signature`,
// Inverses "Rent, Send, Infuse, Call off: none"; boards B14:1, 1a, 1b; P4-G).
//
// One Ticket for every transfer, the same fields wherever it opens: Ledger / Send,
// a player's or guild's verb bar (the Dossier), the Cluster's bounty (appliance and
// section), a Needs-you / Next row, ⌘K. To holds one row or several: one To draws
// B14:1 (From ▾ · To ▾ · Asset · Amount with 10 · 100 · 1,000 · All · Memo), several
// draw B14:1b (Asset · `To · n` rows, each with its amount and −, `+ To`). A spend of
// Alpha signs with ⌘↵ (no Undo returns it); its result line ends at its block.
//
// ── API ────────────────────────────────────────────────────────────────────
//   Send.open(host, opts)  → Promise<handle> (Ticket.chain's): draws the Send Ticket
//       opts.to      [{player, name?, alpha?, role?}]   one or more recipients
//       opts.from    {player, name?, guild?}            default: the acting player; a guild's
//                    treasury is {player: guild id, name, guild: guild id} (r24 C1: act
//                    'guild_send', signed by who holds its Treasury right), or
//                    {kind: 'guild', guild, name?} (Guilds & Galaxy's Send ▸): From
//                    opens on that treasury, named as the From list names it
//       opts.asset   a denom ('ualpha' default; a guild token 'uguild.0-1')
//       opts.memo    string (one recipient only)
//       opts.multi   true: draw To rows even for one recipient (`+ To` adds rows)
//       opts.compact true: ⌘K's form (B14:1a): read rows From · After · Signs, no fields
//       opts.slot, opts.onOpen, opts.onClose, opts.onResult, opts.onTo(r)   as Ticket.chain
//   Send.label(to)         → 'Send 42 α · Quell, Ilse, Pike' (a ▸ plan's words, B9:1)
//   Send.planParts(to)     → the same as nodes (the α a `.val`), for a plan button
//   Send.fromPlan(plan)    → opts from a Needs-you / feed plan {act:'send', args:{to, amount_ualpha | to:[{player, alpha}]}}
//   Send.recent()          → [{player, name}] recent recipients (local, per account)
//   Send.EXEC_ONE          the app's one-recipient Send (the fallback signer)
//   Send.stores()          → Promise<[purse]> the guild purses you can spend (mcp_alpha_stores)
//
// r24 C1: From lists every purse you can spend: your own vault, your replicants and
// each guild treasury you hold a right on (mcp_alpha_stores). A treasury nobody you
// hold can sign is in the list dim, with its reason (`needs Corvane (Treasury on
// 0-1)`). Picking one makes the act `guild_send` (args {guild, denom, to}); the
// Ticket's Signs as row is the app's own (the preview's signs_as).
//
// The Ticket is ticket.js's chain Ticket (Ticket.chain, P4-P): act 'send', args
// {from, denom, to:[{player, alpha, amount (base units)}], memo?}. It signs through
// `mcp_ticket_sign({act:'send', args})` (P4-R: one recipient a vault send, several
// ONE transaction carrying a send per row, `send to n · 1 signature`, all or
// none); an app without it signs one
// recipient through `mcp_transfer_execute`. Preview rows are computed here from
// `mcp_inventory`; `mcp_ticket_preview({act:'send', args})` adds its refusal and
// Signs when the app answers it. Registers Ticket.openers.send (a Needs-you /
// ⌘K plan: complete and ⌘↵ signs in place, else the Ticket opens).
//
// SECURITY. Names are other players' words: everything is built with
// textContent / setAttribute; nothing read reaches innerHTML.
(function () {
  'use strict';
  if (window.Send) return;

  var doc = document;
  var NB = ' ';
  var SEP = NB + '· ';
  var EXEC_ONE = 'mcp_transfer_execute';
  var RECENT_KEY = 'structs.send.recent.';

  function el(tag, cls, text) {
    var n = doc.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = String(text);
    return n;
  }
  function btn(cls, text) { var b = el('button', cls, text); b.type = 'button'; return b; }
  function put(host, parts) {
    (Array.isArray(parts) ? parts : [parts]).forEach(function (p) {
      if (p == null || p === false) return;
      host.appendChild(typeof p === 'string' || typeof p === 'number' ? doc.createTextNode(String(p)) : p);
    });
    return host;
  }
  function str(v) { return v == null ? '' : String(v); }
  function num(v) { var n = Number(v); return isFinite(n) ? n : null; }
  /* α as the boards print it: whole numbers grouped, a fraction kept to 2 places. */
  function fmtA(n) {
    var x = num(n);
    if (x == null) return str(n);
    return x.toLocaleString('en-US', { maximumFractionDigits: 2 });
  }
  function idSpan(id) { return el('span', 'id', str(id)); }
  function cur(u) { return el('span', 'cur', u); }
  function val(n, unit) { return put(el('span', 'val'), [fmtA(n) + ' ', cur(unit || 'α')]); }
  function invoke(cmd, args) {
    var T = window.__TAURI__;
    if (!T || !T.core || typeof T.core.invoke !== 'function') return Promise.reject('no bridge');
    try { return Promise.resolve(T.core.invoke(cmd, args || {})); } catch (e) { return Promise.reject(e); }
  }
  function read(cmd, args) { return invoke(cmd, args).then(function (v) { return v; }, function () { return null; }); }
  function store() { try { return window.localStorage; } catch (e) { return null; } }
  function Tk() { return window.Ticket || null; }

  // ── Who you are, what you hold ──────────────────────────────────────────
  var rosterP = null, rosterAt = 0;
  function roster() {
    if (!rosterP || Date.now() - rosterAt > 30000) {
      rosterAt = Date.now();
      rosterP = read('mcp_roster').then(function (d) { return (d && Array.isArray(d.rows)) ? d.rows : []; });
    }
    return rosterP;
  }
  function me() {
    return roster().then(function (rows) {
      var p = window.StructsRef.primary(rows) || rows[0] || null;
      return p ? { player: str(p.player_id), name: window.StructsRef.playerName(p) || str(p.player_id) } : { player: 'primary', name: 'you' };
    });
  }
  /* r24 C1: the guild purses (mcp_alpha_stores): [{guild_id, name, owner_name,
   * role, rank?, vault_ualpha|null, signs_as?|none_held?}]. None on an app
   * without the read. */
  var storesP = null, storesAt = 0;
  function stores() {
    if (!storesP || Date.now() - storesAt > 30000) {
      storesAt = Date.now();
      storesP = read('mcp_alpha_stores').then(function (d) { return (d && Array.isArray(d.guilds)) ? d.guilds : []; });
    }
    return storesP;
  }
  function treasuryName(g) { return str(g.name || g.guild_id) + ' treasury'; }
  /* A guild purse's assets: its vault's Alpha (an unread vault has none to offer). */
  function purseAssets(guild) {
    return stores().then(function (gs) {
      var g = gs.filter(function (x) { return str(x.guild_id) === str(guild); })[0];
      var base = g ? num(g.vault_ualpha) : null;
      return base == null ? [] : [{ denom: 'ualpha', label: 'Alpha', exp: 6, base: base, amount: base / 1e6, unit: 'α' }];
    });
  }
  function assetsOf(from) { return from && from.guild ? purseAssets(from.guild) : balances(from && from.player); }
  /* A denom's exponent: the registry's, when it knew the denom (it names it);
   * an unknown `u…` denom is micro-units, anything else whole units. */
  function expOf(a) {
    var known = a.display_name != null || a.base_name != null;
    if (known && num(a.exponent) != null) return num(a.exponent);
    if (a.denom === 'ualpha') return 6;
    return /^u/.test(str(a.denom)) ? 6 : (num(a.exponent) || 0);
  }
  /* Sendable assets (ore never is: §8b), each {denom, label, exp, base, amount}.
   * mcp_inventory's coin `amount` is the bank's BASE units (ualpha, not α);
   * `amount_p`, where a row has it, is base units too. Display = base / 10^exp. */
  function balances(player) {
    return read('mcp_inventory', { player: player || 'primary' }).then(function (d) {
      return ((d && d.assets) || []).filter(function (a) { return a && a.sendable !== false && a.denom !== 'ore' && !a.retained; }).map(function (a) {
        var exp = expOf(a);
        var base = num(a.amount_p) != null ? num(a.amount_p) : (num(a.amount) || 0);
        var label = a.denom === 'ualpha' ? 'Alpha' : (str(a.display_name || a.denom) + (/^uguild\./.test(a.denom) ? ' token' : ''));
        return { denom: str(a.denom), label: label, exp: exp, base: base, amount: base / Math.pow(10, exp), unit: a.denom === 'ualpha' ? 'α' : str(a.display_name || a.denom) };
      });
    });
  }

  // ── Recent recipients (local, per account) ──────────────────────────────
  function recentKey(id) { return RECENT_KEY + (id || 'primary'); }
  var recentFor = null;
  function recentList() {
    var s = store();
    if (!s) return [];
    try { var v = JSON.parse(s.getItem(recentKey(recentFor)) || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; }
  }
  function remember(rows) {
    var s = store();
    if (!s) return;
    var list = recentList();
    rows.slice().reverse().forEach(function (r) {
      list = list.filter(function (x) { return x.player !== r.player; });
      list.unshift({ player: r.player, name: r.name || r.player, kind: r.kind || 'player' });
    });
    try { s.setItem(recentKey(recentFor), JSON.stringify(list.slice(0, 8))); } catch (e) { /* full */ }
  }

  // ── Words ───────────────────────────────────────────────────────────────
  function names(to) {
    return to.map(function (r) { return str(r.name || r.player); });
  }
  function total(to) { return to.reduce(function (t, r) { return t + (num(r.alpha) || 0); }, 0); }
  function label(to) {
    to = to || [];
    if (to.length === 1) return 'Send ' + fmtA(total(to)) + ' α to ' + names(to)[0] + ' · ' + str(to[0].player);
    return 'Send ' + fmtA(total(to)) + ' α · ' + names(to).join(', ');
  }
  function planParts(to, unit) {
    to = to || [];
    if (to.length === 1) {
      return ['Send ', val(total(to), unit), ' to ' + names(to)[0] + SEP, put(el('span', 'nw'), [idSpan(to[0].player)])];
    }
    return ['Send ', val(total(to), unit), SEP + names(to).join(', ')];
  }
  function resultParts(to, unit, block) {
    var t = to.length === 1
      ? ['Sent ', val(total(to), unit), ' to ' + names(to)[0] + SEP, idSpan(to[0].player)]
      : ['Sent ', val(total(to), unit), ' to ' + names(to).join(', ')];
    if (block) t.push(SEP + 'block ' + Math.round(block).toLocaleString('en-US'));
    return t;
  }
  function blockOf(res) {
    var m = /\bblock\s*#?\s*:?\s*([\d,]+)/i.exec(typeof res === 'string' ? res : JSON.stringify(res || ''));
    var b = m ? num(m[1].replace(/,/g, '')) : null;
    if (!b && res && typeof res === 'object') b = num(res.block) || num(res.height);
    var T = Tk();
    if (b && T && T.clock) T.clock.set(b);
    return b || (T && T.clock ? T.clock.block() : null);
  }

  // ── Small parts ─────────────────────────────────────────────────────────
  function picker(labelWords, items, value, onPick, named) {
    var wrap = el('span', 'arm-pk');
    var b = wrap.appendChild(btn('pick'));
    b.setAttribute('aria-haspopup', 'menu');
    b.setAttribute('aria-expanded', 'false');
    var m = wrap.appendChild(el('div', 'menu hidden'));
    m.setAttribute('role', 'menu');
    m.setAttribute('aria-label', labelWords);
    function paint() {
      b.textContent = '';
      var cur0 = items.filter(function (i) { return i.value === value; })[0];
      if (cur0) put(b, clone(cur0.parts || [cur0.label])); else b.appendChild(doc.createTextNode(labelWords));
      b.appendChild(doc.createTextNode(' ▾'));
      b.setAttribute('aria-label', labelWords + (cur0 ? ', ' + (named ? named(cur0) : cur0.label) : '') + ', menu');
      m.textContent = '';
      items.forEach(function (i) {
        var it = m.appendChild(btn(i.value === value ? 'on' : null));
        put(it, clone(i.parts || [i.label]));
        it.setAttribute('role', 'menuitemradio');
        it.setAttribute('aria-checked', i.value === value ? 'true' : 'false');
        it.setAttribute('data-value', i.value);
        // r24 C1: a purse nobody you hold can spend stays in the list, dim, with its reason.
        if (i.dim) {
          it.classList.add('na');
          it.setAttribute('aria-disabled', 'true');
          var why = it.appendChild(el('span', 's2 hint', ' ' + i.dim));
          why.id = 'snd-why-' + (++seq);
          it.setAttribute('aria-describedby', why.id);
          return;
        }
        it.addEventListener('click', function () { show(false); value = i.value; paint(); b.focus(); onPick(i.value, i); });
      });
    }
    function show(on) {
      m.classList.toggle('hidden', !on);
      b.setAttribute('aria-expanded', on ? 'true' : 'false');
      if (on) { var s = m.querySelector('[aria-checked="true"]') || m.firstChild; if (s) s.focus(); }
    }
    b.addEventListener('click', function () { show(m.classList.contains('hidden')); });
    b.addEventListener('keydown', function (e) { if (e.key === 'ArrowDown') { e.preventDefault(); show(true); } });
    m.addEventListener('keydown', function (e) {
      var list = [].slice.call(m.querySelectorAll('[role=menuitemradio]'));
      var i = list.indexOf(e.target);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault(); e.stopPropagation();
        var j = (i + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length;
        if (list[j]) list[j].focus();
      } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); show(false); b.focus(); }
    });
    paint();
    wrap.button = b;
    wrap.set = function (v, list) { if (list) items = list; value = v; paint(); };
    return wrap;
  }
  function clone(parts) { return parts.map(function (p) { return p && p.nodeType ? p.cloneNode(true) : p; }); }
  /* A `.seg` radiogroup with roving focus (←→), as the kit draws it. */
  function seg(labelId, items, value, onPick, cls) {
    var g = el('div', 'seg' + (cls ? ' ' + cls : ''));
    g.setAttribute('role', 'radiogroup');
    if (labelId) g.setAttribute('aria-labelledby', labelId);
    function paint() {
      g.textContent = '';
      items.forEach(function (i) {
        var on = i.value === value;
        var b = g.appendChild(btn(on ? 'on' : null, i.label));
        b.setAttribute('role', 'radio');
        b.setAttribute('aria-checked', on ? 'true' : 'false');
        b.setAttribute('data-value', i.value);
        b.tabIndex = on || (value == null && i === items[0]) ? 0 : -1;
        b.addEventListener('click', function () { value = i.value; paint(); g.querySelector('[aria-checked="true"]').focus(); onPick(i.value); });
      });
    }
    g.addEventListener('keydown', function (e) {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      e.preventDefault();
      var list = [].slice.call(g.querySelectorAll('[role=radio]'));
      var i = list.indexOf(e.target);
      var j = (i + (e.key === 'ArrowRight' ? 1 : -1) + list.length) % list.length;
      if (list[j]) list[j].click();
    });
    paint();
    g.set = function (v) { value = v; paint(); };
    return g;
  }

  var seq = 0;
  /* Parse an amount a player typed: `40`, `40 α`, `1,000`. */
  function parseAmt(v) {
    var s = str(v).replace(/[α,\s]/g, '').replace(/[^\d.]/g, '');
    var n = num(s);
    return s === '' || n == null ? null : n;
  }

  // ── To: one lookup for any recipient ────────────────────────────────────
  // Type a player's name or id, a guild's name, tag or id, or any structs1…
  // address (a player's signing address, a player's or guild's vault, or an
  // outside account). `mcp_send_lookup` says what it is; a pick shows a card
  // of what was found, and Send pays the hit's `to` (the owner id for a player
  // or guild, the address otherwise). The preview re-resolves it on chain.
  function shortAddr(a) { a = str(a); return a.length > 22 ? a.slice(0, 12) + '…' + a.slice(-6) : a; }
  function hitName(h) {
    if (!h) return '';
    if (h.kind === 'address') return shortAddr(h.address || h.to);
    return str(h.name || h.id || h.to);
  }
  /* A hit's one line: `‹name› · ‹id›`, or the address alone. */
  function hitParts(h) {
    if (h.kind === 'address') return [idSpan(shortAddr(h.address || h.to))];
    var n = str(h.name), id = str(h.id || h.to);
    return n && n !== id ? [n + SEP, idSpan(id)] : [idSpan(id)];
  }
  var KIND_WORD = { player: 'Player', guild: 'Guild', address: 'Address' };
  /* The found card's second line: what it is, where it was found, where it is paid. */
  function hitFacts(h) {
    var out = [KIND_WORD[h.kind] || 'Address'];
    if (h.kind === 'player' && (h.guild_name || h.guild_id)) out.push(str(h.guild_name || h.guild_id));
    if (h.kind === 'guild' && h.tag) out.push('[' + str(h.tag) + ']');
    if (h.via === 'vault') out.push('found by its vault');
    else if (h.via === 'address') out.push('found by its address');
    if (h.kind === 'address') out.push('not a player or guild');
    else if (h.vault && h.via !== 'vault') out.push('vault ' + shortAddr(h.vault));   // found BY the vault: it is what was typed
    // Each fact keeps together (an address never splits); lines break between facts.
    return out.map(function (f) { return f.replace(/ /g, NB); }).join(SEP);
  }
  function hitRow(h, tag) {
    var row = el(tag || 'div', 'row');
    if (h.kind === 'player') {
      var f = row.appendChild(el('span', 'pfp'));
      if (window.StructsPfp) window.StructsPfp.fillPortrait(f, h.pfp ? (typeof h.pfp === 'string' ? h.pfp : JSON.stringify(h.pfp)) : null);
      f.setAttribute('aria-hidden', 'true');
    }
    var who = row.appendChild(el('span', 'who'));
    put(who.appendChild(el('span', 't')), hitParts(h));
    who.appendChild(el('span', 's2', hitFacts(h)));
    return row;
  }
  /* lookupField({id, label, value, onPick(hit|null)}) → node with .set(hit) and .focus(). */
  function lookupField(o) {
    var wrap = el('div', 'snd-look');
    var pk = wrap.appendChild(el('span', 'arm-pk snd-pk'));
    var inp = pk.appendChild(el('input', 'inp snd-find'));
    inp.type = 'text';
    inp.id = o.id;
    inp.autocomplete = 'off';
    inp.spellcheck = false;
    inp.placeholder = 'name, id or structs1… address';
    inp.setAttribute('role', 'combobox');
    inp.setAttribute('aria-autocomplete', 'list');
    inp.setAttribute('aria-expanded', 'false');
    var m = pk.appendChild(el('div', 'menu hidden'));
    m.setAttribute('role', 'listbox');
    m.id = o.id + '-list';
    inp.setAttribute('aria-controls', m.id);
    var found = wrap.appendChild(el('div', 'snd-found'));
    found.setAttribute('aria-live', 'polite');
    var hits = [], cur = -1, picked = null, timer = null, seqL = 0;

    function show(on) {
      m.classList.toggle('hidden', !on);
      inp.setAttribute('aria-expanded', on ? 'true' : 'false');
      if (!on) { cur = -1; inp.removeAttribute('aria-activedescendant'); }
    }
    function mark(i) {
      var items = [].slice.call(m.children).filter(function (x) { return x.getAttribute('role') === 'option'; });
      cur = items.length ? (i + items.length) % items.length : -1;
      items.forEach(function (x, j) { x.classList.toggle('on', j === cur); x.setAttribute('aria-selected', j === cur ? 'true' : 'false'); });
      if (cur >= 0) inp.setAttribute('aria-activedescendant', items[cur].id);
    }
    function list(rows, note) {
      hits = rows;
      m.textContent = '';
      rows.forEach(function (h, i) {
        var b = m.appendChild(btn(null));
        b.id = o.id + '-opt-' + i;
        b.tabIndex = -1;
        b.setAttribute('role', 'option');
        b.setAttribute('aria-selected', 'false');
        put(b, hitParts(h));
        b.appendChild(el('span', 'r', h.recent ? 'Recent' : (KIND_WORD[h.kind] || 'Address')));
        b.addEventListener('mousedown', function (e) { e.preventDefault(); });   // keep focus in the field
        b.addEventListener('click', function () { take(h); });
      });
      if (note) { var w = m.appendChild(el('div', 'snd-none xs hint', note)); w.setAttribute('role', 'status'); }
      show(rows.length > 0 || !!note);
    }
    function draw() {
      found.textContent = '';
      if (picked) found.appendChild(hitRow(picked));
    }
    function take(h, keepText) {
      picked = h;
      show(false);
      if (!keepText) inp.value = h.kind === 'address' ? str(h.address || h.to) : hitName(h);
      draw();
      // A recent or a hand-off names only an id: ask once for the card's facts.
      if (h.recent || h.partial) {
        var mine = ++seqL;
        read('mcp_send_lookup', { query: h.to }).then(function (d) {
          var full = d && d.hits && d.hits[0];
          if (mine !== seqL || picked !== h || !full) return;
          picked = full;
          draw();
        });
      }
      o.onPick(h);
    }
    function recents() {
      return recentList().map(function (r) { var k = r.kind || 'player'; return { kind: k, id: k === 'address' ? null : r.player, address: k === 'address' ? r.player : null, name: r.name, to: r.player, recent: true }; });
    }
    function run() {
      var q = inp.value.trim();
      var mine = ++seqL;
      if (!q) { list(recents()); return; }
      read('mcp_send_lookup', { query: q }).then(function (d) {
        if (mine !== seqL) return;
        var rows = (d && d.hits) || [];
        // An id or an address is not a search: one exact answer is the pick.
        if (rows.length === 1 && rows[0].via !== 'name') { take(rows[0], true); return; }
        list(rows, rows.length ? null : str((d && d.why) || 'nothing found'));
      });
    }
    inp.addEventListener('input', function () {
      if (picked) { picked = null; draw(); o.onPick(null); }
      clearTimeout(timer);
      timer = setTimeout(run, 200);
    });
    inp.addEventListener('focus', function () { if (!picked && !inp.value.trim()) list(recents()); });
    inp.addEventListener('blur', function () { setTimeout(function () { show(false); }, 120); });
    inp.addEventListener('keydown', function (e) {
      var open1 = !m.classList.contains('hidden');
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault(); e.stopPropagation();
        if (!open1) { run(); return; }
        mark(cur + (e.key === 'ArrowDown' ? 1 : -1));
      } else if (e.key === 'Enter' && !(e.metaKey || e.ctrlKey)) {
        e.preventDefault(); e.stopPropagation();
        if (open1 && cur >= 0 && hits[cur]) take(hits[cur]);
        else if (open1 && hits.length === 1) take(hits[0]);
        else { clearTimeout(timer); run(); }
      } else if (e.key === 'Escape' && open1) {
        e.preventDefault(); e.stopPropagation(); show(false);
      }
    });
    wrap.set = function (h) {
      if (!h) { picked = null; inp.value = ''; draw(); return; }
      take(Object.assign({ partial: true }, h));
    };
    wrap.focus = function () { inp.focus(); };
    wrap.input = inp;
    if (o.value) wrap.set(o.value);
    return wrap;
  }
  /* A Send row from a lookup hit. */
  function toRow(h, alpha) {
    return { player: str(h.to), name: hitName(h), kind: h.kind || 'player', alpha: alpha, role: null };
  }

  // ── The Ticket ──────────────────────────────────────────────────────────
  /* opts.from, read: a player's vault, or a guild's treasury by either shape
   * ({player: gid, guild: gid} or {kind: 'guild', guild: gid}). */
  function fromOf(f) {
    if (!f) return null;
    var g = f.guild || (str(f.kind) === 'guild' ? (f.id || f.player) : null);
    if (g) return { player: str(g), name: str(f.name || g), guild: str(g) };
    return { player: str(f.player), name: str(f.name || f.player), guild: null };
  }
  function open(host, opts) {
    opts = Object.assign({}, opts || {});
    var T = Tk();
    if (!T || !T.chain) return Promise.reject('no Ticket');
    var S = {
      to: (opts.to || []).filter(function (r) { return r && r.player; }).map(function (r) {
        return { player: str(r.player), name: str(r.name || r.player), kind: r.kind ? str(r.kind) : 'player', alpha: num(r.alpha), role: r.role ? str(r.role) : null };
      }),
      from: fromOf(opts.from),
      asset: str(opts.asset || 'ualpha'),
      memo: str(opts.memo || ''),
      assets: [], ids: [], purses: [],
      multi: !!opts.multi || (opts.to || []).length > 1,
    };
    var n = ++seq;
    var ready = Promise.all([S.from ? Promise.resolve(S.from) : me(), roster(), stores()]).then(function (r) {
      S.from = S.from || r[0];
      S.ids = r[1];
      S.purses = r[2] || [];
      // A treasury From reads as the From list names it (`Ashfall treasury`).
      var pu = S.from.guild ? S.purses.filter(function (g) { return str(g.guild_id) === S.from.guild; })[0] : null;
      if (pu) S.from.name = treasuryName(pu);
      recentFor = (window.StructsRef.primary(S.ids) || {}).player_id || S.from.player;
      return assetsOf(S.from).then(function (a) { S.assets = a; });
    });
    return ready.then(function () { return T.chain(host, specOf(S, opts, n)); }).then(function (h) {
      if (h && h.root) h.root.setAttribute('data-send', S.multi ? 'many' : 'one');
      if (h) h.send = S;
      return h;
    });
  }
  /* The chain spec (ticket.js Ticket.chain, P4-P) of one Send. */
  function specOf(S, opts, n) {
    function asset() { return S.assets.filter(function (a) { return a.denom === S.asset; })[0] || null; }
    function unitWord() { var a = asset(); return a ? a.unit : 'α'; }
    function valid() {
      if (!S.to.length) return false;
      if (S.to.some(function (r) { return !r.player || !(num(r.alpha) > 0); })) return false;
      var a = asset();
      return !a || total(S.to) <= a.amount + 1e-9;
    }

    function fieldsSingle(box, h) {
      var row = box.appendChild(el('div', 'grid2'));
      var f1 = row.appendChild(el('div', 'fld'));
      f1.appendChild(el('label', null, 'From'));
      // One primary: a second (stale) primary row is not an identity to send from.
      var prim = window.StructsRef.primary(S.ids);
      var idents = S.ids.filter(function (x) { return x && x.player_id && (x.role !== 'primary' || x === prim); }).slice(0, 13).map(function (x) {
        var nm = window.StructsRef.playerName(x) || str(x.player_id);
        return { value: str(x.player_id), label: nm + ' · ' + str(x.player_id), parts: [nm + SEP, idSpan(x.player_id)], name: nm };
      });
      // r24 C1: then every guild treasury you hold a right on (dim with its reason when nobody you hold can sign).
      (S.purses || []).forEach(function (g) {
        var nm = treasuryName(g), gid = str(g.guild_id);
        idents.push({ value: 'guild:' + gid, label: nm + ' · ' + gid, parts: [nm + SEP, idSpan(gid)], name: nm, guild: gid,
          dim: g.none_held ? str(g.none_held.words || 'nobody you hold can send from it') : null });
      });
      var fromKey = S.from.guild ? 'guild:' + S.from.guild : S.from.player;
      if (!idents.some(function (i) { return i.value === fromKey; })) idents.unshift({ value: fromKey, label: S.from.name, parts: [S.from.name + SEP, idSpan(S.from.player)], name: S.from.name, guild: S.from.guild });
      f1.appendChild(picker('From', idents, fromKey, function (v, it) {
        S.from = it.guild ? { player: it.guild, name: it.name, guild: it.guild } : { player: v, name: it.name };
        assetsOf(S.from).then(function (a) { S.assets = a; if (!asset() && a[0]) S.asset = a[0].denom; h.update(); });
      }, function (it) { return it.label.replace(' · ', ' '); }));
      var f2 = row.appendChild(el('div', 'fld'));
      var tid = 'snd-to-' + n;
      f2.appendChild(el('label', null, 'To')).setAttribute('for', tid);
      var first = S.to[0] && S.to[0].player ? { kind: S.to[0].kind || 'player', id: S.to[0].player, name: S.to[0].name, to: S.to[0].player } : null;
      var look = f2.appendChild(lookupField({ id: tid, value: first, onPick: function (hit) {
        var a0 = S.to[0] ? S.to[0].alpha : null;
        S.to = hit ? [toRow(hit, a0)] : (a0 != null ? [{ player: '', name: '', alpha: a0 }] : []);
        if (hit && opts.onTo) opts.onTo(S.to[0]);
        h.update();
      } }));
      // Another surface picks the To (Ledger / Send's Recent card).
      h.setTo = function (r) {
        look.set({ kind: r.kind || 'player', id: str(r.player), name: str(r.name || r.player), to: str(r.player) });
      };
      assetField(box, h);
      var f3 = box.appendChild(el('div', 'fld'));
      var lid = 'snd-amt-' + n;
      f3.appendChild(el('label', null, 'Amount')).id = lid;
      var rx = f3.appendChild(el('div', 'rowx'));
      var inp = rx.appendChild(el('input', 'inp snd-amt'));
      inp.type = 'text';
      inp.size = 10;
      inp.setAttribute('inputmode', 'decimal');
      inp.setAttribute('aria-labelledby', lid);
      inp.value = S.to[0] && S.to[0].alpha ? fmtA(S.to[0].alpha) + ' ' + unitWord() : '';
      var quick = seg(lid, [{ value: '10', label: '10' }, { value: '100', label: '100' }, { value: '1000', label: '1,000' }, { value: 'all', label: 'All' }], null, function (v) {
        var a = asset();
        var amt = v === 'all' ? (a ? a.amount : 0) : Number(v);
        if (!S.to[0]) S.to = [{ player: '', name: '', alpha: amt }]; else S.to[0].alpha = amt;
        inp.value = fmtA(amt) + ' ' + unitWord();
        h.update();
      });
      rx.appendChild(quick);
      inp.addEventListener('input', function () {
        var v = parseAmt(inp.value);
        if (!S.to[0]) S.to = [{ player: '', name: '', alpha: v }]; else S.to[0].alpha = v;
        quick.set(null);
        h.update();
      });
      var f4 = box.appendChild(el('div', 'fld'));
      var mid = 'snd-memo-' + n;
      var ml = f4.appendChild(el('label', null, 'Memo'));
      ml.setAttribute('for', mid);
      var memo = f4.appendChild(el('input', 'inp'));
      memo.type = 'text';
      memo.id = mid;
      memo.value = S.memo;
      memo.addEventListener('input', function () { S.memo = memo.value; h.update(); });
    }
    function assetField(box, h) {
      if (S.assets.length < 2) return;
      var f = box.appendChild(el('div', 'fld'));
      var aid = 'snd-asset-' + n;
      f.appendChild(el('label', null, 'Asset')).id = aid;
      f.appendChild(seg(aid, S.assets.map(function (a) { return { value: a.denom, label: a.label }; }), S.asset, function (v) { S.asset = v; h.update(); }, S.multi ? 'sm' : null));
    }
    function fieldsMulti(box, h) {
      assetField(box, h);
      var f = box.appendChild(el('div', 'fld'));
      var lab = f.appendChild(el('label'));
      var list = f.appendChild(el('div'));
      list.setAttribute('role', 'group');
      var gid = 'snd-to-' + n;
      lab.id = gid;
      list.setAttribute('aria-labelledby', gid);
      function paintLabel() { lab.textContent = 'To' + SEP + S.to.length; }
      function rowFor(r) {
        var d = el('div', 'row');
        d.setAttribute('data-to', r.player);
        var who = d.appendChild(el('span', 'who'));
        var rk = r.kind || 'player';
        var a = who.appendChild(el(rk === 'address' ? 'span' : 'a', 't' + (rk === 'address' ? '' : ' ref')));
        put(a, rk === 'address' ? [idSpan(shortAddr(r.player))] : (r.name && r.name !== r.player ? [r.name + SEP, idSpan(r.player)] : [idSpan(r.player)]));
        if (rk !== 'address') {
          a.href = 'javascript:void(0)';
          a.addEventListener('click', function (e) { e.preventDefault(); var C = window.Command; if (C && C.openDossier) C.openDossier(rk, r.player); });
        }
        if (r.role) who.appendChild(el('span', 's2', r.role));
        var chips = d.appendChild(el('span', 'chips'));
        var iid = 'snd-' + n + '-' + r.player.replace(/[^0-9A-Za-z-]/g, '');
        var sr = chips.appendChild(el('label', 'sr', r.name + ', amount in ' + (S.asset === 'ualpha' ? 'alpha' : unitWord())));
        sr.setAttribute('for', iid);
        var inp = chips.appendChild(el('input', 'inp snd-to'));
        inp.type = 'text';
        inp.size = 5;
        inp.id = iid;
        inp.setAttribute('inputmode', 'decimal');
        inp.value = r.alpha != null ? fmtA(r.alpha) : '';
        inp.addEventListener('input', function () { r.alpha = parseAmt(inp.value); h.update(); });
        chips.appendChild(el('span', 'xs hint', unitWord()));
        var rm = chips.appendChild(btn('lb op', '−'));
        rm.setAttribute('aria-label', 'Remove ' + r.name);
        rm.addEventListener('click', function () {
          var i = S.to.indexOf(r);
          if (i >= 0) S.to.splice(i, 1);
          var next = d.nextSibling && d.nextSibling.querySelector ? d.nextSibling.querySelector('input') : null;
          list.removeChild(d);
          paintLabel();
          h.update();
          (next || add).focus();
        });
        return d;
      }
      S.to.forEach(function (r) { list.appendChild(rowFor(r)); });
      var bs = f.appendChild(el('div', 'btns'));
      var add = bs.appendChild(btn('lb', '+ To'));
      add.addEventListener('click', function () {
        // A new To: the same lookup as one To (a name, an id or an address).
        var d = el('div', 'row snd-new');
        var lid2 = 'snd-new-' + n + '-' + S.to.length;
        var l2 = d.appendChild(el('label', 'sr', 'To'));
        l2.setAttribute('for', lid2);
        var look = d.appendChild(lookupField({ id: lid2, onPick: function (hit) {
          if (!hit || S.to.some(function (x) { return x.player === str(hit.to); })) return;
          var r = toRow(hit, null);
          S.to.push(r);
          var row = rowFor(r);
          list.replaceChild(row, d);
          paintLabel();
          h.update();
          row.querySelector('input').focus();
        } }));
        list.appendChild(d);
        look.focus();
        look.input.addEventListener('keydown', function (e) {
          if (e.key === 'Escape' && look.querySelector('.menu.hidden')) { e.preventDefault(); e.stopPropagation(); if (d.parentNode) list.removeChild(d); add.focus(); }
        });
      });
      paintLabel();
    }

    function localRows() {
      var a = asset();
      var unit = unitWord();
      var have = a ? a.amount : null;
      var tot = total(S.to);
      var rows = [];
      if (opts.compact) rows.push({ label: 'From', value: [S.from.name + SEP, idSpan(S.from.player), SEP + (a ? a.label : 'Alpha')] });
      // r24 C1: a treasury's own balance moves (I1:7): `Orbital Hydro treasury 2,400 → 2,360 α`, then each recipient's gain.
      if (S.from.guild) {
        if (have != null) rows.push({ label: S.from.name, value: [put(el('span', 'val'), [fmtA(have) + NB + '→' + NB + fmtA(have - tot) + ' ', cur(unit)])], warn: tot > have + 1e-9 });
        S.to.filter(function (r) { return r.player && num(r.alpha) > 0; }).forEach(function (r) { rows.push({ label: str(r.name || r.player) + SEP + str(r.player), value: [put(el('span', 'val'), ['+' + fmtA(r.alpha) + ' ', cur(unit)])] }); });
        return rows;
      }
      if (S.multi) rows.push({ label: 'Total', value: [val(tot, unit)] });
      else if (!opts.compact && have != null) rows.push({ label: 'Available', value: [val(have, unit)] });
      if (have != null && tot > 0) rows.push({ label: 'After', value: [val(have - tot, unit)], warn: tot > have + 1e-9 });
      return rows;
    }
    function args() {
      var a = asset();
      var exp = a ? a.exp : 6;
      var out = { from: S.from.player, denom: S.asset, to: S.to.map(function (r) {
        var x = num(r.alpha) || 0;
        return { player: r.player, alpha: x, amount: Math.round(x * Math.pow(10, exp)) };
      }) };
      if (!S.multi && S.memo) out.memo = S.memo;
      if (S.from.guild) { out.guild = S.from.guild; delete out.from; }
      return out;
    }
    /* Nothing to send yet (no To, an amount still empty): the plan reads No change (§5c Opens on). */
    function empty() { return !S.to.length || S.to.some(function (r) { return !r.player || !(num(r.alpha) > 0); }); }
    function preview(a) {
      var ok = valid();
      var pv = {
        effect: localRows(),
        signs: S.to.length > 1 ? 'send to ' + S.to.length + SEP + '1 signature' : 'send 1' + SEP + '1 signature',
        plan: planParts(S.to, unitWord()).concat(S.from.guild ? [' from ' + S.from.name] : []),
      };
      if (!ok && !empty()) {
        // Short of what it spends: the refusal in the act's voice (P4-R's words).
        var have = asset();
        pv.refusal = { words: 'Send not sent' + SEP + fmtA(total(S.to)) + ' ' + unitWord() + ' of ' + fmtA(have ? have.amount : 0) + ' ' + unitWord() + ' held', code: 'balance' };
      }
      if (!S.to.length || S.to.some(function (r) { return !r.player; })) return Promise.resolve(pv);
      // The app's preview: the block the Ticket is built at, and (once it is a real
      // Send) its refusal and its Signs.
      return read('mcp_ticket_preview', { act: actOf(), args: a }).then(function (p) {
        if (p && (p.built_at_block || p.block)) pv.built_at_block = p.built_at_block || p.block;
        // r24 A3: who signs is the app's (Signs as), for every purse.
        ['signs_as', 'signs_as_list', 'none_held', 'signers'].forEach(function (k) { if (p && p[k]) pv[k] = p[k]; });
        if (!ok) return pv;
        if (p && p.refusal) pv.refusal = p.refusal;
        if (p && Array.isArray(p.signs) && p.signs.length) pv.signs = p.signs;
        // Several To rows are ONE transaction: the app's own words (`send to 3 ·
        // 1 signature`) and its count, which the progress line reads.
        if (p && typeof p.signs_words === 'string' && p.signs_words) pv.signs_words = p.signs_words;
        if (p && num(p.signatures) > 0) pv.signatures = num(p.signatures);
        return pv;
      });
    }
    /* r24 C1: a treasury signs as `guild_send` (read at sign time, so a From change counts). */
    function actOf() { return S.from && S.from.guild ? 'guild_send' : 'send'; }
    return {
      get act() { return actOf(); },
      key: 'cmd-enter',   // a spend: no Undo returns it (guild_send is not a verb of its own)
      title: 'Send',
      get as() { return S.from && !S.from.guild ? { name: S.from.name, id: S.from.player } : null; },
      slot: opts.slot,
      onOpen: opts.onOpen,
      onClose: opts.onClose,
      onResult: opts.onResult,
      focus: S.multi ? 'input.snd-to' : (opts.compact ? null : '.fld .pick'),
      fields: function (box, h) {
        h.send = S;
        if (opts.compact) return;
        if (S.multi) fieldsMulti(box, h); else fieldsSingle(box, h);
      },
      args: args,
      preview: preview,
      same: function () { return empty(); },
      refusalSubject: function () { return label(S.to); },
      result: function (res) {
        var to = S.to.slice();
        remember(to);
        return { words: resultParts(to, unitWord()).concat(S.from.guild ? [' from ' + S.from.name] : []), about: label(to) };
      },
      _state: S,
    };
  }
  /* A plan pressed in place (⌘K `send orrin 40` ⌘↵, a Needs-you row): one with
   * every amount known signs here; one with a choice left opens the Ticket. */
  function opener(plan, how, o) {
    o = o || {};
    var x = fromPlan(plan);
    var complete = x.to.length && x.to.every(function (r) { return r.player && num(r.alpha) > 0; });
    var T = Tk();
    if (complete && how === 'cmd-enter' && plan.key === 'cmd-enter' && T && T.run) {
      var S = { to: x.to.map(function (r) { return { player: r.player, name: str(r.name || r.player), alpha: num(r.alpha) }; }), from: null, asset: 'ualpha', memo: '', assets: [], ids: [], multi: x.to.length > 1 };
      return Promise.all([me(), roster()]).then(function (r) {
        S.from = r[0]; S.ids = r[1];
        return balances(S.from.player).then(function (a) { S.assets = a; return T.run(specOf(S, {}, ++seq), how, { host: o.host, slot: o.slot }); });
      });
    }
    return open(o.host, Object.assign(x, { slot: o.slot, onOpen: o.onOpen, onClose: o.onClose }));
  }
  (function register() {
    var T = Tk();
    if (!T) return;
    if (T.openers && !T.openers.send) T.openers.send = opener;
    // Without mcp_ticket_sign (an app before P4-R), one To signs through the app's Send.
    if (T.signers && !T.signers.send) {
      T.signers.send = function (a) {
        var r = (a.to || [])[0] || {};
        return [EXEC_ONE, { from: a.from, to: r.player, denom: a.denom || 'ualpha', amount: r.amount != null ? r.amount : Math.round((num(r.alpha) || 0) * 1e6) }];
      };
    }
  })();

  /* A Needs-you / feed plan → open's opts. Rust's row (needs_you.rs) says
   * `to: [ids], amount_ualpha` (the total, split by `split` when given), or
   * `to: [{player, alpha}]`. */
  function fromPlan(plan) {
    var a = (plan && plan.args) || {};
    var to = Array.isArray(a.to) ? a.to : (a.to ? [a.to] : []);
    var rows = to.map(function (t, i) {
      if (t && typeof t === 'object') return { player: str(t.player || t.player_id), name: t.name, alpha: num(t.alpha != null ? t.alpha : (num(t.amount_ualpha) || 0) / 1e6), role: t.role };
      var share = Array.isArray(a.split) ? num(a.split[i]) : null;
      return { player: str(t), name: (a.names && a.names[i]) || null, alpha: share != null ? share : (to.length === 1 && a.amount_ualpha ? num(a.amount_ualpha) / 1e6 : null) };
    });
    return { to: rows, multi: rows.length > 1 };
  }

  // ── Ledger / Send (B14:1): Balances and Recent beside the one Send Ticket ──
  var L = { host: null, h: null, res: null };
  function balancesCard(assets, ore) {
    var p = el('section', 'pnl');
    p.setAttribute('data-card', 'balances');
    var hd = p.appendChild(el('div', 'pnl-h'));
    hd.appendChild(el('h2', 't', 'Balances'));
    p.setAttribute('aria-label', 'Balances');
    hd.appendChild(el('span', 'xs hint', 'now'));
    var kv = p.appendChild(el('div', 'pnl-b')).appendChild(el('dl', 'kv'));
    assets.forEach(function (a) {
      kv.appendChild(el('dt', null, a.label));
      kv.appendChild(el('dd', null, fmtA(a.amount) + (a.denom === 'ualpha' ? ' α' : '')));
    });
    // Ore can never be sent (§8b): drawn, off.
    ore.forEach(function (o) {
      put(kv.appendChild(el('dt')), ['Ore' + SEP].concat(o.planet ? [idSpan(o.planet)] : []));
      kv.appendChild(el('dd', 'off', fmtA(o.amount)));
    });
    return p;
  }
  function recentCard(onPick) {
    var p = el('section', 'pnl');
    p.setAttribute('data-card', 'recent');
    var hd = p.appendChild(el('div', 'pnl-h'));
    hd.appendChild(el('h2', 't', 'Recent'));
    p.setAttribute('aria-label', 'Recent');
    var list = p.appendChild(el('div'));
    list.setAttribute('role', 'list');
    recentList().forEach(function (r, i) {
      var row = list.appendChild(el('div', 'row' + (i === 0 ? ' sel' : '')));
      row.setAttribute('role', 'listitem');
      row.setAttribute('data-recent', r.player);
      row.tabIndex = i === 0 ? 0 : -1;
      var who = row.appendChild(el('span', 'who'));
      put(who.appendChild(el('span', 't')), [str(r.name || r.player) + SEP, idSpan(r.player)]);
      var go = function () {
        [].slice.call(list.children).forEach(function (x) { x.classList.toggle('sel', x === row); x.tabIndex = x === row ? 0 : -1; });
        onPick(r);
      };
      row.addEventListener('click', go);
      row.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); }
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          var n = e.key === 'ArrowDown' ? row.nextSibling : row.previousSibling;
          if (n) n.focus();
        }
      });
    });
    return p;
  }
  function ledgerSend(host) {
    L.host = host;
    host.textContent = '';
    host.setAttribute('data-tab', 'send');
    var col = host.appendChild(el('div', 'col snd-body'));
    var res = L.res = col.appendChild(el('div', 'snd-res'));
    var grid = col.appendChild(el('div', 'grid3'));
    var left = grid.appendChild(el('div', 'col'));
    var tk = grid.appendChild(el('div', 'span2 snd-tk'));
    tk.setAttribute('data-ticket-host', '');
    return me().then(function (who) {
      recentFor = who.player;
      return Promise.all([balances(who.player), read('mcp_inventory', { player: who.player })]).then(function (r) {
        var ore = (((r[1] && r[1].assets) || []).filter(function (a) { return a && a.denom === 'ore'; })).map(function (a) { return { amount: num(a.amount) || 0, planet: a.planet_id || null }; });
        left.appendChild(balancesCard(r[0], ore));
        var first = recentList()[0];
        left.appendChild(recentCard(function (rr) { if (L.h && L.h.setTo) L.h.setTo(rr); }));
        // A recipient handed over by Comms (matrix_open_transfer): a player id
        // the app resolved on chain, claimed once.
        var handed = pending();
        function again() {
          return handed.then(function (h) {
            handed = Promise.resolve(null);
            var to = h || first;
            return open(tk, {
              to: to ? [{ player: to.player, name: to.name }] : [],
              slot: function () { return res; },
              onTo: function (rr) { var C = window.Command; if (C && C.openDossier && rr.kind !== 'address') C.openDossier(rr.kind || 'player', rr.player); },
              onResult: function (lineEl) {
                // The Ticket closed on its result (§5c After a result); Send opens again for the next transfer.
                if (L.host !== host) return;
                first = recentList()[0];
                setTimeout(function () { again().then(function () { if (lineEl && lineEl.focus) lineEl.focus(); }); }, 0);
              },
            }).then(function (hh) { L.h = hh; return hh; });
          });
        }
        return again();
      });
    });
  }
  /* Comms' Send α: the parked recipient (matrix_take_pending_transfer), by
   * player id only; an address Comms might carry is never used. */
  function pending() {
    return read('matrix_take_pending_transfer').then(function (x) {
      return x && x.playerId ? { player: str(x.playerId), name: x.name ? str(x.name) : null, kind: 'player' } : null;
    });
  }
  /* Already on Ledger · Send when Comms asks: address the open Ticket. */
  function takePending() {
    if (!L.host || !L.h || !L.h.setTo) return Promise.resolve(null);
    return pending().then(function (r) { if (r && L.h && L.h.setTo) L.h.setTo(r); return r; });
  }
  (window.CommandNative = window.CommandNative || {}).ledger = {
    ready: function () { return Promise.resolve(!!(Tk() && Tk().chain)); },
    owns: function (tab) { return tab === 'send'; },
    render: function (host) { return ledgerSend(host); },
    unmount: function (host) { if (host === L.host) { L.host = null; if (L.h && L.h.close) L.h.close('replaced'); L.h = null; } },
  };

  window.Send = {
    open: open,
    label: label,
    planParts: planParts,
    fromPlan: fromPlan,
    recent: function () { return recentList(); },
    ledger: L,
    takePending: takePending,
    EXEC_ONE: EXEC_ONE,
    stores: stores,
  };
})();
