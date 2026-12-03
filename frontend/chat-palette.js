// Comms — ⌘K: the Command palette, rooms first (P6-C; DESIGN §4, §7; B12:3).
//
// The same grammar as the game's and Command's ⌘K, drawn in this window:
// ROOM rows first (yours, then the ones you have not joined), then SUBJECTS —
// an id you type, with its verbs from StructsVerbs (↵ the Dossier, ⇧↵ the
// Dossier, ⌥1–⌥3 the bar's first three). A room takes MESSAGE; there is no
// Say. Comms cannot sign: a verb that signs opens the Dossier popped out
// beside the room, where its Ticket signs. Esc returns focus to the composer.
//
//   window.ChatPalette({ el, invoke, S, Chat, openRoom, openPing, openDossier, myId })
//     → { open(), close(), toggle(), isOpen(), rows() }
//
// Room names and ref titles are other people's words: textContent only.
(function () {
  'use strict';
  var ID_RE = /^\d{1,2}-\d{1,9}$/;
  var KIND_OF_CODE = { 0: 'guild', 1: 'player', 2: 'planet', 3: 'reactor', 4: 'substation', 5: 'struct', 9: 'fleet', 10: 'provider', 11: 'agreement' };
  var KIND_WORD = { guild: 'Guild', player: 'Player', planet: 'Planet', reactor: 'Reactor', substation: 'Substation', struct: 'Struct', fleet: 'Fleet', provider: 'Provider', agreement: 'Agreement' };
  var SECTION_WORD = { local: 'Local Net', galaxy: 'Galaxy Net', direct: 'Direct' };
  var SEP = ' · ';
  var MAX_ROOMS = 6;

  window.ChatPalette = function (ctx) {
    var el = ctx.el, invoke = ctx.invoke, S = ctx.S;
    var box = null, input = null, list = null;
    var rows = [], active = 0, seq = 0, refCache = {};

    function str(v) { return v == null ? '' : String(v); }
    function kindOfId(id) { var m = /^(\d{1,2})-/.exec(str(id)); return m ? (KIND_OF_CODE[Number(m[1])] || null) : null; }

    function build() {
      box = el('div', 'chat-palette');
      box.id = 'chat-palette';
      box.setAttribute('role', 'dialog');
      box.setAttribute('aria-label', 'Command palette');
      var lab = el('label', 'sui-input-text chat-palette-field');
      lab.appendChild(el('span', null, 'Search or command'));
      input = el('input');
      input.type = 'text';
      input.setAttribute('role', 'combobox');
      input.setAttribute('aria-expanded', 'true');
      input.setAttribute('aria-controls', 'chat-palette-list');
      input.setAttribute('autocomplete', 'off');
      lab.appendChild(input);
      box.appendChild(lab);
      list = el('div', 'chat-palette-list');
      list.id = 'chat-palette-list';
      list.setAttribute('role', 'listbox');
      box.appendChild(list);
      input.addEventListener('input', function () { active = 0; draw(); });
      input.addEventListener('keydown', onKey);
      // Inside the window's own frame, so it scales with it (main.css scales #menu-page-layout).
      (document.getElementById('menu-page-panel') || document.body).appendChild(box);
    }

    function roomRows(q) {
      var all = (S.rooms || []).filter(function (r) { return r && !r.system && !r.sim_match && !r.superseded; });
      var hit = all.filter(function (r) {
        if (!q) return true;
        var hay = (str(r.name) + ' ' + str(r.canonical_alias) + ' ' + str(r.topic)).toLowerCase();
        return hay.indexOf(q.toLowerCase()) !== -1;
      });
      // Joined first, then unread, then name — the room you are most likely after.
      hit.sort(function (a, b) {
        return (b.joined ? 1 : 0) - (a.joined ? 1 : 0) || (Number(b.unread) || 0) - (Number(a.unread) || 0)
          || str(a.name).toLowerCase().localeCompare(str(b.name).toLowerCase());
      });
      return hit.slice(0, MAX_ROOMS).map(function (r) {
        var sub = ['ROOM', SECTION_WORD[r.section] || null];
        if (!r.joined) { if (r.members) sub.push(r.members + ' members'); sub.push('not joined'); }
        return { type: 'room', room: r, title: str(r.name || r.room_id), sub: sub.filter(Boolean).join(SEP), unread: Number(r.unread) || 0 };
      });
    }

    function subjectRow(card, id) {
      var kind = (card && card.kind) || kindOfId(id);
      var V = window.StructsVerbs, P = window.StructsPing;
      var pal = { enter: 'dossier', alt: [] };
      if (V && V.palette && KIND_WORD[kind]) {
        var role = ctx.roleOf ? ctx.roleOf(card || { kind: kind, id: id }) : null;
        try { pal = V.palette(kind, { role: role, readOnly: false }); } catch (e) { /* the table has no such kind */ }
      }
      var title = P && P.titleOf ? P.titleOf(card, id) : (card && card.title ? str(card.title) : (KIND_WORD[kind] || id));
      var words = P && P.liveWords && card ? P.liveWords(card) : '';
      return { type: 'subject', id: id, kind: kind, card: card, title: title,
        sub: [KIND_WORD[kind] || null, words || null].filter(Boolean).join(SEP), alt: (pal.alt || []).slice(0, 3) };
    }

    function draw() {
      if (!box) return;
      var q = str(input.value).trim();
      rows = roomRows(q);
      var mine = ++seq;
      if (ID_RE.test(q) && kindOfId(q)) {
        rows.push(subjectRow(refCache[q] || null, q));
        if (!Object.prototype.hasOwnProperty.call(refCache, q)) {
          invoke('matrix_refs', { ids: [q] }).then(function (res) {
            refCache[q] = ((res && res.refs) || [])[0] || null;
            if (mine === seq) draw();
          }, function () { refCache[q] = null; });
        }
      }
      if (active >= rows.length) active = Math.max(0, rows.length - 1);
      paint();
    }

    function paint() {
      list.textContent = '';
      var groups = [['room', 'Rooms'], ['subject', 'Subjects']];
      var n = 0;
      groups.forEach(function (g) {
        var these = rows.filter(function (r) { return r.type === g[0]; });
        if (!these.length) return;
        var grp = el('div', 'chat-palette-group');
        grp.setAttribute('role', 'group');
        grp.setAttribute('aria-label', g[1]);
        grp.appendChild(el('div', 'sui-text-hint chat-palette-head', g[1]));
        these.forEach(function (r) {
          var i = rows.indexOf(r);
          var row = el('div', 'chat-palette-row' + (i === active ? ' chat-mod-active' : ''));
          row.setAttribute('role', 'option');
          row.setAttribute('aria-selected', i === active ? 'true' : 'false');
          row.setAttribute('data-type', r.type);
          var main = row.appendChild(el('div', 'chat-palette-main'));
          main.appendChild(el('span', 'sui-text-label-block', r.title));
          if (r.type === 'subject') main.appendChild(el('span', 'sui-text-hint', SEP + r.id));
          if (r.unread) main.appendChild(el('span', 'sui-badge chat-palette-unread', String(r.unread)));
          row.appendChild(el('div', 'sui-text-hint', r.sub));
          if (r.type === 'subject') {
            var keys = row.appendChild(el('div', 'sui-text-hint chat-palette-keys'));
            var parts = ['↵ Dossier'];
            r.alt.forEach(function (v, k) { parts.push('⌥' + (k + 1) + ' ' + v.label + (v.mark ? ' ' + v.mark : '')); });
            parts.push('⇧↵ Dossier');
            keys.textContent = parts.join('  ');
          }
          row.addEventListener('mousedown', function (e) { e.preventDefault(); active = i; run(r, 'enter'); });
          grp.appendChild(row);
          n++;
        });
        list.appendChild(grp);
      });
      if (!n) list.appendChild(el('div', 'sui-text-hint chat-palette-empty', 'Nothing by that name'));
      var cur = rows[active];
      input.setAttribute('aria-activedescendant', '');
      if (cur) input.setAttribute('aria-label', cur.title + ', ' + cur.sub + '. ' + (rows.indexOf(cur) + 1) + ' of ' + rows.length);
    }

    function verbRun(r, v) {
      if (!v) return;
      if (v.key === 'room' || v.key === 'message') { close(); invoke('matrix_open', { subject: r.id, draft: null }).catch(function () {}); return; }
      if (v.key === 'ping') { close(); if (ctx.openPing) ctx.openPing({ kind: r.kind, id: r.id, name: r.card && r.card.title || null }); return; }
      if (v.key === 'map') {
        close();
        var c = r.card || {};
        if (c.planet_id || c.fleet_id) { invoke('mcp_raid_view_open', { planetId: c.fleet_id ? null : (c.planet_id || r.id), fleetId: c.fleet_id || null }).catch(function () {}); return; }
      }
      close();
      if (ctx.openDossier) ctx.openDossier(r.kind, r.id, r.card && r.card.title || null);
    }

    function run(r, how) {
      if (!r) return;
      if (r.type === 'room') {
        close();
        if (ctx.openRoom) ctx.openRoom(r.room.room_id);
        return;
      }
      if (how && how.alt != null) { verbRun(r, r.alt[how.alt]); return; }
      close();
      if (ctx.openDossier) ctx.openDossier(r.kind, r.id, r.card && r.card.title || null);
    }

    function onKey(e) {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); var c = document.getElementById('chat-input'); if (c) c.focus(); return; }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (!rows.length) return;
        active = (active + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length;
        paint();
        return;
      }
      if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); run(rows[active], 'enter'); return; }
      var d = e.altKey ? (/^[1-3]$/.test(e.key) ? e.key : altDigit(e)) : null;
      if (d) { e.preventDefault(); var r = rows[active]; if (r && r.type === 'subject') run(r, { alt: Number(d) - 1 }); }
    }
    // ⌥1 on a Mac types ¡ — read the physical key too.
    function altDigit(e) { var m = /^Digit([1-3])$/.exec(e.code || ''); return e.altKey && m ? m[1] : null; }

    function open() {
      if (!box) build();
      box.classList.remove('hidden');
      input.value = '';
      active = 0;
      draw();
      input.focus();
    }
    function close() { if (box) box.classList.add('hidden'); }
    function isOpen() { return !!box && !box.classList.contains('hidden'); }

    var api = {
      open: open, close: close, isOpen: isOpen,
      toggle: function () { if (isOpen()) close(); else open(); },
      rows: function () { return rows.slice(); },
    };
    return api;
  };
})();
