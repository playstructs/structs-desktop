// Appliance — the one template for the three small windows the HUD chips open
// (DESIGN §6; boards B8:1, B9, B10:1; K0 parts 8, 11, 23): Power, Replicate,
// Cluster. Every appliance is the same column, top to bottom:
//
//   H1 title · big number `of ‹whole› ‹unit›` in its chip's state colour · ONE
//   meter of the binding quantity (labels never repeat the big number) · chips ·
//   `Limit · ‹what› · ‹where› · ‹state›` only while it binds · the result slot ·
//   the plan slot (filled only when state recommends an act; or the AUTO Order's
//   state with no button; or the first alternative, plain, ending ▸) + ▾ + ⋯ ·
//   AUTO switch + its knobs · rows · the last 3 feed lines · doors
//   `Open in Command ›` and `N need you ›`.
//   Focus: H1 → plan → ▾ → ⋯ → AUTO → knobs → rows → lines → doors. Esc returns
//   to the game.
//
// ── API (stable: P4-G's Cluster appliance builds on it) ──────────────────────
//   Appliance.draw(host, spec)   → handle   draws the template into host (a node
//                                            inside a page that links command-kit.css)
//   handle.update(spec)          redraw with a new spec (focus is kept on the
//                                same control when it still exists)
//   handle.root                  the appliance's root element (.apl)
//   handle.slot                  the result slot (under the meter / Limit): a
//                                Ticket's result line goes here (Ticket opts.slot)
//   handle.ticketHost            where a Ticket opens IN PLACE (it covers the
//                                plan slot and the rows until it closes)
//   handle.focusTitle()          focus the H1 (opened from the keyboard)
//   handle.spec                  the spec last drawn
//
//   Appliance.register(kind, def)   def = {
//       title: 'Power',
//       read()          → Promise<model>     what the window shows (fixture-able)
//       spec(model, ctx) → spec               ctx = {handle, refresh(), needs:n}
//       events?: ['feed-line', …]            events that re-read
//       every?: ms                           a poll (default 15000)
//     }
//   Appliance.kinds               the registry
//   Appliance.page(kind)          boot a whole window (command.html?view=appliance
//                                &kind=…): the `.win.apl` frame, read → spec → draw,
//                                re-read on events / every / after a result
//   Appliance.open(kind)          from anywhere (HUD chip, ⌘K, a door): the
//                                appliance window — mcp_appliance_window({kind})
//                                when the app has it, else the legacy card window
//   Appliance.needsWords(n)       '1 needs you ›' · 'N need you ›'
//
// ── The spec (every field optional but title) ────────────────────────────────
//   title       'Power'
//   pre         parts: a line under the bar (Cluster: `IN SYNC · Orbital Hydro cluster · 14 pherals`)
//   big         {value, hint: parts, warn}            `16.9` `of 18.4 kW`
//   meter       {left: parts | [parts…] (an array of arrays draws one .segs),
//                right: parts, fill: 0..1, tick: 0..1, warn, zero, segments:
//                [{fill, cls}] (Cluster's two), name (role=img name), says}
//   chips       [{parts, warn}]                       `1.5 kW free`
//   limit       {what, where: {label, kind, id}, state: parts, says, plain}  (plain: not amber)
//               → `Limit · power · North Ring · share 1.5 of 1.8 kW`, Says
//                 "Limited by power: North Ring, share …" (the meter's description)
//   plan        {parts, key: 'enter'|'cmd-enter'|'open', plain, name, press(how)}
//               | {state: parts}                    (its AUTO Order does the act)
//   alts        [{parts, opens, press()}]           ▾ (never ▲)
//   more        [{parts, press(), dz, opens, sep}]  ⋯ (▲ last, under a rule; dz items
//                                                     are press and hold, unless they
//                                                     only open a Ticket: `opens`)
//   auto        {id, name, on, sub: parts, toggle(on), knobs: [
//                  {kind:'stepper', label, value: parts, down:{name, describe, press},
//                   up:{name, describe, press}}  (⌥↓ / ⌥↑ on the stepper)
//                | {kind:'pick', parts, name, press(btn)} ]}
//   sections    [{label, render(box, handle)}]      rows (Sources, Quotas …)
//   lines       [FeedLine] newest first; the last 3 are drawn
//   doors       {command: fn, needs: n, needsPress: fn}
//   onEscape    fn (default: close the window)
//   says        the window's open announcement (aria-describedby on the root)
//
// Parts are what Ticket.local takes: strings (text), nodes, or {val, unit?, warn?}
// (a value with its unit). Everything a player supplied reaches the page as text.
(function (root) {
  'use strict';
  if (root.Appliance) return;
  var doc = root.document;
  var NB = ' ';
  var SEP = ' · ';

  function str(v) { return v == null ? '' : String(v); }
  function el(tag, cls, text) {
    var n = doc.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = String(text);
    return n;
  }  /* r24 K3: a keycap in words (Ticket.keycaps: `Shift Cmd H`, never glyphs). */
  function keycap(key, signs) {
    var T = window.Ticket;
    if (T && typeof T.keycaps === 'function') return T.keycaps(key, { d: doc, signs: !!signs });
    return el('kbd', 'kbd v-key', key);
  }

  function btn(cls, text) { var b = el('button', cls, text); b.type = 'button'; return b; }
  function val(v) {
    var s = el('span', 'val' + (v.warn ? ' warn' : ''));
    s.appendChild(doc.createTextNode(str(v.val)));
    // A rung of the game's ladders sits tight on its number, as the HUD prints it ("18.4KW", "1.5α"); any other unit keeps its space ("600 blocks").
    if (v.unit) { if (!(root.StructsUnits && root.StructsUnits.isLadderUnit(v.unit))) s.appendChild(doc.createTextNode(' ')); s.appendChild(el('span', 'cur', v.unit)); }
    return s;
  }
  function parts(host, p) {
    (Array.isArray(p) ? p : [p]).forEach(function (x) {
      if (x == null || x === false) return;
      if (typeof x === 'string' || typeof x === 'number') host.appendChild(doc.createTextNode(String(x)));
      else if (x.nodeType) host.appendChild(x);
      else if (x.val != null) host.appendChild(val(x));
      else if (x.ref) {
        var a = el('a', 'ref', x.ref);
        a.href = 'javascript:void(0)';
        if (x.kind && x.id) a.addEventListener('click', function (e) { e.preventDefault(); openDossier(x.kind, x.id); });
        host.appendChild(a);
      } else if (x.id) host.appendChild(el('span', 'id', x.id));
    });
    return host;
  }
  function words(n) { return n ? n.textContent.replace(/[\s ]+/g, ' ').trim() : ''; }
  function invoke(cmd, args) {
    var T = root.__TAURI__;
    if (!T || !T.core) return Promise.reject('no bridge');
    try { return Promise.resolve(T.core.invoke(cmd, args || {})); } catch (e) { return Promise.reject(e); }
  }
  function openDossier(kind, id) {
    var C = root.Command;
    if (C && C.openDossier) { C.openDossier(kind, id); return; }
    invoke('mcp_dossier_window', { kind: kind, id: id }).catch(function () { return null; });
  }
  var uid = 0;
  function id(p) { return 'apl-' + p + '-' + (++uid); }

  // ── Menus (▾, ⋯): role=menu of menuitem buttons; ↑↓ Home End; Esc back ────
  function menu(owner, items, label, onClose) {
    var m = el('div', 'menu apl-menu');
    m.setAttribute('role', 'menu');
    m.setAttribute('aria-label', label);
    var first = true;
    items.forEach(function (it) {
      if (it.sep) { var s = m.appendChild(el('div', 'sep')); s.setAttribute('role', 'separator'); if (!it.parts) return; }
      var b = btn(it.dz ? 'dz' : null);
      b.setAttribute('role', 'menuitem');
      b.tabIndex = first ? 0 : -1;
      first = false;
      parts(b, it.parts);
      if (it.opens) { b.appendChild(doc.createTextNode(' ')); b.appendChild(el('span', 'opn', '▸')); }
      var go = function () { close(); if (it.press) it.press(b); };
      // Follow-up: a ▲ item that only opens a Ticket is a plain click; its hold is on the Ticket's plan.
      if (it.dz && !it.opens && root.Ticket && root.Ticket.hold) root.Ticket.hold(b, go);
      else b.addEventListener('click', go);
      m.appendChild(b);
    });
    function its() { return Array.prototype.slice.call(m.querySelectorAll('[role="menuitem"]')); }
    function close(back) {
      if (!m.parentNode) return;
      m.parentNode.removeChild(m);
      owner.setAttribute('aria-expanded', 'false');
      if (back) owner.focus();
      if (onClose) onClose();
    }
    m.addEventListener('keydown', function (e) {
      var list = its(), i = list.indexOf(doc.activeElement);
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); return; }
      if (e.key === 'ArrowDown') { e.preventDefault(); list[(i + 1) % list.length].focus(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); list[(i - 1 + list.length) % list.length].focus(); }
      else if (e.key === 'Home') { e.preventDefault(); list[0].focus(); }
      else if (e.key === 'End') { e.preventDefault(); list[list.length - 1].focus(); }
      else if (e.key === 'Tab') close(false);
    });
    owner.setAttribute('aria-expanded', 'true');
    owner.parentNode.insertBefore(m, owner.nextSibling);
    var f = its()[0];
    if (f) f.focus();
    return { el: m, close: close };
  }

  // ── The template ─────────────────────────────────────────────────────────
  function draw(host, spec) {
    var h = { host: host, spec: null, root: null, slot: null, ticketHost: null, menus: [] };
    h.update = function (s) { render(h, s || h.spec); return h; };
    h.focusTitle = function () { var t = h.titleEl || (h.root && h.root.querySelector('[data-apl="title"]')); if (t) t.focus(); };
    h.closeMenus = function () { h.menus.slice().forEach(function (m) { m.close(false); }); h.menus = []; };
    render(h, spec);
    return h;
  }

  function render(h, spec) {
    spec = spec || {};
    var prevFocus = doc.activeElement && h.root && h.root.contains(doc.activeElement) ? doc.activeElement.getAttribute('data-apl') : null;
    h.closeMenus && h.closeMenus();
    h.spec = spec;
    var r = h.root;
    if (!r) {
      r = h.root = el('div', 'apl');
      r.setAttribute('data-appliance', str(spec.key || ''));
      h.host.appendChild(r);
      r.addEventListener('keydown', function (e) { onKey(h, e); });
    }
    // The result slot and the in-place Ticket host survive redraws: a result
    // line lives until the next act in this window (§5c After a result).
    var keepSlot = h.slot, keepTk = h.ticketHost;
    var lineFocus = keepSlot && doc.activeElement && keepSlot.contains(doc.activeElement) ? doc.activeElement : null;
    r.textContent = '';

    // H1 lives in the window bar of the page (Appliance.page) or here.
    var title = h.titleEl;
    if (!title) {
      title = el('h1', 'lbl-s apl-h1', spec.title);
      r.appendChild(title);
    } else title.textContent = str(spec.title);
    title.tabIndex = -1;
    title.setAttribute('data-apl', 'title');

    if (spec.pre) parts(r.appendChild(el('p', 'xs apl-pre')), spec.pre);

    var top = r.appendChild(el('div', 'pnl-b apl-top'));
    if (spec.big) {
      var bigRow = top.appendChild(el('div', 'rowx'));
      bigRow.setAttribute('data-apl-big', '');
      bigRow.appendChild(el('span', 'big' + (spec.big.warn ? ' warn' : ''), spec.big.value));
      if (spec.big.hint) { bigRow.appendChild(doc.createTextNode(' ')); parts(bigRow.appendChild(el('span', 'hint')), spec.big.hint); }
    }
    var limitId = spec.limit ? id('limit') : null;
    if (spec.meter) top.appendChild(meter(spec.meter, limitId));
    if (spec.chips && spec.chips.length) {
      var cr = top.appendChild(el('div', 'rowx'));
      spec.chips.forEach(function (c) { parts(cr.appendChild(el('span', 'pill' + (c.warn ? ' warn' : ''))), c.parts); });
    }
    if (spec.limit) {
      var L = spec.limit;
      var lr = top.appendChild(el('div', 'rowx'));
      var ls = lr.appendChild(el('span', L.plain ? 'sm' : 'sm warn'));   // Follow-up: limit.plain (stance me, B9:4r)
      ls.id = limitId;
      ls.setAttribute('data-limit', str(L.what));
      var vis = ls.appendChild(el('span'));
      vis.setAttribute('data-limit-words', '');
      parts(vis, ['Limit' + SEP + str(L.what)]);
      if (L.where) { vis.appendChild(doc.createTextNode(SEP)); parts(vis, [L.where.kind ? { ref: L.where.label, kind: L.where.kind, id: L.where.id } : str(L.where.label)]); }
      if (L.state) { vis.appendChild(doc.createTextNode(SEP)); parts(vis, L.state); }
      // Says speaks a Limit as a state (§2): "Limited by power: North Ring, share 1.5 of 1.8 kilowatts".
      if (L.says) { vis.setAttribute('aria-hidden', 'true'); var sr = ls.appendChild(el('span', 'sr', L.says)); sr.setAttribute('data-says', ''); }
    }

    // Result slot: under the meter (B8:1a, B10:3r).
    var slot = keepSlot || el('div', 'apl-res');
    slot.setAttribute('data-apl-slot', '');
    r.appendChild(slot);
    h.slot = slot;
    if (lineFocus) { try { lineFocus.focus(); } catch (e) { /* gone */ } }   // the result line keeps focus through a re-read

    // In-place Ticket host: a Ticket covers the plan slot and below (B10:3).
    var tk = keepTk || el('div', 'apl-tk');
    tk.setAttribute('data-ticket-host', '');
    r.appendChild(tk);
    h.ticketHost = tk;

    var body = r.appendChild(el('div', 'apl-body'));
    h.body = body;
    if (tk.childNodes.length) body.classList.add('hidden');

    // Plan slot + ▾ + ⋯ (§5d Appliance: 1 plan slot + ▾ alternatives + ⋯ the rest).
    var ps = body.appendChild(el('div', 'apl-s'));
    var bs = ps.appendChild(el('div', 'btns'));
    bs.setAttribute('data-apl-plan', '');
    var P = spec.plan;
    if (P && P.state) {
      var st = bs.appendChild(el('span', 'grow apl-state'));
      st.setAttribute('data-apl', 'state');
      parts(st, P.state);
    } else if (P) {
      var filled = !P.plain && P.key !== 'open';
      var pb = btn('btn lg wrap grow' + (filled || (P.key === 'open' && !P.plain && P.fill) ? ' pri' : ''));
      pb.setAttribute('data-apl', 'plan');
      pb.setAttribute('data-key', filled ? P.key : (P.key === 'open' ? 'open' : 'none'));
      var pl;
      if (Array.isArray(P.parts) && P.parts.length && Array.isArray(P.parts[0])) {
        // An array of phrases draws one .pl each (a plan's phrases; K0 part 5).
        // Wrapped in .segs: the kit draws the dot between phrases (and mirrors them in RTL).
        var sg = pb.appendChild(el('span', 'segs'));
        P.parts.forEach(function (ph) { pl = parts(sg.appendChild(el('span', 'pl')), ph); });
        pb.setAttribute('aria-label', P.parts.map(function (ph) { return words(parts(el('span'), ph)); }).join(', '));
      } else pl = parts(pb.appendChild(el('span', 'pl')), P.parts);
      if (filled) { pl.appendChild(doc.createTextNode(' ')); pl.appendChild(keycap(P.key === 'cmd-enter' ? 'cmd-enter' : 'enter', true)); }
      if (P.key === 'open') { pl.appendChild(doc.createTextNode(' ')); pl.appendChild(el('span', 'opn', '▸')); }
      if (P.name) pb.setAttribute('aria-label', P.name);
      pb.addEventListener('click', function () { if (P.press) P.press('click'); });
      pb.addEventListener('keydown', function (e) {
        if (e.key !== 'Enter') return;
        e.preventDefault(); e.stopPropagation();
        var how = e.metaKey || e.ctrlKey ? 'cmd-enter' : 'enter';
        // The key policy (§5c Keys): a ⌘↵ plan never signs on a bare Enter;
        // a plain plan is no Enter target; a ▸ plan opens on Enter.
        if (!filled && P.key !== 'open') return;
        if (filled && how !== P.key) return;
        if (P.press) P.press(how);
      });
      bs.appendChild(pb);
    }
    if (spec.alts && spec.alts.length) {
      var ab = bs.appendChild(btn('btn lg', '▾'));
      ab.setAttribute('data-apl', 'alts');
      ab.setAttribute('aria-haspopup', 'menu');
      ab.setAttribute('aria-expanded', 'false');
      ab.setAttribute('aria-label', str(spec.title) + ', alternatives');
      ab.addEventListener('click', function () { toggleMenu(h, ab, spec.alts, str(spec.title) + ', alternatives'); });
    }
    if (spec.more && spec.more.length) {
      var mb = bs.appendChild(btn('btn lg', '⋯'));
      mb.setAttribute('data-apl', 'more');
      mb.setAttribute('aria-haspopup', 'menu');
      mb.setAttribute('aria-expanded', 'false');
      mb.setAttribute('aria-label', str(spec.title) + ', more');
      mb.addEventListener('click', function () { toggleMenu(h, mb, spec.more, str(spec.title) + ', more'); });
    }
    if (!bs.childNodes.length) ps.parentNode.removeChild(ps);

    // AUTO: its Order's switch and knobs (§6: a knob lives once, here).
    if (spec.auto) {
      body.appendChild(el('div', 'sep'));
      body.appendChild(autoRow(spec.auto));
    }

    (spec.sections || []).forEach(function (s) {
      body.appendChild(el('div', 'sep'));
      var box = body.appendChild(el('div', 'apl-sec'));
      if (s.label) { box.setAttribute('role', 'list'); box.setAttribute('aria-label', s.label); }
      if (s.key) box.setAttribute('data-apl-sec', s.key);
      try { s.render(box, h); } catch (e) { /* a section that could not draw stays empty */ }
    });

    // The last 3 lines (an act signed here lands on top).
    var lines = (spec.lines || []).slice(0, 3);
    if (lines.length) {
      var ls2 = body.appendChild(el('div', 'apl-s'));
      var feed = ls2.appendChild(el('div', 'feed'));
      feed.setAttribute('role', 'log');
      feed.setAttribute('aria-label', str(spec.title) + ' log');
      var FL = root.FeedLine;
      lines.forEach(function (l) {
        if (FL && FL.node) { try { feed.appendChild(FL.node(l, { doc: doc, me: spec.me, nav: openDossier })); return; } catch (e) { /* drawn plain below */ } }
        feed.appendChild(el('div', 'fl', l && l.words));
      });
    }

    r.appendChild(el('span', 'grow'));
    if (spec.doors) {
      var d = r.appendChild(el('div', 'strip apl-doors'));
      if (spec.doors.command) {
        var oc = d.appendChild(el('a', 'door'));
        oc.href = 'javascript:void(0)';
        oc.setAttribute('data-apl', 'door-command');
        parts(oc, ['Open in Command ', el('span', 'opn', '›')]);
        oc.addEventListener('click', function (e) { e.preventDefault(); spec.doors.command(); });
      }
      d.appendChild(el('span', 'grow'));
      var n = Number(spec.doors.needs) || 0;
      if (n > 0) {
        var nd = d.appendChild(el('a', 'door'));
        nd.href = 'javascript:void(0)';
        nd.setAttribute('data-apl', 'door-needs');
        parts(nd, [needsWords(n).replace(/ ›$/, ' '), el('span', 'opn', '›')]);
        nd.addEventListener('click', function (e) { e.preventDefault(); if (spec.doors.needsPress) spec.doors.needsPress(); });
      }
    }
    if (spec.says) r.setAttribute('aria-description', spec.says);
    if (prevFocus) {
      var again = r.querySelector('[data-apl="' + prevFocus + '"]');
      if (again) again.focus();
    }
  }

  function meter(M, limitId) {
    var m = el('div', 'meter' + (M.zero ? ' zero' : ''));
    m.setAttribute('data-apl-meter', '');
    var lab = m.appendChild(el('div', 'lab'));
    var left = M.left;
    if (Array.isArray(left) && left.length && Array.isArray(left[0])) {
      var segs = lab.appendChild(el('span', 'segs' + (M.warn ? ' warn' : '')));
      left.forEach(function (p) { parts(segs.appendChild(el('span')), p); });
    } else parts(lab.appendChild(el('span', M.leftWarn ? 'warn' : null)), left == null ? '' : left);
    if (M.right != null) parts(lab.appendChild(el('span', M.warn && !M.zero ? 'warn' : null)), M.right);
    var bar = m.appendChild(el('div', 'bar'));
    var pct = function (x) { return Math.max(0, Math.min(100, Math.round(Number(x) * 1000) / 10)) + '%'; };
    var segsList = M.segments || (M.fill != null ? [{ fill: M.fill, cls: M.warn ? 'w' : null }] : []);
    var at = 0;
    segsList.forEach(function (s) {
      var i = bar.appendChild(el('i', s.cls || null));
      i.style.left = pct(at);
      i.style.width = pct(s.fill);
      at += Number(s.fill) || 0;
    });
    if (M.tick != null) { var b = bar.appendChild(el('b')); b.style.left = pct(M.tick); }
    bar.setAttribute('role', 'img');
    bar.setAttribute('aria-label', str(M.name || words(lab)));
    if (limitId) m.setAttribute('aria-describedby', limitId);
    return m;
  }

  function autoRow(A) {
    var row = el('div', 'row wrap apl-auto');
    var sw = row.appendChild(el('span', 'tog' + (A.on ? ' on' : '')));
    sw.setAttribute('role', 'switch');
    sw.setAttribute('aria-checked', A.on ? 'true' : 'false');
    sw.setAttribute('aria-label', str(A.name));
    sw.setAttribute('data-apl', 'auto');
    sw.tabIndex = 0;
    sw.appendChild(el('i'));
    var flip = function () { if (A.toggle) A.toggle(!A.on); };
    sw.addEventListener('click', flip);
    sw.addEventListener('keydown', function (e) { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); flip(); } });
    var who = row.appendChild(el('span', 'who'));
    var t = who.appendChild(el('a', 't', A.name));
    t.href = 'javascript:void(0)';
    t.addEventListener('click', function (e) { e.preventDefault(); if (A.id) openDossier('order', A.id); });
    var sub = who.appendChild(el('span', 's2 segs'));
    sub.id = id('auto');
    (Array.isArray(A.sub) ? A.sub : [A.sub]).forEach(function (p) { if (p != null && p !== '') parts(sub.appendChild(el('span')), p); });
    sw.setAttribute('aria-describedby', sub.id);
    var chips = row.appendChild(el('span', 'chips'));
    (A.knobs || []).forEach(function (k, i) { chips.appendChild(knob(k, i)); });
    return row;
  }

  function knob(k, i) {
    if (k.kind === 'pick') {
      var p = btn('pick');
      parts(p, k.parts);
      p.appendChild(doc.createTextNode(' '));
      p.appendChild(el('span', 'opn', '▾'));
      p.setAttribute('aria-haspopup', 'menu');
      if (k.name) p.setAttribute('aria-label', k.name);
      p.setAttribute('data-apl', 'knob-' + i);
      p.addEventListener('click', function () { if (k.press) k.press(p); });
      return p;
    }
    var s = el('span', 'inp stp');
    s.setAttribute('data-knob', str(k.key || k.label));
    if (k.label) s.appendChild(doc.createTextNode(str(k.label) + ' '));
    parts(s.appendChild(el('span', 'val')), k.value);
    [['down', '−'], ['up', '+']].forEach(function (d) {
      var o = k[d[0]];
      if (!o) return;
      var b = s.appendChild(btn('lb', d[1]));
      b.setAttribute('aria-label', str(o.name));
      b.setAttribute('data-apl', 'knob-' + i + '-' + d[0]);
      if (o.na) b.setAttribute('aria-disabled', 'true');
      if (o.describe) {
        var dsc = s.appendChild(el('span', 'sr', o.describe));
        dsc.id = id('kd');
        b.setAttribute('aria-describedby', dsc.id);
      }
      b.addEventListener('click', function () { if (!o.na && o.press) o.press(); });
    });
    // ⌥↓ / ⌥↑ on the stepper (§6).
    s.addEventListener('keydown', function (e) {
      if (!e.altKey) return;
      var o = e.key === 'ArrowDown' ? k.down : (e.key === 'ArrowUp' ? k.up : null);
      if (!o || o.na) return;
      e.preventDefault();
      if (o.press) o.press();
    });
    return s;
  }

  function toggleMenu(h, owner, items, label) {
    var open = h.menus.filter(function (m) { return m.owner === owner; })[0];
    h.closeMenus();
    if (open) { owner.focus(); return; }
    var m = menu(owner, items, label, function () { h.menus = h.menus.filter(function (x) { return x !== m; }); });
    m.owner = owner;
    h.menus.push(m);
  }

  function onKey(h, e) {
    if (e.key !== 'Escape' || e.defaultPrevented) return;
    if (root.Ticket && root.Ticket.current) return;       // an open Ticket takes Esc
    if (h.menus.length) { e.preventDefault(); h.closeMenus(); return; }
    e.preventDefault();
    var s = h.spec || {};
    if (s.onEscape) s.onEscape(); else closeWindow();
  }
  function closeWindow() {
    var T = root.__TAURI__;
    try {
      var W = T && T.window;
      var me = W && (W.getCurrentWindow ? W.getCurrentWindow() : (W.getCurrent ? W.getCurrent() : null));
      if (me && me.close) { me.close(); return; }
    } catch (e) { /* not a native window */ }
    Appliance.escaped = (Appliance.escaped || 0) + 1;
  }

  function needsWords(n) {
    n = Number(n) || 0;
    return n === 1 ? '1 needs you ›' : n + ' need you ›';
  }

  // ── Registry and the window ──────────────────────────────────────────────
  var KINDS = {};
  // The legacy card each appliance stood in for (until mcp_appliance_window exists).
  var LEGACY = { power: 'energy', replicate: 'replication', cluster: 'crew' };

  function open(kind) {
    return invoke('mcp_appliance_window', { kind: kind }).then(function (v) { return v; }, function (err) {
      if (!/not found|unknown command|no such command|no fixture/i.test(String((err && err.message) || err))) throw err;
      return invoke('open_terminal_card_new', { kind: LEGACY[kind] || kind, params: {} });
    });
  }

  // Follow-up: `Open in Command ›` lands on the appliance's section (open_board_window {section}).
  var SECTION = { power: 'power', replicate: 'armada/replicate', cluster: 'cluster' };
  function commandDoor(kind) {
    return function () {
      invoke('open_board_window', { section: SECTION[kind] || null }).catch(function () {
        return invoke('open_terminal_card_new', { kind: LEGACY[kind] || kind, params: {} });
      }).catch(function () { return null; });
    };
  }

  /* Command's `?view=appliance&kind=…`: the window IS the appliance. */
  function page(kind, opts) {
    opts = opts || {};
    var def = KINDS[kind];
    doc.documentElement.setAttribute('data-view', 'appliance');
    var host = opts.host || doc.getElementById('command') || doc.body;
    host.textContent = '';
    host.className = 'win apl-win';
    host.setAttribute('data-appliance', kind);
    var bar = host.appendChild(el('div', 'win-bar'));
    var dots = bar.appendChild(el('span', 'dots'));
    dots.setAttribute('aria-hidden', 'true');
    dots.appendChild(el('i')); dots.appendChild(el('i')); dots.appendChild(el('i'));
    var h1 = bar.appendChild(el('h1', 'lbl-s', def ? def.title : kind));
    bar.appendChild(el('span', 'grow'));
    doc.title = def ? def.title : kind;
    var body = host.appendChild(el('div', 'apl-host'));
    if (!def) { body.appendChild(el('p', 'sm hint', kind)); return null; }
    var h = draw(body, { title: def.title, key: kind });
    // The H1 sits in the window bar: move it there.
    var inner = h.root.querySelector('.apl-h1');
    if (inner) inner.parentNode.removeChild(inner);
    h.titleEl = h1;
    h1.tabIndex = -1;
    h1.setAttribute('data-apl', 'title');
    var ctx = { handle: h, kind: kind, needs: 0 };
    // Every spec drawn in this window carries its doors (a knob's redraw too).
    function decorate(s) {
      s = s || {};
      s.key = kind;
      if (!s.doors) s.doors = {};
      if (s.doors.command == null) s.doors.command = commandDoor(kind);
      if (s.doors.needs == null) s.doors.needs = ctx.needs;
      if (!s.doors.needsPress) s.doors.needsPress = function () { invoke('open_board_window', { section: 'sitrep' }).catch(function () { return null; }); };   // Follow-up: Needs you sits in Sitrep
      return s;
    }
    var draw0 = h.update;
    h.update = function (s) { return draw0(decorate(s || h.spec)); };
    var busy = false, again = false;
    function refresh() {
      if (busy) { again = true; return Promise.resolve(h); }
      busy = true;
      var N = root.StructsNeeds;
      var needs = N && N.refresh ? N.refresh().then(function (s) { return s && s.count; }, function () { return null; }) : Promise.resolve(null);
      return Promise.all([Promise.resolve().then(function () { return def.read(ctx); }), needs]).then(function (r) {
        ctx.needs = r[1] != null ? r[1] : (N && N.count ? N.count() : 0);
        h.update(def.spec(r[0], ctx));
        busy = false;
        if (again) { again = false; return refresh(); }
        return h;
      }, function (err) {
        busy = false;
        if (!h.spec || !h.spec.big) h.update({ title: def.title, key: kind, pre: [str((err && err.message) || err)] });
        return h;
      });
    }
    ctx.refresh = refresh;
    h.refresh = refresh;
    var E = root.StructsEvents;
    (def.events || []).forEach(function (name) { if (E && E.listen) { try { E.listen(name, function () { refresh(); }); } catch (e) { /* no bus */ } } });
    if (root.StructsNeeds && root.StructsNeeds.on) root.StructsNeeds.on(function () { if (h.spec && h.spec.doors) { var n = root.StructsNeeds.count(); if (n !== h.spec.doors.needs) { h.spec.doors.needs = n; h.update(h.spec); } } });
    setInterval(refresh, def.every || 15000);
    Appliance.current = h;
    return refresh().then(function () { h.focusTitle(); return h; });
  }

  var Appliance = root.Appliance = {
    draw: draw,
    register: function (kind, def) { KINDS[kind] = def; return def; },
    kinds: KINDS,
    page: page,
    open: open,
    needsWords: needsWords,
    menu: menu,
    parts: function (host, p) { return parts(host, p); },
    current: null,
  };
})(typeof window !== 'undefined' ? window : this);
