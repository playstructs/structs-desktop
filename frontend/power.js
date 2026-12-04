// Power — the Power appliance, the Power section and its Tickets (DESIGN §6
// Power, §5c Sell / Rent / Feed Tickets + Feed sizing, §8a substation
// arithmetic, §8b, §8c Power reading / Market; boards B8:1–5r, B10:3, B11:4).
//
//   Power.read()                 → Promise<model>   terminal_energy + Needs you +
//                                 the power lines of the feed (+ Orders, when live)
//   Power.model(energy, extra)   → model            pure: kW, %, free, offers …
//   Power.appliance              the Appliance kind 'power' (appliance.js)
//   Power.render(host, tab) · unmount(host) · tabs()   the section, hosted by
//                                 Command through window.CommandNative.power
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
      reactor: e.reactor ? { id: str(e.reactor.id), commission: num(e.reactor.commission) || 0.04 } : null,
      substation: { id: str(e.substation && e.substation.id), name: str(e.substation && (e.substation.name || e.substation.id)), connections: num(e.substation && e.substation.connections) || 0 },
      offers: offers,
      selling: sell ? { provider: str(sell.provider_id), substation: str(sell.substation_id), offered_kw: (num(sell.offered_mw) || 0) / 1e6,
        agreements: num(sell.agreements) || 0, access: sell.access || 'open', rate: num(sell.rate) || null } : null,
      rentals: (e.rentals || []).map(function (r) {
        return { provider: str(r.provider_id || r.providerId), name: str(r.provider_name || r.owner_name || r.provider_id || r.providerId),
          kw: (num(r.capacity) || 0) / 1e6, rate: num(r.rate) || null, ends_ms: num(r.ends_ms) || null, into: str(r.substation_name || r.substation_id || '') };
      }),
      keep: e.keep || { enabled: false, target_builds: 3 },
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
        box.appendChild(stepper({ label: 'Amount', value: function () { return alpha(amt.a) + ' α'; }, note: 'of your ' + alpha(m.wallet) + ' α',
          down: function () { amt.a = Math.max(0.1, Math.round((amt.a - 0.1) * 10) / 10); t.update(); },
          up: function () { amt.a = Math.round((amt.a + 0.1) * 10) / 10; t.update(); }, min: '0.1 α minimum' }));
      },
      preview: function (args) {
        return previewOr('infuse', args, function () {
          var k = kwOf(amt.a), cap = m.cap_kw + k;
          return { effect: [
            { label: 'Your capacity', value: [V(to(kw(m.cap_kw), kw(cap)), 'kW')] },
            { label: 'Your power used', value: [V(to(pct(m.used) + '%', pct(m.draw_kw / cap) + '%'))] },
            { label: 'You', value: [V(to(alpha(m.wallet), alpha(m.wallet - amt.a)), 'α')] },
          ], signs: [{ msg: 'infuse', count: 1 }] };
        }).then(function (pv) { pv.plan = infuseWords(amt.a, kwOf(amt.a)); return pv; });
      },
      result: function (res) { var k = kwOf(amt.a); return { words: ['Infused ', V(alpha(amt.a), 'α'), SEP, V('+' + kw(res.kw != null ? res.kw : k), 'kW')] }; },
      slot: opts.slot, onResult: opts.onResult,
    };
  }
  function infuseWords(a, k) { return ['Infuse ', V(alpha(a), 'α'), ' → ', V('+' + kw(k), 'kW')]; }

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
      return [['Rent ', V(kw(st.kw), 'kW')], [str(o && o.name)], [grp(st.blocks) + ' blocks'], [V(alpha(rentCost(st.kw, st.blocks, o ? o.rate : 0)), 'α')]];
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
        box.appendChild(stepper({ label: 'Amount', value: function () { return kw(st.kw) + ' kW'; },
          down: function () { st.kw = Math.max(1, st.kw - 1); t.update(); }, up: function () { st.kw += 1; t.update(); }, min: '1 kW minimum' }));
        box.appendChild(stepper({ label: 'Blocks', value: function () { return grp(st.blocks) + SEP + '~' + Math.round(st.blocks * SPB / 60) + ' min'; },
          down: function () { st.blocks = Math.max((st.offer && st.offer.min_blocks) || 100, st.blocks - 100); t.update(); },
          up: function () { st.blocks += 100; t.update(); }, min: grp((st.offer && st.offer.min_blocks) || 100) + ' minimum' }));
      },
      reads: [{ label: 'Cost', value: [kw(st.kw) + ' kW × ' + grp(st.blocks) + ' blocks × ' + (st.offer ? st.offer.rate : 0) + ' α/kW·block = ', V(alpha(rentCost(st.kw, st.blocks, st.offer ? st.offer.rate : 0)), 'α')] }],
      preview: function (args) {
        var self = this;
        self.reads = [{ label: 'Cost', value: [kw(st.kw) + ' kW × ' + grp(st.blocks) + ' blocks × ' + (st.offer ? st.offer.rate : 0) + ' α/kW·block = ', V(alpha(rentCost(st.kw, st.blocks, st.offer ? st.offer.rate : 0)), 'α')] }];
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
            { label: m.substation.name || 'Your substation', value: ['every share +', V(kw(lift), 'kW')] },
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
        return { words: ['Rented ', V(kw(st.kw), 'kW'), SEP + str(st.offer && st.offer.name) + SEP + grp(st.blocks) + ' blocks to ' + hhmm(ends) + SEP, V(alpha(rentCost(st.kw, st.blocks, st.offer ? st.offer.rate : 0)), 'α'),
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
    var plan = function () { return [['Sell ', V(kw(st.kw), 'kW')], [who()], [V(String(st.rate), 'α/kW·block')]]; };
    return {
      act: 'sell', key: 'enter', grid: false, title: 'Sell', as: m.player ? { name: m.name, id: m.player } : null,
      args: function () { return { player: m.player, watts: st.kw * 1000, rate: st.rate, duration_blocks: Math.round(st.days * DAY_BLOCKS), access: st.access }; },
      fields: function (box, t) {
        var g = box.appendChild(el('div', 'grid2'));
        g.appendChild(stepper({ label: 'Amount', value: function () { return kw(st.kw) + ' kW'; }, note: 'of your ' + kw(m.free_kw) + ' kW free',
          down: function () { st.kw = Math.max(SELL_MIN_KW, st.kw - 1); t.update(); }, up: function () { st.kw = Math.min(Math.max(SELL_MIN_KW, Math.floor(m.free_kw)), st.kw + 1); t.update(); },
          min: '1 kW minimum', focus: true }));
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
          eff.push({ label: 'Free', value: [V(to(kw(m.free_kw), kw(Math.max(0, m.free_kw - st.kw))), 'kW')] });
          eff.push({ label: 'Earns', value: [V(grp(st.kw * st.rate * DAY_BLOCKS), 'α'), ' a day while rented'] });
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
        return { words: ['Offering ', V(kw(st.kw), 'kW'), SEP + who() + SEP, V(String(st.rate), 'α/kW·block')],
          inverse: { label: 'Undo (Withdraw)', act: 'withdraw_offer', args: { player: m.player },
            result: function () { return { words: ['Withdrew offer', SEP, V(kw(st.kw), 'kW')] }; } } };
      },
      refusalSubject: function () { return 'Sell ' + kw(st.kw) + ' kW'; },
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
            { label: 'Free', value: [V(to(kw(m.free_kw), kw(m.free_kw + k)), 'kW')] }],
          signs: [{ msg: 'allocation delete', count: 1 }] };
        }).then(function (pv) { pv.plan = [['Withdraw offer ', V(kw(k), 'kW')]]; return pv; });
      },
      result: function () { return { words: ['Withdrew offer', SEP, V(kw(k), 'kW')] }; },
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
    var waiting = num(o.waiting != null ? o.waiting : (z.births && z.births.waiting)) || 0;
    var b = o.births ? feedFor(z, waiting) : { kw: 0, alpha: 0 };
    var darkKw = dark ? (src && src.kind === 'treasury' && src.kw ? num(src.kw) : num(dark.kw)) : 0;
    var total = darkKw + b.kw;
    var srcName = src ? str(src.kind === 'treasury' ? 'treasury' : src.name) : '';
    var parts, phrases;
    if (dark && b.alpha) phrases = [['Feed ' + name + ' ', V('+' + kwW(total), 'kW')], [V(kwW(darkKw), 'kW'), ' ' + srcName], [V(alpha(b.alpha), 'α'), ' from' + NB + 'you']];
    else if (dark) phrases = [['Feed ' + name + ' ', V('+' + kwW(darkKw), 'kW')], ['from ' + srcName]];
    else if (b.alpha) phrases = [['Feed ' + name + ' ', V('+' + kwW(b.kw), 'kW')], [V(alpha(b.alpha), 'α'), ' from' + NB + 'you']];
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
      substation: { id: str(sub.id), name: name, connections: conn, share_kw: (num(sub.share_mw) || 0) / 1e6, cap_kw: (num(sub.cap_mw) || 0) / 1e6 || 2.5 },
      dark: { count: num(d.count) || 0, need_kw: (num(d.need_mw) || 0) / 1e6, kw: (num(d.mw_in) || 0) / 1e6, named: [], replicants: 0 },
      births: b ? { waiting: num(b.waiting) || 0, room: num(b.room) || 0, min_share_kw: (num(b.min_share_mw) || 0) / 1e6,
        alpha: (num(b.alpha_ualpha) || 0) / 1e6, kw: (num(b.mw_bought) || 0) / 1e6, need_kw: (num(b.mw_in) || 0) / 1e6, next: b.next || null } : { waiting: 0 },
      sources: (pv.from_options || []).map(function (o) {
        var treasury = o.right === 'treasury' || o.label === 'treasury';
        var label = str(o.label || o.from);
        var g = root.Power && root.Power.last && root.Power.last.guild;
        return { id: str(o.from), name: treasury ? (g && g.name ? g.name + ' treasury' : 'Guild treasury') : label.split(' · ')[0], kind: treasury ? 'treasury' : 'substation',
          share_from_kw: (num(o.share_mw) || 0) / 1e6, share_to_kw: (num(o.share_after_mw) || 0) / 1e6, alpha: (num(o.alpha_ualpha) || 0) / 1e6, kw: num(o.kw) || 0, carries: o.carries !== false };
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
      title: ['Feed' + SEP + name + SEP, { id: s.id }],
      as: opts.as || null,
      args: function () { return plan().args; },
      same: function () { return !st.dark && !st.births; },
      fields: function (box, t) {
        var reads = box.appendChild(el('dl', 'eff'));
        reads.setAttribute('aria-label', 'Needed');
        if (hasDark) eff(reads, 'Dark', [name + SEP + num(z.dark.count) + ' of ' + num(s.connections) + ' dark' + SEP + 'need ', V(kw(z.dark.need_kw), 'kW'), SEP + 'share ', V(kw(s.share_kw), 'kW'), SEP + 'guild']);
        if (waiting) eff(reads, 'Your births', [waiting + ' waiting' + SEP + 'room' + NB + (num(z.births.room) || 0) + SEP + 'min share ', V(kw(z.births.min_share_kw), 'kW')]);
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
          return [V(kwW(p.dark_kw), 'kW'), NB + SEP + num(z.dark.count) + ' dark' + NB + SEP + 'from ' + str(src ? (src.kind === 'treasury' ? src.name : src.name) : '—') + NB + SEP, V(alpha(src && src.alpha || 0), 'α')];
        }, function () { return [(z.dark.named || []).length + (num(z.dark.replicants) || 0) ? num(z.dark.count) + ' back online' : '']; });
        if (waiting) line('births', st.births, function () {
          var b = feedFor(z, waiting);
          return [V(kw(b.kw), 'kW'), NB + SEP + 'your ' + waiting + ' births waiting' + NB + SEP, V(alpha(b.alpha), 'α'), ' from' + NB + 'you' + NB + SEP, el('span', 'nw', '~' + (Math.round(b.alpha / waiting * 10) / 10) + ' α a birth')];
        }, function () { return ['room ' + waiting]; });
        if (hasDark && (z.sources || []).length) {
          var ff = box.appendChild(el('div', 'fld'));
          var fl = 'pw-from-' + (++seq);
          ff.appendChild(el('label', null, 'Dark from')).id = fl;
          var pk = ff.appendChild(btn('pick'));
          pk.setAttribute('aria-haspopup', 'menu');
          var srcWords = function (x) {
            if (!x) return ['—'];
            if (x.kind === 'treasury') return [x.name + SEP + 'infuse ', V(alpha(x.alpha), 'α'), ' → ', V(kw(x.kw), 'kW')];
            return [x.name + SEP, { id: x.id }, SEP + 'share ', V(to(kw(x.share_from_kw), kw(x.share_to_kw)), 'kW')];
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
          var share0 = num(s.share_kw) || 0, cap = num(s.cap_kw) || 2.5;
          var add = p.kw * 0.9 / Math.max(1, num(s.connections) || 1);
          var share1 = Math.min(cap, share0 + add);
          var room = Math.max(0, Math.floor(((num(s.usable_kw) || 0) + p.kw * 0.9) / ((z.births && z.births.min_share_kw) || 1.8)) - (num(s.connections) || 0));
          var effs = [{ label: 'Effect', value: [name + ' share ', V(to(kw(share0), kw(share1)), 'kW'), share1 >= cap ? ' (cap)' : '', SEP + 'room' + NB + room] }];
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
        var w = ['Fed ' + name + SEP, el('span', 'id', s.id), ' ', V('+' + kwW(p.kw), 'kW')];
        if (p.dark_kw) w.push(SEP, V(kwW(p.dark_kw), 'kW'), ' from ' + str(p.source ? p.source.name : ''));
        if (p.alpha) w.push(SEP + 'infused ', V(alpha(p.alpha), 'α'), ' from you');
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
      return { parts: ['Rent ', V('1.0', 'kW'), SEP + o.name + SEP + RENT_BLOCKS + ' blocks' + SEP, V(alpha(c), 'α')],
        press: function () { var X = T(); if (X) X.run(rentSpec(m, o, { fields: false, slot: h.slot, onResult: after }), 'click', opts); } };
    });
    var sellAlt = { parts: ['Sell power'], opens: true, press: function () { openTicket(sellSpec(m, { slot: h.slot, onResult: after }), opts); } };
    var infuseAlt = { parts: infuseWords(ip.alpha, ip.kw), opens: true, press: function () { openTicket(infuseSpec(m, ip, { slot: h.slot, onResult: after }), opts); } };
    var plan;
    if (lead) {
      plan = { parts: [infuseWords(ip.alpha, ip.kw)], key: 'cmd-enter', name: null,
        press: function (how) { var X = T(); if (X) X.run(infuseSpec(m, ip, { fields: false, slot: h.slot, onResult: after }), how, opts); } };
    } else if (m.selling && m.selling.offered_kw > 0) {
      plan = { parts: ['Withdraw offer ', V(kw(m.selling.offered_kw), 'kW')], key: 'open', plain: true,
        press: function () { openTicket(withdrawSpec(m, { slot: h.slot, onResult: after }), opts); } };
    } else plan = { parts: ['Sell power'], key: 'open', plain: true, press: sellAlt.press };
    var alts = rents.slice();
    if (lead) alts.push(sellAlt); else alts.push(infuseAlt);
    var keep = orderRow(m, 'keep_powered');
    var keepOn = keep ? keep.on !== false && !keep.hold : !!m.keep.enabled;
    var keepState = keep ? (keep.hold ? 'holding' : (keep.state === 'blocked' ? 'blocked by ' + str(keep.blocked_by) : str(keep.state || 'running'))) : (m.keep.enabled ? 'running' : 'holding');
    var target = num(m.keep.target_builds) || 3;
    var setTarget = function (n) {
      var cfg = Object.assign({}, m.keep, { target_builds: n });
      invoke('mcp_config_set', { domain: 'loop', payload: { loop: 'keep_powered', config: cfg } }).then(function () { m.keep.target_builds = n; h.update(applianceSpec(m, h, ctx)); }, function () { return null; });
    };
    return {
      title: 'Power', key: 'power', me: m.player,
      big: { value: kw(m.draw_kw), hint: ['of ', V(kw(m.cap_kw), 'kW')], warn: warn },
      meter: { left: 'draw', right: pct(m.used) + '%', fill: Math.min(1, m.used), tick: 1, warn: warn,
        name: 'Draw ' + kw(m.draw_kw) + ' of ' + kw(m.cap_kw) + ' kilowatts, ' + pct(m.used) + ' percent' },
      chips: [{ parts: [V(kw(m.free_kw), 'kW'), ' free'], warn: warn }],
      plan: plan,
      alts: alts,
      more: [{ parts: ['Hold Keep me powered'], press: function () { holdOrder('keep_powered').then(after); } }],
      auto: { id: 'keep_powered', name: 'Keep me powered', on: keepOn, sub: ['Auto', keepState, 'set by ' + str(keep && keep.set_by && keep.set_by.actor || 'YOU')],
        toggle: function (on) { invoke('mcp_energy_keep', { enabled: on }).then(after, function () { return null; }); },
        knobs: [{ kind: 'stepper', key: 'target', label: 'Target', value: [V(target + ' builds')],
          down: { name: 'Keep me powered target down', press: function () { setTarget(Math.max(1, target - 1)); } },
          up: { name: 'Keep me powered target up', press: function () { setTarget(target + 1); } } }] },
      sections: [{ key: 'sources', label: 'Sources', render: function (box) { sources(box, m); } }],
      lines: m.lines.slice(0, 3),
      says: 'Power. Draw ' + kw(m.draw_kw) + ' of ' + kw(m.cap_kw) + ' kilowatts, ' + pct(m.used) + ' percent. ' + kw(m.free_kw) + ' kilowatts free.',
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
    row(REACTOR, 'Own', ['infused' + SEP + 'Reactor ', { id: m.reactor ? m.reactor.id : '—' }, SEP + '0 α'], [kw(m.own_kw), el('span', 'u', 'kW')]);
    // A substation with no name is drawn as its id ONCE, never `4-1 · 4-1`.
    if (m.shared_kw > 0 || m.substation.id) row(SUB, 'Shared', (m.substation.name ? [str(m.substation.name) + SEP] : []).concat([{ id: m.substation.id }, SEP + 'guild' + SEP + '0 α']), [kw(m.shared_kw), el('span', 'u', 'kW')]);
    m.rentals.forEach(function (r) {
      row(SUB, 'Rented', [r.name + SEP, { id: r.provider }, SEP, V(kw(r.kw), 'kW'), r.into ? ' into ' + r.into : '', r.ends_ms ? SEP + 'ends ' + hhmm(r.ends_ms) : ''], [kw(m.rented_kw), el('span', 'u', 'kW')]);
    });
  }

  // ── The section (§1.9 Power; B8:2, B8:4, B8:4w, B8:5, B8:5r) ─────────────
  var TABS = [{ key: 'flow', label: 'Flow' }, { key: 'substations', label: 'Substations' }, { key: 'market', label: 'Market' },
    { key: 'agreements', label: 'Agreements' }, { key: 'infusions', label: 'Infusions' }];
  var sec = { live: null, host: null, tab: 'flow', mode: null, feed: null };
  function ready() {
    if (sec.live != null) return Promise.resolve(sec.live);
    return invoke('terminal_energy', {}).then(function () { sec.live = true; return true; }, function () { sec.live = false; return false; });
  }
  function card(host, title, age, more) {
    var p = host.appendChild(el('section', 'pnl'));
    var hd = p.appendChild(el('div', 'pnl-h'));
    root.Appliance.parts(hd.appendChild(el('h2', 't')), title);
    hd.appendChild(el('span', 'xs hint age', age || 'now'));
    hd.appendChild(el('span', 'grow'));
    if (more !== false) { var b = hd.appendChild(btn('door more', '⋯')); b.setAttribute('aria-haspopup', 'menu'); b.setAttribute('aria-label', words(title) + ', more'); }
    return p;
  }
  function words(p) { return (Array.isArray(p) ? p : [p]).map(function (x) { return typeof x === 'string' ? x : (x && x.val != null ? x.val + (x.unit ? ' ' + x.unit : '') : (x && x.textContent) || ''); }).join(''); }
  function render(host, tab) {
    sec.host = host;
    sec.tab = TABS.some(function (t) { return t.key === tab; }) ? tab : 'flow';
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
    var opts = { host: tk, slot: res, onOpen: function () { body.classList.add('hidden'); }, onClose: function () { body.classList.remove('hidden'); } };
    sec.opts = opts; sec.after = after;
    if (sec.tab === 'flow') {
      var g3 = body.appendChild(el('div', 'grid3'));
      powerCard(g3, m);
      marketCard(g3, m, opts, after);
      ordersCard(g3, m);
      var g2 = body.appendChild(el('div', 'grid2'));
      flowCard(g2, m);
    } else if (sec.tab === 'market') {
      marketCard(body, m, opts, after);
      agreementsCard(body, m);
    } else if (sec.tab === 'agreements') {
      agreementsCard(body, m);
    } else if (sec.tab === 'substations') {
      substationsCard(body, m, opts, after);
    } else if (sec.tab === 'infusions') {
      infusionsCard(body, m, opts, after);
    }
  }
  function powerCard(host, m) {
    var warn = pct(m.used) >= 90;
    var p = card(host, 'Power');
    var b = p.appendChild(el('div', 'pnl-b'));
    var r = b.appendChild(el('div', 'rowx'));
    r.appendChild(el('span', 'big' + (warn ? ' warn' : ''), kw(m.draw_kw)));
    r.appendChild(doc.createTextNode(' '));
    root.Appliance.parts(r.appendChild(el('span', 'hint')), ['of ', V(kw(m.cap_kw), 'kW')]);
    var mt = b.appendChild(el('div', 'meter'));
    var lab = mt.appendChild(el('div', 'lab'));
    lab.appendChild(el('span', null, 'draw'));
    lab.appendChild(el('span', warn ? 'warn' : null, pct(m.used) + '%'));
    var bar = mt.appendChild(el('div', 'bar'));
    var i = bar.appendChild(el('i', warn ? 'w' : null)); i.style.width = Math.min(100, pct(m.used)) + '%';
    bar.appendChild(el('b')).style.left = '100%';
    root.Appliance.parts(b.appendChild(el('div', 'rowx')).appendChild(el('span', 'pill' + (warn ? ' warn' : ''))), [V(kw(m.free_kw), 'kW'), ' free']);
    var kv = b.appendChild(el('dl', 'kv'));
    kv.appendChild(el('dt', null, 'Capacity')); kv.appendChild(el('dd', null, kw(m.cap_kw) + ' kW'));
    if (m.alloc_out_kw != null) { kv.appendChild(el('dt', null, 'Allocated out')); kv.appendChild(el('dd', null, kwW(m.alloc_out_kw) + ' kW')); }
    if (m.selling && m.selling.offered_kw > 0) {
      kv.appendChild(el('dt', null, 'Offered'));
      root.Appliance.parts(kv.appendChild(el('dd')), [V(kw(m.selling.offered_kw), 'kW'), SEP + 'your power' + SEP + (m.selling.access === 'guild' && m.guild ? m.guild.name + ' only' : 'open market') + (m.selling.rate ? SEP : ''), m.selling.rate ? V(String(m.selling.rate), 'α/kW·block') : '']);
    }
  }
  function marketCard(host, m, opts, after) {
    var mode = sec.mode || (m.selling && m.selling.offered_kw > 0 ? 'sell' : 'rent');
    var title = mode === 'rent' ? ['Market' + SEP + '1.0' + NB + 'kW for ' + RENT_BLOCKS + NB + 'blocks' + SEP + '~' + Math.round(RENT_BLOCKS * SPB / 60) + NB + 'min'] : ['Market'];
    var p = card(host, title);
    p.setAttribute('data-card', 'market');
    var b = p.appendChild(el('div', 'pnl-b'));
    var seg = b.appendChild(el('div', 'rowx')).appendChild(el('div', 'seg sm'));
    seg.setAttribute('role', 'radiogroup');
    seg.setAttribute('aria-label', 'Market');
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
        [['your offer'], [V(kw(m.selling.offered_kw), 'kW')], m.selling.rate ? [V(String(m.selling.rate), 'α/kW·block')] : null,
          [m.selling.access === 'guild' && m.guild ? m.guild.name + ' only' : 'open market']].forEach(function (x) { if (x) root.Appliance.parts(s2.appendChild(el('span')), x); });
        root.Appliance.parts(mine.appendChild(el('span', 'chips')), [el('span', 'pill fill-you', 'You')]);
      } else {
        s2.appendChild(el('span', null, 'your offer'));
        s2.appendChild(el('span', null, 'none'));
        var sb = mine.appendChild(el('span', 'chips')).appendChild(btn('btn'));
        root.Appliance.parts(sb, ['Sell ', el('span', 'opn', '▸')]);
        sb.setAttribute('data-act', 'sell');
        sb.addEventListener('click', function () { openTicket(sellSpec(m, { slot: opts.slot, onResult: after }), opts); });
      }
    }
    m.offers.forEach(function (o, i) {
      var r = b.appendChild(el('div', 'row wrap'));
      r.setAttribute('data-offer', o.id);
      var who = r.appendChild(el('span', 'who'));
      var a = who.appendChild(el('a', 't ref'));
      a.href = 'javascript:void(0)';
      root.Appliance.parts(a, [o.name + SEP, { id: o.id }]);
      a.addEventListener('click', function (e) { e.preventDefault(); if (root.Command && root.Command.openDossier) root.Command.openDossier('provider', o.id); });
      var s2 = who.appendChild(el('span', 's2 segs'));
      root.Appliance.parts(s2.appendChild(el('span')), [V(String(o.rate), 'α/kW·block')]);
      if (o.guild) s2.appendChild(el('span', null, 'guild'));
      if (mode === 'rent') {
        root.Appliance.parts(s2.appendChild(el('span')), [V(alpha(rentCost(1, RENT_BLOCKS, o.rate)), 'α')]);
        var rb = r.appendChild(el('span', 'chips')).appendChild(btn('btn'));
        root.Appliance.parts(rb, ['Rent ', el('span', 'opn', '▸')]);
        rb.setAttribute('aria-label', 'Rent from ' + o.name + ' ' + o.id);
        rb.setAttribute('data-act', 'rent');
        rb.addEventListener('click', function () { openTicket(rentSpec(m, o, { slot: opts.slot, onResult: after }), opts); });
      }
    });
  }
  function ordersCard(host, m) {
    var p = card(host, 'Orders');
    var b = p.appendChild(el('div'));
    ['keep_powered', 'infuse'].forEach(function (id) {
      var o = orderRow(m, id);
      if (!o) return;
      var r = b.appendChild(el('div', 'row wrap'));
      var on = o.on !== false && !o.hold;
      var sw = r.appendChild(el('span', 'tog' + (on ? ' on' : '')));
      sw.setAttribute('role', 'switch'); sw.setAttribute('aria-checked', on ? 'true' : 'false'); sw.setAttribute('aria-label', str(o.name)); sw.tabIndex = 0;
      sw.appendChild(el('i'));
      var who = r.appendChild(el('span', 'who'));
      who.appendChild(el('a', 't', o.name)).href = 'javascript:void(0)';
      who.appendChild(el('span', 's2', [o.scope, o.last_act && o.last_act.words, 'set by ' + str(o.set_by && o.set_by.actor || 'YOU')].filter(Boolean).join(SEP)));
      var state = o.hold ? 'holding' : (o.state === 'blocked' ? 'blocked by ' + str(o.blocked_by) : str(o.state || 'running'));
      r.appendChild(el('span', 'chips')).appendChild(el('span', 'pill st' + (o.state === 'blocked' ? ' warn' : ''), state));
    });
    if (!b.childNodes.length) b.appendChild(el('p', 'sm hint pnl-b', 'none'));
  }
  /* The flow as a list of lists (sources → you); the band chart is B8:2's. */
  function flowCard(host, m) {
    var p = card(host, ['Flow' + SEP + 'sources' + NB + '→' + NB + 'you']);
    var b = p.appendChild(el('div', 'pnl-b'));
    var l = b.appendChild(el('div', 'col'));
    l.setAttribute('role', 'list');
    l.setAttribute('aria-label', 'Sources');
    sources(l, m);
    var you = b.appendChild(el('div', 'row mine'));
    you.setAttribute('role', 'listitem');
    var w = you.appendChild(el('span', 'who'));
    root.Appliance.parts(w.appendChild(el('span', 't')), ['You' + SEP, { id: m.player }]);
    root.Appliance.parts(w.appendChild(el('span', 's2')), [V(kw(m.cap_kw), 'kW'), ' capacity' + SEP + 'draw ' + kw(m.draw_kw)]);
  }
  function agreementsCard(host, m) {
    var p = card(host, 'Your agreements');
    var b = p.appendChild(el('div'));
    if (!m.rentals.length) { var r0 = b.appendChild(el('div', 'row wrap')); r0.appendChild(el('span', 'who')).appendChild(el('span', 's2', 'none')); return; }
    m.rentals.forEach(function (r) {
      var row = b.appendChild(el('div', 'row wrap'));
      var who = row.appendChild(el('span', 'who'));
      root.Appliance.parts(who.appendChild(el('span', 't')), [r.name + SEP, { id: r.provider }]);
      root.Appliance.parts(who.appendChild(el('span', 's2')), ['renting ', V(kw(r.kw), 'kW'), r.into ? ' into ' + r.into : '', r.rate ? SEP + r.rate + ' α/kW·block' : '', r.ends_ms ? SEP + 'ends ' + hhmm(r.ends_ms) : '']);
    });
  }
  function substationsCard(host, m, opts, after) {
    var p = card(host, 'Substations');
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
      root.Appliance.parts(w2.appendChild(el('span', 's2')), [String(m.substation.connections || 0) + ' connections' + SEP + 'share ', V(kw(m.shared_kw), 'kW')]);
    }
  }
  function infusionsCard(host, m, opts, after) {
    var p = card(host, 'Infusions');
    var b = p.appendChild(el('div'));
    var r = b.appendChild(el('div', 'row wrap'));
    var who = r.appendChild(el('span', 'who'));
    root.Appliance.parts(who.appendChild(el('span', 't')), ['Reactor ', { id: m.reactor ? m.reactor.id : '—' }]);
    root.Appliance.parts(who.appendChild(el('span', 's2')), ['infused' + SEP, V(kw(m.own_kw), 'kW')]);
    var ip = infusePlan(m);
    var ib = r.appendChild(el('span', 'chips')).appendChild(btn('btn wrap'));
    root.Appliance.parts(ib.appendChild(el('span', 'pl')), infuseWords(ip.alpha, ip.kw).concat([' ', el('span', 'opn', '▸')]));
    ib.setAttribute('data-act', 'infuse');
    ib.addEventListener('click', function () { openTicket(infuseSpec(m, ip, { slot: opts.slot, onResult: after }), opts); });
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
    return { substation: { id: id, name: id, connections: 0, share_kw: 0, cap_kw: 2.5 },
      dark: { count: 0, need_kw: (num(a.need_share_mw) || 0) / 1e6, kw: (num(a.add_mw) || 0) / 1e6 }, births: { waiting: 0 }, sources: [] };
  }

  var Power = root.Power = {
    read: readModel,
    model: model,
    appliance: appliance,
    spec: applianceSpec,
    ready: ready,
    tabs: function () { return TABS.slice(); },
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
    fmt: { kw: kw, kwW: kwW, alpha: alpha, pct: pct },
    last: null,
  };

  if (root.Appliance) root.Appliance.register('power', appliance);
  root.CommandNative = root.CommandNative || {};
  root.CommandNative.power = { ready: ready, tabs: Power.tabs, render: render, unmount: Power.unmount };
  function registerOpeners() {
    var X = T();
    if (!X || !X.openers) return false;
    Object.keys(OPEN).forEach(function (k) { if (!X.openers[k]) X.openers[k] = OPEN[k]; });
    return true;
  }
  if (!registerOpeners() && doc) doc.addEventListener('DOMContentLoaded', registerOpeners, { once: true });
})(typeof window !== 'undefined' ? window : this);
