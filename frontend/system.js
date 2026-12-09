// System — the machine room (r24 board Y1; Phase 5Y). Command's System gear
// opens one room with its own three tabs, the System band above them:
//
//   head           H1 System · the verdict pill (`Degraded · relay 2`) · `11 of 12 OK ·
//                  signer link OK`, as Rust's status() says them (mcp_status; Y1 1).
//                  This file draws the verdict; it never decides one.
//   System band    Delegation and Damage control, M1's Order row (Orders.band(host,
//                  'system')); counted in Health, never in the strip.
//   Health         the twelve parts, then the machine's day on one clock (viz_health):
//                  Verdict lane · Signatures / h · Proofs by task (the kit's ramp, the
//                  next wave hatched from viz_pulse) · Loop runs, all 14 Orders by room
//                  in band order, each ending on its last-hour signatures · Faults ·
//                  fixes. The readout row sits under the axis. ⋯ holds Show as table
//                  and Copy systems log.
//   Signing        (moved from ledger.js) the queue (Signs as only with Show accounts),
//                  Results (By · Order chips; By Agent says what the agent did before
//                  what it signed) and Last hour as bars from the same tally. After a
//                  Stand down, Orders · 14 by state answers what still signs.
//   Settings       nine rows (what it is · what it is now · Edit ▸ / switch / door);
//                  Edit ▸ opens that setting's Ticket beside the list: Engine and Access
//                  (Ticket.local), Notifications (the B14:3 routing table), Policies,
//                  Prices, Input. Protect my own planet and fleet (mcp_protect) and
//                  Show accounts (mcp_ui_prefs) are switches on their rows. Doctrine
//                  is a door to Military's Doctrine.
//
// Older doors land here: `system/notifications` · `prices` · `engine` · `access` ·
// `policies` · `input` · `doctrine` · `protect` open Settings with that row; `log`
// opens Health; `ledger/signing` opens Signing (command.js MOVED). The feed's
// `order:protect` subject (order_revisions.rs) opens the Protect row.
//
// ── API ────────────────────────────────────────────────────────────────────
//   SystemSection.model(status)            → {parts, verdict, word, words, ok_of, link}  pure
//   SystemSection.said(was, now)           → the live region's words, or null            pure
//   SystemSection.healthModel(viz, o)      → the chart's lanes, marks and words          pure
//       o = {orders, pulse, status}
//   SystemSection.settingsRows(d)          → the nine rows                               pure
//   SystemSection.signed(lines) · counts(lines) · queueRows(tx, names)                    pure
//   SystemSection.render(host, tab) · unmount(host) · state       (CommandNative.system)
//
// SOURCES: mcp_status (+ `status-changed`), viz_health, viz_pulse, Orders (orders.js),
//   mcp_tx_snapshot, mcp_feed_lines, mcp_roster, mcp_config_bundle, mcp_notify_routes,
//   mcp_board_prices, mcp_protect, mcp_ui_prefs.
// WRITES: mcp_tx_mutate, mcp_config_set (hash · web_board · policy), mcp_notify_route_set,
//   mcp_board_prices_set, mcp_protect_set, mcp_ui_prefs_set, export_log_bundle.
//
// SECURITY. Every word read from the app is set with textContent; nothing read is
// parsed as markup.
(function () {
  'use strict';
  if (window.SystemSection) return;

  var doc = document;
  var NB = ' ';
  var SEP = NB + '· ';
  var TABS = [['health', 'Health'], ['signing', 'Signing'], ['settings', 'Settings']];
  // An older place → [tab, the Settings row it opens].
  var ALIAS = {
    notifications: ['settings', 'notifications'], prices: ['settings', 'prices'], engine: ['settings', 'engine'],
    access: ['settings', 'access'], policies: ['settings', 'policies'], input: ['settings', 'input'],
    doctrine: ['settings', 'doctrine'], protect: ['settings', 'protect'], accounts: ['settings', 'accounts'],
    log: ['health', null],
  };
  var OWN = { health: 1, signing: 1, settings: 1 };
  Object.keys(ALIAS).forEach(function (k) { OWN[k] = 1; });
  var DEST_WORDS = { os: 'OS', alert: 'Alert', needs: 'Needs you', feed: 'Feed', hud: 'HUD' };
  var INPUT_KEY = 'structs.input.hold';
  var BY_KEY = 'structs.ledger.by';
  var WIN_KEY = 'structs.system.window';
  var HOUR = 3600e3;
  var FORECAST_MS = 280 * 60e3;
  // The 14 Orders in band order, for a lane list before Orders answers (names only).
  var LANES = [
    ['industry', [['harvest', 'Harvest'], ['build', 'Build'], ['infuse', 'Infuse'], ['sweep', 'Sweep'], ['replicate', 'Replicate'], ['cluster_work', 'Cluster work'], ['cluster_sign', 'Cluster sign']]],
    ['military', [['defend', 'Defend'], ['response', 'Response'], ['raid', 'Raid'], ['patrol', 'Patrol'], ['rebuild_losses', 'Rebuild losses']]],
    ['system', [['delegation', 'Delegation'], ['damage_control', 'Damage control']]],
  ];
  var ROOM_WORD = { industry: 'Industry', military: 'Military', system: 'System' };
  var TASKS = [['MINE', 'Mine'], ['REFINE', 'Refine'], ['BUILD', 'Build'], ['RAID', 'Raid']];
  var VERDICT_WORD = { ok: 'OK', degraded: 'Degraded', stopped: 'Stopped' };
  var SPANS = [['1h', 'Last hour', HOUR], ['6h', 'Last 6 hours', 6 * HOUR], ['24h', 'Last 24 hours', 24 * HOUR]];
  var ORDER_OF = [
    [/^pow_complete:[^:]*:build\b/, 'Build'], [/^pow_complete:[^:]*:raid\b/, 'Raid'],
    [/^(auto_harvest|pow_complete|auto_refine)/, 'Harvest'], [/^auto_build/, 'Build'], [/^(auto_defend|home_guard)/, 'Defend'],
    [/^auto_response/, 'Response'], [/^(hunt|auto_raid_hunt)/, 'Patrol'], [/^auto_raid/, 'Raid'], [/^auto_infuse/, 'Infuse'],
    [/^(auto_sweep|sweep)/, 'Sweep'], [/^(auto_replicate|replicat)/, 'Replicate'], [/^crew_(submit|accept)/, 'Cluster sign'],
    [/^crew_/, 'Cluster work'], [/^watchdog/, 'Damage control'], [/^(cmd_rebuild|auto_rebuild_losses)/, 'Rebuild losses'],
  ];

  // ── Helpers ─────────────────────────────────────────────────────────────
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
  function num(v) { if (v == null || v === '') return null; var n = Number(v); return isFinite(n) ? n : null; }
  function fmt(n) { var x = num(n); return x == null ? str(n) : Math.round(x).toLocaleString('en-US'); }
  function now() { return window.StructsClock && window.StructsClock.now ? window.StructsClock.now() : Date.now(); }
  function two(n) { return ('0' + n).slice(-2); }
  function hhmm(ms) { var d = new Date(Number(ms)); return two(d.getHours()) + ':' + two(d.getMinutes()); }
  function secs(s) { s = Math.max(0, Math.round(s)); return s < 60 ? s + ' s' : (s < 3600 ? Math.round(s / 60) + ' min' : Math.round(s / 360) / 10 + ' h'); }
  function cap1(s) { s = str(s); return s.charAt(0).toUpperCase() + s.slice(1); }
  function lower1(s) { s = str(s); return s.charAt(0).toLowerCase() + s.slice(1); }
  var seq = 0;
  function newId(p) { return 'sys-' + p + '-' + (++seq); }
  function invoke(cmd, args) {
    var T = window.__TAURI__;
    if (!T || !T.core || typeof T.core.invoke !== 'function') return Promise.reject('no bridge');
    try { return Promise.resolve(T.core.invoke(cmd, args || {})); } catch (e) { return Promise.reject(e); }
  }
  function read0(cmd, args) { return invoke(cmd, args).then(function (v) { return v; }, function () { return null; }); }
  function store() { try { return window.localStorage; } catch (e) { return null; } }
  function load(k, d) { var s = store(); try { return (s && s.getItem(k)) || d; } catch (e) { return d; } }
  function save(k, v) { var s = store(); try { if (s) s.setItem(k, v); } catch (e) { /* none kept */ } }
  function Tk() { return window.Ticket || null; }
  function K() { return window.PixelKit || null; }
  function O() { return window.Orders && window.Orders.live && window.Orders.live() ? window.Orders : null; }
  function errWords(e) { return str((e && e.message) || e).replace(/^Error:\s*/, ''); }

  var S = {
    host: null, tab: 'health', open: null, want: null, reads: {}, viz: null, pulse: null, win: load(WIN_KEY, '24h'),
    routes: null, prices: null, cfg: null, protect: null, prefs: null,
    tx: null, lines: [], names: null, by: load(BY_KEY, 'ALL'), pick: {}, span: '1h', shown: 5,
    menu: null, slot: null, live: null, headEl: null, readAt: 0, vizAt: 0, from: 0, to: 0,
  };

  // ══════════════════════════════════════════════════════════════════════
  // The verdict and the parts (Y1 1): Rust's status(), laid out
  // ══════════════════════════════════════════════════════════════════════
  function partOf(p) {
    var words = (Array.isArray(p.words) ? p.words : []).map(str).filter(function (x) { return x !== ''; });
    var sick = str(p.state) !== 'ok';
    var value;
    if (sick) value = lower1(p.word) + (p.since_ms != null ? ' since ' + hhmm(p.since_ms) : '');
    else value = words.concat(p.at_ms != null ? [hhmm(p.at_ms)] : []).join(SEP);
    return { key: str(p.key), name: str(p.name), value: value, words: words, sick: sick, word: str(p.word) };
  }
  function model(st) {
    st = st || {};
    var parts = (Array.isArray(st.parts) ? st.parts : []).filter(function (p) { return p && p.key; }).map(partOf);
    var link = parts.filter(function (p) { return p.key === 'link'; })[0];
    return {
      parts: parts, verdict: str(st.verdict), word: str(st.word), words: str(st.words), ok_of: str(st.ok_of),
      link: link ? 'signer link ' + (link.sick ? link.word.toLowerCase() : 'OK') : null,
    };
  }
  /* What a screen reader hears when the verdict moves (Y1 1, 1a). */
  function said(was, st) {
    if (!was || !st || was.verdict === st.verdict) return null;
    var w = str(st.word), up = str(was.verdict) === 'stopped';
    var tail = st.words ? ': ' + str(st.words) : '';
    if (str(st.verdict) === 'ok') return 'System back to OK.';
    return 'System ' + (up ? 'back to ' : '') + w.toLowerCase() + tail + '.';
  }
  function noteStatus(st) {
    if (!st || !st.verdict) return;
    var words = said(S.reads.status, st);
    S.reads.status = st;
    if (words && S.live) S.live.textContent = words;
  }

  // ══════════════════════════════════════════════════════════════════════
  // Health's day (Y1 1): viz_health laid out on one clock, pure
  // ══════════════════════════════════════════════════════════════════════
  function sumBins(arr, keep) {
    var n = 0, any = false;
    (arr || []).forEach(function (v, i) { if (keep(i) && v != null) { n += Number(v) || 0; any = true; } });
    return any ? n : 0;
  }
  function orderRows(orders) {
    var rows = Array.isArray(orders) ? orders : [];
    if (rows.length) {
      return LANES.map(function (g) {
        return [g[0], rows.filter(function (r) { return str(r.room) === g[0]; })];
      });
    }
    return LANES.map(function (g) { return [g[0], g[1].map(function (x) { return { id: x[0], name: x[1], room: g[0] }; })]; });
  }
  function baseName(r) { return str(r && r.name).split(' · ')[0]; }
  function laneState(r) {
    if (!r) return '';
    if (r.hold && typeof r.hold === 'object') return 'holding' + (r.hold.at_ms ? ' since ' + hhmm(r.hold.at_ms) : '');
    if (str(r.state) === 'blocked') return 'blocked by ' + str(r.blocked_by || '…');
    if (str(r.state) === 'holding') return 'holding';
    if (r.on === false) return 'off';
    if (r.idle) return 'idle';
    if (r.waits) return str(r.waits);
    return '';
  }
  /* Verdict spans from the changes: [{verdict, from_ms, to_ms}]; a Stopped shorter
   * than a bin is an instant mark (`Stopped at 04:02 for under a minute`). */
  function verdictSpans(viz, nowMs) {
    var ch = (viz && Array.isArray(viz.verdict_changes) ? viz.verdict_changes : []).filter(function (c) { return c && VERDICT_WORD[str(c.verdict)]; })
      .slice().sort(function (a, b) { return Number(a.t_ms) - Number(b.t_ms); });
    var spans = [], marks = [];
    var bin = Number(viz && viz.bin_ms) || 600e3;
    ch.forEach(function (c, i) {
      var to = i + 1 < ch.length ? Number(ch[i + 1].t_ms) : nowMs;
      var s = { verdict: str(c.verdict), from_ms: Number(c.t_ms), to_ms: to };
      if (s.verdict === 'stopped' && to - s.from_ms < bin) {
        s.under_minute = to - s.from_ms < 60e3;
        marks.push(s);
        return;
      }
      var last = spans[spans.length - 1];
      if (last && last.verdict === s.verdict) last.to_ms = to; else spans.push(s);
    });
    return { spans: spans, marks: marks };
  }
  function lastHourKeep(viz, nowMs) {
    var starts = (viz && viz.bins) || [], bin = Number(viz && viz.bin_ms) || 600e3;
    return function (i) { var t = Number(starts[i]); return t + bin > nowMs - HOUR && t <= nowMs; };
  }
  function healthModel(viz, o) {
    o = o || {};
    if (!viz || !Array.isArray(viz.bins)) return null;
    var nowMs = Number(viz.now_ms) || now();
    var st = o.status || {};
    var V = verdictSpans(viz, nowMs);
    var inHour = lastHourKeep(viz, nowMs);
    // Signatures: every signer's signed and refused per bin.
    var n = viz.bins.length;
    var signed = new Array(n), refused = new Array(n), byWho = {};
    for (var i = 0; i < n; i++) { signed[i] = 0; refused[i] = 0; }
    (viz.signatures || []).forEach(function (s) {
      var oc = s.outcomes || {};
      (oc.signed || []).forEach(function (v, j) { signed[j] += Number(v) || 0; });
      (oc.refused || []).forEach(function (v, j) { refused[j] += Number(v) || 0; });
      byWho[str(s.who)] = { signed: sumBins(oc.signed, inHour), refused: sumBins(oc.refused, inHour), any: true };
    });
    var hasSigs = Array.isArray(viz.signatures);
    var proofs = TASKS.map(function (t) {
      var c = (viz.proofs || {})[t[0]] || null;
      var counts = c ? c.slice() : new Array(n).fill(0);
      var total = counts.reduce(function (m, v) { return m + (Number(v) || 0); }, 0);
      return { task: t[0], label: t[1], counts: counts, total: total };
    });
    var loops = {};
    (viz.loops || []).forEach(function (l) {
      var k = str(l.order || l.loop);
      var cur = loops[k] || (loops[k] = { runs: new Array(n).fill(0), errs: new Array(n).fill(0) });
      (l.runs || []).forEach(function (v, j) { cur.runs[j] += Number(v) || 0; });
      (l.with_errors || []).forEach(function (v, j) { cur.errs[j] += Number(v) || 0; });
    });
    var fixes = (viz.fixes || []).filter(function (f) { return f && f.t_ms != null; });
    var groups = orderRows(o.orders).map(function (g) {
      return { room: g[0], word: ROOM_WORD[g[0]], lanes: g[1].map(function (r) {
        var name = baseName(r), id = str(r.id);
        var L = loops[name] || { runs: [], errs: [] };
        var marks = [], errs = [], tmarks = [];
        L.runs.forEach(function (v, j) { if (v > 0) (L.errs[j] > 0 ? errs : marks).push(j); });
        // Damage control signs nothing: its lane marks its fixes, at their minute.
        if (id === 'damage_control') fixes.forEach(function (f) { tmarks.push(Number(f.t_ms)); });
        var who = byWho[name];
        var value = null, zero = false;
        var used = r.budget && num(r.budget.used);
        if (id === 'cluster_work' && used != null) value = used + ' proofs';   // its solves; others sign them
        else if (hasSigs) { var v = who ? who.signed : 0; value = String(v); zero = v === 0; }
        return { id: id, name: name, marks: marks, errs: errs, tmarks: tmarks, value: value, zero: zero, state: laneState(r) };
      }) };
    });
    var faults = (viz.faults || []).filter(function (f) { return f && f.t_ms != null; });
    var hourSigned = sumBins(signed, inHour), hourRefused = sumBins(refused, inHour);
    var pulse = o.pulse && o.pulse.forecast && o.pulse.forecast.next_wave ? o.pulse.forecast.next_wave : null;
    var proofTotal = proofs.reduce(function (m, p) { return m + p.total; }, 0);
    var m = {
      win: str(viz.window), now_ms: nowMs, from_ms: Number(viz.from_ms), bin_ms: Number(viz.bin_ms) || 600e3, bins: viz.bins, n: n,
      verdict: V.spans, stopped: V.marks, verdict_bins: viz.verdict || [],
      verdictNow: { word: str(st.word), words: str(st.words), verdict: str(st.verdict) },
      signed: signed, refused: refused, hour: { signed: hourSigned, refused: hourRefused }, hasSigs: hasSigs,
      proofs: proofs, proofTotal: proofTotal, groups: groups, faults: faults, fixes: fixes,
      next: pulse && num(pulse.eta_ms) != null ? { eta_ms: Number(pulse.eta_ms), block: num(pulse.block), rigs: num(pulse.rigs) } : null,
    };
    // The forecast reaches 4 h 40 m past now when the next wave falls inside it (Y1 1 note 2).
    m.forecast_ms = m.next && m.next.eta_ms > nowMs && m.next.eta_ms - nowMs <= FORECAST_MS ? FORECAST_MS : 0;
    m.lanes = [];
    groups.forEach(function (g) { g.lanes.forEach(function (l) { m.lanes.push(l); }); });
    m.faultWords = faults.length <= fixes.length ? fixes.length + ' fixed' : faults.length + ' faults' + SEP + fixes.length + ' fixed';
    m.verdictWords = verdictSentence(m);
    m.sentence = chartSentence(m);
    return m;
  }
  function verdictSentence(m) {
    var parts = [];
    m.verdict.forEach(function (s, i) {
      var w = VERDICT_WORD[s.verdict];
      var lastOne = i === m.verdict.length - 1;
      if (lastOne) {
        var tail = m.verdictNow.verdict === s.verdict && m.verdictNow.words ? ', ' + m.verdictNow.words : '';
        parts.push((i ? 'then ' : '') + w + tail + (tail ? ',' : '') + ' to now');
      } else parts.push((i ? 'then ' : '') + w + ' until ' + hhmm(s.to_ms));
    });
    var out = parts.length ? 'Verdict: ' + parts.join(', ') : 'Verdict: no record';
    m.stopped.forEach(function (s) {
      out += '; Stopped at ' + hhmm(s.from_ms) + ' for ' + (s.under_minute ? 'under a minute' : Math.max(1, Math.round((s.to_ms - s.from_ms) / 60e3)) + ' min');
    });
    return out + '.';
  }
  function chartSentence(m) {
    var hours = Math.round((m.now_ms - m.from_ms) / HOUR);
    var ahead = m.forecast_ms ? Math.floor(m.forecast_ms / HOUR) + ' hours' + (m.forecast_ms % HOUR ? ' ' + Math.round((m.forecast_ms % HOUR) / 60e3) + ' minutes' : '') : '';
    var s = 'Health, ' + hours + ' hours to ' + hhmm(m.now_ms) + (ahead ? ' and the next ' + ahead : '') + '. ' + m.verdictWords;
    if (m.hasSigs) s += ' Signatures per hour, signed and refused; last hour ' + m.hour.signed + ' signed, ' + m.hour.refused + ' refused.';
    s += ' Proofs by task, ' + fmt(m.proofTotal) + ': ' + m.proofs.map(function (p) { return p.label.toLowerCase() + ' ' + fmt(p.total); }).join(', ') + '.';
    if (m.next) s += ' Next mine wave forecast' + (m.next.block != null ? ' at block ' + fmt(m.next.block) : '') + ', about ' + hhmm(m.next.eta_ms) + (m.next.rigs != null ? ', ' + m.next.rigs + ' rigs' : '') + '.';
    s += ' Loop runs, all ' + m.lanes.length + ' Orders by room, each ending on its signatures in the last hour: ' + m.groups.map(function (g) {
      return g.word + ', ' + g.lanes.map(function (l) { return l.name + (l.value != null ? ' ' + l.value : '') + (l.state ? ', ' + l.state : ''); }).join(', ');
    }).join('; ') + '.';
    s += ' Faults ' + (m.faults.length ? m.faults.map(function (f) { return hhmm(f.t_ms); }).join(', ') : 'none') + '; ' + m.faultWords + '.';
    return s;
  }

  // ══════════════════════════════════════════════════════════════════════
  // Signing (moved from ledger.js; Y1 2): the queue and the hour's results
  // ══════════════════════════════════════════════════════════════════════
  var REFUSED = /\bnot sent\b|\bblocked by\b|\bfailed\b|\brefused\b/;
  function signed(lines) {
    return (lines || []).filter(function (l) {
      if (!l || l.more) return false;
      if (l.actor !== 'YOU' && l.actor !== 'ORDER' && l.actor !== 'AGENT' && l.actor !== 'GUILD') return false;
      // An Order's folded signatures (feed.rs fold_order_tx) count by their tally.
      if (l.tally) return (Number(l.tally.signed) || 0) > 0;
      if (REFUSED.test(str(l.words))) return false;
      return l.actor === 'ORDER' || l.block != null;
    });
  }
  function refusedLines(lines) {
    return (lines || []).filter(function (l) { return l && (l.actor === 'ORDER' || l.actor === 'YOU') && !l.tally && REFUSED.test(str(l.words)) && !/\bblocked by\b/.test(str(l.words)); });
  }
  /* Signatures, not lines: an Order's fold counts every signature it holds. */
  function counts(lines) {
    var c = { ALL: 0, YOU: 0, AGENT: 0, ORDER: 0 };
    var per = {};
    lines.forEach(function (l) {
      var n = l.tally ? (Number(l.tally.signed) || 0) : 1;
      c.ALL += n;
      c[l.actor] = (c[l.actor] || 0) + n;
      if (l.actor === 'ORDER' && l.order) per[str(l.order)] = (per[str(l.order)] || 0) + n;
    });
    c.per = per;
    return c;
  }
  function orderOf(ctx) {
    var c = str(ctx);
    for (var i = 0; i < ORDER_OF.length; i++) if (ORDER_OF[i][0].test(c)) return ORDER_OF[i][1];
    return null;
  }
  function queueRows(snap, names) {
    var q = (snap && snap.queue) || {};
    var out = [];
    function add(t, inFlight, movable) {
      if (!t || typeof t !== 'object') return;
      var order = orderOf(t.context || t.source);
      var who = str(t.player_id || '');
      out.push({
        n: out.length + 1, id: str(t.id), plan: str(t.label || t.memo || t.type_short || t.type_url || '?'),
        actor: order ? ['ORDER', order] : ['YOU', null],
        as: who ? ((names && names[who]) ? names[who] : who) : '',
        state: inFlight ? 'signing' : ('queued' + (t.attempts > 0 ? SEP + 'retry ' + t.attempts : '')),
        moves: movable,
      });
    }
    add(q.in_flight, true, false);
    (q.action_queue || []).forEach(function (t) { add(t, false, true); });
    (q.immediate_queue || []).forEach(function (t) { add(t, false, false); });
    return out;
  }

  // ══════════════════════════════════════════════════════════════════════
  // Settings (Y1 3): nine rows, pure
  // ══════════════════════════════════════════════════════════════════════
  var PROTECT_TITLE = 'Protect my own planet and fleet';
  var PROTECT_DOES = 'a raid on your planet brings your fleet home (ending any raid of yours), and Defend guards your Command Ship.';
  function holdMode() { var s = store(); try { return s && s.getItem(INPUT_KEY) === 'confirm' ? 'confirm' : 'hold'; } catch (e) { return 'hold'; } }
  function workWords(st) {
    var w = ((st && st.parts) || []).filter(function (p) { return p && p.key === 'work'; })[0];
    return w && Array.isArray(w.words) ? w.words.map(str) : [];
  }
  function mhs(st) {
    var m = /([\d.]+)\s*MH\/s/.exec(workWords(st).join(' '));
    return m ? Number(m[1]) : null;
  }
  function agentWords(st) {
    var a = ((st && st.parts) || []).filter(function (p) { return p && p.key === 'agent'; })[0];
    if (!a) return null;
    return (Array.isArray(a.words) ? a.words.map(str) : []).concat(a.at_ms != null ? [hhmm(a.at_ms)] : []).join(' ');
  }
  function settingsRows(d) {
    d = d || {};
    var cfg = d.cfg || null, hc = cfg && cfg.hash, st = d.status || null;
    var rows = [];
    // Engine
    var eng = null;
    if (hc) {
      if (hc.enabled === false) eng = ['hashing off'];
      else {
        eng = [str(hc.effective_engine || hc.engine_pref).toUpperCase()];
        var ww = workWords(st).filter(function (w) { return /MH\/s/.test(w); });
        if (ww.length) eng.push(ww[0]);
      }
      if (hc.max_concurrent != null) eng.push(hc.max_concurrent + ' proofs at once');
      if (hc.difficulty_start) eng.push('start at difficulty ' + hc.difficulty_start);
      eng.push('auto-tune ' + (hc.auto_tune ? 'on' : 'off'));
    }
    rows.push({ key: 'engine', title: 'Engine', value: eng ? eng.join(SEP) : 'not read', ctl: 'edit', na: !hc });
    // Access
    var acc = [];
    if (cfg && cfg.web_board) acc.push('web board ' + (cfg.web_board.enabled ? 'on' : 'off'));
    var ag = agentWords(st);
    if (ag) acc.push('agent ' + ag);
    rows.push({ key: 'access', title: 'Access', value: acc.length ? acc.join(SEP) : 'not read', ctl: 'edit', na: !(cfg && cfg.web_board) });
    // Notifications
    var r = d.routes, nv = 'not read';
    if (r && Array.isArray(r.rows)) {
      var needs = r.rows.filter(function (x) { return x.dests && x.dests.needs && x.dests.needs.on; }).length;
      var locked = [];
      r.rows.forEach(function (x) { Object.keys(x.dests || {}).forEach(function (k) { if (x.dests[k] && x.dests[k].locked) locked.push(str(x.label) + ' always in ' + (k === 'hud' ? 'the HUD' : DEST_WORDS[k] || k)); }); });
      nv = [r.rows.length + ' routes', 'Needs you from ' + needs].concat(locked).join(SEP);
    }
    rows.push({ key: 'notifications', title: 'Notifications', value: nv, ctl: 'edit', na: !(r && r.rows) });
    // Policies
    var pol = cfg && cfg.policies, pv = 'not read';
    if (pol && typeof pol === 'object') {
      var names = Object.keys(pol).sort();
      pv = names.length ? names.map(function (k) { return policyWord(k) + ' ' + (pol[k] && pol[k].enabled ? 'on' : 'off'); }).join(SEP) : 'none';
    }
    rows.push({ key: 'policies', title: 'Policies', value: pv, ctl: 'edit', na: !(pol && Object.keys(pol).length) });
    // Doctrine: only what Military's Doctrine shows; its door opens that tab.
    var dv = [];
    var raid = cfg && cfg.loops && cfg.loops.raid;
    if (raid && raid.give_up_after_mins != null) dv.push('Raid calls off after ' + raid.give_up_after_mins + ' min');
    var patrol = (d.orders || []).filter(function (x) { return str(x.id) === 'patrol'; })[0];
    if (patrol) dv.push('Patrol: ' + (laneState(patrol) ? laneState(patrol).split(' since')[0] : 'running'));
    rows.push({ key: 'doctrine', title: 'Doctrine', value: dv.length ? dv.join(SEP) : '', ctl: 'door' });
    // Protect my own planet and fleet: the switch's one home. Its visible line is its description.
    var p = d.protect, pon = p && typeof p.protect_own === 'boolean' ? p.protect_own : null;
    rows.push({ key: 'protect', title: PROTECT_TITLE, ctl: 'switch', on: pon, na: pon == null,
      value: pon == null ? 'not read' : (pon ? 'On: ' + PROTECT_DOES : 'Off. On: ' + PROTECT_DOES) });
    // Prices
    var pr = d.prices && Array.isArray(d.prices.rows) ? d.prices.rows : null, prv = 'not read';
    if (pr) {
      var priced = pr.filter(function (x) { return /^struct:/.test(str(x.item)) && x.alpha != null; });
      prv = priced.length ? priced : 'no struct priced';
    }
    rows.push({ key: 'prices', title: 'Prices', value: prv, ctl: 'edit', na: !pr });
    // Input
    rows.push({ key: 'input', title: 'Input', value: '▲ acts (revoke, remove): ' + (holdMode() === 'confirm' ? 'press, then confirm' : 'press and hold 1 s'), ctl: 'edit' });
    // Show accounts
    var a = d.prefs, aon = a && typeof a.show_accounts === 'boolean' ? a.show_accounts : null;
    rows.push({ key: 'accounts', title: 'Show accounts', ctl: 'switch', on: aon, na: aon == null,
      value: aon == null ? 'not read' : (aon ? 'on' + SEP + 'every row names its signer' : 'off' + SEP + 'signers named in Tickets') });
    return rows;
  }
  function policyWord(k) { return cap1(str(k).replace(/[_-]+/g, ' ')); }

  // ══════════════════════════════════════════════════════════════════════
  // Reads
  // ══════════════════════════════════════════════════════════════════════
  function readStatus() { return read0('mcp_status').then(function (st) { if (st) noteStatus(st); }); }
  function readHealth() {
    var w = S.win;
    return Promise.all([read0('mcp_status'), read0('viz_health', { window: w }), w === '24h' || w === '8h' ? read0('viz_pulse', { window: w }) : Promise.resolve(null)]).then(function (a) {
      if (a[0]) noteStatus(a[0]);
      S.viz = a[1];
      S.pulse = a[2];
      S.vizAt = now();
    });
  }
  function readSigning() {
    var to = now(), from = to - spanMs();
    return Promise.all([
      read0('mcp_tx_snapshot'), read0('mcp_feed_lines', { since_ms: from, limit: 1000 }),
      S.names ? Promise.resolve(null) : read0('mcp_roster'), S.prefs ? Promise.resolve(null) : read0('mcp_ui_prefs'),
    ]).then(function (a) {
      if (a[2] && a[2].rows) {
        S.names = {};
        a[2].rows.forEach(function (r) {
          if (!r || !r.player_id) return;
          var nm = (window.StructsRef && window.StructsRef.playerName(r)) || str(r.name || r.player_id);
          S.names[r.player_id] = r.role === 'primary' ? nm + SEP + str(r.player_id) : nm + SEP + 'replicant';
        });
      }
      if (a[3]) S.prefs = a[3];
      S.tx = a[0];
      S.lines = (a[1] && a[1].lines) || [];
      S.from = from;
      S.to = to;
      S.readAt = now();
    });
  }
  function readSettings() {
    return Promise.all([read0('mcp_config_bundle'), read0('mcp_notify_routes'), read0('mcp_board_prices'), read0('mcp_protect'), read0('mcp_ui_prefs'), read0('mcp_status')]).then(function (a) {
      if (a[0]) S.cfg = a[0];
      if (a[1]) S.routes = a[1];
      if (a[2]) S.prices = a[2];
      S.protect = a[3] || S.protect;
      if (a[4]) S.prefs = a[4];
      if (a[5]) noteStatus(a[5]);
    });
  }
  function read(tab) {
    tab = tab || S.tab;
    if (tab === 'signing') return Promise.all([readStatus(), readSigning()]);
    if (tab === 'settings') return readSettings();
    return readHealth();
  }

  // ══════════════════════════════════════════════════════════════════════
  // Drawing helpers
  // ══════════════════════════════════════════════════════════════════════
  function card(title, opts) {
    opts = opts || {};
    var p = el('section', 'pnl' + (opts.cls ? ' ' + opts.cls : ''));
    p.setAttribute('data-card', opts.key || '');
    var hd = p.appendChild(el('div', 'pnl-h'));
    var h2 = put(hd.appendChild(el('h2', 't')), Array.isArray(title) ? title : [title]);
    p.setAttribute('aria-label', h2.textContent);
    if (opts.hint != null) hd.appendChild(el('span', 'xs hint', opts.hint));
    hd.appendChild(el('span', 'grow'));
    if (opts.tail) put(hd, opts.tail);
    return p;
  }
  function openMenu(b, items, wrap) {
    if (S.menu) { var same = S.menu.button === b; closeMenu(); if (same) return; }
    var m = el('div', 'menu fl-menu');
    m.setAttribute('role', 'menu');
    items.forEach(function (it) {
      var x = m.appendChild(btn(it.on ? 'on' : null, it.label));
      x.setAttribute('role', it.radio ? 'menuitemradio' : 'menuitem');
      if (it.radio) x.setAttribute('aria-checked', it.on ? 'true' : 'false');
      x.addEventListener('click', function () { closeMenu(); it.run(); });
    });
    (wrap || b.parentNode).appendChild(m);
    b.setAttribute('aria-expanded', 'true');
    S.menu = { node: m, button: b };
    var first = m.querySelector('button');
    if (first) first.focus();
  }
  function moreMenu(label, items) {
    var wrap = el('span', 'rel');
    var b = wrap.appendChild(btn('door more', '⋯'));
    b.setAttribute('aria-haspopup', 'menu');
    b.setAttribute('aria-expanded', 'false');
    b.setAttribute('aria-label', label + ', more');
    b.addEventListener('click', function () { openMenu(b, items, wrap); });
    return wrap;
  }
  function closeMenu() {
    if (!S.menu) return false;
    if (S.menu.node.parentNode) S.menu.node.parentNode.removeChild(S.menu.node);
    S.menu.button.setAttribute('aria-expanded', 'false');
    try { S.menu.button.focus(); } catch (e) { /* gone */ }
    S.menu = null;
    return true;
  }
  function result(res) {
    if (!S.slot) return;
    if (Tk() && Tk().localLine) { Tk().localLine(S.slot, res); return; }
    S.slot.textContent = '';
    var p = S.slot.appendChild(el('p', 'res'));
    var st = p.appendChild(el('span'));
    st.setAttribute('role', 'status');
    st.textContent = '✓ ' + res.words;
  }
  function failLine(words) {
    if (!S.slot) return;
    S.slot.textContent = '';
    var p = S.slot.appendChild(el('p', 'res warn'));
    p.setAttribute('role', 'alert');
    p.textContent = words;
  }
  function tog(on, label, na) {
    var t = el('span', 'tog' + (on ? ' on' : ''));
    t.setAttribute('role', 'switch');
    t.setAttribute('aria-checked', on ? 'true' : 'false');
    if (label) t.setAttribute('aria-label', label);
    if (na) t.setAttribute('aria-disabled', 'true');
    t.tabIndex = 0;
    t.appendChild(el('i'));
    return t;
  }
  function onPress(n, fn) {
    n.addEventListener('click', fn);
    n.addEventListener('keydown', function (e) { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); fn(e); } });
  }
  function doorTo(words, label, go) {
    var a = el('a', 'door', words + ' ');
    a.href = 'javascript:void(0)';
    a.appendChild(el('span', 'opn', '›'));
    if (label) a.setAttribute('aria-label', label);
    a.addEventListener('click', function (e) { e.preventDefault(); go(); });
    return a;
  }

  // ── Copy systems log (the one export) ───────────────────────────────────
  function copyLog() {
    return invoke('export_log_bundle').then(function (r) {
      var mb = r && num(r.mb) != null ? (Math.round(num(r.mb) * 10) / 10).toLocaleString('en-US') : null;
      var path = r && r.path ? str(r.path) : '';
      try { if (path && navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(path).catch(function () {}); } catch (e) { /* the reveal still happened */ }
      result({ words: 'Copied systems log' + (mb != null ? SEP + mb + ' MB' : '') });
      return r;
    }, function (e) { failLine('Systems log not copied' + SEP + errWords(e)); return null; });
  }

  // ══════════════════════════════════════════════════════════════════════
  // The room's head and band (every tab)
  // ══════════════════════════════════════════════════════════════════════
  function paintHead() {
    var head = S.headEl;
    if (!head) return;
    head.textContent = '';
    var m = model(S.reads.status);
    head.appendChild(el('h1', 'h2', 'System'));
    if (m.word) {
      var pill = head.appendChild(el('span', 'pill st' + (m.verdict !== 'ok' ? ' warn' : ''), m.word + (m.words ? SEP + m.words : '')));
      pill.setAttribute('data-verdict', m.verdict);
    }
    if (m.ok_of) head.appendChild(el('span', 'xs hint', m.ok_of + (m.link ? SEP + m.link : '')));
    // One live region for the room's life: a redraw moves it, never empties it.
    if (!S.live) {
      S.live = el('span', 'sr');
      S.live.setAttribute('role', 'status');
      S.live.setAttribute('aria-live', 'polite');
    }
    head.appendChild(S.live);
  }

  // ══════════════════════════════════════════════════════════════════════
  // Health tab
  // ══════════════════════════════════════════════════════════════════════
  function drawParts(host) {
    var m = model(S.reads.status);
    var list = host.appendChild(el('div', 'grid4'));
    list.setAttribute('role', 'list');
    list.setAttribute('aria-label', 'Parts' + (m.ok_of ? ', ' + m.ok_of : ''));
    list.setAttribute('data-sys', 'parts');
    m.parts.forEach(function (p) {
      var r = list.appendChild(el('div', 'row' + (p.sick ? ' warn' : '')));
      r.setAttribute('role', 'listitem');
      r.setAttribute('data-part', p.key);
      r.setAttribute('aria-label', p.name + ', ' + p.value.split(SEP).join(', '));
      var who = r.appendChild(el('span', 'who'));
      who.appendChild(el('span', 't', p.name));
      who.appendChild(el('span', 's2', p.value));
    });
  }
  function drawHealth(host) {
    drawParts(host);
    var P = K();
    var hm = healthModel(S.viz, { orders: O() ? O().rows() : null, pulse: S.pulse, status: S.reads.status });
    S.hm = hm;
    var age = S.vizAt ? secs((now() - S.vizAt) / 1000) : null;
    var p = el('section', 'pnl');
    p.setAttribute('data-card', 'health');
    p.setAttribute('aria-label', 'Health');
    host.appendChild(p);
    var head = P ? P.head(doc, { title: 'Health', age: age === '0 s' ? 'now' : age, ladder: { on: S.win, onPick: pickWindow }, table: true, more: true })
      : el('div', 'pnl-h');
    p.appendChild(head);
    var more = head.querySelector('.door.more');
    var tableBtn = [].slice.call(head.querySelectorAll('button.lb')).filter(function (b) { return b.textContent === 'Table'; })[0];
    if (more) {
      var wrap = el('span', 'rel');
      more.parentNode.replaceChild(wrap, more);
      wrap.appendChild(more);
      more.setAttribute('aria-expanded', 'false');
      more.addEventListener('click', function () {
        openMenu(more, [
          { label: 'Show as table', run: function () { if (tableBtn) tableBtn.click(); } },
          { label: 'Copy systems log', run: copyLog },
        ], wrap);
      });
    }
    S.slot = p.appendChild(el('div', 'sys-res'));
    var b = p.appendChild(el('div', 'pnl-b'));
    if (!hm) { b.appendChild(el('p', 'xs hint', S.viz === null && S.vizAt ? 'no record yet' : 'reading')); return; }
    if (!P) return;
    var chartBox = b.appendChild(el('div', 'col'));
    var c = drawChart(P, hm, chartBox);
    var tbl = b.appendChild(healthTable(P, hm));
    if (tableBtn) P.tableToggle(tableBtn, chartBox, tbl);
    return c;
  }
  function pickWindow(key) {
    S.win = key;
    save(WIN_KEY, key);
    readHealth().then(draw);
  }
  /* The chart: V1's parts on one clock (Y1 1 notes 2–4). Geometry in chart px:
   * a 60 px gutter for the lane names, a bin 3 px at 24 h, the forecast to the
   * right of now; lanes stacked Verdict · Signatures · Proofs · Loop runs · Faults. */
  function drawChart(P, m, box) {
    var GUT = 60;
    var col = Math.max(1, Math.round(432 / m.n));
    var fc = m.forecast_ms ? Math.round(m.forecast_ms / m.bin_ms) : 0;
    var a = P.axis({ start: Number(m.bins[0]), bin: m.bin_ms, n: m.n, forecast: fc, x0: GUT, col: col, now: m.now_ms });
    var nowX = a.at(m.now_ms);
    // Lane geometry.
    var Y = { verdict: 0, sigTop: 10, sigBot: 34, proof: 47 };
    var y = 92, laneTop = {}, groupY = {};
    m.groups.forEach(function (g) {
      groupY[g.room] = y + 4;
      y += 11;
      g.lanes.forEach(function (l) { laneTop[l.id] = y; y += 8; });
      y += 4;
    });
    Y.faults = y + 5;
    Y.axis = Y.faults + 10;
    var W = GUT + a.width + (fc ? 0 : 44);
    var H = Y.axis + 8;
    var c = P.chart(doc, { w: W, h: H, label: m.sentence });
    c.el.setAttribute('data-sys', 'health-chart');
    var s = c.svg;
    var plotW = nowX - GUT;
    // 1 · Verdict lane: OK a thin line, Degraded an amber dither, Stopped a mark at its minute.
    m.verdict.forEach(function (sp) {
      var x0 = Math.max(GUT, a.at(sp.from_ms)), x1 = Math.min(nowX, a.at(sp.to_ms));
      if (x1 <= x0) return;
      var r = sp.verdict === 'ok' ? s.rect(x0, 3, x1 - x0, 2, 'v-fl2') : s.rect(x0, 0, x1 - x0, 8, sp.verdict === 'stopped' ? 'v-fw' : ['dither', 'v-fdp', 'v-fw']);
      if (r) { r.setAttribute('data-verdict', sp.verdict); r.setAttribute('data-from', hhmm(sp.from_ms)); }
    });
    m.stopped.forEach(function (sp) {
      var x = a.at(sp.from_ms);
      s.rect(x - 1, 0, 4, 8, 'v-fdp');
      var r = s.rect(x, 0, 2, 8, 'v-fw');
      if (r) { r.setAttribute('data-verdict', 'stopped'); r.setAttribute('data-from', hhmm(sp.from_ms)); }
    });
    c.lab('Verdict', GUT - 3, 4, 'rm xs');
    if (m.verdictNow.word) c.lab(m.verdictNow.word + (m.verdictNow.words ? SEP + m.verdictNow.words : ''), nowX + 2, 4, 'm xs' + (m.verdictNow.verdict !== 'ok' ? ' warn' : ''));
    // 2 · Signatures / h: one bar an hour, refused an amber cap.
    s.rect(GUT, Y.sigTop, plotW, 1, 'v-fl2');
    s.rect(GUT, Y.sigBot - 12, plotW, 1, 'v-fl2');
    if (m.hasSigs) {
      var hours = {};
      m.bins.forEach(function (t, i) {
        var h = Math.floor((Number(t) - a.tzMs) / HOUR);
        var e = hours[h] || (hours[h] = { i0: i, i1: i, signed: 0, refused: 0 });
        e.i1 = i; e.signed += m.signed[i]; e.refused += m.refused[i];
      });
      var max = 1;
      Object.keys(hours).forEach(function (k) { max = Math.max(max, hours[k].signed); });
      var per = Math.min(0.25, (Y.sigBot - Y.sigTop) / max);
      Object.keys(hours).forEach(function (k) {
        var e = hours[k], x0 = a.x(e.i0) + 1, x1 = a.x(e.i1 + 1) - 1;
        var hgt = e.signed ? Math.max(1, Math.round(e.signed * per)) : 0;
        if (hgt) s.rect(x0, Y.sigBot - hgt, x1 - x0, hgt, 'v-fl');
        if (e.refused) s.rect(x0, Y.sigBot - hgt - 2, x1 - x0, 1, 'v-fw');
      });
      c.lab(m.hour.signed + ' last hour', nowX + 2, 18, 'm xs');
      if (m.hour.refused) c.lab(m.hour.refused + ' refused', nowX + 2, 27, 'm xs warn');
    }
    c.lab('Signatures / h', GUT - 3, 14, 'rm xs');
    c.lab('signed', GUT - 3, 22, 'rm xs');
    c.lab('refused', GUT - 3, 30, 'rm xs warn');
    // 3 · Proofs by task: the kit's raster and ramp; the next wave hatched.
    var fcRows = [];
    if (fc && m.next) {
      var i0 = m.n + Math.max(0, Math.floor((m.next.eta_ms - Number(m.bins[0])) / m.bin_ms) - m.n);
      fcRows.push({ row: 0, i0: i0, i1: Math.min(a.total - 1, i0 + 1) });
    }
    P.drawRaster(s, a, { top: Y.proof, rowH: 6, rowGap: 2, rows: m.proofs.map(function (p) { return { counts: p.counts }; }), ramp: 'proofs', forecast: fcRows, hc: !!(doc.documentElement.classList.contains('hc')) });
    c.lab('Proofs' + SEP + fmt(m.proofTotal), GUT - 3, Y.proof - 6, 'rm xs');
    m.proofs.forEach(function (p, k) { c.lab(p.label + ' ' + fmt(p.total), GUT - 3, Y.proof + 3 + k * 8, 'rm xs'); });
    if (m.next) c.lab('next ~' + hhmm(m.next.eta_ms) + (m.next.rigs != null ? SEP + m.next.rigs : ''), nowX + 2, Y.proof - 6, 'm xs');
    // 4 · Loop runs: 14 lanes by room, in band order; a mark per bin it acted.
    c.lab('Loop runs', GUT - 3, 85, 'rm xs');
    c.lab('signed, last hour', nowX + 2, 85, 'm xs hint');
    m.groups.forEach(function (g) {
      c.lab(g.word, 0, groupY[g.room], 'm lbl-s hint');
      g.lanes.forEach(function (l) {
        var top = laneTop[l.id];
        s.rect(GUT, top + 3, plotW, 1, 'v-fl2');
        l.marks.forEach(function (i) { s.rect(a.x(i), top, 2, 6, 'v-fl'); });
        l.errs.forEach(function (i) { s.rect(a.x(i), top, 2, 6, 'v-fw'); });
        l.tmarks.forEach(function (t) { s.rect(a.at(t), top, 2, 6, 'v-fl'); });
        var nm = c.lab(l.name, GUT - 3, top + 3, 'rm xs');
        nm.setAttribute('data-lane', l.id);
        if (l.value != null) c.lab(l.value, nowX + 2, top + 3, 'm xs' + (l.zero ? ' hint' : '')).setAttribute('data-lane-value', l.id);
        if (l.state) c.lab(l.state, nowX - 3, top + 3, 'rm xs hint v-pl').setAttribute('data-lane-state', l.id);
      });
    });
    // 5 · Faults · fixes: an amber mark per fault, a fix tick under it.
    m.faults.forEach(function (f) { var r = s.rect(a.at(f.t_ms), Y.faults, 2, 4, 'v-fw'); if (r) r.setAttribute('data-fault', hhmm(f.t_ms)); });
    m.fixes.forEach(function (f) { var r = s.rect(a.at(f.t_ms), Y.faults + 5, 2, 2, 'v-fl'); if (r) r.setAttribute('data-fix', hhmm(f.t_ms)); });
    c.lab('Faults' + SEP + 'fixes', GUT - 3, Y.faults + 3, 'rm xs');
    c.lab(m.faultWords, nowX + 2, Y.faults + 3, 'm xs').setAttribute('data-sys', 'faults');
    // The clock: ticks, now, the forecast's next wave.
    var ticks = P.ticks(a, {});
    ticks.forEach(function (t) {
      if (t.t > m.now_ms) return;   // the forecast carries its wave's time, not the clock's
      s.rect(t.x, Y.axis, 1, 2, 'v-fl');
      c.lab(/^00:00/.test(t.text) ? P.dayWord(t.t) : t.text, t.x, Y.axis + 1, 'c xs hint');
    });
    P.drawNow(s, nowX, 0, Y.axis);
    c.lab('now', nowX, Y.axis + 1, 'c xs');
    if (fc && m.next) c.lab('~' + hhmm(m.next.eta_ms), Math.min(W - 6, a.at(m.next.eta_ms)), Y.axis + 1, 'c xs');
    box.appendChild(c.el);
    // The readout row under the axis, and the keys that move its cursor.
    var ro = P.readout(doc, { id: newId('ro') });
    box.appendChild(ro);
    var cur = s.rect(nowX, 0, 1, Y.axis, ['dots', 'v-fh', 1, 2]);
    if (cur) cur.setAttribute('visibility', 'hidden');
    function at(i) {
      if (i == null) {
        ro.set({ values: [put(el('span'), 'now ' + hhmm(m.now_ms)), m.hasSigs ? P.kv(doc, 'Last hour', m.hour.signed, 'signed') : null,
          m.hasSigs && m.hour.refused ? P.kv(doc, '', m.hour.refused, 'refused') : null].filter(Boolean) });
        if (cur) cur.setAttribute('visibility', 'hidden');
        return;
      }
      var t0 = Number(m.bins[i]), t1 = t0 + m.bin_ms;
      var vb = m.verdict_bins[i];
      var inBin = function (f) { return Number(f.t_ms) >= t0 && Number(f.t_ms) < t1; };
      var fx = m.fixes.filter(inBin), ft = m.faults.filter(inBin);
      var stop = m.stopped.filter(function (sp) { return sp.from_ms >= t0 && sp.from_ms < t1; })[0];
      var line = null;
      if (fx.length && window.FeedLine && window.FeedLine.node) {
        try { line = window.FeedLine.node({ id: 'fix-' + i, t_ms: fx[0].t_ms, actor: 'ORDER', order: 'Damage control', words: str(fx[0].words), severity: 'notice' }, { doc: doc, plain: true }); } catch (e) { line = null; }
      }
      var vals = [put(el('span'), hhmm(t0))];
      var spanAt = function (t) { return m.verdict.filter(function (sp) { return sp.from_ms <= t && sp.to_ms >= t; })[0] || null; };
      var vWords = function (sp) {
        if (!sp) return '';
        var tail = sp === m.verdict[m.verdict.length - 1] && m.verdictNow.verdict === sp.verdict && m.verdictNow.words ? SEP + m.verdictNow.words : '';
        return VERDICT_WORD[sp.verdict] + tail;
      };
      if (stop) {
        vals.push(put(el('span'), 'Stopped' + (stop.under_minute ? ' under a minute' : '')));
        var after = spanAt(stop.to_ms);
        if (after) vals.push(put(el('span'), 'after: ' + vWords(after)));
      } else if (vb) vals.push(put(el('span'), vWords(spanAt(t0 + m.bin_ms / 2)) || VERDICT_WORD[str(vb)] || ''));
      ft.forEach(function (f) { vals.push(put(el('span'), str(f.words))); });
      if (m.hasSigs) vals.push(P.kv(doc, 'signed', m.signed[i]));
      ro.set({ line: line, values: vals });
      if (cur) { cur.setAttribute('x', String(a.x(i))); cur.removeAttribute('visibility'); }
    }
    at(null);
    c.el.setAttribute('aria-label', 'Health chart');
    P.keys(c.el, { n: m.n, perHour: a.perHour, lanes: 1, readout: ro, onMove: function (i) { at(i); }, onLeave: function () { at(null); } });
    c.el.addEventListener('keydown', function (e) { if (e.key === 'n' || e.key === 'N') { e.preventDefault(); at(null); } });
    // The ramp's five steps, one source.
    box.appendChild(P.legendRamp(doc, 'proofs', { aria: 'Proofs per 10-minute bin', label: 'proofs a bin' }));
    S.readout = { set: at };
    return c;
  }
  function healthTable(P, m) {
    var rows = m.bins.map(function (t, i) {
      var vb = m.verdict_bins[i];
      var pr = m.proofs.reduce(function (n, p) { return n + (Number(p.counts[i]) || 0); }, 0);
      var runs = m.lanes.filter(function (l) { return l.marks.indexOf(i) >= 0 || l.errs.indexOf(i) >= 0; }).map(function (l) { return l.name; }).join(', ');
      var t1 = Number(t) + m.bin_ms;
      var marks = m.faults.filter(function (f) { return f.t_ms >= t && f.t_ms < t1; }).map(function (f) { return 'fault ' + hhmm(f.t_ms); })
        .concat(m.fixes.filter(function (f) { return f.t_ms >= t && f.t_ms < t1; }).map(function (f) { return 'fixed ' + hhmm(f.t_ms); }));
      return [hhmm(t), vb ? VERDICT_WORD[str(vb)] : 'no record', m.hasSigs ? String(m.signed[i]) : '', m.hasSigs ? String(m.refused[i]) : '', String(pr), runs, marks.join(', ')];
    });
    var t = P.table(doc, { caption: 'Health, ' + m.n + ' bins', cols: ['Time', 'Verdict', 'Signed', 'Refused', 'Proofs', 'Loop runs', 'Faults · fixes'], rows: rows });
    t.setAttribute('data-sys', 'health-table');
    return t;
  }

  // ══════════════════════════════════════════════════════════════════════
  // Signing tab
  // ══════════════════════════════════════════════════════════════════════
  function spanMs() { var s = SPANS.filter(function (x) { return x[0] === S.span; })[0] || SPANS[0]; return s[2]; }
  function showAccounts() { return !!(S.prefs && S.prefs.show_accounts); }
  function standDown() {
    var rows = O() ? O().rows() : [];
    return rows.some(function (r) { return r.hold && typeof r.hold === 'object' && r.hold.scope === 'stand_down'; }) ? rows : null;
  }
  function drawSigning(host) {
    var rows = standDown();
    if (rows) ordersByState(host, rows);
    queueCard(host);
    var g = host.appendChild(el('div', 'grid3'));
    resultsCard(g);
    lastHourCard(g);
  }
  /* After a Stand down: all 14 Orders in one list by state, each with its room (Y1 2b). */
  function ordersByState(host, rows) {
    var p = host.appendChild(card('Orders' + SEP + rows.length, { key: 'orders', hint: 'now' }));
    var dl = p.appendChild(el('div', 'pnl-b')).appendChild(el('dl', 'kv'));
    // The strip's own state words (lower case; a block says what blocks it).
    var groups = [['holding', 'holding'], ['running', 'running']];
    rows.forEach(function (r) {
      if (r.hold || str(r.state) !== 'blocked') return;
      var w = 'blocked by ' + str(r.blocked_by || '…');
      if (!groups.some(function (g) { return g[1] === w; })) groups.push(['blocked', w]);
    });
    groups.forEach(function (s) {
      var of = rows.filter(function (r) { return (r.hold ? 'holding' : str(r.state)) === s[0] && (s[0] !== 'blocked' || 'blocked by ' + str(r.blocked_by || '…') === s[1]); });
      if (!of.length) return;
      dl.appendChild(el('dt', null, s[1] + SEP + of.length));
      var dd = dl.appendChild(el('dd'));
      ['military', 'industry', 'system'].forEach(function (room) {
        var mine = of.filter(function (r) { return str(r.room) === room; });
        if (!mine.length) return;
        var line = dd.appendChild(el('span', 'rm'));
        line.setAttribute('data-state', s[0]);
        line.setAttribute('data-room', room);
        line.textContent = ROOM_WORD[room] + ' ' + mine.map(baseName).join(SEP);
        var kept = mine.filter(function (r) { return r.hold && r.hold.scope !== 'stand_down'; });
        if (kept.length) {
          var h = kept[0].hold;
          dd.appendChild(el('span', 'hint', '(held by ' + str(h.by || 'YOU').toLowerCase() + (h.at_ms ? ' ' + hhmm(h.at_ms) : '') + ', stays held)'));
        }
        dd.appendChild(el('br'));
      });
    });
  }
  function queueCard(host) {
    var rows = queueRows(S.tx, S.names);
    var st = model(S.reads.status);
    var hint = S.tx && S.tx.queue_error ? 'signer not answering' : 'now' + (st.link ? SEP + st.link : '');
    var p = host.appendChild(card('Queue' + SEP + rows.length, { key: 'queue', hint: hint }));
    if (!rows.length) { p.appendChild(el('p', 'xs hint', 'nothing queued')); return; }
    var accounts = showAccounts();
    var t = p.appendChild(el('table', 'tbl dense'));
    t.setAttribute('aria-label', 'Queue');
    var hr = t.appendChild(el('thead')).appendChild(el('tr'));
    ['#', 'Plan', 'Actor'].concat(accounts ? ['Signs as'] : [], ['State']).forEach(function (w) { hr.appendChild(el('th', null, w)).setAttribute('scope', 'col'); });
    var ctl = hr.appendChild(el('th', 'r'));
    ctl.setAttribute('scope', 'col');
    ctl.appendChild(el('span', 'sr', 'Move'));
    var tb = t.appendChild(el('tbody'));
    var movable = rows.filter(function (r) { return r.moves; });
    rows.forEach(function (r) {
      var tr = tb.appendChild(el('tr'));
      tr.setAttribute('data-tx', r.id);
      tr.appendChild(el('td', null, r.n));
      tr.appendChild(el('td', null, r.plan));
      var a = tr.appendChild(el('td', 'act'));
      a.appendChild(el('span', 'nw', r.actor[0] + (r.actor[1] ? ' ' + r.actor[1] : '')));
      if (accounts) tr.appendChild(el('td', null, r.as));
      tr.appendChild(el('td', null, r.state));
      var c = tr.appendChild(el('td', 'r'));
      if (r.state === 'signing') return;
      if (r.moves) {
        var i = movable.indexOf(r);
        if (i > 0) c.appendChild(mutate('↑', 'Move ' + r.plan + ' up', 'move_up', r));
        if (i < movable.length - 1) c.appendChild(mutate('↓', 'Move ' + r.plan + ' down', 'move_down', r));
      }
      c.appendChild(mutate('Cancel', 'Cancel ' + r.plan, 'cancel', r));
    });
  }
  function mutate(text, label, op, r) {
    var b = btn('lb', text);
    b.setAttribute('aria-label', label);
    b.setAttribute('data-op', op);
    b.addEventListener('click', function () {
      invoke('mcp_tx_mutate', { op: op, id: r.id }).then(function () { return readSigning(); }, function () { return readSigning(); }).then(draw);
    });
    return b;
  }
  function spanPicker() {
    var wrap = el('span', 'rel');
    var cur = SPANS.filter(function (x) { return x[0] === S.span; })[0] || SPANS[0];
    var b = wrap.appendChild(btn('pick', cur[1] + ' '));
    b.appendChild(el('span', 'opn', '▾'));
    b.setAttribute('aria-haspopup', 'menu');
    b.setAttribute('aria-expanded', 'false');
    b.setAttribute('aria-label', 'Window, ' + cur[1] + ', menu');
    b.addEventListener('click', function () {
      openMenu(b, SPANS.map(function (x) {
        return { label: x[1], radio: true, on: x[0] === S.span, run: function () { S.span = x[0]; S.shown = 5; readSigning().then(draw); } };
      }), wrap);
    });
    return wrap;
  }
  function agentGroups(lines) {
    var mine = (lines || []).filter(function (l) { return l && l.actor === 'AGENT' && !l.tally; });
    var sent = mine.filter(function (l) { return (l.door && l.door.kind === 'room') || /\bposted\b/.test(str(l.words)); });
    var changed = mine.filter(function (l) { return sent.indexOf(l) < 0 && l.block == null; });
    return { all: mine, sent: sent, changed: changed };
  }
  function resultsCard(host) {
    var all = signed(S.lines);
    var c = counts(all);
    var keys = ['ALL', 'YOU', 'AGENT', 'ORDER'].concat(c.GUILD ? ['GUILD'] : []);
    if (keys.indexOf(S.by) < 0) S.by = 'ALL';
    var shown = S.by === 'ALL' ? all : all.filter(function (l) { return l.actor === S.by; });
    var picks = Object.keys(S.pick).filter(function (k) { return S.pick[k]; });
    if (S.by === 'ORDER' && picks.length) shown = shown.filter(function (l) { return picks.indexOf(str(l.order)) >= 0; });
    var range = S.from ? hhmm(S.from) + '–' + hhmm(S.to) : '';
    var p = host.appendChild(card('Results', { key: 'results', cls: 'span2', hint: range + SEP + 'now' }));
    p.querySelector('.pnl-h').appendChild(spanPicker());
    var b = p.appendChild(el('div', 'pnl-b'));
    var row = b.appendChild(el('div', 'rowx'));
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', 'Show');
    var seg = row.appendChild(el('div', 'seg xs'));
    seg.setAttribute('role', 'radiogroup');
    seg.setAttribute('aria-label', 'By');
    var W = (window.FeedLine && window.FeedLine.ACTOR_WORD) || { YOU: 'You', AGENT: 'Agent', ORDER: 'Order', GUILD: 'Guild' };
    keys.forEach(function (k, i) {
      var x = seg.appendChild(btn(S.by === k ? 'on' : null, (k === 'ALL' ? 'All' : W[k]) + ' '));
      x.appendChild(el('span', 'hint', String(c[k] || 0)));
      x.setAttribute('role', 'radio');
      x.setAttribute('data-by', k);
      x.setAttribute('aria-checked', S.by === k ? 'true' : 'false');
      x.tabIndex = S.by === k ? 0 : -1;
      x.addEventListener('click', function () { setBy(k); });
      x.addEventListener('keydown', function (e) {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        e.preventDefault();
        setBy(keys[(i + (e.key === 'ArrowRight' ? 1 : keys.length - 1)) % keys.length], true);
      });
    });
    var ks = Object.keys(c.per).sort(function (x, y) { return c.per[y] - c.per[x]; });
    if (ks.length) {
      var g2 = row.appendChild(el('div', 'seg xs'));
      g2.setAttribute('role', 'group');
      g2.setAttribute('aria-label', 'Order');
      var off = S.by === 'AGENT' || S.by === 'YOU' || S.by === 'GUILD';
      ks.forEach(function (k) {
        var t = g2.appendChild(btn(S.pick[k] ? 'on' : null, k + ' '));
        t.appendChild(el('span', 'hint', String(c.per[k])));
        t.setAttribute('aria-pressed', S.pick[k] ? 'true' : 'false');
        t.setAttribute('data-pick', k);
        if (off) { t.setAttribute('aria-disabled', 'true'); t.classList.add('na'); return; }
        t.addEventListener('click', function () { S.pick[k] = !S.pick[k]; if (S.pick[k]) S.by = 'ORDER'; draw(); });
      });
    }
    // By Agent: what the agent did before what it signed (Y1 2).
    if (S.by === 'AGENT') {
      var ag = agentGroups(S.lines);
      var line = b.appendChild(el('p', 'sm'));
      line.setAttribute('data-sys', 'agent-acts');
      line.appendChild(el('span', 'sec', 'Agent' + SEP + ag.all.length + ' acts' + SEP + (c.AGENT || 0) + ' signed'));
      if (range) { line.appendChild(doc.createTextNode(' ')); line.appendChild(el('span', 'hint', range)); }
      [['sent', 'Sent to others', ag.sent], ['changed', 'Settings changed', ag.changed]].forEach(function (gp) {
        if (!gp[2].length) return;
        b.appendChild(el('h3', 'lbl-s hint', gp[1] + SEP + gp[2].length)).setAttribute('data-sys', 'agent-' + gp[0]);
        if (window.FeedLine && window.FeedLine.list) {
          var f = window.FeedLine.list(gp[2], { doc: doc, label: gp[1] });
          f.setAttribute('role', 'group');
          b.appendChild(f);
        }
      });
      return;
    }
    var list = shown.slice(0, S.shown);
    if (!list.length) b.appendChild(el('p', 'xs hint', 'nothing signed'));
    else if (window.FeedLine && window.FeedLine.list) {
      var f = window.FeedLine.list(list, { doc: doc, label: 'Results' + SEP + range, arranged: true });
      f.setAttribute('role', 'log');
      var first = f.querySelector('.fl');
      if (first) first.classList.add('sel');
      b.appendChild(f);
    }
    if (shown.length > S.shown) {
      var more = b.appendChild(el('a', 'door', (shown.length - S.shown) + ' more '));
      more.href = 'javascript:void(0)';
      more.setAttribute('data-more', '');
      more.appendChild(el('span', 'opn', '›'));
      more.addEventListener('click', function (e) { e.preventDefault(); S.shown += 20; draw(); });
    }
  }
  /* Last hour: the same tally as bars (Y1 2 note 3): one row per Order, then Agent,
   * You, Refused last. A bar is 2 chart px a signature, capped to the card. */
  function lastHourCard(host) {
    var all = signed(S.lines), c = counts(all);
    var ref = refusedLines(S.lines).length;
    var p = host.appendChild(card(S.span === '1h' ? 'Last hour' : (SPANS.filter(function (x) { return x[0] === S.span; })[0] || SPANS[0])[1], { key: 'lasthour', hint: 'signed, by Order' }));
    var b = p.appendChild(el('div', 'pnl-b'));
    var P = K();
    var orders = Object.keys(c.per).sort(function (x, y) { return c.per[y] - c.per[x]; });
    var rows = orders.map(function (k) { return [k, c.per[k], 'v-fl', '']; })
      .concat([['Agent', c.AGENT || 0, 'v-fsc', ' sec'], ['You', c.YOU || 0, 'v-fy', ' you'], ['Refused', ref, 'v-fw', ' warn']]);
    var sentence = 'Signatures in the ' + (S.span === '1h' ? 'last hour' : 'window') + (S.from ? ', ' + hhmm(S.from) + ' to ' + hhmm(S.to) : '') + ': Order ' + (c.ORDER || 0) +
      (orders.length ? ', ' + orders.map(function (k) { return k + ' ' + c.per[k]; }).join(', ') : '') + '; Agent ' + (c.AGENT || 0) + '; You ' + (c.YOU || 0) + '; ' + c.ALL + ' signed; refused ' + ref + '.';
    if (!P) { b.appendChild(el('p', 'xs', sentence)); return; }
    var GUT = 58, max = 1;
    rows.forEach(function (r) { max = Math.max(max, r[1]); });
    var per = Math.min(2, 100 / max);
    var ch = P.chart(doc, { w: GUT + 120, h: rows.length * 10 + 4, label: sentence });
    ch.el.setAttribute('data-sys', 'lasthour-chart');
    rows.forEach(function (r, i) {
      var y = 2 + i * 10, len = r[1] ? Math.max(1, Math.round(r[1] * per)) : 0;
      if (len) ch.svg.rect(GUT, y + 1, len, 6, r[2]);
      ch.lab(r[0], GUT - 3, y + 4, 'rm xs' + r[3]).setAttribute('data-bar', r[0]);
      ch.lab(String(r[1]), GUT + len + 2, y + 4, 'm xs');
    });
    b.appendChild(ch.el);
  }
  function setBy(k, focus) {
    S.by = k;
    save(BY_KEY, k);
    draw();
    if (focus && S.host) { var b = S.host.querySelector('[data-by="' + k + '"]'); if (b) b.focus(); }
  }

  // ══════════════════════════════════════════════════════════════════════
  // Settings tab
  // ══════════════════════════════════════════════════════════════════════
  function drawSettings(host) {
    var g = host.appendChild(el('div', 'grid2 sys-settings-layout'));
    var left = g.appendChild(el('div', 'col'));
    S.listHost = left;
    S.tkHost = g.appendChild(el('div', 'col'));
    S.tkHost.setAttribute('data-sys', 'ticket-col');
    drawSettingsList();
    if (S.open) openSetting(S.open, { keepFocus: !S.want });
    if (S.want) {
      var w = S.want;
      S.want = null;
      var f = w === 'protect' || w === 'accounts' ? S.listHost.querySelector('[data-set="' + w + '"] [role="switch"]')
        : w === 'doctrine' ? S.listHost.querySelector('[data-set="doctrine"] a.door') : null;
      if (f) { try { f.focus(); } catch (e) { /* not drawn */ } }
    }
  }
  function drawSettingsList() {
    var host = S.listHost;
    if (!host) return;
    host.textContent = '';
    if (host.parentNode) host.parentNode.classList.toggle('sys-editing', !!S.open);
    var rows = settingsRows({ cfg: S.cfg, routes: S.routes, prices: S.prices, protect: S.protect, prefs: S.prefs, status: S.reads.status, orders: O() ? O().rows() : [] });
    var p = host.appendChild(card('Settings' + SEP + rows.length, { key: 'settings', hint: 'this machine' }));
    var list = p.appendChild(el('div'));
    list.setAttribute('role', 'list');
    list.setAttribute('aria-label', 'Settings, ' + rows.length);
    list.setAttribute('data-sys', 'settings');
    rows.forEach(function (r) {
      var row = list.appendChild(el('div', 'row' + (S.open === r.key ? ' sel' : '')));
      row.setAttribute('role', 'listitem');
      row.setAttribute('data-set', r.key);
      var who = row.appendChild(el('span', 'who'));
      who.appendChild(el('span', 't', r.title));
      var s2 = who.appendChild(el('span', 's2'));
      s2.id = newId('s2');
      if (Array.isArray(r.value)) {
        r.value.forEach(function (x, i) {
          if (i) s2.appendChild(doc.createTextNode(SEP));
          put(s2, [str(x.name || x.item) + ' ' + fmt(x.alpha) + ' ', el('span', 'cur', 'α')]);
        });
      } else s2.textContent = r.value;
      if (r.ctl === 'edit') {
        var e = row.appendChild(btn('lb', 'Edit '));
        e.appendChild(el('span', 'opn', '▸'));
        e.setAttribute('aria-label', 'Edit ' + r.title);
        e.setAttribute('aria-expanded', S.open === r.key ? 'true' : 'false');
        e.setAttribute('data-edit', r.key);
        if (r.na) { e.setAttribute('aria-disabled', 'true'); e.classList.add('na'); return; }
        e.addEventListener('click', function () { if (S.open === r.key) closeSetting(true); else openSetting(r.key); });
      } else if (r.ctl === 'door') {
        row.appendChild(doorTo('Doctrine', 'Open Military, Doctrine', openDoctrine));
      } else {
        var t = row.appendChild(tog(!!r.on, r.title, r.na));
        t.setAttribute('aria-describedby', s2.id);
        t.setAttribute('data-switch', r.key);
        if (!r.na) onPress(t, function () { flip(r.key, !r.on); });
      }
    });
    var account = host.appendChild(el('section', 'sys-game-account'));
    account.appendChild(el('h3', null, 'Game account'));
    account.appendChild(el('p', 'hint', 'Profile, transfers, devices and sign-in recovery are managed in the game window.'));
    var open = account.appendChild(btn('btn', 'Open game account'));
    open.setAttribute('data-open-game-account', '');
    var accountStatus=account.appendChild(el('p','hint')); accountStatus.setAttribute('role','status');
    open.addEventListener('click', function () {
      if(open.disabled) return;
      open.disabled=true; accountStatus.textContent='';
      invoke('desktop_account_open').then(function () { accountStatus.textContent='Continue in the game window.'; }, function () {
        accountStatus.textContent='Could not open the game account. Try again.';
      }).finally(function () { open.disabled=false; });
    });
    // One result slot for the list's life: a redraw moves it, never empties it.
    if (!S.setSlot) S.setSlot = el('div', 'sys-res');
    S.slot = p.appendChild(S.setSlot);
  }
  /* Military's Doctrine tab (r24 5M's stub: Raid's posture, until T1). */
  function openDoctrine() {
    var C = window.Command;
    if (C && C.go) C.go('military', 'doctrine');
  }
  /* A one-value switch on its row writes at once; its result line carries Undo. */
  function flip(key, on) {
    var p;
    if (key === 'protect') p = invoke('mcp_protect_set', { protect_own: on }).then(function (d) { S.protect = d || { protect_own: on }; return PROTECT_TITLE + ' ' + (on ? 'on' : 'off'); });
    else p = invoke('mcp_ui_prefs_set', { show_accounts: on }).then(function (d) { S.prefs = d || { show_accounts: on }; return 'Show accounts ' + (on ? 'on' : 'off'); });
    return p.then(function (words) {
      drawSettingsList();
      // The result line takes focus (the Ticket's rule) and holds Undo.
      result({ words: words, undo: function () { return flip(key, !on).then(function () { return null; }); } });
    }, function (e) { failLine((key === 'protect' ? PROTECT_TITLE : 'Show accounts') + ' not changed' + SEP + errWords(e)); });
  }
  function closeSetting(focusEdit) {
    var was = S.open;
    S.open = null;
    var T = Tk();
    if (T && T.current && S.tkHost && S.tkHost.contains(T.current.root)) T.current.close('cancel');
    if (S.tkHost) S.tkHost.textContent = '';
    drawSettingsList();
    if (focusEdit && was) { var e = S.listHost && S.listHost.querySelector('[data-edit="' + was + '"]'); if (e) e.focus(); }
  }
  function openSetting(key, o) {
    o = o || {};
    S.open = key;
    drawSettingsList();
    var host = S.tkHost;
    if (!host) return;
    host.textContent = '';
    var T = Tk();
    if (T && T.current && T.current.root && !host.contains(T.current.root) && S.host && S.host.contains(T.current.root)) T.current.close('replaced');
    var focusIn = function (n) { if (!o.keepFocus && n) { try { n.focus(); } catch (e) { /* fine */ } } };
    var box;
    if (key === 'engine') return engineTicket(host, o);
    if (key === 'access') return accessTicket(host, o);
    if (key === 'policies') return policiesTicket(host, o);
    if (key === 'notifications') { box = drawRoutes(host); focusIn(box.querySelector('[tabindex="0"]')); }
    else if (key === 'prices') { box = drawPrices(host); focusIn(box.querySelector('input')); }
    else if (key === 'input') { box = drawInput(host); focusIn(box.querySelector('[aria-checked="true"]')); }
    if (box) {
      box.classList.add('you');
      box.setAttribute('data-ticket', key);
      box.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !S.menu) { e.preventDefault(); e.stopPropagation(); closeSetting(true); } });
    }
  }
  function ticketHint(t) {
    var h = t && t.root && t.root.querySelector('.pnl-h .hint');
    if (h) h.insertBefore(doc.createTextNode('this machine'), h.firstChild);
    if (t && t.root) t.root.setAttribute('data-setting', S.open || '');
  }
  function onTicketClose(why) {
    if (why === 'replaced') return;
    var was = S.open;
    S.open = null;
    if (S.tkHost) S.tkHost.textContent = '';
    drawSettingsList();
    if (why === 'cancel' && was) { var e = S.listHost && S.listHost.querySelector('[data-edit="' + was + '"]'); if (e) e.focus(); }
  }
  function cfgSet(domain, payload) { return invoke('mcp_config_set', { domain: domain, payload: payload }); }
  function stepper(label, get, set, o) {
    o = o || {};
    var f = el('div', 'fld');
    var lid = newId('lab');
    var lab = f.appendChild(el('label', null, label));
    lab.id = lid;
    var row = f.appendChild(el('span', 'rowx g8'));
    var s = row.appendChild(el('span', 'inp stp'));
    var v = s.appendChild(el('span', 'val', String(get())));
    v.setAttribute('role', 'spinbutton');
    v.setAttribute('aria-labelledby', lid);
    v.setAttribute('aria-valuenow', String(get()));
    if (o.min != null) v.setAttribute('aria-valuemin', String(o.min));
    if (o.max != null) v.setAttribute('aria-valuemax', String(o.max));
    v.tabIndex = 0;
    v.setAttribute('data-field', o.key || label);
    var was = row.appendChild(el('span', 'xs hint'));
    function setTo(n) {
      n = Math.max(o.min == null ? 1 : o.min, Math.min(o.max == null ? 64 : o.max, n));
      set(n);
      v.textContent = String(n);
      v.setAttribute('aria-valuenow', String(n));
      was.textContent = n !== o.was ? 'was ' + o.was : '';
      if (was.textContent) { was.id = was.id || newId('was'); v.setAttribute('aria-describedby', was.id); } else v.removeAttribute('aria-describedby');
      if (o.onChange) o.onChange();
    }
    [['−', -1, 'down'], ['+', 1, 'up']].forEach(function (d) {
      var b = s.appendChild(btn('lb', d[0]));
      b.setAttribute('aria-label', label + ' ' + d[2]);
      b.tabIndex = -1;
      b.addEventListener('click', function () { setTo(get() + d[1]); });
    });
    v.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowUp' || e.key === 'ArrowRight') { e.preventDefault(); setTo(get() + 1); }
      else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') { e.preventDefault(); setTo(get() - 1); }
    });
    return f;
  }
  function segField(label, opts, get, set, onChange) {
    var f = el('div', 'fld');
    var lid = newId('lab');
    f.appendChild(el('label', null, label)).id = lid;
    var seg = f.appendChild(el('div', 'seg sm'));
    seg.setAttribute('role', 'radiogroup');
    seg.setAttribute('aria-labelledby', lid);
    var bs = opts.map(function (o, i) {
      var b = seg.appendChild(btn(null, o[1]));
      b.setAttribute('role', 'radio');
      b.setAttribute('data-value', o[0]);
      b.addEventListener('click', function () { pick(o[0], false); });
      b.addEventListener('keydown', function (e) {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        e.preventDefault();
        pick(opts[(i + (e.key === 'ArrowRight' ? 1 : opts.length - 1)) % opts.length][0], true);
      });
      return b;
    });
    function paint() {
      bs.forEach(function (b) {
        var on = b.getAttribute('data-value') === get();
        b.classList.toggle('on', on);
        b.setAttribute('aria-checked', on ? 'true' : 'false');
        b.tabIndex = on ? 0 : -1;
      });
    }
    function pick(v, focus) {
      set(v);
      paint();
      if (focus) bs.forEach(function (b) { if (b.getAttribute('data-value') === v) b.focus(); });
      if (onChange) onChange();
    }
    paint();
    return f;
  }
  function switchField(label, get, set, onChange) {
    var f = el('div', 'fld');
    var lid = newId('lab');
    f.appendChild(el('label', null, label)).id = lid;
    var t = f.appendChild(tog(get()));
    t.setAttribute('aria-labelledby', lid);
    t.setAttribute('data-field', label);
    var w = t.appendChild(el('span', null, get() ? 'on' : 'off'));
    onPress(t, function () {
      set(!get());
      t.classList.toggle('on', get());
      t.setAttribute('aria-checked', get() ? 'true' : 'false');
      w.textContent = get() ? 'on' : 'off';
      if (onChange) onChange();
    });
    return f;
  }
  function checkField(label, get, set, onChange) {
    var l = el('label', 'ckl');
    var b = l.appendChild(btn('ck'));
    b.setAttribute('role', 'checkbox');
    b.setAttribute('aria-checked', get() ? 'true' : 'false');
    b.setAttribute('data-field', label);
    var sp = l.appendChild(el('span', null, label));
    sp.id = newId('ck');
    b.setAttribute('aria-labelledby', sp.id);
    b.addEventListener('click', function (e) { e.preventDefault(); set(!get()); b.setAttribute('aria-checked', get() ? 'true' : 'false'); if (onChange) onChange(); });
    return l;
  }

  // ── Engine (Y1 3): the hashing engine on this machine ───────────────────
  var ENGINE_KEYS = [['enabled', 'Hashing'], ['engine', 'Engine'], ['difficulty_start', 'Start at difficulty'], ['max_concurrent', 'Proofs at once'], ['auto_tune', 'Auto-tune']];
  function engineOf(hc) {
    return { enabled: hc.enabled !== false, engine: str(hc.engine_pref || 'auto'), difficulty_start: num(hc.difficulty_start) || 1, max_concurrent: num(hc.max_concurrent) || 1, auto_tune: !!hc.auto_tune };
  }
  function engineWords(v) { return v.max_concurrent + ' proofs at once'; }
  function engineChange(was, v) {
    var ch = {};
    ENGINE_KEYS.forEach(function (k) { if (was[k[0]] !== v[k[0]]) ch[k[0]] = v[k[0]]; });
    return ch;
  }
  function changeWords(ch) {
    var out = [];
    if ('enabled' in ch) out.push('hashing ' + (ch.enabled ? 'on' : 'off'));
    if ('engine' in ch) out.push(ch.engine === 'auto' ? 'Auto' : ch.engine.toUpperCase());
    if ('max_concurrent' in ch) out.push(ch.max_concurrent + ' proofs at once');
    if ('difficulty_start' in ch) out.push('start at difficulty ' + ch.difficulty_start);
    if ('auto_tune' in ch) out.push('auto-tune ' + (ch.auto_tune ? 'on' : 'off'));
    return out.join(SEP);
  }
  function engineTicket(host) {
    var T = Tk(), hc = S.cfg && S.cfg.hash;
    if (!T || !T.local || !hc) return null;
    var was = engineOf(hc), v = engineOf(hc);
    var total = mhs(S.reads.status);
    return T.local(host, {
      act: 'edit', title: 'Engine', grid: false, slot: function () { return S.slot; },
      fields: function (box, t) {
        var up = function () { t.update(); };
        var r1 = box.appendChild(el('div', 'grid2'));
        r1.appendChild(switchField('Hashing', function () { return v.enabled; }, function (x) { v.enabled = x; }, up));
        r1.appendChild(segField('Engine', [['auto', 'Auto'], ['gpu', 'GPU'], ['cpu', 'CPU']], function () { return v.engine; }, function (x) { v.engine = x; }, up));
        var r2 = box.appendChild(el('div', 'grid2'));
        r2.appendChild(stepper('Start at difficulty', function () { return v.difficulty_start; }, function (x) { v.difficulty_start = x; }, { min: 1, max: 64, was: was.difficulty_start, key: 'difficulty_start', onChange: up }));
        r2.appendChild(stepper('Proofs at once', function () { return v.max_concurrent; }, function (x) { v.max_concurrent = x; }, { min: 1, max: 64, was: was.max_concurrent, key: 'max_concurrent', onChange: up }));
        box.appendChild(checkField('Auto-tune from solve history', function () { return v.auto_tune; }, function (x) { v.auto_tune = x; }, up));
      },
      preview: function () {
        var ch = engineChange(was, v);
        var eff = [];
        if ('max_concurrent' in ch) {
          eff.push({ label: 'Proofs at once', value: [{ val: was.max_concurrent + ' → ' + v.max_concurrent }] });
          if (total != null) {
            var a = Math.round(total / was.max_concurrent * 10) / 10, b = Math.round(total / v.max_concurrent * 10) / 10;
            eff.push({ label: 'Each proof', value: [{ val: a + ' → ' + b, unit: 'MH/s' }, ' of ', { val: String(total), unit: 'MH/s' }] });
          }
        }
        ENGINE_KEYS.forEach(function (k) {
          if (k[0] === 'max_concurrent' || !(k[0] in ch)) return;
          var f = function (x) { return typeof x === 'boolean' ? (x ? 'on' : 'off') : (k[0] === 'engine' ? (x === 'auto' ? 'Auto' : str(x).toUpperCase()) : String(x)); };
          eff.push({ label: k[1], value: [{ val: f(was[k[0]]) + ' → ' + f(v[k[0]]) }] });
        });
        var words = changeWords(ch);
        return { effect: eff, signs: 'none', plan: ['Save Engine'], tail: words || null, na: !words };
      },
      apply: function () {
        var ch = engineChange(was, v);
        var back = {};
        Object.keys(ch).forEach(function (k) { back[k] = was[k]; });
        return cfgSet('hash', ch).then(function () {
          refreshSettings();
          return { words: 'Engine' + SEP + (changeWords(ch) || engineWords(v)), undo: function () {
            return cfgSet('hash', back).then(function () { refreshSettings(); return { words: 'Engine' + SEP + changeWords(back), redo: function () { return cfgSet('hash', ch).then(function () { refreshSettings(); return null; }); } }; });
          } };
        });
      },
      focus: '[data-field="max_concurrent"]',
      onOpen: function (t) { ticketHint(t); },
      onClose: onTicketClose,
    });
  }
  // ── Access (Y1 3): the web board and the agent link ─────────────────────
  function accessTicket(host) {
    var T = Tk(), wb = S.cfg && S.cfg.web_board;
    if (!T || !T.local || !wb) return null;
    var was = !!wb.enabled, v = { on: was };
    return T.local(host, {
      act: 'edit', title: 'Access', slot: function () { return S.slot; },
      fields: function (box, t) {
        box.appendChild(switchField('Web board', function () { return v.on; }, function (x) { v.on = x; }, function () { t.update(); }));
        var ag = agentWords(S.reads.status);
        if (ag) { var f = box.appendChild(el('div', 'fld')); f.appendChild(el('label', null, 'Agent link')); f.appendChild(el('span', 's2', ag)); }
        if (was && wb.url) {
          var f2 = box.appendChild(el('div', 'fld'));
          f2.appendChild(el('label', null, 'Web board address'));
          var r = f2.appendChild(el('span', 'rowx g8'));
          r.appendChild(el('code', 'id', str(wb.url).replace(/(token=)[^&]+/, '$1' + '•'.repeat(24))));
          var cp = r.appendChild(btn('lb', 'Copy'));
          cp.setAttribute('aria-label', 'Copy the web board address');
          cp.addEventListener('click', function () { try { navigator.clipboard.writeText(str(wb.url)); } catch (e) { /* none */ } cp.textContent = 'Copied'; });
        }
      },
      preview: function () {
        var eff = [];
        if (v.on !== was) eff.push({ label: 'Web board', value: [{ val: (was ? 'on' : 'off') + ' → ' + (v.on ? 'on' : 'off') }] });
        if (v.on && wb.bind) eff.push({ label: 'Reachable at', value: [{ val: str(wb.bind) + (wb.port ? ':' + wb.port : '') }] });
        return { effect: eff, signs: 'none', plan: ['Save Access'], tail: v.on !== was ? 'web board ' + (v.on ? 'on' : 'off') : null, na: v.on === was };
      },
      apply: function () {
        var on = v.on;
        return cfgSet('web_board', { enabled: on }).then(function () {
          refreshSettings();
          return { words: 'Access' + SEP + 'web board ' + (on ? 'on' : 'off'), undo: function () {
            return cfgSet('web_board', { enabled: !on }).then(function () { refreshSettings(); return { words: 'Access' + SEP + 'web board ' + (!on ? 'on' : 'off') }; });
          } };
        });
      },
      onOpen: function (t) { ticketHint(t); },
      onClose: onTicketClose,
    });
  }
  // ── Policies (Y1 3): agent cards, agent posts as you, Command opens itself ──
  function policiesTicket(host) {
    var T = Tk(), pol = S.cfg && S.cfg.policies;
    if (!T || !T.local || !pol) return null;
    var names = Object.keys(pol).sort(), was = {}, v = {};
    names.forEach(function (k) { was[k] = !!(pol[k] && pol[k].enabled); v[k] = was[k]; });
    function changed() { return names.filter(function (k) { return was[k] !== v[k]; }); }
    function words(list, from) { return list.map(function (k) { return policyWord(k) + ' ' + (from[k] ? 'on' : 'off'); }).join(SEP); }
    return T.local(host, {
      act: 'edit', title: 'Policies', slot: function () { return S.slot; },
      fields: function (box, t) {
        names.forEach(function (k) { box.appendChild(checkField(policyWord(k), function () { return v[k]; }, function (x) { v[k] = x; }, function () { t.update(); })); });
      },
      preview: function () {
        var ch = changed();
        return { effect: ch.map(function (k) { return { label: policyWord(k), value: [{ val: (was[k] ? 'on' : 'off') + ' → ' + (v[k] ? 'on' : 'off') }] }; }),
          signs: 'none', plan: ['Save Policies'], tail: ch.length ? words(ch, v) : null, na: !ch.length };
      },
      apply: function () {
        var ch = changed(), after = Object.assign({}, v);
        var write = function (list, from) { return list.reduce(function (p, k) { return p.then(function () { return cfgSet('policy', { name: k, enabled: from[k] }); }); }, Promise.resolve()); };
        return write(ch, after).then(function () {
          refreshSettings();
          return { words: 'Policies' + SEP + words(ch, after), undo: function () { return write(ch, was).then(function () { refreshSettings(); return { words: 'Policies' + SEP + words(ch, was) }; }); } };
        });
      },
      onOpen: function (t) { ticketHint(t); },
      onClose: onTicketClose,
    });
  }
  function refreshSettings() { return readSettings().then(function () { if (S.tab === 'settings') drawSettingsList(); }); }

  // ── Notifications (B14:3): the routing table is its Ticket ──────────────
  function routeSet(rowKey, args) {
    return invoke('mcp_notify_route_set', Object.assign({ row: rowKey }, args)).then(function (d) {
      if (d) S.routes = d;
      S.saved = true;
      drawSettingsList();
      redrawOpen();
    }, function (e) { failLine(errWords(e)); });
  }
  function redrawOpen() { if (S.open && S.tkHost) { var k = S.open; openSetting(k, { keepFocus: true }); } }
  function cueLabel(id) {
    if (!id) return 'none';
    var c = ((S.routes && S.routes.cues) || []).filter(function (x) { return x.id === id; })[0];
    return c ? str(c.label) : str(id);
  }
  function drawRoutes(host) {
    var d = S.routes || { rows: [], groups: [], dests: [] };
    var sounds = el('a', 'door');
    sounds.href = 'javascript:void(0)';
    put(sounds, ['Sounds ', el('span', 'opn', '›')]);
    sounds.addEventListener('click', function (e) { e.preventDefault(); invoke('open_terminal_card_new', { kind: 'sounds', params: {} }).catch(function (err) { failLine('Sound editor could not open' + SEP + errWords(err)); }); });
    var p = host.appendChild(card('Notifications', { key: 'notifications', hint: 'yours' + SEP + 'saved', tail: sounds }));
    var dests = d.dests && d.dests.length ? d.dests : ['os', 'alert', 'needs', 'feed', 'hud'];
    var scroll = p.appendChild(el('div', 'sys-route-scroll'));
    scroll.tabIndex = 0; scroll.setAttribute('role', 'region'); scroll.setAttribute('aria-label', 'Notification routing');
    var t = scroll.appendChild(el('table', 'tbl dense matrix nw'));
    t.setAttribute('role', 'grid');
    t.setAttribute('aria-label', 'Notifications');
    var hr = t.appendChild(el('thead')).appendChild(el('tr'));
    ['Channel'].concat(dests.map(function (k) { return DEST_WORDS[k] || k; }), ['Sound', 'Click opens']).forEach(function (w) { var th = hr.appendChild(el('th', null, w)); th.setAttribute('scope', 'col'); });
    var mth = hr.appendChild(el('th', 'r'));
    mth.setAttribute('scope', 'col');
    mth.appendChild(el('span', 'sr', 'Mute'));
    var cells = [];
    (d.groups || []).forEach(function (g, gi) {
      var tb = t.appendChild(el('tbody'));
      var gid = newId('g' + gi);
      tb.setAttribute('aria-labelledby', gid);
      var gr = tb.appendChild(el('tr', 'grp'));
      var gth = gr.appendChild(el('th', null, g));
      gth.colSpan = dests.length + 4;
      gth.setAttribute('scope', 'rowgroup');
      gth.id = gid;
      d.rows.filter(function (r) { return r.group === g; }).forEach(function (r) {
        var tr = tb.appendChild(el('tr'));
        tr.setAttribute('data-row', r.row);
        var th = tr.appendChild(el('th', 'rh', r.label));
        th.setAttribute('scope', 'row');
        var line = [];
        dests.forEach(function (k) {
          var c = (r.dests && r.dests[k]) || { on: false, allowed: false };
          var b = btn('ck');
          b.setAttribute('role', 'checkbox');
          b.setAttribute('aria-checked', c.on ? 'true' : 'false');
          b.setAttribute('data-dest', k);
          b.tabIndex = -1;
          var dis = !c.allowed || c.locked;
          if (dis) b.setAttribute('aria-disabled', 'true');
          b.setAttribute('aria-label', r.label + ', ' + DEST_WORDS[k] + (c.locked ? ', always on' : (!c.allowed ? ', not offered' : '')));
          if (!dis) b.addEventListener('click', function () { S.focus = { row: r.row, dest: k }; routeSet(r.row, { dest: k, on: !c.on }); });
          tr.appendChild(el('td')).appendChild(b);
          line.push(b);
        });
        cells.push(line);
        tr.appendChild(el('td')).appendChild(cuePicker(r));
        tr.appendChild(el('td', null, str(r.opens)));
        var mt = tr.appendChild(el('td', 'r'));
        if (r.mute_until_ms) {
          var um = mt.appendChild(btn('lb', 'Unmute' + SEP + hhmm(r.mute_until_ms)));
          um.setAttribute('aria-label', 'Unmute ' + r.label + ', muted until ' + hhmm(r.mute_until_ms));
          um.addEventListener('click', function () { routeSet(r.row, { dest: 'mute', minutes: 0 }); });
        } else {
          mt.appendChild(moreMenu(r.label, [{ label: 'Mute 1 h', run: function () { routeSet(r.row, { dest: 'mute', minutes: 60 }); } }]));
        }
      });
    });
    gridKeys(cells, d.rows);
    return p;
  }
  /* One tab stop (roving tabindex): arrows move cell to cell, Space toggles. */
  function gridKeys(cells, rows) {
    if (!cells.length) return;
    var fr = 0, fc = 0;
    if (S.focus && S.focus.row) {
      rows.forEach(function (r, i) { if (r.row === S.focus.row) fr = i; });
      fc = Math.max(0, ['os', 'alert', 'needs', 'feed', 'hud'].indexOf(S.focus.dest));
    }
    fr = Math.min(fr, cells.length - 1);
    cells[fr][fc].tabIndex = 0;
    cells.forEach(function (line, ri) {
      line.forEach(function (b, ci) {
        b.addEventListener('keydown', function (e) {
          var r = ri, c = ci;
          if (e.key === 'ArrowRight') c = Math.min(line.length - 1, ci + 1);
          else if (e.key === 'ArrowLeft') c = Math.max(0, ci - 1);
          else if (e.key === 'ArrowDown') r = Math.min(cells.length - 1, ri + 1);
          else if (e.key === 'ArrowUp') r = Math.max(0, ri - 1);
          else if (e.key === ' ') { e.preventDefault(); b.click(); return; }
          else return;
          e.preventDefault();
          b.tabIndex = -1;
          var n = cells[r][c];
          n.tabIndex = 0;
          n.focus();
          S.focus = { row: rows[r].row, dest: n.getAttribute('data-dest') };
        });
      });
    });
    if (S.focus && S.focus.row) { try { cells[fr][fc].focus(); } catch (e) { /* not drawn */ } }
  }
  function cuePicker(r) {
    var wrap = el('span', 'rel');
    var b = wrap.appendChild(btn('pick', cueLabel(r.cue) + ' '));
    b.appendChild(el('span', 'opn', '▾'));
    b.setAttribute('aria-haspopup', 'menu');
    b.setAttribute('aria-expanded', 'false');
    b.setAttribute('aria-label', r.label + ', Sound, ' + cueLabel(r.cue));
    b.addEventListener('click', function () {
      openMenu(b, [{ id: null, label: 'none' }].concat((S.routes && S.routes.cues) || []).map(function (c) {
        return { label: c.label, radio: true, on: c.id === (r.cue || null), run: function () { routeSet(r.row, { dest: 'sound', cue: c.id }); } };
      }), wrap);
    });
    return wrap;
  }

  // ── Input: Press-and-hold acts, read by Ticket.hold ─────────────────────
  var HOLD_MODES = [['hold', 'Press and hold 1 s'], ['confirm', 'Press, then confirm']];
  function setHoldMode(k) {
    var was = holdMode();
    var s = store();
    try { if (s) { if (k === 'confirm') s.setItem(INPUT_KEY, 'confirm'); else s.removeItem(INPUT_KEY); } } catch (e) { /* this browser keeps none */ }
    drawSettingsList();
    redrawOpen();
    var w = HOLD_MODES.filter(function (m) { return m[0] === k; })[0][1];
    if (was !== k) result({ words: 'Press-and-hold acts' + SEP + w, undo: function () { setHoldMode(was); return null; } });
    var b = S.host && S.host.querySelector('[data-hold-mode="' + k + '"]');
    if (b) b.focus();
  }
  function drawInput(host) {
    var p = host.appendChild(card('Input', { key: 'input' }));
    var b = p.appendChild(el('div', 'pnl-b'));
    var rx = b.appendChild(el('div', 'rowx'));
    var lab = rx.appendChild(el('span', 'lbl-s hint', 'Press-and-hold acts'));
    lab.id = newId('hold');
    var seg = rx.appendChild(el('div', 'seg'));
    seg.setAttribute('role', 'radiogroup');
    seg.setAttribute('aria-labelledby', lab.id);
    var cur = holdMode();
    HOLD_MODES.forEach(function (m, i) {
      var x = seg.appendChild(btn(cur === m[0] ? 'on' : null, m[1]));
      x.setAttribute('role', 'radio');
      x.setAttribute('aria-checked', cur === m[0] ? 'true' : 'false');
      x.setAttribute('data-hold-mode', m[0]);
      x.tabIndex = cur === m[0] ? 0 : -1;
      x.addEventListener('click', function () { setHoldMode(m[0]); });
      x.addEventListener('keydown', function (e) {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        e.preventDefault();
        setHoldMode(HOLD_MODES[(i + 1) % HOLD_MODES.length][0]);
      });
    });
    return p;
  }

  // ── Prices: the board prices every Net uses ─────────────────────────────
  function priceSet(row, alpha) {
    var was = row.alpha == null ? null : Number(row.alpha);
    return invoke('mcp_board_prices_set', { item: str(row.item), alpha: alpha }).then(function (d) {
      if (d) S.prices = d;
      drawSettingsList();
      redrawOpen();
      result({ words: alpha == null ? str(row.name) + ' price cleared' : str(row.name) + ' priced ' + fmt(alpha) + ' α',
        undo: function () { return priceSet(row, was).then(function () { return null; }); } });
    }, function (e) { failLine(str(row.name) + ' price not set' + SEP + errWords(e)); });
  }
  function drawPrices(host) {
    var rows = (S.prices && S.prices.rows) || [];
    var p = host.appendChild(card('Prices' + SEP + rows.length, { key: 'prices' }));
    var t = p.appendChild(el('table', 'tbl dense'));
    t.setAttribute('aria-label', 'Prices');
    var hr = t.appendChild(el('thead')).appendChild(el('tr'));
    [['Item'], ['α', 'r'], ['Source'], ['Set']].forEach(function (h) { var th = hr.appendChild(el('th', h[1] || null, h[0])); th.setAttribute('scope', 'col'); });
    var tb = t.appendChild(el('tbody'));
    rows.forEach(function (r) {
      var tr = tb.appendChild(el('tr'));
      tr.setAttribute('data-item', str(r.item));
      var th = tr.appendChild(el('th', 'rh', r.name || r.item));
      th.setAttribute('scope', 'row');
      var a = tr.appendChild(el('td', 'r'));
      if (r.alpha != null) put(a, [fmt(r.alpha) + ' ', el('span', 'cur', 'α')]);
      var src = tr.appendChild(el('td', r.alpha == null ? 'hint' : null));
      src.textContent = r.alpha == null ? str(r.gap || '') : str(r.source || '') + (r.at_ms ? SEP + hhmm(r.at_ms) : '');
      var setc = tr.appendChild(el('td'));
      if (/^struct:/.test(str(r.item))) {
        setc = setc.appendChild(el('span', 'rowx'));
        var inp = setc.appendChild(el('input', 'inp'));
        inp.type = 'number';
        inp.min = '0';
        inp.step = '1';
        inp.value = r.alpha == null ? '' : String(r.alpha);
        inp.setAttribute('aria-label', str(r.name) + ' price in alpha');
        var go = setc.appendChild(btn('lb', 'Set'));
        go.setAttribute('aria-label', 'Set ' + str(r.name) + ' price');
        var commit = function () {
          var v = String(inp.value).trim();
          var n = v === '' ? null : Number(v);
          if (n != null && (!isFinite(n) || n < 0)) { failLine(str(r.name) + ' price not set' + SEP + 'a price is 0 α or more'); return; }
          if (n === (r.alpha == null ? null : Number(r.alpha))) return;
          priceSet(r, n);
        };
        go.addEventListener('click', commit);
        inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); commit(); } });
      }
    });
    return p;
  }

  // ══════════════════════════════════════════════════════════════════════
  // The room
  // ══════════════════════════════════════════════════════════════════════
  // A redraw keeps the focused control focused (by its data key, never by node).
  var FOCUS_KEYS = ['data-switch', 'data-edit', 'data-by', 'data-pick', 'data-rung', 'data-hold-mode', 'data-op', 'data-field', 'data-order-link'];
  function focusKey(host) {
    var a = doc.activeElement;
    if (!a || !host.contains(a)) return null;
    for (var i = 0; i < FOCUS_KEYS.length; i++) {
      var v = a.getAttribute && a.getAttribute(FOCUS_KEYS[i]);
      if (v != null) return '[' + FOCUS_KEYS[i] + '="' + v.replace(/["\\]/g, '') + '"]';
    }
    return null;
  }
  function draw() {
    var host = S.host;
    if (!host) return;
    closeMenu();
    var fk = focusKey(host);
    var keep = S.slot && S.slot.firstChild ? S.slot.firstChild : null;
    host.textContent = '';
    host.setAttribute('data-tab', S.tab);
    var col = host.appendChild(el('div', 'col'));
    // Y1: head, then the System band, then the tabs. Command gives the room its
    // lead above the tabs (command.js ROOMS `lead`); without one they head the
    // panel. The band is drawn once per lead (Orders repaints it).
    var top = S.lead || col;
    if (!S.headEl || S.headEl.parentNode !== top) {
      S.headEl = top.appendChild(el('div', 'rowx g12'));
      S.headEl.setAttribute('data-sys', 'head');
    }
    paintHead();
    var band = top.querySelector('[data-sys="band"]');
    if (!band || band.parentNode !== top) {
      band = top.appendChild(el('section', 'pnl'));
      band.setAttribute('data-sys', 'band');
      if (window.Orders && window.Orders.band) window.Orders.band(band, 'system');
    }
    S.slot = null;
    if (S.tab === 'signing') drawSigning(col);
    else if (S.tab === 'settings') drawSettings(col);
    else drawHealth(col);
    if (keep && S.slot && !S.slot.firstChild) S.slot.appendChild(keep);
    if (fk) { var f = host.querySelector(fk); if (f) { try { f.focus(); } catch (e) { /* not drawn */ } } }
  }
  function redirect(tab) {
    setTimeout(function () {
      try { window.history.replaceState(null, '', '#/system/' + tab); } catch (e) { location.hash = '#/system/' + tab; return; }
      try { window.dispatchEvent(new window.Event('hashchange')); } catch (e) { /* the next render reads it */ }
    }, 0);
  }
  var timer = null;
  function render(host, tab, ctx) {
    hookDoor();
    S.lead = ctx && ctx.lead ? ctx.lead : null;
    var al = ALIAS[tab];
    if (al) {
      if (al[1]) { S.open = al[1] === 'doctrine' || al[1] === 'protect' || al[1] === 'accounts' ? S.open : al[1]; S.want = al[1]; }
      tab = al[0];
      redirect(tab);
    }
    var next = OWN[tab] && !ALIAS[tab] ? tab : 'health';
    var first = S.host !== host || S.tab !== next;
    S.host = host;
    S.tab = next;
    if (first) S.slot = null;
    draw();
    read(S.tab).then(function () { if (S.host === host && S.tab === next) draw(); }, function () { return null; });
    clearInterval(timer);
    timer = setInterval(function () {
      if (!S.host || S.menu) return;
      if (S.tab === 'health') readStatus().then(function () { paintHead(); });
      else if (S.tab === 'signing') readSigning().then(draw);
    }, S.tab === 'signing' ? 5000 : 15000);
  }
  function unmount(host) {
    if (host && host !== S.host) return;
    clearInterval(timer);
    closeMenu();
    var T = Tk();
    if (T && T.current && S.tkHost && S.tkHost.contains(T.current.root)) T.current.close('replaced');
    S.host = null;
    S.slot = null;
    S.headEl = null;
    S.lead = null;
  }
  doc.addEventListener('keydown', function (e) { if (e.key === 'Escape' && S.menu) { e.stopPropagation(); closeMenu(); } }, true);

  /* The feed's `order:protect` subject (order_revisions.rs: Protect's versions ride
   * the Orders' revisions) is no Order: it opens its one home, Settings' Protect row. */
  function hookDoor() {
    var C = window.Command;
    if (!C || typeof C.openDossier !== 'function' || C.openDossier.__system) return;
    var od = C.openDossier;
    var wrapped = function (kind, id) {
      if (str(kind) === 'order' && str(id).toLowerCase() === 'protect') { if (C.go) C.go('system', 'protect'); return true; }
      return od.apply(this, arguments);
    };
    wrapped.__system = true;
    C.openDossier = wrapped;
  }
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', hookDoor); else setTimeout(hookDoor, 0);

  var live = { health: false, routes: false, prices: false, tx: false };
  (window.CommandNative = window.CommandNative || {}).system = {
    ready: function () {
      hookDoor();
      return Promise.all([read0('mcp_status'), read0('mcp_notify_routes'), read0('mcp_board_prices'), read0('mcp_tx_snapshot')]).then(function (a) {
        live.health = !!a[0];
        if (a[0]) noteStatus(a[0]);
        live.routes = !!a[1];
        live.prices = !!a[2];
        live.tx = !!a[3];
        if (a[1]) S.routes = a[1];
        if (a[2]) S.prices = a[2];
        if (a[3]) S.tx = a[3];
        return live.health || live.routes || live.prices || live.tx;
      });
    },
    owns: function (tab) { return !!OWN[tab]; },
    tabs: function () { return TABS.map(function (t) { return { key: t[0], label: t[1] }; }); },
    render: render,
    unmount: unmount,
  };

  // The verdict moves the moment Rust says so (StatusChanged), not at the next poll.
  if (window.StructsEvents) {
    window.StructsEvents.listen('status-changed', function (e) {
      noteStatus(e && e.payload);
      if (!S.host) return;
      paintHead();
      if (S.tab === 'health' && !S.menu) { var parts = S.host.querySelector('[data-sys="parts"]'); if (parts) { var box = el('div'); drawParts(box); parts.parentNode.replaceChild(box.firstChild, parts); } }
    });
    window.StructsEvents.listen('feed-line', function () { if (S.host && S.tab === 'signing' && !S.menu) readSigning().then(draw); });
    window.StructsEvents.listen('orders-changed', function () {
      if (!S.host || S.menu) return;
      if (S.tab === 'signing') setTimeout(function () { readSigning().then(draw); }, 0);
      else if (S.tab === 'settings') drawSettingsList();
    });
  }

  window.SystemSection = {
    model: model, said: said, healthModel: healthModel, settingsRows: settingsRows,
    signed: signed, counts: counts, queueRows: queueRows,
    read: read, render: render, unmount: unmount, state: S, copyLog: copyLog, TABS: TABS, ALIAS: ALIAS,
  };
})();
