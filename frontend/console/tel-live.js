/* Structs.Tel — what is live: the raid bulletin over the conversation, the NOW list, what is between you and one player,
 * and the play lines a rally's answers make. One raid has one name everywhere (RAID ON <PLANET>), one clock and one
 * place to act on it: the bulletin.
 * → Tel.live(win): win = { ctx(), room(), view(), go(hash), changed() } */
(function () {
  'use strict';
  const K = window.Kit, S = window.ConsoleServices, Shell = window.Shell, C = window.Comms, T = window.Tel;
  const { ANY_ID, PLAYER_ID, cue, hhmm, hub, learnAll, mineId, nameOf, readRivals, refsFor, rival, say, sideOf, speaker } = window.Comms;
  const { el, put, fill, verb, key, icon, face, planet, meta, name, title, person, place, kw } = T;
  const PLANET = /^2-\d{1,9}$/, FLEET = /^9-\d{1,9}$/, GUILD = /^0-\d{1,9}$/, NOW_SHOW = 3;
  const card = id => (hub.refs.get(id) || {}).card || null, enc = encodeURIComponent;
  const onUs = r => !!r && (r.our_side === 'defender' || r.our_side === 'both');
  const late = (a, b) => (Number(b.updated_ms) || 0) - (Number(a.updated_ms) || 0);
  const placeUp = T.placeUp;

  T.live = function (win) {
    const alive = () => win.ctx().alive();
    /* ── Reads, each kept a while ── */
    const kept = new Map();
    function keep(k, ttl, read) {
      const e = kept.get(k);
      if (e && (e.busy || Date.now() - e.at < ttl)) return e.p;
      const n = { at: 0, busy: true, v: e ? e.v : null };
      n.p = Promise.resolve().then(read).then(v => { n.v = v; }, () => {}).then(() => { n.at = Date.now(); n.busy = false; return n.v; });
      kept.set(k, n);
      return n.p;
    }
    const value = k => (kept.get(k) || {}).v || null;
    const raids = () => keep('raids', 60000, () => (S.raids ? S.raids().then(r => (r && Array.isArray(r.raids) ? r.raids : [])) : []));
    const liveRaids = () => (value('raids') || []).filter(r => r && r.live && PLANET.test(r.planet_id || ''));
    const guildId = () => (hub.me && GUILD.test(hub.me.guild_id || '') ? hub.me.guild_id : String(hub.key || '').split('#')[0]);
    const calls = () => keep('calls:' + guildId(), 30000, async () => {
      const gid = guildId(), quiet = f => Promise.resolve().then(f).catch(() => null);
      const [cmd, asks, contest] = await Promise.all([
        GUILD.test(gid) && S.guildCommand ? quiet(() => S.guildCommand(gid)) : null, S.powerAskState ? quiet(() => S.powerAskState()) : null,
        S.contest && S.influence ? quiet(async () => {
          const c = await S.contest(), run = c && c.running; if (!run || !/^\d+$/.test(String(run.contest_id || ''))) return null;
          const g = await S.influence('contests/' + run.contest_id + '/guilds', { limit: 1000, scored_only: 0 }), rows = (g && Array.isArray(g.data) ? g.data : []), mine = rows.find(q => q && q.guild_id === gid);
          return mine ? { rank: Number(mine.rank) || 0, points: Number(mine.points) || 0, of: rows.length } : null;
        }) : null]);
      return { rallies: (cmd && (!cmd.guild || cmd.guild === gid) && Array.isArray(cmd.rallies) ? cmd.rallies : []).filter(r => r && !r.closed && r.rally && String(r.event_id || '').startsWith('$')), asks: (asks && Array.isArray(asks.answerable) ? asks.answerable : []), contest };
    });
    const heard = () => { for (const [k, e] of kept) if (k.startsWith('calls:')) e.at = 0; };

    /* ── A room's people and pins, read once a room ── */
    const rooms = new Map(), of = room => { if (!rooms.has(room.room_id)) rooms.set(room.room_id, {}); return rooms.get(room.room_id); };
    function members(room) {
      const m = of(room);
      if (!m.read) m.read = Promise.all([S.commsMembers(hub.key, room.room_id), S.commsRoles(hub.key, room.room_id).catch(() => null)]).then(([r, roles]) => {
        const lv = (roles && roles.levels) || {}, users = lv.users || {}, base = Number(lv.users_default) || 0;
        m.list = ((r && r.members) || []).map(q => Object.assign({}, q, { power: users[q.user_id] != null ? Number(users[q.user_id]) : base }));
        learnAll(m.list); return m.list;
      }).catch(e => { m.read = null; throw e; });
      return m.read;
    }
    const here = q => !!q.is_self || (!!q.presence && q.presence.state !== 'offline' && q.presence.state !== 'unavailable');
    function pins(room) {
      const ids = (room.pinned || []).join(' '), m = of(room);
      if (!ids) return Promise.resolve([]);
      if (!m.pins || m.pinKey !== ids) { m.pinKey = ids; m.pins = S.commsPinned(hub.key, room.room_id).then(r => (r && r.messages) || []).catch(e => { m.pins = null; throw e; }); }
      return m.pins;
    }
    const known = () => [...rooms.values()].flatMap(m => m.list || []);
    const mates = room => new Set(((room && (rooms.get(room.room_id) || {}).list) || []).filter(q => !q.is_self).map(q => q.player_id).filter(Boolean));

    /* ── The bulletin ─────────────────────────────────────────────────────────
       A raid on you stands over every conversation; a guild-mate's, over the guild's rooms. Folded it is one line. A
       small window starts it folded, so the talk keeps the height. */
    const folds = new Map(), seen = new Map(), asked = new Set();
    const folded = id => (folds.has(id) ? folds.get(id) : window.innerHeight / win.scale() < 860 || window.innerWidth / win.scale() < 1180);
    function pick(room) {
      const live = liveRaids(), mine = live.filter(onUs).sort(late)[0];
      if (mine) return { r: mine, mine: true };
      if (!room || room.section !== 'local') return null;
      const who = mates(room), rallied = new Set(((value('calls:' + guildId()) || {}).rallies || []).map(q => q.rally.raid && q.rally.raid.planet));
      const m = live.filter(r => r.our_side === 'none' && (who.has(r.defender) || rallied.has(r.planet_id))).sort(late)[0];
      return m ? { r: m, mine: false } : null;
    }
    let slot = null, shown = '';
    async function bulletin(host) {
      if (host) { slot = host; shown = ''; }
      const at = slot, room = win.room();
      if (!at) return;
      await Promise.all([raids(), room && room.section === 'local' ? calls() : null]);
      if (at !== slot || !alive()) return;
      const p = pick(win.room());
      const v = win.view(); if (v && v.share) v.share();
      if (!p) { delete at.dataset.pin; return void pinned(at); }
      const id = p.r.planet_id, first = !seen.has(id);
      if (first) { seen.set(id, Date.now()); if (p.mine) cue('raid.base_raided.alert'); }
      const draw = () => { if (at === slot && alive()) paint(at, p); };
      draw();
      await Promise.all([keep('race:' + id, 20000, () => S.raidRace(id)).then(q => { if (q && q.est_seconds_at_their_rate != null) T.facts.clockSet(id, q.est_seconds_at_their_rate, kept.get('race:' + id).at); }), keep('snap:' + id, 20000, () => S.raidState(id)), K.places.need([id]).catch(() => {}), refsFor([id, p.r.attacker, p.mine ? mineId() : p.r.defender].filter(q => ANY_ID.test(q || ''))).catch(() => {})]);
      const oc = card(p.mine ? mineId() : p.r.defender), fid = oc && FLEET.test(oc.fleet_id || '') ? oc.fleet_id : '';
      if (fid && !card(fid) && !asked.has(fid)) { asked.add(fid); await refsFor([fid]).catch(() => {}); }
      draw();
    }
    /* "two Starfighters and a Destroyer": what the raider brought, by its kinds. */
    function brought(id, raider) {
      const s = (value('snap:' + id) || {}).snapshot, hulls = ((s && s.structs) || []).filter(q => q && q.category === 'fleet' && q.owner === raider && !q.destroyed), by = new Map();
      for (const h of hulls) { const k = T.cased(K.up(h.type_name || 'hull'), true); by.set(k, (by.get(k) || 0) + 1); }
      const said = [...by].map(([k, n]) => n + ' ' + k + (n > 1 && !/s$/i.test(k) ? 's' : ''));
      return !said.length ? '' : said.length > 3 ? hulls.length + ' hulls' : said.length > 1 ? said.slice(0, -1).join(', ') + ' and ' + said[said.length - 1] : said[0];
    }
    function paint(at, p) {
      const r = p.r, id = r.planet_id, small = folded(id), pc = card(id) || {}, foe = PLAYER_ID.test(r.attacker || '') ? r.attacker : '', owner = p.mine ? mineId() : r.defender, oc = card(owner), fc = oc && card(oc.fleet_id);
      const rally = ((value('calls:' + guildId()) || {}).rallies || []).find(q => q.rally.raid && q.rally.raid.planet === id) || null, home = rally && PLANET.test(rally.rally.home || '') ? rally.rally.home : '', held = !!(rally && rally.claim && rally.claim.player === mineId());
      const shield = Number(pc.shield), down = r.status === 'shieldsVulnerable' || (pc.shield != null && Number.isFinite(shield) && shield <= 0);
      const foeSaid = foe ? person(foe, C.nameFor(foe), true) : 'A raider', view = () => Shell.map(id);
      const respond = () => { Shell.go('#armada/raids/planet/' + enc(id)); const v = win.view(); if (v && v.offer) v.offer({ key: 'respond:' + id, kind: 'defend', parts: [[K.up(speaker().name || 'YOU'), 'n', 'primary'], ['is responding to the raid on', 'v'], [placeUp(id), 'o', 'warning']], text: 'is responding to the raid on ' + T.cased(placeUp(id), true) }); };
      const see = () => win.seeRally(rally.event_id, rally.room_id), launch = () => { see(); const s = document.querySelector('#tel [data-rally="' + CSS.escape(rally.event_id) + '"]'), u = s && s.closest('.tel-unit'); if (u && u.launch) u.launch(); };
      /* The one act: RESPOND on your own planet (it is where your fleet can defend); elsewhere the counter-raid you hold,
         the rally, or the map. */
      const act = small && p.mine ? key('RESPOND', 'trouble', respond, { act: 'respond', label: 'Respond to the raid on ' + placeUp(id) }) : p.mine ? key('RESPOND \u00b7 DEFEND ' + placeUp(id), 'trouble', respond, { act: 'respond' })
        : held && home ? key(small ? 'LAUNCH' : 'LAUNCH \u00b7 RAID ' + placeUp(home), 'you', launch, { act: 'launch' }) : rally ? key('SEE THE RALLY', 'trouble', see, { act: 'see-rally' }) : key(small ? 'VIEW' : 'VIEW ' + placeUp(id), 'trouble', view, { act: 'view' });
      const n = el('div', 'tel-pin' + (small ? ' fold' : '')), since = Date.now() - seen.get(id);
      n.dataset.raid = id; n.dataset.side = p.mine ? 'you' : 'mate'; n.setAttribute('role', 'alert'); n.setAttribute('aria-label', 'Raid on ' + placeUp(id));
      if (since < 3000) { n.classList.add('tel-blink'); n.style.animationDelay = '-' + since + 'ms'; } if (since < 300) n.classList.add('arrive');
      const fleet = fc ? (fc.away ? ['away' + (fc.location ? ' at ' : ''), fc.location ? place(fc.location) : ''] : ['on station', '']) : null;
      const fold = small ? T.menuMark('Show the bulletin', () => { folds.set(id, false); paint(at, p); }, '\u25be') : T.menuMark('Fold the bulletin to one line', () => { folds.set(id, true); paint(at, p); }, '\u25b4');
      fold.dataset.act = 'fold';
      if (small) {
        put(n, put(el('div', 'bar'), icon('attention'), title('RAID ON ' + placeUp(id)), put(el('span', 'say'), foeSaid, fleet ? put(el('span', 'fleet'), p.mine ? ' \u00b7 your fleet is ' : ' \u00b7 their fleet is ', fleet[0].replace(/ at $/, '')) : null), T.facts.clockEl(id, 'tel-big'), act, fold));
      } else {
        const says = el('div', 'type'), with0 = brought(id, foe), n0 = rally && rally.tally && Number(rally.tally.total) || 0;
        put(says, foeSaid, foe && sideOf(foe) === 'you' ? ' are raiding ' : ' is raiding ', place(id), p.mine ? ', your planet' : oc ? put(el('span'), ', ', person(owner, oc.title), '\u2019s planet') : null, with0 ? ' with ' + with0 : '', '. ',
          down ? put(el('span'), kw('The shield is down', 'trouble'), '. ') : pc.shield != null && Number.isFinite(shield) ? 'Shield at ' + K.num(shield) + '. ' : null,
          fleet ? put(el('span'), p.mine ? 'Your fleet is ' : 'Their fleet is ', fleet[0], fleet[1], '. ') : null,
          rally ? put(el('span'), n0 ? n0 + ' answered the rally' : 'A rally is called', home ? put(el('span'), '; the counter-raid on ', place(home), rally.claim ? put(el('span'), ' is ', held ? kw('yours', 'you') : person(rally.claim.player, rally.claim.name), held ? '' : '\u2019s') : ' is open') : null, '.') : null);
        /* (The game's own type draws a straight apostrophe.) */
        for (const w = document.createTreeWalker(says, NodeFilter.SHOW_TEXT); w.nextNode();) w.currentNode.nodeValue = w.currentNode.nodeValue.replace(/\u2019/g, "'");
        put(n, put(el('div', 'bar'), icon('attention'), title('PRIORITY COMMUNICATION'), T.facts.clockEl(id, 'tel-big'), fold),
          put(el('div', 'body'), face(foe, null, 96), put(el('div', 'words'), says, put(el('div', 'acts'), act, p.mine && rally ? verb('SEE THE RALLY', see, { act: 'see-rally' }) : p.mine || held || rally ? verb('MAP', view, { act: 'view', label: 'Watch ' + placeUp(id) + ' on the map' }) : null)), T.target(id, down ? 'breached' : pc.shield != null ? 'vulnerable' : '')));
        T.typed(says, 'raid:' + id);
      }
      /* (Drawn again only when what it says has changed: a clock's tick never restarts it.) */
      const c = n.cloneNode(true); for (const q of c.querySelectorAll('[data-clock]')) q.textContent = ''; c.removeAttribute('style'); c.classList.remove('tel-blink', 'arrive'); for (const q of c.querySelectorAll('.type')) { q.textContent = q.getAttribute('aria-label') || q.textContent; q.className = 'type'; q.removeAttribute('aria-label'); }
      if (at.dataset.pin === id && shown === c.outerHTML) return;
      shown = c.outerHTML; at.dataset.pin = id;
      const f = at.contains(document.activeElement) ? document.activeElement.dataset.act || 'fold' : '';
      fill(at, n);
      if (f) { const b = at.querySelector('[data-act="' + f + '"]') || at.querySelector('.tel-key'); if (b) b.focus({ preventScroll: true }); }
    }
    /* Nothing live: the room's newest pinned message stands there. */
    function pinned(at) {
      const room = win.room();
      if (!room || !room.joined || !(room.pinned || []).length) { fill(at); return; }
      pins(room).then(list => {
        if (at !== slot || at.dataset.pin || !alive() || win.room() !== room) return;
        const m = list[list.length - 1]; if (!m) return fill(at);
        const said = K.gramsIn(String(m.body || ''), { exact: true }), w = el('span', 'say', said); w.title = said;
        const row = put(el('div', 'tel-pinned'), icon('objectives'), name('PINNED'), T.colourNames(w), meta(m.self ? 'You' : nameOf(m.sender_name || '', m.player_id)), verb('GO', () => win.goEvent(m.event_id), { act: 'go', label: 'Go to the pinned message' }));
        row.dataset.pinned = m.event_id; fill(at, row);
      }).catch(() => fill(at));
    }

    /* ── NOW: what the room is about, a row each, the most pressing first. The raid on you is the bulletin's. ── */
    function nowRow(ic, text, tone, said, act) {
      const v = act ? verb(act[0], () => Promise.resolve().then(act[1]).catch(e => Shell.say && Shell.say(say(e))), { act: act[3] || act[0].toLowerCase(), label: act[2] }) : null;
      return put(el('div', 'tel-now' + (tone ? ' ' + tone : '')), icon(ic, 'tel-art'), name(text), put(el('span', 'line'), ...[].concat(said)), v);
    }
    async function now(room) {
      if (!room || room.section !== 'local' && room.room_id !== hub.rally) return { rows: [], urgent: 0 };
      const [, c] = await Promise.all([raids(), calls()]), v = win.view(), cards = v && v.cards(), me = mineId(), items = [], who = mates(room);
      if (!cards) return { rows: [], urgent: 0 };
      const live = liveRaids().filter(r => r.our_side !== 'none' || who.has(r.defender));
      await Promise.all([K.places.need(live.map(r => r.planet_id)).catch(() => {}), refsFor([...new Set(live.map(r => r.attacker).filter(q => PLAYER_ID.test(q || '')))]).catch(() => {})]);
      if (c.asks.length && S.powerAskState) { const e = T.facts.want('askstate', 20000, () => S.powerAskState()); if (e.p) await e.p; }
      const answered = new Set(c.rallies.map(r => r.rally.raid && r.rally.raid.planet)), homes = new Set(c.rallies.map(r => r.rally.home)), add = (rank, at, urgent, kind, make) => items.push({ rank, at: Number(at) || 0, urgent, kind, make });
      for (const r of c.rallies) add(1, r.at_ms, true, 'rally', () => {
        const home = PLANET.test(r.rally.home || '') ? r.rally.home : '', raid = r.rally.raid || {}, n = r.tally && Number(r.tally.total) || 0, held = r.claim && r.claim.player === me, going = !!home && live.some(q => q.planet_id === home && q.our_side === 'attacker');
        return nowRow('attention', 'RALLY \u00b7 ' + placeUp(raid.planet), 'trouble', [n + ' answered', going ? put(el('span'), ', your raid on ', place(home), ' is under way') : home ? put(el('span'), ', ', held ? 'you have ' : r.claim ? put(el('span'), person(r.claim.player, r.claim.name), ' has ') : null, place(home), held || r.claim ? null : ' is open') : null], ['SEE', () => win.seeRally(r.event_id, r.room_id), 'See the rally for ' + placeUp(raid.planet), 'see-rally']);
      });
      for (const r of live) {
        if (onUs(r) || (answered.has(r.planet_id) && r.our_side === 'none') || (homes.has(r.planet_id) && r.our_side === 'attacker')) continue;
        const ours = r.our_side === 'attacker';
        add(ours ? 5 : 2, r.updated_ms, !ours, 'raid', () => { const n = nowRow('attacker', (ours ? 'YOUR RAID \u00b7 ' : 'RAID ON ') + placeUp(r.planet_id), ours ? 'you' : 'trouble', ours ? (r.status === 'shieldsVulnerable' ? 'shield down' : 'under way') : ['by ', person(r.attacker, C.nameFor(r.attacker))], ['VIEW', () => Shell.map(r.planet_id), 'Watch ' + placeUp(r.planet_id)]); n.dataset.raid = r.planet_id; return n; });
      }
      for (const a of c.asks) if (a && String(a.event_id || '').startsWith('$') && a.player_id !== me) add(3, a.at_ms, true, 'power', () => {
        const f = cards.askFacts({ event_id: a.event_id, power_ask: { kind: 'ask', player: a.player_id, station: a.substation_id, need_mw: a.need_mw, short_mw: a.short_mw }, sender_name: a.name || a.player_id, player_id: a.player_id, ts: a.at_ms });
        return f.done ? null : nowRow('energy-insufficient', K.up(f.who), 'trouble', (f.short ? 'short ' : 'needs ') + f.amount, f.add ? ['ADD', f.add, 'Add ' + f.amount + ' of power for ' + f.who, 'add-power'] : null);
      });
      const msgs = v.msgs();
      for (const m of msgs) {
        if (!m || !m.work || m.work.kind !== 'offer' || m.self || !String(m.event_id || '').startsWith('$') || Date.now() - Number(m.ts) > 3600000) continue;
        const w = m.work; if (msgs.some(q => q && q.work && q.work.kind === 'done' && q.work.object === w.object && q.work.task === w.task && Number(q.work.block_start) === Number(w.block_start))) continue;
        add(4, m.ts, true, 'cluster', () => nowRow('codex', 'CLUSTER CALL', '', ['by ', person(m.player_id, m.sender_name)], ['SEE', () => win.goEvent(m.event_id), 'See the Cluster call']));
      }
      if (c.contest) add(6, 0, false, 'contest', () => nowRow('objectives', 'SECTOR BLITZ', '', (c.contest.rank ? 'rank ' + c.contest.rank + ' of ' + c.contest.of + ' \u00b7 ' : '') + K.num(c.contest.points) + ' points', ['OPEN', () => Shell.go('#lab/stats/contest'), 'Open the Sector Blitz standings']));
      items.sort((a, b) => a.rank - b.rank || b.at - a.at);
      const rows = items.map(i => { try { const n = i.make(); if (n) n.dataset.now = i.kind; return n; } catch (e) { console.warn('now', i.kind, e); return null; } }).filter(Boolean);
      return { rows, urgent: items.filter(i => i.urgent).length };
    }

    /* ── Between you and one player: how often each raided the other, the last of it, and a rival's home. ── */
    const WINNER = { attackerDefeated: 'defender', attackerRetreated: 'defender', raidSuccessful: 'attacker' };
    async function between(pid) {
      await Promise.all([raids(), readRivals().catch(() => null)]);
      const me = mineId(), out = [], all = (value('raids') || []).filter(r => r && PLANET.test(r.planet_id || '') && ((r.attacker === pid && (r.defender === me || onUs(r))) || (r.defender === pid && (r.attacker === me || r.our_side === 'attacker')))).sort(late);
      const mine = all.filter(r => r.defender === pid).length, hits = Math.max(C.hitsBy(pid), all.length - mine), times = n => K.num(n) + (n === 1 ? ' time' : ' times'), last = all[0];
      if (last) await K.places.need([last.planet_id]).catch(() => {});
      if (hits) { const q = T.irow('attention', 'HIT YOU', times(hits), 'rival'); q.dataset.hit = String(hits); out.push(q); }
      if (mine) { const q = T.irow('attacker', 'YOU HIT THEM', times(mine), 'you'); q.dataset.youHit = String(mine); out.push(q); }
      if (last) {
        const they = last.attacker === pid, w = WINNER[last.status], won = w ? (w === 'attacker') !== they : null, word = last.live ? 'live' : won == null ? (last.status === 'demilitarized' ? 'voided' : 'ended') : won ? 'you won' : 'you lost', tone = last.live ? (they ? 'trouble' : 'you') : won == null ? '' : won ? 'you' : 'trouble';
        const ore = Number(last.seized_ore) > 0 && window.StructsUnits ? window.StructsUnits.fmtOre(Number(last.seized_ore)) + ' ore' : '';
        const q = nowRow('attacker', 'RAID ON ' + placeUp(last.planet_id), last.live && they ? 'trouble' : '', [tone ? kw(word, tone) : word, ore ? ' \u00b7 ' + ore : '', last.updated_ms ? ' \u00b7 ' + K.ago(Number(last.updated_ms)).toLowerCase() + ' ago' : ''], last.live && they ? null : ['VIEW', () => Shell.map(last.planet_id), 'Watch ' + placeUp(last.planet_id)]);
        q.dataset.last = last.planet_id; q.dataset.outcome = word; out.push(q);
      }
      const hp = rival(pid) && (card(pid) || {}).planet_id;
      if (PLANET.test(hp || '')) {
        await Promise.all([refsFor([hp]).catch(() => {}), K.places.need([hp]).catch(() => {})]);
        const shield = Number((card(hp) || {}).shield), known1 = card(hp) && card(hp).shield != null && Number.isFinite(shield), down = known1 && shield <= 0;
        const q = nowRow('space', placeUp(hp), 'rival', ['home', known1 ? (down ? ' \u00b7 shield down' : ' \u00b7 shield ' + K.num(shield)) : ''], down && window.ObjPages && window.ObjPages.raidTicket ? ['RAID', () => window.ObjPages.raidTicket(null, hp), 'Raid ' + placeUp(hp)] : ['VIEW', () => Shell.map(hp), 'Watch ' + placeUp(hp)]);
        q.firstChild.replaceWith(planet(hp, 24)); q.dataset.home = hp; out.push(q);
      }
      return out;
    }

    /* A rally's pledges, as play lines under it: who will hash the counter-raid's proof, and who is once it is held. */
    async function plays() {
      const v = win.view(), room = win.room();
      if (!v || !room || room.section !== 'local') return;
      const c = await calls(); if (win.view() !== v || !alive()) return;
      const out = [], me = K.up(hub.selfName || speaker().name || '');
      for (const r of c.rallies) {
        const names = ((((r.tally && r.tally.keys) || []).find(q => q && q.key === ':contributing:') || {}).names || []).map(K.up), home = PLANET.test(r.rally.home || '') ? r.rally.home : '', at = Number(r.at_ms) || 0;
        if (r.room_id !== room.room_id || !home || !names.length) continue;
        out.push({ local: 'play', event_id: '~play:' + r.event_id, ts: at + 1, play: 'hash', parts: [[names.slice(0, 3).join(', ') + (names.length > 3 ? ' +' + (names.length - 3) : ''), 'n', names.length === 1 && names[0] === me ? 'primary' : ''], [(r.claim ? (names.length > 1 ? 'are hashing' : 'is hashing') : 'will hash') + ' the proof on', 'v'], [placeUp(home), 'o'], [at ? hhmm(at) : '', 't']] });
      }
      v.plays(out);
    }

    return { NOW_SHOW, raids, members, here, pins, known, bulletin, now, between, plays, heard, placeUp, raidOnYou: () => liveRaids().some(onUs), raidBy: pid => liveRaids().find(r => r.attacker === pid && !onUs(r)) || null, raided: id => liveRaids().find(r => r.planet_id === id) || null, raidsRead: () => !!kept.get('raids') && !kept.get('raids').busy,
      acted: () => { heard(); const r = kept.get('raids'); if (r) r.at = 0; setTimeout(() => { if (alive()) { bulletin(); plays(); win.changed(); } }, 150); } };
  };
})();
