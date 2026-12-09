// Cluster — the guild's shared hashing (DESIGN §2 "Shared PoW", §6 Cluster, §8
// Cluster fixtures, §8b "Contributing to the Cluster signs nothing"; boards B9:1–5,
// B14:1b; P4-G). Two surfaces over one model:
//
//   · the Cluster appliance (the HUD chip CLUSTER opens it), drawn by appliance.js
//     (P4-P's template): `IN SYNC · Orbital Hydro cluster · 14 pherals`, big
//     `2.1 MH/s to the cluster`, the machine meter (own neutral, cluster teal, the
//     tick at the cap), Contribute to in place (a .seg: it signs nothing), ⋯ (Hold
//     Cluster work · ── · ▲ Switch to me), AUTO `Cluster work · Cap 17% ▾`, the
//     bounty row `owed 42 α · since 06:10` + `Send 42 α · Quell, Ilse, Pike ▸`
//     (send.js, three To rows), the last 3 lines. Stance me: `Limit · stance ·
//     Orbital Hydro · me` and the plan `Rejoin Orbital Hydro cluster · 2 grants ▸`.
//   · the Cluster section in Command (B9:3; window.CommandNative.cluster): tabs
//     Overview · Proofs · Signing · Pherals · Proxies · Bounty.
//
// ── API ────────────────────────────────────────────────────────────────────
//   Cluster.read()              → Promise<model> (below)
//   Cluster.spec(model, ctx)    → the appliance spec (appliance.js); registered as
//                                 Appliance.register('cluster', …)
//   Cluster.render(host, tab, {command}) · Cluster.unmount(host)   the section
//   Cluster.chip(model)         → {label:'Cluster', value:'in sync'|'me'} (HUD, strip)
//   Cluster.contribute(to)      to = {kind:'guild'} | {kind:'player', id, name}: in
//                                 place, signs nothing → {words, undo}
//   Cluster.setCap(pct)         the AUTO knob (local) → {words, undo}
//   Cluster.switchToMe(host, opts) · Cluster.rejoin(host, opts)   their Tickets
//                                 (ticket.js Ticket.chain; Switch to me is ▲)
//   Cluster.sendBounty(host, opts)  the Send Ticket with the owed To rows
//   Cluster.state               the last model and section state (tests read it)
//
// ── The model (composed from crew_links · crew_ledger · crew_work_config ·
//    mcp_work · mcp_roster; the fields below that those lack are read from
//    `crew_links.cluster` and `crew_work_config.config.cap_pct` when present —
//    asked of Rust, P4G_REPORT) ──────────────────────────────────────────────
//   {stance:'in_sync'|'me', cluster:{id, name}, to:{kind:'guild'|'player', id, name},
//    pherals:n, machine_mhs, own_mhs, cluster_mhs, cap_pct, caps:[…],
//    work:{state, blocked_by?, on, set_by:{actor}}, sign:{state, on, set_by:{actor}, waiting},
//    rights:{hash_right:{guild, name}|null, proxy:{player, name}|null}  (what Switch to me revokes),
//    rejoin?:{hash_right, proxy}  (stance me: what Rejoin grants back),
//    bounty:{owed, since_ms, to:[{player, name, alpha, role}]},
//    proofs:[{planet, kind, for:{player, name}|null, started_ms, finished_ms?, mhs?, state}],
//    pherals_for_you:[{player, name, mhs, hashing}], proxies:[{player, name, dir:'mine'|'theirs'}],
//    friends:[{player, name}], lines:[FeedLine], read_at_ms}
//   Without them the appliance draws what the crew commands carry: stance,
//   pherals, whom you contribute to, rights, the bounty owed.
// Writes (existing crew commands; Switch to me / Rejoin are signed grants and
// revokes, so they are Tickets; everything else applies in place):
//   contribute  crew_help_guild({openMyWork:false}) · crew_help_player({playerId, openMyWork:false})
//   cap         crew_work_set({config: {…, cap_pct}}) (local; refused while the config keeps no cap)
//   hold/resume mcp_orders_hold({scope:{ids:['cluster_work']}}) · mcp_orders_resume({ids})
//   switch_to_me crew_close_guild({guildId}) + crew_revoke({helperPlayerId}) + crew_work_set(enabled false)
//   rejoin      crew_open_guild({guildId, rank}) + crew_grant({helperPlayerId}) + crew_help_guild
//   revoke      crew_revoke({helperPlayerId}) (a proxy row's ▲ Revoke)
//
// SECURITY. Names are other players' words: everything is built with
// textContent / setAttribute; nothing read reaches innerHTML.
(function () {
  'use strict';
  if (window.Cluster) return;

  var doc = document;
  var NB = ' ';
  var SEP = NB + '· ';
  var CAPS = [10, 17, 25, 50, 100];   // Follow-up: 100 is the app's default (crew_work cap_pct), so the knob can return to it
  var TABS = [['overview', 'Overview'], ['proofs', 'Proofs'], ['signing', 'Signing'], ['pherals', 'Pherals'], ['proxies', 'Proxies'], ['bounty', 'Bounty']];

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
  function mh(v) { var x = num(v); return x == null ? '—' : (Math.round(x * 10) / 10).toString(); }
  function fmtA(n) { var x = num(n); return x == null ? str(n) : x.toLocaleString('en-US', { maximumFractionDigits: 6 }); }
  function cur(u) { return el('span', 'cur', u); }
  function idSpan(id) { return el('span', 'id', str(id)); }
  /* A player as `name · id`, or the id alone when there is no name (never `1-271 · 1-271`). */
  function hasName(name, id) { return !!str(name) && str(name) !== str(id); }
  function named(name, id) { return hasName(name, id) ? [str(name) + SEP, idSpan(id)] : [idSpan(id)]; }
  function namedWords(name, id) { return hasName(name, id) ? str(name) + ' ' + str(id) : str(id); }
  function aval(n) { return put(el('span', 'val'), [fmtA(n) + ' ', cur('α')]); }
  function now() { try { if (window.StructsClock && window.StructsClock.now) return Number(window.StructsClock.now()); } catch (e) { /* wall */ } return Date.now(); }
  function hhmm(ms) { if (!ms) return '—'; var d = new Date(Number(ms)); return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); }
  function age(ms) {
    var s = Math.max(0, Math.round((Date.now() - (ms || Date.now())) / 1000));
    if (s < 5) return 'now';
    if (s < 60) return s + ' s';
    return Math.round(s / 60) + ' min';
  }
  function invoke(cmd, args) {
    var T = window.__TAURI__;
    if (!T || !T.core || typeof T.core.invoke !== 'function') return Promise.reject('no bridge');
    try { return Promise.resolve(T.core.invoke(cmd, args || {})); } catch (e) { return Promise.reject(e); }
  }
  function read0(cmd, args) { return invoke(cmd, args).then(function (v) { return v; }, function () { return null; }); }
  function Tk() { return window.Ticket || null; }
  function errWords(e) { return str((e && e.message) || e).replace(/^Error:\s*/, ''); }
  function nav(kind, id) { var C = window.Command; if (C && C.openDossier) C.openDossier(kind, id); else invoke('mcp_dossier_window', { kind: kind, id: id }).catch(function () { return null; }); }
  function ref(label, kind, id) {
    var a = el('a', 'ref', label);
    a.href = 'javascript:void(0)';
    a.addEventListener('click', function (e) { e.preventDefault(); nav(kind, id); });
    return a;
  }
  function stateWords(o) {
    if (!o) return '';
    if (o.state === 'blocked') return 'blocked by ' + str(o.blocked_by || 'power');
    return str(o.state || 'running');
  }

  var C = { model: null, host: null, tab: 'overview', opts: null, busy: false };

  // ── The model ───────────────────────────────────────────────────────────
  function norm(d) {
    d = d || {};
    var m = {
      stance: d.stance === 'me' ? 'me' : 'in_sync',
      cluster: d.cluster || { id: '', name: '' },
      to: d.to || { kind: 'guild', id: (d.cluster || {}).id, name: (d.cluster || {}).name },
      pherals: num(d.pherals) || 0,
      machine_mhs: num(d.machine_mhs), own_mhs: num(d.own_mhs), cluster_mhs: num(d.cluster_mhs),
      cap_pct: num(d.cap_pct), caps: Array.isArray(d.caps) && d.caps.length ? d.caps : CAPS,
      work: d.work || null, sign: d.sign || null,
      rights: d.rights || {},
      rejoin: d.rejoin || null,
      bounty: d.bounty || null,
      ledger_available: d.ledger_available !== false,
      credits: d.credits || [],
      unconfirmed: d.unconfirmed || [],
      proofs: Array.isArray(d.proofs) ? d.proofs : [],
      pherals_for_you: Array.isArray(d.pherals_for_you) ? d.pherals_for_you : [],
      proxies: Array.isArray(d.proxies) ? d.proxies : [],
      friends: Array.isArray(d.friends) ? d.friends : [],
      lines: Array.isArray(d.lines) ? d.lines : [],
      me: d.me || null,
      block: num(d.block),
      read_at_ms: num(d.read_at_ms) || Date.now(),
      composed: !!d.composed,
    };
    if (m.stance === 'me') m.cluster_mhs = 0;
    return m;
  }
  /* The model, composed from the app's crew commands. `crew_links.cluster` and
   * `crew_work_config.config.cap_pct` are read when present (asked of Rust,
   * P4G_REPORT): the machine split, the cap, the proofs, the pherals hashing for
   * you, the Orders' states, the last lines. Without them the appliance draws
   * what the crew commands carry: stance, pherals, whom you contribute to,
   * rights, the bounty owed. */
  function read() {
    return Promise.all([read0('crew_links'), read0('crew_ledger', {}), read0('mcp_work'), read0('mcp_roster'), read0('crew_work_config')]).then(function (r) {
      var L = r[0] || {}, led = r[1] || {}, work = r[2] || {}, ro = r[3] || {}, wc = (r[4] && r[4].config) || {};
      var X = L.cluster || {};
      var links = L.links || [];
      var names = {};
      (ro.rows || []).forEach(function (x) { if (x && x.player_id) names[x.player_id] = window.StructsRef.playerName(x) || x.player_id; });
      // A linked player's name, else the roster's; null when neither has one (drawn as the id alone).
      var nameOf = function (id, n) { return hasName(n, id) ? str(n) : (hasName(names[id], id) ? str(names[id]) : null); };
      var meRow = window.StructsRef.primary(ro.rows);
      var g = links.filter(function (l) { return l.kind === 'guild'; })[0];
      var friend = links.filter(function (l) { return l.kind === 'player' && l.working; })[0];
      var gid = str(L.guild_id || (g && g.subject));
      var gname = g && g.name && g.name !== 'My guild' ? str(g.name) : (X.cluster && X.cluster.name) || gid;
      var owed = {};
      (led.credits || []).forEach(function (c) {
        var o = c.settled_at ? 0 : Math.max(0, (num(c.amount_base) || 0) - (num(c.paid_base) || 0));
        if (!o) return;
        var k = str(c.helper_player);
        owed[k] = owed[k] || { player: k, name: names[k] || k, alpha: 0, since_ms: c.ts_ms };
        owed[k].alpha += o / 1e6;
        owed[k].since_ms = Math.min(owed[k].since_ms || c.ts_ms, c.ts_ms);
      });
      // A pheral's name and role, from the links and the cluster's own rows.
      (X.pherals_for_you || []).concat(X.friends || []).forEach(function (p) { if (p && p.player && p.name && owed[p.player] && owed[p.player].name === p.player) owed[p.player].name = str(p.name); });
      links.forEach(function (l) { if (l.kind === 'player' && owed[l.subject]) { if (owed[l.subject].name === l.subject && l.name) owed[l.subject].name = str(l.name); owed[l.subject].role = l.they_can_help_me === 'granted' ? 'proxy' : 'pheral'; } });
      Object.keys(owed).forEach(function (k) { if (!owed[k].role) owed[k].role = 'pheral'; });
      var to = Object.keys(owed).map(function (k) { return owed[k]; }).sort(function (a, b) { return b.alpha - a.alpha; });
      var sum = to.reduce(function (t, x) { return t + x.alpha; }, 0);
      var machine = ((work.pow_stats || []).reduce(function (t, p) { return t + (num(p.est_hashrate_hps) || 0); }, 0)) / 1e6;
      var proxy = links.filter(function (l) { return l.kind === 'player' && l.they_can_help_me === 'granted'; })[0];
      var m = norm({
        composed: !L.cluster,
        stance: L.helping ? 'in_sync' : 'me',
        cluster: { id: gid, name: gname },
        to: friend ? { kind: 'player', id: friend.subject, name: nameOf(friend.subject, friend.name) } : { kind: 'guild', id: gid, name: gname },
        pherals: X.pherals != null ? X.pherals : (L.pherals || []).length,
        machine_mhs: X.machine_mhs != null ? X.machine_mhs : (machine || null),
        own_mhs: X.own_mhs, cluster_mhs: X.cluster_mhs,
        cap_pct: wc.cap_pct, caps: X.caps,
        work: X.work, sign: X.sign,
        rights: { hash_right: g && g.open_to_guild ? { guild: gid, name: gname, rank: g.open_to_guild } : null, proxy: proxy ? { player: proxy.subject, name: nameOf(proxy.subject, proxy.name) } : null },
        rejoin: X.rejoin,
        credits: Array.isArray(led.credits) ? led.credits : [],
        unconfirmed: Array.isArray(led.unconfirmed) ? led.unconfirmed : [],
        ledger_available: !!r[1] && Array.isArray(r[1].credits),
        bounty: sum > 0 ? { owed: sum, since_ms: to.reduce(function (t, x) { return Math.min(t, x.since_ms || t); }, Infinity), to: to } : null,
        proofs: X.proofs, pherals_for_you: X.pherals_for_you,
        proxies: links.filter(function (l) { return l.kind === 'player' && (l.they_can_help_me === 'granted' || l.i_can_help_them === 'granted'); }).map(function (l) {
          return { player: l.subject, name: nameOf(l.subject, l.name), dir: l.they_can_help_me === 'granted' ? 'mine' : 'theirs' };
        }),
        friends: (X.friends || links.filter(function (l) { return l.kind === 'player'; }).map(function (l) { return { player: l.subject, name: l.name }; }))
          .map(function (p) { return { player: str(p.player), name: nameOf(str(p.player), p.name) }; }),
        lines: X.lines, block: X.block,
        me: meRow ? { name: str(meRow.name || meRow.player_id), id: str(meRow.player_id) } : null,
      });
      C.model = m;
      var T = Tk();
      if (m.block && T && T.clock && T.clock.block() < m.block) T.clock.set(m.block);
      return m;
    });
  }

  // ── The words (one text per thing, every surface) ───────────────────────
  function clusterWord(m) { return str(m.cluster.name) + ' cluster'; }
  /* What Rejoin grants back: the model's `rejoin` (stance me), else today's rights. */
  function regrants(m) { return m.rejoin || m.rights || {}; }
  function grants(m) {
    var g = regrants(m);
    return (g.hash_right || m.stance === 'me' ? 1 : 0) + (g.proxy ? 1 : 0);
  }
  function rejoinPlan(m) { return 'Rejoin ' + clusterWord(m) + SEP + grants(m) + ' grants'; }
  function bountyNames(b) { return (b.to || []).map(function (x) { return str(x.name || x.player); }).join(', '); }
  function bountyPlan(b) { return ['Send ', aval(b.owed), SEP + bountyNames(b)]; }
  function capWords(m) { return 'Cap ' + (m.cap_pct != null ? m.cap_pct : '—') + '%'; }
  function toWord(m) { return m.to && m.to.kind === 'player' ? ' to ' + str(m.to.name || m.to.id) : ' to the cluster'; }
  function says(m) {
    var w = ['Cluster.'];
    if (m.stance === 'me') w.push('Stance me. 0 megahashes per second to the cluster; own work ' + mh(m.machine_mhs) + '. Limited by stance: ' + str(m.cluster.name) + ', me.');
    else w.push('In sync with ' + clusterWord(m) + ', ' + m.pherals + ' pherals. ' + mh(m.cluster_mhs) + ' megahashes per second' + toWord(m) + '; own work ' + mh(m.own_mhs) + ' of ' + mh(m.machine_mhs) + '.');
    if (m.work) w.push('Cluster work, ' + stateWords(m.work).replace(/^./, function (c) { return c.toUpperCase(); }) + ', cap ' + m.cap_pct + ' percent.');
    if (m.bounty && m.bounty.owed) w.push(fmtA(m.bounty.owed) + ' alpha owed.');
    return w.join(' ');
  }

  // ── Writes ──────────────────────────────────────────────────────────────
  function contribute(to) {
    var m = C.model || norm({});
    var prev = m.to;
    var call = to.kind === 'player'
      ? invoke('crew_help_player', { playerId: str(to.id), openMyWork: false })
      : invoke('crew_help_guild', { openMyWork: false });
    return call.then(function () {
      m.to = to.kind === 'player' ? { kind: 'player', id: str(to.id), name: hasName(to.name, to.id) ? str(to.name) : null } : { kind: 'guild', id: m.cluster.id, name: m.cluster.name };
      var words = to.kind === 'player'
        ? ['Contributing to '].concat(named(to.name, to.id), [SEP, put(el('span', 'val'), [mh(m.cluster_mhs) + ' ', cur('MH/s')])])
        : ['Contributing to ' + clusterWord(m) + SEP, put(el('span', 'val'), [mh(m.cluster_mhs) + ' ', cur('MH/s')])];
      return { act: 'contribute', words: words, about: 'Contributing to ' + str(to.kind === 'player' ? to.name || to.id : clusterWord(m)),
        undo: function () { return contribute(prev).then(function (r) { return { words: r.words, redo: function () { return contribute(to); } }; }); } };
    });
  }
  /* The cap is Cluster work's knob (local, signs nothing): crew_work_set with
   * `cap_pct`; a build whose config keeps no cap says so. */
  function setCap(pct) {
    var m = C.model || norm({});
    var was = m.cap_pct;
    return invoke('crew_work_config').then(function (c) {
      var cfg = Object.assign({}, (c && c.config) || {}, { cap_pct: pct });
      return invoke('crew_work_set', { config: cfg });
    }).then(function (r) {
      var got = num(r && r.config && r.config.cap_pct);
      if (got == null) throw 'this build keeps no cap';
      m.cap_pct = got;
      var upTo = m.machine_mhs != null ? Math.round(m.machine_mhs * m.cap_pct / 10) / 10 : null;
      var words = ['Cluster work cap ' + was + '%' + NB + '→' + NB + m.cap_pct + '%'];
      if (upTo != null) words.push(SEP, 'up to ', put(el('span', 'val'), [mh(upTo) + ' ', cur('MH/s')]), ', now ' + mh(m.cluster_mhs));
      return { act: 'cap', words: words, about: 'Cluster work cap ' + was + ' to ' + m.cap_pct + ' percent',
        undo: function () { return setCap(was).then(function (x) { return { words: x.words, redo: function () { return setCap(pct); } }; }); } };
    });
  }
  function holdWork(on) {
    var call = on ? invoke('mcp_orders_resume', { ids: ['cluster_work'] }) : invoke('mcp_orders_hold', { scope: { ids: ['cluster_work'] } });
    return call.then(function () {
      if (window.Orders && window.Orders.refresh) window.Orders.refresh().catch(function () { return null; });
      return { act: on ? 'resume' : 'hold', words: [on ? 'Resumed Order Cluster work' : 'Held Order Cluster work' + SEP + 'until you resume'],
        undo: function () { return holdWork(!on); } };
    });
  }
  function resumeSign() {
    return invoke('mcp_orders_resume', { ids: ['cluster_sign'] }).then(function () {
      if (window.Orders && window.Orders.refresh) window.Orders.refresh().catch(function () { return null; });
      var w = (C.model && C.model.sign && C.model.sign.waiting) || 0;
      return { act: 'resume', words: ['Resumed Order Cluster sign' + (w ? SEP + w + ' waiting' : '')],
        undo: function () { return invoke('mcp_orders_hold', { scope: { ids: ['cluster_sign'] } }).then(function () { return { words: ['Held Order Cluster sign' + SEP + 'until you resume'] }; }); } };
    });
  }

  /* The composed signers (ticket.js signs these here, not through mcp_ticket_sign:
   * the app's crew commands are the writes; P4-G marked hook in signAct). */
  function signSwitch(a) {
    var steps = [];
    if (a.guild) steps.push(function () { return invoke('crew_close_guild', { guildId: a.guild }); });
    if (a.proxy) steps.push(function () { return invoke('crew_revoke', { helperPlayerId: a.proxy }); });
    var last = null;
    return steps.reduce(function (p, f) { return p.then(f).then(function (r) { last = r; return r; }); }, Promise.resolve()).then(function () {
      // Stance me: this machine stops taking cluster work (local).
      return invoke('crew_work_config').then(function (c) {
        var cfg = Object.assign({}, (c && c.config) || {}, { enabled: false });
        return invoke('crew_work_set', { config: cfg });
      }, function () { return null; });
    }).then(function () {
      var r = (last && typeof last === 'object') ? Object.assign({}, last) : {};
      r.revoked = steps.length;
      return r;
    });
  }
  function signRejoin(a) {
    var steps = [];
    // crew_open_guild: the model's rank, else omitted = every rank (Rust defaults to u64::MAX).
    if (a.guild) steps.push(function () { var x = { guildId: a.guild }; if (a.rank != null) x.rank = a.rank; return invoke('crew_open_guild', x); });
    if (a.proxy) steps.push(function () { return invoke('crew_grant', { helperPlayerId: a.proxy }); });
    var last = null;
    return steps.reduce(function (p, f) { return p.then(f).then(function (r) { last = r; return r; }); }, Promise.resolve()).then(function () {
      return invoke('crew_help_guild', { guildId: a.guild, openMyWork: false });
    }).then(function () {
      var r = (last && typeof last === 'object') ? Object.assign({}, last) : {};
      r.granted = steps.length;
      return r;
    });
  }
  signSwitch.compose = true;
  signRejoin.compose = true;
  signSwitch.total = function (a) { return (a.guild ? 1 : 0) + (a.proxy ? 1 : 0); };
  signRejoin.total = signSwitch.total;
  (function register() {
    var T = Tk();
    if (!T || !T.signers) return;
    if (!T.signers.switch_to_me) T.signers.switch_to_me = signSwitch;
    if (!T.signers.rejoin) T.signers.rejoin = signRejoin;
  })();

  function rightsArgs(m) {
    var r = m.rights || {};
    return { guild: r.hash_right ? str(r.hash_right.guild) : (m.stance === 'me' ? str(m.cluster.id) : ''),
      proxy: r.proxy ? str(r.proxy.player) : '', proxy_name: r.proxy && hasName(r.proxy.name, r.proxy.player) ? str(r.proxy.name) : '' };
  }
  function arrow(a, b, unit) { return put(el('span', 'val'), [str(a) + NB + '→' + NB + str(b)].concat(unit ? [' ', cur(unit)] : [])); }
  /* ▲ Switch to me (B9:4): what stops, old → new; press and hold, no Undo. */
  function switchToMe(host, opts) {
    opts = opts || {};
    var T = Tk();
    var m = C.model;
    if (!T || !T.chain || !m) return Promise.resolve(null);
    var a = rightsArgs(m);
    var signs = [];
    if (a.guild || a.proxy) signs.push({ msg: 'revoke', count: (a.guild ? 1 : 0) + (a.proxy ? 1 : 0) });
    return T.chain(host, {
      act: 'switch_to_me', key: 'open', dz: true, title: 'Switch to me', as: m.me,   // Follow-up: ▲ press and hold, drawn by Ticket.chain
      slot: opts.slot, onOpen: opts.onOpen, onClose: opts.onClose, onResult: opts.onResult,
      args: function () { return a; },
      preview: function () {
        var eff = [{ label: 'Contribution', value: [arrow(mh(m.cluster_mhs), 0, 'MH/s')] }];
        if (a.guild) eff.push({ label: 'Hash right', value: [str(m.rights.hash_right ? m.rights.hash_right.name : m.cluster.name) + NB + '→' + NB + 'revoked'] });
        eff.push({ label: 'Pherals for you', value: [arrow(m.pherals_for_you.length, 0)] });
        if (a.proxy) eff.push({ label: 'My proxy', value: named(a.proxy_name, a.proxy).concat([' → revoked']) });
        if (m.bounty && m.bounty.owed) eff.push({ label: 'Still owed', value: [aval(m.bounty.owed)] });
        return Promise.resolve({ effect: eff, signs: signs, plan: ['Switch to me'], total: (signs[0] || {}).count || 0 });
      },
      result: function (res) {
        var n = num(res && res.revoked) != null ? num(res.revoked) : signSwitch.total(a);
        m.stance = 'me'; m.cluster_mhs = 0;
        return { words: ['Switched to me' + SEP + n + ' right' + (n === 1 ? '' : 's') + ' revoked' + SEP + '0 pherals on your proofs'], about: 'Switched to me' };
      },
    }).then(function (t) {
      // Follow-up: the post-draw button swap is gone; focus the ▲ plan.
      var b = t && t.root && t.root.querySelector('[data-plan]');
      if (b) b.focus();
      return t;
    });
  }
  /* Rejoin (B9:4r → B9:5): the two grants back, ⌘↵ (no Undo returns a grant). */
  function rejoin(host, opts) {
    opts = opts || {};
    var T = Tk();
    var m = C.model;
    if (!T || !T.chain || !m) return Promise.resolve(null);
    var r = regrants(m);
    var a = { guild: str((r.hash_right && r.hash_right.guild) || m.cluster.id), proxy: str((r.proxy && r.proxy.player) || ''), rank: r.hash_right && num(r.hash_right.rank) != null ? num(r.hash_right.rank) : null };
    var proxyName = str((r.proxy && r.proxy.name) || a.proxy);
    var signs = [{ msg: 'grant hash right', count: 1 }];
    if (a.proxy) signs.push({ msg: 'grant proxy', count: 1 });
    return T.chain(host, {
      act: 'rejoin', key: 'cmd-enter', title: 'Rejoin', as: m.me,
      slot: opts.slot, onOpen: opts.onOpen, onClose: opts.onClose, onResult: opts.onResult,
      args: function () { return a; },
      preview: function () {
        var eff = [{ label: 'Hash right', value: [str(m.cluster.name) + NB + '→' + NB + 'granted'] }];
        if (a.proxy) eff.push({ label: 'My proxy', value: named(proxyName, a.proxy).concat([' → granted']) });
        return Promise.resolve({ effect: eff, signs: signs, plan: [[rejoinPlan(m)]], total: signs.length });
      },
      result: function () {
        m.stance = 'in_sync';
        var w = 'Rejoined ' + clusterWord(m) + SEP + 'hash right' + (a.proxy ? ', proxy ' + proxyName : '') + ' granted';
        return { words: [w], about: 'Rejoined ' + clusterWord(m),
          more: [{ parts: ['Switch to me'], dz: true, press: function () { if (opts.reopen) opts.reopen('switch'); } }] };
      },
    });
  }
  function sendBounty(host, opts) {
    opts = opts || {};
    var m = C.model;
    if (!window.Send || !m || m.ledger_available === false || m.unconfirmed.length || !m.bounty) return Promise.resolve(null);
    return window.Send.open(host, Object.assign({ to: m.bounty.to, multi: true }, opts));
  }

  // ── The appliance (appliance.js, P4-P's template) ───────────────────────
  function line(slot, res) {
    var T = Tk();
    if (!T || !slot) return null;
    return T.localLine(slot, res);
  }
  function refuse(slot, act, words) {
    var T = Tk();
    if (T && T.chainRefusal && slot) T.chainRefusal(slot, { act: act, words: words });
  }
  /* Contribute to, in place (B9:1, B9:2; r22): a .seg that signs nothing, and the
   * friend picker (out of the Tab order until A friend is checked). */
  function contributeField(m, slot, after) {
    var f = el('div', 'fld clu-to');
    var lid = 'clu-to-' + (++uidN);
    var lab = f.appendChild(el('label', null, 'Contribute to'));
    lab.id = lid;
    var rx = f.appendChild(el('div', 'rowx'));
    var g = rx.appendChild(el('div', 'seg sm'));
    g.setAttribute('role', 'radiogroup');
    g.setAttribute('aria-labelledby', lid);
    var friend = m.to && m.to.kind === 'player';
    var pick = btn('pick');
    var opts = [{ key: 'guild', label: clusterWord(m) }, { key: 'friend', label: 'A friend' }];
    opts.forEach(function (o) {
      var on = (o.key === 'friend') === friend;
      var b = g.appendChild(btn(on ? 'on' : null, o.label));
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', on ? 'true' : 'false');
      b.setAttribute('data-to', o.key);
      b.tabIndex = on ? 0 : -1;
      b.addEventListener('click', function () {
        if (o.key === 'friend') {
          setChecked(b);
          pick.classList.remove('na');
          pick.removeAttribute('aria-disabled');
          pick.tabIndex = 0;
          pick.focus();
          openFriends();
          return;
        }
        setChecked(b);
        disablePick();
        if (m.to && m.to.kind === 'guild') return;
        contribute({ kind: 'guild' }).then(function (r) { line(slot, r); if (after) after(); }, function (e) { refuse(slot, 'contribute', 'Contribute not set' + SEP + errWords(e)); });
      });
    });
    g.addEventListener('keydown', function (e) {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      e.preventDefault();
      var list = [].slice.call(g.querySelectorAll('[role=radio]'));
      var i = list.indexOf(e.target);
      var j = (i + (e.key === 'ArrowRight' ? 1 : -1) + list.length) % list.length;
      list[j].focus();
      list[j].click();
    });
    function setChecked(b) {
      [].slice.call(g.querySelectorAll('[role=radio]')).forEach(function (x) {
        var on = x === b;
        x.setAttribute('aria-checked', on ? 'true' : 'false');
        x.classList.toggle('on', on);
        x.tabIndex = on ? 0 : -1;
      });
    }
    function disablePick() {
      pick.classList.add('na');
      pick.setAttribute('aria-disabled', 'true');
      pick.tabIndex = -1;
      pick.textContent = 'Friend ▾';
      pick.setAttribute('aria-label', 'Friend');
    }
    pick.setAttribute('aria-haspopup', 'menu');
    pick.setAttribute('data-clu', 'friend');
    if (friend) {
      put(pick, named(m.to.name, m.to.id).concat([' ▾']));
      pick.setAttribute('aria-label', 'Friend, ' + namedWords(m.to.name, m.to.id));
    } else disablePick();
    var wrap = rx.appendChild(el('span', 'arm-pk'));
    wrap.appendChild(pick);
    function openFriends() {
      if (pick.getAttribute('aria-disabled') === 'true') return;
      var A = window.Appliance;
      var items = (m.friends || []).map(function (p) {
        return { parts: named(p.name, p.player), press: function () {
          contribute({ kind: 'player', id: p.player, name: p.name }).then(function (r) {
            pick.textContent = '';
            put(pick, named(p.name, p.player).concat([' ▾']));
            pick.setAttribute('aria-label', 'Friend, ' + namedWords(p.name, p.player));
            line(slot, r);
            if (after) after();
          }, function (e) { refuse(slot, 'contribute', 'Contribute not set' + SEP + errWords(e)); });
        } };
      });
      if (A && A.menu && items.length) A.menu(pick, items, 'Friend');
    }
    pick.addEventListener('click', openFriends);
    return f;
  }
  var uidN = 0;
  function capMenu(btnEl, m, slot, after) {
    var A = window.Appliance;
    if (!A || !A.menu) return;
    A.menu(btnEl, (m.caps || CAPS).map(function (c) {
      return { parts: [c + '%'], press: function () {
        if (c === m.cap_pct) return;
        setCap(c).then(function (r) { line(slot, r); if (after) after(); }, function (e) { refuse(slot, 'cap', 'Cluster work cap not set' + SEP + errWords(e)); });
      } };
    }), 'Cluster work cap');
  }
  function bountyRow(m, onSend) {
    var b = m.bounty;
    var r = el('div', 'row wrap');
    r.setAttribute('role', 'listitem');
    r.setAttribute('data-clu', 'bounty');
    var lead = r.appendChild(el('span', 'lead'));
    var img = lead.appendChild(el('img'));
    img.src = 'img/sui/icon/icon-alpha-matter.png';
    img.alt = '';
    var who = r.appendChild(el('span', 'who'));
    put(who.appendChild(el('span', 't')), ['owed ', aval(b.owed), SEP + 'since ' + hhmm(b.since_ms)]);
    if (m.unconfirmed.length) who.appendChild(el('span', 's2', m.unconfirmed.length + ' unconfirmed payments · review Bounty'));
    who.appendChild(el('span', 's2', m.stance === 'me' ? 'bounty · stays owed' : 'bounty'));
    var chips = r.appendChild(el('span', 'chips'));
    var s = chips.appendChild(btn('btn'));
    put(s, bountyPlan(b).concat([' ', el('span', 'opn', '▸')]));
    s.setAttribute('data-clu', 'send-bounty');
    s.disabled = m.unconfirmed.length > 0;
    if (s.disabled) s.title = 'Resolve unconfirmed payments before sending another bounty';
    s.addEventListener('click', function () { onSend(s); });
    return r;
  }
  function spec(m, ctx) {
    ctx = ctx || {};
    var h = ctx.handle || {};
    var slot = function () { return h.slot; };
    // A redraw keeps the result line's focus (§5c After a result: focus moves to it).
    var redraw = function () {
      var a = doc.activeElement;
      var p = ctx.refresh ? ctx.refresh() : (h.update ? h.update(spec(m, ctx)) : null);
      return Promise.resolve(p).then(function () { if (a && a !== doc.activeElement && a.isConnected && a.focus) a.focus(); });
    };
    var inSync = m.stance !== 'me';
    var pill = el('span', 'pill', inSync ? 'In sync' : 'me');
    var pre = [pill, ' ', { ref: clusterWord(m), kind: 'guild', id: m.cluster.id }];
    if (inSync) pre.push(SEP + m.pherals + ' pherals');
    var machine = m.machine_mhs || 0;
    var own = m.own_mhs != null ? m.own_mhs : machine;
    var cl = inSync ? (m.cluster_mhs || 0) : 0;
    var segs = machine > 0 ? (inSync ? [{ fill: own / machine, cls: 'n' }, { fill: cl / machine }] : [{ fill: 1, cls: 'n' }]) : [];
    var tick = inSync && m.cap_pct != null ? 1 - m.cap_pct / 100 : null;
    var openTk = function (fn, w) {
      return fn(h.ticketHost, {
        slot: slot,
        onOpen: function () { if (h.body) h.body.classList.add('hidden'); },
        onClose: function () { if (h.body) h.body.classList.remove('hidden'); },
        onResult: function () { if (h.body) h.body.classList.remove('hidden'); redraw(); },
        reopen: function (k) { if (k === 'switch') openTk(switchToMe); },
      });
    };
    var s = {
      title: 'Cluster',
      key: 'cluster',
      pre: pre,
      big: { value: mh(cl), hint: [cur('MH/s'), toWord(m)] },
      meter: { left: 'own ' + mh(inSync ? own : machine), right: [mh(machine) + ' ', cur('MH/s')], segments: segs, tick: tick,
        name: 'Machine ' + mh(machine) + ' megahashes per second: own work ' + mh(inSync ? own : machine) + (inSync ? ', cluster ' + mh(cl) + '; cap ' + m.cap_pct + ' percent' : '') },
      says: says(m),
      me: m.me ? [m.me.id] : undefined,
      lines: m.lines,
      doors: { command: window.Command && window.Command.go ? function () { window.Command.go('cluster'); } : null },
    };
    if (ctx.needs != null) s.doors.needs = ctx.needs;
    if (!inSync) {
      s.limit = { what: 'stance', where: { label: str(m.cluster.name), kind: 'guild', id: m.cluster.id }, state: ['me'], says: 'Limited by stance: ' + str(m.cluster.name) + ', me', plain: true };
      s.plan = { parts: [rejoinPlan(m)], key: 'open', plain: true, name: rejoinPlan(m).replace(/ · /g, ', ') + '. Opens Ticket.', press: function () { openTk(rejoin); } };
      s.more = [{ parts: ['Hold Cluster work'], press: function () { holdWork(false).then(function (r) { line(slot(), r); redraw(); }, function (e) { refuse(slot(), 'hold', 'Hold not done' + SEP + errWords(e)); }); } }];
    } else {
      s.plan = { state: [contributeField(m, h.slot, redraw)] };
      s.more = [
        { parts: [m.work && m.work.state === 'holding' ? 'Resume Cluster work' : 'Hold Cluster work'], press: function () {
          var on = m.work && m.work.state === 'holding';
          holdWork(on).then(function (r) { line(slot(), r); redraw(); }, function (e) { refuse(slot(), 'hold', 'Hold not done' + SEP + errWords(e)); });
        } },
        { sep: true },
        { parts: ['Switch to me'], dz: true, opens: true, press: function () { openTk(switchToMe); } },
      ];
    }
    if (m.work && inSync) {
      var on = m.work.on !== false && m.work.state !== 'holding';
      var setBy = (m.work.set_by && m.work.set_by.actor) || 'YOU';
      s.auto = {
        id: 'cluster_work', name: 'Cluster work', on: on,
        sub: ['Auto', stateWords(m.work), 'set by ' + setBy],
        toggle: function (want) { holdWork(want).then(function (r) { line(slot(), r); redraw(); }, function (e) { refuse(slot(), 'hold', 'Cluster work not changed' + SEP + errWords(e)); }); },
        knobs: m.cap_pct != null ? [{ kind: 'pick', parts: [capWords(m)], name: 'Cluster work cap, ' + m.cap_pct + ' percent', press: function (b) { capMenu(b, m, slot(), redraw); } }] : [],
      };
    }
    if (m.ledger_available === false) {
      s.sections = [{ key: 'bounty', label: 'Bounty', render: function (box) { ledgerUnavailable(box, function () { return read().then(function (fresh) { m = fresh; return redraw(); }); }); } }];
    } else if (m.bounty && m.bounty.owed > 0) {
      s.sections = [{ key: 'bounty', label: 'Bounty', render: function (box) { box.appendChild(bountyRow(m, function () { openTk(sendBounty); })); } }];
    }
    return s;
  }
  function registerAppliance() {
    var A = window.Appliance;
    if (!A || !A.register || (A.kinds && A.kinds.cluster)) return;
    A.register('cluster', {
      title: 'Cluster',
      read: function () { return read(); },
      spec: function (m, ctx) { return spec(m, ctx); },
      events: ['orders-changed', 'feed-line', 'crew-changed'],
      every: 15000,
    });
  }
  registerAppliance();
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', registerAppliance);

  // ── The section (B9:3) ──────────────────────────────────────────────────
  function card(title, opts) {
    opts = opts || {};
    var p = el('section', 'pnl' + (opts.cls ? ' ' + opts.cls : ''));
    p.setAttribute('data-card', opts.key || '');
    var hd = p.appendChild(el('div', 'pnl-h'));
    var h2 = put(hd.appendChild(el('h2', 't')), Array.isArray(title) ? title : [title]);
    p.setAttribute('aria-label', h2.textContent);
    hd.appendChild(el('span', 'xs hint', age(C.model && C.model.read_at_ms)));
    hd.appendChild(el('span', 'grow'));
    return p;
  }
  function desktop() { return !!doc.querySelector('.command-desktop'); }
  function proofsCard(m) {
    var p = card('Proofs', { key: 'proofs' });
    var filters, search, state, count;
    if (desktop()) {
      filters = p.appendChild(el('div', 'clu-filters'));
      var label = filters.appendChild(el('label', null, 'Find proofs'));
      search = label.appendChild(el('input'));
      search.type = 'search'; search.placeholder = 'Planet, player or task';
      label = filters.appendChild(el('label', null, 'State'));
      state = label.appendChild(el('select'));
      [['', 'All states'], ['running', 'Running'], ['waits_sign', 'Waiting for signing']].forEach(function (v) {
        var o = state.appendChild(el('option', null, v[1])); o.value = v[0];
      });
      m.proofs.forEach(function (x) {
        if (x.state && !Array.from(state.options).some(function (o) { return o.value === x.state; })) {
          var o = state.appendChild(el('option', null, x.state)); o.value = x.state;
        }
      });
      count = filters.appendChild(el('span', 'hint')); count.setAttribute('role', 'status');
    }
    var scroll = desktop() ? p.appendChild(el('div', 'clu-proof-scroll')) : p;
    if (desktop()) { scroll.tabIndex = 0; scroll.setAttribute('role', 'region'); scroll.setAttribute('aria-label', 'Proof queue'); }
    var t = scroll.appendChild(el('table', 'tbl'));
    t.setAttribute('aria-label', 'Observed proofs');
    var hr = t.appendChild(el('thead')).appendChild(el('tr'));
    ['Proof', 'For', 'Started', 'On it', 'State'].forEach(function (h) { hr.appendChild(el('th', null, h)); });
    var tb = t.appendChild(el('tbody'));
    m.proofs.forEach(function (x) {
      var tr = tb.appendChild(el('tr'));
      tr.setAttribute('data-proof', str(x.planet) + ':' + str(x.kind) + ':' + str(x.started_ms || 'own'));
      put(tr.appendChild(el('td')), [idSpan(x.planet), SEP + str(x.kind)]);
      var f = tr.appendChild(el('td'));
      if (x.for && x.for.player) f.appendChild(ref(str(x.for.name || x.for.player), 'player', x.for.player)); else f.textContent = 'own work';
      tr.appendChild(el('td', null, x.started_ms ? hhmm(x.started_ms) : '—'));
      var on = tr.appendChild(el('td'));
      if (x.state === 'running' && x.for && x.for.player) { on.className = 'you'; on.textContent = 'you ' + mh(x.mhs) + ' MH/s'; }
      else if (x.finished_ms) on.textContent = 'finished ' + hhmm(x.finished_ms);
      else on.textContent = 'your machine ' + mh(x.mhs);
      tr.appendChild(el('td', null, x.state === 'waits_sign' ? 'waits for Cluster sign' : str(x.state || 'running')));
    });
    if (desktop()) {
      var empty = p.appendChild(el('p', 'hint clu-empty'));
      function filter() {
        var query = search.value.trim().toLowerCase(), shown = 0;
        Array.from(tb.rows).forEach(function (row, i) {
          var x = m.proofs[i];
          var haystack = [x.planet, x.kind, x.for && x.for.player, x.for && x.for.name, row.textContent].join(' ').toLowerCase();
          row.hidden = !!((query && haystack.indexOf(query) < 0) || (state.value && x.state !== state.value));
          if (!row.hidden) shown++;
        });
        count.textContent = shown + ' of ' + m.proofs.length + ' observed proofs';
        empty.hidden = shown > 0;
        empty.textContent = m.proofs.length ? 'No proofs match these filters.' : 'No proofs were returned in this read.';
      }
      search.addEventListener('input', filter); state.addEventListener('change', filter); filter();
    }
    return p;
  }
  function signCard(m) {
    var w = m.proofs.filter(function (x) { return x.state === 'waits_sign'; });
    var p = card('Cluster sign' + SEP + w.length + ' waiting', { key: 'sign' });
    var list = p.appendChild(el('div'));
    var S = m.sign || { state: 'running' };
    var holding = S.state === 'holding' || S.on === false;
    var r = list.appendChild(el('div', 'row wrap' + (holding && w.length ? ' sel' : '')));
    r.setAttribute('data-order', 'cluster_sign');
    var sw = r.appendChild(el('span', 'tog' + (holding ? '' : ' on')));
    sw.setAttribute('role', 'switch');
    sw.setAttribute('aria-checked', holding ? 'false' : 'true');
    sw.setAttribute('aria-label', 'Cluster sign');
    sw.tabIndex = 0;
    sw.appendChild(el('i'));
    var who = r.appendChild(el('span', 'who'));
    var a = who.appendChild(el('a', 't', 'Cluster sign'));
    a.href = 'javascript:void(0)';
    a.addEventListener('click', function (e) { e.preventDefault(); nav('order', 'cluster_sign'); });
    who.appendChild(el('span', 's2', stateWords(S) + SEP + 'set by ' + str((S.set_by && S.set_by.actor) || 'YOU')));
    var act = function () { resumeSign().then(function (res) { line(C.res, res); return reload(); }, function (e) { refuse(C.res, 'resume', 'Resume not done' + SEP + errWords(e)); }); };
    sw.addEventListener('click', function () { if (holding) act(); });
    sw.addEventListener('keydown', function (e) { if ((e.key === ' ' || e.key === 'Enter') && holding) { e.preventDefault(); act(); } });
    if (holding && w.length) {
      // The act state recommends (B9:3): filled, ↵ applies it (a local write).
      var pg = r.appendChild(el('span', 'pg'));
      var b = pg.appendChild(btn('btn pri'));
      put(b, ['Resume Cluster sign' + SEP + w.length + ' waiting ', window.Ticket && window.Ticket.keycaps ? window.Ticket.keycaps('enter', { d: doc }) : el('kbd', 'kbd v-key', 'Enter')]);   // r24 K3
      b.setAttribute('data-clu', 'resume-sign');
      b.addEventListener('click', act);
    }
    w.forEach(function (x) {
      var q = list.appendChild(el('div', 'row'));
      var wh = q.appendChild(el('span', 'who'));
      put(wh.appendChild(el('span', 't')), [idSpan(x.planet), SEP + str(x.kind) + SEP + str((x.for && (x.for.name || x.for.player)) || 'own work') + SEP + hhmm(x.started_ms)]);
      wh.appendChild(el('span', 's2', 'finished ' + hhmm(x.finished_ms) + SEP + 'waits for Cluster sign'));
    });
    return p;
  }
  function pheralsCard(m) {
    var p = card('Pherals for you', { key: 'pherals' });
    var list = p.appendChild(el('div'));
    m.pherals_for_you.forEach(function (x) {
      var r = list.appendChild(el('div', 'row'));
      var who = r.appendChild(el('span', 'who'));
      var a = who.appendChild(el('a', 't'));
      a.href = 'javascript:void(0)';
      put(a, named(x.name, x.player));
      a.addEventListener('click', function (e) { e.preventDefault(); nav('player', x.player); });
      // Follow-up: the app keeps no pheral's MH/s, only when one last sent a proof; no rate, no figure.
      var rate = x.mhs == null || num(x.mhs) == null ? null : put(el('span', 'val'), [mh(x.mhs) + ' ', cur('MH/s')]);
      put(who.appendChild(el('span', 's2')), x.hashing
        ? (rate ? ['hashing for you' + SEP, rate] : ['hashing for you'])
        : (rate ? ['not hashing for you' + SEP, rate, ' idle'] : ['not hashing for you']));
    });
    return p;
  }
  function proxiesCard(m) {
    var p = card('Proxies', { key: 'proxies' });
    var list = p.appendChild(el('div'));
    m.proxies.forEach(function (x) {
      var mine = x.dir === 'mine';
      var r = list.appendChild(el('div', 'row'));
      r.setAttribute('data-proxy', str(x.player));
      var who = r.appendChild(el('span', 'who'));
      var a = who.appendChild(el('a', 't'));
      a.href = 'javascript:void(0)';
      put(a, named(x.name, x.player));
      a.addEventListener('click', function (e) { e.preventDefault(); nav('player', x.player); });
      who.appendChild(el('span', 's2', mine ? 'signs your completions' : 'you sign theirs'));
      var chips = r.appendChild(el('span', 'chips'));
      chips.appendChild(el('span', 'pill' + (mine ? ' you' : ''), mine ? 'My proxy' : 'Their proxy'));
      var wrap = chips.appendChild(el('span', 'arm-pk'));
      var more = wrap.appendChild(btn('door more', '⋯'));
      more.setAttribute('aria-haspopup', 'menu');
      more.setAttribute('aria-expanded', 'false');
      more.setAttribute('aria-label', namedWords(x.name, x.player) + ', more');
      more.addEventListener('click', function () {
        var A = window.Appliance;
        if (!A || !A.menu) return;
        var items = [
          { parts: ['Send'], opens: true, press: function () { openSection(function (host, o) { return window.Send ? window.Send.open(host, Object.assign({ to: [{ player: x.player, name: x.name }] }, o)) : null; }); } },
          { parts: ['Message'], press: function () { invoke('matrix_open', { subject: str(x.player), draft: null }).catch(function () { return null; }); } },
        ];
        if (mine) {
          items.push({ sep: true });
          items.push({ parts: ['Revoke'], dz: true, press: function () {
            invoke('crew_revoke', { helperPlayerId: str(x.player) }).then(function (res) {
              var T = Tk();
              if (T && T.chainLine) T.chainLine(C.res, Object.assign({ act: 'revoke' }, res && typeof res === 'object' ? res : {}), { words: ['Revoked '].concat(named(x.name, x.player), [' as your proxy']) });
              return reload();
            }, function (e) { refuse(C.res, 'revoke', 'Revoke ' + str(x.name || x.player) + ' not sent' + SEP + errWords(e)); });
          } });
        }
        A.menu(more, items, namedWords(x.name, x.player));
      });
    });
    return p;
  }
  function ledgerUnavailable(box, retry) {
    var note = box.appendChild(el('p', 'hint', 'Bounty ledger unavailable. Amount owed is unknown.'));
    note.setAttribute('role', 'status');
    var actions = box.appendChild(el('div', 'btns'));
    var button = actions.appendChild(btn('btn', 'Retry ledger'));
    button.setAttribute('data-clu', 'retry-ledger');
    button.addEventListener('click', function () {
      button.disabled = true;
      button.textContent = 'Reading ledger…';
      Promise.resolve().then(retry).finally(function () {
        button.disabled = false;
        button.textContent = 'Retry ledger';
      });
    });
  }
  function paymentRecords(box, m) {
    if (m.unconfirmed.length) {
      var pending = box.appendChild(el('div', 'clu-payments-pending'));
      pending.appendChild(el('h3', null, 'Unconfirmed payments'));
      pending.appendChild(el('p', null, 'These payments may already have been sent. Outstanding credits include amounts not yet confirmed paid. Refresh the ledger before taking further action.'));
      m.unconfirmed.forEach(function (x) {
        var item = pending.appendChild(el('details'));
        item.appendChild(el('summary', null, str(x.helper_player) + SEP + paymentAmount(x.amount_base, x.denom)));
        paymentDetails(item, x, true);
      });
      var actions = pending.appendChild(el('div', 'btns'));
      var refresh = actions.appendChild(btn('btn', 'Refresh ledger'));
      refresh.addEventListener('click', function () { refresh.disabled = true; reload().finally(function () { refresh.disabled = false; }); });
    }
    if (C.tab !== 'bounty' || !m.credits.length) return;
    box.appendChild(el('h3', null, 'Work credits'));
    box.appendChild(el('p', 'hint', 'Recorded work and confirmed payments. Expand a credit for its room, object and transaction references.'));
    var filters = box.appendChild(el('div', 'clu-filters'));
    var label = filters.appendChild(el('label', null, 'Find credits'));
    var search = label.appendChild(el('input')); search.type = 'search'; search.placeholder = 'Player, object, room or transaction';
    label = filters.appendChild(el('label', null, 'Payment state'));
    var state = label.appendChild(el('select'));
    [['', 'All credits'], ['owed', 'Outstanding'], ['paid', 'Paid']].forEach(function (v) { var opt = state.appendChild(el('option', null, v[1])); opt.value = v[0]; });
    var count = box.appendChild(el('p', 'hint')); count.setAttribute('role', 'status');
    var list = box.appendChild(el('div', 'clu-credit-list'));
    function drawCredits() {
      list.textContent = '';
      var q = search.value.trim().toLowerCase();
      var rows = m.credits.filter(function (x) {
        var outstanding = x.settled_at == null && Number(x.amount_base) > (Number(x.paid_base) || 0);
        return (!state.value || (state.value === 'owed') === outstanding) && (!q || [x.helper_player, x.object_id, x.room_id, x.tx_hash, x.settle_tx, x.id].join(' ').toLowerCase().includes(q));
      }).sort(function (a, b) { return b.ts_ms - a.ts_ms; });
      count.textContent = rows.length + ' of ' + m.credits.length + ' credits';
      rows.forEach(function (x) {
        var item = list.appendChild(el('details'));
        var summary = item.appendChild(el('summary'));
        summary.appendChild(el('span', null, str(x.helper_player) + SEP + str(x.category) + ' ' + str(x.object_id)));
        var remaining = x.settled_at != null ? 0 : Math.max(0, Number(x.amount_base) - (Number(x.paid_base) || 0));
        summary.appendChild(el('span', null, remaining > 0 ? paymentAmount(remaining, x.denom) + ' outstanding' : 'Paid'));
        paymentDetails(item, x, false);
      });
    }
    search.addEventListener('input', drawCredits); state.addEventListener('change', drawCredits); drawCredits();
  }
  function paymentAmount(base, denom) {
    return denom === 'ualpha' ? (Number(base) / 1e6).toLocaleString('en-US', { maximumFractionDigits: 6 }) + ' α' : str(base) + ' ' + str(denom);
  }
  function paymentDetails(item, x, pending) {
    var dl = item.appendChild(el('dl', 'kv'));
    var rows = [['Recorded', x.ts_ms ? new Date(x.ts_ms).toLocaleString() : 'Unknown'], ['Room', x.room_id], ['Amount', paymentAmount(x.amount_base, x.denom)], ['Record', x.id]];
    if (pending) rows.push(['Destination', x.to], ['Transaction', x.tx || 'Not recorded'], ['Note', x.note || 'No result recorded']);
    else rows.push(['Confirmed paid', paymentAmount(x.settled_at != null ? x.amount_base : (x.paid_base || 0), x.denom)], ['Work transaction', x.tx_hash], ['Payment transaction', x.settle_tx || 'Not recorded']);
    rows.forEach(function (r) { dl.appendChild(el('dt', null, r[0])); dl.appendChild(el('dd', null, str(r[1] || '—'))); });
  }
  function bountyCard(m) {
    var p = card('Bounty', { key: 'bounty' });
    var b = p.appendChild(el('div', 'pnl-b'));
    if (m.ledger_available === false) { ledgerUnavailable(b, reload); return p; }
    if (!m.bounty || !m.bounty.owed) { b.appendChild(el('p', 'xs hint', 'owed 0 α')); paymentRecords(b, m); return p; }
    var rx = b.appendChild(el('div', 'rowx'));
    put(rx.appendChild(el('span', 'big')), [fmtA(m.bounty.owed) + ' ', el('span', 'cur u-a', 'α')]);
    rx.appendChild(el('span', 'xs hint', 'owed' + SEP + 'since ' + hhmm(m.bounty.since_ms)));
    var kv = b.appendChild(el('dl', 'kv'));
    m.bounty.to.forEach(function (x) {
      put(kv.appendChild(el('dt')), named(x.name, x.player));
      kv.appendChild(el('dd', null, fmtA(x.alpha) + ' α'));
    });
    var bs = b.appendChild(el('div', 'btns'));
    var s = bs.appendChild(btn('btn'));
    put(s, bountyPlan(m.bounty).concat([' ', el('span', 'opn', '▸')]));
    s.setAttribute('data-clu', 'send-bounty');
    s.disabled = m.unconfirmed.length > 0;
    if (s.disabled) s.title = 'Resolve unconfirmed payments before sending another bounty';
    s.addEventListener('click', function () { openSection(sendBounty); });
    paymentRecords(b, m);
    return p;
  }
  /* A Ticket in the section opens at the head of main; its result lands there. */
  function openSection(fn) {
    if (!C.tk) return null;
    var body = C.body;
    return fn(C.tk, {
      slot: function () { return C.res; },
      onOpen: function () { if (body) body.classList.add('hidden'); },
      onClose: function () { if (body) body.classList.remove('hidden'); },
      onResult: function () { if (body) body.classList.remove('hidden'); reload(); },
      reopen: function (k) { if (k === 'switch') openSection(switchToMe); },
    });
  }
  function reload() {
    return read().then(function () { if (C.host) draw(); });
  }
  function draw() {
    var host = C.host, m = C.model;
    if (!host || !m) return;
    C.body.textContent = '';
    var tab = C.tab;
    var b = C.body;
    if (tab === 'overview') {
      if (desktop()) {
        b.appendChild(signCard(m));
        b.appendChild(proofsCard(m));
        var support = b.appendChild(el('div', 'clu-support'));
        support.appendChild(pheralsCard(m));
        support.appendChild(proxiesCard(m));
        support.appendChild(bountyCard(m));
        return;
      }
      var g2 = b.appendChild(el('div', 'grid2'));
      g2.appendChild(proofsCard(m));
      g2.appendChild(signCard(m));
      var g3 = b.appendChild(el('div', 'grid3'));
      g3.appendChild(pheralsCard(m));
      g3.appendChild(proxiesCard(m));
      g3.appendChild(bountyCard(m));
    } else if (tab === 'proofs') b.appendChild(proofsCard(m));
    else if (tab === 'signing') b.appendChild(signCard(m));
    else if (tab === 'pherals') b.appendChild(pheralsCard(m));
    else if (tab === 'proxies') b.appendChild(proxiesCard(m));
    else if (tab === 'bounty') b.appendChild(bountyCard(m));
  }
  function render(host, tab, opts) {
    var keys = TABS.map(function (t) { return t[0]; });
    C.host = host;
    C.opts = opts || {};
    C.tab = keys.indexOf(tab) >= 0 ? tab : 'overview';
    host.textContent = '';
    host.setAttribute('data-tab', C.tab);
    var col = host.appendChild(el('div', 'col clu-body'));
    C.tk = col.appendChild(el('div', 'clu-tk'));
    C.tk.setAttribute('data-ticket-host', '');
    C.res = col.appendChild(el('div', 'clu-res'));
    C.body = col.appendChild(el('div', 'col clu-cards'));
    return (C.model ? Promise.resolve(C.model) : read()).then(function () { draw(); });
  }

  (window.CommandNative = window.CommandNative || {}).cluster = {
    ready: function () { return read().then(function () { return true; }, function () { return false; }); },
    tabs: function () { return TABS.map(function (t) { return { key: t[0], label: t[1] }; }); },
    render: function (host, tab, opts) { return render(host, tab, opts); },
    unmount: function (host) { if (host === C.host) { C.host = null; C.body = null; C.tk = null; C.res = null; } },
  };

  window.Cluster = {
    TABS: TABS.map(function (t) { return t[0]; }),
    read: read,
    spec: spec,
    render: render,
    unmount: function (host) { if (!host || host === C.host) { C.host = null; C.body = null; } },
    chip: function (m) { m = m || C.model; return { label: 'Cluster', value: m && m.stance === 'me' ? 'me' : 'in sync' }; },
    contribute: contribute,
    setCap: setCap,
    switchToMe: switchToMe,
    rejoin: rejoin,
    sendBounty: sendBounty,
    signers: { switch_to_me: signSwitch, rejoin: signRejoin },
    state: C,
  };
})();
