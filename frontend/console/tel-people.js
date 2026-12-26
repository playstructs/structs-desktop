/* Structs.Tel — people: a name that opens its menu, a face, a person's profile, who is on the line. */
(function () {
  'use strict';
  const K = window.Kit, S = window.ConsoleServices, Shell = window.Shell, C = window.Comms, T = window.Tel;
  const { PLAYER_ID, hub, nameOf, presenceOf, refsFor, say, sideOf } = window.Comms;
  const { el, put, fill, verb, key, face, irow, meta } = T;

  const tone = pid => ({ you: 'you', rival: 'rival' }[sideOf(pid)] || '');
  const knownName = (pid, given) => { const n = [given, C.nameFor(pid)].find(v => v && v !== pid); return nameOf(n || pid, pid); };
  /* What a person is to you, in words: "Guild-mate · on the line". */
  function standing(pid) {
    const side = sideOf(pid), card = (hub.refs.get(pid) || {}).card || {}, tag = (/^\[([^\]]+)\]/.exec(card.subtitle || '') || [])[1] || '';
    const st = hub.known ? presenceOf(pid) : null, home = (hub.me && hub.me.guild_id) || '', ours = card.guild_id && home ? card.guild_id === home : !!tag && !!(hub.net && hub.net.tag) && K.up(tag) === K.up(hub.net.tag);
    return [{ you: 'You', rival: 'Rival', mate: 'Guild-mate' }[side] || '', side === 'rival' && ours ? 'your guild' : side !== 'mate' && side !== 'you' && tag && !C.hidden() ? tag : '', st === 'here' ? 'on the line' : st === 'away' ? 'away' : ''].filter(Boolean).join(' \u00b7 ') || (C.hidden() || knownName(pid) === pid ? 'Player' : 'Player ' + pid);
  }
  const ROW_ICON = { dm: 'players', profile: 'codex', planet: 'space', fleet: 'deployed-structs', send: 'alpha-matter', kick: 'attention', ban: 'attention', invite: 'players' };
  /* What can be done about a person, at their name. room: the conversation it stands in. */
  function personMenu(anchor, pid, text, room) {
    let m = null;
    const head = put(el('div', 'head who'), face(pid, null, 40), put(el('div'), T.name(K.up(knownName(pid, text)), tone(pid)), meta(standingId(pid))));
    const said = { dm: 'MESSAGE', send: 'SEND ALPHA' };
    const shape = gs => [gs.usual, gs.room, gs.guild].map((g, i) => g.map(([k, label, act, t, full]) => [ROW_ICON[k], i === 1 ? label + ' FROM CHANNEL' : i === 2 ? (k === 'kick' ? 'REMOVE FROM GUILD' : 'INVITE TO GUILD') : said[k] || label, act, t ? 'trouble' : '', '', full]));
    let first = null;
    C.personActs(pid, text, room || null, gs => { if (m) m.draw(shape(gs)); else first = shape(gs); }, () => !m || T.menuOpen());
    m = T.menu(anchor, first || [], { head, label: 'Options for ' + knownName(pid, text) });
  }
  function personDoor(node, pid, text, room) {
    if (!PLAYER_ID.test(pid || '')) return node;
    node.dataset.person = pid;
    T.press(node, (sideOf(pid) === 'you' ? 'You' : knownName(pid, text)) + ', options', () => personMenu(node, pid, text, room ? room() : null));
    node.setAttribute('aria-haspopup', 'menu');
    return node;
  }

  /* When a person was last on the line. */
  function seenText(pid) {
    const p = pid && hub.presence[pid], s = presenceOf(pid);
    if (!s) return '';
    if (s === 'here') return 'on the line';
    const ago = p && Number.isFinite(Number(p.last_active_ago)) ? K.span(Number(p.last_active_ago) / 1000).toLowerCase() : '';
    return s === 'away' ? 'away' + (ago ? ' ' + ago : '') : ago || 'off the line';
  }

  /* A person's readings, as their card gives them: the game's icon and the figure. */
  const READ = [[/alpha/i, 'alpha-matter', 'alpha'], [/power|energy|load/i, 'energy', 'power'], [/planet|home/i, 'space', 'home'], [/fleet/i, 'deployed-structs', 'fleet'], [/guild/i, 'players', 'guild'], [/rank/i, 'codex', 'rank'], [/shield/i, 'shield-health', 'shield'], [/ore/i, 'alpha-ore', 'ore'], [/struct/i, 'deployed-structs', 'structs']];
  function readings(card, pid) {
    const out = [];
    const planet = card && /^2-\d{1,9}$/.test(card.planet_id || '') ? card.planet_id : '', fleet = card && /^9-\d{1,9}$/.test(card.fleet_id || '') ? card.fleet_id : '', fc = fleet && (hub.refs.get(fleet) || {}).card;
    if (planet) out.push(irow('space', T.placeUp(planet), 'home'));
    if (fc) out.push(irow('deployed-structs', fc.away && fc.location ? 'AT ' + T.placeUp(fc.location) : 'ON STATION', 'fleet', fc.away && sideOf(pid) === 'you' ? 'trouble' : ''));
    for (const r of (card && card.rows) || []) {
      const label = String((r && (r.label || r.k || r[0])) || ''), state = String((r && r.state) || ''), v = String((r && (r.value || r.v || r[1])) || '') || state;
      if (!v || /planet|fleet/i.test(label)) continue;
      const hit = READ.find(x => x[0].test(label)) || READ.find(x => x[0].test(v)) || [null, 'codex', label.toLowerCase()];
      out.push(irow(hit[1], K.gramsIn(v), hit[2], /short|offline/i.test(state || v) ? 'trouble' : ''));
      if (state && state !== v) out.push(irow('energy-insufficient', K.up(state), '', 'trouble'));
    }
    return out;
  }

  /* The same with the id, when another player goes by the same name: Alpha is sent from here. */
  const standingId = pid => { const s = standing(pid); return C.hidden() || !C.namesake(pid) || s.endsWith(pid) ? s : s === 'Player' ? 'Player ' + pid : s + ' \u00b7 ' + pid; };

  /* A person's profile, in the side screen. more: what the window adds under the readings (what is between you). */
  function profile(host, pid, given, room, more, alive) {
    let invite = null;
    const status = el('div'), draw = () => {
      if (!alive()) return;
      const card = (hub.refs.get(pid) || {}).card || null, shown = knownName(pid, given || (card && card.title)), acts = el('div', 'acts');
      const short = ((card && card.rows) || []).some(r => r && /short of power/i.test(String(r.state || ''))), them = sideOf(pid) === 'rival', self = sideOf(pid) === 'you';
      const run = f => () => Promise.resolve().then(f).catch(e => fill(status, el('div', 'tel-body trouble', say(e))));
      if (!self) {
        put(acts, them ? key('CHALLENGE ' + K.up(shown), 'rival', run(() => S.challengePlayer(pid)), { act: 'challenge' })
          : short ? key('ADD POWER TO ' + K.up(shown), 'you', run(() => window.CommsActs.addPower(pid, shown)), { act: 'add-power' })
            : key('SEND ALPHA', 'you', run(() => window.CommsActs.send(pid, shown)), { act: 'send', label: 'Send Alpha to ' + shown }));
        put(acts, them || short ? verb('SEND', run(() => window.CommsActs.send(pid, shown)), { act: 'send', label: 'Send Alpha to ' + shown }) : null, them ? null : verb('CHALLENGE', run(() => S.challengePlayer(pid)), { act: 'challenge' }));
      }
      if (invite && !them && !self) put(acts, verb('INVITE', run(invite), { act: 'invite', label: 'Invite ' + shown + ' to your guild' }));
      put(acts, verb('GAME PROFILE', () => Shell.dossier(pid), { act: 'profile' }));
      fill(host, put(el('div', 'tel-prof'), put(el('div', 'top'), face(pid, (room && room.section === 'direct' && room.pfp_attrs) || null, 128, true), put(el('div'), T.name(K.up(shown), tone(pid)), meta(standingId(pid)))),
        put(el('div', 'facts'), ...readings(card, pid)), more ? more() : null, acts, status));
    };
    draw();
    refsFor([pid]).then(() => { const c = (hub.refs.get(pid) || {}).card; return c && c.fleet_id ? refsFor([c.fleet_id]) : 0; }).then(draw).catch(() => {});
    /* (INVITE, where your rank may and they are in another guild: the rule of their menu.) */
    C.personActs(pid, given || '', null, gs => { const x = gs.guild.find(g => g[0] === 'invite'), was = invite; invite = x ? x[2] : null; if (!!was !== !!invite) draw(); }, alive);
    return draw;
  }

  /* One person in a list. right: what stands at the row's end. */
  function personRow(pid, name0, attrs, right, opts) {
    const o = opts || {}, r = put(el('div', 'tel-here' + (o.away ? ' away' : '')), face(pid, attrs, 24), T.cutName(K.up(nameOf(name0 || pid, pid, o.self)), tone(pid)), right ? (right.nodeType ? right : meta(right)) : null);
    return personDoor(r, pid, name0, o.room);
  }

  Object.assign(T, { personTone: tone, knownName, standing, personMenu, personDoor, seenText, readings, profile, personRow });
})();
