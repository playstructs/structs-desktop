// StructsPing — the Ping Ticket, the card it lands as, and ACTING AS (P6-C;
// DESIGN §5c "Ping Ticket", §7; boards B12:1–6, K0 part 25).
//
// One Ticket wherever Ping is pressed: a Dossier, a ⌘K row, a feed line's ⋯
// (`Tell ‹room› ▸`), a ref's ⋯ in Comms. It signs nothing (Signs · none);
// Enter posts a `structs.ping` message (matrix/ping.rs) and the result line
// carries `Undo (Remove for everyone)` — a Matrix redaction. The card that
// lands in the room keeps reading its refs live.
//
//   StructsPing.KINDS                     [{key, label}] in Kind ▾ order
//   StructsPing.kindFor(subject)          the kind a subject's state names, or null
//   StructsPing.open(opts)                → Promise<handle>: the Ticket (Ticket.local)
//       opts.host      element the Ticket draws in (mounted kit-scoped by Ticket.mount)
//       opts.from      'comms' | 'dossier' | 'palette' | 'feed' | 'needs'
//       opts.subject   {kind, id, name?, dark?} fixed by the surface, or none
//       opts.kind      a kind to open on (else kindFor(subject), else Kind ▾ open)
//       opts.room      a room id to open Post in on (Comms: this room; Tell: that room)
//       opts.roomObject  the object the Comms room is for (a planet id), for rule (c)
//       opts.guildId   the Comms session key ('0-1' or '0-1#1-4127'); default: primary
//       opts.as        {name, id} for the header
//       opts.slot, opts.onOpen, opts.onClose, opts.onResult   as Ticket.local
//   StructsPing.inDossier(m, key)         the Ticket in a Command Dossier pane
//   StructsPing.card(m, ctx)              → the landed card for a message carrying `ping`
//   StructsPing.liveWords(card)           → the `.s2` words a ref reads live
//   StructsPing.tellRoom()                → {room, label, audience} | null (cached guild room)
//   StructsPing.warm()                    reads the guild room once (for Tell ‹room› ▸)
//   StructsPing.acting                    { announce(from, who), band(host, o) } (§7 Identity)
//
// SECURITY. Names, notes and room names are other players' words: every node
// is built with textContent / setAttribute; nothing read reaches innerHTML.
(function (root) {
  'use strict';
  if (root.StructsPing) return;
  var doc = root.document;
  var SEP = ' · ';

  var KINDS = [
    { key: 'raid_warning', label: 'Raid warning' },
    { key: 'need_power', label: 'Need power' },
    { key: 'cluster_call', label: 'Cluster call' },
    { key: 'target', label: 'Target' },
    { key: 'status', label: 'Status' },
  ];
  var MAX_REFS = 4;
  var ID_RE = /^\d{1,2}-\d{1,9}$/;
  var KIND_OF_CODE = { 0: 'guild', 1: 'player', 2: 'planet', 3: 'reactor', 4: 'substation', 5: 'struct', 6: 'allocation', 9: 'fleet', 10: 'provider', 11: 'agreement' };
  var KIND_WORD = { guild: 'Guild', player: 'Player', replicant: 'Player', planet: 'Planet', raid: 'Raid', reactor: 'Reactor',
    substation: 'Substation', struct: 'Struct', allocation: 'Allocation', fleet: 'Fleet', provider: 'Provider', agreement: 'Agreement' };

  function str(v) { return v == null ? '' : String(v); }
  function el(tag, cls, text) {
    var n = doc.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = String(text);
    return n;
  }
  function btn(cls, text) { var b = el('button', cls, text); b.type = 'button'; return b; }
  function invoke(cmd, args) {
    var T = root.__TAURI__;
    if (T && T.core && T.core.invoke) return T.core.invoke(cmd, args || {});
    return Promise.reject('no bridge');
  }
  function read(cmd, args) { return invoke(cmd, args).then(function (v) { return v; }, function () { return null; }); }
  function labelOf(kind) { for (var i = 0; i < KINDS.length; i++) if (KINDS[i].key === kind) return KINDS[i].label; return null; }
  function kindOfId(id) { var m = /^(\d{1,2})-/.exec(str(id)); return m ? (KIND_OF_CODE[Number(m[1])] || null) : null; }
  function guildOf(key) { return str(key).split('#')[0] || null; }

  /* (b) the kind a subject's state names: a substation with dark members →
   * Need power; a live raid on us → Raid warning; a losing race → Cluster call. */
  function kindFor(s) {
    if (!s) return null;
    if (s.kind === 'substation' && Number(s.dark) > 0) return 'need_power';
    if (s.kind === 'raid' && s.side === 'defender') return 'raid_warning';
    if (s.kind === 'raid' && s.losing) return 'cluster_call';
    return null;
  }

  // ── Names and the live words a ref reads ──────────────────────────────────
  var LIVE = {};          // Last successful reading and most recent attempt, per object.
  var pendingReads = new Map();
  var LIVE_MS = 30000;
  function titleOf(card, id) {
    var t = str(card && card.title).trim();
    var word = KIND_WORD[(card && card.kind) || kindOfId(id)] || '';
    // "Substation 4-7" says nothing the id does not: the kind word stands.
    if (!t || t === word + ' ' + id) return word || id;
    return t;
  }
  function liveWords(card) {
    if (!card) return '';
    switch (card.kind) {
      case 'substation': {
        var w = [];
        if (card.load_text && card.capacity_text) w.push(card.load_text + ' of ' + card.capacity_text);
        if (card.connections != null) w.push(card.connections + (Number(card.connections) === 1 ? ' connection' : ' connections'));
        return w.join(SEP);
      }
      case 'guild': {
        var st = card.stats || {};
        return [st.capacity_text ? st.capacity_text + ' in' : null, st.members_text ? st.members_text + ' members' : null].filter(Boolean).join(SEP);
      }
      case 'planet':
        return [card.raided ? 'raided' : null, card.shield != null ? 'shield ' + card.shield : null, card.ore_text ? card.ore_text + ' ore' : null].filter(Boolean).join(SEP);
      case 'fleet':
        return [card.away ? 'away' : 'at home', card.location || null].filter(Boolean).join(SEP);
      case 'struct':
        if (card.destroyed) return 'destroyed';
        return [card.health != null && card.max_health != null ? 'HP ' + card.health + ' of ' + card.max_health : null, card.online ? 'online' : 'offline'].filter(Boolean).join(SEP);
      default:
        return (card.rows || []).filter(function (r) { return r && r.value; }).map(function (r) { return r.label + ' ' + r.value; }).join(SEP);
    }
  }
  function fetchLive(ids, force) {
    var unique = Array.from(new Set((ids || []).filter(function (id) { return ID_RE.test(str(id)); })));
    var now = Date.now(), pending = pendingReads, waits = new Set(), want = [];
    unique.forEach(function (id) {
      if (pending.has(id)) waits.add(pending.get(id));
      else if (force || !LIVE[id] || now - LIVE[id].checked >= LIVE_MS) want.push(id);
    });
    // matrix_refs resolves at most eight IDs per call. Read successive batches
    // in order so a long room history cannot flood the bridge on refresh.
    var tail = Promise.resolve();
    while (want.length) {
      let batch = want.splice(0, 8);
      tail = tail.then(function () { return read('matrix_refs', { ids: batch }); }).then(function (res) {
        if (pending !== pendingReads) return;
        var checked = Date.now(), cards = new Map();
        if (Array.isArray(res && res.refs)) res.refs.forEach(function (card) {
          if (card && !card.error) cards.set(card.id, card);
        });
        batch.forEach(function (id) {
          var card = cards.get(id), previous = LIVE[id];
          LIVE[id] = { card: card || (previous && previous.card), at: card ? checked : previous && previous.at,
            checked: checked, unavailable: !card };
        });
      }).finally(function () { batch.forEach(function (id) { pending.delete(id); }); });
      batch.forEach(function (id) { pending.set(id, tail); });
      waits.add(tail);
    }
    return Promise.all(Array.from(waits)).then(function () { return waits.size > 0; });
  }
  function nameOf(ref) {
    var c = LIVE[ref.id] && LIVE[ref.id].card;
    var n = str(ref.name).trim();
    // A name that only restates the kind and the id ("Substation 4-7") says nothing.
    if (n && n !== (KIND_WORD[ref.kind] || '') + ' ' + ref.id && n !== ref.id) return n;
    return titleOf(c, ref.id);
  }
  // `‹name› · ‹id›`, the id muted (the kit's / chat's `.id`).
  function named(ref, idCls) {
    var s = el('span');
    s.appendChild(doc.createTextNode(nameOf(ref) + SEP));
    s.appendChild(el('span', idCls || 'id', ref.id));
    return s;
  }

  // ── Where a ping goes, and who you are ────────────────────────────────────
  var guildRoom = null, warmP = null;
  function warm(guildId) {
    if (warmP) return warmP;
    warmP = read('matrix_ping_rooms', { guild_id: guildId || null, subject: null, here: null }).then(function (r) {
      var g = ((r && r.rooms) || []).filter(function (x) { return x && x.kind === 'guild'; })[0];
      guildRoom = g || null;
      return guildRoom;
    });
    return warmP;
  }
  function whoAmI(o) {
    if (o.as && o.as.id) return Promise.resolve(o.as);
    return read('mcp_roster').then(function (r) {
      var rows = (r && r.rows) || [];
      var me = window.StructsRef.primary(rows) || rows[0];
      return me ? { id: str(me.player_id), name: window.StructsRef.playerName(me) || str(me.player_id) } : null;
    });
  }

  /* (c) what a chosen kind fills by rule. Answers {subject?, picks?, refs?}. */
  function fillFor(kind, o, me) {
    var obj = o.roomObject && ID_RE.test(o.roomObject) ? o.roomObject : null;
    var subs = function () {
      return read('terminal_substations').then(function (d) {
        var list = ((d && d.substations) || []).filter(function (s) { return s && s.id && (s.guild_owned || s.owner === (d && d.guild_id)); });
        list.sort(function (a, b) { return (Number(b.load_mw) / (Number(b.capacity_mw) || 1)) - (Number(a.load_mw) / (Number(a.capacity_mw) || 1)); });
        return { guild: d && d.guild_id ? str(d.guild_id) : guildOf(o.guildId), subs: list.map(function (s) { return { kind: 'substation', id: str(s.id) }; }) };
      });
    };
    if (kind === 'need_power') {
      if (obj && kindOfId(obj) === 'planet') {
        return fetchLive([obj]).then(function () {
          var c = LIVE[obj] && LIVE[obj].card;
          var owner = c && (c.owner && c.owner.id ? c.owner : c.owner_ref);
          return owner && owner.id ? { subject: { kind: 'player', id: str(owner.id), name: owner.name ? str(owner.name) : null } } : { picks: [] };
        });
      }
      return subs().then(function (g) {
        var picks = g.subs.slice(0, 3);
        if (me) picks.push({ kind: 'player', id: me.id, name: me.name, you: true });
        return { picks: picks };
      });
    }
    if (kind === 'raid_warning') {
      if (obj) return Promise.resolve({ subject: { kind: kindOfId(obj) === 'fleet' ? 'fleet' : 'planet', id: obj } });
      return Promise.resolve({ picks: [] });
    }
    if (kind === 'cluster_call') {
      return read('mcp_raids').then(function (d) {
        var live = ((d && d.raids) || []).filter(function (r) { return r && r.live; });
        return { picks: live.map(function (r) { return { kind: 'raid', id: str(r.planet_id) }; }).slice(0, 4) };
      });
    }
    if (kind === 'status') {
      return subs().then(function (g) {
        var refs = g.subs.slice(0, MAX_REFS - 1);
        if (g.guild) refs.push({ kind: 'guild', id: g.guild });
        return { refs: refs };
      });
    }
    return Promise.resolve({ picks: [] });   // Target: an empty pick
  }

  // ── The Ticket ────────────────────────────────────────────────────────────
  function open(o) {
    o = Object.assign({}, o || {});
    // Command acting as another identity (the ACTING AS band) posts as it.
    var acting = root.StructsPing && root.StructsPing.actingAs;
    if (!o.guildId && !o.as && acting && acting.id) { o.as = { id: acting.id, name: acting.name }; o.guildId = '#' + acting.id; }
    var T = root.Ticket;
    if (!T || !T.local || !o.host) return Promise.reject('no Ticket');
    var st = {
      kind: o.kind || kindFor(o.subject) || null,
      fixed: o.subject && o.subject.id ? { kind: o.subject.kind, id: str(o.subject.id), name: o.subject.name || null } : null,
      subject: null, picks: [], refs: [], note: '',
      rooms: [], me: null, gen: 0,
      // The room the surface names (Comms: this room; Tell: that room) stands until the list lands.
      room: o.room ? { room: o.room, label: o.roomLabel || o.room, audience: o.roomAudience || '', kind: 'here' } : null,
    };
    st.subject = st.fixed;
    var t = null;
    var parts = {};

    function roomsFor() {
      if (o.thread) { drawPostIn(); return Promise.resolve(); }
      var subj = st.subject ? { kind: st.subject.kind, id: st.subject.id } : null;
      return read('matrix_ping_rooms', { guild_id: o.guildId || null, subject: subj, here: o.from === 'comms' ? (o.room || null) : null }).then(function (r) {
        var list = ((r && r.rooms) || []).filter(function (x) { return x && x.room; });
        // A Tell ‹room› ▸ or a Comms room names its room even before sync lists it.
        if (o.room && !list.some(function (x) { return x.room === o.room; })) list.unshift({ room: o.room, label: o.roomLabel || o.room, audience: o.roomAudience || '', kind: 'here' });
        st.rooms = list;
        var pickRoom = function () {
          var same = st.room && list.filter(function (x) { return x.room === st.room.room; })[0];
          if (same) return same;
          var by = function (k) { return list.filter(function (x) { return x.kind === k; })[0]; };
          if (o.room) return list.filter(function (x) { return x.room === o.room; })[0];
          // Settled: a planet's window, Dossier or room → its room; the officer path → the guild's.
          var planetish = st.subject && (st.subject.kind === 'planet' || st.subject.kind === 'fleet' || st.subject.kind === 'raid');
          if (planetish && o.from === 'dossier') return by('object') || by('guild') || list[0];
          return by('here') || by('guild') || list[0];
        };
        st.room = pickRoom() || null;
        drawPostIn();
      });
    }

    function subjectOwnRoom() {
      return !!(st.subject && st.room && st.room.kind !== 'guild' && o.roomObject && st.subject.id === o.roomObject);
    }

    function planParts() {
      if (!st.kind) return null;
      var p = ['Post ' + labelOf(st.kind)];
      if (st.kind === 'status') {
        if (!st.refs.length) return null;
        p.push(SEP + st.refs.length + (st.refs.length === 1 ? ' ref' : ' refs'));
      } else {
        if (!st.subject) return null;
        if (!subjectOwnRoom()) p.push(SEP, named(st.subject));
      }
      if (!st.room) return null;
      p.push(SEP + (o.thread ? 'to thread in ' : 'to ') + st.room.label + (st.room.audience ? SEP + st.room.audience : ''));
      return p;
    }

    function drawKind(box) {
      var fld = box.appendChild(el('div', 'fld'));
      var lab = fld.appendChild(el('label', null, 'Kind'));
      var pick = fld.appendChild(btn('pick pg-kind'));
      pick.id = 'pg-kind-' + Math.random().toString(36).slice(2, 8);
      lab.htmlFor = pick.id;
      pick.setAttribute('aria-haspopup', 'menu');
      var menu = fld.appendChild(el('div', 'menu pg-kind-menu hidden'));
      menu.setAttribute('role', 'menu');
      menu.setAttribute('aria-label', 'Kind');
      KINDS.forEach(function (k) {
        var it = menu.appendChild(btn(null, k.label));
        it.setAttribute('role', 'menuitemradio');
        it.setAttribute('data-kind', k.key);
        it.addEventListener('click', function () { chooseKind(k.key); });
      });
      parts.kind = { pick: pick, menu: menu };
      paintKind();
      wireMenu(pick, menu, function (it) { chooseKind(it.getAttribute('data-kind')); });
    }
    function paintKind() {
      var k = parts.kind;
      if (!k) return;
      k.pick.textContent = (st.kind ? labelOf(st.kind) : 'Kind') + ' ▾';
      k.pick.setAttribute('aria-label', 'Kind, ' + (st.kind ? labelOf(st.kind) + ', ' : '') + 'menu, ' + KINDS.length + ' items');
      [].forEach.call(k.menu.children, function (it) {
        var on = it.getAttribute('data-kind') === st.kind;
        it.setAttribute('aria-checked', on ? 'true' : 'false');
        it.classList.toggle('on', on);
      });
    }
    function wireMenu(pick, menu, choose) {
      var show = function (on) {
        menu.classList.toggle('hidden', !on);
        pick.setAttribute('aria-expanded', on ? 'true' : 'false');
        if (on) {
          t.menuOpen = function () { return !menu.classList.contains('hidden'); };
          t.closeMenu = function () { show(false); pick.focus(); };
          var sel = menu.querySelector('[aria-checked="true"]') || menu.querySelector('[role^="menuitem"]');
          if (sel) sel.focus();
        }
      };
      pick.setAttribute('aria-expanded', 'false');
      pick._show = show;
      pick.addEventListener('click', function () { show(menu.classList.contains('hidden')); });
      pick.addEventListener('keydown', function (e) {
        if (e.key === ' ' || e.key === 'ArrowDown' || e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); show(true); }
      });
      menu.addEventListener('keydown', function (e) {
        var items = [].slice.call(menu.querySelectorAll('[role^="menuitem"]'));
        var i = items.indexOf(e.target);
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault(); e.stopPropagation();
          var j = (i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
          if (items[j]) items[j].focus();
        } else if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault(); e.stopPropagation();
          if (items[i]) choose(items[i]);
        } else if (e.key === 'Escape') {
          e.preventDefault(); e.stopPropagation();
          show(false); pick.focus();
        }
      });
    }

    function chooseKind(k) {
      if (parts.kind && parts.kind.pick._show) parts.kind.pick._show(false);
      if (!labelOf(k)) return;
      var gen = ++st.gen;
      st.kind = k;
      paintKind();
      var fill = st.fixed && k !== 'status' ? Promise.resolve({ subject: st.fixed }) : fillFor(k, o, st.me);
      return fill.then(function (f) {
        if (gen !== st.gen || t.closed) return;
        f = f || {};
        if (k === 'status') { st.refs = (f.refs || []).slice(0, MAX_REFS); st.subject = null; st.picks = []; }
        else { st.refs = []; st.picks = f.picks || []; st.subject = f.subject || (st.picks[0] || null); }
        return fetchLive([].concat(st.refs, st.picks, st.subject ? [st.subject] : []).map(function (r) { return r.id; }))
          .then(function () { if (gen === st.gen && !t.closed) { drawBody(); return roomsFor().then(function () { return t.update(); }).then(focusAfterKind); } });
      });
    }
    function focusAfterKind() {
      var f = parts.note;
      if (f) f.focus();
    }

    function drawBody() {
      var box = parts.body;
      if (!box) return;
      box.textContent = '';
      if (st.kind === 'status') return drawRefs(box);
      if (!st.kind && !st.fixed) return;
      if (st.fixed) {
        var dl = box.appendChild(el('dl', 'eff'));
        var d = dl.appendChild(el('div'));
        d.appendChild(el('dt', null, 'Subject'));
        var dd = d.appendChild(el('dd'));
        dd.appendChild(named(st.fixed));
        var w = liveWords(LIVE[st.fixed.id] && LIVE[st.fixed.id].card);
        if (w) dd.appendChild(el('span', 's2', ' ' + w));
        return;
      }
      // A chosen subject is a real input: a pick of what the rule found, and the id itself.
      var fld = box.appendChild(el('div', 'fld'));
      var lab = fld.appendChild(el('label', null, 'Subject'));
      if (st.picks.length) {
        var pick = fld.appendChild(btn('pick pg-subject'));
        pick.setAttribute('aria-haspopup', 'menu');
        var menu = fld.appendChild(el('div', 'menu hidden'));
        menu.setAttribute('role', 'menu');
        menu.setAttribute('aria-label', 'Subject');
        st.picks.forEach(function (p) {
          var it = menu.appendChild(btn(null));
          it.setAttribute('role', 'menuitemradio');
          it.setAttribute('data-id', p.id);
          var on = st.subject && st.subject.id === p.id;
          it.setAttribute('aria-checked', on ? 'true' : 'false');
          if (on) it.classList.add('on');
          if (p.you) it.appendChild(doc.createTextNode('you' + SEP));
          it.appendChild(named(p));
          it.addEventListener('click', function () { setSubject(p); });
        });
        var paint = function () {
          pick.textContent = '';
          if (st.subject) pick.appendChild(named(st.subject)); else pick.appendChild(doc.createTextNode('Subject'));
          pick.appendChild(doc.createTextNode(' ▾'));
        };
        paint();
        pick.id = 'pg-subj-' + Math.random().toString(36).slice(2, 8);
        lab.htmlFor = pick.id;
        wireMenu(pick, menu, function (it) { var id = it.getAttribute('data-id'); setSubject(st.picks.filter(function (p) { return p.id === id; })[0]); });
      }
      var inp = fld.appendChild(el('input', 'inp pg-subject-id'));
      inp.type = 'text';
      inp.setAttribute('inputmode', 'text');
      inp.setAttribute('aria-label', 'Subject id');
      inp.setAttribute('autocomplete', 'off');
      if (!st.picks.length) { inp.id = 'pg-subj-in-' + Math.random().toString(36).slice(2, 8); lab.htmlFor = inp.id; }
      inp.value = st.subject ? st.subject.id : '';
      inp.addEventListener('change', function () { typedSubject(inp.value); });
      inp.addEventListener('keydown', function (e) { if (e.key === 'Enter' && inp.value.trim() !== (st.subject ? st.subject.id : '')) { e.preventDefault(); e.stopPropagation(); typedSubject(inp.value); } });
    }
    function typedSubject(v) {
      v = str(v).trim();
      if (!ID_RE.test(v) || !kindOfId(v)) { st.subject = null; t.update(); return; }
      setSubject({ kind: kindOfId(v), id: v });
    }
    function setSubject(p) {
      if (!p) return;
      st.subject = { kind: p.kind, id: p.id, name: p.name || null };
      fetchLive([p.id]).then(function () { drawBody(); return roomsFor(); }).then(function () { return t.update(); });
    }

    function drawRefs(box) {
      var fld = box.appendChild(el('div', 'fld'));
      fld.appendChild(el('label', null, 'Refs'));
      var list = fld.appendChild(el('div', 'pg-refs'));
      list.setAttribute('role', 'list');
      st.refs.forEach(function (r, i) {
        var row = list.appendChild(el('div', 'row nw'));
        row.setAttribute('role', 'listitem');
        var who = row.appendChild(el('div', 'who'));
        who.appendChild(el('span', 't')).appendChild(named(r));
        var w = liveWords(LIVE[r.id] && LIVE[r.id].card);
        if (w) who.appendChild(el('span', 's2', w));
        var x = row.appendChild(btn('lb', '×'));
        x.setAttribute('aria-label', 'Remove ' + nameOf(r) + ' ' + r.id);
        x.addEventListener('click', function () { st.refs.splice(i, 1); drawBody(); t.update(); });
      });
      if (st.refs.length < MAX_REFS) {
        var add = fld.appendChild(el('input', 'inp pg-ref-add'));
        add.type = 'text';
        add.setAttribute('aria-label', '+ Ref');
        add.setAttribute('placeholder', '+ Ref');
        add.setAttribute('autocomplete', 'off');
        add.addEventListener('keydown', function (e) {
          if (e.key !== 'Enter') return;
          var v = add.value.trim();
          if (!v) return;
          e.preventDefault(); e.stopPropagation();
          if (!ID_RE.test(v) || !kindOfId(v) || st.refs.some(function (r) { return r.id === v; })) return;
          st.refs.push({ kind: kindOfId(v), id: v });
          fetchLive([v]).then(function () { drawBody(); t.update(); var a = parts.body.querySelector('.pg-ref-add'); if (a) a.focus(); });
        });
      }
    }

    function drawPostIn() {
      var fld = parts.postIn;
      if (!fld) return;
      fld.textContent = '';
      if (o.thread) {
        fld.appendChild(el('strong', null, 'Thread in ' + st.room.label));
        var context = fld.appendChild(el('small', null, o.thread.actor + SEP + (o.thread.excerpt || o.thread.root)));
        context.title = o.thread.root;context.style.overflowWrap = 'anywhere';
        return;
      }
      var lab = fld.appendChild(el('label', null, 'Post in'));
      var pick = fld.appendChild(btn('pick pg-room'));
      pick.id = 'pg-room-' + Math.random().toString(36).slice(2, 8);
      lab.htmlFor = pick.id;
      pick.setAttribute('aria-haspopup', 'menu');
      var words = st.room ? st.room.label + (st.room.audience ? SEP + st.room.audience : '') : 'no room';
      pick.textContent = words + ' ▾';
      pick.setAttribute('aria-label', 'Post in, ' + words + ', menu');
      var menu = fld.appendChild(el('div', 'menu hidden'));
      menu.setAttribute('role', 'menu');
      menu.setAttribute('aria-label', 'Post in');
      st.rooms.forEach(function (r) {
        var it = menu.appendChild(btn(null, r.label + (r.audience ? SEP + r.audience : '')));
        it.setAttribute('role', 'menuitemradio');
        it.setAttribute('data-room', r.room);
        var on = st.room && st.room.room === r.room;
        it.setAttribute('aria-checked', on ? 'true' : 'false');
        if (on) it.classList.add('on');
      });
      var direct = menu.appendChild(btn(null, 'Direct ▸'));
      direct.setAttribute('role', 'menuitem');
      direct.setAttribute('data-direct', '');
      var dIn = null;
      var choose = function (it) {
        if (it.hasAttribute('data-direct')) {
          pick._show(false);
          if (!dIn) {
            dIn = fld.appendChild(el('input', 'inp pg-direct'));
            dIn.type = 'text';
            dIn.setAttribute('aria-label', 'Direct, a player');
            dIn.setAttribute('placeholder', 'Direct');
            dIn.setAttribute('autocomplete', 'off');
            dIn.addEventListener('keydown', function (e) {
              if (e.key !== 'Enter') return;
              var v = dIn.value.trim();
              if (!v) return;
              e.preventDefault(); e.stopPropagation();
              // r24 6E: Direct is a second room beside Post in (one act, both rooms).
              if (st.room) st.direct = { room: v, label: 'Direct' + SEP + v, audience: '', kind: 'direct' };
              else st.room = { room: v, label: 'Direct' + SEP + v, audience: '', kind: 'direct' };
              drawPostIn();
              t.update();
            });
          }
          dIn.focus();
          return;
        }
        var id = it.getAttribute('data-room');
        st.room = st.rooms.filter(function (r) { return r.room === id; })[0] || st.room;
        pick._show(false);
        drawPostIn();
        t.update();
        var np = parts.postIn.querySelector('.pg-room');
        if (np) np.focus();
      };
      [].forEach.call(menu.children, function (it) { it.addEventListener('click', function () { choose(it); }); });
      wireMenu(pick, menu, choose);
      // r24 6E: the second room, with its own remove.
      if (st.direct) {
        var also = fld.appendChild(el('span', 'pg-also'));
        also.appendChild(doc.createTextNode('+ ' + st.direct.label + ' '));
        var x = also.appendChild(btn('lb', '×'));
        x.setAttribute('aria-label', 'Remove ' + st.direct.label);
        x.addEventListener('click', function () { st.direct = null; drawPostIn(); t.update(); });
      }
    }

    return whoAmI(o).then(function (me) {
      st.me = me;
      var first = st.kind;
      var opened = T.local(o.host, {
        act: 'ping',
        title: 'Ping',
        as: me ? { name: me.name, id: me.id } : null,
        slot: o.slot,
        onOpen: function (h) { t = h; if (o.onOpen) o.onOpen(h); },
        onClose: o.onClose,
        onResult: o.onResult,
        focus: first ? '.pg-kind' : '.pg-kind-menu [role="menuitemradio"]',
        fields: function (box, h) {
          t = h;
          h.root.setAttribute('data-ping', '');
          drawKind(box);
          parts.body = box.appendChild(el('div', 'col pg-body'));
          var nf = box.appendChild(el('div', 'fld'));
          var nl = nf.appendChild(el('label', null, 'Note'));
          var note = parts.note = nf.appendChild(el('input', 'inp pg-note'));
          note.type = 'text';
          note.id = 'pg-note-' + Math.random().toString(36).slice(2, 8);
          note.setAttribute('autocomplete', 'off');
          note.setAttribute('maxlength', '280');
          nl.htmlFor = note.id;
          note.value = '';    // never pre-filled
          note.addEventListener('input', function () { st.note = note.value; });
          // Post in sits directly above the plan, after Signs.
          var pin = parts.postIn = el('div', 'fld pg-postin');
          if (h.effectEl && h.effectEl.parentNode) h.effectEl.parentNode.insertBefore(pin, h.effectEl.nextSibling);
          else box.appendChild(pin);
          drawBody();
          drawPostIn();
          if (!first) { var k = parts.kind; k.menu.classList.remove('hidden'); k.pick.setAttribute('aria-expanded', 'true'); h.menuOpen = function () { return !k.menu.classList.contains('hidden'); }; h.closeMenu = function () { k.pick._show(false); k.pick.focus(); }; }
        },
        preview: function () {
          var p = planParts();
          return { effect: [], signs: 'none', plan: p || 'Post', plain: !p, na: !p };
        },
        apply: function () {
          var p = planParts();
          if (!p) return Promise.reject('choose what to post');
          var args = {
            guild_id: o.guildId || null,
            room: st.room.room,
            kind: st.kind,
            subject: st.kind === 'status' ? null : { kind: st.subject.kind, id: st.subject.id },
            refs: st.kind === 'status' ? st.refs.map(function (r) { return { kind: r.kind, id: r.id }; }) : [],
            words: str(st.note).trim(),
          };
          var room = st.room, kind = st.kind, subj = st.subject, nrefs = st.refs.length, also = st.direct;
          if (also && also.room !== room.room) args.rooms = [also.room];
          if (o.thread) {
            if (!o.thread.current()) return Promise.reject('Reopen the thread before posting.');
            if (st.threadSubmitted) return Promise.reject('Check the thread before posting again.');
            st.threadSubmitted = true;
            args.expected_actor = o.thread.actor;
            args.thread_root = o.thread.root;
          }
          return invoke(o.thread ? 'matrix_thread_ping_post' : 'matrix_ping_post', args).then(function (res) {
            if (o.thread) {
              if (res?.posted === false) { st.threadSubmitted = false; throw Error(res.reason || 'Thread unavailable.'); }
              if (!res?.event_id || res.thread_root !== o.thread.root || res.room_id !== o.room || res.guild_id !== o.guildId)
                throw Error('Post unconfirmed. Check the thread before posting again.');
            }
            var what = kind === 'status' ? [SEP + nrefs + (nrefs === 1 ? ' ref' : ' refs')] : [SEP, named(subj)];
            var words = [(o.thread ? 'Posted to thread in ' : 'Posted to ') + room.label + (args.rooms ? ' and ' + also.label : '') + SEP + labelOf(kind)].concat(what);
            return {
              words: words,
              about: 'Posted to ' + room.label + ', ' + labelOf(kind),
              undoLabel: 'Undo (Remove for everyone)',
              posted: res,
              undo: function () {
                var all = (res && res.posted) || [{ room_id: (res && res.room_id) || room.room, event_id: res && res.event_id }];
                return Promise.all(all.map(function (p) { return invoke('matrix_ping_redact', { guild_id: o.guildId || null, room: p.room_id, event_id: p.event_id }); }))
                  .then(function () { return { words: ['Removed for everyone' + SEP + labelOf(kind)].concat(what) }; });
              },
            };
          });
        },
      });
      return Promise.resolve(opened).then(function (h) {
        t = h;
        if (first) return chooseKindQuiet(first).then(function () { return h; });
        return roomsFor().then(function () { return h.update(); }).then(function () { return h; });
      });
    });

    function chooseKindQuiet(k) {
      return Promise.resolve(chooseKind(k)).then(function () {
        if (parts.kind && parts.kind.pick && !t.closed) parts.kind.pick.focus();
      });
    }
  }

  /* The Ticket in a Command Dossier pane (B12:2): it takes the pane below the
   * header; Cancel gives vitals, tabs and bar back; the result sits under the
   * vitals with focus (2b). */
  function inDossier(m, extra) {
    var host = m && m._host;
    if (!host) return Promise.reject('no pane');
    var covered = [].slice.call(host.children).filter(function (c) { return !c.classList.contains('pnl-h') && !c.classList.contains('dos-h'); });
    var box = host.appendChild(el('div', 'pnl-b tk-host'));
    var restore = function () { covered.forEach(function (c) { c.classList.remove('hidden'); }); };
    var dark = 0;
    [].forEach.call(host.querySelectorAll('.dos-v, .vit'), function (v) { var x = /(\d+) dark\b/.exec(v.textContent || ''); if (x) dark = Math.max(dark, Number(x[1])); });
    var kind = m.kind === 'raid' ? 'raid' : m.kind;
    return open(Object.assign({
      host: box, from: 'dossier',
      subject: { kind: kind, id: str(m.id).replace(/^raid:/, ''), name: m.title && m.title !== str(m.id) ? str(m.title) : null, dark: dark, side: m.side || null },
      onOpen: function () { covered.forEach(function (c) { c.classList.add('hidden'); }); },
      onClose: function (why) { if (box.parentNode) box.parentNode.removeChild(box); if (why !== 'result') restore(); },
      slot: function () {
        restore();
        var v = host.querySelector('.dos-v');
        var slot = el('div', 'tk-res');
        if (v && v.parentNode) v.parentNode.insertBefore(slot, v.nextSibling); else host.appendChild(slot);
        return slot;
      },
      onResult: function (line) { if (line && line.focus) line.focus(); },
    }, extra || {})).catch(function (e) { restore(); if (box.parentNode) box.parentNode.removeChild(box); throw e; });
  }

  // ── The landed card (Comms, B12:2r / 5 / 6) ───────────────────────────────
  var timer = null;
  var cardCtxs = [];
  function hhmm(ts) { var d = new Date(Number(ts) || Date.now()); return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); }
  function age(ms) {
    var s = Math.max(0, Math.round(ms / 1000));
    if (s < 5) return 'now';
    if (s < 90) return s + ' s';
    return Math.round(s / 60) + ' min';
  }
  function refsOfPing(p) {
    if (!p) return [];
    var candidates = (p.subject ? [p.subject] : []).concat(Array.isArray(p.refs) ? p.refs : []);
    var seen = new Set();
    return candidates.filter(function (r) {
      if (!r || !r.id || seen.has(r.id)) return false;
      seen.add(r.id); return true;
    }).map(function (r) { return { kind: r.kind, id: str(r.id) }; });
  }
  function hasFallback(message) {
    var p = message.ping;
    var rally = p.kind === 'rally';
    var label = rally ? 'Rally' : labelOf(p.kind);
    var ids = rally ? [p.raid?.planet, p.home].filter(Boolean) : refsOfPing(p).map(ref => ref.id);
    return !!label && message.body === [label, ids.join(', '), p.note].filter(Boolean).join(SEP);
  }
  function tick() {
    var ids = [];
    cardCtxs = cardCtxs.filter(function (c) { return c.node && c.node.isConnected !== false && doc.contains(c.node); });
    cardCtxs.forEach(function (c) { ids = ids.concat(c.ids); });
    if (!ids.length) { clearInterval(timer); timer = null; return; }
    fetchLive(ids, true).then(function () {
      var seen = {};
      cardCtxs.forEach(function (c) { if (c.render && !seen[c.key]) { seen[c.key] = 1; c.render(); } });
    });
  }
  /* ctx: { el?, refUnfurl(card, key), invoke?, render(), roomId, guildId, myId, openDossier(kind, id, name) } */
  // ── r24 6E · the rally card (C1:2c): rows, the four answers, who answered ──
  // A rally lands once, in the guild's private room. Its rows read live like a
  // ping's; its answers are reactions in the game's art. Defending and Raiding
  // are posted only by their acts (shown as tallies); Contributing and Can't
  // are buttons named by their action. The tally counts guild members only and
  // names only those who acted; Can't is a count (mcp_rally_tally, Rust).
  var ANSWERS = [
    { key: ':defending:', word: 'Defending', art: 'img/sui/icon/icon-defending.png', act: true },
    { key: ':raiding:', word: 'Raiding', art: 'img/journal/fleet.png', act: true },
    { key: ':contributing:', word: 'Contributing', art: 'img/journal/extractor-icon.png', button: true },
    { key: ':cant:', word: 'Can\u2019t', art: 'img/sui/icon/icon-energy-deactivated.png', button: true },
  ];
  function mapAction(box, ref, label, warningRoute) {
    if (!root.StructsChatMapAction || !ref) return;
    var planet = (ref.kind === 'raid' || ref.kind === 'planet') && /^2-\d{1,9}$/.test(ref.id);
    var fleet = ref.kind === 'fleet' && /^9-\d{1,9}$/.test(ref.id);
    var unit = ref.kind === 'struct' && /^5-\d{1,9}$/.test(ref.id);
    if (!planet && !fleet && !unit) return;
    var actions = box.querySelector('.chat-ping-maps') || box.appendChild(el('div', 'chat-ping-actions chat-ping-maps'));
    root.StructsChatMapAction(actions, ref.id, invoke, label, warningRoute);
    if (!planet) return;
    var route = 'spectator/planet/' + ref.id + '/guards';
    if (root.__BOARD_WEB__) {
      var link = actions.appendChild(el('a', 'chat-ref-action', 'Inspect planet defences'));
      link.href = 'console/index.html#' + route;
    } else if (root.__TAURI__?.core?.invoke) {
      var control = actions.appendChild(btn('chat-ref-action', 'Inspect planet defences'));
      var feedback = actions.appendChild(el('span', 'sui-text-hint')); feedback.setAttribute('role', 'status');
      control.onclick = async function (event) {
        event.stopPropagation(); if (control.disabled) return;
        control.disabled = true; feedback.textContent = '';
        try { await invoke('open_console_window', {route:route}); }
        catch { feedback.textContent = 'Could not open planet defences. Try again.'; }
        finally { control.disabled = false; }
      };
    }
  }
  function rallyCard(m, ctx) {
    var p = m.ping;
    var refs = [{ kind: 'planet', id: str(p.raid && p.raid.planet) }];
    if (p.home) refs.push({ kind: 'planet', id: str(p.home) });
    var box = card(Object.assign({}, m, { ping: { kind: 'status', refs: refs, note: p.note } }), ctx);
    if (!box) return null;
    box.setAttribute('data-ping', 'rally');
    box.setAttribute('aria-label', 'Rally, ' + str(m.sender_name || '') + ', ' + refs.length + ' refs');
    var k = box.querySelector('.chat-ping-kind');
    if (k) k.textContent = 'Rally';
    var asks = (p.asks || []).map(function (a) { return a === 'raid' ? 'Raid ' + str(p.home) + ' (a claim)' : a === 'contribute' ? 'Contribute' : 'Watch'; });
    if (asks.length) box.appendChild(el('div', 'chat-ping-asks sui-text-hint', 'asks: ' + asks.join(SEP)));
    mapAction(box, refs[0]);
    if (ctx && (ctx.directRoom || (p.guild_event_id && p.guild_event_id !== m.event_id))) {
      var origin = root.StructsRallyOrigin && root.StructsRallyOrigin(p, ctx.guildId, ctx.roomId, ctx.rallyRoom);
      if (origin) {
        if (root.__BOARD_WEB__) {
          var link = box.appendChild(el('a', 'chat-ref-action', origin.label));
          link.href = 'console/index.html#' + origin.route;
        } else {
          var open = box.appendChild(el('button', 'chat-ref-action', origin.label));
          open.type = 'button';
          open.onclick = function () {
            if (open.disabled) return;
            open.disabled = true;
            invoke('open_console_window', {route:origin.route}).catch(function (error) {
              if (ctx.showError) ctx.showError(String(error));
            }).finally(function () { open.disabled = false; });
          };
        }
      }
      return box;
    }
    var grp = box.appendChild(el('div', 'chat-ping-answers'));
    grp.setAttribute('role', 'group');
    grp.setAttribute('aria-label', 'Answers');
    var who = el('ul', 'chat-ping-who hidden');
    who.id = 'pg-who-' + Math.random().toString(36).slice(2, 8);
    var mine = {};
    (m.reactions || []).forEach(function (r) { if (r && r.mine) mine[r.key] = true; });
    var parts = {};
    ANSWERS.forEach(function (a) {
      var tallyId = 'pg-t-' + Math.random().toString(36).slice(2, 8);
      var said = el('span', 'sui-text-hint chat-ping-tally');
      said.id = tallyId;
      var node;
      if (a.button) {
        node = grp.appendChild(el('button', 'sui-badge chat-reaction ' + (mine[a.key] ? 'sui-mod-warning' : 'sui-mod-default')));
        node.type = 'button';
        node.setAttribute('aria-pressed', mine[a.key] ? 'true' : 'false');
        node.setAttribute('aria-label', 'Answer ' + a.word);
        node.setAttribute('aria-describedby', tallyId);
        node.addEventListener('click', async function (e) {
          e.preventDefault(); e.stopPropagation();
          var on = node.getAttribute('aria-pressed') !== 'true';
          if (node.disabled || closed || (Object.hasOwn(ctx,'actor') && !verified) || (ctx.current && !ctx.current())) return;
          node.disabled = true;
          node.setAttribute('aria-busy','true');
          try {
            var confirmed = await (ctx.reactInSource ? ctx.reactInSource(a.key,on) : invoke('mcp_rally_answer', { eventId: m.event_id, answer: a.key, on: on }));
            if (confirmed===false || (ctx.current && !ctx.current())) return;
            node.setAttribute('aria-pressed', String(on));
            node.className = 'sui-badge chat-reaction ' + (on ? 'sui-mod-warning' : 'sui-mod-default');
            await fill();
          } catch (error) {
            if ((!ctx.current || ctx.current()) && ctx.showError) ctx.showError(String(error));
          } finally {
            node.removeAttribute('aria-busy');
            node.disabled = closed || (Object.hasOwn(ctx,'actor') && !verified);
          }
        });
      } else {
        node = grp.appendChild(el('span', 'sui-badge sui-mod-default chat-reaction'));
      }
      node.setAttribute('data-answer', a.key);
      var im = node.appendChild(el('img', 'chat-reaction-struct'));
      im.src = a.art;
      im.alt = '';
      node.appendChild(el('span', null, ' ' + a.word + ' '));
      var n = node.appendChild(el('span', 'chat-reaction-count', ''));
      grp.appendChild(said);
      parts[a.key] = { count: n, said: said };
    });
    var tog = box.appendChild(el('a', 'chat-ping-whobtn'));
    tog.href = 'javascript:void(0)';
    tog.setAttribute('role', 'button');
    tog.setAttribute('aria-expanded', 'false');
    tog.setAttribute('aria-controls', who.id);
    tog.textContent = 'Who answered';
    tog.addEventListener('click', function (e) {
      e.preventDefault();
      var open = who.classList.toggle('hidden') === false;
      tog.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
    box.appendChild(who);
    var outcome = box.appendChild(el('p','chat-ping-outcome'));
    outcome.hidden = true;
    var closed = false, verified = false;
    var controls = grp.querySelectorAll('button');
    if (Object.hasOwn(ctx,'actor')) controls.forEach(function(control){control.disabled=true;});
    var tallyRead = 0;
    function fill() {
      var request = ++tallyRead;
      if (Object.hasOwn(ctx,'actor') && !ctx.actor) return Promise.resolve();
      var args = {eventId:m.event_id};
      if (ctx.actor) Object.assign(args,{guildId:ctx.guildId,roomId:ctx.roomId,userId:ctx.actor});
      return read('mcp_rally_tally', args).then(function (t) {
        if (request !== tallyRead || (ctx.current && !ctx.current())) return;
        if (ctx.actor && (t?.guild_id!==ctx.guildId || t?.room_id!==ctx.roomId || t?.event_id!==m.event_id)) t=null;
        verified = Array.isArray(t?.tally?.keys);
        if (t?.payoff?.event_id===m.event_id && t.payoff.planet===refs[0].id) {
          closed = true;
          var words = {repelled:'Raid repelled','attacker left':'Attacker withdrew',landed:'Raid landed',voided:'Raid voided'};
          var word = t.payoff.outcome?.word;
          outcome.textContent = 'Rally closed · '+(Object.hasOwn(words,word)?words[word]:'Raid result unknown');
          outcome.hidden = false;
        }
        if (Object.hasOwn(ctx,'actor') || closed) controls.forEach(function(control){control.disabled=closed || !verified || control.hasAttribute('aria-busy');});
        if (Object.hasOwn(ctx,'actor') && !closed) { outcome.hidden = verified; outcome.textContent = verified?'':'Rally responses unavailable.'; }
        var keys = (t && t.tally && t.tally.keys) || [];
        var claim = t && t.claim;
        who.textContent = '';
        ANSWERS.forEach(function (a) {
          var kc = keys.filter(function (x) { return x.key === a.key; })[0];
          var c = kc ? kc.count : (t ? 0 : null);
          var P = parts[a.key];
          P.count.textContent = c == null ? '' : String(c);
          // Can't is a count: nobody is named for it, whatever arrives.
          var names = kc && kc.names && a.key !== ':cant:' ? kc.names.slice() : [];
          var held = a.key === ':raiding:' && claim && names.length ? ', holds the slot' : '';
          P.said.textContent = c == null ? '' : c + ' so far' + (names.length ? ': ' + names.join(', ') + held : '') + (a.act ? ', posted by the act' : '');
          if (c) {
            var li = who.appendChild(el('li'));
            li.appendChild(el('span', 'sui-text-label-block', a.word + ' ' + c));
            if (names.length) li.appendChild(el('span', null, ' ' + names.join(', ') + held));
          }
        });
      });
    }
    fill();
    return box;
  }

  function card(m, ctx) {
    var p = m && m.ping;
    if (p && p.kind === 'rally') return rallyCard(m, ctx || {});
    if (!p || !labelOf(p.kind)) return null;
    ctx = ctx || {};
    var refs = refsOfPing(p);
    var ids = refs.map(function (r) { return r.id; });
    if (!refs.length && p.kind !== 'status') return null;
    var key = 'ping|' + str(m.event_id);
    var box = el('div', 'chat-ping');
    box.setAttribute('role', 'article');
    box.setAttribute('data-ping', str(p.kind));
    var first = refs[0];
    box.setAttribute('aria-label', labelOf(p.kind) + ', ' + (p.kind === 'status' ? (m.sender_name || '') + ', ' + refs.length + ' refs' : nameOf(first) + ' ' + first.id));
    var head = box.appendChild(el('div', 'chat-ping-head'));
    head.appendChild(el('span', 'sui-text-label-block chat-ping-kind', labelOf(p.kind)));
    var stamp = head.appendChild(el('span', 'sui-text-hint chat-ping-age'));
    var readings = ids.map(function (id) { return LIVE[id]; });
    var unavailable = readings.filter(function (r) { return r && r.unavailable; }).length;
    var label = 'Reading objects…';
    if (unavailable) label = unavailable === ids.length ? 'Reading unavailable' : unavailable + ' unavailable';
    else if (readings.length && readings.every(function (r) { return r && r.card; })) {
      var oldest = Math.min.apply(null, readings.map(function (r) { return r.at; }));
      label = 'live' + SEP + age(Date.now() - oldest);
    }
    stamp.textContent = hhmm(m.ts) + SEP + label;
    // ⋯: Open each ref's Dossier; Remove for everyone (the poster only).
    var more = head.appendChild(el('a', 'chat-ping-more'));
    more.href = 'javascript:void(0)';
    more.setAttribute('role', 'button');
    more.setAttribute('aria-haspopup', 'menu');
    more.setAttribute('aria-label', labelOf(p.kind) + ', more');
    more.appendChild(el('i', 'sui-icon-md icon-menu'));
    var items = refs.map(function (r) {
      return { label: 'Open ' + nameOf(r) + ' ' + r.id, run: function () { if (ctx.openDossier) ctx.openDossier(r.kind, r.id, nameOf(r)); } };
    });
    if (m.self && ctx.roomId) {
      items.push({ label: 'Remove for everyone', dz: true, run: function () {
        if (ctx.current && !ctx.current()) return;
        invoke('matrix_ping_redact', { guild_id: ctx.guildId || null, room: ctx.roomId, event_id: m.event_id }).catch(function () { return null; });
      } });
    }
    more.addEventListener('click', function (e) {
      e.preventDefault(); e.stopPropagation();
      var old = box.querySelector('.chat-ref-menu');
      if (old) { old.parentNode.removeChild(old); return; }
      var menu = el('div', 'chat-ref-menu');
      menu.setAttribute('role', 'menu');
      items.forEach(function (it) {
        var a = menu.appendChild(el('a', 'chat-ref-menu-item' + (it.dz ? ' chat-mod-error' : '')));
        a.href = 'javascript:void(0)';
        a.setAttribute('role', 'menuitem');
        a.appendChild(el('span', 'sui-text-label-block', it.label));
        a.addEventListener('click', function (ev) { ev.preventDefault(); ev.stopPropagation(); if (menu.parentNode) menu.parentNode.removeChild(menu); it.run(); });
      });
      box.insertBefore(menu, head.nextSibling);
    });
    if(p.kind==='status'&&!p.subject&&p.comparison&&window.StructsAttemptComparison?.valid(p.comparison,ids)){
      head.firstChild.textContent='Transaction attempts';
      var comparison = window.StructsAttemptComparison.disclosure(p.comparison);
      comparison.dataset.messageId = m.event_id;
      box.appendChild(comparison);
    }
    var powerRequest = p.kind === 'need_power' && p.subject && p.subject.kind === 'substation' && /^4-\d{1,9}$/.test(p.subject.id);
    var stationStatus = p.kind === 'status' && !p.subject && !p.comparison && refs[0]?.kind === 'substation' &&
      /^4-\d{1,9}$/.test(refs[0].id) && refs.slice(1).every(function (ref) {
        return ref.kind === 'agreement' && /^11-\d{1,9}$/.test(ref.id);
      });
    if (powerRequest || stationStatus) {
      var stationId = powerRequest ? p.subject.id : refs[0].id;
      head.insertBefore(el('strong', 'chat-ping-id', 'Substation ' + stationId), stamp);
    }
    var rows = box.appendChild(el('div', 'chat-refs chat-ping-refs'));
    refs.forEach(function (r) {
      var c = LIVE[r.id] && LIVE[r.id].card;
      if (c && ctx.refUnfurl) {
        rows.appendChild(ctx.refUnfurl(c, key + '|' + r.id));
        if (LIVE[r.id].unavailable) rows.appendChild(el('div', 'sui-text-hint', 'Last read at ' + hhmm(LIVE[r.id].at)));
        return;
      }
      // Until the read lands (or when the chain has nothing): the ref, plainly.
      var line = rows.appendChild(el('div', 'chat-ping-ref sui-text-hint'));
      line.appendChild(named(r, 'chat-ping-id'));
    });
    if (p.note) {
      var note = el('div', 'chat-ping-note', p.note);
      if (p.kind === 'raid_warning' || powerRequest || stationStatus) box.insertBefore(note, rows);
      else box.appendChild(note);
    }
    if (p.kind === 'status') {
      refs.filter(function (ref) { return ref.kind === 'struct'; }).forEach(function (ref) {
        mapAction(box, ref, 'Show ' + ref.id + ' on map');
      });
    }
    if (p.kind === 'raid_warning') {
      var origin = root.StructsRaidWarningRoute?.(ctx.guildId, ctx.roomId, m.event_id, ctx.actor);
      mapAction(box, p.subject, null, origin);
      refs.filter(function (ref) { return ref.kind === 'fleet' && ref.id !== p.subject?.id; })
        .forEach(function (ref) { mapAction(box, ref, 'Open fleet map ' + ref.id, origin); });
    }
    if ((powerRequest || stationStatus) && root.__TAURI__?.core?.invoke) {
      var actions = box.insertBefore(el('div', 'chat-ping-actions'), rows);
      var feedback = el('span', 'sui-text-hint');
      feedback.setAttribute('role', 'status');
      function destination(label, route, workspace) {
        var control = btn('sui-screen-btn sui-mod-secondary', '');
        control.appendChild(el('span', 'sui-text-label-block', label));
        control.addEventListener('click', function (event) {
          event.stopPropagation();
          if (control.disabled || (ctx.current && !ctx.current())) return;
          control.disabled = true;
          feedback.textContent = '';
          invoke('open_console_window', { route: route }).catch(function () {
            feedback.textContent = 'Could not open ' + workspace + '. Try again.';
          }).finally(function () { control.disabled = false; });
        });
        actions.appendChild(control);
      }
      var guildScope = '';
      if (powerRequest) {
        var guilds = refs.filter(function (ref) { return ref.kind === 'guild' && /^0-\d{1,9}$/.test(ref.id); });
        if (guilds.length === 1) guildScope = '/guild/' + guilds[0].id;
        var contribution = 'energy/distribution/' + p.subject.id + guildScope;
        if (ctx.guildId && ctx.roomId && ctx.actor && /^\$[!-~]{1,254}$/.test(m.event_id)) {
          contribution = 'comms/' + [ctx.guildId, ctx.roomId].map(encodeURIComponent).join('/')
            + '/event/' + encodeURIComponent(m.event_id) + '/power/' + p.subject.id + '/' + encodeURIComponent(ctx.actor);
        }
        destination('Review power contribution', contribution, 'the contribution review');
      }
      destination('Station power', 'energy/station/' + stationId + guildScope, 'Energy');
      if (powerRequest) {
        guilds.forEach(function (guild) {
          destination('Guild members at this station · ' + guild.id, 'guild/' + guild.id + '/members/station/' + p.subject.id, 'Guild');
        });
        destination('View affected Replicants', 'armada/station/' + p.subject.id + '/affected', 'Armada');
      }
      actions.appendChild(feedback);
    }
    // Live: read now if stale, then on the shared 30 s beat.
    var c0 = { key: key, ids: ids, node: box, render: ctx.render || null };
    cardCtxs.push(c0);
    fetchLive(ids).then(function (changed) { if (changed && ctx.render) ctx.render(); });
    if (!timer) timer = setInterval(tick, LIVE_MS);
    return box;
  }

  // ── ACTING AS (§7 Identity, B12:4) ────────────────────────────────────────
  var acting = {
    /* A window switched identity: tell the other one. Nothing switches there. */
    announce: function (from, who) {
      if (!who || !who.id) return Promise.resolve(null);
      return read('matrix_acting_as', { from: from, player_id: str(who.id), name: str(who.name || '') });
    },
    /* The band the OTHER window draws: `‹Other› acts as ‹name› · ‹id›` then
     * `Act as ‹name› here` · `Keep ‹current›`. Either answer clears it.
     *   o: { other: 'Comms' | 'Command', who: {id, name}, current: {id, name}, onAct(who), kit: bool } */
    band: function (host, o) {
      if (!host || !o || !o.who || !o.current || str(o.who.id) === str(o.current.id)) return null;
      var old = host.querySelector(':scope > .pg-band');
      if (old) old.parentNode.removeChild(old);
      var kit = o.kit !== false;
      var b = el('div', (kit ? 'band' : 'chat-band') + ' pg-band');
      b.tabIndex = -1;
      var words = b.appendChild(el('span', kit ? null : 'sui-text-hint'));
      words.setAttribute('role', 'status');
      words.appendChild(doc.createTextNode(o.other + ' acts as ' + str(o.who.name || o.who.id) + SEP));
      words.appendChild(el('span', kit ? 'id' : 'chat-ping-id', str(o.who.id)));
      var clear = function () { if (b.parentNode) b.parentNode.removeChild(b); };
      var act = b.appendChild(kit ? btn('lb', 'Act as ' + str(o.who.name || o.who.id) + ' here') : el('a', 'sui-screen-btn sui-mod-secondary'));
      if (!kit) { act.href = 'javascript:void(0)'; act.appendChild(el('span', 'sui-text-label-block', 'Act as ' + str(o.who.name || o.who.id) + ' here')); }
      act.setAttribute('data-act', 'switch');
      act.addEventListener('click', function (e) { e.preventDefault(); clear(); if (o.onAct) o.onAct(o.who); });
      var keep = b.appendChild(kit ? btn('lb', 'Keep ' + str(o.current.name || o.current.id)) : el('a', 'sui-screen-btn'));
      if (!kit) { keep.href = 'javascript:void(0)'; keep.appendChild(el('span', 'sui-text-label-block', 'Keep ' + str(o.current.name || o.current.id))); }
      keep.setAttribute('data-act', 'keep');
      keep.addEventListener('click', function (e) { e.preventDefault(); clear(); });
      if (o.before && o.before.parentNode === host) host.insertBefore(b, o.before); else host.insertBefore(b, host.firstChild);
      return b;
    },
  };

  root.StructsPing = {
    KINDS: KINDS,
    MAX_REFS: MAX_REFS,
    label: labelOf,
    kindFor: kindFor,
    open: open,
    inDossier: inDossier,
    card: card,
    hasFallback: hasFallback,
    rallyCard: rallyCard,
    ANSWERS: ANSWERS,
    liveWords: liveWords,
    titleOf: titleOf,
    tellRoom: function () { return guildRoom; },
    refresh: tick,
    warm: warm,
    acting: acting,
    _live: LIVE,
    _reset: function () { pendingReads = new Map(); for (var k in LIVE) delete LIVE[k]; guildRoom = null; warmP = null; cardCtxs = []; if (timer) { clearInterval(timer); timer = null; } },
  };
})(typeof window !== 'undefined' ? window : this);
