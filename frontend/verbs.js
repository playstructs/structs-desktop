// StructsVerbs — THE verb table (DESIGN §5b) and the bar rule (§5d), as data.
//
// One table feeds the Dossier's bar, ⌘K's subject rows, a row's ⋯, a Comms
// ref's menu and the agent's tool list: the same verbs, the same names, the
// same order. A verb exists here or nowhere.
//
//   StructsVerbs.KINDS                    the 13 kinds, in §5a order
//   StructsVerbs.VERBS                    key → { label, group, writes, charge, dz, mark, pair, inverse }
//   StructsVerbs.ROLES                    kind → the roles a viewer can hold
//   StructsVerbs.roleOf(kind, facts)      → a role from plain facts (see below)
//   StructsVerbs.forKind(kind, ctx)       → every verb this viewer gets, in table order
//   StructsVerbs.bar(kind, ctx)           → { slots, more, dz, dimr } by the §5d bar rule
//   StructsVerbs.palette(kind, ctx)       → { enter, act, alt } for a ⌘K subject row
//   StructsVerbs.inverse(key)             → the act's inverse on its result line (§5c), or null
//
// ctx (all optional):
//   role       the viewer's role for this kind (StructsVerbs.ROLES[kind]); default the
//              kind's first role
//   state      what can change, and so DIMS a verb (never omits it):
//                online:false     a struct that is deactivated → Activate in its slot
//                guarding:true    → Clear guard in Guard's slot
//                holding:true     an Order on hold → Resume in Hold's slot
//                destroyed, building
//                charge:n         the acting player's battery (blocks since the last
//                                 charged act); a verb whose cost is above it dims
//                chargeWho:'Vesk' the battery's owner, for the reason words
//                agreements:n, agreementEnds:'‹time›'   a provider's open agreements
//                infused:n        Alpha this viewer has infused in a reactor
//                isCommand        the struct is a Command Ship (Move; Deactivate under ⋯)
//                stealth          the struct's type has stealth systems
//                gate: { csOffline, fleetAway, blocker, canMove, canAttack }
//                                 a raid's defender verbs, each drawn only while its state holds
//   recommend  { verb, label } the act state recommends: drawn first, filled, in its
//              verb's slot (§5d "the filled act first")
//   readOnly   default StructsVerbs.readOnly (true in Phase 1): every verb that writes is
//              drawn disabled, without a reason (state reasons still print) — except the
//              verbs in StructsVerbs.LIVE, whose Ticket exists (Phase 2: Guard, Clear guard,
//              Activate, Deactivate) or whose act is local (Phase 3: an Order's Hold, Resume)
//
// Each verb entry the API returns:
//   { key, label, group: 'act'|'look'|'talk'|'dz', writes: 'sign'|'local'|'post'|null,
//     mark: '▸'|null, dz, charge, inverse, na: bool, reason: string|null, pri: bool }
//
// Roles (left out by role; never dimmed for it):
//   player     you · guildmate · other · proxy · request
//   replicant  you
//   guild      officer · member · spectator
//   planet, fleet, struct, substation, reactor, provider, agreement   you · member · guildmate · other
//   raid       attacker · defender · spectator
//   order, behaviour   you
(function (root) {
  'use strict';
  if (root.StructsVerbs) return;

  var KINDS = ['player', 'replicant', 'guild', 'planet', 'fleet', 'struct', 'substation',
    'reactor', 'provider', 'agreement', 'raid', 'order', 'behaviour'];

  // ── The verbs (§2 names, §2c charge costs, §5c inverses) ─────────────────
  // group: act → look → talk; dz = ▲ (only under ⋯, press and hold).
  // writes: 'sign' signs a transaction · 'local' a local write · 'post' a Comms post.
  var VERBS = {
    raid: { label: 'Raid', group: 'act', writes: 'sign', inverse: { label: 'Call off', dz: true } },
    standing: { label: 'Standing', group: 'act', writes: 'local', inverse: { label: 'Undo' } },
    // r24 6B (D1): a guild that is not yours. Target ▸ = Patrol on that guild first,
    // or Military's Targets on it; Trade ▸ its Market; Talk ▸ its room (diplomacy.js).
    target: { label: 'Target', group: 'act', writes: 'local', mark: '▸', inverse: { label: 'Undo' } },
    trade: { label: 'Trade', group: 'act', writes: null, mark: '▸' },
    talk: { label: 'Talk', group: 'talk', writes: null, mark: '▸' },
    send: { label: 'Send', group: 'act', writes: 'sign', inverse: null },
    rent: { label: 'Rent', group: 'act', writes: 'sign', inverse: null },
    infuse: { label: 'Infuse', group: 'act', writes: 'sign', inverse: null },
    sell: { label: 'Sell', group: 'act', writes: 'sign', inverse: { label: 'Undo (Withdraw)' } },
    set_behaviour: { label: 'Set behaviour', group: 'act', writes: 'local', inverse: { label: 'Undo' } },
    act_as: { label: 'Act as', group: 'act', writes: 'local', inverse: null },
    // An agent's question (Needs you `agent:` rows): in no kind's bar; ticket.js opens it.
    answer: { label: 'Answer', group: 'act', writes: 'local', inverse: null },
    approve: { label: 'Approve', group: 'act', writes: 'sign', inverse: { label: 'Remove from guild', dz: true } },
    join: { label: 'Join', group: 'act', writes: 'sign', inverse: null },
    decline: { label: 'Decline', group: 'act', writes: 'sign', inverse: null, more: true },
    accept: { label: 'Accept', group: 'act', writes: 'sign', inverse: { label: 'Undo (Leave room)' } },
    guard: { label: 'Guard', group: 'act', writes: 'sign', charge: 1, pair: 'guard', inverse: { label: 'Undo (Clear guard)', charge: 1 } },
    clear_guard: { label: 'Clear guard', group: 'act', writes: 'sign', charge: 1, pair: 'guard', inverse: { label: 'Undo (Guard)', charge: 1 } },
    attack: { label: 'Attack', group: 'act', writes: 'sign', charge: 3, inverse: null },
    deactivate: { label: 'Deactivate', group: 'act', writes: 'sign', pair: 'activate', inverse: { label: 'Undo (Activate)', charge: 2 } },
    activate: { label: 'Activate', group: 'act', writes: 'sign', charge: 2, pair: 'activate', inverse: { label: 'Undo (Deactivate)' } },
    move: { label: 'Move', group: 'act', writes: 'sign', inverse: null },
    move_cs: { label: 'Move', group: 'act', writes: 'sign', charge: 3, inverse: null },
    recall: { label: 'Recall', group: 'act', writes: 'sign', inverse: null },
    stealth: { label: 'Stealth', group: 'act', writes: 'sign', inverse: null },
    feed: { label: 'Feed', group: 'act', writes: 'sign', inverse: { label: 'Revoke allocation', dz: true } },
    allocate: { label: 'Allocate', group: 'act', writes: 'sign', inverse: null },
    connect: { label: 'Connect', group: 'act', writes: 'sign', inverse: null },
    withdraw: { label: 'Withdraw', group: 'act', writes: 'sign', inverse: null },
    extend: { label: 'Extend', group: 'act', writes: 'sign', inverse: null },
    hold: { label: 'Hold', group: 'act', writes: 'local', pair: 'hold', inverse: { label: 'Resume' } },
    resume: { label: 'Resume', group: 'act', writes: 'local', pair: 'hold', inverse: { label: 'Hold' } },
    edit: { label: 'Edit', group: 'act', writes: 'local', inverse: { label: 'Undo' } },
    set_on: { label: 'Set on', group: 'act', writes: 'local', inverse: { label: 'Undo' } },
    copy: { label: 'Copy', group: 'act', writes: 'local', inverse: { label: 'Undo' } },
    'delete': { label: 'Delete', group: 'act', writes: 'local', inverse: { label: 'Undo' }, late: true },
    map: { label: 'Map', group: 'look', writes: null },
    simulate: { label: 'Simulate', group: 'look', writes: null },
    log: { label: 'Log', group: 'look', writes: null },
    message: { label: 'Message', group: 'talk', writes: null },
    room: { label: 'Room', group: 'talk', writes: null },
    ping: { label: 'Ping', group: 'talk', writes: 'post', mark: '▸', inverse: { label: 'Undo (Remove for everyone)' } },
    remove_from_guild: { label: 'Remove from guild', group: 'dz', writes: 'sign', dz: true, inverse: null },
    destroy: { label: 'Destroy', group: 'dz', writes: 'sign', dz: true, inverse: null },
    revoke_allocation: { label: 'Revoke allocation', group: 'dz', writes: 'sign', dz: true, inverse: null },
    defuse: { label: 'Defuse', group: 'dz', writes: 'sign', dz: true, inverse: null },
    close: { label: 'Close', group: 'dz', writes: 'sign', dz: true, inverse: null },
    call_off: { label: 'Call off', group: 'dz', writes: 'sign', dz: true, inverse: null },
    revoke: { label: 'Revoke', group: 'dz', writes: 'sign', dz: true, inverse: null },
    // Follow-up: Cluster's own acts (cluster.js), named so a progress line prints
    // their words; they sit in no kind's bar (the Cluster appliance draws them).
    switch_to_me: { label: 'Switch to me', group: 'dz', writes: 'sign', dz: true, inverse: null },
    rejoin: { label: 'Rejoin', group: 'act', writes: 'sign', inverse: { label: 'Switch to me', dz: true } },
  };
  Object.keys(VERBS).forEach(function (k) { VERBS[k].key = k; });

  // ── The table (§5b): per kind, in order; `roles` limits who gets it ──────
  // A slot written 'a|b' is an inverse pair: one slot, the valid one shows.
  var ALL = null;
  var T = {
    player: [
      ['raid', ['other']],
      ['standing', ['other', 'guildmate']],
      ['approve', ['request']],
      ['rent', ['you']], ['infuse', ['you']], ['sell', ['you']],
      ['send', ['you', 'other', 'guildmate', 'proxy']],
      ['map', ALL],
      ['message', ['other', 'guildmate', 'proxy', 'request']],
      ['room', ['you']],
      ['ping', ['other', 'guildmate']],
      ['decline', ['request']],
      ['revoke', ['proxy']],
    ],
    replicant: [['set_behaviour', ALL], ['act_as', ALL], ['send', ALL], ['map', ALL], ['room', ALL]],
    guild: [
      ['approve', ['officer', 'owner']],
      // r24 6B (D1:3): a guild that is not yours leads with Target · Trade · Talk · Standing.
      ['target', ['spectator']], ['trade', ['spectator']], ['talk', ['spectator']], ['standing', ['spectator']],
      ['join', ['spectator']], ['send', ALL], ['map', ALL], ['room', ALL],
      ['ping', ALL], ['remove_from_guild', ['officer', 'owner']],
    ],
    planet: [
      ['guard', ['you']], ['raid', ['other']], ['map', ALL], ['room', ALL], ['ping', ALL], ['simulate', ['other']],
    ],
    fleet: [['move', ['you']], ['raid', ['you']], ['map', ALL], ['room', ALL]],
    struct: [
      ['guard|clear_guard', ['you']], ['attack', ['you', 'other']], ['deactivate|activate', ['you']],
      ['move_cs', ['you']], ['stealth', ['you']], ['map', ALL], ['destroy', ['you']],
    ],
    substation: [
      ['feed', ['you', 'member']], ['move', ['you', 'member']], ['rent', ['you', 'member']],
      ['allocate', ['you', 'member']], ['connect', ['you', 'member']], ['map', ALL], ['ping', ALL],
      ['revoke_allocation', ['you']],
    ],
    reactor: [['infuse', ALL], ['allocate', ['you', 'member']], ['map', ALL], ['defuse', ALL]],
    provider: [['rent', ['other', 'member', 'guildmate']], ['withdraw', ['you']], ['map', ['you']], ['message', ['other', 'member', 'guildmate']]],
    agreement: [['extend', ['you']], ['map', ALL], ['close', ['you']]],
    raid: [
      ['activate', ['defender']], ['recall', ['defender']], ['guard', ['defender']], ['move_cs', ['defender']],
      ['attack', ['defender']], ['map', ALL], ['ping', ['attacker', 'defender']], ['room', ALL],
      ['simulate', ['attacker']], ['call_off', ['attacker']],
    ],
    order: [['hold|resume', ALL], ['edit', ALL], ['log', ALL], ['delete', ALL]],
    behaviour: [['set_on', ALL], ['copy', ALL], ['edit', ALL], ['map', ALL], ['delete', ALL]],
  };

  var ROLES = {
    player: ['other', 'guildmate', 'you', 'proxy', 'request'],
    replicant: ['you'],
    guild: ['spectator', 'member', 'officer', 'owner'],
    planet: ['other', 'guildmate', 'member', 'you'],
    fleet: ['other', 'guildmate', 'member', 'you'],
    struct: ['other', 'guildmate', 'member', 'you'],
    substation: ['other', 'guildmate', 'member', 'you'],
    reactor: ['other', 'guildmate', 'member', 'you'],
    provider: ['other', 'guildmate', 'member', 'you'],
    agreement: ['other', 'guildmate', 'member', 'you'],
    raid: ['spectator', 'attacker', 'defender'],
    order: ['you'],
    behaviour: ['you'],
  };

  // Up to 4 verb buttons, then ⋯ (§5d); a struct's bar is three acts, then ⋯
  // (K0 part 16: `Guard · Attack · Deactivate · ⋯` → `Stealth · Map · ── · ▲ Destroy`).
  var BAR_SLOTS = 4;
  var SLOTS_BY_KIND = { struct: 3 };
  function slotsFor(kind) { return SLOTS_BY_KIND[kind] || BAR_SLOTS; }
  var readOnly = true;   // Phase 1: Command reads; the Ticket (Phase 2) signs
  /* Phase 2 (P2-T): the verbs whose Ticket exists (ticket.js) are live even while
   * readOnly holds for the rest. A surface still needs `window.Ticket` to run them. */
  var LIVE = { guard: 1, clear_guard: 1, activate: 1, deactivate: 1,
    // P3-O: an Order's Hold / Resume (orders.js; a local write, no Ticket). Its
    // surface still needs Orders live (mcp_orders_status answering) to act.
    hold: 1, resume: 1,
    // Orchestrator (P3 integration): a replicant's Set behaviour opens Armada's
    // Ticket (armada.js Armada.setBehaviour; a local write).
    set_behaviour: 1,
    // P6-C: Ping ▸ opens its Ticket (chat-ping.js StructsPing; it posts, signs nothing).
    ping: 1,
    // P4-P: the Phase 4 signed acts whose Ticket is Ticket.chain (ticket.js); a
    // surface still needs the act's opener (power.js: infuse, rent, sell,
    // withdraw, feed; P4-G: approve, send).
    infuse: 1, rent: 1, sell: 1, withdraw: 1, feed: 1, approve: 1, send: 1,
    // P5-W: Raid opens the Raid Ticket and ▲ Call off signs (war.js openers on
    // Ticket.chain; act `raid_call_off`). A surface still needs war.js loaded.
    raid: 1, call_off: 1,
    // r24 6B: a guild's Target ▸ (diplomacy.js; a local write with Undo).
    target: 1 };

  function str(v) { return v == null ? '' : String(v); }
  function list(x) { return x == null ? [] : (Array.isArray(x) ? x.map(str) : [str(x)]); }

  /* A role from plain facts, so every surface derives it the same way.
   *   facts.me       the acting player's id (or ids: the primary and its replicants)
   *   facts.owner    the subject's owner (a player id, or a guild id)
   *   facts.myGuild  the acting player's guild; facts.guild the subject's guild
   *   facts.officer, facts.member   (guild); facts.proxy, facts.request (player)
   *   facts.side     'attacker' | 'defender' (raid)
   *   facts.id       the subject's id (player: is it me?) */
  function roleOf(kind, facts) {
    var f = facts || {};
    var me = list(f.me);
    var mine = function (x) { return !!x && me.indexOf(str(x)) >= 0; };
    switch (kind) {
      case 'player':
        if (mine(f.id)) return 'you';
        if (f.request) return 'request';
        if (f.proxy) return 'proxy';
        if (f.myGuild && f.guild && str(f.myGuild) === str(f.guild)) return 'guildmate';
        return 'other';
      case 'replicant': return 'you';
      case 'guild':
        if (f.owned) return 'owner';   // r24 C6: any identity you hold owns it (signer_for)
        if (f.officer) return 'officer';
        if (f.member || (f.myGuild && str(f.myGuild) === str(f.id))) return 'member';
        return 'spectator';
      case 'raid':
        return f.side === 'attacker' || f.side === 'defender' ? f.side : 'spectator';
      case 'order': case 'behaviour': return 'you';
      default:
        if (mine(f.owner)) return 'you';
        if (f.myGuild && str(f.owner) === str(f.myGuild)) return 'member';
        if (f.myGuild && f.guild && str(f.myGuild) === str(f.guild)) return 'guildmate';
        return 'other';
    }
  }

  function roleFor(kind, ctx) {
    var r = ctx && ctx.role;
    var allowed = ROLES[kind] || [];
    return allowed.indexOf(r) >= 0 ? r : allowed[0];
  }

  // Which half of an inverse pair is valid now.
  function pick(slot, kind, st) {
    var two = slot.split('|');
    if (two.length === 1) return two[0];
    if (two[0] === 'guard') return st.guarding ? 'clear_guard' : 'guard';
    if (two[0] === 'deactivate') return st.online === false ? 'activate' : 'deactivate';
    if (two[0] === 'hold') return st.holding ? 'resume' : 'hold';
    return two[0];
  }

  // Present for this subject at all? (a property of the thing, not of the moment)
  function applies(key, kind, role, st) {
    if (kind === 'struct') {
      if (key === 'move_cs') return !!st.isCommand;
      if (key === 'stealth') return !!st.stealth;
    }
    if (kind === 'raid' && role === 'defender') {
      // §5b: the defender's gate verbs are drawn only while their state holds.
      var g = st.gate || {};
      if (key === 'activate') return !!g.csOffline;
      if (key === 'recall') return !!g.fleetAway;
      if (key === 'guard') return !!g.blocker;
      if (key === 'move_cs') return !!g.canMove;
      if (key === 'attack') return !!g.canAttack;
    }
    return true;
  }

  // State that can change dims a verb, with its reason (state words only).
  function dimReason(v, kind, st) {
    if (!v.writes) return null;
    if (st.destroyed && v.key !== 'map') return 'destroyed';
    if (st.building && v.writes === 'sign') return 'building';
    if (kind === 'struct' && st.online === false && (v.key === 'guard' || v.key === 'clear_guard' || v.key === 'attack' || v.key === 'stealth' || v.key === 'move_cs')) return 'deactivated';
    if (kind === 'provider' && v.key === 'withdraw' && Number(st.agreements) > 0) {
      var n = Number(st.agreements);
      return n + (n === 1 ? ' agreement' : ' agreements') + (st.agreementEnds ? ' · ends ' + st.agreementEnds : '');
    }
    if (kind === 'reactor' && v.key === 'defuse' && st.infused != null && !(Number(st.infused) > 0)) return '0g infused';
    if (v.charge && st.charge != null && isFinite(Number(st.charge)) && Number(st.charge) < v.charge) {
      var lvl = chargeLevel(Number(st.charge));
      return 'charge ' + (st.chargeWho ? st.chargeWho + ' ' : '') + lvl + ' of 5';
    }
    return null;
  }
  // The game's 5-chunk battery (ChargeCalculator; playercard.js keeps the pinned copy).
  var LEVELS = [0, 1, 2, 3, 5, 8];
  function chargeLevel(c) {
    for (var i = 0; i < LEVELS.length; i++) if (c <= LEVELS[i]) return i;
    return LEVELS.length - 1;
  }

  function entry(v, extra) {
    var e = {
      key: v.key, label: v.label, group: v.group, writes: v.writes || null, mark: v.mark || null,
      dz: !!v.dz, charge: v.charge || 0, inverse: v.inverse ? { label: v.inverse.label, dz: !!v.inverse.dz, charge: v.inverse.charge || 0 } : null,
      na: false, reason: null, pri: false, more: !!v.more,
    };
    for (var k in (extra || {})) e[k] = extra[k];
    return e;
  }

  function forKind(kind, ctx) {
    ctx = ctx || {};
    var rows = T[kind];
    if (!rows) return [];
    var role = roleFor(kind, ctx);
    var st = ctx.state || {};
    var ro = ctx.readOnly != null ? !!ctx.readOnly : readOnly;
    var out = [];
    rows.forEach(function (r) {
      var roles = r[1];
      if (roles && roles.indexOf(role) < 0) return;          // the role can never take it: left out
      var key = pick(r[0], kind, st);
      if (!applies(key, kind, role, st)) return;
      var v = VERBS[key];
      var reason = dimReason(v, kind, st);
      var e = entry(v, { reason: reason, na: !!reason || (ro && !!v.writes && !LIVE[key]) });
      // r24 6B: a guild's Standing is a menu of standings (D1:3 `Standing ▾`).
      // It is live on a guild only (a player's Standing keeps its own path).
      if (kind === 'guild' && key === 'standing') { e.mark = '▾'; e.na = !!reason; }
      // The raid defender's talk verbs wait under ⋯ (§5d raid bars).
      if (kind === 'raid' && role === 'defender' && (key === 'ping' || key === 'room')) e.more = true;
      out.push(e);
    });
    // A Command Ship moves: Move takes Deactivate's place in the bar (§5d struct bar).
    if (kind === 'struct' && st.isCommand) {
      var mi = -1, di = -1;
      out.forEach(function (e, i) { if (e.key === 'move_cs') mi = i; if (e.key === 'deactivate' || e.key === 'activate') di = i; });
      if (mi > di && di >= 0) out.splice(di, 0, out.splice(mi, 1)[0]);
    }
    // The filled act first, only when state recommends one: it takes its verb's slot.
    var rec = ctx.recommend;
    if (rec && rec.verb) {
      for (var i = 0; i < out.length; i++) {
        if (out[i].key !== rec.verb) continue;
        var f = out.splice(i, 1)[0];
        f.pri = !f.na;
        if (rec.label) f.plan = String(rec.label);
        out.unshift(f);
        break;
      }
    }
    return out;
  }

  /* The bar rule (§5d): up to 4 verb buttons, then ⋯. ⋯ holds the overflow in
   * table order, then a rule, then ▲. ▲ is never on the bar. A dim verb keeps
   * its slot; its reason joins one `.dimr` line ("Guard, Attack · deactivated"). */
  function bar(kind, ctx) {
    var all = forKind(kind, ctx);
    var slots = [], more = [], dz = [];
    all.forEach(function (e) {
      if (e.dz) { dz.push(e); return; }
      if (e.more || slots.length >= slotsFor(kind)) { more.push(e); return; }
      slots.push(e);
    });
    var byReason = {}, order = [];
    slots.forEach(function (e) {
      if (!e.reason) return;
      if (!byReason[e.reason]) { byReason[e.reason] = []; order.push(e.reason); }
      byReason[e.reason].push(e.label);
    });
    var dimr = order.map(function (r) { return byReason[r].join(', ') + ' · ' + r; });
    return { role: roleFor(kind, ctx), slots: slots, more: more, dz: dz, dimr: dimr };
  }

  /* A ⌘K subject row (§5d): ↵ the filled act when state recommends one, else the
   * Dossier; ⌥1–⌥3 the bar's first three verbs; ⇧↵ always the Dossier. */
  function palette(kind, ctx) {
    var b = bar(kind, ctx);
    var act = b.slots[0] && b.slots[0].pri ? b.slots[0] : null;
    // The filled act is Enter's; ⌥1–⌥3 are the bar's next three (B1:3a: ↵ Guard · ⌥1 Map · ⌥2 Room · ⌥3 Ping).
    var rest = act ? b.slots.slice(1).concat(b.more.filter(function (e) { return !e.dz; })) : b.slots;
    return { enter: act ? act.key : 'dossier', act: act, alt: rest.slice(0, 3), dossier: 'shift+enter' };
  }

  function inverse(key) {
    var v = VERBS[key];
    return v && v.inverse ? { label: v.inverse.label, dz: !!v.inverse.dz, charge: v.inverse.charge || 0 } : null;
  }

  root.StructsVerbs = {
    KINDS: KINDS,
    VERBS: VERBS,
    TABLE: T,
    ROLES: ROLES,
    BAR_SLOTS: BAR_SLOTS,
    slotsFor: slotsFor,
    get readOnly() { return readOnly; },
    LIVE: LIVE,
    live: function (key) { return !!LIVE[key]; },
    set readOnly(v) { readOnly = !!v; },
    roleOf: roleOf,
    forKind: forKind,
    bar: bar,
    palette: palette,
    inverse: inverse,
    chargeLevel: chargeLevel,
  };
})(typeof window !== 'undefined' ? window : this);
