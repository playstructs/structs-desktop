// The Dossier (DESIGN §5–§5a): one shape for every object, in Command's pane
// (#dossier-pane) or popped out as its own window (command.html?view=dossier).
//
//   Dossier.render(host, kind, id, opts)   draw the object's Dossier into `host`
//       opts.where    'pane' | 'window'
//       opts.command  the Command object (refs and Back walk through it)
//       opts.trail    [{kind, id}] the Dossiers this one was reached from (Back)
//       → a Promise that settles once the readers have answered and it is drawn
//   Dossier.unmount(host)                  forget the host (Command calls it on close)
//   Dossier.TABS                           kind → its tabs (§5: the five, less the empty)
//   Dossier.read(kind, id)                 → Promise<model> (the readers alone)
//   Dossier.draw(host, model, opts)        draw a model (no reads)
//
// One header (art · name · id + Copy · owner · standing pill · Comms unread),
// the kind's vitals strip (§5a, a list), the tabs (Overview · Activity · Map ·
// Power · Record less what the kind has nothing for) and the verb bar, whose
// verbs come from StructsVerbs (verbs.js), the one table ⌘K reads too.
//
// Phase 1 reads only: a verb that signs (or writes locally, or posts) is drawn
// in its slot, disabled (`.btn.na`, aria-disabled), with no explainer. Look and
// talk verbs (Map, Room, Message, Simulate, Log) work.
//
// SECURITY. Names, guild names, portraits, room names and messages are other
// players' words. Everything here is built with textContent / setAttribute;
// nothing a reader returned ever reaches innerHTML. Portraits go through
// StructsPfp (pfp.js), which bounds every layer index.
(function () {
  'use strict';
  if (window.Dossier) return;

  var doc = document;
  var SEP = ' · ';
  var KIND_WORD = {
    player: 'Player', replicant: 'Replicant', guild: 'Guild', planet: 'Planet', fleet: 'Fleet',
    struct: 'Struct', substation: 'Substation', reactor: 'Reactor', provider: 'Provider',
    agreement: 'Agreement', raid: 'Raid', order: 'Order', behaviour: 'Behaviour',
  };
  var ALL5 = ['overview', 'activity', 'map', 'power', 'record'];
  var TABS = {
    player: ALL5, replicant: ALL5, guild: ALL5, planet: ALL5, fleet: ALL5, struct: ALL5, substation: ALL5,
    reactor: ['overview', 'activity', 'power', 'record'],
    provider: ['overview', 'activity', 'power', 'record'],
    agreement: ['overview', 'activity', 'power', 'record'],
    raid: ['overview', 'activity', 'map'],
    order: ['overview', 'activity', 'record'],
    behaviour: ['overview', 'activity', 'record'],
  };
  var TAB_WORD = { overview: 'Overview', activity: 'Activity', map: 'Map', power: 'Power', record: 'Record' };
  // The Orders (DESIGN §2 Orders): the loop's config key → its one name.
  var ORDER_NAMES = {
    harvest: 'Harvest', build: 'Build', defend: 'Defend', response: 'Response', raid: 'Raid',
    infuse: 'Infuse', sweep: 'Sweep', replicate: 'Replicate', delegation: 'Delegation',
    crew_work: 'Cluster work', crew_submit: 'Cluster sign',
  };
  var SPENDS_CHARGE = { defend: 1, response: 1, raid: 1, build: 1 };
  var AMBITS = ['space', 'air', 'land', 'water'];
  // Types with no weapon draw no "per shot" (§2c: Command Ship / Starfighter 3, other hulls 5).
  var NO_SHOT = { 14: 1, 15: 1, 16: 1, 17: 1, 18: 1, 20: 1, 21: 1, 22: 1 };
  var STEALTH = { 6: 1, 13: 1 };
  var IC = 'img/sui/icon/';
  var BLOCK_S = 5.9;

  // ── Small helpers ───────────────────────────────────────────────────────
  function str(v) { return v == null ? '' : String(v); }
  function num(v) { var n = Number(v); return isFinite(n) ? n : null; }
  function el(tag, cls, text) {
    var n = doc.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = String(text);
    return n;
  }
  function commas(n) {
    var s = String(Math.round(Math.abs(n)));
    var out = s.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (n < 0 ? '−' : '') + out;
  }
  function dec(n) {
    if (n == null) return '—';
    var a = Math.abs(n);
    if (a >= 100) return commas(n);
    if (a >= 10) return n.toFixed(1).replace(/\.0$/, '');
    return n.toFixed(2).replace(/0$/, '').replace(/\.0$/, '');
  }
  // Every power amount is kW (DESIGN §2b Units); the chain counts milliwatts.
  function kw(mw) { var n = num(mw); return n == null ? null : dec(n / 1e6) + ' kW'; }
  // α = 1,000,000 ualpha.
  function alpha(u) { var n = num(u); return n == null ? null : dec(n / 1e6) + ' α'; }
  function ore(g) { var n = num(g); return n == null ? null : commas(n); }
  function hhmm(ms) {
    var n = num(ms); if (n == null) return '';
    var d = new Date(n);
    return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
  }
  // A wait said in time (§2b "A wait is said in time too").
  function inTime(blocks) {
    var s = num(blocks); if (s == null) return '';
    s = s * BLOCK_S;
    if (s < 90) return '~' + Math.max(1, Math.round(s)) + ' s';
    if (s < 5400) return '~' + Math.round(s / 60) + ' min';
    if (s < 172800) return '~' + Math.round(s / 3600) + ' h';
    return '~' + Math.round(s / 86400) + ' d';
  }
  function chargeWords(raw) {
    var n = num(raw);
    if (n == null) return null;
    var lvl = window.StructsVerbs ? window.StructsVerbs.chargeLevel(n) : Math.min(5, n);
    return 'charge ' + lvl + ' of 5';
  }
  function cap1(s) { s = str(s); return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }
  function kindOf(id) {
    var s = str(id);
    if (/^bh-/.test(s)) return 'behaviour';
    var m = /^(\d+)-\d+$/.exec(s);
    var P = { 0: 'guild', 1: 'player', 2: 'planet', 3: 'reactor', 4: 'substation', 5: 'struct', 9: 'fleet', 10: 'provider', 11: 'agreement' };
    return m ? (P[Number(m[1])] || null) : null;
  }
  // An id is matched WHOLE, never as a substring (1-195 is not 1-1950).
  function mentions(text, id) {
    if (!id) return false;
    var re = new RegExp('(^|[^0-9A-Za-z-])' + str(id).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![0-9])');
    return re.test(str(text));
  }

  // ── Reads ───────────────────────────────────────────────────────────────
  function invoke(cmd, args) {
    var T = window.__TAURI__;
    if (!T || !T.core) return Promise.reject('no bridge');
    return T.core.invoke(cmd, args || {});
  }
  // A reader that fails answers null: a Dossier draws what it has.
  function read(cmd, args) {
    var p;
    try { p = invoke(cmd, args); } catch (e) { return Promise.resolve(null); }
    return Promise.resolve(p).then(function (v) { return v; }, function () { return null; });
  }

  var ctxP = null, ctxAt = 0;
  function context() {
    if (ctxP && Date.now() - ctxAt < 20000) return ctxP;
    ctxAt = Date.now();
    ctxP = read('mcp_roster').then(function (snap) {
      var rows = (snap && snap.rows) || [];
      var me = window.StructsRef.primary(rows);
      var reps = {};
      var names = {};
      rows.forEach(function (r) {
        if (!r || !r.player_id) return;
        names[r.player_id] = window.StructsRef.playerName(r) || r.name;
        if (r !== me) reps[r.player_id] = r;
      });
      var meId = me ? str(me.player_id) : null;
      return {
        me: me, meId: meId, myName: me ? str(me.name) : '', myGuild: me ? str(me.guild_id || '') : '',
        reps: reps, names: names,
        ours: [meId].concat(Object.keys(reps)).filter(Boolean),
      };
    });
    return ctxP;
  }
  function refOf(id) {
    return read('matrix_refs', { ids: [id] }).then(function (d) {
      return ((d && d.refs) || []).filter(function (r) { return r && str(r.id) === str(id); })[0] || null;
    });
  }
  function snapOf(target) {
    var args = String(target).indexOf('9-') === 0 ? { planetId: null, fleetId: target } : { planetId: target, fleetId: null };
    return read('mcp_raid_state', args).then(function (d) { return d && d.snapshot ? d.snapshot : null; });
  }
  /* Activity is the attributed feed (FeedLine.activityTab, mcp_feed_lines by
   * subject). When that does not answer, the tab says so — never the old
   * board feed. */
  function activityNotRead(p) { p.appendChild(state('Activity not read')); }
  function feedAbout(id, source) {
    return read('mcp_board_feed').then(function (rows) {
      return (Array.isArray(rows) ? rows : []).filter(function (r) {
        return r && (source ? r.source === source : mentions(r.message, id));
      }).sort(function (a, b) { return (b.ts_ms || 0) - (a.ts_ms || 0); });
    });
  }

  // ── Parts: one tiny grammar for every run of words ──────────────────────
  // string → text · {id} → .id · {val} → .val · {u, c} → unit · {ref:{kind,id}, t:[…]}
  // → a.ref · {sref, ctx} → StructsRef · {cls, t:[…]} → a span · a Node as is.
  function put(parent, parts, nav) {
    (Array.isArray(parts) ? parts : [parts]).forEach(function (p) {
      if (p == null || p === false) return;
      if (Array.isArray(p)) { put(parent, p, nav); return; }
      if (typeof p === 'string' || typeof p === 'number') { parent.appendChild(doc.createTextNode(String(p))); return; }
      if (p.nodeType) { parent.appendChild(p); return; }
      if (p.id != null) { parent.appendChild(el('span', 'id', p.id)); return; }
      if (p.val != null) { parent.appendChild(el('span', 'val', p.val)); return; }
      if (p.u != null) { parent.appendChild(el('span', 'u' + (p.c ? ' ' + p.c : ''), p.u)); return; }
      if (p.sref) {
        var R = window.StructsRef;
        if (R) parent.appendChild(R.sref(p.sref, Object.assign({ doc: doc }, p.ctx || {})));
        else parent.appendChild(el('span', null, str(p.sref.type_name || 'Struct')));
        return;
      }
      if (p.ref) {
        var a = el('a', 'ref');
        a.href = '#';
        a.setAttribute('data-kind', p.ref.kind || kindOf(p.ref.id) || '');
        a.setAttribute('data-id', str(p.ref.id));
        put(a, p.t != null ? p.t : [{ id: p.ref.id }], nav);
        if (nav) a.addEventListener('click', function (e) { e.preventDefault(); nav(p.ref.kind || kindOf(p.ref.id), p.ref.id); });
        parent.appendChild(a);
        return;
      }
      if (p.t != null) { var s = el('span', p.cls || null); put(s, p.t, nav); parent.appendChild(s); }
    });
    return parent;
  }
  function joinParts(list) {
    var out = [];
    list.filter(function (x) { return x != null && x !== '' && !(Array.isArray(x) && !x.length); }).forEach(function (x, i) {
      if (i) out.push(SEP);
      out.push(x);
    });
    return out;
  }
  function personRef(id, name) {
    if (!id) return null;
    return { ref: { kind: 'player', id: id }, t: name ? [name, SEP, { id: id }] : [{ id: id }] };
  }

  // Vitals chips (§5a): { t:[parts] } plain chip · { pill:'warn', t } a pill · { st } a state pill.
  function chip(t) { return { t: t }; }
  function pill(cls, t) { return { pill: cls, t: t }; }

  // ── Panel builders ──────────────────────────────────────────────────────
  function kv(rows, nav) {
    var dl = el('dl', 'kv');
    rows.forEach(function (r) {
      if (!r || r[1] == null || r[1] === '') return;
      dl.appendChild(el('dt', null, r[0]));
      put(dl.appendChild(el('dd')), r[1], nav);
    });
    return dl;
  }
  function row(o, nav) {
    var r = el('div', 'row' + (o.cls ? ' ' + o.cls : ''));
    if (o.art) {
      var lead = r.appendChild(el('span', 'lead'));
      if (o.art.pfp !== undefined) {
        var f = lead.appendChild(el('span', 'pfp'));
        if (window.StructsPfp) window.StructsPfp.fillPortrait(f, o.art.pfp);
      } else if (o.art.src) {
        var im = lead.appendChild(el('img'));
        im.src = o.art.src; im.alt = '';
      }
    }
    var who = r.appendChild(el('span', 'who'));
    var tt = put(who.appendChild(el('span', 't')), o.t, nav);
    // A row that leads with the sprite names it with a bare .sref (kit r20 note).
    if (o.art) [].slice.call(tt.querySelectorAll('.sref > img')).forEach(function (im) { im.parentNode.removeChild(im); });
    if (o.s2) put(who.appendChild(el('span', 's2')), o.s2, nav);
    if (o.vit) {
      var sv = who.appendChild(el('span', 's2 vit'));
      o.vit.forEach(function (c) { put(sv.appendChild(el('span', c.pill != null ? 'pill' + (c.pill ? ' ' + c.pill : '') : 'chip')), c.t, nav); });
    }
    if (o.chips) {
      var cs = r.appendChild(el('span', 'chips'));
      o.chips.forEach(function (c) { put(cs.appendChild(el('span', c.pill != null ? 'pill' + (c.pill ? ' ' + c.pill : '') : 'chip')), c.t, nav); });
    }
    return r;
  }
  function h3(t) { return el('h3', 'lbl-s hint', t); }
  function state(t) { return el('p', 'xs hint', t); }
  /* A feed line (§1.6): time · actor · what happened. Actor words: YOU, AGENT,
   * ORDER ‹name›, GUILD, THEM, REGISTRY. */
  function feedLine(f, nav) {
    var line = el('div', 'fl' + (f.pin ? ' pin' : ''));
    line.appendChild(el('span', 'tm', f.tm || ''));
    line.appendChild(el('span', 'ic ' + (f.ic || 'n')));
    var body = line.appendChild(el('span'));
    if (f.actor) {
      body.appendChild(el('span', f.actor === 'THEM' ? 'them' : (f.actor === 'YOU' ? 'you' : 'act'), f.actor));
      body.appendChild(doc.createTextNode(' '));
    }
    put(body, f.t, nav);
    line.appendChild(el('span'));
    return line;
  }
  function feed(lines, nav) {
    var f = el('div', 'feed');
    lines.forEach(function (l) { f.appendChild(feedLine(l, nav)); });
    return f;
  }
  function boardLines(rows) {
    return rows.slice(0, 20).map(function (r) {
      var src = str(r.source);
      var key = src.replace(/^auto_/, '');
      var actor = ORDER_NAMES[key] ? 'ORDER ' + ORDER_NAMES[key] : (src === 'mcp' || src === 'agent' ? 'AGENT' : 'REGISTRY');
      return { tm: hhmm(r.ts_ms), actor: actor, ic: r.severity === 'important' ? 'w' : 'n', t: [str(r.message)] };
    });
  }

  /* The planet map at pane width (DESIGN §5e, kit `.planet.sm`): four bands,
   * a struct in its ambit's band and its category's column, HP pips. A Dossier
   * map has no toolbar, so Enter on a slot opens that struct's Dossier. */
  function planetMap(snap, ctx, nav, opts) {
    opts = opts || {};
    var R = window.StructsRef;
    var structs = ((snap && snap.structs) || []).filter(function (s) { return s && !s.destroyed; });
    var ownerName = str(snap && snap.owner_name);
    var names = {};
    if (snap && snap.owner) names[snap.owner] = ownerName;
    if (snap && snap.raider_id) names[snap.raider_id] = str(snap.raider_name);
    var game = el('div', 'game grow');
    var grid = game.appendChild(el('div', 'planet sm' + (opts.raid ? ' raid' : '')));
    grid.setAttribute('role', 'grid');
    grid.setAttribute('aria-label', 'Map' + SEP + (snap && snap.planet_id ? 'Planet ' + snap.planet_id : 'Fleet'));
    var cells = [];
    AMBITS.forEach(function (amb) {
      var brow = grid.appendChild(el('div', 'brow'));
      brow.setAttribute('role', 'row');
      brow.setAttribute('aria-label', cap1(amb));
      var band = brow.appendChild(el('div', 'amb ' + amb));
      var lbl = band.appendChild(el('span', 'lbl-s', cap1(amb)));
      lbl.setAttribute('role', 'rowheader');
      structs.filter(function (s) { return str(s.ambit).toLowerCase() === amb; }).forEach(function (s) {
        var t = R ? R.type(s) : null;
        var att = s.side === 'attacker';
        var col = s.is_command || (t && t.id === 1) ? (att ? 'c-acmd' : 'c-cmd')
          : (str(s.category) === 'planet' ? 'c-plan' : (att ? 'c-afleet' : 'c-fleet'));
        var owner = att ? (snap && snap.raider_id) : (snap && snap.owner);
        var sctx = { me: ctx.meId, names: names, siblings: structs };
        var withOwner = Object.assign({ owner: owner }, s);
        var slot = brow.appendChild(el('span', 'slot r-' + amb + ' ' + col + (att ? ' them' : '') + (opts.select === s.id ? ' sel' : '')));
        slot.setAttribute('role', 'gridcell');
        slot.tabIndex = cells.length ? -1 : 0;
        slot.title = str(s.id);
        slot.setAttribute('aria-selected', opts.select === s.id ? 'true' : 'false');
        var hp = num(s.health), max = num(s.max_health);
        var own = R ? R.possessive(withOwner, sctx) : '';
        var spoken = [R ? R.label(withOwner, { owner: false, siblings: structs }) : str(s.type_name), str(s.id),
          own === 'your' ? 'yours' : (own || ''), cap1(amb), s.online === false ? 'offline' : '',
          hp != null && max != null ? 'HP ' + hp + ' of ' + max : ''].filter(Boolean).join(', ');
        slot.setAttribute('aria-label', spoken);
        var src = R ? R.art(s) : null;
        if (src) { var im = slot.appendChild(el('img')); im.src = src; im.alt = ''; }
        if (max != null) {
          var pips = slot.appendChild(el('span', 'pips'));
          pips.setAttribute('aria-hidden', 'true');
          var hpb = pips.appendChild(el('span', 'hp'));
          for (var i = 0; i < max && i < 12; i++) hpb.appendChild(el('i', i < (hp || 0) ? null : 'x'));
        }
        if (R) { var n = R.ordinal(withOwner, structs); if (n) slot.appendChild(el('span', 'tag ord', n)); }
        slot.addEventListener('click', function () { nav('struct', s.id); });
        slot.addEventListener('keydown', function (e) {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); nav('struct', s.id); return; }
          var at = cells.indexOf(slot);
          var to = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? at + 1 : (e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? at - 1 : null);
          if (to == null || !cells[to]) return;
          e.preventDefault();
          slot.tabIndex = -1; cells[to].tabIndex = 0; cells[to].focus();
        });
        cells.push(slot);
      });
    });
    return game;
  }
  function structRows(snap, ctx, nav, filter) {
    var R = window.StructsRef;
    var structs = ((snap && snap.structs) || []).filter(function (s) { return s && !s.destroyed && (!filter || filter(s)); });
    var names = {};
    if (snap && snap.owner) names[snap.owner] = str(snap.owner_name);
    return structs.map(function (s) {
      var owner = s.side === 'attacker' ? (snap && snap.raider_id) : (snap && snap.owner);
      var w = Object.assign({ owner: owner }, s);
      var hp = num(s.health), max = num(s.max_health);
      var guard = s.protects ? 'guards ' + (R ? R.label(structs.filter(function (o) { return o.id === s.protects; })[0] || { type_name: 'Struct' }, { owner: false }) : s.protects) : (s.defended ? 'guarded' : '');
      return row({
        cls: s.side === 'attacker' ? 'hot' : (owner && ctx.ours.indexOf(owner) >= 0 ? 'mine' : ''),
        art: R && R.art(s) ? { src: R.art(s) } : null,
        t: [{ ref: { kind: 'struct', id: s.id }, t: [{ sref: { id: s.id, type_name: s.type_name }, ctx: { owner: false } }] }],
        s2: joinParts([str(s.ambit).toLowerCase(), s.online === false ? 'offline' : 'online', guard]),
        chips: max != null ? [chip([{ u: 'HP' }, ' ' + (hp == null ? '—' : hp) + ' of ' + max])] : null,
      }, nav);
    });
  }

  // ── Readers per kind → a model ──────────────────────────────────────────
  // model: { kind, id, title, sep, art, sub, pill, vitals, unread, verbs:{role,state},
  //          tabs:{tab: (panel, nav) → void}, act:{verb: fn}, more:[{label, fn}] }
  var READ = {};

  READ.player = function (id, C) {
    if (C.reps[id]) return READ.replicant(id, C);
    return Promise.all([refOf(id), read('mcp_player_profile', { player: id }), read('mcp_raids')]).then(function (r) {
      var ref = r[0] || {}, prof = r[1] || {}, raids = (r[2] && r[2].raids) || [];
      var ent = prof.entity || {}, P = ent.Player || {}, grid = ent.gridAttributes || {};
      var guild = prof.guild || null;
      var name = str(P.name || (ref.title !== id ? ref.title : '') || '');
      var planet = str(P.planetId || ref.planet_id || ''), fleet = str(P.fleetId || ref.fleet_id || '');
      var gId = str(P.guildId || (guild && guild.guild_id) || '');
      var role = window.StructsVerbs.roleOf('player', { id: id, me: C.meId, myGuild: C.myGuild, guild: gId });
      var you = role === 'you';
      return (planet ? read('terminal_scout', { target: planet }) : Promise.resolve(null)).then(function (scout) {
        var side = scout && scout.defender;
        var hulls = (side && side.hulls) || [];
        var online = hulls.filter(function (h) { return h.online !== false; }).length;
        var vsYou = raids.filter(function (x) { return x && fleet && str(x.fleet_id) === fleet && x.our_side === 'defender'; })
          .sort(function (a, b) { return (b.updated_ms || 0) - (a.updated_ms || 0); });
        var invU = ent.playerInventory && ent.playerInventory.rocks ? ent.playerInventory.rocks.amount : null;
        var cap = num(grid.capacity), load = num(grid.load);
        var vit = [];
        if (you && invU != null) vit.push(chip([alpha(invU).replace(/ α$/, ''), { u: 'α', c: 'u-a' }]));
        if (grid.ore != null) vit.push(chip([ore(grid.ore), { u: 'ore', c: 'u-ore' }]));
        var cw = chargeWords(ref.charge);
        if (cw) vit.push(chip([cw]));
        if (you && cap != null && load != null) vit.push(chip([{ val: kw(cap - load) }, ' free']));
        if (hulls.length) vit.push(chip([online + ' of ' + hulls.length, { u: 'online' }]));
        if (!you && role !== 'guildmate') {
          var reach = (side && side.reaches) || [];
          vit.push(chip(['Reach', SEP, reach.length ? 'reaches ' + reach.join(', ') : 'reaches none']));
          vit.push(chip(vsYou.length ? ['vs you', SEP, vsYou.length + (vsYou.length === 1 ? ' raid' : ' raids'), SEP, hhmm(vsYou[0].updated_ms)] : ['vs you', SEP, 'none']));
        }
        var m = {
          kind: 'player', id: id, title: name || 'Player', art: { pfp: str(ref.pfp_attrs || P.pfpClientRenderAttributes || '') },
          sub: joinParts([guild && guild.guild_id ? { ref: { kind: 'guild', id: guild.guild_id }, t: [str(guild.name || guild.guild_id), SEP, { id: guild.guild_id }] } : null,
            fleet ? ['fleet ', { ref: { kind: 'fleet', id: fleet } }] : null]),
          pill: you ? { cls: 'fill-you', t: 'You' } : (role === 'guildmate' ? { cls: 'you', t: 'Guild' } : null),
          vitals: vit,
          verbs: { role: role, state: { charge: ref.charge } },
          targets: { map: planet ? { planetId: planet } : null, room: id },
          tabs: {
            overview: function (p, nav) {
              p.appendChild(kv([
                ['Guild', guild && guild.guild_id ? [{ ref: { kind: 'guild', id: guild.guild_id }, t: [str(guild.name || guild.guild_id)] }] : null],
                ['Planet', planet ? [{ ref: { kind: 'planet', id: planet } }] : null],
                ['Fleet', fleet ? [{ ref: { kind: 'fleet', id: fleet } }] : null],
                ['vs you', !you && role !== 'guildmate' ? (vsYou.length ? vsYou.length + (vsYou.length === 1 ? ' raid' : ' raids') + SEP + 'last ' + hhmm(vsYou[0].updated_ms) : 'none') : null],
              ], nav));
              hulls.slice(0, 8).forEach(function (h) {
                p.appendChild(row({
                  cls: you ? 'mine' : 'hot', art: window.StructsRef && window.StructsRef.art(h) ? { src: window.StructsRef.art(h) } : null,
                  t: [{ ref: { kind: 'struct', id: h.id }, t: [{ sref: { id: h.id, type: h.type }, ctx: { owner: false } }] }],
                  s2: joinParts([str(h.ambit), h.online === false ? 'offline' : 'online', h.health != null ? 'HP ' + h.health + ' of ' + h.max_health : '']),
                }, nav));
              });
              if (!hulls.length) p.appendChild(state('No structs read'));
            },
            activity: activityNotRead,
            map: function (p, nav) {
              if (!planet) { p.appendChild(state('No planet')); return; }
              return snapOf(planet).then(function (snap) { p.appendChild(snap ? planetMap(snap, C, nav) : state('Map not read')); });
            },
            power: function (p) {
              p.appendChild(kv([
                ['Capacity', kw(grid.capacity)], ['Load', kw(grid.load)], ['Structs load', kw(grid.structsLoad)],
                ['Free', cap != null && load != null ? kw(cap - load) : null], ['Connection', kw(grid.connectionCapacity)],
              ]));
            },
            record: recordPlayer(id),
          },
        };
        return m;
      });
    });
  };
  function recordPlayer(id) {
    return function (p) {
      return read('terminal_tearsheet', { id: id }).then(function (t) {
        if (!t || str(t.id) !== str(id)) { p.appendChild(state('No record read')); return; }
        var ranks = t.ranks || {}, act = t.activity || {};
        var rk = function (x) { return x && x.rank != null ? '#' + x.rank : null; };
        p.appendChild(kv([
          ['Rank · Alpha', rk(ranks.alpha)], ['Rank · ore', rk(ranks.ore)], ['Rank · structs', rk(ranks.structs_load)],
          ['Planets completed', t.planets && t.planets.count != null ? commas(t.planets.count) : null],
          ['Raids launched', t.raids && t.raids.launched != null ? commas(t.raids.launched) : null],
          ['Raids won', t.raids && t.raids.won != null ? commas(t.raids.won) : null],
          ['Ore mined', t.ore && t.ore.mined != null ? ore(t.ore.mined) : null],
          ['Attacks made · 30 d', act.attacks_made != null ? commas(act.attacks_made) : null],
          ['Attacks taken · 30 d', act.attacks_taken != null ? commas(act.attacks_taken) : null],
          ['Raids as raider · 30 d', act.raids_as_raider != null ? commas(act.raids_as_raider) : null],
          ['Raids on them · 30 d', act.raids_as_target != null ? commas(act.raids_as_target) : null],
        ]));
      });
    };
  }

  READ.replicant = function (id, C) {
    var rep = C.reps[id];
    return Promise.all([read('mcp_player_profile', { player: id }), read('mcp_profiles_get')]).then(function (r) {
      var prof = r[0] || {}, profiles = (r[1] && r[1].profiles) || [];
      var ent = prof.entity || {}, P = ent.Player || {}, grid = ent.gridAttributes || {};
      if (!rep) {
        // Somebody else's replicant is a Player · other with the Replicant tag (§5a).
        return READ.player(id, Object.assign({}, C, { reps: {} })).then(function (m) { m.pill = { cls: '', t: 'Replicant' }; return m; });
      }
      var beh = profiles.filter(function (x) { return x && x.id === rep.role; })[0];
      var behWord = beh ? str(beh.label).split(/\s+—\s+/)[0] : cap1(rep.role);
      var doing = rep.err ? 'read failed' : (num(rep.mine_eta_s) != null ? 'mining' : (num(rep.refine_eta_s) != null ? 'refining' : 'idle'));
      var stale = num(rep.fetched_at_ms) != null && Date.now() - rep.fetched_at_ms > 3600e3;
      var planet = str(rep.planet_id || P.planetId || ''), fleet = str(rep.fleet_id || P.fleetId || '');
      return {
        kind: 'replicant', id: id, title: str(rep.name || P.name || id), art: { pfp: str(rep.pfp_attrs || P.pfpClientRenderAttributes || '') },
        sub: joinParts([C.myName ? ['yours', SEP, C.myName] : 'yours', fleet ? ['fleet ', { ref: { kind: 'fleet', id: fleet } }] : null]),
        pill: { cls: '', t: 'Replicant' },
        vitals: [
          chip([behWord]),
          chip(['group —']),
          planet ? chip([{ ref: { kind: 'planet', id: planet } }]) : chip(['no planet']),
          chargeWords(rep.charge) ? chip([chargeWords(rep.charge)]) : null,
          stale || rep.err ? pill('warn', [stale ? 'stale' : doing]) : chip([doing]),
        ].filter(Boolean),
        verbs: { role: 'you', state: { charge: rep.charge, chargeWho: str(rep.name) } },
        targets: { map: planet ? { planetId: planet } : null, room: id, behaviour: rep.role },
        tabs: {
          overview: function (p, nav) {
            p.appendChild(kv([
              ['Behaviour', beh ? [{ ref: { kind: 'behaviour', id: 'bh-' + beh.id }, t: [behWord] }] : behWord],
              ['Alpha', alpha(rep.alpha_ualpha)], ['Ore', rep.ore != null ? ore(rep.ore) + ' ore' : null],
              ['Ore on planet', rep.planet_ore != null ? ore(rep.planet_ore) + ' ore' : null],
              ['Planet', planet ? [{ ref: { kind: 'planet', id: planet } }] : null],
              ['Fleet', fleet ? [{ ref: { kind: 'fleet', id: fleet } }] : null],
              ['Mine', num(rep.mine_eta_s) != null ? 'done in ~' + Math.max(1, Math.round(rep.mine_eta_s / 60)) + ' min' : null],
              ['Refine', num(rep.refine_eta_s) != null ? 'done in ~' + Math.max(1, Math.round(rep.refine_eta_s / 60)) + ' min' : null],
            ], nav));
          },
          activity: activityNotRead,
          map: function (p, nav) {
            if (!planet) { p.appendChild(state('No planet')); return; }
            return snapOf(planet).then(function (snap) { p.appendChild(snap ? planetMap(snap, C, nav) : state('Map not read')); });
          },
          power: function (p) { p.appendChild(kv([['Capacity', kw(grid.capacity)], ['Load', kw(grid.load)], ['Structs load', kw(grid.structsLoad)]])); },
          record: recordPlayer(id),
        },
      };
    });
  };

  READ.guild = function (id, C) {
    return Promise.all([refOf(id), read('terminal_guild_membership', { guildId: id }), read('mcp_game_stats_snapshot'),
      read('terminal_substations'), read('terminal_guild_members', { guildId: id }),
      read('mcp_signer_for', { verb: 'approve', object: id }), read('mcp_ui_prefs'),
      read('mcp_diplomacy', { guild: id })]).then(function (r) {
      var ref = r[0] || {}, mem = r[1] && str(r[1].guild_id) === id ? r[1] : null, stats = r[2] || {}, subs = r[3] || {}, members = r[4] || {};
      // r24 6B: between us (the pair rollup) and our standing, for a guild that is not ours.
      var dip = r[7] || null;
      var dg = dip && dip.guilds && dip.guilds[0] && str(dip.guilds[0].guild_id) === id ? dip.guilds[0] : null;
      var me = (mem && mem.me) || {};
      // C6: a guild any identity you hold owns is yours (signer_for), so Join is never offered on it.
      var sa = r[5] && r[5].held === true ? r[5] : null;
      var owned = !!sa && sa.via === 'guild_owner';
      var showAccounts = !!(r[6] && r[6].show_accounts);
      var member = owned || C.myGuild === id || !!me.member && str(me.guild_id) === id;
      var officer = member && !!(owned || me.can_answer);
      var role = window.StructsVerbs.roleOf('guild', { id: id, owned: owned, officer: officer, member: member, myGuild: C.myGuild });
      var g = ((stats.guilds) || []).filter(function (x) { return x && str(x.guild_id) === id; })[0] || {};
      var en = ((stats.guild_energy) || []).filter(function (x) { return x && str(x.guild_id) === id; })[0] || null;
      var reqs = officer && mem ? (mem.requests || []) : [];
      var rows = (members.members || []);
      var onlineN = rows.filter(function (x) { return x && num(x.quiet_blocks) != null && x.quiet_blocks <= 600; }).length;
      var count = num(g.members) != null ? g.members : (num(members.count) != null ? members.count : null);
      var gsubs = ((subs.substations) || []).filter(function (s) { return s && str(s.owner) === id; });
      var name = str(ref.title || g.name || id);
      var logo = str(ref.logo || g.logo || '');
      var vit = [];
      if (count != null) vit.push(chip([commas(count), { u: 'members', c: 'u-pl' }]));
      if (rows.length) vit.push(chip([commas(onlineN), { u: 'online' }]));
      if (en && num(en.capacity) != null) vit.push(chip([{ val: kw(en.capacity) }, ' in']));
      if (officer) vit.push(chip(['Requests ', el('span', 'badge', reqs.length)]));
      var stand = role === 'spectator' && dip && dip.lists && window.Diplomacy ? window.Diplomacy.standingOf(id, dip.lists) : null;
      if (role === 'spectator' && dg && dg.totals) {
        var by = num(dg.totals.raids_by && dg.totals.raids_by.total) || 0, on = num(dg.totals.raids_on && dg.totals.raids_on.total) || 0;
        vit.push(chip(['vs us' + SEP + commas(by) + ' by us' + SEP + commas(on) + ' on us']));
      }
      var standWords = { none: 'none', rival: 'Rival' + SEP + 'Patrol hunts them first', ally: 'Ally' + SEP + 'never picked', partner: 'Partner' + SEP + 'never picked' }[stand] || null;
      return {
        kind: 'guild', id: id, title: name,
        art: { src: /^img\/[a-z0-9_\-\/]+\.(png|gif)$/i.test(logo) ? logo : IC + 'icon-players.png' },
        sub: owned ? ['owner', showAccounts && sa ? [SEP + str(sa.label) + SEP, { id: str(sa.id) }] : null]
          : member ? [C.myName ? C.myName + ': ' : '', officer ? 'officer' : 'member', me.rank != null ? SEP + 'rank ' + me.rank : '']
          : (ref.owner && ref.owner.id ? ['owner ', personRef(ref.owner.id, ref.owner.name)] : []),
        pill: member ? { cls: 'you', t: 'Guild' } : null,
        vitals: vit,
        verbs: { role: role, state: {} },
        targets: { section: ['guild', 'members'], room: id },
        tabs: {
          overview: function (p, nav) {
            reqs.forEach(function (q) {
              p.appendChild(row({ cls: 'wrap', art: { pfp: str(q.pfp || '') }, t: [personRef(q.player_id, q.name)],
                s2: joinParts(['asks to join', q.since ? hhmm(Date.parse(q.since)) : '']) }, nav));
            });
            if (gsubs.length) p.appendChild(h3('Substations' + SEP + gsubs.length));
            gsubs.forEach(function (s) { p.appendChild(substationRow(s, nav)); });
            p.appendChild(kv([['Standing', standWords],
              ['Planets complete', g.planets_complete != null ? commas(g.planets_complete) : null],
              ['Alpha', g.alpha != null ? alpha(g.alpha) : null], ['Tag', ref.tag ? str(ref.tag) : null]], nav));
          },
          activity: activityNotRead,
          map: function (p, nav) {
            if (!rows.length) { p.appendChild(state('No members read')); return; }
            p.appendChild(h3('Members' + SEP + commas(count != null ? count : rows.length)));
            rows.slice(0, 12).forEach(function (x) {
              p.appendChild(row({ art: { pfp: str(x.pfp || '') }, t: [personRef(x.player_id, x.name)],
                s2: num(x.quiet_blocks) != null ? 'last act ' + inTime(x.quiet_blocks) + ' ago' : 'never seen' }, nav));
            });
          },
          power: function (p, nav) {
            p.appendChild(kv([['In', en ? kw(en.capacity) : null], ['Allocated', en ? kw(en.alloc_load) : null], ['Structs draw', en ? kw(en.structs_draw) : null]]));
            gsubs.forEach(function (s) { p.appendChild(substationRow(s, nav)); });
          },
          record: function (p) {
            return read('terminal_tearsheet', { id: id }).then(function (t) {
              if (!t || str(t.id) !== id) { p.appendChild(state('No record read')); return; }
              p.appendChild(kv([['Planets complete', t.planets && t.planets.count != null ? commas(t.planets.count) : (g.planets_complete != null ? commas(g.planets_complete) : null)],
                ['Members in view', t.members_in_snapshot != null ? commas(t.members_in_snapshot) : null]]));
            });
          },
        },
      };
    });
  };
  function substationRow(s, nav) {
    return row({ cls: 'wrap', t: [{ ref: { kind: 'substation', id: s.id }, t: ['Substation ', { id: s.id }] }], vit: substationStrip(s) }, nav);
  }
  // A substation's one strip (§5a), everywhere it appears.
  function substationStrip(s) {
    var out = [];
    if (num(s.capacity_mw) != null) out.push(chip([{ val: kw(s.capacity_mw) }, ' in']));
    if (num(s.usable_mw) != null) out.push(chip([{ val: dec(s.usable_mw / 1e6) }, ' usable']));
    if (num(s.connection_count) != null) out.push(chip([{ val: commas(s.connection_count) }, ' connections']));
    if (num(s.share_mw) != null) out.push(pill('', ['share ' + kw(s.share_mw)]));
    if (num(s.connection_max_mw) > 0) out.push(chip(['cap ', { val: kw(s.connection_max_mw) }]));
    return out;
  }

  READ.planet = function (id, C) {
    return Promise.all([refOf(id), snapOf(id), read('mcp_raids')]).then(function (r) {
      var ref = r[0] || {}, snap = r[1], raids = ((r[2] && r[2].raids) || []).filter(function (x) { return x && str(x.planet_id) === id; });
      var owner = str((snap && snap.owner) || (ref.owner && ref.owner.id) || '');
      var ownerName = str((snap && snap.owner_name) || (ref.owner && ref.owner.name) || '');
      var role = window.StructsVerbs.roleOf('planet', { owner: owner, me: C.ours });
      var structs = ((snap && snap.structs) || []).filter(function (s) { return s && !s.destroyed; });
      var mine = structs.filter(function (s) { return s.side !== 'attacker'; });
      var cs = mine.filter(function (s) { return s.is_command; })[0];
      var gateUp = !!(cs && cs.online !== false);
      var live = raids.filter(function (x) { return x.live; })[0] || null;
      var last = raids.filter(function (x) { return !x.live; }).sort(function (a, b) { return (b.updated_ms || 0) - (a.updated_ms || 0); })[0] || null;
      var shield = snap && snap.planetary_shield != null ? snap.planetary_shield : ref.shield;
      var stored = snap && snap.stored_ore != null ? snap.stored_ore : null;
      var defenders = mine.filter(function (s) { return s.defending || s.protects; }).length;
      var vit = [];
      if (shield != null) vit.push(chip([commas(shield), { u: 'shield' }]));
      if (stored != null) vit.push(chip([ore(stored), { u: 'ore', c: 'u-ore' }]));
      else if (ref.ore_text) vit.push(chip([str(ref.ore_text), { u: 'ore', c: 'u-ore' }]));
      if (snap) vit.push(gateUp ? chip(['shields up']) : pill('warn', ['window open']));
      vit.push(live ? pill('them', ['Raid', SEP, 'since ' + hhmm(live.updated_ms)])
        : chip(last ? ['No raid', SEP, 'last ' + hhmm(last.updated_ms), SEP, rawWords(last.status)] : ['No raid']));
      if (snap) vit.push(chip([String(defenders), { u: 'defenders' }]));
      var you = role === 'you';
      var art = 'img/non_standard_icons/shield_' + (live ? 'breached' : (gateUp ? 'secure' : 'vulnerable')) + '_' + (you ? 'player' : 'raid_enemy') + '.png';
      return {
        kind: 'planet', id: id, title: 'Planet', sep: ' ', art: { src: art },
        sub: owner ? [{ t: [personRef(owner, ownerName)], cls: 'nw' }] : [],
        pill: you ? { cls: 'fill-you', t: 'You' } : null,
        vitals: vit, room: true,
        verbs: { role: role, state: {} },
        targets: { map: { planetId: id }, room: id, simulate: true },
        tabs: {
          overview: function (p, nav) {
            structRows(snap, C, nav, function (s) { return s.side !== 'attacker'; }).forEach(function (n) { p.appendChild(n); });
            if (!snap) p.appendChild(state('Map not read'));
            var lines = raids.slice(0, 3).map(raidLine);
            if (lines.length) p.appendChild(feed(lines, nav));
          },
          activity: activityPlanet(id, raids),
          map: function (p, nav) { p.appendChild(snap ? planetMap(snap, C, nav) : state('Map not read')); },
          power: function (p) {
            var slots = (snap && snap.slots) || {};
            p.appendChild(kv(AMBITS.map(function (a) {
              var n = structs.filter(function (s) { return str(s.ambit) === a && s.category === 'planet'; }).length;
              return [cap1(a) + ' slots', slots[a] != null ? n + ' of ' + slots[a] : null];
            }).concat([['Structs', ref.structs_text ? str(ref.structs_text).replace(' / ', ' of ') : null]])));
          },
          record: function (p, nav) {
            p.appendChild(raids.length ? feed(raids.map(raidLine), nav) : state('No raids recorded'));
          },
        },
      };
    });
  };
  function rawWords(s) { return str(s).replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase(); }
  function raidLine(x) {
    return { tm: hhmm(x.updated_ms), actor: 'REGISTRY', ic: x.live ? 'them' : 'n', pin: !!(x.live && x.our_side === 'defender'),
      t: [{ ref: { kind: 'raid', id: x.planet_id }, t: ['Raid ', { id: x.planet_id }] }, SEP, rawWords(x.status),
        x.attacker ? SEP + str(x.attacker) : '', num(x.seized_ore) != null ? SEP + commas(x.seized_ore) + ' ore taken' : ''] };
  }
  function activityPlanet(id, raids) {
    return function (p, nav) {
      return read('mcp_raid_log', { planetId: id, limit: 40 }).then(function (d) {
        var rows = d && str(d.planet_id) === id ? (d.rows || []) : [];
        var lines = rows.map(function (x) { return { tm: str(x.time), actor: 'REGISTRY', ic: x.kind === 'combat' ? 'them' : 'n', t: [str(x.detail)] }; });
        if (!lines.length) lines = (raids || []).map(raidLine);
        p.appendChild(lines.length ? feed(lines, nav) : state('No activity'));
      });
    };
  }

  READ.fleet = function (id, C) {
    return Promise.all([refOf(id), snapOf(id), read('mcp_raids')]).then(function (r) {
      var ref = r[0] || {}, snap = r[1], raids = ((r[2] && r[2].raids) || []).filter(function (x) { return x && str(x.fleet_id) === id; });
      var owner = str(ref.owner && ref.owner.id || '');
      var role = window.StructsVerbs.roleOf('fleet', { owner: owner, me: C.ours });
      var live = raids.filter(function (x) { return x.live; })[0] || null;
      var loc = str(ref.location || (snap && snap.planet_id) || '');
      return {
        kind: 'fleet', id: id, title: 'Fleet', sep: ' ', room: true, art: { src: window.StructsRef ? window.StructsRef.art(1) : '' },
        sub: owner ? [personRef(owner, ref.owner && ref.owner.name)] : [],
        pill: role === 'you' ? { cls: 'fill-you', t: 'You' } : null,
        vitals: [
          loc ? chip([ref.away ? 'away on ' : 'home on ', { ref: { kind: 'planet', id: loc } }]) : chip(['location —']),
          ref.structs_text ? chip([str(ref.structs_text).replace(' / ', ' of '), { u: 'structs' }]) : null,
          live ? pill('them', ['raiding ', { id: live.planet_id }]) : chip(['No raid']),
        ].filter(Boolean),
        verbs: { role: role, state: {} },
        targets: { map: { fleetId: id }, room: id },
        tabs: {
          overview: function (p, nav) {
            structRows(snap, C, nav, function (s) { return s.category !== 'planet'; }).forEach(function (n) { p.appendChild(n); });
            if (!snap) p.appendChild(state('Map not read'));
          },
          activity: activityNotRead,
          map: function (p, nav) { p.appendChild(snap ? planetMap(snap, C, nav) : state('Map not read')); },
          power: function (p) { p.appendChild(state('No power reading for a fleet')); },
          record: function (p, nav) { p.appendChild(raids.length ? feed(raids.map(raidLine), nav) : state('No raids recorded')); },
        },
      };
    });
  };

  READ.struct = function (id, C) {
    return refOf(id).then(function (ref) {
      ref = ref || {};
      var loc = str(ref.planet_id || '');
      return (loc ? snapOf(loc) : Promise.resolve(null)).then(function (snap) {
        var R = window.StructsRef;
        var structs = ((snap && snap.structs) || []);
        var s = structs.filter(function (x) { return x && str(x.id) === id; })[0] || {};
        var owner = str(ref.owner || (ref.owner_ref && ref.owner_ref.id) || '');
        var ownerName = str((ref.owner_ref && ref.owner_ref.name) || (snap && owner === str(snap.owner) ? snap.owner_name : '') || '');
        var t = R ? R.type(ref.type_name || s.type_name || s) : null;
        var role = window.StructsVerbs.roleOf('struct', { owner: owner, me: C.ours });
        var hp = num(s.health != null ? s.health : ref.health), max = num(s.max_health);
        var online = ref.online != null ? !!ref.online : s.online !== false;
        var guarding = s.protects ? structs.filter(function (o) { return o.id === s.protects; })[0] || { id: s.protects } : null;
        var guardedBy = structs.filter(function (o) { return o.protects === id; });
        var amb = str(ref.ambit || s.ambit || '').toLowerCase();
        var word = R ? R.word(t ? t.id : ref.type_name) : str(ref.type_name || 'Struct');
        var vit = [];
        if (amb) vit.push(chip([amb]));
        if (hp != null) vit.push(chip([{ u: 'HP' }, ' ', max != null ? hp + ' of ' + max : String(hp)]));
        if (t && !NO_SHOT[t.id]) vit.push(chip([String(t.id === 1 || t.id === 3 ? 3 : 5), { u: 'per shot' }]));
        vit.push(ref.destroyed ? pill('warn', ['Destroyed']) : (ref.built === false ? pill('', ['Building']) : (online ? pill('', ['Online']) : pill('warn', ['Offline']))));
        if (guarding) vit.push(chip(['guarding ', { sref: guarding, ctx: { owner: false } }]));
        else vit.push(chip(guardedBy.length ? ['guarded by ', { sref: guardedBy[0], ctx: { owner: false } }] : ['guarded by —']));
        var place = loc ? (loc.indexOf('9-') === 0 ? 'fleet' : 'planet') : '';
        return {
          kind: 'struct', id: id, title: word, art: { src: R ? R.art(t ? t.id : ref.type_name) : '' }, copyInMenu: true,
          sub: joinParts([owner ? personRef(owner, ownerName) : null, loc ? [place + ' ', { ref: { kind: place, id: loc } }] : null, amb || null]),
          pill: role === 'you' ? { cls: 'fill-you', t: 'You' } : null,
          vitals: vit,
          verbs: { role: role, state: { online: online, guarding: !!guarding, destroyed: !!ref.destroyed, building: ref.built === false,
            isCommand: !!(t && t.id === 1), stealth: !!(t && STEALTH[t.id]) } },
          targets: { map: loc ? (place === 'fleet' ? { fleetId: loc } : { planetId: loc }) : null },
          tabs: {
            overview: function (p, nav) {
              p.appendChild(kv([
                ['Owner', owner ? [personRef(owner, ownerName)] : null],
                [cap1(place || 'Location'), loc ? [{ ref: { kind: place || kindOf(loc), id: loc } }] : null],
                ['Work', ref.work_text ? str(ref.work_text) : null],
                ['Guarding', guarding ? [{ sref: guarding, ctx: { owner: false } }] : null],
                ['Guarded by', guardedBy.length ? joinParts(guardedBy.map(function (g) { return { sref: g, ctx: { owner: false } }; })) : null],
              ], nav));
            },
            activity: activityNotRead,
            map: function (p, nav) { p.appendChild(snap ? planetMap(snap, C, nav, { select: id }) : state('Map not read')); },
            power: function (p) { p.appendChild(kv([['State', ref.destroyed ? 'destroyed' : (online ? 'online' : 'offline')], ['Built', ref.built === false ? 'no' : 'yes']])); },
            record: function (p) { p.appendChild(kv([['Work', ref.work_text ? str(ref.work_text) : null], ['HP', hp != null && max != null ? hp + ' of ' + max : null]])); },
          },
        };
      });
    });
  };

  READ.substation = function (id, C) {
    return Promise.all([refOf(id), read('terminal_substations'), read('mcp_allocations')]).then(function (r) {
      var ref = r[0] || {}, list = ((r[1] && r[1].substations) || []), allocs = r[2];
      var s = list.filter(function (x) { return x && str(x.id) === id; })[0] || null;
      var row0 = s || { capacity_mw: ref.capacity_mw, connection_count: ref.connections, usable_mw: null };
      var owner = str((s && s.owner) || '');
      var role = window.StructsVerbs.roleOf('substation', { owner: owner, me: C.ours, myGuild: C.myGuild });
      var arows = (allocs && Array.isArray(allocs.allocations) ? allocs.allocations : (Array.isArray(allocs) ? allocs : []))
        .filter(function (a) { return a && (str(a.destination_id) === id || str(a.destinationId) === id); });
      return {
        kind: 'substation', id: id, title: 'Substation', sep: ' ', art: { src: IC + 'icon-energy.png' },
        sub: owner ? [owner.indexOf('0-') === 0 ? { ref: { kind: 'guild', id: owner } } : personRef(owner, C.names[owner])] : [],
        pill: null,
        vitals: substationStrip(row0),
        verbs: { role: role, state: {} },
        targets: { section: ['power', 'market'] },
        tabs: {
          overview: function (p, nav) {
            p.appendChild(kv([['Owner', owner ? [owner.indexOf('0-') === 0 ? { ref: { kind: 'guild', id: owner } } : personRef(owner, C.names[owner])] : null],
              ['Standing', s && s.standing ? str(s.standing) : null], ['Closing', s && s.closing ? 'yes' : null],
              ['Share uncapped', s && s.capped ? kw(s.uncapped_share_mw) : null]], nav));
          },
          activity: activityNotRead,
          map: function (p) { p.appendChild(state(row0.connection_count != null ? commas(row0.connection_count) + ' connections' : 'No connections read')); },
          power: function (p, nav) {
            p.appendChild(h3('In' + SEP + (kw(row0.capacity_mw) || '—')));
            arows.forEach(function (a) {
              p.appendChild(row({ t: [str(a.source_label || a.source_id || a.sourceId || 'Allocation')], chips: [chip([{ val: kw(a.power_mw || a.power || a.capacity_mw) }])] }, nav));
            });
            p.appendChild(h3('Connections' + SEP + (row0.connection_count != null ? commas(row0.connection_count) : '—') + (num(row0.share_mw) != null ? SEP + 'share ' + kw(row0.share_mw) + ' each' : '')));
          },
          record: function (p) { p.appendChild(kv([['Load', kw(row0.load_mw != null ? row0.load_mw : ref.load_mw)], ['Capped', s ? (s.capped ? 'yes' : 'no') : null]])); },
        },
      };
    });
  };

  READ.reactor = function (id, C) {
    return read('mcp_infusions').then(function (d) {
      d = d || {};
      var rx = (d.reactors || []).filter(function (x) { return x && str(x.id) === id; })[0] || null;
      var infs = (d.infusions || []).filter(function (x) { return x && str(x.destination_id) === id; });
      var pend = (d.pending || []).filter(function (x) { return x && str(x.reactor_id) === id; });
      var capSum = infs.reduce(function (t, x) { return t + (num(x.capacity_mw) || 0); }, 0);
      var fuel = rx ? num(rx.our_fuel_ualpha) : infs.reduce(function (t, x) { return t + (num(x.fuel_ualpha) || 0); }, 0);
      var gId = str(rx && rx.guild_id || '');
      var role = rx && rx.is_our_guild ? 'member' : (fuel > 0 ? 'you' : 'other');
      var vit = [];
      if (infs.length) vit.push(chip([{ val: kw(capSum) }, ' capacity']));
      if (fuel != null) vit.push(chip([alpha(fuel).replace(/ α$/, ''), { u: 'α infused', c: 'u-a' }]));
      if (rx && num(rx.commission) != null) vit.push(chip(['commission ' + Math.round(rx.commission * 100) + '%']));
      if (rx && rx.jailed) vit.push(pill('warn', ['jailed']));
      return {
        kind: 'reactor', id: id, title: str(rx && rx.moniker || 'Reactor'), art: { src: 'img/reactor-64x92.png' },
        sub: gId ? [{ ref: { kind: 'guild', id: gId } }] : [],
        pill: rx && rx.is_our_guild ? { cls: 'you', t: 'Guild' } : null,
        vitals: vit,
        verbs: { role: role, state: { infused: fuel } },
        targets: { section: ['power', 'reactors'] },
        tabs: {
          overview: function (p, nav) {
            p.appendChild(kv([['Guild', gId ? [{ ref: { kind: 'guild', id: gId } }] : null], ['Infusers', rx && rx.infusers != null ? commas(rx.infusers) : null],
              ['Validator', rx ? rawWords(str(rx.status).replace(/^BOND_STATUS_/, '')) : null]], nav));
          },
          activity: activityNotRead,
          power: function (p, nav) {
            if (!infs.length) p.appendChild(state('Nothing infused'));
            infs.forEach(function (x) {
              p.appendChild(row({ cls: x.dead ? 'warn' : 'mine', t: [personRef(x.player_id, x.player_name)],
                s2: joinParts([alpha(x.fuel_ualpha) + ' infused', x.dead ? 'earning nothing' : '']), chips: [chip([{ val: kw(x.capacity_mw) }])] }, nav));
            });
          },
          record: function (p) {
            p.appendChild(kv([['Defusing', pend.length ? alpha(pend.reduce(function (t, x) { return t + (num(x.amount_ualpha) || 0); }, 0)) : null],
              ['Stake commission', rx && rx.stake_commission != null ? Math.round(rx.stake_commission * 100) + '%' : null]]));
            if (!pend.length && !rx) p.appendChild(state('No record read'));
          },
        },
      };
    });
  };

  READ.provider = function (id, C) {
    return Promise.all([refOf(id), read('terminal_providers')]).then(function (r) {
      var ref = r[0] || {}, mine = (((r[1] && r[1].providers) || []).filter(function (x) { return x && str(x.id) === id; })[0]) || null;
      var pv = ref.provider || {};
      var owner = str((mine && mine.owner) || (ref.owner && ref.owner.id) || '');
      var role = window.StructsVerbs.roleOf('provider', { owner: owner, me: C.ours });
      var rate = mine ? mine.rate || {} : { amount: pv.rate_amount, denom: pv.denom_label };
      var den = str(rate.denom || '');
      var rateWords = rate.amount != null ? str(rate.amount) + ' ' + (den === 'ualpha' || den === 'alpha' || den === '' ? 'α' : den) + '/kW·block' : null;
      var maxMw = mine ? num(mine.capacity_max) : num(pv.capacity_max);
      var sold = mine ? num(mine.sold_mw) || 0 : 0;
      var agr = (mine && mine.agreements) || [];
      var ends = agr.length ? agr.reduce(function (m, a) { return Math.min(m, num(a.blocks_left) || Infinity); }, Infinity) : null;
      var access = str((mine && mine.access) || ref.policy || '');
      var who = { openMarket: 'open market', guildMarket: 'guild only', closedMarket: 'closed' }[access] || (access ? rawWords(access) : null);
      var sub = str((mine && mine.substation_id) || '');
      return {
        kind: 'provider', id: id, title: 'Provider', sep: ' ', art: { src: IC + 'icon-energy.png' },
        sub: joinParts([owner ? personRef(owner, ref.owner && ref.owner.name) : null, sub ? ['on ', { ref: { kind: 'substation', id: sub } }] : null]),
        pill: role === 'you' ? { cls: 'fill-you', t: 'You' } : null,
        vitals: [rateWords ? chip([{ val: rateWords }]) : null, maxMw != null ? chip([{ val: kw(Math.max(0, maxMw - sold)) }, ' free']) : null, who ? chip([who]) : null].filter(Boolean),
        verbs: { role: role, state: { agreements: agr.length, agreementEnds: ends != null && isFinite(ends) ? inTime(ends) : '' } },
        targets: { section: ['power', 'market'], room: owner },
        tabs: {
          overview: function (p, nav) {
            p.appendChild(kv([['Owner', owner ? [personRef(owner, ref.owner && ref.owner.name)] : null], ['Substation', sub ? [{ ref: { kind: 'substation', id: sub } }] : null],
              ['Duration', mine ? commas(mine.duration_min) + '–' + commas(mine.duration_max) + ' blocks' : (pv.duration_min_text ? str(pv.duration_min_text) + '–' + str(pv.duration_max_text) : null)]], nav));
          },
          activity: activityNotRead,
          power: function (p, nav) {
            p.appendChild(kv([['Capacity', mine ? kw(mine.capacity_min) + '–' + kw(mine.capacity_max) : (pv.capacity_min_text ? str(pv.capacity_min_text) + '–' + str(pv.capacity_max_text) : null)],
              ['Sold', mine ? kw(sold) : null]]));
            agr.forEach(function (a) {
              p.appendChild(row({ t: [{ ref: { kind: 'agreement', id: a.id }, t: ['Agreement ', { id: a.id }] }], s2: joinParts([personRef(a.owner), 'ends in ' + inTime(a.blocks_left)]),
                chips: [chip([{ val: kw(a.capacity_mw) }])] }, nav));
            });
          },
          record: function (p) {
            var sum = function (xs) { return (xs || []).reduce(function (t, c) { return t + (c && c.denom === 'ualpha' ? num(c.amount) || 0 : 0); }, 0); };
            p.appendChild(mine ? kv([['Earnings waiting', alpha(sum(mine.earnings))], ['Collateral', alpha(sum(mine.collateral))], ['Income per block', mine.income_per_block != null ? commas(mine.income_per_block) : null]]) : state('No record read'));
          },
        },
      };
    });
  };

  READ.agreement = function (id, C) {
    return read('terminal_agreements', { player: C.meId || '' }).then(function (d) {
      d = d || {};
      var a = null, side = '';
      (d.bought || []).forEach(function (x) { if (x && str(x.id) === id) { a = x; side = 'bought'; } });
      (d.sold || []).forEach(function (x) { if (x && str(x.id) === id) { a = x; side = 'sold'; } });
      var den = a ? str(a.denom_label || '') : '';
      var rateWords = a && a.rate_amount != null ? str(a.rate_amount) + ' ' + (den === 'alpha' || den === '' ? 'α' : den) + '/kW·block' : null;
      return {
        kind: 'agreement', id: id, title: 'Agreement', sep: ' ', art: { src: IC + 'icon-energy.png' },
        sub: a ? joinParts([side === 'bought' ? 'you buy' : 'you sell', personRef(a.counterparty, C.names[a.counterparty])]) : [],
        pill: a ? { cls: 'fill-you', t: 'You' } : null,
        vitals: a ? [chip([{ val: kw(a.capacity) }]), rateWords ? chip([{ val: rateWords }]) : null,
          a.active === false ? pill('warn', ['ended']) : chip(['ends in ' + inTime(a.blocks_remaining)]),
          a.provider_id ? chip([{ ref: { kind: 'provider', id: a.provider_id } }]) : null].filter(Boolean) : [],
        verbs: { role: a ? 'you' : 'other', state: {} },
        targets: { section: ['power', 'market'] },
        tabs: {
          overview: function (p, nav) {
            if (!a) { p.appendChild(state('Not one of your agreements')); return; }
            p.appendChild(kv([['Provider', a.provider_id ? [{ ref: { kind: 'provider', id: a.provider_id } }] : null],
              ['With', a.counterparty ? [personRef(a.counterparty, C.names[a.counterparty])] : null],
              ['Ends', a.end_block != null ? ['block ', commas(a.end_block), SEP, 'in ' + inTime(a.blocks_remaining)] : null]], nav));
          },
          activity: activityNotRead,
          power: function (p) {
            if (!a) { p.appendChild(state('No reading')); return; }
            p.appendChild(kv([['Capacity', kw(a.capacity)], ['Rate', rateWords], ['Per block', a.per_block != null ? commas(a.per_block) + ' ' + (den === 'alpha' ? 'α' : den) : null]]));
          },
          record: function (p) {
            if (!a) { p.appendChild(state('No record read')); return; }
            p.appendChild(kv([['Started', a.start_block != null ? 'block ' + commas(a.start_block) : null], ['Ends', a.end_block != null ? 'block ' + commas(a.end_block) : null]]));
          },
        },
      };
    });
  };

  READ.raid = function (id, C) {
    return Promise.all([read('mcp_raids'), snapOf(id)]).then(function (r) {
      var rows = ((r[0] && r[0].raids) || []).filter(function (x) { return x && str(x.planet_id) === id; })
        .sort(function (a, b) { return (b.live ? 1 : 0) - (a.live ? 1 : 0) || (b.updated_ms || 0) - (a.updated_ms || 0); });
      var x = rows[0] || null, snap = r[1];
      var side = x && (x.our_side === 'attacker' || x.our_side === 'defender') ? x.our_side : 'spectator';
      var structs = ((snap && snap.structs) || []).filter(function (s) { return s && !s.destroyed; });
      var defCs = structs.filter(function (s) { return s.side !== 'attacker' && s.is_command; })[0];
      var attCs = structs.filter(function (s) { return s.side === 'attacker' && s.is_command; })[0];
      var gateUp = !!(defCs && defCs.online !== false);
      var difficulty = snap && snap.planetary_shield != null ? snap.planetary_shield : (x && x.shield ? x.shield.planetary_shield : null);
      var since = snap && snap.block_start_raid != null ? snap.block_start_raid : (x && x.shield ? x.shield.block_start_raid : null);
      var fleet = str((x && x.fleet_id) || (snap && snap.raiding_fleet) || '');
      // The defender's gate verbs hold only while the raid is live (§5b).
      var gate = side === 'defender' && x && x.live ? {
        csOffline: !!(defCs && defCs.online === false),
        blocker: structs.some(function (s) { return s.side !== 'attacker' && !s.is_command && s.online !== false; }),
        canAttack: !!(attCs && structs.some(function (s) { return s.side !== 'attacker' && !s.is_command && s.online !== false; })),
      } : {};
      var vit = [];
      if (x || snap) vit.push(chip(['attacker ', str((x && x.attacker) || (snap && snap.raider_name) || '—')]));
      if (fleet) vit.push(chip(['fleet ', { ref: { kind: 'fleet', id: fleet } }]));
      if (snap) vit.push(gateUp ? chip(['shields up']) : pill('warn', ['window open' + (since != null ? ' since ' + commas(since) : '')]));
      if (difficulty != null) vit.push(chip(['difficulty ' + commas(difficulty)]));
      if (x && !x.live) vit.push(chip([rawWords(x.status)]));
      return {
        kind: 'raid', id: id, title: 'Raid', art: { src: IC + 'icon-attacker.png' },
        sub: [{ ref: { kind: 'planet', id: id }, t: ['Planet ', { id: id }] }],
        pill: x && x.live ? (side === 'defender' ? { cls: 'fill-them', t: 'Raid on us' } : { cls: 'them', t: 'Live' }) : null,
        vitals: vit,
        verbs: { role: side, state: { gate: gate } },
        targets: { map: { planetId: id }, room: id, simulate: true },
        tabs: {
          overview: function (p, nav) {
            if (!x && !snap) { p.appendChild(state('No raid read on this planet')); return; }
            p.appendChild(kv([['Status', x ? rawWords(x.status) : (snap ? rawWords(snap.raid_status) : null)],
              ['Attacker', x && x.attacker ? str(x.attacker) : (snap && snap.raider_id ? [personRef(snap.raider_id, snap.raider_name)] : null)],
              ['Defender', x && x.defender ? str(x.defender) : (snap && snap.owner ? [personRef(snap.owner, snap.owner_name)] : null)],
              ['Ore taken', x && num(x.seized_ore) != null ? commas(x.seized_ore) + ' ore' : null], ['Your side', side]], nav));
          },
          activity: activityPlanet(id, rows),
          map: function (p, nav) { p.appendChild(snap ? planetMap(snap, C, nav, { raid: false }) : state('Map not read')); },
        },
      };
    });
  };

  function orderKey(id) {
    var s = str(id).toLowerCase().replace(/^auto_/, '');
    if (ORDER_NAMES[s]) return s;
    for (var k in ORDER_NAMES) if (ORDER_NAMES[k].toLowerCase() === s) return k;
    return s;
  }
  READ.order = function (id) {
    var key = orderKey(id);
    return Promise.all([read('mcp_config_bundle'), feedAbout(null, 'auto_' + key)]).then(function (r) {
      var loops = (r[0] && r[0].loops) || {};
      var cfg = loops[key] || null;
      var lines = r[1] || [];
      var name = ORDER_NAMES[key] || cap1(id);
      var running = !!(cfg && cfg.enabled);
      var budget = cfg ? (cfg.max_per_hour != null ? cfg.max_per_hour : (cfg.max_shots_per_hour != null ? cfg.max_shots_per_hour : null)) : null;
      return {
        kind: 'order', id: key, title: name, hideId: true, art: { src: 'img/structs/pdc/pdc-struct-base.png' },
        sub: SPENDS_CHARGE[key] ? ['spends charge'] : [],
        pill: null,
        vitals: [
          cfg ? { st: running ? 'running' : 'holding' } : pill('warn', ['not set up']),
          budget != null ? chip(['budget ' + budget + '/h']) : null,
          lines.length ? chip(['last act ' + hhmm(lines[0].ts_ms)]) : chip(['last act —']),
          chip(['set by —']),
        ].filter(Boolean),
        verbs: { role: 'you', state: { holding: cfg ? !running : false } },
        targets: { section: ['orders', 'orders'] },
        tabs: {
          overview: function (p) {
            if (!cfg) { p.appendChild(state('No such Order')); return; }
            p.appendChild(kv(Object.keys(cfg).filter(function (k) { var v = cfg[k]; return v == null || typeof v !== 'object'; }).slice(0, 16)
              .map(function (k) { return [k.replace(/_/g, ' '), str(cfg[k])]; })));
          },
          activity: activityNotRead,
          record: function (p) { p.appendChild(kv([['Acts in feed', commas(lines.length)]])); },
        },
      };
    }).then(function (m) {
      // P3-O: once mcp_orders_status answers, the Order's row (orders.js) gives
      // its name, scope, state, budget, last act and who set it (B5:3, 4).
      return window.Orders && window.Orders.live() ? window.Orders.dossierModel(m, id) : m;
    });
  };

  READ.behaviour = function (id, C) {
    var key = str(id).replace(/^bh-/, '');
    return read('mcp_profiles_get').then(function (d) {
      d = d || {};
      var b = (d.profiles || []).filter(function (x) { return x && str(x.id) === key; })[0] || null;
      var label = b ? str(b.label) : '';
      var word = label.split(/\s+—\s+/)[0] || cap1(key);
      var caps = b && b.capabilities ? b.capabilities : {};
      var runs = [caps.raids ? 'Raid' : null, caps.auto_defends ? 'Defend' : null, caps.refines ? 'Refine' : null, caps.sweeps_alpha ? 'Sweep' : null].filter(Boolean);
      var n = d.assigned && d.assigned[key] != null ? d.assigned[key] : Object.keys(C.reps).filter(function (pid) { return C.reps[pid].role === key; }).length;
      return {
        kind: 'behaviour', id: 'bh-' + key, title: word, art: { src: 'img/structs/starfighter/starfighter-struct-base.png' },
        sub: [b && b.builtin ? 'built in' : 'yours'],
        pill: null,
        vitals: b ? [chip(['runs ' + (runs.length ? runs.join(SEP) : 'nothing')]), chip(['quota —']), chip(['now ' + commas(n) + (n === 1 ? ' replicant' : ' replicants')]),
          chip(['copied from ' + (b.forked_from ? str(b.forked_from) : (b.builtin ? '—' : '—'))])] : [pill('warn', ['not found'])],
        verbs: { role: 'you', state: {} },
        targets: { section: ['armada', 'behaviours'] },
        tabs: {
          overview: function (p) {
            if (!b) { p.appendChild(state('No such Behaviour')); return; }
            p.appendChild(kv([['Temperament', b.temperament_label ? str(b.temperament_label) : null], ['Verdict', b.preview && b.preview.verdict ? str(b.preview.verdict).toLowerCase() : null],
              ['Blind', b.preview && b.preview.blind && b.preview.blind.length ? b.preview.blind.join(', ') : null]]));
            (b.loadout || []).forEach(function (l) {
              var R = window.StructsRef;
              p.appendChild(row({ art: R && R.art(l.type_name) ? { src: R.art(l.type_name) } : null, t: [R ? R.word(l.type_name) : str(l.type_name)],
                s2: joinParts([str(l.target), str(l.ambit)]), chips: [chip(['× ' + str(l.want)])] }));
            });
          },
          activity: activityNotRead,
          record: function (p) { p.appendChild(kv([['Replicants', commas(n)], ['Schema', b && b.schema != null ? str(b.schema) : null]])); },
        },
      };
    });
  };

  // ── Drawing ─────────────────────────────────────────────────────────────
  function readModel(kind, id) {
    var k = READ[kind] ? kind : kindOf(id);
    if (!READ[k]) return Promise.resolve(null);
    return context().then(function (C) { return READ[k](id, C).then(function (m) { m.ctx = C; return m; }); });
  }

  function artNode(m, sprite) {
    if (m.art && m.art.pfp !== undefined) {
      var f = el('span', 'pfp');
      if (window.StructsPfp) window.StructsPfp.fillPortrait(f, m.art.pfp || null);
      return f;
    }
    if (m.art && m.art.src) { var im = el('img', 'sprite'); im.src = m.art.src; im.alt = ''; return im; }
    return null;
  }

  function nameWords(m) { return m.hideId ? m.title : m.title + (m.sep || SEP) + m.id; }
  /* The Dossier's accessible name, which is also a popped-out window's bar
   * (DESIGN §9a "Window names", §5): `Dossier · ‹Kind› ‹name›`. A planet, fleet,
   * raid, substation, provider or agreement is named by its id; a struct too
   * (its own Dossier is where its id is drawn, §2e). */
  function winWords(m) {
    var name = m.hideId ? m.title : (m.title === KIND_WORD[m.kind] || m.kind === 'raid' || m.kind === 'struct' ? m.id : m.title);
    return 'Dossier' + SEP + KIND_WORD[m.kind] + ' ' + name;
  }

  function draw(host, m, opts) {
    opts = opts || {};
    var where = opts.where === 'window' ? 'window' : 'pane';
    var trail = opts.trail || [];
    var nav = function (kind, id) { go(host, kind, id, opts, trail.concat([{ kind: m.kind, id: m.id, name: nameWords(m) }])); };
    host.innerHTML = '';
    host._dosOpts = opts;   // P2-T: the Ticket re-draws this Dossier after a result
    host.setAttribute('data-kind', m.kind);
    host.setAttribute('data-id', m.id);
    host.setAttribute('aria-label', winWords(m));

    // The pane's head (B3:1–4): Dossier · Back · Pop out · Esc. A window has its own bar.
    if (where === 'pane') {
      var head = host.appendChild(el('div', 'pnl-h'));
      head.appendChild(el('span', 't', 'Dossier'));
      if (trail.length) {
        var back = head.appendChild(el('button', 'lb', 'Back'));
        back.type = 'button';
        back.setAttribute('aria-label', 'Back to ' + trail[trail.length - 1].name + ', ⌘[');
        back.addEventListener('click', function () { var t = trail[trail.length - 1]; go(host, t.kind, t.id, opts, trail.slice(0, -1)); });
      }
      head.appendChild(el('span', 'grow'));
      var pop = head.appendChild(el('a', 'door', 'Pop out'));
      pop.href = dossierUrl(m.kind, m.id);
      pop.addEventListener('click', function (e) {
        e.preventDefault();
        popOut(m.kind, m.id, m.hideId || /^(player|replicant|guild|reactor|order|behaviour)$/.test(m.kind) ? m.title : null);
        if (opts.command && opts.command.closeDossier) opts.command.closeDossier();
      });
      head.appendChild(window.Ticket && window.Ticket.keycaps ? window.Ticket.keycaps('esc', { d: doc }) : el('kbd', 'kbd v-key', 'Esc'));   // r24 K3
    } else {
      windowBar(host, m, opts, trail);
    }

    // Header: art · name · id + Copy · owner · standing pill · Comms unread.
    var h = host.appendChild(el('div', 'dos-h'));
    var art = artNode(m);
    if (art) h.appendChild(art);
    var col = h.appendChild(el('div', 'col grow g2'));
    var idl = col.appendChild(el('div', 'idl'));
    var hn = idl.appendChild(el(where === 'window' ? 'h1' : 'h2', 'lbl'));
    hn.tabIndex = -1;
    hn.appendChild(doc.createTextNode(m.title));
    if (!m.hideId) {
      hn.appendChild(doc.createTextNode(m.sep || SEP));
      hn.appendChild(el('span', 'id', m.id));
      var cp = idl.appendChild(el('button', 'lb cp', 'Copy'));
      cp.type = 'button';
      cp.setAttribute('aria-label', 'Copy id ' + m.id);
      cp.addEventListener('click', function () { copyText(m.id); });
    }
    if (m.sub && m.sub.length) put(col.appendChild(el('span', 'xs hint')), m.sub, nav);
    if (m.pill) h.appendChild(el('span', 'pill' + (m.pill.cls ? ' ' + m.pill.cls : ''), m.pill.t));
    if (m.unread > 0) {
      var rd = h.appendChild(el('a', 'door', 'Room '));
      rd.href = '#';
      rd.appendChild(el('span', 'badge gold', m.unread));
      rd.setAttribute('aria-label', 'Room ' + nameWords(m) + ', ' + m.unread + ' unread');
      rd.addEventListener('click', function (e) { e.preventDefault(); act(m, 'room'); });
    }

    // Vitals (§5a): state only, a list.
    var v = host.appendChild(el('div', 'dos-v'));
    v.setAttribute('role', 'list');
    v.setAttribute('aria-label', 'Vitals');
    (m.vitals || []).forEach(function (c) {
      var n = c.st != null ? el('span', 'pill st' + (c.st === 'running' ? '' : ' warn'), c.st)
        : el('span', c.pill != null ? 'pill' + (c.pill ? ' ' + c.pill : '') : 'chip');
      if (c.st == null) put(n, c.t, nav);
      n.setAttribute('role', 'listitem');
      v.appendChild(n);
    });

    // Tabs: one row, a tablist; ROOM is a verb, never a tab; a tab never changes the bar.
    var tabs = TABS[m.kind] || ['overview'];
    var on = opts.tab && tabs.indexOf(opts.tab) >= 0 ? opts.tab : tabs[0];
    var tl = host.appendChild(el('div', 'tabs sm'));
    tl.setAttribute('role', 'tablist');
    tl.setAttribute('aria-label', 'Dossier');
    var panel = el('div', 'pnl-b grow');
    panel.setAttribute('role', 'tabpanel');
    var btns = tabs.map(function (t) {
      var b = tl.appendChild(el('button', t === on ? 'on' : null, TAB_WORD[t]));
      b.type = 'button';
      b.setAttribute('role', 'tab');
      b.setAttribute('data-tab', t);
      b.id = 'dos-tab-' + t;
      b.setAttribute('aria-selected', t === on ? 'true' : 'false');
      b.tabIndex = t === on ? 0 : -1;
      b.addEventListener('click', function () { show(t); });
      b.addEventListener('keydown', function (e) {
        var i = tabs.indexOf(t), j = e.key === 'ArrowRight' ? i + 1 : (e.key === 'ArrowLeft' ? i - 1 : null);
        if (j == null) return;
        e.preventDefault();
        j = (j + tabs.length) % tabs.length;
        show(tabs[j]); btns[j].focus();
      });
      return b;
    });
    host.appendChild(panel);
    function show(t) {
      on = t;
      btns.forEach(function (b) {
        var sel = b.getAttribute('data-tab') === t;
        b.className = sel ? 'on' : '';
        b.setAttribute('aria-selected', sel ? 'true' : 'false');
        b.tabIndex = sel ? 0 : -1;
      });
      panel.innerHTML = '';
      panel.setAttribute('aria-labelledby', 'dos-tab-' + t);
      panel.setAttribute('data-tab', t);
      var fn = m.tabs && m.tabs[t];
      // P2-S: Activity is the attributed feed (FeedLine, mcp_feed_lines by subject),
      // word for word as Sitrep and ⌘K draw it; `Activity not read` if it fails.
      if (t === 'activity' && window.FeedLine && window.FeedLine.activityTab) fn = window.FeedLine.activityTab(m.kind, m.id, fn, { me: m.ctx && m.ctx.ours, nav: nav });
      var done = null;
      try { done = fn ? fn(panel, nav) : null; } catch (e) { panel.appendChild(state('Not read')); }
      if (!fn) panel.appendChild(state('Nothing here'));
      host._dosTabDone = Promise.resolve(done).catch(function () { panel.appendChild(state('Not read')); });
      return host._dosTabDone;
    }

    // The verb bar (§5d), from the one table.
    drawBar(host, m);
    show(on);
    host._dosShow = show;
    return host._dosTabDone;
  }

  function verbCtx(m) {
    var v = m.verbs || {};
    var st = Object.assign({}, v.state || {});
    // A look verb with nowhere to look is dim, with that state as its reason.
    return { role: v.role, state: st };
  }
  function drawBar(host, m) {
    var SV = window.StructsVerbs;
    if (!SV) return;
    var b = SV.bar(m.kind, verbCtx(m));
    var bar = host.appendChild(el('div', 'vbar'));
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', 'Verbs');
    bar.setAttribute('data-role', b.role);
    m._host = host;   // P2-T: a verb's Ticket opens in this host
    b.slots.forEach(function (e) {
      var live = !e.na && !!handler(m, e.key);
      var btn = bar.appendChild(el('button', 'btn' + (e.pri && live ? ' pri' : '') + (live ? '' : ' na')));
      btn.type = 'button';
      btn.setAttribute('data-verb', e.key);
      btn.appendChild(doc.createTextNode(e.plan || e.label));
      if (e.mark) { btn.appendChild(doc.createTextNode(' ')); btn.appendChild(el('span', 'opn', e.mark)); }
      if (!live) btn.setAttribute('aria-disabled', 'true');
      else btn.addEventListener('click', function () { act(m, e.key, btn); });
    });
    var more = bar.appendChild(el('button', 'door more', '⋯'));
    more.type = 'button';
    more.setAttribute('aria-haspopup', 'menu');
    more.setAttribute('aria-expanded', 'false');
    more.setAttribute('aria-label', nameWords(m) + ', more');
    b.dimr.forEach(function (r) { bar.appendChild(el('span', 'dimr', r)); });

    // ⋯: the overflow in table order, a rule, then ▲; Copy id and Pin after.
    var menu = el('div', 'menu hidden');
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', nameWords(m) + ', more');
    var item = function (label, cls, fn, key) {
      var it = menu.appendChild(el('button', cls || null, label));
      it.type = 'button';
      it.setAttribute('role', 'menuitem');
      if (key) it.setAttribute('data-verb', key);
      if (fn) it.addEventListener('click', function () { close(); fn(); });
      else { it.className = (it.className ? it.className + ' ' : '') + 'na'; it.setAttribute('aria-disabled', 'true'); }
      return it;
    };
    b.more.forEach(function (e) {
      var live = !e.na && handler(m, e.key);
      var it = item(e.label + (e.mark ? ' ' + e.mark : ''), null, live ? function () { act(m, e.key); } : null, e.key);
      if (e.reason) it.appendChild(el('span', 'r', e.reason));
    });
    if (m.copyInMenu) item('Copy id', null, function () { copyText(m.id); });
    item('Pin', null, null);
    if (b.dz.length) {
      menu.appendChild(el('span', 'sep')).setAttribute('role', 'separator');
      b.dz.forEach(function (e) {
        var it = item(e.label, 'dz', null, e.key);
        // ── P5-W: a ▲ act that exists (a raid's Call off) signs on press and hold ──
        var fn = !e.na && handler(m, e.key);
        if (fn && window.Ticket && window.Ticket.hold) {
          it.classList.remove('na');
          it.removeAttribute('aria-disabled');
          window.Ticket.hold(it, function () { close(); act(m, e.key); });
        }
        // ── end P5-W ──
      });
    }
    host.appendChild(menu);
    function close() { menu.classList.add('hidden'); more.setAttribute('aria-expanded', 'false'); }
    more.addEventListener('click', function () {
      var open = menu.classList.contains('hidden');
      menu.classList.toggle('hidden', !open);
      more.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (open && menu.firstChild && menu.firstChild.focus) menu.firstChild.focus();
    });
    menu.addEventListener('keydown', function (e) { if (e.key === 'Escape') { e.stopPropagation(); close(); more.focus(); } });
  }

  // The look and talk verbs Phase 1 can take. Everything that writes waits for the Ticket.
  function handler(m, key) {
    var t = m.targets || {};
    // ── r24 6B: a guild that is not yours: Target · Trade · Talk · Standing (diplomacy.js) ──
    if (m.kind === 'guild' && window.Diplomacy && (key === 'target' || key === 'trade' || key === 'talk' || key === 'standing')) return function (src) { return dipVerb(m, key, src); };
    // ── P4-G: Send and Approve open their Ticket (send.js, guild.js) in this Dossier ──
    if (m._host && ((key === 'send' && window.Send) || (key === 'approve' && window.GuildSection))) return function () { return openActTicket(m, key); };
    // ── P2-T: the struct acts open their Ticket (ticket.js) ──
    if (window.Ticket && window.Ticket.handles(key) && m._host) return function () { openTicket(m, key); };
    // ── P3-O: an Order's Hold / Resume (orders.js), once Orders is live ──
    if (m.kind === 'order' && (key === 'hold' || key === 'resume') && window.Orders && window.Orders.live() && window.Orders.find(m.id)) return function () { return window.Orders.dossierAct(m, key, m._host); };
    // ── P3 integration: a replicant's Set behaviour opens Armada's Ticket (armada.js) ──
    if (key === 'set_behaviour' && m.kind === 'replicant' && window.Armada && window.Armada.setBehaviour) return function () { return window.Armada.setBehaviour([String(m.id)]); };
    // ── P6-C: Ping ▸ opens the one Ping Ticket in the pane (chat-ping.js, B12:2) ──
    if (key === 'ping' && window.StructsPing && m._host) return function () { return window.StructsPing.inDossier(m); };
    if (key === 'map') return t.map ? function () { return invoke('mcp_raid_view_open', t.map); } : (t.section ? function () { goSection(t.section); } : null);
    if (key === 'room' || key === 'message') return t.room ? function () { return invoke('matrix_open', { subject: t.room, draft: null }); } : null;
    // ── P5-W: Simulate ‹planet› › opens the Simulator on that raid (war.js hands the planet over) ──
    if (key === 'simulate' && t.simulate && window.War && window.War.simulate && (t.map && t.map.planetId)) return function () { return window.War.simulate({ planet: t.map.planetId }); };
    if (key === 'simulate') return t.simulate ? function () { return invoke('simulator_open', {}); } : null;
    if (key === 'log') return t.section ? function () { goSection(t.section); } : null;
    return null;
  }
  /* ── P2-T: a Ticket in the Dossier (DESIGN §5c) ──────────────────────────
   * It takes the pane below the header while open; Cancel or Esc gives the
   * vitals, tabs and bar back. After a result the Dossier re-reads and the
   * result line sits under the vitals, with focus. */
  function openTicket(m, key) {
    var host = m._host, T = window.Ticket;
    var covered = Array.prototype.slice.call(host.children).filter(function (c) {
      return !c.classList.contains('pnl-h') && !c.classList.contains('dos-h');
    });
    var box = host.appendChild(el('div', 'pnl-b tk-host'));
    var map = (m.targets && m.targets.map) || {};
    var where = m.kind === 'planet' || m.kind === 'fleet' ? m.id : (map.planetId || map.fleetId || null);
    var slot = null;
    T.open(box, {
      act: key, subject: { kind: m.kind, id: m.id, where: where }, form: 'res',
      onOpen: function () { covered.forEach(function (c) { c.classList.add('hidden'); }); },
      onClose: function (why) {
        if (box.parentNode) box.parentNode.removeChild(box);
        if (why !== 'result') covered.forEach(function (c) { c.classList.remove('hidden'); });
      },
      slot: function () {
        covered.forEach(function (c) { c.classList.remove('hidden'); });
        var v = host.querySelector('.dos-v');
        slot = el('div', 'tk-res');
        if (v && v.parentNode) v.parentNode.insertBefore(slot, v.nextSibling); else host.appendChild(slot);
        return slot;
      },
      onResult: function (lines) {
        // What landed is drawn: the Dossier re-reads; the result line stays under the vitals, with focus.
        render(host, m.kind, m.id, Object.assign({}, host._dosOpts || {}, { tab: null })).then(function () {
          var v = host.querySelector('.dos-v');
          if (v && v.parentNode) v.parentNode.insertBefore(slot, v.nextSibling); else host.appendChild(slot);
          var last = lines[lines.length - 1];
          if (last && last.focus) last.focus();
        });
      },
    }).catch(function () { covered.forEach(function (c) { c.classList.remove('hidden'); }); });
  }
  /* ── P4-G: a Ticket that is not a struct act's (send.js, guild.js), in this
   * Dossier the way openTicket draws one: it takes the pane below the header;
   * its result sits under the vitals after the Dossier re-reads. */
  function openActTicket(m, key) {
    var host = m._host;
    var covered = Array.prototype.slice.call(host.children).filter(function (c) {
      return !c.classList.contains('pnl-h') && !c.classList.contains('dos-h') && !c.classList.contains('dos-v');
    });
    var box = host.appendChild(el('div', 'pnl-b tk-host'));
    var slot = el('div', 'tk-res');
    var under = function () {
      var v = host.querySelector('.dos-v');
      if (v && v.parentNode) v.parentNode.insertBefore(slot, v.nextSibling); else host.appendChild(slot);
      return slot;
    };
    var o = {
      slot: function () { covered.forEach(function (c) { c.classList.remove('hidden'); }); return under(); },
      onOpen: function () { covered.forEach(function (c) { c.classList.add('hidden'); }); },
      onClose: function (why) {
        if (box.parentNode) box.parentNode.removeChild(box);
        if (why !== 'result') covered.forEach(function (c) { c.classList.remove('hidden'); });
      },
      onResult: function (lineEl) {
        render(host, m.kind, m.id, Object.assign({}, host._dosOpts || {}, { tab: null })).then(function () {
          under();
          if (lineEl && lineEl.parentNode !== slot) slot.appendChild(lineEl);
          if (lineEl && lineEl.focus) lineEl.focus();
        });
      },
    };
    if (key === 'send') return window.Send.open(box, Object.assign({ to: [{ player: m.id, name: m.title || m.id }] }, o)).catch(function () { o.onClose('cancel'); });
    return window.GuildSection.read().then(function () {
      return window.GuildSection.approve(m.kind === 'player' ? [String(m.id)] : [], Object.assign({ host: box }, o));
    }).catch(function () { o.onClose('cancel'); });
  }
  function act(m, key, src) {
    var fn = handler(m, key);
    if (!fn) return;
    try { var p = fn(src); if (p && p.catch) p.catch(function () {}); } catch (e) { /* nothing to undo */ }
  }
  /* ── r24 6B: a guild's Target ▸ · Trade ▸ · Talk ▸ · Standing ▾ act through
   * Diplomacy (D1:3): Standing ▾ and Target ▸ open their menu under the button;
   * a result sits under the vitals, with Undo, and the Dossier re-reads. */
  function dipVerb(m, key, src) {
    var host = m._host;
    var slot = el('div', 'tk-res');
    var under = function () {
      var v = host && host.querySelector('.dos-v');
      if (v && v.parentNode) v.parentNode.insertBefore(slot, v.nextSibling); else if (host) host.appendChild(slot);
      return slot;
    };
    return window.Diplomacy.verb(key, m, {
      anchor: src || null,
      slot: under,
      redraw: function () {
        if (!host) return null;
        return render(host, m.kind, m.id, Object.assign({}, host._dosOpts || {}, { tab: null })).then(function () { under(); });
      },
    });
  }
  function goSection(sec) {
    var C = window.Command;
    if (C && C.go && !/[?&]view=dossier/.test(location.search || '')) { C.go(sec[0], sec[1]); return; }
    if (window.opener && window.opener.Command && window.opener.Command.go) window.opener.Command.go(sec[0], sec[1]);
  }
  function copyText(t) {
    try { if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(String(t)).catch(function () {}); } catch (e) { /* no clipboard */ }
  }

  function dossierUrl(kind, id) {
    var C = window.Command;
    if (C && C.dossierUrl) return C.dossierUrl(kind, id);
    return 'command.html?view=dossier&kind=' + encodeURIComponent(kind || '') + '&id=' + encodeURIComponent(id || '');
  }
  // Pop out: the Dossier as its own window (EVE Show Info). The native window
  // label for it is Phase 2 Rust work; a webview window.open stands in.
  function popOut(kind, id, name) {
    var web = function () {
      try { window.open(dossierUrl(kind, id), 'dossier-' + kind + '-' + String(id).replace(/[^0-9A-Za-z-]/g, ''), 'width=460,height=720'); } catch (e) { /* blocked */ }
    };
    // Phase 2 (P2-R): the native trusted window `dossier-<kind>-<id>`; window.open on an older build.
    var args = { kind: kind, id: String(id).replace(/^raid:/, '') };
    if (name) args.name = String(name);
    invoke('mcp_dossier_window', args).catch(web);
  }
  // A popped-out Dossier's window bar: `Dossier · ‹Kind› ‹name›` and Pop in only.
  function windowBar(host, m, opts, trail) {
    var t = doc.getElementById('cmd-title');
    var words = winWords(m);
    if (t) t.textContent = words;
    doc.title = words.replace(/ /g, ' ');
    var doors = doc.getElementById('cmd-bar-doors');
    if (!doors) return;
    doors.innerHTML = '';
    if (trail.length) {
      var back = doors.appendChild(el('button', 'lb', 'Back'));
      back.type = 'button';
      back.setAttribute('aria-label', 'Back to ' + trail[trail.length - 1].name);
      back.addEventListener('click', function () { var x = trail[trail.length - 1]; go(host, x.kind, x.id, opts, trail.slice(0, -1)); });
    }
    if (opts.from === 'comms') return;
    var pin = doors.appendChild(el('button', 'lb', 'Pop in'));
    pin.type = 'button';
    pin.addEventListener('click', function () {
      var o = window.opener;
      try { if (o && o.Command && o.Command.openDossier) { o.Command.openDossier(m.kind, m.id); window.close(); } } catch (e) { /* another origin */ }
    });
  }

  function go(host, kind, id, opts, trail) {
    var C = opts.command;
    if (opts.where !== 'window' && C && C.openDossier) { C.openDossier(kind, id, { trail: trail }); return; }
    render(host, kind, id, Object.assign({}, opts, { trail: trail, tab: null }));
  }

  // While the readers answer: the header with what is already known.
  function skeleton(host, kind, id, opts) {
    var m = { kind: kind, id: id, title: KIND_WORD[kind] || 'Object', sep: ' ', vitals: [], tabs: {}, verbs: { role: null, state: {} }, sub: [] };
    if (kind === 'order' || kind === 'behaviour') { m.title = str(id).replace(/^bh-/, ''); m.hideId = true; }
    draw(host, m, opts);
  }

  function render(host, kind, id, opts) {
    opts = opts || {};
    // A popped-out Dossier may open at a tab: command.html?view=dossier&kind=…&id=…&tab=map
    if (opts.where === 'window' && opts.tab == null && !opts.trail) {
      var tm = /[?&]tab=([a-z]+)/.exec(location.search || '');
      if (tm) opts = Object.assign({}, opts, { tab: tm[1] });
    }
    id = str(id);
    kind = READ[kind] ? kind : (kindOf(id) || kind);
    var seq = (host._dosSeq = (host._dosSeq || 0) + 1);
    host.setAttribute('data-dossier', 'loading');
    if (!READ[kind]) {
      skeleton(host, kind, id, opts);
      host.setAttribute('data-dossier', 'ready');
      return Promise.resolve(null);
    }
    skeleton(host, kind, id, opts);
    return readModel(kind, id).then(function (m) {
      if (host._dosSeq !== seq) return null;
      if (!m) { host.setAttribute('data-dossier', 'ready'); return null; }
      return roomUnread(m).then(function () {
        if (host._dosSeq !== seq) return null;
        return Promise.resolve(draw(host, m, opts)).then(function () {
          if (host._dosSeq === seq) host.setAttribute('data-dossier', 'ready');
          return m;
        });
      });
    }, function () {
      if (host._dosSeq === seq) host.setAttribute('data-dossier', 'ready');
      return null;
    });
  }
  // Comms unread for an object that has its own room (planets, fleets).
  function roomUnread(m) {
    if (!m.room) return Promise.resolve();
    return read('matrix_object_room', { objectId: m.id }).then(function (o) {
      if (!o || !o.room_id || !o.guild_id) return null;
      return read('matrix_rooms', { guildId: o.guild_id }).then(function (d) {
        var r = ((d && d.rooms) || []).filter(function (x) { return x && x.room_id === o.room_id; })[0];
        if (r && num(r.unread) > 0) m.unread = num(r.unread);
      });
    });
  }

  window.Dossier = {
    KINDS: Object.keys(KIND_WORD),
    KIND_WORD: KIND_WORD,
    TABS: TABS,
    ORDER_NAMES: ORDER_NAMES,
    render: render,
    read: readModel,
    draw: draw,
    unmount: function (host) { if (host) { host._dosSeq = (host._dosSeq || 0) + 1; host.removeAttribute('data-dossier'); } },
    _forget: function () { ctxP = null; },
  };
})();
