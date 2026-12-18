/* Structs Desktop — Sim: challenges and your record (two tabs: CHALLENGES, RECORD).
 *
 * A battle is never drawn here: it opens in the simulator window, on the real
 * map. This room starts one (NEW BATTLE), addresses one to a player
 * (CHALLENGE), and lists the battles waiting in your conversations.
 *
 * Challenges live in Messages: a battle is a message that carries a battle
 * code (a challenge to beat, or a live invite), and its thread holds the runs.
 * Every such message carries its link, so ONE search of the chat account finds
 * them all; a room's timeline is only read when the server cannot search. Each
 * listed battle's state comes from its thread (`matrix_sim_thread`), read a few
 * at a time and kept for the session while it cannot change.
 *
 *   #sim/challenges                       the open ones
 *   #sim/challenges/stale                 sent or received a week ago and never answered (each can be cleared from this list)
 *   #sim/challenges/finished              the ones with a result
 *   #sim/record                           what you won and lost, battle by battle
 *   #sim/challenges/battle/<guild>/<room>/<event>   one battle: runs, talk, play
 *   #sim/challenges/new[/<name or id>]    pick a player to challenge
 *   #sim/raid/<planet>[/<raider>]         test a raid on that planet: the simulator's own raid mode
 *                                         (frontend/simulator-raid.js: `structs.sim.raid` = {planet, raider?, at_ms})
 *   #sim/siege/<planet>[/<raider>]        test a siege of a shut planet: their side as read, the siege's shots in order
 *                                         (mcp_siege_plan), the simulator's raid mode, and RAID FOR REAL (THE siege ticket)
 */
(function () {
  'use strict';
  const K = window.Kit, Shell = window.Shell;
  /* SITE is the host every battle link is written on (src-tauri/src/matrix/sim.rs). */
  const SITE = 'structs.app', PAGES = 2, ROOMS_READ = 16, ROWS_READ = 24, AT_ONCE = 4, HOLD_MS = 30000, FRESH_MS = 900000;
  /* A challenge nobody has answered in a week is stale: still there, no longer counted as open. */
  const STALE_MS = 7 * 86400000;
  /* The landing's LAST BATTLES: this many under a list of open challenges, twice as many when there are none. */
  const LAST_ROWS = 5;
  const said = v => (typeof v === 'string' && v.trim() ? v.trim() : '');
  const quiet = p => Promise.resolve().then(p).catch(() => null);
  const el = (text, t) => { const l = K.L(K.up(text), t); l.classList.add('el'); return l; };
  async function each(list, fn) { for (let i = 0; i < list.length; i += AT_ONCE) await Promise.all(list.slice(i, i + AT_ONCE).map(fn)); }

  /* What this player may do with a battle message (services.openSimulation checks it again before opening). */
  const roles = view => window.ConsoleSimulationRoles(view);

  const fleet = sim => (Array.isArray(sim && sim.units) && sim.units.length === 2 ? sim.units[0] + ' V ' + sim.units[1] : '—');
  const rules = sim => (sim && sim.kind === 'invite' ? 'LIVE · ' + K.span(Number(sim.block_ms) / 1000) : K.up(said(sim && sim.difficulty) || '—'));
  const mineOn = view => (view && Array.isArray(view.ladder) ? view.ladder.find(r => r && r.sender === view.me) || null : null);
  const verdictOf = o => { const v = said(o && o.verdict); return v === 'Victory' ? 'won' : v === 'Draw' ? 'draw' : v ? 'lost' : null; };
  /* A loss by walking away is a FORFEIT (matrix/sim.rs verdict): said as that, so "LOST · 00:11 · SHIPS LOST 0 OF 9" is not a riddle. */
  const forfeit = o => !!o && (o.forfeit === true || said(o.verdict) === 'Forfeit');
  const resultWord = (w, o) => (w === 'won' ? 'WON' : w === 'draw' ? 'DRAW' : forfeit(o) ? 'FORFEIT' : 'LOST');
  /* #83 #84: ONE component for a result of yours wherever it is drawn (the list's cell, the last battles, the record):
     a badge, WON solid, DRAW plain, LOST and FORFEIT red. A battle that holds no result of yours is hint text. */
  const resultBadge = (w, o) => K.B(resultWord(w, o), w === 'won' ? 'solid' : w === 'draw' ? 'default' : 'destructive');
  /* ONE answer to "does this battle carry a result of yours, and which": the list's cell, the count over the
     finished list and the record all read it (D16: the count said 5 where four rows showed a result, because it
     counted a run of yours on a live battle that the row itself showed as EXPIRED). A live battle's result is its
     winner, for those who sat in it; a challenge's is your own best run. → {verdict, outcome, ts} or null. */
  function resultOf(r) {
    const v = r.view, live = v && v.live;
    if (!v) return null;
    if (r.sim.kind === 'invite') {
      const inIt = (v.author && v.author.self) || (live && live.guest === v.me);
      return live && said(live.state) === 'ended' && said(live.winner) && inIt ? { verdict: live.winner === v.me ? 'won' : 'lost', outcome: null, ts: Number(live.ts) || Number(r.message.ts) } : null;
    }
    const mine = mineOn(v), w = mine ? verdictOf(mine.outcome) : null;
    return w ? { verdict: w, outcome: mine.outcome, ts: Number(mine.ts) || Number(r.message.ts) } : null;
  }
  /* Stale challenges a player has cleared from their list, kept on this device (nothing is deleted from the conversation). */
  const CLEARED = 'structs.sim.cleared';
  const cleared = () => { try { const v = JSON.parse(localStorage.getItem(CLEARED) || '[]'); return new Set(Array.isArray(v) ? v.filter(x => typeof x === 'string') : []); } catch (e) { return new Set(); } };
  const clear = ids => { try { const all = [...cleared(), ...ids].slice(-400); localStorage.setItem(CLEARED, JSON.stringify(all)); } catch (e) { /* the list stays as it was */ } };

  /* What was read last, for this session: the list for a short while, a thread until it can change. */
  const memo = { who: '', at: 0, data: null, threads: new Map(), heard: false };
  const forget = () => { memo.at = 0; memo.data = null; for (const [k, t] of memo.threads) if (!t.settled) memo.threads.delete(k); };
  function hear() {
    if (memo.heard) return;
    const ev = window.__TAURI__ && window.__TAURI__.event;
    if (!ev || !ev.listen) return;
    memo.heard = true;
    /* A battle message arriving anywhere makes the list stale. */
    ev.listen('matrix::timeline', e => { const p = (e && e.payload) || {}; if ((p.messages || []).some(m => m && m.sim)) forget(); });
  }
  const settled = view => !!view && !!view.frame && view.frame.kind === 'invite' && ['ended', 'cancelled'].includes(said(view.live && view.live.state));
  async function thread(S, r) {
    const key = [r.net.guild_id, r.room.room_id, r.message.event_id].join(' '), had = memo.threads.get(key);
    if (had && (had.settled || Date.now() - had.at < HOLD_MS)) return had.view;
    const view = await quiet(() => S.simulation(r.net.guild_id, r.room.room_id, r.message.event_id));
    if (view) memo.threads.set(key, { view, at: Date.now(), settled: settled(view) }); else memo.threads.delete(key);
    return view;
  }
  /* The battle messages of one chat account: [{room, message}], or null when the server cannot search. */
  async function searched(S, net, rooms) {
    const byId = new Map(rooms.map(r => [r.room_id, r])), out = [];
    let next = null;
    for (let page = 0; page < PAGES; page++) {
      const p = await S.commsSearch(net.guild_id, null, SITE, next, net.user_id);
      if (!p || !Array.isArray(p.hits)) throw Error('Search unavailable.');
      for (const h of p.hits) { const room = h && byId.get(h.room_id); if (room && h.message) out.push({ room, message: h.message }); }
      next = said(p.next_batch);
      if (!next) break;
    }
    return out;
  }

  /* Read the battles out of this player's conversations. */
  async function scan(S) {
    hear();
    const status = await S.commsStatus();
    const nets = (Array.isArray(status && status.networks) ? status.networks : []).filter(n => n && n.logged_in && said(n.guild_id));
    if (!nets.length) return { signedIn: false, rows: [], read: 0, unread: 0, results: [] };
    const who = nets.map(n => n.guild_id + ' ' + n.user_id).join('|');
    if (who !== memo.who) { memo.who = who; memo.threads.clear(); forget(); }
    if (memo.data && Date.now() - memo.at < HOLD_MS) return memo.data;
    const found = [], results = [];
    let read = 0, unread = 0;
    const take = (net, room, m) => {
      if (!m || !m.sim || !said(m.sim.battle) || !said(m.event_id)) return;
      if (m.sim.kind === 'result') { if (m.self && m.sim.outcome) results.push({ sim: m.sim, ts: Number(m.ts) || 0 }); return; }
      if (m.sim.kind === 'challenge' || m.sim.kind === 'invite') found.push({ net, room, message: m, sim: m.sim, view: null });
    };
    for (const net of nets) {
      const dir = await quiet(() => S.commsRooms(net.guild_id));
      if (!dir || !Array.isArray(dir.rooms)) { unread++; continue; }
      const rooms = dir.rooms.filter(r => r && r.joined && !r.system && !r.sim_match && !r.encrypted && !r.superseded);
      const hits = await quiet(() => searched(S, net, rooms));
      if (hits) { read += rooms.length; for (const h of hits) take(net, h.room, h.message); continue; }
      /* No search on this server: read the conversations themselves, people first, a few at a time. */
      const some = rooms.sort((a, b) => (b.player_id ? 1 : 0) - (a.player_id ? 1 : 0)).slice(0, ROOMS_READ);
      await each(some, async room => {
        const t = await quiet(() => S.commsTimeline(net.guild_id, room.room_id));
        if (!t || !Array.isArray(t.messages)) { unread++; return; }
        read++;
        for (const m of t.messages) take(net, room, m);
      });
    }
    found.sort((a, b) => (Number(b.message.ts) || 0) - (Number(a.message.ts) || 0));
    const rows = found.slice(0, ROWS_READ);
    await each(rows, async r => { r.view = await thread(S, r); });
    const data = { signedIn: true, rows, read, unread, results };
    /* Only a complete reading is kept. */
    if (!unread && rows.every(r => r.view)) { memo.data = data; memo.at = Date.now(); }
    return data;
  }
  /* A row's state: [group, cell, result]. group is open (something to do or wait for), stale (a challenge
     nobody answered in STALE_MS: it can still be played from its own screen) or done (it has a result). */
  function stateOf(r, act) {
    const v = r.view, m = r.message, age = Date.now() - Number(m.ts);
    if (!v) return ['open', K.L('—', 'hint')];
    const mine = mineOn(v);
    if (r.sim.kind === 'invite') {
      const live = v.live || {}, state = said(live.state), can = roles(v);
      if (state === 'ended') {
        const res = resultOf(r);
        if (res) return ['done', resultBadge(res.verdict, res.outcome)];
        return ['done', said(live.winner_name) ? el(live.winner_name + ' WON', 'hint') : K.L('ENDED', 'hint')];
      }
      if (state === 'cancelled') return ['done', K.L('CANCELLED', 'hint')];
      if (can.includes('guest')) return ['open', K.link('ACCEPT', () => act(r, 'guest'), 'primary')];
      if (can.includes('watch')) return ['open', (v.author && v.author.self) || live.guest === v.me ? K.B(state === 'live' ? 'LIVE' : 'LOBBY', 'warning') : K.link('WATCH', () => act(r, 'watch'))];
      if (v.author && v.author.self && age <= FRESH_MS) return ['open', K.B('WAITING', 'warning')];
      return ['done', K.L('EXPIRED', 'hint')];
    }
    const res = resultOf(r);
    if (res) return ['done', resultBadge(res.verdict, res.outcome)];
    /* A run of yours that carries no verdict is a run, not a result. */
    if (mine) return ['done', K.L('PLAYED', 'hint')];
    if (v.author && v.author.self) {
      /* One you sent: answered when anyone else has run it. */
      const theirs = (Array.isArray(v.ladder) ? v.ladder : []).filter(x => x && x.sender !== v.me), best = theirs[0];
      /* Their run is not a result of yours: hint text, never your teal. */
      if (best) return ['done', el((said(best.name) || 'ANSWERED') + ' · ' + (said(best.outcome && best.outcome.verdict) || '—') + (theirs.length > 1 ? ' +' + (theirs.length - 1) : ''), 'hint')];
      return age > STALE_MS ? ['stale', K.L('NO ANSWER', 'hint')] : ['open', K.L('SENT', 'hint')];
    }
    return age > STALE_MS ? ['stale', K.L('NOT PLAYED', 'hint')] : ['open', K.link('PLAY', () => act(r, 'practice'), 'primary')];
  }
  /* Every battle this player has a result in, best result per battle: [{name, against, pid, verdict, outcome, ts, hash}]. */
  function played(data) {
    const best = new Map(), order = { won: 3, draw: 2, lost: 1 };
    const take = (key, row) => { if (!row.verdict || !key) return; const had = best.get(key); if (!had || order[row.verdict] > order[had.verdict]) best.set(key, row); };
    for (const r of data.rows) {
      const v = r.view, res = resultOf(r), self = !!(r.message.self || (v && v.author && v.author.self));
      if (!res) continue;
      const against = self ? said(r.room.name) : said(r.message.sender_name) || said(v && v.author && v.author.name), pid = self ? r.room.player_id : playerOf(r.message, v);
      take(battleKey(r), Object.assign({ name: said(r.sim.name) || 'BATTLE', against, pid, hash: battleHash(r), rules: rules(r.sim), fleet: fleet(r.sim) }, res));
    }
    for (const x of data.results) take(x.sim.battle, { name: said(x.sim.name) || 'BATTLE', against: said(x.sim.difficulty) ? 'THE COMPUTER' : '', pid: null, verdict: verdictOf(x.sim.outcome), outcome: x.sim.outcome, ts: Number(x.ts) || 0, hash: null, rules: rules(x.sim), fleet: fleet(x.sim) });
    return [...best.values()].sort((a, b) => b.ts - a.ts);
  }
  /* What a battle is counted under on the record: a challenge by its battle (run twice, it is one battle), a live one by its own message. */
  const battleKey = r => (r.sim.kind === 'invite' ? r.message.event_id : r.sim.battle);
  const resulted = r => !!resultOf(r);
  /* The record in four figures, the same on the landing and on RECORD. */
  function tally(rec) {
    const gaveUp = rec.rows.filter(x => x.verdict === 'lost' && forfeit(x.outcome)).length;
    return K.grid(4, K.stat('WON', K.num(rec.won), null, 'primary'), K.stat('LOST', K.num(rec.lost), gaveUp ? gaveUp + ' BY FORFEIT' : null), K.stat('DRAWN', K.num(rec.draw)), K.stat('BATTLES', K.num(rec.played), 'WITH YOUR RESULT'));
  }
  function record(data) {
    const all = played(data), n = w => all.filter(x => x.verdict === w).length;
    return { won: n('won'), lost: n('lost'), draw: n('draw'), played: all.length, rows: all };
  }
  const battleHash = r => '#sim/challenges/battle/' + [r.net.guild_id, r.room.room_id, r.message.event_id].map(encodeURIComponent).join('/');
  /* Who a battle message is from, as a player id (the message's own, else the id in its chat address). */
  const playerOf = (m, v) => { const id = said(m && m.player_id) || said(v && v.author && v.author.player_id) || (/^@(1-\d{1,9}):/.exec(said(m && m.sender)) || [])[1] || ''; return /^1-\d{1,9}$/.test(id) ? id : null; };
  /* A name that opens that player's dossier, when the player is known. */
  function person(name, pid, t) {
    if (!pid) return el(name, t);
    name = Shell.named(name, pid); /* their id alone while names are hidden (M-22) */
    const a = K.el('a', 'el'); a.href = '#'; a.title = K.up(name); a.dataset.dossier = pid; a.setAttribute('aria-label', 'Open ' + K.up(name));
    a.append(K.L(K.up(name), t || 'accent'));
    a.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); Shell.dossier(pid); });
    return a;
  }

  function challenges(ctx) {
    const { host, S } = ctx, group = ctx.rest[0] === 'finished' ? 'done' : ctx.rest[0] === 'stale' ? 'stale' : 'open';
    const status = K.col();
    const fresh = K.btn('NEW BATTLE', 'secondary', async () => {
      K.disable(fresh, true); status.replaceChildren();
      try { await S.openSimulator(); } catch (e) { if (ctx.alive()) status.replaceChildren(K.failed(e)); }
      K.disable(fresh, false);
    });
    const filters = K.chips();
    const head = K.row(filters, K.sp(), K.link('READ AGAIN', () => { forget(); ctx.refresh(); }), fresh, K.btn('CHALLENGE', 'primary', '#sim/challenges/new'));
    host.append(head, status);
    const tabs = (open, stale, done) => filters.replaceChildren(K.chip('OPEN' + (open == null ? '' : ' ' + open), group === 'open', '#sim/challenges'), ...(stale ? [K.chip('STALE ' + stale, group === 'stale', '#sim/challenges/stale')] : []), K.chip('FINISHED' + (done == null ? '' : ' ' + done), group === 'done', '#sim/challenges/finished'));
    tabs(null, group === 'stale' ? '' : 0, null);

    /* Opening a battle. Joining a live one seats you in its match: that goes through the ticket. */
    async function act(r, role) {
      status.replaceChildren();
      const open = () => S.openSimulation(r.view, role, ctx.alive);
      if (role === 'guest') {
        const ok = await Shell.ticket({
          title: 'JOIN THE BATTLE',
          rows: [['FROM', said(r.view.author && r.view.author.name) || '—'], ['FLEETS', fleet(r.sim)], ['RULES', rules(r.sim)], ['PLAYED IN', 'THE SIMULATOR', 'primary']],
          verb: 'JOIN', sign: () => open().then(() => ({ message: 'SIMULATOR OPENED' })),
        });
        forget();
        if (ok && ctx.alive()) ctx.refresh();
        return;
      }
      status.replaceChildren(K.loading('OPENING THE SIMULATOR'));
      try { await open(); forget(); if (ctx.alive()) status.replaceChildren(); }
      catch (e) { forget(); if (ctx.alive()) status.replaceChildren(K.failed(e, ctx.refresh)); }
    }

    ctx.load(() => scan(S), data => {
      if (!data.signedIn) return K.row(K.empty('MESSAGES IS SIGNED OUT'), K.sp(), K.link('SIGN IN', '#comms'));
      /* A stale challenge cleared from this list stays cleared here (W2: a 67-day-old one could not be put away). */
      const gone = cleared();
      const all = data.rows.map(r => { const [g, cell] = stateOf(r, act); return { r, g, cell }; }).filter(x => !(x.g === 'stale' && gone.has(x.r.message.event_id)));
      const shown = all.filter(x => x.g === group), n = g => all.filter(x => x.g === g).length;
      tabs(n('open'), n('stale'), n('done'));
      /* FINISHED is every challenge that is over; RECORD is only the battles you have a result in. The finished list
         says how many of its battles carry a result of yours, counted the way the record counts them (D16). */
      const done = all.filter(x => x.g === 'done'), yours = new Set(done.filter(x => resulted(x.r)).map(x => battleKey(x.r))).size, without = done.filter(x => !resulted(x.r)).length;
      const split = group === 'done' && done.length ? K.row(K.L('YOUR RESULT ' + yours, 'hint'), K.L('NO RESULT OF YOURS ' + without, 'hint'), K.sp(), K.link('RECORD', '#sim/record')) : null;
      if (split) split.dataset.split = yours + '/' + done.length;
      /* Who it is with: the sender, or for one you sent, who it went to. Either opens their dossier. */
      const from = r => (r.message.self ? K.row(K.L('YOU →', 'hint'), person(said(r.room.name) || 'A CONVERSATION', /^1-\d{1,9}$/.test(r.room.player_id || '') ? r.room.player_id : null)) : person(said(r.message.sender_name) || said(r.message.sender) || '—', playerOf(r.message, r.view)));
      const put = ids => { clear(ids); forget(); ctx.refresh(); };
      const list = (rows, what) => {
        const stale = what === 'stale';
        const t = K.table([['WITH', 24], ['BATTLE', 20], ['FLEETS', 10], ['RULES', 14], ['AGE', 10], ['STATE', 22]],
          rows.map(x => [from(x.r), el(said(x.r.sim.name) || 'BATTLE'), fleet(x.r.sim), rules(x.r.sim), K.ago(Number(x.r.message.ts)),
            stale ? K.tight(x.cell, K.sp(), K.name(K.link('CLEAR', () => put([x.r.message.event_id])), 'Clear ' + K.up(said(x.r.sim.name) || 'battle') + ' from this list')) : x.cell]),
          /* A row is a battle; the person in it still ends the row with their doors. */
          { onRow: i => Shell.go(battleHash(rows[i].r)), label: what === 'done' ? 'Finished battles' : stale ? 'Stale challenges' : 'Open challenges',
            doors: (r, i) => { const x = rows[i].r, id = x.message.self ? x.room.player_id : playerOf(x.message, x.view); return id ? K.personDoors(id, null, x.message.self ? said(x.room.name) : said(x.message.sender_name)) : null; } });
        [...t.querySelectorAll('tbody tr')].forEach((tr, i) => tr.setAttribute('aria-label', K.up((said(rows[i].r.sim.name) || 'Battle') + ', ' + (rows[i].r.message.self ? 'sent to ' + (said(rows[i].r.room.name) || 'a conversation') : 'from ' + (said(rows[i].r.message.sender_name) || 'a player')))));
        return t;
      };
      const warn = data.unread ? K.alert(K.num(data.unread) + (data.unread === 1 ? ' CONVERSATION' : ' CONVERSATIONS') + ' NOT READ', 'warning') : null;
      if (group !== 'open') {
        const table = shown.length ? list(shown, group) : K.empty(group === 'done' ? 'NO FINISHED BATTLES' : 'NOTHING STALE');
        const sweep = group === 'stale' && shown.length > 1 ? K.row(K.sp(), K.link('CLEAR ALL ' + shown.length, () => put(shown.map(x => x.r.message.event_id)))) : null;
        /* A reading that missed conversations says so; a whole one says nothing about itself. */
        return [warn, split, sweep, table];
      }
      /* The landing leads with what exists (B2, P13: an empty sheet with FINISHED 7 a click away): the open
         challenges when there are any, then your record in four figures and the last battles, each a row to its page. */
      const rec = record(data), last = done.slice(0, shown.length ? LAST_ROWS : LAST_ROWS * 2);
      const state = K.tight(K.B('NO OPEN CHALLENGES'), K.sp(), n('stale') ? K.link('STALE ' + n('stale'), '#sim/challenges/stale') : null);
      const tiles = rec.played ? tally(rec) : null;
      if (tiles) tiles.dataset.record = rec.won + '/' + rec.lost + '/' + rec.draw;
      const lately = last.length ? K.sec('LAST BATTLES · ' + done.length, list(last, 'done'), K.tight(done.length > last.length ? K.link('ALL ' + done.length + ' FINISHED', '#sim/challenges/finished') : null, K.sp(), rec.played ? K.link('RECORD', '#sim/record') : null)) : null;
      if (lately) lately.dataset.lately = String(last.length);
      return [warn, shown.length ? list(shown, 'open') : all.length ? state : K.empty('NO OPEN CHALLENGES'), tiles, lately];
    }, 'READING CHALLENGES');
  }

  /* Your record: what you won, lost and drew, and each battle you have a result in. */
  function recordView(ctx) {
    const { S } = ctx;
    ctx.load(() => scan(S), data => {
      if (!data.signedIn) return K.row(K.empty('MESSAGES IS SIGNED OUT'), K.sp(), K.link('SIGN IN', '#comms'));
      const rec = record(data);
      if (!rec.played) return [K.empty('NO BATTLES PLAYED'), K.row(K.link('CHALLENGES', '#sim/challenges'))];
      /* LOST is the result; the ships that went down are SHIPS LOST. */
      const table = K.table([['BATTLE', 22], ['AGAINST', 22], ['FLEETS', 10], ['RESULT', 12], ['TIME', 10], ['SHIPS LOST', 12], ['WHEN', 12]], rec.rows.map(x => {
        const o = x.outcome || {};
        return [el(x.name), x.against ? person(x.against, /^1-\d{1,9}$/.test(x.pid || '') ? x.pid : null) : '—', x.fleet, resultBadge(x.verdict, x.outcome), said(o.time) || '—', o.lost == null ? '—' : o.lost + (o.fielded == null ? '' : ' OF ' + o.fielded), x.ts ? K.ago(x.ts) : '—'];
      }), { onRow: i => { if (rec.rows[i].hash) Shell.go(rec.rows[i].hash); }, doors: (r, i) => (/^1-\d{1,9}$/.test(rec.rows[i].pid || '') ? K.personDoors(rec.rows[i].pid, null, rec.rows[i].against) : null) });
      return [tally(rec), table,
        data.unread ? K.alert(K.num(data.unread) + (data.unread === 1 ? ' CONVERSATION' : ' CONVERSATIONS') + ' NOT READ', 'warning') : null];
    }, 'READING YOUR RECORD');
  }

  /* One battle: who posted it, the best runs, the talk in its thread, and the way in. */
  function battle(ctx) {
    const { host, S } = ctx, [, guildId, roomId, eventId] = ctx.rest;
    const back = finished => K.back('CHALLENGES', finished ? '#sim/challenges/finished' : '#sim/challenges');
    const pid = x => { const id = said(x && x.player_id) || (/^@(1-\d{1,9}):/.exec(said(x && x.sender)) || [])[1] || ''; return /^1-\d{1,9}$/.test(id) ? id : null; };
    if (!/^0-\d{1,9}(#1-\d{1,9})?$/.test(guildId || '') || !said(roomId) || !said(eventId)) { host.append(back(), K.empty('NO SUCH BATTLE')); return; }
    const status = K.col();
    ctx.load(async () => {
      const view = await S.simulation(guildId, roomId, eventId);
      if (!view || view.guild_id !== guildId || view.room_id !== roomId || view.event_id !== eventId || !view.frame || !said(view.frame.battle)) throw Error('Battle reading unavailable.');
      return view;
    }, view => {
      const f = view.frame, live = view.live || null, can = roles(view), ladder = Array.isArray(view.ladder) ? view.ladder : [];
      const labels = { practice: 'PLAY', guest: 'ACCEPT', watch: 'WATCH' };
      const buttons = can.map(role => {
        const b = K.btn(labels[role], role === 'watch' ? 'secondary' : 'primary', async () => {
          status.replaceChildren();
          const open = () => S.openSimulation(view, role, ctx.alive);
          if (role === 'guest') {
            const ok = await Shell.ticket({ title: 'JOIN THE BATTLE', rows: [['FROM', said(view.author && view.author.name) || '—'], ['FLEETS', fleet(f)], ['RULES', rules(f)], ['PLAYED IN', 'THE SIMULATOR', 'primary']], verb: 'JOIN', sign: () => open().then(() => ({ message: 'SIMULATOR OPENED' })) });
            forget();
            if (ok && ctx.alive()) ctx.refresh();
            return;
          }
          K.disable(b, true); forget();
          try { await open(); } catch (e) { if (ctx.alive()) status.replaceChildren(K.failed(e, ctx.refresh)); }
          K.disable(b, false);
        });
        return b;
      });
      const runs = ladder.length
        ? K.table([['#', 8], ['PLAYER', 34], ['RESULT', 22], ['TIME', 16], ['SHIPS LOST', 20]], ladder.map(r => {
          const o = r.outcome || {}, w = verdictOf(o);
          return [String(r.rank == null ? '—' : r.rank), r.sender === view.me ? el(said(r.name) || 'YOU', 'primary') : person(said(r.name) || said(r.sender) || '—', pid(r)),
            K.L(K.up(said(o.verdict) || '—'), w === 'won' ? 'primary' : w === 'lost' ? 'destructive' : null), said(o.time) || '—',
            o.lost == null ? '—' : o.lost + (o.fielded == null ? '' : ' OF ' + o.fielded) + (o.current === false ? ' · OLD RULES' : '')];
        }), { onRow: i => { const id = ladder[i].sender === view.me ? null : pid(ladder[i]); if (id) Shell.dossier(id); }, doors: (r, i) => (ladder[i].sender !== view.me && pid(ladder[i]) ? K.personDoors(pid(ladder[i]), null, said(ladder[i].name)) : null) })
        : K.empty('NO RUNS YET');
      const talk = (Array.isArray(view.replies) ? view.replies : []).slice(-5).map(m => {
        const line = K.row(el(said(m.name) || said(m.sender) || '—', m.self ? 'primary' : 'hint'));
        const body = K.T(String(m.body == null ? '' : m.body).slice(0, 240));
        const c = K.col(line, body); c.style.gap = '0';
        return c;
      });
      const seat = [];
      if (f.kind === 'invite') {
        const state = said(live && live.state);
        seat.push(K.kv('STATE', state ? K.up(state) : can.includes('guest') ? 'WAITING FOR YOU' : 'NO MATCH YET', state === 'live' ? 'warning' : can.includes('guest') ? 'primary' : null));
        if (live && said(live.guest_name)) seat.push(K.kv('GUEST', el(live.guest_name)));
        if (live && said(live.winner_name)) seat.push(K.kv('WON BY', el(live.winner_name, 'primary')));
      }
      const left = K.stack(K.sec('BEST RUNS · ' + ladder.length, runs), talk.length ? K.sec('TALK · ' + K.num(view.reply_count == null ? talk.length : view.reply_count), ...talk) : null);
      const right = K.stack(
        K.sec('BATTLE',
          K.kv('FROM', view.author && view.author.self ? el('YOU') : person(said(view.author && view.author.name) || '—', pid(view.author))),
          K.kv('IN', el(said(view.room_name) || 'A CONVERSATION')),
          K.kv('FLEETS', fleet(f)), K.kv('RULES', rules(f)),
          f.kind !== 'invite' && said(f.difficulty) && f.block_ms ? K.kv('BLOCK', K.span(Number(f.block_ms) / 1000)) : null,
          K.kv('POSTED', Number.isFinite(view.ts) ? K.ago(view.ts) + ' AGO' : '—'),
          ...seat),
        buttons.length ? K.row(...buttons) : null,
        S.behaviourFromLayout ? K.row(K.btn('SAVE AS BEHAVIOUR', 'secondary', () => saveBehaviour(ctx, f, status))) : null,
        K.link('OPEN MESSAGES', '#comms'));
      const title = K.row(back(!can.length), K.L(K.up(said(f.name) || 'BATTLE')), K.sp(), K.B('SIMULATION', 'warning'));
      return [title, status, K.grid('minmax(0, 1fr) 210px', left, right)];
    }, 'READING THE BATTLE');
  }

  /* R4: SAVE AS BEHAVIOUR: the battle's fleet (its player side) becomes the fleet of a new Behaviour, the Raider's planet
     rows kept (mcp_behaviour_from_layout builds and validates the document; Armada's own save stores it). */
  async function saveBehaviour(ctx, f, status) {
    const { S } = ctx;
    const slug = t => String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
    let label = (said(f.name) || 'Sim fleet').slice(0, 60);
    const cell = () => { const l = K.L('…', 'hint'); l.classList.add('el'); return l; };
    const set = (n, text, tone) => { n.textContent = text == null || text === '' ? '—' : text; n.className = 'sui-text-label el' + (tone ? ' sui-text-' + tone : ''); };
    const fleetC = cell(), buildsC = cell(), blindC = cell(), nowC = cell();
    let turn = 0;
    async function preview() {
      const mine = ++turn;
      set(fleetC, '…', 'hint'); set(buildsC, '…', 'hint'); set(blindC, '…', 'hint'); set(nowC, '…', 'hint');
      try {
        const r = await S.behaviourFromLayout(f.battle, 'raider', slug(label) || 'sim-fleet', label);
        if (mine !== turn) return;
        const p = r && r.profile, rows = p && Array.isArray(p.loadout) ? p.loadout : [];
        const fleetRows = rows.filter(e => e.target === 'fleet');
        set(fleetC, fleetRows.length ? fleetRows.map(e => e.want + ' ' + K.up(e.type_name) + ' · ' + K.up(e.ambit)).join(', ') : '—');
        set(buildsC, rows.filter(e => e.target === 'planet').map(e => K.up(e.type_name)).join(', ') || 'NOTHING');
        const blind = r && r.preview && Array.isArray(r.preview.blind) ? r.preview.blind : [];
        set(blindC, blind.length ? K.up(blind.join(', ')) : 'NONE', blind.length ? 'warning' : 'primary');
        set(nowC, 'READY TO SAVE', 'primary');
      } catch (e) { if (mine === turn) set(nowC, K.up(String((e && e.message) || e)), 'destructive'); }
    }
    const name = K.input('Behaviour name', 'NAME', label, v => { label = v.trim().slice(0, 60); clearTimeout(name.t); name.t = setTimeout(preview, 300); });
    preview();
    const ok = await Shell.ticket({
      title: 'Save as behaviour', w: 380, verb: 'SAVE',
      rows: [['NAME', name], ['FLEET', fleetC], ['PLANET', buildsC], ['BLIND IN', blindC], ['FROM', 'THE RAIDER BEHAVIOUR'], ['NOW', nowC]],
      sign: async () => {
        if (!slug(label)) throw Error('Give the Behaviour a name.');
        const [arm, r] = await Promise.all([S.armada(true), S.behaviourFromLayout(f.battle, 'raider', slug(label), label)]);
        const operator = arm && arm.primary && arm.primary.player_id, base = arm && (arm.profiles || []).find(p => p.id === (r && r.base));
        if (!operator || !base || !r || !r.profile) throw Error('Behaviours unavailable. Try again.');
        await S.saveProfile(base, r.profile, operator);
        return { message: 'BEHAVIOUR SAVED · ' + K.up(label) };
      },
    });
    if (ok && ctx.alive()) status.replaceChildren(K.alert('SAVED · ' + K.up(label), 'default', 'success'), K.link('BEHAVIOURS', '#armada/behaviours'));
  }

  /* Pick a player: the simulator opens with the battle addressed to them. */
  function pick(ctx) {
    const { host, S } = ctx, list = K.col(), status = K.col();
    let seq = 0, timer = null;
    ctx.cleanup(() => { clearTimeout(timer); seq++; });
    async function challenge(id, link) {
      K.disable(link, true); status.replaceChildren(K.loading('OPENING THE SIMULATOR'));
      try { await S.challengePlayer(id); if (ctx.alive()) status.replaceChildren(K.alert('SIMULATOR OPENED FOR ' + id, 'default', 'success')); }
      catch (e) { if (ctx.alive()) status.replaceChildren(K.failed(e)); }
      K.disable(link, false);
    }
    /* Guild ids to names, from the directory the guild cards read (T3): the id stays on the title. */
    const guilds = new Map();
    quiet(() => S.guildBanks()).then(b => { for (const x of (b && b.banks) || []) if (x && said(x.guild_id) && said(x.name)) guilds.set(x.guild_id, x.name); if (ctx.alive() && shownRows) paintRows(shownRows); });
    /* A row that carries its guild's name (mcp_player_search `guild_name`) says it; else the directory's; the id only when neither knows one. */
    const guild = (id, name) => { if (!said(id)) return '—'; const known = said(name) && said(name) !== id ? said(name) : guilds.get(id) || '', n = el(known || id); n.title = known ? known + ' ' + id : id; if (known) n.dataset.guild = id; return n; };
    let shownRows = null;
    function paintRows(rows) {
      shownRows = rows;
      list.replaceChildren(K.table([['PLAYER', 36], ['ID', 16], ['GUILD', 26], ['DO', 22]], rows.map(p => {
        const go = K.name(K.link('CHALLENGE', () => challenge(p.player_id, go), 'primary'), 'Challenge ' + K.up(said(p.username) || p.player_id));
        return [el(said(p.username) || p.player_id), K.link(p.player_id, () => Shell.dossier(p.player_id)), guild(p.guild_id, p.guild_name), go];
      }), { onRow: i => Shell.dossier(rows[i].player_id), doors: (r, i) => K.personDoors(rows[i].player_id, rows[i].planet_id, said(rows[i].username)) }));
    }
    /* With nothing typed: the players your last battles were with, newest first, one click each (W12). */
    async function recents() {
      const mine = seq;
      shownRows = null;
      list.replaceChildren(K.loading('READING YOUR BATTLES'));
      const data = await quiet(() => scan(S));
      if (mine !== seq || !ctx.alive()) return;
      const seen = new Map();
      for (const r of (data && data.rows) || []) {
        /* In a direct conversation the other party is the room's own player, whoever sent the message. */
        const self = !!r.message.self, id = self ? r.room.player_id : playerOf(r.message, r.view) || r.room.player_id;
        if (!/^1-\d{1,9}$/.test(id || '') || seen.has(id)) continue;
        seen.set(id, { id, name: self ? said(r.room.name) : said(r.message.sender_name) || said(r.view && r.view.author && r.view.author.name), ts: Number(r.message.ts) || 0, battle: said(r.sim.name) || 'BATTLE' });
      }
      const rows = [...seen.values()].slice(0, 8);
      if (!rows.length) { list.replaceChildren(K.empty('NO RECENT OPPONENTS')); return; }
      const table = K.table([['RECENT OPPONENT', 34], ['ID', 16], ['LAST BATTLE', 22], ['AGE', 10], ['DO', 18]], rows.map(p => {
        const go = K.name(K.link('CHALLENGE', () => challenge(p.id, go), 'primary'), 'Challenge ' + K.up(p.name || p.id));
        return [person(p.name || p.id, p.id), p.id, el(p.battle), p.ts ? K.ago(p.ts) : '—', go];
      }), { onRow: i => Shell.dossier(rows[i].id), doors: (r, i) => K.personDoors(rows[i].id, null, rows[i].name) });
      table.dataset.recents = String(rows.length);
      list.replaceChildren(table);
    }
    async function search(q) {
      const mine = ++seq;
      q = q.trim();
      if (q.length < 2) { recents(); return; }
      list.replaceChildren(K.loading('SEARCHING'));
      try {
        const answer = await S.playerSearch(q);
        if (mine !== seq || !ctx.alive()) return;
        const rows = (Array.isArray(answer && answer.results) ? answer.results : []).filter(p => p && /^1-\d{1,9}$/.test(p.player_id || '')).slice(0, 12);
        if (!rows.length) { list.replaceChildren(K.empty('NO PLAYER FOUND')); return; }
        paintRows(rows);
      } catch (e) {
        if (mine !== seq || !ctx.alive()) return;
        list.replaceChildren(K.failed(e, () => search(q)));
      }
    }
    const field = K.input('Player', 'NAME OR PLAYER ID', said(ctx.rest[1]), v => { clearTimeout(timer); timer = setTimeout(() => search(v), 180); });
    host.append(K.row(K.back('CHALLENGES', '#sim/challenges'), K.L('CHALLENGE A PLAYER'), K.sp(), K.B('SIMULATION', 'warning')), field, status, list);
    search(field.field.value);
    field.field.focus();
  }

  /* Test a raid in the simulator (W12): the raid's planet, and its raider when the link names one, are handed
     to the simulator's raid mode exactly as Armada's own "simulate" does (services.analyzeRaid writes the same
     `structs.sim.raid` note and opens the window; simulator-raid.js reads it). */
  const PLANET = /^2-\d{1,9}$/, PLAYER = /^1-\d{1,9}$/;
  async function handRaid(S, planet, raider) {
    const key = 'structs.sim.raid', note = JSON.stringify(Object.assign({ planet }, raider ? { raider } : {}, { at_ms: Date.now() }));
    localStorage.setItem(key, note);
    try { await S.openSimulator(); } catch (e) { if (localStorage.getItem(key) === note) localStorage.removeItem(key); throw e; }
  }
  function raidTest(ctx) {
    const { host, S } = ctx, planet = ctx.rest[1], raider = PLAYER.test(ctx.rest[2] || '') ? ctx.rest[2] : null;
    const top = K.row(K.back('CHALLENGES', '#sim/challenges'), K.L('TEST A RAID'), K.sp(), K.B('SIMULATION', 'warning'));
    if (!PLANET.test(planet || '')) { host.append(top, K.empty('NO SUCH PLANET')); return; }
    const status = K.col();
    const open = async () => {
      K.disable(go, true); status.replaceChildren(K.loading('OPENING THE SIMULATOR'));
      try { await handRaid(S, planet, raider); if (ctx.alive()) status.replaceChildren(K.alert('SIMULATOR OPENED ON ' + K.up(K.placeText(planet)), 'default', 'success')); }
      catch (e) { if (ctx.alive()) status.replaceChildren(K.failed(e)); }
      K.disable(go, false);
    };
    const go = K.btn('OPEN IN THE SIMULATOR', 'primary', open);
    /* The raider by name where a search knows one (the id stays on the title); filled in when it answers. */
    const raiderLink = raider ? K.link(raider, () => Shell.open(raider)) : null;
    if (raider) { raiderLink.title = raider; quiet(() => S.playerSearch(raider)).then(a => { const hit = ((a && a.results) || []).find(p => p && p.player_id === raider), name = hit && said(hit.username); if (name && name !== raider && ctx.alive()) raiderLink.firstChild.textContent = K.up(Shell.named(name, raider)); }); }
    /* (F) Their side as last read (the planet's own reading): where their fleet is, the ore stored, the shield, what stands. */
    const theirs = K.sec('THEIR SIDE', K.loading('READING THE PLANET'));
    theirs.dataset.theirs = '1';
    quiet(() => S.raidState(planet)).then(v => {
      if (!ctx.alive()) return;
      const s = v && v.snapshot, body = theirs.lastChild;
      if (!s || !Array.isArray(s.structs)) { body.replaceChildren(K.empty(K.up((v && v.reason) || 'NOT READ'))); return; }
      const cmd = s.structs.find(u => u.is_command && u.owner === s.owner), planetary = s.structs.filter(u => u.category === 'planet' && u.owner === s.owner && !u.destroyed).length;
      const fleetWord = !cmd ? ['AWAY', 'warning'] : cmd.destroyed ? ['COMMAND SHIP DESTROYED', 'warning'] : cmd.online === false ? ['COMMAND SHIP OFFLINE', 'warning'] : ['HOME', ''];
      body.replaceChildren(K.kv('FLEET', fleetWord[0], fleetWord[1]), K.kv('ORE STORED', s.stored_ore == null ? '—' : K.num(s.stored_ore), 'primary'), K.kv('SHIELD', s.planetary_shield == null ? '—' : K.num(s.planetary_shield)),
        K.kv('PLANET STRUCTS', String(planetary)), s.fetched_at_ms ? K.kv('READ', K.ago(s.fetched_at_ms) + ' AGO', 'hint') : null);
    });
    /* RAID FOR REAL: THE raid ticket (Armada's), here over this page; signs FleetMove for the lead. */
    const real = K.btn('RAID FOR REAL', 'destructive', async () => {
      status.replaceChildren();
      try { if (!window.ArmadaRaid) throw new Error('Armada is not loaded in this window.'); await window.ArmadaRaid.ticket(planet, { lead: raider || undefined }); }
      catch (e) { if (ctx.alive()) status.replaceChildren(K.failed(e)); }
    });
    host.append(top, K.grid('minmax(0, 1fr) 210px', K.stack(K.sec('RAID',
      K.kv('PLANET', K.place(planet, null, { link: () => Shell.open(planet), says: 'Open ', room: true })), K.kv('RAIDER', raiderLink || 'YOUR PICK'), K.kv('PLAYED IN', 'THE SIMULATOR', 'primary'), status, K.row(K.sp(), go)), theirs),
      K.stack(K.row(K.sp(), real), K.sec('DO', K.link('WATCH ON THE MAP', () => Shell.map(planet)), K.link('AFTER ACTION', '#lab/history/raid/' + planet)))));
    /* The simulator opens when its button is pressed, never on arrival (W2: it opened by itself before the press). */
  }
  /* AS: test a SIEGE (canvas Sim-Siege / Sim-Siege-Go): a shut planet, their side as last read (their Command Ship,
     who blocks, what only counters, the ore, the shield, their rebuild), and the siege's shots in order — who took
     each and what was left — from the siege plan (mcp_siege_plan), for this raider. PLAY AGAIN opens the simulator's
     raid mode on the planet; RAID FOR REAL is THE siege ticket (Armada's), here. Every figure is the plan's; an unread
     one is —. */
  function siegeTest(ctx) {
    const { host, S } = ctx, planet = ctx.rest[1], raider = PLAYER.test(ctx.rest[2] || '') ? ctx.rest[2] : null;
    const top = K.row(K.back('CHALLENGES', '#sim/challenges'), K.L('TEST A SIEGE'), K.sp(), K.B('SIMULATION', 'warning'));
    if (!PLANET.test(planet || '')) { host.append(top, K.empty('NO SUCH PLANET')); return; }
    const status = K.col(), raiderLink = raider ? K.link(raider, () => Shell.open(raider)) : null, from = K.L('', 'hint');
    if (raider) { raiderLink.title = raider; quiet(() => S.playerSearch(raider)).then(a => { const hit = ((a && a.results) || []).find(p => p && p.player_id === raider), name = hit && said(hit.username); if (name && name !== raider && ctx.alive()) raiderLink.firstChild.textContent = K.up(Shell.named(name, raider)); }); }
    const play = K.btn('PLAY AGAIN', 'secondary', async () => {
      K.disable(play, true); status.replaceChildren(K.loading('OPENING THE SIMULATOR'));
      try { await handRaid(S, planet, raider); if (ctx.alive()) status.replaceChildren(K.alert('SIMULATOR OPENED ON ' + K.up(K.placeText(planet)), 'default', 'success')); }
      catch (e) { if (ctx.alive()) status.replaceChildren(K.failed(e)); }
      K.disable(play, false);
    });
    const real = K.btn('RAID FOR REAL', 'destructive', async () => {
      status.replaceChildren();
      try { if (!window.ArmadaRaid || !window.ArmadaRaid.siege) throw new Error('Armada is not loaded in this window.'); await window.ArmadaRaid.siege(planet, { lead: raider || undefined, foot: K.L('FROM THE SIMULATOR', 'hint') }); }
      catch (e) { if (ctx.alive()) status.replaceChildren(K.failed(e)); }
    });
    const owner = K.L('—'), theirs = K.sec('THEIR SIDE', K.loading('READING THE SIEGE')), shots = K.sec('THE SIEGE', K.loading('READING THE SIEGE'));
    theirs.dataset.theirs = '1'; shots.dataset.shots = '1';
    const ship = t => { const n = K.structName(t || '', true); return !n || n === '—' ? K.up(t || '—') : n; };
    const hp = u => (u && u.health != null ? u.health + '/' + (u.max_health == null ? '—' : u.max_health) : '—');
    const range = r => (Array.isArray(r) && r.length === 2 ? (r[1] < 120 ? Math.round(r[0]) + '–' + Math.round(r[1]) + ' S' : Math.round(r[0] / 60) + '–' + Math.round(r[1] / 60) + ' MIN') : '—');
    const draw = p => {
      if (!ctx.alive()) return;
      const c = p.their_cmd, g = Array.isArray(p.guards) ? p.guards : [], blocks = g.filter(x => x.blocks).sort((a, b) => (a.order || 0) - (b.order || 0)), only = g.filter(x => !x.blocks && x.online && x.why_not !== 'away' && (x.counter_reaches || []).length);
      owner.textContent = isIdP(p.owner) ? K.up(Shell.named(K.places.owner && K.places.owner(planet) && K.places.owner(planet).id === p.owner ? K.places.owner(planet).name : '', p.owner)) || p.owner : '—';
      if (p.lead && p.lead.home) from.textContent = '· FROM ' + K.up(K.placeText(p.lead.home));
      K.put(theirs.lastChild,
        p.age_ms != null ? K.tight(K.L('AS READ ' + K.span(Number(p.age_ms) / 1000) + ' AGO', 'hint')) : null,
        K.kv('CMD SHIP', c ? [c.home ? 'HOME' : 'AWAY', K.up(c.ambit), hp(c)].join(' · ') : '—', c && c.online ? null : 'primary'),
        K.kv('BLOCK', blocks.length ? ship(blocks[0].type_name) + ' ' + blocks.map(x => x.struct_id).join(' · ') : 'NOTHING', blocks.length ? 'warning' : 'primary'),
        K.kv('COUNTERS ONLY', only.length ? only.map(x => ship(x.type_name) + ' · ' + K.up(x.ambit)).join(', ') : 'NOTHING'),
        K.kv('ORE STORED', p.ore == null ? '—' : K.num(p.ore), 'primary'), K.kv('SHIELD', p.shield == null ? '—' : K.num(p.shield)),
        K.kv('REBUILD', p.rebuild && p.rebuild.seconds_range ? '≈ ' + range(p.rebuild.seconds_range) : '—', 'warning'),
        p.open ? K.alert('OPEN NOW · ' + K.up(String(p.why_open || '').replace(/_/g, ' ')), 'warning') : null);
      const sh = p.shooter, list = Array.isArray(p.shots) ? p.shots : [];
      if (!sh || !list.length) { shots.lastChild.replaceChildren(K.empty(p.open ? 'NO SIEGE NEEDED' : 'NOTHING OF YOURS REACHES ' + (c ? K.up(c.ambit) : 'IT'))); return; }
      const head = K.tight(K.L(ship(sh.type_name) + ' AT THEIR CMD SHIP'), K.sp(), K.L((p.counters_first_shot == null ? '—' : p.counters_first_shot) + ' COUNTERS A SHOT', p.counters_first_shot ? 'warning' : 'primary'));
      const table = K.table([['AT', 8], ['WHO TOOK IT', 30], ['AFTER', 14]], list.map(x => [K.clock(x.at_seconds), K.up((x.hit === (c && c.struct_id) ? 'CMD SHIP' : ship(x.type_name) + ' ' + x.hit) + (x.soaked ? ' · SOAKED' : '')),
        K.L(x.destroyed ? 'DESTROYED' : x.health_before + ' → ' + x.health_after, x.destroyed ? 'primary' : null)]), { label: 'The siege, shot by shot' });
      const foot = K.tight(K.L(p.kills ? 'CMD SHIP DESTROYED' + (p.kill_seconds != null ? ' AT ' + K.clock(p.kill_seconds) : '') : 'CMD SHIP STANDS', p.kills ? 'primary' : 'warning'), K.sp(),
        p.proof && p.proof.seconds_range ? K.L('THEN PROOF ' + range(p.proof.seconds_range), 'hint') : null);
      /* #85: what changes the plan is said first, as the alert at the top of the card, not under the table. */
      K.put(shots.lastChild, p.attacker_dies_at_shot != null ? K.alert('YOUR ' + ship(sh.type_name) + ' DIES ON SHOT ' + p.attacker_dies_at_shot, 'warning') : null, head, table, foot);
    };
    Promise.resolve(S.siegePlan(planet, raider || undefined)).then(draw, e => { if (!ctx.alive()) return; theirs.lastChild.replaceChildren(K.failed(e)); shots.lastChild.replaceChildren(K.failed(e)); });
    host.append(top, K.grid('minmax(0, 1fr) 230px', K.stack(K.sec('SIEGE',
      K.kv('PLANET', K.place(planet, null, { link: () => Shell.open(planet), says: 'Open ', room: true })), K.kv('OWNER', owner), K.kv('RAIDER', raiderLink ? K.tight(raiderLink, from) : 'YOUR PICK'), K.kv('PLAYED IN', 'THE SIMULATOR', 'primary'), status), shots),
      K.stack(K.row(play, K.sp(), real), theirs)));
  }
  const isIdP = id => typeof id === 'string' && /^1-\d{1,9}$/.test(id);

  /* The screen this one was reached from: this listener is added as the file loads, so it runs before Shell's
     own (added when the Console boots) draws the new screen. A raid's after-action page links here as plain
     "#sim": the raid it was showing is carried over from that. */
  let cameFrom = '';
  window.addEventListener('hashchange', e => { try { cameFrom = new URL(e.oldURL).hash; } catch (x) { cameFrom = ''; } });
  function raidBehind() {
    const m = /^#\/?lab\/history\/raid\/(2-\d{1,9})(?:\/|$)/.exec(cameFrom || '');
    return m ? m[1] : null;
  }

  Shell.register('sim', {
    about: 'challenges, your record',
    subs: [['challenges', 'CHALLENGES'], ['record', 'RECORD']],
    render(ctx) {
      if (ctx.sub === 'record') return recordView(ctx);
      if (ctx.rest[0] === 'battle') return battle(ctx);
      if (ctx.rest[0] === 'new') return pick(ctx);
      if (ctx.rest[0] === 'raid') return raidTest(ctx);
      if (ctx.rest[0] === 'siege') return siegeTest(ctx);
      /* "TEST IN SIM" on a raid's after-action page: carry that raid over. */
      if (!ctx.rest.length && location.hash.replace(/^#\/?/, '') === 'sim') { const p = raidBehind(); if (p) { cameFrom = ''; Shell.go('#sim/raid/' + p); return; } }
      return challenges(ctx);
    },
  });
})();
