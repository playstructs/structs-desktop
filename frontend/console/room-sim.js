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
 *   #sim/challenges/stale                 sent or received a week ago and never answered
 *   #sim/challenges/finished              the ones with a result
 *   #sim/record                           what you won and lost, battle by battle
 *   #sim/challenges/battle/<guild>/<room>/<event>   one battle: runs, talk, play
 *   #sim/challenges/new[/<name or id>]    pick a player to challenge
 */
(function () {
  'use strict';
  const K = window.Kit, Shell = window.Shell;
  /* SITE is the host every battle link is written on (src-tauri/src/matrix/sim.rs). */
  const SITE = 'structs.app', PAGES = 2, ROOMS_READ = 16, ROWS_READ = 24, AT_ONCE = 4, HOLD_MS = 30000, FRESH_MS = 900000;
  /* A challenge nobody has answered in a week is stale: still there, no longer counted as open. */
  const STALE_MS = 7 * 86400000;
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
        const inIt = (v.author && v.author.self) || live.guest === v.me;
        if (inIt && said(live.winner)) return ['done', live.winner === v.me ? K.B('WON', 'solid') : K.B('LOST', 'destructive')];
        return ['done', said(live.winner_name) ? el(live.winner_name + ' WON', 'hint') : K.L('ENDED', 'hint')];
      }
      if (state === 'cancelled') return ['done', K.L('CANCELLED', 'hint')];
      if (can.includes('guest')) return ['open', K.link('ACCEPT', () => act(r, 'guest'), 'primary')];
      if (can.includes('watch')) return ['open', (v.author && v.author.self) || live.guest === v.me ? K.B(state === 'live' ? 'LIVE' : 'LOBBY', 'warning') : K.link('WATCH', () => act(r, 'watch'))];
      if (v.author && v.author.self && age <= FRESH_MS) return ['open', K.B('WAITING', 'warning')];
      return ['done', K.L('EXPIRED', 'hint')];
    }
    if (mine) { const w = verdictOf(mine.outcome); return ['done', w === 'won' ? K.B('WON', 'solid') : w === 'draw' ? K.B('DRAW') : K.B('LOST', 'destructive')]; }
    if (v.author && v.author.self) {
      /* One you sent: answered when anyone else has run it. */
      const theirs = (Array.isArray(v.ladder) ? v.ladder : []).filter(x => x && x.sender !== v.me), best = theirs[0];
      if (best) return ['done', el((said(best.name) || 'ANSWERED') + ' · ' + (said(best.outcome && best.outcome.verdict) || '—') + (theirs.length > 1 ? ' +' + (theirs.length - 1) : ''), 'primary')];
      return age > STALE_MS ? ['stale', K.L('NO ANSWER', 'hint')] : ['open', K.L('SENT', 'hint')];
    }
    return age > STALE_MS ? ['stale', K.L('NOT PLAYED', 'hint')] : ['open', K.link('PLAY', () => act(r, 'practice'), 'primary')];
  }
  /* Every battle this player has a result in, best result per battle: [{name, against, pid, verdict, outcome, ts, hash}]. */
  function played(data) {
    const best = new Map(), order = { won: 3, draw: 2, lost: 1 };
    const take = (key, row) => { if (!row.verdict || !key) return; const had = best.get(key); if (!had || order[row.verdict] > order[had.verdict]) best.set(key, row); };
    for (const r of data.rows) {
      const v = r.view, mine = mineOn(v), live = v && v.live, self = !!(r.message.self || (v && v.author && v.author.self));
      const against = self ? said(r.room.name) : said(r.message.sender_name) || said(v && v.author && v.author.name), pid = self ? r.room.player_id : playerOf(r.message, v);
      const base = { name: said(r.sim.name) || 'BATTLE', against, pid, hash: battleHash(r), rules: rules(r.sim), fleet: fleet(r.sim) };
      if (mine) take(r.sim.battle, Object.assign({ verdict: verdictOf(mine.outcome), outcome: mine.outcome, ts: Number(mine.ts) || Number(r.message.ts) }, base));
      /* A live battle this player sat in: the host's last word names the winner. */
      else if (live && live.state === 'ended' && said(live.winner) && ((v.author && v.author.self) || live.guest === v.me)) take(r.message.event_id, Object.assign({ verdict: live.winner === v.me ? 'won' : 'lost', outcome: null, ts: Number(live.ts) || Number(r.message.ts) }, base));
    }
    for (const x of data.results) take(x.sim.battle, { name: said(x.sim.name) || 'BATTLE', against: said(x.sim.difficulty) ? 'THE COMPUTER' : '', pid: null, verdict: verdictOf(x.sim.outcome), outcome: x.sim.outcome, ts: Number(x.ts) || 0, hash: null, rules: rules(x.sim), fleet: fleet(x.sim) });
    return [...best.values()].sort((a, b) => b.ts - a.ts);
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
    const a = K.el('a', 'el'); a.href = '#'; a.title = K.up(name); a.dataset.dossier = pid; a.setAttribute('aria-label', 'Dossier: ' + K.up(name));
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
      const all = data.rows.map(r => { const [g, cell] = stateOf(r, act); return { r, g, cell }; });
      const shown = all.filter(x => x.g === group), n = g => all.filter(x => x.g === g).length;
      tabs(n('open'), n('stale'), n('done'));
      /* Who it is with: the sender, or for one you sent, who it went to. Either opens their dossier. */
      const from = r => (r.message.self ? K.row(K.L('YOU →', 'hint'), person(said(r.room.name) || 'A CONVERSATION', /^1-\d{1,9}$/.test(r.room.player_id || '') ? r.room.player_id : null)) : person(said(r.message.sender_name) || said(r.message.sender) || '—', playerOf(r.message, r.view)));
      const table = shown.length
        ? K.table([['WITH', 24], ['BATTLE', 20], ['FLEETS', 10], ['RULES', 14], ['AGE', 10], ['STATE', 22]],
          shown.map(x => [from(x.r), el(said(x.r.sim.name) || 'BATTLE'), fleet(x.r.sim), rules(x.r.sim), K.ago(Number(x.r.message.ts)), x.cell]),
          /* A row is a battle; the person in it still ends the row with their doors. */
          { onRow: i => Shell.go(battleHash(shown[i].r)), doors: (r, i) => { const x = shown[i].r, id = x.message.self ? x.room.player_id : playerOf(x.message, x.view); return id ? K.personDoors(id, null, x.message.self ? said(x.room.name) : said(x.message.sender_name)) : null; } })
        : K.empty(group === 'done' ? 'NO FINISHED BATTLES' : group === 'stale' ? 'NOTHING STALE' : 'NO OPEN CHALLENGES');
      if (shown.length) [...table.querySelectorAll('tbody tr')].forEach((tr, i) => tr.setAttribute('aria-label', K.up((said(shown[i].r.sim.name) || 'Battle') + ', ' + (shown[i].r.message.self ? 'sent to ' + (said(shown[i].r.room.name) || 'a conversation') : 'from ' + (said(shown[i].r.message.sender_name) || 'a player')))));
      /* A reading that missed conversations says so; a whole one says nothing about itself. */
      return [data.unread ? K.alert(K.num(data.unread) + (data.unread === 1 ? ' CONVERSATION' : ' CONVERSATIONS') + ' NOT READ', 'warning') : null, table];
    }, 'READING CHALLENGES');
  }

  /* Your record: what you won, lost and drew, and each battle you have a result in. */
  function recordView(ctx) {
    const { S } = ctx;
    ctx.load(() => scan(S), data => {
      if (!data.signedIn) return K.row(K.empty('MESSAGES IS SIGNED OUT'), K.sp(), K.link('SIGN IN', '#comms'));
      const rec = record(data);
      if (!rec.played) return [K.empty('NO BATTLES PLAYED'), K.row(K.link('CHALLENGES', '#sim/challenges'))];
      const tone = { won: 'primary', lost: 'destructive', draw: null }, word = { won: 'WON', lost: 'LOST', draw: 'DRAW' };
      const table = K.table([['BATTLE', 22], ['AGAINST', 22], ['FLEETS', 10], ['RESULT', 12], ['TIME', 10], ['LOST', 12], ['WHEN', 12]], rec.rows.map(x => {
        const o = x.outcome || {};
        return [el(x.name), x.against ? person(x.against, /^1-\d{1,9}$/.test(x.pid || '') ? x.pid : null) : '—', x.fleet, K.L(word[x.verdict], tone[x.verdict]), said(o.time) || '—', o.lost == null ? '—' : o.lost + (o.fielded == null ? '' : ' OF ' + o.fielded), x.ts ? K.ago(x.ts) : '—'];
      }), { onRow: i => { if (rec.rows[i].hash) Shell.go(rec.rows[i].hash); }, doors: (r, i) => (/^1-\d{1,9}$/.test(rec.rows[i].pid || '') ? K.personDoors(rec.rows[i].pid, null, rec.rows[i].against) : null) });
      return [K.grid(4, K.stat('WON', K.num(rec.won), null, 'primary'), K.stat('LOST', K.num(rec.lost)), K.stat('DRAWN', K.num(rec.draw)), K.stat('BATTLES', K.num(rec.played))), table,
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
        ? K.table([['#', 8], ['PLAYER', 34], ['RESULT', 22], ['TIME', 16], ['LOST', 20]], ladder.map(r => {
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
        K.link('OPEN MESSAGES', '#comms'));
      const title = K.row(back(!can.length), K.L(K.up(said(f.name) || 'BATTLE')), K.sp(), K.B('SIMULATION', 'warning'));
      return [title, status, K.grid('minmax(0, 1fr) 210px', left, right)];
    }, 'READING THE BATTLE');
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
    async function search(q) {
      const mine = ++seq;
      q = q.trim();
      if (q.length < 2) { list.replaceChildren(K.empty('NAME OR PLAYER ID')); return; }
      list.replaceChildren(K.loading('SEARCHING'));
      try {
        const answer = await S.playerSearch(q);
        if (mine !== seq || !ctx.alive()) return;
        const rows = (Array.isArray(answer && answer.results) ? answer.results : []).filter(p => p && /^1-\d{1,9}$/.test(p.player_id || '')).slice(0, 12);
        if (!rows.length) { list.replaceChildren(K.empty('NO PLAYER FOUND')); return; }
        list.replaceChildren(K.table([['PLAYER', 40], ['ID', 20], ['GUILD', 18], ['', 22]], rows.map(p => {
          const go = K.link('CHALLENGE', () => challenge(p.player_id, go), 'primary');
          return [el(said(p.username) || p.player_id), K.link(p.player_id, () => Shell.dossier(p.player_id)), said(p.guild_id) || '—', go];
        }), { onRow: i => Shell.dossier(rows[i].player_id), doors: (r, i) => K.personDoors(rows[i].player_id, rows[i].planet_id, said(rows[i].username)) }));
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

  Shell.register('sim', {
    about: 'challenges, your record',
    subs: [['challenges', 'CHALLENGES'], ['record', 'RECORD']],
    render(ctx) {
      if (ctx.sub === 'record') return recordView(ctx);
      if (ctx.rest[0] === 'battle') return battle(ctx);
      if (ctx.rest[0] === 'new') return pick(ctx);
      return challenges(ctx);
    },
  });
})();
