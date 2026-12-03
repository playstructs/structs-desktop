// StructsRef — how a struct is NAMED, in one place (DESIGN §2e).
//
// A struct is its icon and its type word ("Frigate"), never its bare id. The id
// is the hover title and stays in the accessible name after the type
// ("Frigate 5-9044"), so Copy and a screen reader still reach it. Two of one
// type in view are told apart by owner, then by role, then by an ORDINAL taken
// from the chain's slot (slot + 1) — stable, never renumbered, gaps allowed.
//
//   StructsRef.sref(struct, ctx)      → <span class="sref" title="5-9044"><img …>Frigate</span>
//                                       (wrapped in <span class="sown">Halcyon's …</span> / "your …")
//   StructsRef.html(struct, ctx)      → the same as an escaped HTML string
//   StructsRef.label(struct, ctx)     → the visible words ("your Starfighter 2")
//   StructsRef.name(struct, ctx)      → the accessible name ("your Starfighter 2 5-40212")
//   StructsRef.ordinal(struct, siblings) → slot + 1 when two or more of its type and
//                                       owner share its location, else null
//   StructsRef.type(structOrType)     → the ONE struct-type table entry {id, name, word, art}
//   StructsRef.art(structOrType)      → 'img/structs/<slug>/<slug>-struct-base.png' or null
//   StructsRef.primary(rosterRows)    → THE acting player's mcp_roster row, or null
//   StructsRef.playerName(rosterRow)  → the words a roster row is shown by ('' when none)
//
// ctx (all optional):
//   me        the acting player's id, or a list of them: their structs say "your"
//   names     owner id → display name (an object, or a function); player-supplied,
//             so it only ever reaches the page as text (escaped in html())
//   owner     false = never name the owner (a view where every struct is one owner's)
//   siblings  the structs in this view, for the ordinal
//   outside   true when the view is not the struct's own planet (Orders' Defend row,
//             Armada filter, a ⌘K row): the ordinal carries where its slot lives —
//             "Starfighter 1 · 9-4219", "Extractor 1 on 2-5517"
//   lg        the 24 px icon (beside a big number)
//   doc       the document to build in (defaults to this one)
//
// The table below is the one the three older art tables (structs-cards.js
// STRUCT_ART, board-pages.js STRUCT_ART, battle-art.js ART) can delegate to;
// sref.test.mjs pins it to the chain's type catalogue and to the art on disk.
(function () {
  'use strict';
  if (window.StructsRef) return;

  // id → chain type name, the type word drawn, the art folder (null: no art ships).
  // The word is the chain's classAbbreviation except "CMD Ship", which the spec
  // spells out (DESIGN §2e "Type words stay as drawn").
  var TYPES = {
    1: { name: 'Command Ship', word: 'Command Ship', art: 'cmd-ship' },
    2: { name: 'Battleship', word: 'Battleship', art: 'battleship' },
    3: { name: 'Starfighter', word: 'Starfighter', art: 'starfighter' },
    4: { name: 'Frigate', word: 'Frigate', art: 'frigate' },
    5: { name: 'Pursuit Fighter', word: 'Pursuit Fighter', art: 'pursuit-fighter' },
    6: { name: 'Stealth Bomber', word: 'Stealth Bomber', art: 'stealth-bomber' },
    7: { name: 'High Altitude Interceptor', word: 'Interceptor', art: 'interceptor' },
    8: { name: 'Mobile Artillery', word: 'Mobile Artillery', art: 'mobile-artillery' },
    9: { name: 'Tank', word: 'Tank', art: 'tank' },
    10: { name: 'SAM Launcher', word: 'SAM Launcher', art: 'sam-launcher' },
    11: { name: 'Cruiser', word: 'Cruiser', art: 'cruiser' },
    12: { name: 'Destroyer', word: 'Destroyer', art: 'destroyer' },
    13: { name: 'Submersible', word: 'Submersible', art: 'submersible' },
    14: { name: 'Ore Extractor', word: 'Extractor', art: 'extractor' },
    15: { name: 'Ore Refinery', word: 'Refinery', art: 'refinery' },
    16: { name: 'Orbital Shield Generator', word: 'Orbital Shield', art: 'orb-shield' },
    17: { name: 'Jamming Satellite', word: 'Jamming Satellite', art: 'jamming-sat' },
    18: { name: 'Ore Bunker', word: 'Ore Bunker', art: 'ore-bunker' },
    19: { name: 'Planetary Defense Cannon', word: 'PDC', art: 'pdc' },
    20: { name: 'Field Generator', word: 'Generator', art: 'generator' },
    21: { name: 'Continental Power Plant', word: 'Power Plant', art: null },
    22: { name: 'World Engine', word: 'World Engine', art: null },
  };
  var COMMAND_SHIP = 1;

  // Every spelling the app's readers use for a type: the chain name, the word,
  // the snake key (battle-art), the art slug, and the old abbreviation.
  var BY_KEY = {};
  function keyOf(s) { return String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9]+/g, ''); }
  Object.keys(TYPES).forEach(function (id) {
    var t = TYPES[id];
    t.id = Number(id);
    [t.name, t.word, t.art].forEach(function (k) { if (k) BY_KEY[keyOf(k)] = t; });
  });
  BY_KEY[keyOf('CMD Ship')] = TYPES[1];

  function str(v) { return v == null ? '' : String(v); }

  /* A struct row arrives in several shapes: the chain's (`type` as a number,
   * `operatingAmbit`, `locationId`), the spectator snapshot's (`type_name`,
   * `ambit`, `category`), the roster's (`struct_type_name`). Read them all. */
  function typeOf(x) {
    if (x == null) return null;
    if (typeof x === 'number' || /^\d+$/.test(str(x))) return TYPES[Number(x)] || null;
    if (typeof x === 'string') return BY_KEY[keyOf(x)] || null;
    var cands = [x.type, x.typeId, x.type_id, x.struct_type, x.structType, x.type_name, x.typeName, x.struct_type_name, x.class, x.kind];
    for (var i = 0; i < cands.length; i++) {
      if (cands[i] == null || cands[i] === '') continue;
      var t = typeOf(cands[i]);
      if (t) return t;
    }
    return null;
  }
  function idOf(s) { return str(s && (s.id || s.struct_id || s.structId)); }
  function ownerOf(s) { return str(s && (s.owner || s.owner_id || s.ownerId || s.player_id || s.playerId)); }
  function ambitOf(s) { return str(s && (s.ambit || s.operatingAmbit || s.operating_ambit)).toLowerCase(); }
  function slotOf(s) {
    var v = s && (s.slot != null ? s.slot : s.slot_index);
    if (v == null || v === '') return null;
    var n = Number(v);
    return isFinite(n) && n >= 0 ? Math.floor(n) : null;
  }
  function locationOf(s) {
    return str(s && (s.locationId || s.location_id || s.fleet_id || s.fleetId || s.planet_id || s.planetId));
  }
  // 'fleet' or 'planet': where the slot lives.
  function placeOf(s) {
    var c = str(s && (s.locationType || s.location_type || s.category)).toLowerCase();
    if (c === 'fleet' || c === 'planet') return c;
    var loc = locationOf(s);
    if (loc.indexOf('9-') === 0) return 'fleet';
    if (loc.indexOf('2-') === 0) return 'planet';
    return '';
  }

  function art(x) {
    var t = typeOf(x);
    return t && t.art ? 'img/structs/' + t.art + '/' + t.art + '-struct-base.png' : null;
  }
  function word(x) { var t = typeOf(x); return t ? t.word : 'Struct'; }

  /* The ordinal: slot + 1, used only when two or more of the struct's type and
   * owner share its location (DESIGN §2e r22). A Command Ship has no slot and is
   * never numbered. It never renumbers: the number is the chain's slot, so a
   * sibling's death leaves a gap rather than shifting anyone. */
  function ordinal(s, siblings) {
    var t = typeOf(s);
    if (!t || t.id === COMMAND_SHIP) return null;
    var slot = slotOf(s);
    if (slot == null) return null;
    var owner = ownerOf(s), loc = locationOf(s), id = idOf(s);
    var twins = (siblings || []).filter(function (o) {
      if (!o || idOf(o) === id) return false;
      var ot = typeOf(o);
      return ot && ot.id === t.id && ownerOf(o) === owner && locationOf(o) === loc;
    });
    return twins.length ? slot + 1 : null;
  }
  /* Two of one type and owner in different ambits that share a number add the
   * ambit ("Frigate 1 · air"). */
  function ambitClash(s, siblings, n) {
    var t = typeOf(s), owner = ownerOf(s), loc = locationOf(s), id = idOf(s), amb = ambitOf(s);
    return (siblings || []).some(function (o) {
      if (!o || idOf(o) === id) return false;
      var ot = typeOf(o);
      return ot && ot.id === t.id && ownerOf(o) === owner && locationOf(o) === loc
        && ambitOf(o) !== amb && ordinal(o, siblings) === n;
    });
  }

  function isMine(owner, me) {
    if (!owner || me == null) return false;
    var list = Array.isArray(me) ? me : [me];
    return list.map(str).indexOf(owner) >= 0;
  }
  function nameOf(owner, names) {
    if (!owner || !names) return '';
    var v = typeof names === 'function' ? names(owner) : names[owner];
    return str(v).trim();
  }
  // The owner as drawn: "your", "Halcyon's", or nothing.
  function possessive(s, ctx) {
    ctx = ctx || {};
    if (ctx.owner === false) return '';
    var owner = ownerOf(s);
    if (isMine(owner, ctx.me)) return 'your';
    var n = nameOf(owner, ctx.names);
    return n ? n + "'s" : '';
  }

  // The parts of a name: [possessive, word + ordinal, where-suffix].
  function parts(s, ctx) {
    ctx = ctx || {};
    var w = word(s);
    var n = ordinal(s, ctx.siblings);
    var core = w + (n ? ' ' + n : '');
    if (n && ambitClash(s, ctx.siblings, n)) core += ' · ' + ambitOf(s);
    var where = '';
    if (n && ctx.outside) {
      var loc = locationOf(s);
      if (loc) where = placeOf(s) === 'fleet' ? ' · ' + loc : ' on ' + loc;
    }
    return { own: possessive(s, ctx), core: core, where: where, loc: where ? locationOf(s) : '' };
  }
  function label(s, ctx) {
    var p = parts(s, ctx);
    return (p.own ? p.own + ' ' : '') + p.core + p.where;
  }
  // The accessible name: the words, then the id (DESIGN §2e: "Frigate 5-9044").
  function name(s, ctx) {
    var id = idOf(s);
    return label(s, ctx) + (id ? ' ' + id : '');
  }

  function sref(s, ctx) {
    ctx = ctx || {};
    var doc = ctx.doc || document;
    var p = parts(s, ctx);
    var id = idOf(s);
    var span = doc.createElement('span');
    span.className = 'sref' + (ctx.lg ? ' lg' : '');
    if (id) span.title = id;
    var src = art(s);
    if (src) {
      var img = doc.createElement('img');
      img.src = src;
      img.alt = '';
      span.appendChild(img);
    }
    span.appendChild(doc.createTextNode(p.core + (p.where ? (p.where.indexOf(' on ') === 0 ? ' on ' : ' · ') : '')));
    if (p.where) {
      var idn = doc.createElement('span');
      idn.className = 'id';
      idn.textContent = p.loc;
      span.appendChild(idn);
    }
    if (!p.own) return span;
    // An owner and its struct are one no-wrap unit (kit .sown).
    var own = doc.createElement('span');
    own.className = 'sown';
    own.appendChild(doc.createTextNode(p.own + ' '));
    own.appendChild(span);
    return own;
  }

  // ── Players: the one rule for "who am I" and "what is this row called" ──
  // mcp_roster can hold more than one row with role 'primary' (a stale one left
  // by an old account, with `err` set and an old `fetched_at_ms`). The acting
  // player is the primary row with no error, then the most recently fetched;
  // the roster's order only breaks a tie. With no primary row: null.
  function primary(rows) {
    var best = null, bestOk = false, bestAt = -Infinity;
    (rows || []).forEach(function (r) {
      if (!r || r.role !== 'primary') return;
      var ok = !r.err;
      var at = Number(r.fetched_at_ms);
      if (!isFinite(at)) at = -Infinity;
      if (!best || (ok && !bestOk) || (ok === bestOk && at > bestAt)) { best = r; bestOk = ok; bestAt = at; }
    });
    return best;
  }
  // A row's `name` can be its role word ("primary") rather than what the
  // player is called; then the chain's name is the name, and with none the
  // caller draws the id.
  function playerName(r) {
    if (!r) return '';
    var n = str(r.name).trim();
    var role = str(r.role).trim().toLowerCase();
    var isRoleWord = !n || n.toLowerCase() === role || n.toLowerCase() === 'primary';
    if (!isRoleWord) return n;
    return str(r.chain_name).trim();
  }

  var ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  function esc(v) { return str(v).replace(/[&<>"']/g, function (c) { return ESC[c]; }); }
  function html(s, ctx) {
    ctx = ctx || {};
    var p = parts(s, ctx);
    var id = idOf(s);
    var src = art(s);
    var inner = (src ? '<img src="' + esc(src) + '" alt="">' : '') + esc(p.core)
      + (p.where ? (p.where.indexOf(' on ') === 0 ? ' on ' : '&nbsp;· ') + '<span class="id">' + esc(p.loc) + '</span>' : '');
    var out = '<span class="sref' + (ctx.lg ? ' lg' : '') + '"' + (id ? ' title="' + esc(id) + '"' : '') + '>' + inner + '</span>';
    return p.own ? '<span class="sown">' + esc(p.own) + ' ' + out + '</span>' : out;
  }

  window.StructsRef = {
    TYPES: TYPES,
    type: typeOf,
    art: art,
    word: word,
    ordinal: ordinal,
    possessive: possessive,
    label: label,
    name: name,
    sref: sref,
    html: html,
    esc: esc,
    primary: primary,
    playerName: playerName,
  };
})();
