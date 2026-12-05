// The raid's payoff (r24 Phase 6A, board P1 frames 1–4).
//
// One after-action grammar for both sides of a raid: ore taken (and where it
// goes) · broke, by our fire · his own act · power · what it cost. Ore is shown
// as ore, never priced in α (CANON r6: it becomes α only through a refinery).
// Every hour that comes from blocks wears `~`; a measure the record does not
// hold is absent, never 0.
//
//   Payoff.words      pure word builders (the landing band in raidview-map.js and
//                     the cards here say the same words)
//   Payoff.model(f)   the after-action model from the read facts (pure; tests)
//   Payoff.after(host, {planet})   the After action card (P1:2) or, for a raid on
//                                  us, the same card from the other side (P1:3)
//   Payoff.harm(host, {window})    Harm per guild, 14 d by default (P1:4)
//   Payoff.open(planet[, o])       remember the planet and open Military › Raids
//   Payoff.pending()               the planet Raids leads with (this window, or
//                                  handed over by a raid window), else null
//
// Data: viz_timeline (the raid's lanes and its end), mcp_erasures (B10's
// erasures), mcp_raid_state (the planet now), mcp_service_record (a raider's
// store and refineries), mcp_rival (the attacker on a raid on us), mcp_harm
// (the pair rollup), mcp_contest (contest parts are contextual, K4).
//
// SECURITY. Names come from other players: every word reaches the page as
// text (textContent), never as markup.
(function () {
  'use strict';
  if (window.Payoff) return;

  var doc = document;
  var NB = ' ';
  var SEP = NB + '· ';
  var MINUS = '−';
  var PENDING_KEY = 'structs.payoff.after';
  var DAY = 86400000;
  // The windows Harm reads (P1:4's ladder; 14 d is the war account's).
  var LADDER = ['1h', '8h', '24h', '7d', '14d', '30d'];
  var LADDER_MS = { '1h': 3600e3, '8h': 8 * 3600e3, '24h': DAY, '7d': 7 * DAY, '14d': 14 * DAY, '30d': 30 * DAY };

  // ── small parts ──────────────────────────────────────────────────────────
  function el(tag, cls, text) {
    var n = doc.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = String(text);
    return n;
  }
  function put(host, parts) {
    (Array.isArray(parts) ? parts : [parts]).forEach(function (p) {
      if (p == null || p === false) return;
      host.appendChild(typeof p === 'object' && p.nodeType ? p : doc.createTextNode(String(p)));
    });
    return host;
  }
  function str(v) { return v == null ? '' : String(v); }
  function num(v) { if (v == null || v === '') return null; var n = Number(v); return isFinite(n) ? n : null; }
  function commas(n) { return Math.round(Math.abs(Number(n))).toLocaleString('en-US'); }
  function invoke(cmd, args) {
    var T = window.__TAURI__;
    if (!T || !T.core || typeof T.core.invoke !== 'function') return Promise.reject(new Error('no app'));
    return T.core.invoke(cmd, args || {});
  }
  function read0(cmd, args) { return invoke(cmd, args).then(function (v) { return v; }, function () { return null; }); }
  function door(words, fn, name) {
    var a = el('a', 'door');
    a.href = 'javascript:void(0)';
    put(a, [words, NB]);
    var o = a.appendChild(el('span', 'opn v-dir', '›'));
    o.setAttribute('aria-hidden', 'true');
    if (name) a.setAttribute('aria-label', name);
    a.addEventListener('click', function (e) { e.preventDefault(); fn(); });
    return a;
  }
  /* A list item in a role=list row (no bullets: the kit's rows are flex). */
  function li(list, cls, text) { list.setAttribute('role', 'list'); var n = list.appendChild(el('span', cls, text)); n.setAttribute('role', 'listitem'); return n; }
  function clockNow() { var C = window.StructsClock; return C && C.now ? Number(C.now()) : Date.now(); }
  function two(n) { return (n < 10 ? '0' : '') + n; }
  function hhmm(ms) { var P = window.PixelKit; if (P && P.hhmm) return P.hhmm(ms); var d = new Date(ms); return two(d.getHours()) + ':' + two(d.getMinutes()); }
  function dayWord(ms) { var P = window.PixelKit; if (P && P.dayWord) return P.dayWord(ms); var d = new Date(ms); return ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()] + ' ' + d.getDate(); }
  function nav(kind, id) { var C = window.Command; if (C && C.openDossier) C.openDossier(kind, id); }
  function g2ore(g) { var n = num(g); return n == null ? null : n; }   // the record's ore unit is the board's ore

  // ── words (pure; the band and the cards share them) ──────────────────────
  /* `~11 h 49 m`, `~11 h`, `~2 min 45 s`: blocks at the given pace. Always `~`. */
  function hours(blocks, blockMs) {
    var b = num(blocks), ms = num(blockMs);
    if (b == null || ms == null) return null;
    var secs = b * ms / 1000;
    if (secs >= 600 && secs < 3600) return '~' + Math.round(secs / 60) + ' min';
    if (secs < 3600) {
      var m = Math.floor(secs / 60), s = Math.round(secs - m * 60);
      if (s === 60) { m += 1; s = 0; }
      return '~' + (m ? m + ' min' : '') + (m && s ? ' ' : '') + (s || !m ? s + ' s' : '');
    }
    var mins = Math.round(secs / 60), h = Math.floor(mins / 60), mm = mins % 60;
    return '~' + h + ' h' + (mm ? ' ' + mm + ' m' : '');
  }
  /* A block inside one raid, as the boards print it: its last three digits (354–382). */
  function shortBlock(b) { var n = num(b); if (n == null) return null; var s = String(Math.round(n) % 1000); while (s.length < 3) s = '0' + s; return s; }
  function bigBlock(b) { var n = num(b); return n == null ? null : commas(n); }
  /* A rig's type as the boards say it (`Refinery`, `Extractor`). */
  function rigWord(t) { return str(t).replace(/^Ore\s+/i, '').replace(/^Planetary\s+/i, ''); }
  function oreTaken(ore, emptied, whose) {
    var n = num(ore);
    if (n == null) return null;
    return commas(n) + ' ore taken' + (emptied ? SEP + (whose || 'his') + ' store emptied' : '');
  }
  /* `about 1 α a day at this hash`: one Refinery refines one ore a proof, about one a
   * day at Harvest's bar (CANON r6/r10). Absent with no refinery read. */
  function pace(refineries) { var r = num(refineries); return r == null || r <= 0 ? null : 'about ' + commas(r) + ' α a day at this hash'; }
  function queue(ore, refineries) {
    var n = num(ore);
    if (n == null) return null;
    var p = pace(refineries);
    return commas(n) + ' ore to refine' + (p ? SEP + p : '');
  }
  function clears(ore, refineries) {
    var n = num(ore), r = num(refineries);
    if (n == null || r == null || r <= 0) return null;
    var days = n / r;
    if (days >= 365) return 'clears in ~' + Math.round(days / 365) + ' years at this hash';
    return 'clears in ~' + Math.max(1, Math.round(days)) + ' days at this hash';
  }
  /* His own act during a raid (CANON: `11 h of refining lost · he took his Refinery
   * offline at 375`), never hours we destroyed. */
  function ownAct(e, blockMs) {
    var kv = (e && e.kv) || e || {};
    var h = hours(kv.blocks, num(kv.block_ms) || blockMs);
    if (!h) return null;
    var what = rigWord(kv.type) || 'rig';
    var act = kv.destroyed ? 'he destroyed his ' + what : 'he took his ' + what + ' offline';
    return h + ' of ' + str(kv.work || 'work') + ' lost' + SEP + act + (kv.at != null ? ' at ' + shortBlock(kv.at) : '');
  }
  function erased(e, blockMs) {
    var kv = (e && e.kv) || e || {};
    var h = hours(kv.blocks, num(kv.block_ms) || blockMs);
    return h ? h + ' of ' + str(kv.work || 'work') + ' erased' : null;
  }
  function shortOfRipe(e, blockMs) {
    var kv = (e && e.kv) || e || {};
    var s = num(kv.short_of_ripe_blocks);
    if (s == null) return null;
    var h = hours(s, num(kv.block_ms) || blockMs);
    return h ? 'ripe' + SEP + h + ' short' : null;
  }
  var WORDS = { hours: hours, shortBlock: shortBlock, oreTaken: oreTaken, pace: pace, queue: queue, clears: clears, ownAct: ownAct, erased: erased, shortOfRipe: shortOfRipe, rigWord: rigWord };

  // ── the after-action model (pure) ───────────────────────────────────────
  /* facts = {planet, timeline (viz_timeline), erasures ([rows]), state (mcp_raid_state's
   *   snapshot), raider ({stored_ore_g, refineries}), names {id: name}, me (our ids),
   *   block_ms, contest ({running, words}|null), rival (mcp_rival|null)}
   * → {side: 'by_us'|'on_us', outcome, end, raider, defender, ore, emptied, store_now, queue,
   *    broke: [{id, type, block, words}], own: [{words, kv}], erased: [{words, kv}], cost, ...} */
  function model(f) {
    f = f || {};
    var tl = f.timeline || {};
    var ends = Array.isArray(tl.ends) ? tl.ends : [];
    var end = ends[ends.length - 1] || null;
    var names = f.names || {};
    var name = function (id) { return id == null ? null : (names[str(id)] || str(id)); };
    var side = end ? (end.side === 'them' ? 'on_us' : 'by_us') : (f.side || 'by_us');
    var m = {
      planet: str(f.planet || tl.planet), side: side, end: end,
      outcome: end ? str(end.outcome) : null, status: end ? str(end.status) : null,
      raider: end ? str(end.raider || '') : null, defender: end ? str(end.defender || '') : null,
      block_ms: num(f.block_ms) || 5280,
    };
    m.raider_name = name(m.raider);
    m.defender_name = name(m.defender) || (f.state && f.state.owner_name) || null;
    var landed = m.status === 'raidSuccessful';
    m.ore = landed && end ? g2ore(end.seized_ore_g) : (end ? 0 : null);
    var st = f.state || null;
    var storeNow = st ? num(st.stored_ore) : null;
    m.store_now = storeNow;
    m.emptied = landed && storeNow === 0;
    // Where it goes: the raider's queue now and before the haul.
    var rd = f.raider || null;
    m.queue_now = rd ? g2ore(rd.stored_ore_g) : null;
    m.queue_before = m.queue_now != null && m.ore != null ? Math.max(0, m.queue_now - m.ore) : null;
    m.refineries = rd ? num(rd.refineries) : null;
    // Shots: what broke by our fire (by us) or by theirs (on us); our losses; damage.
    var lanes = Array.isArray(tl.lanes) ? tl.lanes : [];
    var shots = [];
    lanes.forEach(function (ln) { (ln.marks || []).forEach(function (s) { shots.push(Object.assign({ ambit: ln.ambit }, s)); }); });
    shots.sort(function (a, b) { return (num(a.block) || 0) - (num(b.block) || 0); });
    var mine = side === 'by_us' ? 'us' : 'them';
    m.broke = shots.filter(function (s) { return s.side === mine && s.destroyed; }).map(function (s) {
      return { id: str(s.target_struct), type: s.target_type, block: num(s.block), t_ms: num(s.t_ms), owner: str(s.target), by: str(s.attacker_struct) };
    });
    m.lost = shots.filter(function (s) { return s.side !== mine && s.destroyed; }).map(function (s) { return { id: str(s.target_struct), type: s.target_type, block: num(s.block) }; });
    m.damage = shots.filter(function (s) { return s.side !== mine && !s.destroyed && num(s.hp_before) != null && num(s.hp_after) != null && num(s.hp_after) < num(s.hp_before); })
      .map(function (s) { return { id: str(s.target_struct), type: s.target_type, owner: str(s.target), from: num(s.hp_before), to: num(s.hp_after), block: num(s.block) }; });
    // Erasures at this planet: their own acts while our raider was there, or what fire erased.
    var er = Array.isArray(f.erasures) ? f.erasures : [];
    m.own = er.filter(function (r) { var kv = r.kv || {}; return kv.cause === 'own_act' && str(kv.planet) === m.planet; })
      .map(function (r) { return { words: ownAct(r, m.block_ms), kv: r.kv }; }).filter(function (x) { return x.words; });
    m.erased = er.filter(function (r) { var kv = r.kv || {}; return kv.cause === 'fire' && str(kv.planet) === m.planet; })
      .map(function (r) { return { words: erased(r, m.block_ms), kv: r.kv }; }).filter(function (x) { return x.words; });
    var pr = Array.isArray(tl.proof) ? tl.proof[tl.proof.length - 1] : null;
    m.proof = pr ? { from: num(pr.from_block), to: num(pr.to_block) } : null;
    m.contest = f.contest && f.contest.running ? f.contest : null;
    m.rival = f.rival || null;
    m.at_ms = end ? num(end.t_ms) : null;
    m.fleet = f.fleet || null;
    var first = shots.length ? num(shots[0].block) : null;
    var win = Array.isArray(tl.window) && tl.window[0] ? num(tl.window[0].from_block) : null;
    m.from_block = win != null ? win : first;
    return m;
  }

  /* The landing's beats, in CANON's order (P1:1, S2:4): ore taken, the contest (only
   * while one runs), the one Next line. Pure: [{key, words, ctx?}]. */
  function beats(m) {
    var out = [];
    var t = oreTaken(m.ore, m.emptied, 'his');
    if (t) out.push({ key: 'taken', words: t, tail: m.defender_name && m.ore ? m.defender_name + NB + MINUS + commas(m.ore) : null });
    if (m.contest && m.contest.words) out.push({ key: 'contest', words: m.contest.words, ctx: 'contest' });
    var q = queue(m.queue_now, m.refineries);
    if (q) out.push({ key: 'next', words: q, raidable: m.queue_now ? 'raidable: ' + (m.raider_name || 'he') + ' now holds ' + commas(m.queue_now) + ' ore' : null });
    return out;
  }

  // ── reading one raid ────────────────────────────────────────────────────
  function readNames(ids) {
    return read0('mcp_roster').then(function (r) {
      var out = {};
      ((r && r.rows) || []).forEach(function (x) { if (x && x.player_id) out[str(x.player_id)] = str(x.name || x.player_id); });
      return out;
    });
  }
  function refineriesOf(rec) {
    var now = rec && rec.now;
    if (!now || !Array.isArray(now.structs)) return null;
    var R = window.StructsRef;
    var n = 0;
    now.structs.forEach(function (s) {
      if (!s || s.is_destroyed || s.is_built === false) return;
      var t = R && R.type ? R.type(s.type) : null;
      var w = (t && (t.word || t.name)) || str(s.type_name);
      if (/refinery/i.test(w)) n++;
    });
    return n;
  }
  /* Read one raid's facts. o.window: '24h' for a raid that just ended, '30d' for a record. */
  function read(planet, o) {
    o = o || {};
    var win = o.window || '24h';
    return Promise.all([
      read0('viz_timeline', { planet: planet, window: win, scope: 'armada' }),
      read0('mcp_erasures', { planet: planet, window: win === '30d' ? '30d' : '14d' }),
      read0('mcp_raid_state', { planetId: planet }),
      readNames(),
      read0('mcp_contest').then(function (c) {
        // The landing's contest line (only while a contest runs): the tape's raid event here.
        if (!c || !c.running) return c;
        return Promise.all([read0('terminal_influence_tape', { contest: Number(c.running.contest_id), limit: 500 }), read0('mcp_game_stats_snapshot')]).then(function (x) {
          var ev = (((x[0] && x[0].events) || []).filter(function (e) { return e && e.kind === 'raid' && str(e.planet_id) === planet; }))[0];
          var g = ev && (ev.gains || []).filter(function (y) { return num(y.points) > 0; })[0];
          if (g) {
            var gs = ((x[1] && x[1].guilds) || []).filter(function (y) { return str(y.guild_id) === str(g.guild_id); })[0];
            c.words = str((gs && gs.name) || g.guild_id) + ' +' + commas(g.points) + (ev.sector != null ? SEP + 'sector ' + ev.sector : '');
          }
          return c;
        });
      }),
    ]).then(function (r) {
      var tl = r[0] || {};
      var ends = tl.ends || [];
      var end = ends[ends.length - 1] || {};
      var st = r[2] && r[2].snapshot ? r[2].snapshot : null;
      var names = r[3] || {};
      if (st && st.owner && st.owner_name) names[str(st.owner)] = str(st.owner_name);
      var side = end.side === 'them' ? 'on_us' : 'by_us';
      var other = side === 'by_us' ? end.raider : end.raider;
      return Promise.all([
        other && side === 'by_us' ? read0('mcp_service_record', { player: str(other) }) : Promise.resolve(null),
        side === 'on_us' && end.raider ? read0('mcp_rival', { player: str(end.raider) }) : Promise.resolve(null),
      ]).then(function (x) {
        var rec = x[0], rival = x[1];
        if (rival && rival.name && end.raider) names[str(end.raider)] = str(rival.name);
        var er = (r[1] && r[1].rows) || [];
        var bms = r[1] && num(r[1].block_ms);
        var running = r[4] && r[4].running ? r[4].running : null;
        return model({
          planet: planet, timeline: tl, erasures: er, state: st, names: names,
          raider: rec && rec.now ? { stored_ore_g: rec.now.stored_ore_g, refineries: refineriesOf(rec) } : null,
          block_ms: bms, contest: running ? { running: running, words: o.contestWords || (r[4] && r[4].words) || null } : null, rival: rival,
        });
      });
    });
  }

  /* The landing's reads for the raid window's end band (P1:1): the raider's queue and
   * refineries, the planet's own-act erasures. → {queue, refineries, own, block_ms}. */
  function landing(planet, raider) {
    return Promise.all([
      raider ? read0('mcp_service_record', { player: str(raider) }) : Promise.resolve(null),
      read0('mcp_erasures', { planet: planet, window: '24h' }),
    ]).then(function (r) {
      var rec = r[0], er = r[1], now = rec && rec.now;
      return {
        queue: now && now.stored_ore_g != null ? Number(now.stored_ore_g) : null, refineries: refineriesOf(rec),
        own: ((er && er.rows) || []).filter(function (x) { return x.kv && x.kv.cause === 'own_act' && str(x.kv.planet) === planet; }),
        block_ms: er && er.block_ms,
      };
    });
  }
  /* A place in Command from any window (the raid window asks the app to open it there). */
  function goCommand(section, tab) {
    var C = window.Command;
    if (C && C.go) { C.go(section, tab); return; }
    invoke('open_board_window', { section: section + (tab ? '/' + tab : '') }).catch(function () { return null; });
  }

  // ── the After action card (P1:2, P1:3) ──────────────────────────────────
  function section(title, cls) {
    var s = el('section', 'col p1-sec' + (cls ? ' ' + cls : ''));
    var h = s.appendChild(el('h3', 'lbl', title));
    h.id = 'p1-' + Math.random().toString(36).slice(2, 8);
    s.setAttribute('aria-labelledby', h.id);
    return s;
  }
  function kvRows(rows) {
    var dl = el('dl', 'kv');
    rows.forEach(function (r) {
      if (!r || r[1] == null || r[1] === '') return;
      dl.appendChild(el('dt', null, r[0]));
      put(dl.appendChild(el('dd')), r[1]);
    });
    return dl;
  }
  function typeOf(t) {
    var R = window.StructsRef, x = R && R.type ? R.type(t) : null;
    return (x && (x.word || x.name)) || (t != null && isNaN(Number(t)) ? str(t) : 'struct');
  }
  function poss(n) { return n ? n + '\'s' : 'his'; }
  function draw(host, m) {
    host.textContent = '';
    var byUs = m.side === 'by_us';
    var card = host.appendChild(el('section', 'pnl p1-after'));
    card.setAttribute('data-side', m.side);
    card.setAttribute('data-planet', m.planet);
    var h = card.appendChild(el('div', 'pnl-h'));
    var h2 = h.appendChild(el('h2', 't'));
    var when = m.at_ms != null ? (clockNow() - m.at_ms > DAY ? dayWord(m.at_ms) : hhmm(m.at_ms)) : null;
    var who = byUs ? [m.raider_name, m.defender_name].filter(Boolean).join(' → ') : (m.raider_name || 'them') + ' → you';
    put(h2, ['After action', SEP, byUs ? 'Raid ' + m.planet : 'Raid on ' + m.planet, who ? SEP + who : '', m.outcome && when ? SEP + (byUs ? m.outcome : '') + (byUs ? ' ' : '') + when : '']);
    if (m.at_ms != null && clockNow() - m.at_ms > DAY) h.appendChild(el('span', 'pill', 'Record' + SEP + dayWord(m.at_ms)));
    h.appendChild(el('span', 'grow'));
    h.appendChild(door('Timeline', function () { var C = window.Command; if (C && C.go) C.go('war', 'raids'); }, 'Timeline, Raid ' + m.planet));
    h.appendChild(door('Map', function () { nav('planet', m.planet); }, 'Map, ' + m.planet));
    var b = card.appendChild(el('div', 'pnl-b col'));
    // What landed today: the denial (and the contest, only while one runs).
    var lead = b.appendChild(el('div', 'rowx p1-lead v-list'));
    lead.setAttribute('aria-label', 'What landed');
    if (m.ore != null && m.ore > 0) {
      var who2 = byUs ? (m.defender_name || 'him') : 'You';
      var lo = li(lead, 'big', who2 + NB + MINUS + commas(m.ore) + ' ore');
      if (m.emptied) lo.appendChild(el('span', 'xs hint', NB + (byUs ? 'his' : 'your') + ' store emptied'));
    }
    if (m.contest && m.contest.words) { var cl = li(lead, null, m.contest.words); cl.setAttribute('data-ctx', 'contest'); }
    var grid = b.appendChild(el('div', 'grid3 ait p1-grid'));
    // Ore taken · where it goes.
    var s1 = grid.appendChild(section('Ore taken'));
    if (m.ore == null) s1.appendChild(window.PixelKit ? window.PixelKit.noRecord(doc) : el('span', 'hint', 'no record yet'));
    else {
      s1.appendChild(el('p', 'big', commas(m.ore) + ' ore'));
      s1.appendChild(el('p', 'xs', [oreTaken(m.ore, m.emptied, byUs ? 'his' : 'your'), m.store_now != null ? m.planet + (byUs ? ' now ' : ' to ') + commas(m.store_now) : null].filter(Boolean).join(SEP)));
    }
    if (byUs) {
      s1.appendChild(el('h4', 'lbl-s hint', 'Where it goes'));
      var q = queue(m.queue_now, m.refineries);
      if (q) {
        s1.appendChild(el('p', 'xs hint', poss(m.raider_name) + ' refining queue'));
        if (m.queue_before != null) s1.appendChild(el('p', 'xs', commas(m.queue_before) + ' before +' + commas(m.ore || 0) + SEP + commas(m.queue_now)));
        s1.appendChild(el('p', 'xs p1-queue', q));
        var cw = clears(m.queue_now, m.refineries);
        var row = s1.appendChild(el('p', 'xs hint'));
        put(row, [m.refineries ? '1 ore → 1 α a proof' + SEP : '', cw || '', cw ? NB : '']);
        row.appendChild(door('Refining pace', function () { var C = window.Command; if (C && C.go) C.go('power', 'harvest'); }, 'Refining pace, Industry'));
        if (m.queue_now) s1.appendChild(el('p', 'pill warn wrap p1-raidable', 'raidable: ' + (m.raider_name || 'he') + ' now holds ' + commas(m.queue_now) + ' ore'));
      } else s1.appendChild(el('p', 'xs hint', 'queue not read'));
    } else {
      s1.appendChild(el('h4', 'lbl-s hint', 'Where it went'));
      s1.appendChild(el('p', 'xs', poss(m.raider_name) + ' refining queue' + (m.rival && m.rival.guild && m.rival.guild.name ? SEP + m.rival.guild.name : '')));
    }
    // Broke · by our fire (by us) — or the hours erased on us (on us).
    var s2;
    if (byUs) {
      s2 = grid.appendChild(section('Broke · by our fire'));
      if (!m.broke.length) s2.appendChild(el('p', 'xs hint', 'nothing destroyed by our fire'));
      var ul = s2.appendChild(el('div', 'col p1-broke v-list'));
      m.broke.forEach(function (x) {
        var li2 = li(ul, 'xs');
        var cmd = /command/i.test(typeOf(x.type));
        put(li2, [el('b', 'v-n', typeOf(x.type)), SEP + 'destroyed ' + shortBlock(x.block), cmd ? NB + 'he can\'t shut the window' : '']);
      });
      if (m.erased.length) m.erased.forEach(function (x) { s2.appendChild(el('p', 'xs', rigWord(x.kv.type) + SEP + x.words)); });
      else s2.appendChild(el('p', 'xs hint', '0 h of his production by our fire' + SEP + 'Raid takes ore; Patrol takes hours'));
      var s3 = s2.appendChild(el('div', 'col p1-own'));
      s3.setAttribute('role', 'group');
      s3.setAttribute('aria-label', 'His own act');
      s3.appendChild(el('h4', 'lbl-s hint', 'His own act' + SEP + 'lost in the raid'));
      if (!m.own.length) s3.appendChild(el('p', 'xs hint', 'none'));
      m.own.forEach(function (x) { s3.appendChild(el('p', 'xs p1-ownact', rigWord(x.kv.type) + SEP + (x.kv.destroyed ? 'destroyed ' : 'offline ') + shortBlock(x.kv.at) + NB + x.words)); });
    } else {
      s2 = grid.appendChild(section('Mining hours erased'));
      if (!m.erased.length) s2.appendChild(el('p', 'xs hint', '0 h erased'));
      m.erased.forEach(function (x) {
        var kv = x.kv || {};
        s2.appendChild(el('p', 'xs', rigWord(kv.type) + SEP + (kv.destroyed ? 'destroyed' : 'offline') + (m.at_ms ? '' : '') + NB + x.words));
        var sr = shortOfRipe(kv, m.block_ms);
        if (sr) s2.appendChild(el('p', 'xs hint', sr));
      });
    }
    // Power · what it cost.
    var s4 = grid.appendChild(section(byUs ? 'What it cost us' : 'What it cost ' + (m.raider_name || 'them'), 'p1-cost'));
    var lostWords = m.lost.length ? m.lost.map(function (x) { return typeOf(x.type); }).join(', ') : 'none';
    var dmg = m.damage.filter(function (x) { return byUs ? x.owner === m.raider : true; })[0];
    var rows = [['Hulls lost', byUs ? lostWords : (m.broke.length && !byUs ? 'none' : lostWords)]];
    if (dmg) rows.push(['Damage', (byUs ? poss(m.raider_name) + ' ' : '') + typeOf(dmg.type) + ' HP ' + dmg.from + ' → ' + dmg.to]);
    if (m.proof && m.proof.from != null) rows.push(['Proof', '1 raid proof' + SEP + shortBlock(m.proof.from) + '–' + (m.proof.to != null ? shortBlock(m.proof.to) : 'now')]);
    if (!byUs && m.rival && m.rival.grudge) {
      var g = m.rival.grudge;
      rows.push(['Standing', 'Rival since ' + dayWord(num(g.first_seen_ms) || clockNow()) + (str(g.source) === 'auto' ? SEP + 'set automatically when he first raided us' : '')]);
    }
    s4.appendChild(kvRows(rows));
    if (!byUs && m.raider) {
      var dd = s4.appendChild(el('p', 'rowx g8'));
      dd.appendChild(door(m.raider_name || m.raider, function () { nav('player', m.raider); }, m.raider_name || m.raider));
      if (m.rival && m.rival.guild && m.rival.guild.guild_id) dd.appendChild(door(str(m.rival.guild.name || m.rival.guild.guild_id), function () { nav('guild', str(m.rival.guild.guild_id)); }));
    }
    applyContest(card);
    return card;
  }

  var contestOn = null;
  function applyContest(root) { var P = window.PixelKit; if (P && P.contest && root) P.contest(root, contestOn === true); }
  read0('mcp_contest').then(function (v) { if (v) contestOn = !!v.running; });
  if (window.StructsEvents && window.StructsEvents.listen) window.StructsEvents.listen('contest-changed', function (e) {
    contestOn = !!(e && e.payload && e.payload.running);
    Array.prototype.forEach.call(doc.querySelectorAll('.p1-after, .p1-harm'), applyContest);
  });

  function after(host, o) {
    o = o || {};
    var planet = str(o.planet || (pending() || {}).planet);
    if (!/^2-\d+$/.test(planet)) { host.textContent = ''; return Promise.resolve(null); }
    host.textContent = '';
    var w = host.appendChild(el('p', 'hint p8', 'Reading the raid'));
    w.setAttribute('role', 'status');
    return read(planet, { window: o.window || '24h', contestWords: o.contestWords }).then(function (m) {
      if (m.contest == null && contestOn == null) contestOn = false;
      if (m.contest) contestOn = true;
      draw(host, m);
      if (o.focus) { var t = host.querySelector('h2'); if (t) { t.tabIndex = -1; try { t.focus(); } catch (e) { /* jsdom */ } } }
      return m;
    }, function () { host.textContent = ''; host.appendChild(el('p', 'hint p8', 'Raid ' + planet + ' not read')); return null; });
  }

  // ── Harm per guild (P1:4) ───────────────────────────────────────────────
  var harmState = { win: '14d' };
  function sum(gs, k, sub) { var t = 0; gs.forEach(function (g) { var v = sub ? (g[k] || {})[sub] : g[k]; t += num(v) || 0; }); return t; }
  function raidsOf(g, which) { var r = g[which] || {}; return Object.keys(r).reduce(function (t, k) { return t + (num(r[k]) || 0); }, 0); }
  function zero(words) { return el('span', 'hint', words); }
  /* A pair of 2-px bars on one scale: ours (upper, teal) and theirs (lower, red); zero draws none. */
  function pairBar(a, b, max, label) {
    var P = window.PixelKit;
    if (!P || !(max > 0)) return null;
    var W = 60, s = P.svg(doc, W, 7, { label: label });
    var wa = Math.round((num(a) || 0) / max * W), wb = Math.round((num(b) || 0) / max * W);
    if (wa) s.rect(0, 0, wa, 3, 'v-fy');
    if (wb) s.rect(0, 4, wb, 3, 'v-ft');
    return s.el;
  }
  function harmTotals(d) {
    var gs = d.guilds || [], bms = num(d.block_ms) || 5280;
    var ownBy = gs.filter(function (g) { return num(g.erased_their_own_act) > 0; }).map(function (g) { return str(g.name || g.guild_id); });
    return {
      ore_taken: sum(gs, 'ore_taken_g'), ore_lost: sum(gs, 'ore_lost_g'),
      dealt: hours(sum(gs, 'erased_dealt'), bms), by_fire: hours(sum(gs, 'erased_by_fire'), bms),
      own: hours(sum(gs, 'erased_their_own_act'), bms), own_by: ownBy,
      structs_us: sum(gs, 'structs_by_us'), structs_them: sum(gs, 'structs_by_them'),
      raw: { dealt: sum(gs, 'erased_dealt'), by_fire: sum(gs, 'erased_by_fire'), own: sum(gs, 'erased_their_own_act') },
    };
  }
  function blocksOrZero(v, bms) { return num(v) > 0 ? hours(v, bms) : '0'; }
  function harmTable(d) {
    var gs = (d.guilds || []).slice().sort(function (a, b) {
      return (raidsOf(b, 'raids_by') + raidsOf(b, 'raids_on')) - (raidsOf(a, 'raids_by') + raidsOf(a, 'raids_on'));
    });
    var bms = num(d.block_ms) || 5280;
    var maxOre = Math.max(1, Math.max.apply(null, gs.map(function (g) { return Math.max(num(g.ore_taken_g) || 0, num(g.ore_lost_g) || 0); }).concat([0])));
    var maxH = Math.max(1, Math.max.apply(null, gs.map(function (g) { return Math.max(num(g.erased_dealt) || 0, num(g.erased_by_fire) || 0); }).concat([0])));
    var t = el('table', 'tbl p1-harm-tbl');
    t.appendChild(el('caption', 'sr', 'Harm dealt and taken, per guild, ' + str(d.window || harmState.win)));
    var hr = t.appendChild(el('thead')).appendChild(el('tr'));
    [['Guild'], ['Ore', 'taken · lost'], ['Hours by fire', 'by our fire · by their fire'], ['Lost in raids', 'their own acts'], ['Structs destroyed', 'by our fire · by theirs'], ['Contest', null, 'contest']].forEach(function (c) {
      var th = hr.appendChild(el('th', null, c[0]));
      th.setAttribute('scope', 'col');
      if (c[1]) { th.appendChild(doc.createElement('br')); th.appendChild(el('span', 'xs hint', c[1])); }
      if (c[2]) th.setAttribute('data-ctx', c[2]);
    });
    var tb = t.appendChild(el('tbody'));
    gs.forEach(function (g) {
      var tr = tb.appendChild(el('tr'));
      tr.setAttribute('data-guild', str(g.guild_id));
      var th = tr.appendChild(el('th'));
      th.setAttribute('scope', 'row');
      var gname = g.guild_id === 'noGuild' ? 'Others' : str(g.name || g.guild_id);
      var a = th.appendChild(door(gname + (g.guild_id !== 'noGuild' ? SEP + str(g.guild_id) : ''), function () { if (g.guild_id !== 'noGuild') nav('guild', str(g.guild_id)); }, gname));
      a.classList.add('p1-gname');
      var sub = th.appendChild(el('div', 'xs hint'));
      if (g.standing) sub.appendChild(el('span', 'pill' + (g.standing === 'rival' ? ' them' : ' you'), g.standing === 'rival' ? 'Rival' : g.standing === 'partner' ? 'Partner' : 'Ally'));
      var by = raidsOf(g, 'raids_by'), on = raidsOf(g, 'raids_on');
      put(sub, [NB, by || on ? by + ' by us' + SEP + on + ' on us' : (g.standing === 'partner' || g.standing === 'ally' ? 'never picked' + SEP : '') + 'no raids either way']);
      var td = tr.appendChild(el('td'));
      put(td, [num(g.ore_taken_g) ? commas(g.ore_taken_g) : zero('0'), NB + '·' + NB, num(g.ore_lost_g) ? commas(g.ore_lost_g) : zero('0')]);
      var bar = pairBar(g.ore_taken_g, g.ore_lost_g, maxOre, 'Ore, ' + str(gname) + ': ' + commas(g.ore_taken_g || 0) + ' taken, ' + commas(g.ore_lost_g || 0) + ' lost');
      if (bar) td.appendChild(bar);
      td = tr.appendChild(el('td'));
      put(td, [num(g.erased_dealt) ? hours(g.erased_dealt, bms) : zero('0'), NB + '·' + NB, num(g.erased_by_fire) ? hours(g.erased_by_fire, bms) : zero('0')]);
      bar = pairBar(g.erased_dealt, g.erased_by_fire, maxH, 'Hours by fire, ' + gname + ': ' + blocksOrZero(g.erased_dealt, bms) + ' by our fire, ' + blocksOrZero(g.erased_by_fire, bms) + ' by theirs');
      if (bar) td.appendChild(bar);
      td = tr.appendChild(el('td'));
      td.appendChild(num(g.erased_their_own_act) ? el('span', 'hint', hours(g.erased_their_own_act, bms)) : zero('0'));
      td = tr.appendChild(el('td'));
      put(td, ['ours ', num(g.structs_by_us) ? commas(g.structs_by_us) : zero('0'), SEP + 'theirs ', num(g.structs_by_them) ? commas(g.structs_by_them) : zero('0')]);
      td = tr.appendChild(el('td'));
      td.setAttribute('data-ctx', 'contest');
      td.appendChild(num(g.contest_points) ? el('span', null, '+' + commas(g.contest_points)) : num(g.contest_points) === 0 ? zero('0') : zero('no record'));
    });
    return t;
  }
  function harmDraw(host, d) {
    host.textContent = '';
    var box = host.appendChild(el('div', 'col p1-harm'));
    var head = box.appendChild(el('div', 'rowx g8'));
    var now = num(d && d.to_ms) || clockNow(), span = LADDER_MS[harmState.win];
    head.appendChild(el('p', 'xs hint', 'Harm' + SEP + harmState.win.replace(/d$/, ' days').replace(/h$/, ' h') + SEP + dayWord(now - span) + ' ' + hhmm(now - span) + ' → ' + dayWord(now) + ' ' + hhmm(now)));
    head.appendChild(el('span', 'grow'));
    var seg = head.appendChild(el('div', 'seg sm xs'));
    seg.setAttribute('role', 'radiogroup');
    seg.setAttribute('aria-label', 'Window');
    LADDER.forEach(function (k, i) {
      var b = seg.appendChild(el('button', null, k));
      b.type = 'button';
      b.setAttribute('role', 'radio');
      b.setAttribute('data-win', k);
      var on = k === harmState.win;
      b.setAttribute('aria-checked', on ? 'true' : 'false');
      b.tabIndex = on ? 0 : -1;
      b.addEventListener('click', function () { harmState.win = k; harm(host, { window: k }); });
      b.addEventListener('keydown', function (e) {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        e.preventDefault();
        var j = (i + (e.key === 'ArrowRight' ? 1 : LADDER.length - 1)) % LADDER.length;
        harmState.win = LADDER[j];
        harm(host, { window: LADDER[j], focus: true });
      });
    });
    if (!d || d.heard === false) {
      var P = window.PixelKit;
      box.appendChild(P ? P.noRecord(doc, d && d.first_ms ? dayWord(d.first_ms) : null) : el('span', 'hint', 'no record yet'));
      return box;
    }
    box.appendChild(el('p', 'xs', 'Raid takes ore; Patrol takes hours.'));
    var T = harmTotals(d);
    var tl = box.appendChild(el('div', 'rowx g8 p1-totals v-list'));
    tl.setAttribute('aria-label', 'Totals');
    var item = function (label, words) { var it = li(tl, 'xs'); it.appendChild(el('span', 'lbl-s hint', label + NB)); put(it, words); return it; };
    item('Ore', commas(T.ore_taken) + ' taken' + SEP + commas(T.ore_lost) + ' lost');
    item('Hours by fire', (T.raw.dealt ? T.dealt : '0') + ' by our fire' + SEP + (T.raw.by_fire ? T.by_fire : '0') + ' by theirs');
    item('Lost in raids', (T.raw.own ? T.own : '0') + ' their own acts' + (T.own_by.length ? SEP + T.own_by.join(', ') : ''));
    item('Structs destroyed', commas(T.structs_us) + ' by our fire' + SEP + commas(T.structs_them) + ' by theirs');
    // Our side of time taken: the newest erasure by our fire, told from its record.
    var ours = (d.stories || []).filter(function (r) { var kv = r.kv || {}; return kv.cause === 'fire' && kv.attacker && kv.owner_guild !== undefined && kv.raider == null && !isOurs(kv.owner); })[0];
    if (ours) {
      var kv = ours.kv, st = box.appendChild(el('div', 'pnl p1-ours'));
      st.setAttribute('role', 'group');
      st.setAttribute('aria-label', 'Our side of time taken');
      var sh = st.appendChild(el('div', 'pnl-h'));
      sh.appendChild(el('h3', 'lbl', 'Our side of time taken' + SEP + dayWord(num(ours.ts_ms)) + ' ' + hhmm(num(ours.ts_ms))));
      var pct = num(kv.short_of_ripe_blocks) != null && num(kv.blocks) ? Math.round(100 * kv.blocks / (num(kv.blocks) + num(kv.short_of_ripe_blocks))) : null;
      st.appendChild(el('p', 'big', erased(kv, num(d.block_ms))));
      st.appendChild(el('p', 'xs', str(kv.attacker_name || nameFor(kv.attacker)) + '\'s fire destroyed ' + str(kv.owner_name || nameFor(kv.owner)) + '\'s ' + rigWord(kv.type) + ' on ' + str(kv.planet) + (pct != null ? SEP + pct + '% of a ' + (kv.work === 'refining' ? 'refine' : 'mine') + ' cycle' : '')));
    }
    var tbl = box.appendChild(harmTable(d));
    tbl.setAttribute('aria-label', 'Harm dealt and taken, per guild, ' + harmState.win);
    applyContest(box);
    return box;
  }
  var NAMES = {};
  function nameFor(id) { return NAMES[str(id)] || id; }
  function isOurs(id) { return Object.prototype.hasOwnProperty.call(NAMES, str(id)); }
  function harm(host, o) {
    o = o || {};
    if (o.window && LADDER_MS[o.window]) harmState.win = o.window;
    var w = host.appendChild(el('p', 'hint p8', 'Reading the record'));
    w.setAttribute('role', 'status');
    return Promise.all([read0('mcp_harm', { window: harmState.win }), readNames(), contestOn == null ? read0('mcp_contest') : Promise.resolve(null)]).then(function (r) {
      NAMES = r[1] || {};
      if (r[2]) contestOn = !!r[2].running;
      var box = harmDraw(host, r[0]);
      if (o.focus) { var b = host.querySelector('[data-win="' + harmState.win + '"]'); if (b) try { b.focus(); } catch (e) { /* jsdom */ } }
      return box;
    });
  }

  // ── opening an after action ─────────────────────────────────────────────
  var mem = { pending: null };
  function store() { try { return window.localStorage; } catch (e) { return null; } }
  function pending() {
    if (mem.pending) return mem.pending;
    var s = store();
    try {
      var v = s && JSON.parse(s.getItem(PENDING_KEY) || 'null');
      if (v && /^2-\d+$/.test(str(v.planet)) && clockNow() - (num(v.at_ms) || 0) < DAY) { mem.pending = v; s.removeItem(PENDING_KEY); return v; }
    } catch (e) { /* none */ }
    return null;
  }
  /* Remember the raid and open Military › Raids, which leads with its After action. */
  function open(planet, o) {
    if (!/^2-\d+$/.test(str(planet))) return false;
    mem.pending = Object.assign({ planet: str(planet), at_ms: clockNow() }, o || {});
    var C = window.Command;
    if (C && C.go) { C.go('war', 'after'); return true; }
    // Another window (the raid view): hand it over, then ask the app to open Command there.
    var s = store();
    try { if (s) s.setItem(PENDING_KEY, JSON.stringify(mem.pending)); } catch (e) { /* the window still opens */ }
    invoke('open_board_window', { section: 'war/after' }).catch(function () { return null; });
    return true;
  }
  function clear() { mem.pending = null; }

  window.Payoff = {
    words: WORDS,
    model: model,
    beats: beats,
    read: read,
    after: after,
    harm: harm,
    landing: landing,
    goCommand: goCommand,
    open: open,
    pending: pending,
    clear: clear,
    LADDER: LADDER,
  };
})();
