// Power — the Power appliance, Industry's power views and its Tickets (DESIGN §6
// Power, §5c Sell / Rent / Feed Tickets + Feed sizing, §8a substation
// arithmetic, §8b, §8c Power reading / Market; boards B8:1–5r, B10:3, B11:4).
//
//   Power.read()                 → Promise<model>   terminal_energy + Needs you +
//                                 the power lines of the feed (+ Orders, when live)
//   Power.model(energy, extra)   → model            pure: kW, %, free, offers …
//   Power.appliance              the Appliance kind 'power' (appliance.js)
//   Power.render(host, view) · unmount(host)   the views Industry draws (room-
//                                 industry.js): `iflow`, `wall`, `market`. r24 Phase 7
//                                 retired the section's own tabs with the old rail.
//   Power.infuse(m, opts) · rent(m, offer, opts) · sell(m, opts) · withdraw(m, opts)
//   Power.feed(subject, opts)    open the Ticket (opts.host, opts.slot)
//   Power.feedPlan(sizing, births)  → {parts, words, kw, alpha, args}   the Feed
//                                 plan sized by §5c (two lines, two payers)
//   Power.feedFor(sizing, n)     → {kw, alpha}      what n births cost (§8a)
//   Ticket.openers.infuse / rent / sell / withdraw_offer / feed   (ticket.js routes
//                                 a Needs-you row's, a ⌘K row's or a line's plan here)
//
// THE CONTRACT (PHASE4_BRIEF; P4-R writes the Rust; read P4R_REPORT for changes):
//   mcp_ticket_preview({act, args}) → {effect:[{label, value, warn?}], signs:[{msg,
//     count}], blocks?, plan?, refusal?:{words, code}, built_at_block?, sizing?}
//     act 'sell'      {player, watts, rate, duration_blocks, access:'open'|'guild'}
//     act 'withdraw_offer' {player}
//     act 'rent'      {player, provider, watts, duration_blocks}
//     act 'infuse'    {player, reactor, alpha}
//     act 'feed'      {substation, sources?:[{from, kw}], births?:{player, alpha}}
//       sizing (asked of P4-R, drawn when present): {substation:{id, name, in_kw,
//         usable_kw, connections, share_kw, cap_kw}, dark:{count, need_kw, kw,
//         named:[…], replicants}, births:{waiting, room, min_share_kw},
//         sources:[{id, name, kind:'substation'|'treasury', share_from_kw,
//         share_to_kw, alpha?, kw}], treasury_right}
//   Writes: Ticket.signAct (mcp_ticket_sign, else the act's own command).
// When the preview has no rows for an act, the Ticket prices it here from the
// same read (§8a/§8b arithmetic) so every surface prints the same plan.
//
// Everything a player supplied (names, guild names) reaches the page as text.
(function (root) {
  'use strict';
  if (root.Power) return;
  var doc = root.document;
  var SEP = ' · ';
  var NB = ' ';
  var SPB = 5.3;   // measured block time (Rust energy_card::BLOCK_SECS); boards drew 5.9
  var DAY_BLOCKS = 86400 / SPB;                 // ~16,302 blocks a day
  var RENT_BLOCKS = 600;                        // the Market prices 600 blocks (§8c)
  var SELL_MIN_KW = 1;                          // the app refuses less (§8d 27)

  function str(v) { return v == null ? '' : String(v); }
  function num(v) { var n = Number(v); return isFinite(n) ? n : null; }
  function el(tag, cls, text) { var n = doc.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = String(text); return n; }
  function btn(cls, text) { var b = el('button', cls, text); b.type = 'button'; return b; }
  function invoke(cmd, args) {
    var T = root.__TAURI__;
    if (!T || !T.core) return Promise.reject('no bridge');
    try { return Promise.resolve(T.core.invoke(cmd, args || {})); } catch (e) { return Promise.reject(e); }
  }
  function read(cmd, args) { return invoke(cmd, args).then(function (v) { return v; }, function () { return null; }); }
  function grp(n) { return Math.round(n).toLocaleString('en-US'); }
  /* kW on one decimal (a rental's slice of a share keeps two: 0.04 kW). */
  function kw(x) { x = num(x) || 0; var a = Math.abs(x); return a > 0 && a < 0.1 ? x.toFixed(2) : (Math.round(x * 10) / 10).toFixed(1); }
  /* α: whole numbers grouped; a fraction keeps one decimal (4,778.5 α, 1.5 α). */
  function alpha(x) { x = num(x) || 0; var r = Math.round(x * 10) / 10; return r % 1 === 0 ? grp(r) : grp(Math.floor(r)) + '.' + String(Math.round(Math.abs(r % 1) * 10)); }
  /* A Feed's amounts print a whole kW bare (`8 kW`, `+8 kW`; §5c Feed sizing). */
  function kwW(x) { x = num(x) || 0; return Math.abs(x - Math.round(x)) < 0.05 && (Math.abs(x) >= 1 || x === 0) ? String(Math.round(x)) : kw(x); }
  function pct(f) { return Math.round((num(f) || 0) * 100); }
  function V(v, unit, warn) { return { val: v, unit: unit, warn: warn }; }
  /* Power and Alpha on the game's own ladders (units.js; the owner's spec):
   * 7.4KW, 41.61MW, 950W; 50mα, 1.5α, 17.01Kα. This module keeps kW and whole α
   * as its working numbers; these turn them into a rung and a label. A pair
   * read as "from → to" shares one rung (the larger one's), so the eye compares
   * numbers, not units. */
  function UN() { return root.StructsUnits; }
  function rung(raw, kind, at) { var L = UN().SCALES[kind]; return at || UN().stepFor(raw, L); }
  function wParts(k, at) { var mw = (num(k) || 0) * 1e6, st = rung(Math.abs(mw), 'power', at); return [UN().trim2(mw / st[1]), st[2]]; }
  function aParts(a, at) { var u = (num(a) || 0) * 1e6, st = rung(Math.abs(u), 'alpha', at); return [UN().trim2(u / st[1]), st[2]]; }
  function pw(k) { var p = wParts(k); return p[0] + p[1]; }
  function al(a) { var p = aParts(a); return p[0] + p[1]; }
  function PW(k, sign, warn) { var p = wParts(k); return V((sign || '') + p[0], p[1], warn); }
  function AV(a, sign, warn) { var p = aParts(a); return V((sign || '') + p[0], p[1], warn); }
  function PW2(a, b, warn) { var at = rung(Math.max(Math.abs(num(a) || 0), Math.abs(num(b) || 0)) * 1e6, 'power'); return V(to(wParts(a, at)[0], wParts(b, at)[0]), at[2], warn); }
  function AV2(a, b, warn) { var at = rung(Math.max(Math.abs(num(a) || 0), Math.abs(num(b) || 0)) * 1e6, 'alpha'); return V(to(aParts(a, at)[0], aParts(b, at)[0]), at[2], warn); }
  var SAID = { mW: 'milliwatts', W: 'watts', KW: 'kilowatts', MW: 'megawatts', TW: 'terawatts' };
  function pwSaid(k) { var p = wParts(k); return p[0] + ' ' + (SAID[p[1]] || p[1]); }
  function to(a, b) { return a + NB + '→' + NB + b; }
  function hhmm(ms) { var d = new Date(ms); return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); }
  function now() { try { if (root.StructsClock && root.StructsClock.now) return Number(root.StructsClock.now()); } catch (e) { /* wall */ } return Date.now(); }
  function T() { return root.Ticket || null; }

  // ── The read ─────────────────────────────────────────────────────────────
  function model(e, x) {
    e = e || {};
    x = x || {};
    var own = (num(e.own_mw) || 0) / 1e6, shared = (num(e.shared_mw) || 0) / 1e6, rented = (num(e.rented_mw) || 0) / 1e6;
    var cap = e.supply_mw != null ? num(e.supply_mw) / 1e6 : own + shared + rented;
    var draw = (num(e.draw_mw) || 0) / 1e6;
    // Allocated out: the player's grid `load` (every allocation to a substation).
    // Absent on an older energy card: null, and the row is not drawn.
    var allocOut = e.load_mw == null || e.load_mw === '' || num(e.load_mw) == null ? null : num(e.load_mw) / 1e6;
    var sell = e.selling || null;
    var offers = (e.offers || []).map(function (o) {
      return { id: str(o.id), name: str(o.owner || o.name || o.id), rate: num(o.rate_ualpha_per_mw_block) || 0,
        min_blocks: num(o.duration_min) || 0, max_blocks: num(o.duration_max) || 0, guild: o.guild || null };
    }).sort(function (a, b) { return a.rate - b.rate || (a.name < b.name ? -1 : 1); });
    var me = x.me || {};
    return {
      player: str(e.player_id || me.id), name: str(me.name || e.player_name || e.player_id), address: str(e.address),
      own_kw: own, shared_kw: shared, rented_kw: rented, cap_kw: cap, draw_kw: draw, alloc_out_kw: allocOut,
      free_kw: Math.max(0, cap - draw), used: cap > 0 ? draw / cap : 0,
      wallet: num(e.wallet_g) || 0,
      // A9: the stakes behind Own and Shared, in grams of α; null when the
      // app did not read them (never drawn as 0).
      reactor: e.reactor ? { id: str(e.reactor.id), commission: num(e.reactor.commission) || 0.04,
        infused_g: num(e.reactor.infused_ualpha) == null ? null : num(e.reactor.infused_ualpha) / 1e6,
        fuel_g: num(e.reactor.fuel_ualpha) == null ? null : num(e.reactor.fuel_ualpha) / 1e6 } : null,
      substation: { id: str(e.substation && e.substation.id), name: str(e.substation && (e.substation.name || e.substation.id)), connections: num(e.substation && e.substation.connections) || 0 },
      offers: offers,
      selling: sell ? { provider: str(sell.provider_id), substation: str(sell.substation_id), offered_kw: (num(sell.offered_mw) || 0) / 1e6,
        agreements: num(sell.agreements) || 0, access: sell.access || 'open', rate: num(sell.rate) || null } : null,
      rentals: (e.rentals || []).map(function (r) {
        return { provider: str(r.provider_id || r.providerId), name: str(r.provider_name || r.owner_name || r.provider_id || r.providerId),
          kw: (num(r.capacity) || 0) / 1e6, rate: num(r.rate) || null, ends_ms: num(r.ends_ms) || null, into: str(r.substation_name || r.substation_id || '') };
      }),
      // The Infuse Order's config (r24 B1: Keep me powered is its room rule).
      infuse: e.infuse || null,
      guild: x.guild || (e.guild ? { id: str(e.guild.id), name: str(e.guild.name) } : null),
      needs: x.needs || [],
      lines: x.lines || [],
      orders: x.orders || null,
      raw: e,
    };
  }
  /* The lines an appliance keeps: power's Orders, its substations, its market. */
  function isPowerLine(l) {
    if (!l) return false;
    if (/^(keep_powered|infuse|keep_me_powered|keep me powered)$/i.test(str(l.order))) return true;
    if (l.subject && /^(substation|provider|agreement|reactor)$/.test(str(l.subject.kind))) return true;
    return /\b(infus|rented|offering|withdrew|fed |sell)/i.test(str(l.words));
  }
  function readModel() {
    return Promise.all([
      invoke('terminal_energy', {}),
      read('mcp_roster'),
      read('mcp_needs_you'),
      read('mcp_feed_lines', { limit: 60 }),
      read('mcp_orders_status'),
    ]).then(function (r) {
      var rows = (r[1] && r[1].rows) || [];
      var me = window.StructsRef.primary(rows);
      // The guild's NAME (the app's Sell words carry its id, P4R gap 2): the profile names it.
      return (me && !me.guild_name ? read('mcp_player_profile', { player: me.player_id }) : Promise.resolve(null)).then(function (prof) {
        if (me && prof && prof.guild && prof.guild.name) me = Object.assign({}, me, { guild_name: prof.guild.name, guild_id: me.guild_id || prof.guild.guild_id });
        return [r, me];
      });
    }).then(function (rm) {
      var r = rm[0], me = rm[1];
      var lines = ((r[3] && r[3].lines) || []).filter(isPowerLine).sort(function (a, b) { return (b.t_ms || 0) - (a.t_ms || 0); });
      var guild = me && (me.guild_id || me.guild) ? { id: str(me.guild_id || me.guild), name: str(me.guild_name || me.guild_id || me.guild) } : null;
      return model(r[0], { me: me ? { id: str(me.player_id), name: root.StructsRef.playerName(me) || str(me.player_id) } : null, needs: (r[2] && r[2].rows) || [], lines: lines, orders: r[4], guild: guild });
    });
  }
  function needRow(m, act) { return (m.needs || []).filter(function (n) { return n && n.plan && n.plan.act === act; })[0] || null; }
  function orderRow(m, id) { var o = m.orders && m.orders.orders; return o ? o.filter(function (r) { return r.id === id; })[0] || null : null; }

  // ── Infuse (B8:1 the lead fix; §8b: ≈ 0.96 kW per α to your own capacity) ──
  function infuseSize(m) {
    // Sized to 85% used, as the Needs-you row (needs_you.rs power_row).
    var need = Math.max(0, m.draw_kw / 0.85 - m.cap_kw);
    var a = Math.max(0.1, Math.ceil(need / (1 - (m.reactor ? m.reactor.commission : 0.04)) * 10) / 10);
    return { alpha: a, kw: a * (1 - (m.reactor ? m.reactor.commission : 0.04)) };
  }
  function infuseArgs(m, a) {
    return { player: m.player, reactor: m.reactor && m.reactor.id, alpha: a, address: m.address,
      reactor_id: m.reactor && m.reactor.id, amount_ualpha: Math.round(a * 1e6) };
  }
  /* The Infuse plan from the Needs-you row when there is one (Rust's words), else sized here. */
  function infusePlan(m) {
    var row = needRow(m, 'infuse');
    if (row) {
      var mm = /Infuse\s+([\d.,]+)\s*α\s*→\s*\+?([\d.,]+)\s*kW/.exec(str(row.plan.label));
      var a = mm ? Number(mm[1].replace(/,/g, '')) : ((num(row.plan.args && row.plan.args.amount_ualpha) || 0) / 1e6);
      var k = mm ? Number(mm[2].replace(/,/g, '')) : a * 0.96;
      return { alpha: a, kw: k, args: Object.assign(infuseArgs(m, a), row.plan.args || {}), row: row };
    }
    var s = infuseSize(m);
    return { alpha: s.alpha, kw: s.kw, args: infuseArgs(m, s.alpha) };
  }
  function infuseSpec(m, p, opts) {
    opts = opts || {};
    var amt = { a: p.alpha };
    var kwOf = function (a) { return a * (1 - (m.reactor ? m.reactor.commission : 0.04)); };
    return {
      act: 'infuse', key: 'cmd-enter',
      title: 'Infuse', as: m.player ? { name: m.name, id: m.player } : null,
      args: function () { return Object.assign({}, infuseArgs(m, amt.a), p.args, { amount_ualpha: Math.round(amt.a * 1e6), alpha: amt.a }); },
      fields: opts.fields === false ? null : function (box, t) {
        box.appendChild(stepper({ label: 'Amount', value: function () { return al(amt.a); }, note: 'of your ' + al(m.wallet),
          down: function () { amt.a = Math.max(0.1, Math.round((amt.a - 0.1) * 10) / 10); t.update(); },
          up: function () { amt.a = Math.round((amt.a + 0.1) * 10) / 10; t.update(); }, min: '0.1 α minimum' }));
      },
      preview: function (args) {
        return previewOr('infuse', args, function () {
          var k = kwOf(amt.a), cap = m.cap_kw + k;
          return { effect: [
            { label: 'Your capacity', value: [PW2(m.cap_kw, cap)] },
            { label: 'Your power used', value: [V(to(pct(m.used) + '%', pct(m.draw_kw / cap) + '%'))] },
            { label: 'You', value: [AV2(m.wallet, m.wallet - amt.a)] },
          ], signs: [{ msg: 'infuse', count: 1 }] };
        }).then(function (pv) { pv.plan = infuseWords(amt.a, kwOf(amt.a)); return pv; });
      },
      result: function (res) { var k = kwOf(amt.a); return { words: ['Infused ', AV(amt.a), SEP, PW(res.kw != null ? res.kw : k, '+')] }; },
      slot: opts.slot, onResult: opts.onResult,
    };
  }
  function infuseWords(a, k) { return ['Infuse ', AV(a), ' → ', PW(k, '+')]; }

  /* A preview from the app when it has rows for this act; else the local pricing. */
  function previewOr(act, args, local, namer) {
    return invoke('mcp_ticket_preview', { act: act, args: args }).then(function (pv) {
      if (pv && pv.built_at_block && T()) T().clock.set(pv.built_at_block);
      if (pv && ((pv.effect && pv.effect.length) || pv.refusal || pv.sizing)) {
        var l = local();
        if (!pv.signs || !pv.signs.length) pv.signs = l.signs;
        // The app numbers what it cannot name (P4R gaps 2, 4): name it from what we read.
        if (namer) {
          (pv.effect || []).forEach(function (e) { if (e && typeof e.value === 'string') e.value = namer(e.value); if (e && e.label) e.label = namer(e.label); });
          if (pv.refusal && pv.refusal.words) pv.refusal.words = namer(pv.refusal.words);
        }
        return pv;
      }
      return Object.assign(local(), pv && pv.refusal ? { refusal: pv.refusal } : {});
    }, function () { return local(); });
  }

  /* Ids the app prints where a name is known here: the guild (`0-1 only` → `Orbital
   * Hydro only`), your substation (`into 4-7` → `into North Ring`). Text only. */
  function namerOf(m) {
    return function (w) {
      w = str(w);
      if (m.guild && m.guild.id && m.guild.name && m.guild.name !== m.guild.id) {
        w = w.replace(new RegExp('(^|[^\\d-])' + m.guild.id.replace(/[-]/g, '\\-') + '( only| members)', 'g'), '$1' + m.guild.name + '$2');
      }
      if (m.substation && m.substation.id && m.substation.name && m.substation.name !== m.substation.id) {
        w = w.replace(new RegExp('(into |Lands on: |^)' + m.substation.id.replace(/[-]/g, '\\-') + '(?![\\d])', 'g'), '$1' + m.substation.name);
      }
      return w;
    };
  }

  // ── Rent (B8:3; §8b: lands on the substation you are on, split over it) ──
  function rentCost(kwv, blocks, rate) { return kwv * blocks * rate; }
  function rentSpec(m, offer, opts) {
    opts = opts || {};
    var st = { offer: offer || m.offers[0], kw: opts.kw || 1, blocks: opts.blocks || RENT_BLOCKS };
    var words = function () {
      var o = st.offer;
      return [['Rent ', PW(st.kw)], [str(o && o.name)], [grp(st.blocks) + ' blocks'], [AV(rentCost(st.kw, st.blocks, o ? o.rate : 0))]];
    };
    return {
      act: 'rent', key: 'cmd-enter', title: 'Rent', as: m.player ? { name: m.name, id: m.player } : null,
      args: function () { return { player: m.player, provider: st.offer && st.offer.id, watts: st.kw * 1000, duration_blocks: st.blocks }; },
      fields: opts.fields === false ? null : function (box, t) {
        var f = box.appendChild(el('div', 'fld'));
        var lid = 'pw-prov-' + (++seq);
        f.appendChild(el('label', null, 'Provider')).id = lid;
        var pk = f.appendChild(btn('pick'));
        pk.setAttribute('aria-haspopup', 'menu');
        var paint = function () {
          pk.textContent = '';
          var o = st.offer;
          root.Appliance.parts(pk, [str(o && o.name) + SEP, { id: o && o.id }, SEP, V(String(o ? o.rate : 0), 'α/kW·block'),
            m.offers.length > 1 && o === m.offers[0] ? SEP + 'cheapest of ' + m.offers.length : '', ' ', el('span', 'opn', '▾')]);
          pk.setAttribute('aria-label', 'Provider, ' + str(o && o.name) + ' ' + str(o && o.id));
        };
        paint();
        pk.addEventListener('click', function () {
          if (pk.nextSibling && pk.nextSibling.classList && pk.nextSibling.classList.contains('menu')) { pk.parentNode.removeChild(pk.nextSibling); pk.setAttribute('aria-expanded', 'false'); return; }
          root.Appliance.menu(pk, m.offers.map(function (o) {
            return { parts: [o.name + SEP, { id: o.id }, SEP, V(String(o.rate), 'α/kW·block')], press: function () { st.offer = o; paint(); t.update(); pk.focus(); } };
          }), 'Provider');
        });
        box.appendChild(stepper({ label: 'Amount', value: function () { return pw(st.kw); },
          down: function () { st.kw = Math.max(1, st.kw - 1); t.update(); }, up: function () { st.kw += 1; t.update(); }, min: '1 kilowatt minimum' }));
        box.appendChild(stepper({ label: 'Blocks', value: function () { return grp(st.blocks) + SEP + '~' + Math.round(st.blocks * SPB / 60) + ' min'; },
          down: function () { st.blocks = Math.max((st.offer && st.offer.min_blocks) || 100, st.blocks - 100); t.update(); },
          up: function () { st.blocks += 100; t.update(); }, min: grp((st.offer && st.offer.min_blocks) || 100) + ' minimum' }));
      },
      reads: [{ label: 'Cost', value: [pw(st.kw) + ' × ' + grp(st.blocks) + ' blocks × ' + (st.offer ? st.offer.rate : 0) + ' α/kW·block = ', AV(rentCost(st.kw, st.blocks, st.offer ? st.offer.rate : 0))] }],
      preview: function (args) {
        var self = this;
        self.reads = [{ label: 'Cost', value: [pw(st.kw) + ' × ' + grp(st.blocks) + ' blocks × ' + (st.offer ? st.offer.rate : 0) + ' α/kW·block = ', AV(rentCost(st.kw, st.blocks, st.offer ? st.offer.rate : 0))] }];
        return previewOr('rent', args, function () {
          return localRent();
        }, namerOf(m)).then(function (pv) {
          if ((pv.effect || []).some(function (e) { return e && e.label === 'Cost'; })) self.reads = [];
          pv.plan = words();
          return pv;
        });
        function localRent() {
          var n = Math.max(1, m.substation.connections || 1);
          var lift = 0.9 * st.kw / n;
          return { effect: [
            { label: m.substation.name || 'Your substation', value: ['every share +', PW(lift)] },
            { label: 'Your power used', value: [V(to(pct(m.used) + '%', pct(m.draw_kw / (m.cap_kw + lift)) + '%'))] },
          ], signs: [{ msg: 'rent', count: 1 }, { msg: 'connect', count: 1 }] };
        }
      },
      // The app's words, with what it cannot know (P4R gaps 4, 6): the end time and the name.
      words: function (w) {
        var ends = hhmm(now() + st.blocks * SPB * 1000);
        w = namerOf(m)(w);
        return /\bto \d\d:\d\d\b/.test(w) ? w : w.replace(/(\d[\d,]* blocks)/, '$1 to ' + ends);
      },
      result: function (res) {
        var ends = now() + st.blocks * SPB * 1000;
        return { words: ['Rented ', PW(st.kw), SEP + str(st.offer && st.offer.name) + SEP + grp(st.blocks) + ' blocks to ' + hhmm(ends) + SEP, AV(rentCost(st.kw, st.blocks, st.offer ? st.offer.rate : 0)),
          m.substation.name ? SEP + 'into ' + m.substation.name : ''] };
      },
      slot: opts.slot, onResult: opts.onResult,
    };
  }

  // ── Sell (B8:4a, 4g; the app's one Sell + Who can buy; §8d 27, 31, 39–46) ──
  var seq = 0;
  function sellSpec(m, opts) {
    opts = opts || {};
    var range = m.offers.length ? [m.offers[0].rate, m.offers[m.offers.length - 1].rate] : null;
    var st = { kw: Math.min(SELL_MIN_KW, Math.max(SELL_MIN_KW, Math.floor(m.free_kw))), rate: range ? Math.max(1, range[0]) : 1, days: 3,
      access: (m.selling && m.selling.access === 'guild') ? 'guild' : 'open' };
    var first = !m.selling || !m.selling.provider;
    var who = function () { return st.access === 'guild' && m.guild ? m.guild.name + ' only' : 'open market'; };
    var plan = function () { return [['Sell ', PW(st.kw)], [who()], [V(String(st.rate), 'α/kW·block')]]; };
    return {
      act: 'sell', key: 'enter', grid: false, title: 'Sell', as: m.player ? { name: m.name, id: m.player } : null,
      args: function () { return { player: m.player, watts: st.kw * 1000, rate: st.rate, duration_blocks: Math.round(st.days * DAY_BLOCKS), access: st.access }; },
      fields: function (box, t) {
        var g = box.appendChild(el('div', 'grid2'));
        g.appendChild(stepper({ label: 'Amount', value: function () { return pw(st.kw); }, note: 'of your ' + pw(m.free_kw) + ' free',
          down: function () { st.kw = Math.max(SELL_MIN_KW, st.kw - 1); t.update(); }, up: function () { st.kw = Math.min(Math.max(SELL_MIN_KW, Math.floor(m.free_kw)), st.kw + 1); t.update(); },
          min: '1 kilowatt minimum', focus: true }));
        g.appendChild(stepper({ label: 'Rate', value: function () { return st.rate + ' α/kW·block'; },
          note: function () { return '≈ ' + grp(st.rate * DAY_BLOCKS) + ' α/kW·day' + (range ? SEP + 'market ' + range[0] + (range[1] !== range[0] ? '–' + range[1] : '') : ''); },
          down: function () { st.rate = Math.max(1, st.rate - 1); t.update(); }, up: function () { st.rate += 1; t.update(); }, min: '1 minimum' }));
        g.appendChild(stepper({ label: 'Days', value: function () { return '1 to ' + st.days + ' d'; },
          down: function () { st.days = Math.max(1, st.days - 1); t.update(); }, up: function () { st.days += 1; t.update(); } }));
        if (m.guild) {
          var f = box.appendChild(el('div', 'fld'));
          var lid = 'pw-who-' + (++seq);
          var lab = f.appendChild(el('label', null, 'Who can buy'));
          lab.id = lid;
          var seg = f.appendChild(el('div', 'seg sm'));
          seg.setAttribute('role', 'radiogroup');
          seg.setAttribute('aria-labelledby', lid);
          var opts2 = [['open', ['Anyone']], ['guild', [m.guild.name, ' ', el('span', 's2', 'members, any rank')]]];
          var paint = function () {
            Array.prototype.forEach.call(seg.children, function (b) {
              var on = b.getAttribute('data-access') === st.access;
              b.setAttribute('aria-checked', on ? 'true' : 'false');
              b.tabIndex = on ? 0 : -1;
            });
          };
          opts2.forEach(function (o) {
            var b = seg.appendChild(btn(null));
            b.setAttribute('role', 'radio');
            b.setAttribute('data-access', o[0]);
            root.Appliance.parts(b, o[1]);
            b.addEventListener('click', function () { st.access = o[0]; paint(); t.update(); b.focus(); });
          });
          seg.addEventListener('keydown', function (e) {
            if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
            e.preventDefault();
            st.access = st.access === 'open' ? 'guild' : 'open';
            paint(); t.update();
            seg.querySelector('[aria-checked="true"]').focus();
          });
          paint();
        }
      },
      preview: function (args) {
        return previewOr('sell', args, function () {
          var cap2 = m.cap_kw - st.kw;
          var used2 = cap2 > 0 ? m.draw_kw / cap2 : 1;
          var eff = [];
          if (st.access === 'guild' && m.guild) eff.push({ label: 'Buyers', value: [m.guild.name + ' members'] });
          eff.push({ label: 'Penalties', value: ['none'] });
          eff.push({ label: 'Your power used', value: [V(to(pct(m.used) + '%', pct(used2) + '%'), null, used2 >= 0.9)], warn: used2 >= 0.9 });
          eff.push({ label: 'Free', value: [PW2(m.free_kw, Math.max(0, m.free_kw - st.kw))] });
          eff.push({ label: 'Earns', value: [AV(st.kw * st.rate * DAY_BLOCKS), ' a day while rented'] });
          var signs, n;
          var accessChange = !first && st.access !== ((m.selling && m.selling.access) || 'open');
          if (first) {
            signs = [{ msg: 'allocate', count: 1 }, { msg: 'substation', count: 1 }, { msg: 'provider', count: 1 }];
            if (st.access === 'guild') signs.push({ msg: 'guild access', count: 1 });
          } else {
            signs = [{ msg: 'allocate', count: 1 }];
            if (accessChange) signs.push({ msg: 'access', count: 1 });
          }
          n = signs.length;
          return { effect: eff, signs: signs, blocks: n > 1 ? n : null, total: n };
        }, namerOf(m)).then(function (pv) { pv.plan = plan(); return pv; });
      },
      words: function (w) { return namerOf(m)(w); },
      result: function () {
        return { words: ['Offering ', PW(st.kw), SEP + who() + SEP, V(String(st.rate), 'α/kW·block')],
          inverse: { label: 'Undo (Withdraw)', act: 'withdraw_offer', args: { player: m.player },
            result: function () { return { words: ['Withdrew offer', SEP, PW(st.kw)] }; } } };
      },
      refusalSubject: function () { return 'Sell ' + pw(st.kw); },
      slot: opts.slot, onResult: opts.onResult,
    };
  }
  /* Withdraw: the allocation that feeds your provider's substation (§5c Sell inverse, B8:4w). */
  function withdrawSpec(m, opts) {
    opts = opts || {};
    var k = m.selling ? m.selling.offered_kw : 0;
    return {
      act: 'withdraw_offer', key: 'enter', title: 'Withdraw', as: m.player ? { name: m.name, id: m.player } : null,
      args: function () { return { player: m.player }; },
      preview: function (args) {
        return previewOr('withdraw_offer', args, function () {
          var cap2 = m.cap_kw + k;
          return { effect: [{ label: 'Your power used', value: [V(to(pct(m.used) + '%', pct(m.draw_kw / cap2) + '%'))] },
            { label: 'Free', value: [PW2(m.free_kw, m.free_kw + k)] }],
          signs: [{ msg: 'allocation delete', count: 1 }] };
        }).then(function (pv) { pv.plan = [['Withdraw offer ', PW(k)]]; return pv; });
      },
      result: function () { return { words: ['Withdrew offer', SEP, PW(k)] }; },
      slot: opts.slot, onResult: opts.onResult,
    };
  }

  // ── Feed (§5c Feed sizing + Feed Ticket; B8:5, B10:1/3, B11:4) ─────────
  /* What n births cost on a substation (§8a): every birth is one more connection
   * at the min share, so in = (min ÷ 0.9) × (connections + n), less what is in
   * once the dark line has landed; from you α = ⌈kW ÷ 0.96⌉. */
  function feedFor(z, n) {
    var s = z.substation || {};
    var min = num(z.births && z.births.min_share_kw) || 1.8;
    var conn = num(s.connections) || 0;
    var have = s.have_kw != null ? num(s.have_kw) : (num(s.in_kw) || 0) + (num(z.dark && z.dark.kw) || 0);
    var need = Math.max(0, (min / 0.9) * (conn + (num(n) || 0)) - have);
    if (!(n > 0) || need <= 0) return { kw: 0, alpha: 0, need: 0 };
    // The app's own pricing for what waits now (its reactor's commission).
    if (z.births && n === num(z.births.waiting) && num(z.births.alpha) > 0) return { kw: num(z.births.kw) || num(z.births.alpha) * 0.96, alpha: num(z.births.alpha), need: need };
    var a = Math.ceil(Math.round(need * 1000) / 1000 / 0.96);
    return { kw: a * 0.96, alpha: a, need: need };
  }
  function srcOf(z, id) { return ((z && z.sources) || []).filter(function (s) { return s.id === id; })[0] || null; }
  function defaultSource(z) { return z && z.sources && z.sources[0] ? z.sources[0] : null; }
  /* The plan words (§5c Plan; B10:1, B8:5, B11:4r). */
  function feedPlan(z, o) {
    o = o || {};
    var s = z.substation || {};
    var name = str(s.name || s.id);
    var dark = o.dark === false ? null : (z.dark && num(z.dark.kw) > 0 ? z.dark : null);
    var src = dark ? (o.source || defaultSource(z)) : null;
    // r24 C5/I1: a leg nobody you hold can sign is never in the plan (it waits dim under ▾).
    if (src && src.none_held && !o.source) { dark = null; src = null; }
    var waiting = num(o.waiting != null ? o.waiting : (z.births && z.births.waiting)) || 0;
    var b = o.births ? feedFor(z, waiting) : { kw: 0, alpha: 0 };
    var darkKw = dark ? (src && src.kind === 'treasury' && src.kw ? num(src.kw) : num(dark.kw)) : 0;
    var total = darkKw + b.kw;
    var srcName = src ? str(src.kind === 'treasury' ? 'treasury' : src.name) : '';
    var parts, phrases;
    if (dark && b.alpha) phrases = [['Feed ' + name + ' ', PW(total, '+')], [PW(darkKw), ' ' + srcName], [AV(b.alpha), ' from' + NB + 'you']];
    else if (dark) phrases = [['Feed ' + name + ' ', PW(darkKw, '+')], ['from ' + srcName]];
    else if (b.alpha) phrases = [['Feed ' + name + ' ', PW(b.kw, '+')], [AV(b.alpha), ' from' + NB + 'you']];
    else phrases = [['Feed ' + name]];
    parts = phrases;
    var args = { substation: s.id, sources: dark && src ? [{ from: src.id, kw: darkKw }] : [] };
    if (b.alpha) args.births = { player: o.player || (z.births && z.births.player) || null, alpha: b.alpha };
    var w = phrases.map(function (p) { return p.map(function (x) { return typeof x === 'string' ? x : (x.val + (x.unit ? ' ' + x.unit : '')); }).join(''); }).join(SEP).replace(/ /g, ' ');
    return { parts: parts, words: w, kw: total, alpha: b.alpha, dark_kw: darkKw, births_kw: b.kw, source: src, args: args };
  }
  /* The sizing a Feed is drawn from: the app's preview of `{substation}` alone
   * (P4-R: needed.dark / needed.births, substation, from_options; a fixture or a
   * later build may answer `sizing` directly). */
  function feedSizing(subject) {
    var id = typeof subject === 'string' ? subject : str(subject && (subject.substation || subject.substation_id || subject.id));
    return invoke('mcp_ticket_preview', { act: 'feed', args: { substation: id } }).then(function (pv) {
      var z = sizingOf(pv);
      return z ? { sizing: z } : null;
    }, function () { return null; });
  }
  function sizingOf(pv) {
    if (!pv) return null;
    if (pv.sizing) return pv.sizing;
    var sub = pv.substation, nd = pv.needed;
    if (!sub || !nd) return null;
    var d = nd.dark || {}, b = nd.births || null;
    var name = str(sub.name || sub.id);
    var conn = num(sub.connections) || num(d.connections) || 0;
    var z = {
      substation: { id: str(sub.id), name: name, connections: conn, share_kw: (num(sub.share_mw) || 0) / 1e6, cap_kw: num(sub.cap_mw) > 0 ? num(sub.cap_mw) / 1e6 : null },
      dark: { count: num(d.count) || 0, need_kw: (num(d.need_mw) || 0) / 1e6, kw: (num(d.mw_in) || 0) / 1e6, named: [], replicants: 0 },
      births: b ? { waiting: num(b.waiting) || 0, room: num(b.room) || 0, min_share_kw: (num(b.min_share_mw) || 0) / 1e6,
        alpha: (num(b.alpha_ualpha) || 0) / 1e6, kw: (num(b.mw_bought) || 0) / 1e6, need_kw: (num(b.mw_in) || 0) / 1e6, next: b.next || null } : { waiting: 0 },
      sources: (pv.from_options || []).map(function (o) {
        var treasury = o.right === 'treasury' || o.label === 'treasury';
        var label = str(o.label || o.from);
        var g = root.Power && root.Power.last && root.Power.last.guild;
        return { id: str(o.from), name: treasury ? (g && g.name ? g.name + ' treasury' : 'Guild treasury') : label.split(' · ')[0], kind: treasury ? 'treasury' : 'substation',
          share_from_kw: (num(o.share_mw) || 0) / 1e6, share_to_kw: (num(o.share_after_mw) || 0) / 1e6, alpha: (num(o.alpha_ualpha) || 0) / 1e6, kw: num(o.kw) || 0, carries: o.carries !== false,
          none_held: o.none_held || null };
      }),
    };
    // P4-R's `proposal` is the sized Feed: its dark source leads From ▾.
    var prop = pv.proposal && pv.proposal.sources && pv.proposal.sources[0];
    if (prop) {
      var i = z.sources.map(function (x) { return x.id; }).indexOf(str(prop.from));
      if (i > 0) z.sources.unshift(z.sources.splice(i, 1)[0]);
      if (z.sources[0] && num(prop.kw)) z.sources[0].kw = num(prop.kw);
    }
    // What is in once the dark line lands, backed out of the births' own need (§8a).
    if (b && z.births.min_share_kw > 0 && z.births.need_kw > 0) z.substation.have_kw = (z.births.min_share_kw / 0.9) * (conn + z.births.waiting) - z.births.need_kw;
    return z;
  }
  function feedSpec(z, opts) {
    opts = opts || {};
    var s = z.substation || {};
    var name = str(s.name || s.id);
    var hasDark = !!(z.dark && num(z.dark.kw) > 0);
    var waiting = num(z.births && z.births.waiting) || 0;
    // Your births open checked wherever you have births waiting on this substation
    // (B8:5, B10:3, B11:4; r23: `Change amount ▸` opens on what the row's plan signs).
    var st = { dark: hasDark, births: opts.births != null ? !!opts.births && waiting > 0 : waiting > 0, source: defaultSource(z) };
    var plan = function () { return feedPlan(z, { dark: st.dark, births: st.births, source: st.source, player: opts.player }); };
    return {
      act: 'feed', key: 'cmd-enter', grid: true,
      title: name && name !== str(s.id) ? ['Feed' + SEP + name + SEP, { id: s.id }] : ['Feed' + SEP, { id: s.id }],
      as: opts.as || null,
      args: function () { return plan().args; },
      same: function () { return !st.dark && !st.births; },
      fields: function (box, t) {
        var reads = box.appendChild(el('dl', 'eff'));
        reads.setAttribute('aria-label', 'Needed');
        if (hasDark) eff(reads, 'Dark', [name + SEP + num(z.dark.count) + ' of ' + num(s.connections) + ' dark' + SEP + 'need ', PW(z.dark.need_kw), SEP + 'share ', PW(s.share_kw), SEP + 'guild']);
        if (waiting) eff(reads, 'Your births', [waiting + ' waiting' + SEP + 'room' + NB + (num(z.births.room) || 0) + SEP + 'min share ', PW(z.births.min_share_kw)]);
        var f = box.appendChild(el('div', 'fld'));
        var lid = 'pw-amt-' + (++seq);
        f.appendChild(el('label', null, 'Amount')).id = lid;
        var col = f.appendChild(el('div', 'col'));
        col.setAttribute('role', 'group');
        col.setAttribute('aria-labelledby', lid);
        var line = function (key, on, partsFn, sub) {
          var l = col.appendChild(el('label', 'ckl'));
          var ck = l.appendChild(btn('ck'));
          ck.setAttribute('role', 'checkbox');
          ck.setAttribute('data-line', key);
          var txt = l.appendChild(el('span'));
          var paint = function () {
            ck.setAttribute('aria-checked', st[key] ? 'true' : 'false');
            txt.textContent = '';
            root.Appliance.parts(txt, partsFn());
            if (sub) { txt.appendChild(el('br')); root.Appliance.parts(txt.appendChild(el('span', 's2')), sub()); }
            ck.setAttribute('aria-label', txt.textContent.replace(/\s+/g, ' ').trim());
          };
          ck.addEventListener('click', function (e) { e.preventDefault(); st[key] = !st[key]; paint(); t.update(); ck.focus(); });
          l.addEventListener('click', function (e) { if (e.target !== ck) { e.preventDefault(); ck.click(); } });
          paint();
          t['paint_' + key] = paint;
        };
        if (hasDark) line('dark', true, function () {
          var p = feedPlan(z, { dark: true, births: false, source: st.source });
          var src = st.source;
          return [PW(p.dark_kw), NB + SEP + num(z.dark.count) + ' dark' + NB + SEP + 'from ' + str(src ? (src.kind === 'treasury' ? src.name : src.name) : '—') + NB + SEP, AV(src && src.alpha || 0)];
        }, function () { return [(z.dark.named || []).length + (num(z.dark.replicants) || 0) ? num(z.dark.count) + ' back online' : '']; });
        if (waiting) line('births', st.births, function () {
          var b = feedFor(z, waiting);
          return [PW(b.kw), NB + SEP + 'your ' + waiting + ' births waiting' + NB + SEP, AV(b.alpha), ' from' + NB + 'you' + NB + SEP, el('span', 'nw', '~' + al(b.alpha / waiting) + ' a birth')];
        }, function () { return ['room ' + waiting]; });
        if (hasDark && (z.sources || []).length) {
          var ff = box.appendChild(el('div', 'fld'));
          var fl = 'pw-from-' + (++seq);
          ff.appendChild(el('label', null, 'Dark from')).id = fl;
          var pk = ff.appendChild(btn('pick'));
          pk.setAttribute('aria-haspopup', 'menu');
          var srcWords = function (x) {
            if (!x) return ['—'];
            if (x.kind === 'treasury') return [x.name + SEP + 'infuse ', AV(x.alpha), ' → ', PW(x.kw)];
            return [x.name + SEP, { id: x.id }, SEP + 'share ', PW2(x.share_from_kw, x.share_to_kw)];
          };
          var pp = function () { pk.textContent = ''; root.Appliance.parts(pk, srcWords(st.source).concat([' ', el('span', 'opn', '▾')])); pk.setAttribute('aria-label', 'Dark from, ' + pk.textContent.replace(/[▾\s]+$/, '')); };
          pp();
          pk.addEventListener('click', function () {
            root.Appliance.menu(pk, z.sources.map(function (x) {
              return { parts: srcWords(x), press: function () { st.source = x; pp(); if (t.paint_dark) t.paint_dark(); t.update(); pk.focus(); } };
            }), 'Dark from');
          });
        }
      },
      preview: function (args) {
        return previewOr('feed', args, function () {
          var p = plan();
          // No maximum (the chain's 0) is no ceiling: the share rises with what goes in.
          var share0 = num(s.share_kw) || 0, cap = num(s.cap_kw) > 0 ? num(s.cap_kw) : Infinity;
          var add = p.kw * 0.9 / Math.max(1, num(s.connections) || 1);
          var share1 = Math.min(cap, share0 + add);
          var room = Math.max(0, Math.floor(((num(s.usable_kw) || 0) + p.kw * 0.9) / ((z.births && z.births.min_share_kw) || 1.8)) - (num(s.connections) || 0));
          var effs = [{ label: 'Effect', value: [name + ' share ', PW2(share0, share1), share1 >= cap ? ' (cap)' : '', SEP + 'room' + NB + room] }];
          var signs = [];
          if (p.alpha) signs.push({ msg: 'infuse', count: 1 });
          var nAlloc = (p.dark_kw && p.source && p.source.kind !== 'treasury' ? 1 : 0) + (p.alpha ? 1 : 0) + (p.dark_kw && p.source && p.source.kind === 'treasury' ? 1 : 0);
          if (nAlloc) { signs.push({ msg: 'allocate', count: nAlloc }); signs.push({ msg: 'connect', count: nAlloc }); }
          return { effect: effs, signs: signs };
        }).then(function (pv) {
          // The words sized here (the app's label says the same; the phrases carry the values).
          pv.plan = plan().parts;
          return pv;
        });
      },
      result: function (res) {
        var p = plan();
        var w = (name && name !== str(s.id) ? ['Fed ' + name + SEP] : ['Fed ']).concat([el('span', 'id', s.id), ' ', PW(p.kw, '+')]);
        if (p.dark_kw) w.push(SEP, PW(p.dark_kw), ' from ' + str(p.source ? p.source.name : ''));
        if (p.alpha) w.push(SEP + 'infused ', AV(p.alpha), ' from you');
        return { words: w, about: 'Fed ' + name, more: [
          { parts: ['Share'], press: function () { if (root.Command && root.Command.ping) root.Command.ping({ kind: 'substation', id: s.id }); } },
          { sep: true },
          { parts: ['Revoke allocation'], dz: true, press: function () { revoke(res, opts.slot); } },
        ] };
      },
      slot: opts.slot, onResult: opts.onResult,
    };
  }
  function revoke(res, slot) {
    var X = T();
    if (!X) return;
    var hold = res && res.line && res.line.more && res.line.more.hold_inverse;
    var ids = (hold && hold.args && hold.args.allocation_ids) || (res && (res.allocations || (res.allocation_id ? [res.allocation_id] : []))) || [];
    X.signAct((hold && hold.act) || 'revoke_allocation', { allocation_ids: ids }).then(function (r) {
      X.chainLine(slot, r, { words: ['Revoked allocation'] });
    }, function (err) {
      X.chainRefusal(slot, { act: 'revoke_allocation', words: 'Revoke allocation not sent' + SEP + str((err && err.message) || err) });
    });
  }

  // ── Small field parts ────────────────────────────────────────────────────
  function eff(dl, label, parts) {
    var d = dl.appendChild(el('div'));
    d.appendChild(el('dt', null, label));
    root.Appliance.parts(d.appendChild(el('dd')), parts);
    return d;
  }
  /* A stepper field (K0 part 22): label · input (role=spinbutton) · − + line buttons · .s2 note. */
  function stepper(o) {
    var f = el('div', 'fld');
    var iid = 'pw-in-' + (++seq), nid = iid + '-n';
    var lab = f.appendChild(el('label', null, o.label));
    lab.setAttribute('for', iid);
    var row = f.appendChild(el('span', 'rowx'));
    var inp = row.appendChild(el('input', 'inp'));
    inp.id = iid;
    inp.readOnly = true;
    inp.setAttribute('role', 'spinbutton');
    if (o.focus) inp.setAttribute('data-first', '');
    var down = row.appendChild(btn('lb', '−'));
    down.setAttribute('aria-label', o.label + ' down' + (o.min ? ', ' + o.min : ''));
    var up = row.appendChild(btn('lb', '+'));
    up.setAttribute('aria-label', o.label + ' up');
    var note = null;
    if (o.note) { note = f.appendChild(el('span', 's2')); note.id = nid; inp.setAttribute('aria-describedby', nid); }
    var paint = function () {
      inp.value = o.value();
      inp.setAttribute('aria-valuetext', o.value());
      if (note) note.textContent = typeof o.note === 'function' ? o.note() : o.note;
    };
    var go = function (fn) { return function () { fn(); paint(); }; };
    down.addEventListener('click', go(o.down));
    up.addEventListener('click', go(o.up));
    inp.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowUp') { e.preventDefault(); o.up(); paint(); }
      if (e.key === 'ArrowDown') { e.preventDefault(); o.down(); paint(); }
    });
    paint();
    f._paint = paint;
    return f;
  }

  // ── Where a Ticket lands ─────────────────────────────────────────────────
  function hostOf(opts) {
    var X = T();
    var h = X && X.hostFor ? X.hostFor(opts && opts.from, null, opts || {}) : { host: opts && opts.host, slot: opts && opts.slot };
    return { host: (opts && opts.host) || h.host, slot: (opts && opts.slot) || h.slot || h.host };
  }
  function openTicket(spec, opts) {
    var X = T();
    if (!X) return Promise.resolve(null);
    var h = hostOf(opts);
    spec.slot = spec.slot || h.slot;
    return X.chain(h.host, Object.assign(spec, { onOpen: opts && opts.onOpen, onClose: opts && opts.onClose }));
  }
  function withModel(fn) {
    var m = Power.last;
    return (m ? Promise.resolve(m) : readModel().then(function (x) { Power.last = x; return x; })).then(fn);
  }

  // ── The appliance (§6 Power; B8:1, 1a) ───────────────────────────────────
  var appliance = {
    title: 'Power',
    events: ['feed-line', 'needs-you-changed', 'orders-changed'],
    every: 30000,
    read: function () { return readModel().then(function (m) { Power.last = m; return m; }); },
    spec: function (m, ctx) { return applianceSpec(m, ctx.handle, ctx); },
  };
  function applianceSpec(m, h, ctx) {
    var warn = pct(m.used) >= 90;           // the printed percent decides (`90%` is amber, §8c)
    var after = function () { if (ctx && ctx.refresh) ctx.refresh(); };
    var slot = function () { return h.slot; };
    var opts = { host: h.ticketHost, slot: h.slot, onOpen: function () { if (h.body) h.body.classList.add('hidden'); },
      onClose: function () { if (h.body) h.body.classList.remove('hidden'); } };
    var ip = infusePlan(m);
    var lead = warn;
    var rents = m.offers.slice(0, 2).map(function (o) {
      var c = rentCost(1, RENT_BLOCKS, o.rate);
      return { parts: ['Rent ', PW(1), SEP + o.name + SEP + RENT_BLOCKS + ' blocks' + SEP, AV(c)],
        press: function () { var X = T(); if (X) X.run(rentSpec(m, o, { fields: false, slot: h.slot, onResult: after }), 'click', opts); } };
    });
    var sellAlt = { parts: ['Sell power'], opens: true, press: function () { openTicket(sellSpec(m, { slot: h.slot, onResult: after }), opts); } };
    var infuseAlt = { parts: infuseWords(ip.alpha, ip.kw), opens: true, press: function () { openTicket(infuseSpec(m, ip, { slot: h.slot, onResult: after }), opts); } };
    var plan;
    if (lead) {
      plan = { parts: [infuseWords(ip.alpha, ip.kw)], key: 'cmd-enter', name: null,
        press: function (how) { var X = T(); if (X) X.run(infuseSpec(m, ip, { fields: false, slot: h.slot, onResult: after }), how, opts); } };
    } else if (m.selling && m.selling.offered_kw > 0) {
      plan = { parts: ['Withdraw offer ', PW(m.selling.offered_kw)], key: 'open', plain: true,
        press: function () { openTicket(withdrawSpec(m, { slot: h.slot, onResult: after }), opts); } };
    } else plan = { parts: ['Sell power'], key: 'open', plain: true, press: sellAlt.press };
    var alts = rents.slice();
    if (lead) alts.push(sellAlt); else alts.push(infuseAlt);
    // AUTO is the Infuse Order (Keep me powered is its room rule, r24 B1): its
    // switch, its state, and its Target (builds of room it holds; none = it
    // infuses everything above the reserve). Writes go through the loop config.
    var inf = orderRow(m, 'infuse');
    var cfg0 = m.infuse;
    var infOn = inf ? inf.on !== false && !inf.hold : !!(cfg0 && cfg0.enabled);
    var infState = inf ? (inf.hold ? 'holding' : (inf.state === 'blocked' ? 'blocked by ' + str(inf.blocked_by) : str(inf.state || 'running'))) : (cfg0 && cfg0.enabled ? 'running' : 'holding');
    var target = cfg0 ? num(cfg0.target_builds) : null;
    var writeInfuse = function (patch, done) {
      if (!cfg0) return;
      var cfg = Object.assign({}, cfg0, patch);
      invoke('mcp_config_set', { domain: 'loop', payload: { loop: 'infuse', config: cfg } }).then(function () { Object.assign(cfg0, patch); if (done) done(); }, function () { return null; });
    };
    var setTarget = function (n) { writeInfuse({ target_builds: n }, function () { h.update(applianceSpec(m, h, ctx)); }); };
    var targetWords = target == null ? null : (target > 0 ? target + (target === 1 ? ' build' : ' builds') : 'none');
    return {
      title: 'Power', key: 'power', me: m.player,
      big: { value: pw(m.draw_kw), hint: ['of ', PW(m.cap_kw)], warn: warn },
      meter: { left: 'draw', right: pct(m.used) + '%', fill: Math.min(1, m.used), tick: 1, warn: warn,
        name: 'Draw ' + pwSaid(m.draw_kw) + ' of ' + pwSaid(m.cap_kw) + ', ' + pct(m.used) + ' percent' },
      chips: [{ parts: [PW(m.free_kw), ' free'], warn: warn }],
      plan: plan,
      alts: alts,
      more: [{ parts: ['Hold Infuse'], press: function () { holdOrder('infuse').then(after); } }],
      auto: { id: 'infuse', name: 'Infuse', on: infOn, sub: ['Auto', infState, 'set by ' + str(inf && inf.set_by && inf.set_by.actor || 'YOU')],
        toggle: function (on) { writeInfuse({ enabled: !!on }, after); },
        knobs: targetWords == null ? [] : [{ kind: 'stepper', key: 'target', label: 'Target', value: [V(targetWords)],
          down: { name: 'Infuse target down', press: function () { setTarget(Math.max(0, target - 1)); } },
          up: { name: 'Infuse target up', press: function () { setTarget(target + 1); } } }] },
      sections: [{ key: 'sources', label: 'Sources', render: function (box) { sources(box, m); } }],
      lines: m.lines.slice(0, 3),
      says: 'Power. Draw ' + pwSaid(m.draw_kw) + ' of ' + pwSaid(m.cap_kw) + ', ' + pct(m.used) + ' percent. ' + pwSaid(m.free_kw) + ' free.',
    };
  }
  function holdOrder(id) {
    var O = root.Orders;
    if (O && O.hold && O.live && O.live()) return Promise.resolve(O.hold({ ids: [id] })).catch(function () { return null; });
    return invoke('mcp_orders_hold', { scope: { ids: [id] } }).catch(function () { return null; });
  }
  function sources(box, m) {
    var row = function (src, t, s2, chip) {
      var r = box.appendChild(el('div', 'row wrap'));
      r.setAttribute('role', 'listitem');
      r.setAttribute('data-source', t.toLowerCase());
      var lead = r.appendChild(el('span', 'lead'));
      var im = lead.appendChild(el('img', src.cls || null));
      im.src = src.src; im.alt = '';
      var who = r.appendChild(el('span', 'who'));
      who.appendChild(el('span', 't', t));
      root.Appliance.parts(who.appendChild(el('span', 's2')), s2);
      root.Appliance.parts(r.appendChild(el('span', 'chips')).appendChild(el('span', 'chip')), chip);
    };
    var REACTOR = { src: 'img/reactor-64x92.png', cls: 'sp' }, SUB = { src: 'img/sui/icon/icon-energy.png' };
    // The α staked behind each source (A9): read, or not drawn at all.
    var staked = function (g) { return g == null ? [] : [SEP, AV(g)]; };
    row(REACTOR, 'Own', ['infused' + SEP + 'Reactor ', { id: m.reactor ? m.reactor.id : '—' }].concat(staked(m.reactor && m.reactor.infused_g)), [wParts(m.own_kw)[0], el('span', 'u', wParts(m.own_kw)[1])]);
    // A substation with no name is drawn as its id ONCE, never `4-1 · 4-1`.
    if (m.shared_kw > 0 || m.substation.id) row(SUB, 'Shared', (m.substation.name ? [str(m.substation.name) + SEP] : []).concat([{ id: m.substation.id }, SEP + 'guild'], staked(m.reactor && m.reactor.fuel_g)), [wParts(m.shared_kw)[0], el('span', 'u', wParts(m.shared_kw)[1])]);
    m.rentals.forEach(function (r) {
      row(SUB, 'Rented', [r.name + SEP, { id: r.provider }, SEP, PW(r.kw), r.into ? ' into ' + r.into : '', r.ends_ms ? SEP + 'ends ' + hhmm(r.ends_ms) : ''], [wParts(m.rented_kw)[0], el('span', 'u', wParts(m.rented_kw)[1])]);
    });
  }

  // ── The views Industry draws (§1.9 Power; B8:2, B8:4, B8:4w, B8:5, B8:5r) ──
  var VIEWS = ['overview', 'iflow', 'wall', 'market'];
  var sec = { live: null, host: null, tab: 'iflow', mode: null, feed: null, win: '24h' };
  function ready() {
    if (sec.live != null) return Promise.resolve(sec.live);
    return invoke('terminal_energy', {}).then(function () { sec.live = true; return true; }, function () { sec.live = false; return false; });
  }
  function card(host, title, age, more) {
    var p = host.appendChild(el('section', 'pnl'));
    var hd = p.appendChild(el('div', 'pnl-h'));
    root.Appliance.parts(hd.appendChild(el('h2', 't')), title);
    if (age !== false) hd.appendChild(el('span', 'xs hint age', age || 'now'));
    hd.appendChild(el('span', 'grow'));
    if (more !== false) { var b = hd.appendChild(btn('door more', '⋯')); b.setAttribute('aria-haspopup', 'menu'); b.setAttribute('aria-label', words(title) + ', more'); }
    return p;
  }
  function words(p) { return (Array.isArray(p) ? p : [p]).map(function (x) { return typeof x === 'string' ? x : (x && x.val != null ? x.val + (x.unit ? (UN() && UN().isLadderUnit(x.unit) ? '' : ' ') + x.unit : '') : (x && x.textContent) || ''); }).join(''); }
  function render(host, tab, ro) {
    sec.host = host;
    if (ro) sec.ro = ro;   // r24 5I: the room's doors (Workforce ›)
    sec.tab = VIEWS.indexOf(tab) >= 0 ? tab : 'iflow';
    host.setAttribute('data-tab', sec.tab);
    return readModel().then(function (m) {
      Power.last = m;
      if (sec.host !== host) return;
      draw(host, m);
    }, function (err) {
      host.textContent = '';
      host.appendChild(el('p', 'sm warn', str((err && err.message) || err)));
    });
  }
  function draw(host, m) {
    var keepTk = host.querySelector(':scope > .pw-tk');
    var keepRes = host.querySelector(':scope > .pw-res');
    host.textContent = '';
    var res = keepRes || el('div', 'pw-res');
    res.setAttribute('data-ticket-host', '');
    host.appendChild(res);
    var tk = keepTk || el('div', 'pw-tk');
    tk.setAttribute('data-ticket-host', '');
    host.appendChild(tk);
    var body = host.appendChild(el('div', 'col pw-body'));
    if (tk.childNodes.length) body.classList.add('hidden');
    var after = function () { render(host, sec.tab); };
    var opts = { host: tk, slot: res, onOpen: function () { body.classList.add('hidden'); }, onClose: function () { body.classList.remove('hidden'); }, door: sec.ro && sec.ro.door };
    sec.opts = opts; sec.after = after;
    if (sec.tab === 'overview') {
      root.EnergyWorkspace.render(body, m, opts, after);
    } else if (sec.tab === 'iflow') {
      kitFlowCard(body, m, opts);
    } else if (sec.tab === 'wall') {
      body.classList.add('energy-distribution');
      var gw = body.appendChild(el('div', 'energy-distribution-summary'));
      powerCard(gw, m);
      substationsCard(gw, m, opts, after);
      wallCard(body, m, opts, after);
    } else if (sec.tab === 'market') {
      body.classList.add('energy-market');
      marketCard(body, m, opts, after);
      agreementsCard(body, m);
    }
  }
  function powerCard(host, m) {
    var warn = pct(m.used) >= 90;
    var p = card(host, 'Power', false, false);
    var b = p.appendChild(el('div', 'pnl-b'));
    var r = b.appendChild(el('div', 'rowx'));
    r.appendChild(el('span', 'big' + (warn ? ' warn' : ''), pw(m.draw_kw)));
    r.appendChild(doc.createTextNode(' '));
    root.Appliance.parts(r.appendChild(el('span', 'hint')), ['of ', PW(m.cap_kw)]);
    var mt = b.appendChild(el('div', 'meter'));
    var lab = mt.appendChild(el('div', 'lab'));
    lab.appendChild(el('span', null, 'draw'));
    lab.appendChild(el('span', warn ? 'warn' : null, pct(m.used) + '%'));
    var bar = mt.appendChild(el('div', 'bar'));
    var i = bar.appendChild(el('i', warn ? 'w' : null)); i.style.width = Math.min(100, pct(m.used)) + '%';
    bar.appendChild(el('b')).style.left = '100%';
    root.Appliance.parts(b.appendChild(el('div', 'rowx')).appendChild(el('span', 'pill' + (warn ? ' warn' : ''))), [PW(m.free_kw), ' free']);
    var kv = b.appendChild(el('dl', 'kv'));
    kv.appendChild(el('dt', null, 'Capacity')); kv.appendChild(el('dd', null, pw(m.cap_kw)));
    if (m.alloc_out_kw != null) { kv.appendChild(el('dt', null, 'Allocated out')); kv.appendChild(el('dd', null, pw(m.alloc_out_kw))); }
    if (m.selling && m.selling.offered_kw > 0) {
      kv.appendChild(el('dt', null, 'Offered'));
      root.Appliance.parts(kv.appendChild(el('dd')), [PW(m.selling.offered_kw), SEP + 'your power' + SEP + (m.selling.access === 'guild' && m.guild ? m.guild.name + ' only' : 'open market') + (m.selling.rate ? SEP : ''), m.selling.rate ? V(String(m.selling.rate), 'α/kW·block') : '']);
    }
  }
  function marketCard(host, m, opts, after) {
    var mode = sec.mode || (m.selling && m.selling.offered_kw > 0 ? 'sell' : 'rent');
    var p = card(host, 'Market', false, false);
    p.setAttribute('data-card', 'market');
    var b = p.appendChild(el('div', 'pnl-b'));
    var seg = b.appendChild(el('div', 'rowx')).appendChild(el('div', 'seg sm'));
    seg.setAttribute('role', 'radiogroup');
    seg.setAttribute('aria-label', 'Market');
    if (mode === 'rent') b.appendChild(el('p', 'hint energy-market-example', 'Example costs: 1.0 kW for ' + RENT_BLOCKS + ' blocks · ~' + Math.round(RENT_BLOCKS * SPB / 60) + ' min. Review a rental to change the amount and duration.'));
    [['rent', 'Rent'], ['sell', 'Sell']].forEach(function (o) {
      var x = seg.appendChild(btn(null, o[1]));
      x.setAttribute('role', 'radio');
      x.setAttribute('aria-checked', mode === o[0] ? 'true' : 'false');
      x.tabIndex = mode === o[0] ? 0 : -1;
      x.addEventListener('click', function () { sec.mode = o[0]; draw(sec.host, m); var f = sec.host.querySelector('[data-card="market"] [role="radio"][aria-checked="true"]'); if (f) f.focus(); });
    });
    seg.addEventListener('keydown', function (e) {
      if (!/^Arrow/.test(e.key)) return;
      e.preventDefault();
      sec.mode = mode === 'rent' ? 'sell' : 'rent';
      draw(sec.host, m);
      var f = sec.host.querySelector('[data-card="market"] [role="radio"][aria-checked="true"]'); if (f) f.focus();
    });
    if (mode === 'sell') {
      var mine = b.appendChild(el('div', 'row wrap' + (m.selling && m.selling.offered_kw > 0 ? ' mine' : '')));
      mine.setAttribute('data-offer', 'mine');
      var who = mine.appendChild(el('span', 'who'));
      root.Appliance.parts(who.appendChild(el('span', 't')), [m.name + SEP, { id: m.player }]);
      var s2 = who.appendChild(el('span', 's2 segs'));
      if (m.selling && m.selling.offered_kw > 0) {
        [['your offer'], [PW(m.selling.offered_kw)], m.selling.rate ? [V(String(m.selling.rate), 'α/kW·block')] : null,
          [m.selling.access === 'guild' && m.guild ? m.guild.name + ' only' : 'open market']].forEach(function (x) { if (x) root.Appliance.parts(s2.appendChild(el('span')), x); });
        var withdraw = mine.appendChild(el('span', 'chips')).appendChild(btn('btn', 'Review withdrawal'));
        withdraw.setAttribute('data-act', 'withdraw_offer');
        withdraw.addEventListener('click', function () { openTicket(withdrawSpec(m, { slot: opts.slot, onResult: after }), opts); });
      } else {
        s2.appendChild(el('span', null, 'your offer'));
        s2.appendChild(el('span', null, 'none'));
        var sb = mine.appendChild(el('span', 'chips')).appendChild(btn('btn'));
        root.Appliance.parts(sb, ['Sell ', el('span', 'opn', '▸')]);
        sb.setAttribute('data-act', 'sell');
        sb.addEventListener('click', function () { openTicket(sellSpec(m, { slot: opts.slot, onResult: after }), opts); });
      }
    }
    var wrap = b.appendChild(el('div', 'energy-table-wrap'));
    wrap.tabIndex = 0; wrap.setAttribute('role', 'region'); wrap.setAttribute('aria-label', 'Provider offers');
    var table = wrap.appendChild(el('table', 'workspace-table energy-offers'));
    var headings = table.appendChild(el('thead')).appendChild(el('tr'));
    ['Provider', 'Rate · α/kW·block', 'Access', 'Duration · blocks', mode === 'rent' ? 'Example cost · α' : '', ''].forEach(function (label) {
      var th = headings.appendChild(el('th', '', label)); th.scope = 'col';
    });
    var rows = table.appendChild(el('tbody'));
    if (!m.offers.length) {
      var empty = rows.appendChild(el('tr')).appendChild(el('td', 'hint', Array.isArray(m.raw.offers) ? 'No provider offers available.' : 'Provider offers unavailable.'));
      empty.colSpan = 6;
    }
    m.offers.forEach(function (o) {
      var r = rows.appendChild(el('tr'));
      r.setAttribute('data-offer', o.id);
      var who = r.appendChild(el('td', 'who'));
      var a = who.appendChild(el('a', 't ref'));
      a.href = '#';
      root.Appliance.parts(a, [o.name + SEP, { id: o.id }]);
      a.addEventListener('click', function (e) { e.preventDefault(); if (root.Command && root.Command.openDossier) root.Command.openDossier('provider', o.id); });
      var source = (m.raw.offers || []).find(function (raw) { return str(raw.id) === o.id; }) || {};
      var knownRate = source.rate_ualpha_per_mw_block != null && source.rate_ualpha_per_mw_block !== '' && num(source.rate_ualpha_per_mw_block) != null;
      r.appendChild(el('td', 'offer-rate', knownRate ? String(o.rate) : 'Unavailable'));
      r.appendChild(el('td', '', o.guild ? 'Guild' : 'Open'));
      var bounds = [source.duration_min, source.duration_max];
      r.appendChild(el('td', '', bounds.every(function (v) { return v != null && v !== '' && num(v) != null; }) ? grp(o.min_blocks) + '–' + grp(o.max_blocks) : 'Unavailable'));
      var cost = r.appendChild(el('td', 'offer-cost'));
      if (mode === 'rent' && knownRate) root.Appliance.parts(cost, [AV(rentCost(1, RENT_BLOCKS, o.rate))]);
      else cost.textContent = mode === 'rent' ? 'Unavailable' : '—';
      var actions = r.appendChild(el('td', 'chips'));
      if (mode === 'rent') {
        var rb = actions.appendChild(btn('btn', 'Review rental'));
        rb.setAttribute('aria-label', 'Rent from ' + o.name + ' ' + o.id);
        rb.setAttribute('data-act', 'rent');
        rb.disabled = !knownRate || !o.id;
        rb.addEventListener('click', function () { openTicket(rentSpec(m, o, { slot: opts.slot, onResult: after }), opts); });
      }
    });
  }
  function agreementsCard(host, m) {
    var p = card(host, 'Your agreements', false, false);
    p.setAttribute('data-card', 'agreements');
    var wrap = p.appendChild(el('div', 'energy-table-wrap'));
    wrap.tabIndex = 0; wrap.setAttribute('role', 'region'); wrap.setAttribute('aria-label', 'Your energy agreements');
    var table = wrap.appendChild(el('table', 'workspace-table'));
    var headings = table.appendChild(el('thead')).appendChild(el('tr'));
    ['Provider', 'Capacity', 'Destination', 'Rate · α/kW·block', 'Ends', ''].forEach(function (label) {
      var th = headings.appendChild(el('th', '', label)); th.scope = 'col';
    });
    var body = table.appendChild(el('tbody'));
    if (!m.rentals.length) {
      var empty = body.appendChild(el('tr')).appendChild(el('td', 'hint', Array.isArray(m.raw.rentals) ? 'No active rental agreements.' : 'Agreement observations unavailable.'));
      empty.colSpan = 6;
    }
    m.rentals.forEach(function (r, index) {
      var raw = (m.raw.rentals || [])[index] || {};
      var row = body.appendChild(el('tr'));
      var who = row.appendChild(el('td'));
      root.Appliance.parts(who, [r.name + SEP, { id: r.provider }]);
      row.appendChild(el('td', '', raw.capacity == null || raw.capacity === '' ? 'Unavailable' : pw(r.kw)));
      row.appendChild(el('td', '', r.into || 'Unavailable'));
      row.appendChild(el('td', '', raw.rate == null || raw.rate === '' ? 'Unavailable' : String(raw.rate)));
      row.appendChild(el('td', '', r.ends_ms ? new Date(r.ends_ms).toLocaleString() : 'Unavailable'));
      var cell = row.appendChild(el('td'));
      if (r.provider) {
        var inspect = cell.appendChild(btn('btn', 'Inspect provider'));
        inspect.addEventListener('click', function () { if (root.Command) root.Command.openDossier('provider', r.provider); });
      }
    });
  }
  function substationsCard(host, m, opts, after) {
    var p = card(host, 'Substations', false, false);
    var b = p.appendChild(el('div'));
    var rows = (m.needs || []).filter(function (n) { return n.plan && n.plan.act === 'feed'; });
    var seen = {};
    rows.forEach(function (n) {
      var id = str(n.plan.args && (n.plan.args.substation_id || n.plan.args.substation) || n.subject && n.subject.id);
      seen[id] = 1;
      var r = b.appendChild(el('div', 'row wrap warn'));
      r.setAttribute('data-substation', id);
      var who = r.appendChild(el('span', 'who'));
      var a = who.appendChild(el('a', 't ref'));
      a.href = 'javascript:void(0)';
      root.Appliance.parts(a, [str(n.subject && n.subject.label || n.title)]);
      a.addEventListener('click', function (e) { e.preventDefault(); if (root.Command && root.Command.openDossier) root.Command.openDossier('substation', id); });
      who.appendChild(el('span', 's2', str(n.reason)));
      var fb = r.appendChild(el('span', 'chips')).appendChild(btn('btn'));
      root.Appliance.parts(fb, ['Feed ', el('span', 'opn', '▸')]);
      fb.setAttribute('data-act', 'feed');
      fb.setAttribute('aria-label', 'Feed ' + str(n.subject && n.subject.label || id) + ', opens Ticket');
      fb.addEventListener('click', function () { Power.feed({ substation: id }, Object.assign({}, opts, { player: m.player, as: { name: m.name, id: m.player }, onResult: after })); });
    });
    if (m.substation.id && !seen[m.substation.id]) {
      var r2 = b.appendChild(el('div', 'row wrap mine'));
      r2.setAttribute('data-substation', m.substation.id);
      var w2 = r2.appendChild(el('span', 'who'));
      root.Appliance.parts(w2.appendChild(el('span', 't')), [str(m.substation.name || m.substation.id) + SEP, { id: m.substation.id }]);
      root.Appliance.parts(w2.appendChild(el('span', 's2')), [String(m.substation.connections || 0) + ' connections' + SEP + 'share ', PW(m.shared_kw)]);
    }
  }

  // ── r24 5I · the kit flow (V1 frame 6; I1:1, 1z) ────────────────────────
  // viz_flow's 24 h amounts drawn as V1's flow bands, on one scale up to its
  // one post, where Vesk's choices are drawn larger and the post says so. Power
  // is a readout under it (numbers first), never a band. A value viz_flow does
  // not have is left out (no record), never drawn as 0. Below ~1,080 px of
  // room (200%: WCAG 1.4.10 Reflow) the stages re-lay out one per row.
  function PK() { return root.PixelKit || null; }
  function cur(u) { return el('span', 'cur', u); }
  function put(n, p) { return root.Appliance ? root.Appliance.parts(n, p) : n; }
  function g0(v) { return v == null ? null : num(v); }
  function ua(v) { return v == null || num(v) == null ? null : num(v) / 1e6; }
  function signed(n) { return (n > 0 ? '+' : n < 0 ? '−' : '') + grp(Math.abs(n)); }
  /* An amount and its unit for the Flow: α on its ladder (50mα, 17.01Kα), anything else grouped with its word. */
  function qty(n, unit) { if (unit === 'α') { var p = aParts(n); return [p[0], cur(p[1])]; } return [grp(n) + ' ', cur(unit)]; }
  function sqty(n) { var p = aParts(Math.abs(n)); return [(n > 0 ? '+' : n < 0 ? '−' : '') + p[0], cur(p[1])]; }
  function scopeArg() { var S = root.StructsScope; return S && S.get ? S.get() : 'armada'; }
  function scopeWord() { var S = root.StructsScope; return S && S.word ? S.word() : 'Armada'; }
  function winWord(k) { return str(k).replace(/^(\d+)([hd])$/, '$1' + NB + '$2'); }
  /* viz_flow → the amounts the flow draws, in ore and α (null = no record). */
  function flowOf(v) {
    var st = (v && v.stages) || {};
    var by = st.to_refine_by_group_g || {};
    var rates = (v && v.rates_per_h) || {};
    return {
      window: str(v && v.window) || sec.win, now: num(v && v.now_ms),
      mined: g0(st.mined_g), taken: g0(st.taken_g), landings: g0(st.landings), lost: g0(st.lost_g), oreIn: g0(st.ore_in_g),
      refinedOre: g0(st.refined_ore_g), received: ua(st.received_in_ualpha), refined: ua(st.refined_ualpha), toRefine: g0(st.to_refine_g), raiders: g0(by.raider), productive: g0(by.productive),
      swept: ua(st.swept_ualpha), held: ua(st.on_holders_ualpha), kept: ua(st.kept_ualpha), infused: ua(st.infused_ualpha),
      paid: ua(st.paid_out_ualpha), oreNet: g0(st.ore_net_g), alphaNet: ua(st.alpha_net_ualpha),
      rate: { mined: g0(rates.mined_g), refined: ua(rates.refined_ualpha), swept: ua(rates.swept_ualpha) },
      gaps: (v && v.gaps) || [],
    };
  }
  /* The smallest 1·2·5 step that fits `max` into `px` chart pixels. */
  function niceScale(max, px) {
    var steps = [1, 2, 5];
    for (var e = 1; e < 1e9; e *= 10) for (var i = 0; i < 3; i++) if (max / (steps[i] * e) <= px) return steps[i] * e;
    return 1e9;
  }
  function rateWord(r) { return r == null ? null : '~' + grp(r) + '/h'; }
  function hhmmOf(ms) { return ms ? hhmm(ms) : ''; }
  function crystal(kind) {
    var i = el('img', 'v-ico v-in');
    i.src = kind === 'ore' ? 'img/sui/icon/icon-alpha-ore.png' : 'img/sui/icon/icon-alpha-matter.png';
    i.width = 12; i.height = 12; i.alt = ''; i.setAttribute('aria-hidden', 'true');
    return i;
  }
  /* The flow's accessible name: every amount in words, in reading order. */
  function flowSays(F) {
    var w = ['Energy flow, ' + scopeWord().toLowerCase() + ', last ' + F.window + (F.now ? ' to ' + hhmm(F.now) : '') + '.'];
    if (F.oreIn != null) w.push('Mine and raid: ore in ' + grp(F.oreIn) + '. Mined ' + grp(F.mined || 0) + '. Taken in raids ' + grp(F.taken || 0) + (F.landings != null ? ' in ' + F.landings + ' landings' : '') + '.');
    if (F.refined != null) w.push('Refine: ' + grp(F.refined) + ' alpha.');
    if (F.toRefine != null) w.push(grp(F.toRefine) + ' ore waiting to refine.');
    if (F.lost != null) w.push(grp(F.lost) + ' ore lost to raids.');
    if (F.swept != null) w.push('Sweep: ' + grp(F.swept) + ' alpha' + (F.held != null ? ', ' + grp(F.held) + ' still on replicants' : '') + '.');
    if (F.kept != null || F.infused != null || F.paid != null) w.push('Kept ' + grp(F.kept || 0) + ', infused ' + grp(F.infused || 0) + ', paid out ' + grp(F.paid || 0) + '.');
    if (F.alphaNet != null) w.push('Alpha net ' + signed(F.alphaNet) + '.');
    return w.join(' ');
  }
  /* The wide flow: V1 frame 6's bands (the kit's worked example, frame 6). */
  function flowWide(F) {
    var K = PK();
    var scale = niceScale(Math.max(F.oreIn || 0, F.swept || 0, 1), 110);
    var px = function (q) { return q > 0 ? Math.max(1, Math.round(q / scale)) : 0; };
    var post = F.swept > 0 ? niceScale(F.swept, 80) : scale;
    var q = function (a) { return a > 0 ? Math.max(1, Math.round(a / post)) : 0; };
    var hm = px(F.mined), ht = px(F.taken), yM = 30, yT = yM + Math.max(hm, 8) + 24;
    var waitP = px(Math.max(0, (F.mined || 0) - (F.refined || 0))), yQ = yM + 24;
    var h = Math.max(150, yT + ht + 30, yM + q(F.kept) + q(F.infused) + q(F.paid) + 60);
    var c = K.chart(doc, { w: 540, h: h, label: flowSays(F) });
    c.el.setAttribute('data-chart', 'flow');
    var v = c.svg;
    var ORE = ['dither', 'v-fyl', 'v-fy'], ALPHA = 'v-fy', REP = ['dither', 'v-fyb', 'v-fy'], SPENT = 'v-fl';
    // sources: mined and taken, both to the Refine gate
    if (hm) { v.rect(80, yM, 3, hm, 'v-fyh'); K.drawBand(v, { x0: 83, x1: 150, y0: yM, y1: yM, w: hm, fill: ORE }); v.rect(150, yM, 3, hm, 'v-fh'); }
    if (ht) { v.rect(80, yT, 3, ht, 'v-fyh'); K.drawBand(v, { x0: 83, x1: 150, y0: yT, y1: yT, w: ht, fill: ORE }); v.rect(150, yT, 3, ht, 'v-fh'); }
    // refine: α out solid; the ore that waits crosses down to one queue
    if (px(F.refined)) { K.drawBand(v, { x0: 153, x1: 230, y0: yM, y1: yM, w: px(F.refined), fill: ALPHA }); v.rect(230, yM, 3, px(F.refined), 'v-fh'); }
    if (waitP) K.drawBand(v, { x0: 153, x1: 230, xs: 178, xe: 206, y0: yM + px(F.refined), y1: yQ, w: waitP, fill: ORE });
    if (ht) K.drawBand(v, { x0: 153, x1: 230, xs: 178, xe: 206, y0: yT, y1: yQ + waitP, w: ht, fill: ORE });
    if (waitP + ht) { v.rect(230, yQ, 3, waitP + ht, 'v-fh'); v.rect(233, yQ, 24, waitP + ht, K.FORECAST || ['hatch']); }
    // sweep: Vesk's share flat; what stays on the replicants crosses down
    if (px(F.swept)) {
      K.drawBand(v, { x0: 233, x1: 300, y0: yM, y1: yM, w: px(F.swept), fill: ALPHA });
      v.rect(300, yM, 3, px(F.swept), 'v-fh');
      K.drawBand(v, { x0: 303, x1: 392, y0: yM, y1: yM, w: px(F.swept), fill: ALPHA });
    }
    if (px(F.held)) K.drawBand(v, { x0: 233, x1: 300, xs: 255, xe: 279, y0: yM + px(F.swept), y1: yM + px(F.swept) + 6, w: px(F.held), fill: REP });
    // the break post: larger after it, and the post says by how much
    var yK = yM + q(F.kept), yI = yK + 34, yP = yI + Math.max(q(F.infused), 2) + 10;
    if (F.swept > 0) {
      K.drawPost(v, { x: 392, y: yM - 4, h: Math.max(16, q(F.swept) + 4) });
      v.rect(395, yM, 5, q(F.swept), 'v-fyl');
      v.rect(400, yM, 3, q(F.swept), 'v-fh');
      if (q(F.kept)) { K.drawBand(v, { x0: 403, x1: 460, y0: yM, y1: yM, w: q(F.kept), fill: ALPHA }); v.rect(460, yM, 3, q(F.kept), 'v-fyl'); }
      if (q(F.infused)) K.drawBand(v, { x0: 403, x1: 463, xs: 422, xe: 442, y0: yK, y1: yI, w: q(F.infused), fill: 'v-fyh' });
      if (q(F.paid)) { K.drawBand(v, { x0: 403, x1: 460, xs: 420, xe: 442, y0: yK + q(F.infused), y1: yP, w: q(F.paid), fill: SPENT }); v.rect(460, yP, 3, q(F.paid), 'v-fh'); }
    }
    // nothing red when nothing was lost: a leak draws only when it carries something
    K.drawLeak(v, { amount: F.lost || 0, x0: 83, x1: 150, y0: h - 12, y1: h - 12, w: px(F.lost) });
    // the verb spine and its amounts (DOM words, never inside the svg)
    var spine = function (verb, tail, x) { c.lab(put(el('span', 'v-sp'), [el('b', null, verb), tail ? ' ' + tail : '', ' ', put(el('span', 'v-dir'), '→')]), x, 0); };
    spine('Mine', '+ raid', 80); spine('Refine', '', 230); spine('Sweep', '', 300);
    var amt = function (kind, n, unit, rate, x, key) {
      var l = c.lab([crystal(kind), NB, put(el('span', 'v-rv sm'), qty(n, unit)), rate ? ' ' : '', rate ? el('span', 'hint', rate) : ''], x, 8.5);
      l.setAttribute('data-flow', key);
      return l;
    };
    if (F.oreIn != null) amt('ore', F.oreIn, 'ore', null, 80, 'ore-in');
    if (F.refined != null) amt('alpha', F.refined, 'α', rateWord(F.rate.refined), 230, 'refined');
    if (F.swept != null) amt('alpha', F.swept, 'α', rateWord(F.rate.swept), 300, 'swept');
    if (F.kept != null || F.infused != null || F.paid != null) {
      var sp3 = put(el('span', 'v-sp3'), [put(el('span', 'v-sp'), el('b', null, 'Keep')), el('span', 'v-sp', '·'), put(el('span', 'v-sp'), el('b', null, 'Infuse')), el('span', 'v-sp', '·'),
        put(el('span', 'v-sp'), el('b', null, 'Send out')), el('span', 'v-rv sm', F.kept == null ? '—' : grp(F.kept)), el('span', 'v-sp', '·'),
        put(el('span', 'v-rv sm'), F.infused == null ? ['—'] : qty(F.infused, 'α')), el('span', 'v-sp', '·'), put(el('span', 'v-rv sm'), F.paid == null ? ['—'] : qty(F.paid, 'α'))]);
      c.lab(sp3, 400, 0).setAttribute('data-flow', 'sinks');
    }
    if (F.mined != null) c.lab(['Mined · ', el('b', 'v-n', grp(F.mined)), ' ', cur('ore')].concat(F.rate.mined != null ? [el('br'), el('span', 'hint', rateWord(F.rate.mined))] : []), 76, yM + hm / 2, 'rm sm').setAttribute('data-flow', 'mined');
    if (F.taken != null) {
      var tk = ['Taken in raids', el('br'), el('b', 'v-n', grp(F.taken)), ' ', cur('ore')];
      if (F.landings) tk.push(el('br'), el('span', 'hint', F.landings + (F.landings === 1 ? ' landing' : ' landings')));
      c.lab(tk, 76, yT, 'r sm').setAttribute('data-flow', 'taken');
    }
    if (F.productive) c.lab([el('b', 'v-n', signed(F.productive)), ' ', cur('ore'), ' today', el('br'), el('span', 'hint', 'on Productive')], 156, yM + px(F.refined) + 3, 'sm').setAttribute('data-flow', 'productive');
    if (F.raiders) c.lab([el('b', 'v-n', grp(F.raiders)), ' ', cur('ore'), ' to refine', el('br'), el('span', 'hint', 'on raiders · raidable')], 260, yQ + waitP + ht + 8, 'sm').setAttribute('data-flow', 'raiders');
    if (F.held != null) c.lab(['On replicants · ', put(el('b', 'v-n'), qty(F.held, 'α'))], 268, yM + px(F.swept) + 12, 'sm').setAttribute('data-flow', 'held');
    if (F.swept > 0 && post !== scale) c.lab(['×' + Math.round(scale / post) + ' after the post', el('br'), '1 px = ' + post + ' ', cur('α'), ' (was ' + scale + ')'], 389, yM + q(F.swept) + 10, 'r xs hint');
    if (F.kept != null) c.lab(['Kept · ', put(el('b', 'v-n'), sqty(F.kept))], 469, yM + q(F.kept) / 2, 'm sm').setAttribute('data-flow', 'kept');
    if (F.infused != null) c.lab(['Infused · ', put(el('b', 'v-n'), qty(F.infused, 'α'))], 469, yI + q(F.infused) / 2, 'm sm').setAttribute('data-flow', 'infused');
    if (F.paid != null) c.lab(['Paid out · ', put(el('b', 'v-n'), qty(F.paid, 'α'))], 469, yP + q(F.paid) / 2, 'm sm').setAttribute('data-flow', 'paid');
    c.el.setAttribute('data-scale', String(scale));
    c.el.setAttribute('data-post', String(post));
    return K.brk(doc, c.el);
  }
  /* The flow at 200%: one stage per row, each its verb and amount, one bar on
   * the grid (aria-hidden), its words listed under the bar (I1:1z). */
  function flowStacked(F) {
    var K = PK();
    var list = el('div', 'col g12');
    list.setAttribute('role', 'list');
    list.setAttribute('aria-label', 'Energy flow, ' + scopeWord().toLowerCase() + ', last ' + F.window + ', one stage per row');
    list.setAttribute('data-chart', 'flow-rows');
    var oreScale = niceScale(Math.max(F.oreIn || 0, 1), 214), aScale = niceScale(Math.max(F.swept || F.refined || 0, 1), 160);
    function row(key, verb, amount, unit, rate, segs, scale, words) {
      var r = list.appendChild(el('div', 'col g4'));
      r.setAttribute('role', 'listitem');
      r.setAttribute('data-stage', key);
      put(r.appendChild(el('div', 'rowx g8')), [el('b', null, verb), ' ', amount == null ? K.noRecord(doc) : put(el('span', 'v-rv sm'), qty(amount, unit)), rate ? ' ' : '', rate ? el('span', 'hint', rate) : '']);
      var w = segs.reduce(function (t, x) { return t + (x.v > 0 ? Math.max(1, Math.round(x.v / scale)) : 0); }, 0);
      if (w > 0) {
        var c = K.chart(doc, { w: Math.max(w, 1), h: 6 });
        c.el.setAttribute('aria-hidden', 'true');
        var x = 0;
        segs.forEach(function (sg) { var ww = sg.v > 0 ? Math.max(1, Math.round(sg.v / scale)) : 0; if (ww) c.svg.rect(x, 0, ww, 6, sg.fill); x += ww; });
        r.appendChild(c.el);
      }
      var ul = r.appendChild(el('div', 'xs hint'));
      put(ul, words.filter(Boolean).reduce(function (a, p, i) { return a.concat(i ? [SEP] : [], p); }, []));
      return r;
    }
    var ORE = ['dither', 'v-fyl', 'v-fy'];
    row('mine', 'Mine + raid', F.oreIn, 'ore', null, [{ v: F.mined, fill: ORE }, { v: F.taken, fill: 'v-fyl' }], oreScale,
      [F.mined != null ? ['mined ', grp(F.mined), ' ', cur('ore')] : null, F.taken != null ? ['taken in raids ', grp(F.taken), ' ', cur('ore')] : null,
        F.landings ? [F.landings + ' landings'] : null, '1 px = ' + oreScale + ' ore']);
    row('refine', 'Refine', F.refined, 'α', rateWord(F.rate.refined), [{ v: F.refined, fill: 'v-fy' }, { v: F.raiders, fill: K.FORECAST || ['hatch'] }, { v: F.productive, fill: ORE }], oreScale,
      [F.raiders ? [grp(F.raiders), ' ', cur('ore'), ' to refine on raiders'] : null, F.productive ? [signed(F.productive), ' ', cur('ore'), ' today on Productive'] : null,
        F.lost != null ? ['lost to raids ', grp(F.lost)] : null]);
    var postRow = list.appendChild(el('div', 'xs hint'));
    postRow.setAttribute('role', 'separator');
    postRow.textContent = '×' + Math.round(oreScale / aScale) + ' after the post · 1 px = ' + aScale + ' α';
    row('sweep', 'Sweep', F.swept, 'α', rateWord(F.rate.swept), [{ v: F.swept, fill: 'v-fy' }, { v: F.held, fill: ['dither', 'v-fyb', 'v-fy'] }], aScale,
      [F.held != null ? ['on replicants '].concat(qty(F.held, 'α')) : null]);
    var sinks = (F.kept || 0) + (F.infused || 0) + (F.paid || 0);
    row('sinks', 'Keep · Infuse · Send out', F.kept == null && F.infused == null && F.paid == null ? null : sinks, 'α', null,
      [{ v: F.kept, fill: 'v-fy' }, { v: F.infused, fill: 'v-fyh' }, { v: F.paid, fill: 'v-fl' }], aScale,
      [F.kept != null ? ['kept '].concat(sqty(F.kept)) : null, F.infused != null ? ['infused '].concat(qty(F.infused, 'α')) : null, F.paid != null ? ['paid out '].concat(qty(F.paid, 'α')) : null]);
    return list;
  }
  // These are period measurements, not current wallet or ore balances.
  function flowMeasurements(F) {
    return [
      ['Ore', 'ore', [['mined', 'Mined', F.mined, F.rate.mined], ['taken', 'Taken in raids', F.taken], ['refined-ore', 'Consumed by refining', F.refinedOre], ['lost', 'Lost to raids', F.lost], ['ore-net', 'Net ore change', F.oreNet]]],
      ['Alpha', 'α', [['refined', 'Produced by refining', F.refined, F.rate.refined], ['received', 'Received from outside scope', F.received], ['swept', 'Swept to primary', F.swept, F.rate.swept], ['infused', 'Infused', F.infused], ['paid', 'Sent outside scope', F.paid], ['kept', 'Primary net change', F.kept], ['held', 'Other players’ net change', F.held], ['alpha-net', 'Scope net change', F.alphaNet]]]
    ];
  }
  function flowConsole(F) {
    var root = el('div', 'energy-flow-console'); root.setAttribute('data-chart', 'flow-console');
    root.appendChild(el('p', 'hint', 'Changes during the selected period. Transfers can appear in more than one row; current balances are in Alpha.'));
    var groups = flowMeasurements(F);
    var grid = root.appendChild(el('div', 'energy-flow-groups'));
    groups.forEach(function (g) {
      var section = grid.appendChild(el('section')); section.appendChild(el('h2', '', g[0]));
      var max = Math.max.apply(null, g[2].map(function (r) { return Math.abs(r[2] || 0); }).concat([1]));
      var table = section.appendChild(el('table', 'workspace-table'));
      var head = table.appendChild(el('thead')).appendChild(el('tr'));
      ['Measurement', 'Amount', 'Per hour'].forEach(function (label) { head.appendChild(el('th', '', label)).scope = 'col'; });
      var body = table.appendChild(el('tbody'));
      g[2].forEach(function (r) {
        var row = body.appendChild(el('tr')); row.setAttribute('data-flow', r[0]);
        var label = row.appendChild(el('th', '', r[1])); label.scope = 'row';
        var amount = row.appendChild(el('td', 'energy-flow-amount'));
        amount.appendChild(el('span', '', r[2] == null ? 'Not recorded' : (r[2] < 0 ? '−' : '') + grp(Math.abs(r[2])) + ' ' + g[1]));
        if (r[2] != null) {
          var track = amount.appendChild(el('span', 'energy-flow-track')); track.setAttribute('aria-hidden', 'true');
          var bar = track.appendChild(el('i', r[2] < 0 || r[0] === 'lost' ? 'loss' : '')); bar.style.width = (Math.abs(r[2]) / max * 100) + '%';
        }
        row.appendChild(el('td', 'hint', r[3] == null ? '—' : '~' + grp(r[3]) + ' ' + g[1] + '/h'));
      });
    });
    root.appendChild(el('p', 'hint', 'Bars compare magnitude within each unit. Negative amounts indicate a net decrease.'));
    if (F.gaps && F.gaps.length) root.appendChild(el('p', 'warn', F.gaps.length + ' source gaps in this period; these readings may be incomplete.'));
    return root;
  }
  /* Room for the wide flow? At 200% (.z2, or a window under its 1,080 px) it re-lays out. */
  function narrow(host) {
    if (host.closest && host.closest('.z2')) return true;
    var w = host.clientWidth || (doc.documentElement && doc.documentElement.clientWidth) || 0;
    return w > 0 && w < 1080;
  }
  /* The Flow card: head (scope word, ladder, Table), the bands, the readout row,
   * Power now and the foot (the two nets and the one Feed plan). */
  function kitFlowCard(host, m, opts) {
    var K = PK();
    var p = host.appendChild(el('section', 'pnl'));
    p.setAttribute('data-card', 'flow');
    if (!K) { p.appendChild(el('p', 'sm hint pnl-b', 'no record yet')); return p; }
    var body = el('div', 'pnl-b col g8');
    var hd = K.head(doc, { title: ['Flow' + SEP + scopeWord() + SEP + winWord(sec.win)], age: 'now', ladder: { on: sec.win, onPick: function (k) { sec.win = k; if (sec.host) draw(sec.host, m); } } });
    p.appendChild(hd);
    p.appendChild(body);
    var chartBox = body.appendChild(el('div', 'v-flowbox'));
    var rd = body.appendChild(K.readout(doc, { id: 'pw-rd-flow' }));
    var pwr = body.appendChild(el('div', 'rowx fw g12 v-pwr'));
    pwr.setAttribute('data-part', 'power-now');
    var foot = body.appendChild(el('div', 'rowx fw g12'));
    foot.setAttribute('data-part', 'flow-foot');
    if (doc.querySelector('.command-desktop')) { body.insertBefore(pwr, chartBox); body.insertBefore(foot, chartBox); }
    // Power now, numbers first (CANON: never a band joined to α).
    var pl = pwr.appendChild(el('span', 'rowx fw g12'));
    pl.setAttribute('role', 'list');
    pl.setAttribute('aria-label', 'Power now');
    var me = pl.appendChild(el('span', 'v-pr'));
    me.setAttribute('role', 'listitem');
    me.setAttribute('data-power', 'me');
    put(me, [m.name + ' ', put(el('b', 'v-n'), [wParts(m.cap_kw)[0], cur(wParts(m.cap_kw)[1])]), SEP, el('span', pct(m.used) >= 90 ? 'warn' : null, pct(m.used) + '% used'), SEP, put(el('b', 'v-n'), [wParts(m.free_kw)[0], cur(wParts(m.free_kw)[1])]), ' free']);
    var subId = m.substation && m.substation.id;
    Promise.all([
      invoke('viz_flow', { window: sec.win, scope: scopeArg() }).then(function (v) { return v; }, function () { return null; }),
      subId ? feedSizing(subId) : Promise.resolve(null),
    ]).then(function (r) {
      var v = r[0], z = r[1] && r[1].sizing;
      chartBox.textContent = '';
      if (!v) { chartBox.appendChild(K.noRecord(doc)); return; }
      var F = flowOf(v);
      Power.lastFlow = F;
      var desktop = !!doc.querySelector('.command-desktop');
      var shown = chartBox.appendChild(desktop ? flowConsole(F) : narrow(host) ? flowStacked(F) : flowWide(F));
      chartBox.setAttribute('data-layout', desktop ? 'console' : narrow(host) ? 'rows' : 'wide');
      // Table: the same amounts as rows (the head's Table button swaps them in).
      var tb = hd.querySelector('button.lb[aria-pressed]');
      if (tb) {
        var cell = function (n, u) { return n == null ? 'no record' : u === 'α' ? al(n) : grp(n) + ' ' + u; };
        var tbl = chartBox.appendChild(K.table(doc, { caption: 'Flow' + SEP + winWord(F.window), cols: desktop ? ['Measurement', 'Amount', 'Per hour'] : ['Stage', 'Amount'], rows: desktop ? flowMeasurements(F).reduce(function (all, group) { return all.concat(group[2].map(function (r) { return [r[1], cell(r[2], group[1]), r[3] == null ? '—' : '~' + grp(r[3]) + ' ' + group[1] + '/h']; })); }, []) : [
          ['Mined', cell(F.mined, 'ore')], ['Taken in raids', cell(F.taken, 'ore')], ['Lost to raids', cell(F.lost, 'ore')], ['Refined', cell(F.refined, 'α')],
          [desktop ? 'Net ore change' : 'To refine', cell(F.toRefine, 'ore')], ['Swept', cell(F.swept, 'α')], [desktop ? 'Other players’ net change' : 'On replicants', cell(F.held, 'α')], [desktop ? 'Primary net change' : 'Kept', cell(F.kept, 'α')],
          ['Infused', cell(F.infused, 'α')], ['Paid out', cell(F.paid, 'α')]] }));
        K.tableToggle(tb, shown, tbl);
      }
      // 200%: re-lay out when the room the flow has crosses the line.
      if (root.addEventListener && !sec.reflow) {
        sec.reflow = function () { var box = sec.host && sec.host.querySelector('[data-card="flow"] .v-flowbox'); if (box && box.getAttribute('data-layout') !== 'console' && Power.lastFlow && (box.getAttribute('data-layout') === 'rows') !== narrow(box)) draw(sec.host, Power.last); };
        root.addEventListener('resize', sec.reflow);
      }
      var vals = [winWord(F.window || sec.win) + (F.now ? ' to ' + hhmm(F.now) : '') + SEP + 'now'];
      if (F.taken && !desktop) {
        vals.push('Taken in raids', put(el('span'), [el('b', 'v-n', grp(F.taken)), ' ', cur('ore'), F.landings ? ' in ' + F.landings + (F.landings === 1 ? ' landing' : ' landings') : '']));
        if (F.raiders) vals.push(put(el('span'), [el('b', 'v-n', grp(F.raiders)), ' ', cur('ore'), ' to refine on raiders' + SEP + 'raidable']));
      }
      if (opts && opts.door) { var dr = el('a', 'door', 'Workforce ›'); dr.href = 'javascript:void(0)'; dr.addEventListener('click', function (e) { e.preventDefault(); opts.door('replicate'); }); vals.push(dr); }
      rd.set({ values: vals });
      // The dark substation's own readout, with no arrow (I1:1 note 3).
      if (z && z.dark && num(z.dark.count) > 0) {
        var dk = pl.appendChild(el('span', 'v-pr'));
        dk.setAttribute('role', 'listitem');
        dk.setAttribute('data-power', 'dark');
        put(dk, [str(z.substation.name || z.substation.id) + ' ', el('span', 'id', str(z.substation.id)), SEP, el('span', 'warn', num(z.dark.count) + ' dark' + SEP + 'needs +' + pw(num(z.dark.kw) || 0) + ' in')]);
      }
      // The foot: the two nets, the loss in words only, then the one Feed plan.
      var sum = foot.appendChild(el('span', 'v-sum'));
      var parts = [];
      if (F.oreNet != null) parts.push(['Ore net ', el('b', 'v-n', signed(F.oreNet))]);
      if (F.alphaNet != null) parts.push(['Alpha net ', put(el('b', 'v-n'), sqty(F.alphaNet))]);
      if (F.lost != null) parts.push([el('span', 'hint', grp(F.lost) + ' ore lost to raids')]);
      put(sum, parts.reduce(function (a, x, i) { return a.concat(i ? [SEP] : [], x); }, []));
      foot.appendChild(el('span', 'grow'));
      if (z && z.dark && num(z.dark.count) > 0) feedButton(foot, z, m, opts);
    });
    return p;
  }
  /* The one Feed plan (CANON): births from you; the dark leg only when someone
   * you hold can sign its source (else it waits dim under the Ticket's ▾). */
  function feedButton(host, z, m, opts) {
    var src = defaultSource(z);
    var fp = feedPlan(z, { births: true, dark: !!(src && !src.none_held), player: m.player });
    var b = host.appendChild(btn('btn pri wrap'));
    b.setAttribute('data-act', 'feed');
    b.setAttribute('data-plan', 'feed');
    fp.parts.forEach(function (ph, i) {
      var pl = b.appendChild(el('span', 'pl'));
      if (i === 0) { put(pl, [el('span', 'vb', 'Feed'), ' ']); put(pl.appendChild(el('span', 'ob')), ph.slice(0).map(function (x, j) { return j === 0 && typeof x === 'string' ? x.replace(/^Feed /, '') : x; })); }
      else put(pl.appendChild(el('span', 'ob')), ph);
    });
    b.lastChild.appendChild(doc.createTextNode(' '));
    b.lastChild.appendChild(el('span', 'opn', '▸'));
    b.setAttribute('aria-label', fp.words.replace(/ /g, ' ') + ', opens Ticket');
    b.addEventListener('click', function () {
      Power.feed({ substation: z.substation.id }, Object.assign({}, opts || {}, { births: true, key: 'open', player: m.player, as: { name: m.name, id: m.player }, onResult: function () { if (sec.host) render(sec.host, sec.tab); } }));
    });
    return b;
  }

  // ── r24 5I · the wall (V1 frame 5; I1:4, 4z, 4rtl) ──────────────────────
  // Per substation in scope: paired bars (in: usable + what the station keeps;
  // out: connections × share), the per-connection gauge (share against the
  // cap, the dark members' need as an amber tick) and the wall, one cell per
  // player in scope, five headroom steps. The svg marks flip in RTL (`.v-dir`);
  // the words are DOM and run in the page's own direction.
  /* The wall's cells, `per` connections to a cell in connection order: a cell is dark
   * when any connection in it is, its level the weakest headroom in it, and it marks
   * you when you are in it. */
  var WALL_MAX = 144;
  function wallBuckets(cells, per, me) {
    var out = [];
    for (var i = 0; i < cells.length; i += per) {
      var grp0 = cells.slice(i, i + per), lv = null;
      grp0.forEach(function (c0) { if (c0.level != null && (lv == null || c0.level < lv)) lv = c0.level; });
      out.push({ level: lv, dark: grp0.some(function (c0) { return !!c0.dark; }), me: grp0.some(function (c0) { return c0.id === me; }) });
    }
    return out;
  }
  function wallCard(host, m, opts, after) {
    var K = PK();
    var p = host.appendChild(el('section', 'pnl'));
    p.setAttribute('data-card', 'wall');
    if (!K) return p;
    p.appendChild(K.head(doc, { title: ['Power' + SEP + scopeWord()], age: 'now', ladder: false, table: false }));
    var body = p.appendChild(el('div', 'pnl-b col g8'));
    var subsBox = body.appendChild(el('div', 'v-subs'));
    subsBox.setAttribute('role', 'list');
    subsBox.setAttribute('aria-label', 'Substations');
    var rd = body.appendChild(K.readout(doc, { id: 'pw-rd-wall' }));
    Promise.all([
      invoke('viz_wall', { scope: scopeArg(), group_by: 'substation' }).then(function (v) { return v; }, function () { return null; }),
      m.substation && m.substation.id ? feedSizing(m.substation.id) : Promise.resolve(null),
    ]).then(function (r) {
      var W = r[0], z = r[1] && r[1].sizing;
      if (!W) { subsBox.appendChild(K.noRecord(doc)); return; }
      var names = {};
      if (m.substation && m.substation.id) names[m.substation.id] = m.substation.name;
      if (z && z.substation) names[z.substation.id] = z.substation.name;
      ((z && z.sources) || []).forEach(function (s0) { if (s0.kind === 'substation') names[s0.id] = s0.name; });
      var hd = p.querySelector('.pnl-h h2');
      var total = (W.cells || []).length;
      if (hd) hd.textContent = 'Power' + SEP + scopeWord() + SEP + grp(total) + (total === 1 ? ' connection' : ' connections') + ' in scope';
      var first = null;
      // One kW scale for every substation's bars, fitted to the room left of the gauge.
      var maxIn = (W.substations || []).reduce(function (a, S0) { var v0 = num(S0.capacity_mw); return v0 == null ? a : Math.max(a, v0 / 1e6); }, 0);
      var barUnit = maxIn > 0 ? Math.min(4, 164 / maxIn) : 4;
      (W.substations || []).forEach(function (S) {
        var cells = (W.cells || []).filter(function (c0) { return c0.substation === S.id; });
        var inKw = num(S.capacity_mw) == null ? null : num(S.capacity_mw) / 1e6;
        var usable = inKw == null ? null : Math.floor(inKw * 9) / 10;
        var conns = num(S.connections), share = num(S.share_mw) == null ? null : num(S.share_mw) / 1e6;
        var sz = z && z.substation && z.substation.id === S.id ? z : null;
        var cap = sz ? num(sz.substation.cap_kw) : null;
        var need = num(S.largest_need_mw) != null ? num(S.largest_need_mw) / 1e6 : (sz && sz.dark ? num(sz.dark.need_kw) : null);
        var row = subsBox.appendChild(el('div', 'v-srow' + (narrow(host) ? ' v-st' : '')));
        row.setAttribute('role', 'listitem');
        row.setAttribute('data-substation', S.id);
        var nm = row.appendChild(el('div', 'col g2'));
        // One name column for every substation, so the bars and the walls line up (V1 frame 5).
        if (!narrow(host)) { nm.style.width = (124 * 2) + 'px'; nm.style.flexShrink = '0'; }
        var ref = nm.appendChild(el('a', 'ref lbl'));
        ref.href = 'javascript:void(0)';
        put(ref, [names[S.id] && names[S.id] !== S.id ? names[S.id] + SEP : '', el('span', 'id', S.id)]);
        ref.addEventListener('click', function (e) { e.preventDefault(); if (root.Command && root.Command.openDossier) root.Command.openDossier('substation', S.id); });
        var vit = nm.appendChild(el('div', 'vit'));
        var chip = function (parts, cls) { var x = vit.appendChild(el('span', cls || 'chip')); put(x, parts); return x; };
        if (inKw != null) chip([el('bdi', 'val', pw(inKw)), ' in']);
        if (usable != null) chip([el('bdi', 'val', pw(usable)), ' usable']);
        if (conns != null) chip([el('bdi', 'val', grp(conns)), ' connections']);
        if (share != null) chip(['share ', el('bdi', null, pw(share))], 'pill' + (S.dark > 0 ? ' warn' : ''));
        if (cap) chip(['cap ', el('bdi', 'val', pw(cap))]);
        if (S.dark > 0) chip([el('bdi', null, String(S.dark)), ' dark' + (sz && num(sz.dark.kw) > 0 ? SEP + 'needs +' + pw(num(sz.dark.kw)) + ' in' : '')], 'pill warn');
        // At fleet scale a cell holds several connections, so the wall stays 12 × 12 at most.
        var per = Math.max(1, Math.ceil(cells.length / WALL_MAX));
        if (per > 1) chip([el('bdi', 'val', grp(per)), ' per cell']);
        var rowsN = Math.max(1, Math.ceil(cells.length / per / 12));
        var c = K.chart(doc, { w: 344, h: Math.max(30, rowsN * 7 + 2), label: (names[S.id] || S.id) + ': ' + (inKw != null ? pwSaid(inKw) + ' in, ' : '') + (conns != null ? conns + ' connections, ' : '') + (share != null ? 'share ' + pwSaid(share) + ' each, ' : '') + S.dark + ' dark' + (per > 1 ? ', ' + per + ' connections per cell.' : '.') });
        c.el.setAttribute('data-chart', 'power-' + S.id);
        c.svg.el.setAttribute('class', c.svg.el.getAttribute('class') + ' v-dir');
        var v = c.svg;
        if (usable != null) K.drawBars(v, { x: 0, y: 6, h: 6, unit: barUnit, segs: [{ v: usable, fill: 'usable' }, { v: inKw - usable, fill: 'kept' }] });
        if (conns != null && share != null && usable != null) K.drawBars(v, { x: 0, y: 14, h: 6, unit: barUnit, segs: [{ v: Math.min(usable, conns * share), fill: 'share' }, { v: Math.max(0, usable - conns * share), fill: 'unused' }] });
        if (share != null) { var gMax = Math.max(3, Math.ceil(Math.max(share, cap || 0, need || 0))); K.drawGauge(v, { x: 174, y: 10, unit: 60 / gMax, max: gMax, share: share, cap: cap || share, need: need }); }
        var wallCells = wallBuckets(cells, per, m.player);
        if (!first) { var di = cells.findIndex(function (c0) { return c0.dark; }); if (di >= 0) { first = { cell: cells[di], sub: S, i: di }; wallCells[Math.floor(di / per)].cursor = true; } }
        K.drawWall(v, { x: 260, y: 1, cols: 12, cell: 6, gap: 1, cells: wallCells });
        row.appendChild(c.el);
        if (S.dark > 0) {
          var fb = row.appendChild(btn('btn'));
          put(fb, ['Feed ', el('span', 'opn', '▸')]);
          fb.setAttribute('data-act', 'feed');
          fb.setAttribute('aria-label', 'Feed ' + (names[S.id] || S.id) + ' ' + S.id + ', opens Ticket');
          fb.addEventListener('click', function () { Power.feed({ substation: S.id }, Object.assign({}, opts, { births: true, player: m.player, as: { name: m.name, id: m.player }, onResult: after })); });
        }
      });
      if (first) {
        var fc = first.cell;
        rd.set({ values: [put(el('span'), [str(fc.name || fc.id) + SEP, el('span', 'id', fc.id)]), el('span', 'warn', 'dark'),
          fc.draw_mw != null && fc.capacity_mw != null ? K.kv(doc, 'needs', wParts((num(fc.draw_mw) - num(fc.capacity_mw)) / 1e6)[0], wParts((num(fc.draw_mw) - num(fc.capacity_mw)) / 1e6)[1]) : null,
          fc.share_mw != null ? K.kv(doc, 'share', wParts(num(fc.share_mw) / 1e6)[0], wParts(num(fc.share_mw) / 1e6)[1]) : null,
          (names[first.sub.id] || first.sub.id) + SEP + 'connection ' + grp(first.i + 1) + ' of ' + grp((W.cells || []).filter(function (c0) { return c0.substation === first.sub.id; }).length)].filter(Boolean) });
      } else rd.set({ values: ['no dark connection in scope'] });
      body.appendChild(K.legendRamp(doc, 'headroom', { label: ' ', aria: 'Headroom', darkWord: 'dark · need above share' }));
    });
    return p;
  }

  // ── The openers (ticket.js routes plans here: Needs you, ⌘K, a line's inverse) ──
  function needArgs(plan) { return (plan && plan.args) || {}; }
  var OPEN = {
    infuse: function (plan, how, opts) {
      return withModel(function (m) {
        var a = needArgs(plan);
        var mm = /Infuse\s+([\d.,]+)\s*α\s*→\s*\+?([\d.,]+)\s*kW/.exec(str(plan.label));
        var amt = mm ? Number(mm[1].replace(/,/g, '')) : ((num(a.amount_ualpha) || 0) / 1e6 || num(a.alpha) || infuseSize(m).alpha);
        var k = mm ? Number(mm[2].replace(/,/g, '')) : amt * 0.96;
        var p = { alpha: amt, kw: k, args: Object.assign(infuseArgs(m, amt), a) };
        var spec = infuseSpec(m, p, { fields: plan.key === 'open', slot: opts && opts.slot });
        var X = T();
        if (!X) return null;
        if ((plan.key || 'cmd-enter') === 'open') return openTicket(spec, opts);
        return X.run(spec, how, Object.assign({}, opts, { slot: (opts && opts.slot) || hostOf(opts).slot }));
      });
    },
    rent: function (plan, how, opts) {
      return withModel(function (m) {
        var a = needArgs(plan);
        var pid = str(a.provider || a.provider_id || (plan.subject && plan.subject.kind === 'provider' ? plan.subject.id : ''));
        var o = m.offers.filter(function (x) { return x.id === pid; })[0] || m.offers[0];
        return openTicket(rentSpec(m, o, { kw: (num(a.watts) || 1000) / 1000, blocks: num(a.duration_blocks) || RENT_BLOCKS, slot: opts && opts.slot }), opts);
      });
    },
    sell: function (plan, how, opts) { return withModel(function (m) { return openTicket(sellSpec(m, { slot: opts && opts.slot }), opts); }); },
    withdraw_offer: function (plan, how, opts) {
      return withModel(function (m) {
        var X = T();
        if (!X) return null;
        return X.run(withdrawSpec(m, { slot: opts && opts.slot }), how === 'cmd-enter' ? 'click' : how, Object.assign({}, opts, { slot: (opts && opts.slot) || hostOf(opts).slot }));
      });
    },
    withdraw: function (plan, how, opts) { return OPEN.withdraw_offer(plan, how, opts); },   // the verb table's word
    feed: function (plan, how, opts) {
      var a = needArgs(plan);
      return Power.feed({ substation: a.substation_id || a.substation || (plan.subject && plan.subject.id) }, Object.assign({}, opts || {}, { how: how, key: plan.key }));
    },
  };

  /* Feed from anywhere: size it (the preview's sizing), then open the Ticket in
   * opts.host — or, for a ⌘↵ plan pressed in place (B10:1, the selected
   * Needs-you row), sign it there. */
  function feed(subject, opts) {
    opts = opts || {};
    var X = T();
    if (!X) return Promise.resolve(null);
    return feedSizing(subject).then(function (pv) {
      var z = pv && pv.sizing ? pv.sizing : fallbackSizing(subject, opts);
      var spec = feedSpec(z, { births: opts.births, forBirths: opts.forBirths, player: opts.player || (Power.last && Power.last.player), as: opts.as, slot: opts.slot, onResult: opts.onResult });
      if (opts.key === 'cmd-enter' && (opts.how === 'cmd-enter' || opts.how === 'click')) return X.run(spec, opts.how, Object.assign({}, opts, { slot: opts.slot || hostOf(opts).slot }));
      return openTicket(spec, opts);
    });
  }
  /* Without the app's sizing (an older build): the Needs-you row's own numbers. */
  function fallbackSizing(subject, opts) {
    var id = str(subject && (subject.substation || subject.id));
    var row = (Power.last && Power.last.needs || []).filter(function (n) { return n.plan && n.plan.act === 'feed' && str(n.plan.args && n.plan.args.substation_id) === id; })[0];
    var a = (row && row.plan.args) || {};
    return { substation: { id: id, name: id, connections: 0, share_kw: 0, cap_kw: null },
      dark: { count: 0, need_kw: (num(a.need_share_mw) || 0) / 1e6, kw: (num(a.add_mw) || 0) / 1e6 }, births: { waiting: 0 }, sources: [] };
  }

  var Power = root.Power = {
    read: readModel,
    model: model,
    appliance: appliance,
    spec: applianceSpec,
    ready: ready,
    render: render,
    unmount: function (host) { if (sec.host === host) sec.host = null; },
    infuse: function (m, opts) { return openTicket(infuseSpec(m, infusePlan(m), opts), opts); },
    rent: function (m, offer, opts) { return openTicket(rentSpec(m, offer, opts), opts); },
    sell: function (m, opts) { return openTicket(sellSpec(m, opts), opts); },
    withdraw: function (m, opts) { return openTicket(withdrawSpec(m, opts), opts); },
    feed: feed,
    feedPlan: feedPlan,
    feedFor: feedFor,
    feedSizing: feedSizing,
    sizingOf: sizingOf,
    feedSpec: feedSpec,
    infusePlan: infusePlan,
    isPowerLine: isPowerLine,
    flowOf: flowOf,                 // r24 5I: viz_flow → the flow's amounts
    feedButton: feedButton,         // r24 5I: the one Feed plan, as a button
    lastFlow: null,
    fmt: { kw: kw, kwW: kwW, alpha: alpha, pct: pct, pw: pw, al: al, PW: PW, AV: AV, PW2: PW2, AV2: AV2, wParts: wParts, aParts: aParts, pwSaid: pwSaid },
    last: null,
  };

  if (root.Appliance) root.Appliance.register('power', appliance);
  function registerOpeners() {
    var X = T();
    if (!X || !X.openers) return false;
    Object.keys(OPEN).forEach(function (k) { if (!X.openers[k]) X.openers[k] = OPEN[k]; });
    return true;
  }
  if (!registerOpeners() && doc) doc.addEventListener('DOMContentLoaded', registerOpeners, { once: true });
})(typeof window !== 'undefined' ? window : this);
