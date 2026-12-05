// SCOPE ▾ (r24 S2; MODEL §4, CANON "Scope never changes a plan"): the command
// strip's `Scope Armada ▾`, in ACTING AS's old place. Me · Armada · Guild
// ‹each guild you hold or serve in› · Galaxy. It filters which rows and
// series a view shows; it never changes a row's plan or who signs it, and
// never takes a row out of a count (Needs you stays 4 under every scope).
//
//   StructsScope.get()             → 'me' | 'armada' | 'guild:0-18' | 'galaxy'
//   StructsScope.set(key)          persists it (this browser, per window kind)
//                                  and tells every listener
//   StructsScope.on(fn)            → off()   fn(key) on every change
//   StructsScope.word(key?)        → 'Me' · 'Armada' · the guild's name · 'Galaxy'
//   StructsScope.rowIn(row, key?)  → bool, from the row's own `scope` tags
//                                  (needs_you.rs RowScope); a row with no
//                                  tags (an older app) is in every scope
//   StructsScope.split(rows, key?) → {in, out}, the rows untouched
//   StructsScope.counts(rows)      → {me, armada, galaxy, guilds:{id: n}}
//   StructsScope.setGuilds(list)   [{id, name, role}] the menu's guilds
//   StructsScope.guilds()          → that list
//   StructsScope.feedArgs()        → {scope} for mcp_feed_lines / viz_*
//   StructsScope.mount(host, opts) draws `Scope ‹word› ▾` and its menu
//       opts.rows()   → the Needs-you rows the badges count
//       opts.me       → {id, name} for Me's hint
//       opts.replicants → the armada's replicant count for Armada's hint
//   StructsScope.repaint()         redraws the mounted control
//
// A guild's name and everything else a player wrote reach the page as text.
(function () {
  'use strict';
  if (window.StructsScope) return;

  var doc = document;
  var SEP = ' · ';
  var KEY = 'structs.command.scope';
  var DEFAULT = 'armada';
  var I = 'img/sui/icon/';

  function el(tag, cls, text) {
    var n = doc.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = String(text);
    return n;
  }
  function str(v) { return v == null ? '' : String(v); }
  function store() { try { return window.localStorage; } catch (e) { return null; } }
  var GUILD_RE = /^guild:(\d+-\d+)$/;
  function valid(k) { k = str(k); return k === 'me' || k === 'armada' || k === 'galaxy' || GUILD_RE.test(k); }
  function guildOf(k) { var m = GUILD_RE.exec(str(k)); return m ? m[1] : null; }

  var S = {
    key: (function () { var s = store(); var v = null; try { v = s && s.getItem(KEY); } catch (e) { v = null; } return valid(v) ? v : DEFAULT; })(),
    fns: [], guilds: [], host: null, opts: {}, open: false,
  };

  function get() { return S.key; }
  function set(k) {
    if (!valid(k)) return false;
    var changed = k !== S.key;
    S.key = k;
    var s = store();
    try { if (s) s.setItem(KEY, k); } catch (e) { /* this browser keeps none */ }
    if (S.host) draw();
    if (changed) {
      S.fns.slice().forEach(function (f) { try { f(k); } catch (e) { /* a dead listener */ } });
      try { window.dispatchEvent(new CustomEvent('structs-scope', { detail: { scope: k } })); } catch (e) { /* old engine */ }
    }
    return true;
  }
  function on(fn) { S.fns.push(fn); return function () { S.fns = S.fns.filter(function (f) { return f !== fn; }); }; }
  function guildName(id) {
    for (var i = 0; i < S.guilds.length; i++) if (S.guilds[i].id === id) return S.guilds[i].name || id;
    return id;
  }
  function word(k) {
    k = k == null ? S.key : k;
    if (k === 'me') return 'Me';
    if (k === 'armada') return 'Armada';
    if (k === 'galaxy') return 'Galaxy';
    var g = guildOf(k);
    return g ? guildName(g) : 'Armada';
  }
  /* A row's scopes are Rust's (`row.scope`): never guessed from its words. */
  function rowIn(row, k) {
    k = k == null ? S.key : k;
    if (k === 'galaxy') return true;
    var t = row && row.scope;
    if (!t || typeof t !== 'object') return true;
    if (k === 'me') return !!t.me;
    if (k === 'armada') return !!t.armada;
    var g = guildOf(k);
    return !!g && Array.isArray(t.guilds) && t.guilds.indexOf(g) >= 0;
  }
  function split(rows, k) {
    var out = { in: [], out: [] };
    (rows || []).forEach(function (r) { (rowIn(r, k) ? out.in : out.out).push(r); });
    return out;
  }
  function counts(rows) {
    var c = { me: 0, armada: 0, galaxy: 0, guilds: {} };
    (rows || []).forEach(function (r) {
      c.galaxy++;
      var t = r && r.scope;
      if (!t) return;
      if (t.me) c.me++;
      if (t.armada) c.armada++;
      (Array.isArray(t.guilds) ? t.guilds : []).forEach(function (g) { c.guilds[g] = (c.guilds[g] || 0) + 1; });
    });
    return c;
  }
  function setGuilds(list) {
    var seen = {};
    S.guilds = (list || []).filter(function (g) { return g && /^\d+-\d+$/.test(str(g.id)) && !seen[g.id] && (seen[g.id] = 1); })
      .map(function (g) { return { id: str(g.id), name: str(g.name || g.id), role: str(g.role) }; });
    if (S.host) draw();
  }
  function feedArgs() { return { scope: S.key }; }

  // ── The control: `Scope ‹word› ▾` and its menu (N1 frame 1) ─────────────
  function options() {
    var o = S.opts || {};
    var me = o.me || null;
    var reps = o.replicants;
    var out = [{ key: 'me', word: 'Me', icon: I + 'icon-player-indicator.png', hint: me ? [str(me.name || me.id), { id: str(me.id) }] : null,
      said: me ? str(me.name || me.id) + ' ' + str(me.id) : null }];
    out.push({ key: 'armada', word: 'Armada', icon: I + 'icon-players.png',
      hint: reps != null && me ? [str(me.name || me.id) + ' + ' + Number(reps).toLocaleString('en-US') + ' replicant' + (Number(reps) === 1 ? '' : 's')] : null });
    if (S.guilds.length) out.push({ sep: true, grp: 'Guild' });
    S.guilds.forEach(function (g) {
      out.push({ key: 'guild:' + g.id, word: g.name, guild: true, icon: 'img/structs/orb-shield/orb-shield-struct-base.png',
        hint: [{ id: g.id }].concat(g.role ? [g.role] : []), said: 'Guild ' + g.name + ' ' + g.id + (g.role ? ', ' + g.role : '') });
    });
    out.push({ sep: true });
    out.push({ key: 'galaxy', word: 'Galaxy', icon: I + 'icon-neutral-indicator.png', hint: ['every player'], said: 'Galaxy, every player' });
    return out;
  }
  function badgeOf(c, key) {
    if (key === 'me') return c.me;
    if (key === 'armada') return c.armada;
    if (key === 'galaxy') return c.galaxy;
    return c.guilds[guildOf(key)] || 0;
  }
  function put(host, parts) {
    parts.forEach(function (p, i) {
      if (i) host.appendChild(doc.createTextNode(SEP));
      if (p && typeof p === 'object') host.appendChild(el('span', 'id', p.id));
      else host.appendChild(doc.createTextNode(str(p)));
    });
  }
  function draw() {
    var host = S.host;
    if (!host) return;
    var had = doc.activeElement && host.contains(doc.activeElement) ? doc.activeElement.getAttribute('data-scope') || 'pick' : null;
    host.innerHTML = '';
    host.classList.add('scope-pk');
    var lab = host.appendChild(el('span', 'lbl-s hint', 'Scope'));
    lab.id = 'cmd-scope-l';
    var w = word();
    var b = host.appendChild(el('button', 'pick'));
    b.type = 'button';
    b.id = 'cmd-scope';
    b.setAttribute('data-scope', 'pick');
    b.setAttribute('aria-haspopup', 'menu');
    b.setAttribute('aria-expanded', S.open ? 'true' : 'false');
    b.setAttribute('aria-label', 'Scope: ' + w + ', menu');
    b.appendChild(doc.createTextNode(w + ' '));
    b.appendChild(el('span', 'opn', '▾')).setAttribute('aria-hidden', 'true');
    b.addEventListener('click', function () { toggle(!S.open, true); });
    b.addEventListener('keydown', function (e) { if (e.key === 'ArrowDown') { e.preventDefault(); toggle(true, true); } });
    if (S.open) {
      var rows = S.opts.rows ? S.opts.rows() : [];
      var c = counts(rows);
      var m = host.appendChild(el('div', 'menu v-scope'));
      m.setAttribute('role', 'menu');
      m.setAttribute('aria-label', 'Scope');
      options().forEach(function (o) {
        if (o.sep) {
          m.appendChild(el('span', 'sep')).setAttribute('role', 'separator');
          if (o.grp) m.appendChild(el('span', 'grp', o.grp)).setAttribute('aria-hidden', 'true');
          return;
        }
        var on = o.key === S.key;
        var it = m.appendChild(el('button', on ? 'on' : null));
        it.type = 'button';
        it.setAttribute('role', 'menuitemradio');
        it.setAttribute('aria-checked', on ? 'true' : 'false');
        it.setAttribute('data-scope', o.key);
        var img = it.appendChild(el('img', o.guild ? 'sp' : null));
        img.src = o.icon;
        img.alt = '';
        it.appendChild(el('span', 'v-sn', o.word));
        if (o.hint) put(it.appendChild(el('span', 'hint')), o.hint);
        var n = badgeOf(c, o.key);
        if (n > 0) it.appendChild(el('span', 'r badge', n)).setAttribute('aria-hidden', 'true');
        var said = o.said || (o.word + (o.hint ? ', ' + o.hint.map(function (p) { return p && p.id ? p.id : str(p); }).join(', ') : ''));
        it.setAttribute('aria-label', said + (n > 0 ? ', ' + n + ' waiting' : ''));
        it.addEventListener('click', function () { set(o.key); toggle(false, true); });
      });
      m.addEventListener('keydown', onMenuKey);
    }
    if (had) {
      var f = host.querySelector('[data-scope="' + had + '"]') || b;
      try { f.focus(); } catch (e) { /* fine */ }
    }
  }
  function toggle(open, focus) {
    S.open = !!open;
    draw();
    if (!S.host) return;
    if (S.open && focus) {
      var cur = S.host.querySelector('[role=menuitemradio][aria-checked="true"]') || S.host.querySelector('[role=menuitemradio]');
      if (cur) cur.focus();
    } else if (focus) { var b = doc.getElementById('cmd-scope'); if (b) b.focus(); }
  }
  function onMenuKey(e) {
    var list = [].slice.call(S.host.querySelectorAll('[role=menuitemradio]'));
    var i = list.indexOf(doc.activeElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      var n = list[(i + (e.key === 'ArrowDown' ? 1 : list.length - 1)) % list.length];
      if (n) n.focus();
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      var x = e.key === 'Home' ? list[0] : list[list.length - 1];
      if (x) x.focus();
    } else if (e.key === 'Escape' || e.key === 'Tab') {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); }
      toggle(false, e.key === 'Escape');
    }
  }
  /* Esc closes an open menu first (Command asks before its own Esc). */
  function esc() { if (!S.open) return false; toggle(false, true); return true; }
  function mount(host, opts) {
    S.host = host;
    S.opts = opts || {};
    draw();
    doc.addEventListener('click', function (e) { if (S.open && S.host && !S.host.contains(e.target)) toggle(false, false); }, true);
    return host;
  }

  window.StructsScope = {
    KEY: KEY,
    DEFAULT: DEFAULT,
    get: get,
    set: set,
    on: on,
    word: word,
    rowIn: rowIn,
    split: split,
    counts: counts,
    setGuilds: setGuilds,
    guilds: function () { return S.guilds.slice(); },
    feedArgs: feedArgs,
    mount: mount,
    repaint: draw,
    esc: esc,
    isOpen: function () { return S.open; },
  };
})();
