/* Structs Desktop — the one menu (⌘K).
 *
 * The same list in two places: floating over a Console room (shell.js opens it
 * in a float) and alone in the borderless window over the game (menu.html).
 * This file owns what the list holds and how it is driven; the host says where
 * a pick goes:
 *
 *   ConsoleMenu.mount(fit, {
 *     go(route),            // a Console route without its '#': 'energy/stations'
 *     close(),              // put the menu away
 *     rooms(),              // [{id, label, about, subs: [[id, LABEL]]}] (default: ConsoleMenu.ROOMS)
 *     needs(),              // optional: open the needs-you panel; without it each need is its own row
 *     talk(target),         // optional: a conversation beside the room; without it, the Messages route
 *     counts(),             // optional: {needs, unread} already known to the host
 *   })
 *
 * Every row is a route, so a pick means the same thing in both places and the
 * window over the game never needs more than "open the Console here".
 * It reads; it never signs.
 */
(function () {
  'use strict';
  const K = window.Kit, S = window.ConsoleServices;

  /* The rail, as the rooms register themselves (sx-menu.test.mjs holds the two together). */
  const ROOMS = [
    { id: 'armada', label: 'ARMADA', subs: [['orders', 'ORDERS'], ['roster', 'ROSTER'], ['replicate', 'REPLICATE'], ['behaviours', 'BEHAVIOURS'], ['raids', 'RAIDS']] },
    { id: 'energy', label: 'ENERGY', subs: [['power', 'POWER'], ['outlook', 'OUTLOOK'], ['allocations', 'ALLOCATIONS'], ['stations', 'STATIONS'], ['market', 'MARKET'], ['offers', 'OFFERS']] },
    { id: 'assets', label: 'ASSETS', subs: [['holdings', 'HOLDINGS'], ['ore', 'ORE'], ['send', 'SEND'], ['sweep', 'SWEEP'], ['history', 'HISTORY']] },
    { id: 'guild', label: 'GUILD', subs: [['command', 'COMMAND'], ['members', 'MEMBERS'], ['token', 'TOKEN'], ['diplomacy', 'DIPLOMACY'], ['inbox', 'INBOX']] },
    { id: 'cluster', label: 'WORK', subs: [['queue', 'QUEUE'], ['cluster', 'CLUSTER'], ['engine', 'ENGINE']] },
    { id: 'lab', label: 'INTEL', subs: [['stats', 'STATS'], ['telemetry', 'TELEMETRY'], ['grass', 'GRASS'], ['history', 'HISTORY'], ['dossier', 'DOSSIER']] },
    { id: 'sim', label: 'SIM', subs: [['challenges', 'CHALLENGES'], ['record', 'RECORD']] },
    { id: 'settings', label: 'SYSTEM', subs: [['status', 'STATUS'], ['settings', 'SETTINGS'], ['sound', 'SOUND'], ['accounts', 'ACCOUNTS']] },
  ];
  const MESSAGES = [['inbox', 'INBOX'], ['people', 'PEOPLE'], ['search', 'SEARCH'], ['identity', 'IDENTITY']];

  const said = v => (typeof v === 'string' && v.trim() ? v.trim() : '');
  const title = label => label[0] + label.slice(1).toLowerCase();
  /* What an area holds is said from the screens it really has, never from a description that can go stale. */
  const holds = room => (room.subs || []).map(x => title(x[1])).join(', ');
  const enc = encodeURIComponent;
  /* Messages ▸ Identity ▸ HIDE NAMES, read where both windows can. */
  const hideNames = () => { try { return localStorage.getItem('structs.console.hide-names') === '1'; } catch (e) { return false; } };
  const isId = (v, kind) => new RegExp('^' + (kind == null ? '\\d{1,2}' : kind) + '-\\d{1,9}$').test(String(v || ''));

  /* Where a needs-you row is fixed. One table for the panel (needs.js) and the menu. */
  const NEED = {
    raid_on_us: 'armada/raids', response: 'armada/raids', unguarded: 'armada/orders/defend', raid_advise: 'armada/raids',
    agent: 'settings/status/agents', join: 'guild/members', dark: 'energy/stations', rally: 'guild/command', war_plan: 'guild/command',
    invite: 'guild/inbox',
  };
  const NEED_ROOM = { military: 'armada', industry: 'energy', galaxy: 'guild', system: 'settings', now: 'armada' };
  function needRoute(row) {
    const plan = (row && row.plan) || {}, args = plan.args || {};
    if (said(row && row.route)) return row.route.replace(/^#/, '');
    if (row.kind === 'raid_on_us' && plan.act === 'map' && isId(args.planet_id, 2)) return 'map/' + args.planet_id;
    if (row.kind === 'rally' && plan.act === 'map' && isId(args.planet, 2)) return 'map/' + args.planet;
    /* Someone asking to join opens the guild they asked, which may be a founder's and not the one you serve in. */
    if (row.kind === 'join' && isId(args.guild_id, 0)) return 'guild/members/' + args.guild_id;
    /* An invitation: the conversation it is in, or the guild's own members when there is none. */
    if (row.kind === 'invite' && isId(args.player_id, 1)) return 'comms/dm/' + args.player_id;
    if (row.kind === 'invite' && isId(args.guild_id, 0)) return 'guild/members/' + args.guild_id;
    if (row.kind === 'dark') {
      /* A player with no power is opened where that player IS: your replicant on the roster, anyone else among the
         guild's members (several: the members on that station). A row that carries a sized Feed, or names no one,
         opens the station. */
      const dark = (Array.isArray(args.dark) ? args.dark : []).filter(d => d && isId(d.id, 1)), sized = Array.isArray(args.sources) && args.sources.length > 0;
      /* A guild-mate with no power is fixed by adding power to their station: the form, with what they need and who
         for carried on the address (Energy reads ?need=<watts>&for=<player>). */
      if (dark.length === 1 && !sized && !dark[0].ours && isId(args.substation_id, 4)) {
        const need = Math.round(Number(args.need_share_mw) / 1000);
        return 'energy/allocations/new/' + args.substation_id + '?' + (need > 0 ? 'need=' + need + '&' : '') + 'for=' + dark[0].id;
      }
      if (dark.length === 1 && !sized) return dark[0].ours ? 'armada/roster/' + dark[0].id : 'guild/members/player/' + dark[0].id;
      if (dark.length > 1 && !sized && dark.some(d => !d.ours) && isId(args.substation_id, 4)) return 'guild/members/station/' + args.substation_id;
      if (isId(args.substation_id, 4)) return 'energy/stations/' + args.substation_id;
    }
    return NEED[row.kind] || NEED_ROOM[row.room] || 'armada';
  }
  const needRows = d => (Array.isArray(d) ? d : (d && (d.rows || d.items || d.needs)) || []).filter(r => r && typeof r === 'object');

  /* What an id names, and what can be done with it. Each verb is a route. */
  const KIND = {
    0: ['Guild', id => [['Members', 'guild/members/' + id], ['Diplomacy', 'guild/diplomacy/' + id]]],
    1: ['Player', id => [['Message', 'comms/dm/' + id, 'talk'], ['Send', 'assets/send/to/' + id], ['Awards', 'lab/dossier/' + id + '/awards'], ['Hulls', 'lab/dossier/' + id + '/hulls'], ['Versus', 'lab/dossier/' + id + '/versus']]],
    2: ['Planet', id => [['Watch on the map', 'map/' + id], ['Messages', 'comms/object/' + id, 'talk'], ['Raid history', 'lab/history/raid/' + id]]],
    3: ['Reactor', () => []],
    4: ['Substation', id => [['Open in Energy', 'energy/stations/' + id]]],
    5: ['Struct', id => [['Activate or deactivate', 'lab/dossier/' + id]]],
    6: ['Allocation', () => []],
    9: ['Fleet', id => [['Watch on the map', 'map/' + id], ['Messages', 'comms/object/' + id, 'talk']]],
    10: ['Provider', id => [['Open the offer', 'energy/market/' + id]]],
    11: ['Agreement', id => [['Open the agreement', 'energy/offers/' + id]]],
  };
  /* An object's page: Intel ▸ Dossier (dossier.js). */
  const dossier = id => 'lab/dossier/' + id;
  /* A player's dossier by the words a player types for its views. Alone a word is your own; with a name or an id
     after it ("awards meridian", "tally 1-61", "versus 1-61") it is that player's. */
  const RECORD = { record: ['Awards', 'awards'], awards: ['Awards', 'awards'], medals: ['Awards', 'awards'], ribbons: ['Awards', 'awards'], tally: ['Hulls', 'hulls'], hulls: ['Hulls', 'hulls'], kills: ['Hulls', 'hulls'], versus: ['Versus', 'versus'], compare: ['Versus', 'versus'] };
  function recordAsk(typed) {
    const m = /^(\S+)\s+(.+)$/.exec(String(typed || '').trim()), view = m && RECORD[m[1].toLowerCase()];
    return view ? { label: view[0], view: view[1], rest: m[2].trim() } : null;
  }
  /* "move korrin" · "move fleet 2-8840" · "move the fleet to korrin": the planet's dossier with the move ticket open. */
  function moveAsk(typed) {
    const m = /^move(?:\s+(?:the\s+|my\s+)?fleet)?(?:\s+(?:to|here))?\s+(.+)$/i.exec(String(typed || '').trim()), rest = m ? m[1].trim() : '';
    return rest && !/^(?:(?:the|my)\s+)?fleet(?:\s+(?:to|here))?$|^(?:to|here)$/i.test(rest) ? { rest } : null;
  }
  const moveRoute = planet => 'lab/dossier/' + planet + '/move';
  /* A player's standing in words, from a record this window has already read (awards.js); '' when it has not. */
  function standingWords(id) {
    const A = window.ConsoleAwards, seen = A && A.cached(id);
    return seen ? A.words(seen) : '';
  }
  /* What a record already read says beside a view's verb: "14 of 33", "212 kills". */
  function viewWords(id, name) {
    const A = window.ConsoleAwards, seen = A && A.cached(id);
    if (!seen) return '';
    if (name === 'Awards') return A.earned(seen) + ' of ' + A.TOTAL;
    if (name === 'Hulls') { const k = A.read(seen, 'kills'); return k == null ? '' : Math.round(k).toLocaleString('en-US') + (k === 1 ? ' kill' : ' kills'); }
    return '';
  }

  const STAND_DOWN = { name: 'Stand down', desc: 'Armada ▸ Orders', route: 'armada/orders/standdown' };
  /* The verbs. Each opens the screen where the act is previewed and signed (its ticket); the menu itself signs
     nothing. `keys` are the other words a player types for it. `needs: true` opens the needs-you panel where
     the host has one (HOLD ALL ORDERS lives there). `area` leaves a verb out when that area is absent. */
  const VERBS = [
    { name: 'Stand down', desc: 'Armada ▸ Orders · what stops, before it stops', route: 'armada/orders/standdown', keys: 'stop halt cease all orders' },
    { name: 'Hold all Orders', desc: 'Needs you ▸ Hold all Orders', route: 'armada/orders', needs: true, hold: true, keys: 'hold pause stop freeze' },
    { name: 'Guard', desc: 'Armada ▸ Orders ▸ Defend', route: 'armada/orders/defend', keys: 'defend defence defense protect planet fleet guards' },
    { name: 'Raid targets', desc: 'Armada ▸ Orders ▸ Targets', route: 'armada/orders/targets', keys: 'targets picks war plan' },
    { name: 'Protect a player', desc: 'Armada ▸ Orders ▸ Targets · never raided', route: 'armada/orders/targets', keys: 'protect never safe list spare' },
    { name: 'Raid', desc: 'Armada ▸ Raids', route: 'armada/raids', keys: 'attack siege strike target' },
    { name: 'Sweep', desc: 'Assets ▸ Sweep', route: 'assets/sweep', area: 'assets', keys: 'collect gather alpha replicants' },
    { name: 'Send', desc: 'Assets ▸ Send', route: 'assets/send', area: 'assets', keys: 'alpha token give' },
    { name: 'Holdings', desc: 'Assets', route: 'assets', area: 'assets', keys: 'alpha ore tokens balance vault what i hold' },
    { name: 'Replicate', desc: 'Armada ▸ Replicate', route: 'armada/replicate', keys: 'replicant new create grow' },
    { name: 'Contribute', desc: 'Work ▸ Cluster', route: 'cluster/cluster', keys: 'cluster in sync hash share work' },
    { name: 'Rent power', desc: 'Energy ▸ Market', route: 'energy/market', keys: 'rent buy capacity offer' },
    { name: 'What changed in the last hour', desc: 'Intel ▸ History', route: 'lab/history/hour', keys: 'changed recent hour news happened since' },
    { name: 'Text size', desc: 'System ▸ Settings', route: 'settings/settings/text', keys: 'font larger smaller bigger projector zoom' },
    { name: 'Rally the guild', desc: 'Guild ▸ Command', route: 'guild/command', keys: 'rally call help defend' },
    /* Acts that live on a row of a screen: the screen that holds the row (the map of your planet where it is known). */
    { name: 'Recall a fleet', desc: 'Armada ▸ Roster ▸ a replicant', route: 'armada/roster', keys: 'recall return home call off withdraw retreat', own: true },
    { name: 'Explore', desc: 'Armada ▸ Roster ▸ a replicant', route: 'armada/roster', keys: 'explore new planet depart leave', own: true },
    { name: 'Move the fleet', desc: 'Map ▸ Move fleet', route: 'armada/roster', planet: true, keys: 'move fleet travel go destination', own: true },
    { name: 'Deactivate a struct', desc: 'Intel ▸ Dossier ▸ a struct · type its id', route: 'lab/dossier', keys: 'deactivate activate switch off on offline online power struct', own: true },
    { name: 'Infuse', desc: 'Energy ▸ Power ▸ Infuse', route: 'energy/power/infuse', keys: 'infuse reactor stake fuel alpha power' },
    { name: 'Buy guild tokens', desc: 'Guild ▸ Token ▸ Buy', route: 'guild/token/buy', keys: 'mint buy tokens token bank redeem' },
    /* Your own dossier's views. (With no id the old addresses are the ones that name a view: each opens the page.) */
    { name: 'Awards', desc: 'Intel ▸ Dossier ▸ Awards', route: 'lab/record', keys: 'record awards medals ribbons service', own: true },
    { name: 'Hull tally', desc: 'Intel ▸ Dossier ▸ Hulls', route: 'lab/record/hulls', keys: 'tally hulls kills', own: true },
    { name: 'Versus', desc: 'Intel ▸ Dossier ▸ Versus', route: 'lab/record/versus', keys: 'versus compare', own: true },
  ];
  /* The last few picks, newest first, kept where both windows read them. */
  const RECENT_KEY = 'structs.menu.recent';
  function recents() {
    try {
      const v = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
      return (Array.isArray(v) ? v : []).filter(p => p && said(p.name) && said(p.route)).slice(0, 5);
    } catch (e) { return []; }
  }
  function remember(row) {
    if (!row || !said(row.route) || row.act || row.group === 'NEEDS YOU') return;
    const next = [{ name: String(row.name), desc: String(row.desc || ''), route: row.route, via: row.via || undefined }].concat(recents().filter(p => p.route !== row.route)).slice(0, 5);
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(next)); } catch (e) { /* private mode */ }
  }
  /* Pinned rows are kept where both windows can read them. */
  const PIN_KEY = 'structs.menu.pinned';
  function pins() {
    try {
      const v = JSON.parse(localStorage.getItem(PIN_KEY) || '[]');
      return (Array.isArray(v) ? v : []).filter(p => p && said(p.name) && said(p.route)).slice(0, 9);
    } catch (e) { return []; }
  }
  function pin(name, desc, route) {
    route = String(route || '').replace(/^#/, '');
    if (!said(name) || !route) return pins();
    const next = pins().filter(p => p.route !== route).concat([{ name: String(name), desc: String(desc || ''), route }]).slice(-9);
    try { localStorage.setItem(PIN_KEY, JSON.stringify(next)); } catch (e) { /* private mode */ }
    return next;
  }
  function unpin(route) {
    route = String(route || '').replace(/^#/, '');
    const next = pins().filter(p => p.route !== route);
    try { localStorage.setItem(PIN_KEY, JSON.stringify(next)); } catch (e) { /* private mode */ }
    return next;
  }

  /* A player's planet as verbs: the raid, when the planet is open and its owner is no ally of yours (it opens the
     ticket the Targets screen uses), then the map. `facts` is what was read about the player in front
     ({player, planet, name, open, ore, allied}); `p` a found person's own row; `own` your own planet's id. Nothing here is a read. */
  function placeVerbs(pid, facts, p, own) {
    const f = facts && facts.player === pid ? facts : null, planet = (f && f.planet) || (p && isId(p.planet_id, 2) ? p.planet_id : '');
    if (!isId(planet, 2)) return [];
    /* These rows stand under the player: a planet with no name of its own is "their planet" here (yours, "your planet"), its id in the quiet words. */
    const given = (p && p.planet_name) || (f && f.name), real = (typeof given === 'string' && given.trim() && given.trim() !== planet) || !!K.places.name(planet);
    const name = real ? K.placeText(planet, given) : planet === own ? 'your planet' : 'their planet', out = [];
    if (f && f.open && !f.allied) out.push(['Raid ' + name, 'armada/raid/' + planet, '', 'Open' + (f.ore != null ? ' · ' + Math.round(f.ore).toLocaleString('en-US') + ' ore' : '')]);
    /* The planet's page first (a map cannot be read by ear), then the map. The quiet words say the planet by name; its id is not a description. */
    const quiet = real ? '' : K.places.by(planet) || '';
    out.push(['Dossier of ' + name, 'lab/dossier/' + planet, '', quiet || 'Planet']);
    out.push(['Watch ' + name + ' on the map', 'map/' + planet, '', quiet]);
    return out;
  }

  /* The rows for what is typed. `data` is what has been read so far:
     {needs, unread, planet, raids, people}; each part may be absent. */
  function rows(q, env, data) {
    env = env || {}; data = data || {};
    const out = [], typed = String(q || '').trim(), n = typed.toLowerCase();
    /* The areas this window has. The window over the game cannot ask: it lists every area the app ships. */
    const rooms = (env.rooms && env.rooms()) || ROOMS, has = id => rooms.some(r => r.id === id);
    const push = (group, name, desc, route, more) => out.push(Object.assign({ group, name, desc: desc || '', route }, more));
    const hit = text => text.toLowerCase().includes(n);

    if (!n) {
      /* What needs you is named for what it is. Here it opens the panel; over the game each need is its own row. */
      const needs = needRows(data.needs), count = data.needs && typeof data.needs.count === 'number' ? data.needs.count : needs.length;
      if (env.needs) {
        const first = needs[0] && K.places.words(said(needs[0].title));
        push('NEEDS YOU', count ? count + (count === 1 ? ' thing needs you' : ' things need you') : 'Nothing needs you', first || '', null, { act: 'needs', key: '↵', tone: count ? 'text-warning' : null });
      } else if (!needs.length) {
        push('NEEDS YOU', 'Nothing needs you', '', 'armada', { key: '↵' });
      } else {
        for (const r of needs.slice(0, 4)) push('NEEDS YOU', K.places.words(said(r.title)) || 'Needs you', K.places.words(said(r.reason) || said(r.detail)), needRoute(r), { tone: 'text-warning' });
      }
      /* Stand down is always at hand; the player's own pins follow it. */
      [STAND_DOWN].concat(pins().filter(p => p.route !== STAND_DOWN.route)).forEach((p, i) => push('PINNED', p.name, p.desc, p.route, { tone: 'text-warning', key: '⌥' + (i + 1), fixed: !i }));
      for (const p of recents()) if (has(p.route.split('/')[0]) || ['comms', 'map', 'lab'].includes(p.route.split('/')[0])) push('RECENT', p.name, p.desc, p.route, { via: p.via });
    }

    for (const room of rooms) {
      const name = 'Open ' + title(room.label), subs = room.subs || [];
      if (!n || hit(name)) push('OPEN', name, holds(room), room.id);
      if (n) for (const [sid, label] of subs) if (hit(label) || hit(name + ' ' + label)) push('OPEN', name + ' ▸ ' + title(label), '', room.id + '/' + sid);
    }

    /* Verbs: found by their name or by any of the words a player would use for them. */
    if (n) {
      for (const v of VERBS) {
        if (v.area && !has(v.area)) continue;
        /* The name by any part of it; the other words by how they begin (every word typed begins one of them). */
        const vocab = (v.name + ' ' + v.keys).toLowerCase().split(' ');
        if (!(hit(v.name) || n.split(/\s+/).every(part => vocab.some(word => word.startsWith(part))))) continue;
        /* The fleet is moved from the map of the place it stands: your planet's, once it has been read. */
        const route = v.planet && isId(data.planet, 2) ? 'map/' + data.planet : v.route;
        if (!v.own && out.some(r => r.route === route && !(v.needs && env.needs))) continue;   /* the screen itself is already a row */
        push('ACTS', v.name, v.desc, route, v.needs && env.needs ? { act: 'needs', hold: !!v.hold } : null);
      }
      if (env.text && (hit('text size') || hit('larger') || hit('smaller') || hit('font') || hit('zoom') || hit('projector'))) {
        for (const size of env.text.sizes) push('ACTS', 'Text size: ' + (size === 'xlarge' ? 'Projector' : title(size)), env.text.now() === size ? 'Now' : '', null, { act: 'text', size });
      }
    }

    if (!n || hit('open messages')) push('MESSAGES', 'Open Messages', data.unread ? data.unread + ' unread' : '', 'comms');
    if (!n || hit('message a player')) push('MESSAGES', 'Message a player', 'Name or id', 'comms/inbox/new');
    if (n) for (const [sid, label] of MESSAGES) if (hit(label) || hit('messages ' + label)) push('MESSAGES', 'Open Messages ▸ ' + title(label), '', 'comms/' + sid);

    /* A planet is said by its name (kit.js K.places), its id after it in the quiet words; an unnamed planet is its id. Your own is found by its name too. */
    const pn = id => K.placeText(id, null), pid = id => (K.places.name(id) ? ' · ' + id : '');
    if (!n || hit('map') || hit('planet') || hit('raid') || (isId(data.planet, 2) && K.places.name(data.planet) && hit(K.places.name(data.planet)))) {
      /* "planet" (or its name) is the planet itself first, its page, then the map of it. */
      if (isId(data.planet, 2) && n && (hit('planet') || hit('dossier') || (K.places.name(data.planet) && hit(K.places.name(data.planet))))) push('PLANETS', 'Dossier of ' + (pn(data.planet) === data.planet ? 'your planet' : pn(data.planet)), 'Your planet', dossier(data.planet), { key: 'Dossier' });
      if (isId(data.planet, 2)) push('MAPS', 'Open ' + (pn(data.planet) === data.planet ? 'your planet' : pn(data.planet)), 'Your planet' + pid(data.planet), 'map/' + data.planet);
      for (const r of (data.raids || []).slice(0, 4)) push('MAPS', 'Watch ' + K.placeText(r.planet_id, r.planet_name), 'Raided' + (said(r.attacker) ? ' · ' + r.attacker : '') + pid(r.planet_id), 'map/' + r.planet_id, { tone: 'accent-destructive' });
    }
    if (!n || hit('open the simulator') || hit('sim')) push('MAPS', 'Open the Simulator', '', 'sim');

    const id = /^(\d{1,2})-(\d{1,9})$/.exec(typed);
    if (id && KIND[id[1]]) {
      const [kind, verbs] = KIND[id[1]];
      /* The object goes first: it is what was asked for, by name once its card has been read, with its kind and guild. */
      const card = data.object && data.object.id === typed ? data.object : null, o = card && card.owner && typeof card.owner === 'object' ? card.owner : null;
      /* While names are hidden a player is its id alone, and an object's owner is not named. */
      if (hideNames() && card) { if (kind === 'Player') card.title = ''; if (o) o.name = ''; }
      /* A planet by its name: the card's own, else the one this window already knows. */
      const placed = kind === 'Planet' ? K.placeText(typed, card && card.planet_name) : typed;
      const called = placed !== typed ? placed : said(card && card.title), named = called && !called.includes(typed) ? called + ' ' + typed : called || typed;
      /* A player's card carries the guild tag in its second line: "[OH] PID #1-61". */
      const tag = said(card && card.tag) || (o && said(o.tag)) || (/^\[([^\]]{1,12})\]/.exec(said(card && card.subtitle)) || [])[1] || '';
      const whose = [kind, kind !== 'Guild' && kind !== 'Player' && o && said(o.name) ? o.name : '', tag].filter(Boolean).join(' · ');
      const head = [{ group: 'OBJECTS', name: named, desc: whose, route: dossier(typed), key: 'Dossier', player: kind === 'Player' ? typed : undefined }];
      /* A planet that is not yours: the move ticket on its dossier. */
      const list = verbs(typed).concat(kind === 'Player' ? placeVerbs(typed, data.facts, null, data.planet) : kind === 'Planet' && typed !== data.planet ? [['Move fleet here', moveRoute(typed)]] : []);
      list.filter(v => has(v[1].split('/')[0]) || ['comms', 'map', 'lab'].includes(v[1].split('/')[0])).forEach(([name, route, via, desc], i) => head.push({ group: 'OBJECTS', name, desc: desc || (kind === 'Player' ? viewWords(typed, name) : ''), route, via: via === 'talk' ? via : undefined, indent: true, key: '⌥' + (i + 1) }));
      out.unshift(...head);
    }

    /* Guilds this app knows, by name or tag. */
    if (n.length >= 2 && !id) {
      for (const g of (data.guilds || []).filter(g => g && isId(g.guild_id, 0) && (said(g.name).toLowerCase().includes(n) || said(g.guild_tag).toLowerCase() === n)).slice(0, 3)) {
        push('GUILDS', g.name + ' ' + g.guild_id, ['Guild', said(g.guild_tag)].filter(Boolean).join(' · '), dossier(g.guild_id), { key: 'Dossier' });
      }
    }
    /* Planets found by their name (mcp_planet_names): the planet, whose it is, and the way to its map. */
    if (n.length >= 2 && !id) {
      (data.planets || []).filter(p => p && isId(p.planet_id, 2) && said(p.planet_name)).slice(0, 4).forEach((p, i) => {
        const owner = hideNames() ? '' : said(p.owner_name) || said(p.owner);
        push('PLANETS', p.planet_name, ['Planet', owner, p.planet_id].filter(Boolean).join(' · '), dossier(p.planet_id), { key: 'Dossier' });
        if (!i) push('PLANETS', 'Watch on the map', '', 'map/' + p.planet_id, { indent: true });
      });
    }
    /* A name that BEGINS with what was typed (or has a word that does) goes before one that only holds those letters
       somewhere inside ("rec" finds RECKONER before MIRECURTAIN). The order within each is the search's own. */
    const begins = p => { const nm = (said(p && (p.username || p.name)) || '').toLowerCase(); return !n || nm.startsWith(n) ? 0 : nm.split(/[\s\-_.]+/).some(w => w.startsWith(n)) ? 1 : 2; };
    const people = recordAsk(typed) || moveAsk(typed) ? (data.people || []) : (data.people || []).map((p, i) => [begins(p), i, p]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(x => x[2]);
    people.slice(0, 6).forEach((p, i) => {
      const pid = said(p.player_id) || said(p.id);
      if (!isId(pid, 1)) return;
      /* The guild by its name (the one the app knows it by), never a bare id when a name is known. */
      const gid = said(p.guild_id), known = gid && (data.guilds || []).find(g => g && g.guild_id === gid);
      push('PEOPLE', hideNames() ? pid : (said(p.username) || said(p.name) || pid) + ' ' + pid, ['Player', said(p.guild_name) || said(known && known.name) || said(p.tag) || said(known && known.guild_tag) || gid].filter(Boolean).join(' · '), dossier(pid), { key: 'Dossier', player: pid });
      if (i) return;
      /* The first person, with what can be done: message, send, the three views, then their planet (the raid when it is open to one). */
      KIND[1][1](pid).concat(placeVerbs(pid, data.facts, p, data.planet)).filter(v => has(v[1].split('/')[0]) || ['comms', 'map', 'lab'].includes(v[1].split('/')[0]))
        .forEach(([name, route, via, desc], j) => push('PEOPLE', name, desc || viewWords(pid, name), route, { via: via === 'talk' ? via : undefined, indent: true, key: '⌥' + (j + 1) }));
    });
    /* "awards meridian" · "tally 1-61" · "versus 1-61": that player's dossier, in that view, first in the list. */
    const ask = recordAsk(typed);
    if (ask) {
      const who = isId(ask.rest, 1) ? [{ player_id: ask.rest }] : people.filter(p => isId(said(p.player_id) || said(p.id), 1)).slice(0, 3);
      out.unshift(...who.map(p => {
        const pid = said(p.player_id) || said(p.id), name = hideNames() ? '' : said(p.username) || said(p.name);
        return { group: 'DOSSIER', name: ask.label + ' · ' + (name ? name + ' ' : '') + pid, desc: said(p.guild_name) || 'Intel ▸ Dossier', route: dossier(pid) + '/' + ask.view, player: pid };
      }));
    }
    /* "move korrin" · "move fleet 2-8840": that planet's dossier with the move ticket open, first in the list. */
    const mv = moveAsk(typed);
    if (mv) {
      const where = isId(mv.rest, 2) ? [{ planet_id: mv.rest }] : (data.planets || []).filter(p => p && isId(p.planet_id, 2) && said(p.planet_name)).slice(0, 3);
      out.unshift(...where.filter(p => p.planet_id !== data.planet).map(p => {
        const owner = hideNames() ? '' : said(p.owner_name);
        return { group: 'DOSSIER', name: 'Move fleet here · ' + K.placeText(p.planet_id, p.planet_name, true), desc: ['Planet', owner].filter(Boolean).join(' · '), route: moveRoute(p.planet_id) };
      }));
    }
    /* An act NAMED by what was typed ("hold" → Hold all Orders) is what was asked for: the acts go above the screens
       that merely hold the letters ("Open Assets ▸ Holdings"). What was asked for by id or by a record word stays first. */
    if (n && out.some(r => r.group === 'ACTS' && r.name.toLowerCase().startsWith(n))) {
      const lead = new Set(['OBJECTS', 'DOSSIER']), w = r => (lead.has(r.group) ? 0 : r.group === 'ACTS' ? 1 : 2);
      return out.map((r, i) => [w(r), i, r]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(x => x[2]);
    }
    return out;
  }

  /* Draws the field and the list into `fit` and drives them. Returns {reset, focus}. */
  function mount(fit, env) {
    env = env || {};
    const data = { needs: env.needsData || null, unread: (env.counts && env.counts().unread) || 0, planet: null, raids: [], people: [], planets: [], guilds: [], object: null, facts: null, searching: false };
    fit.style.gap = '1px';
    const uid = 'sx-menu-' + (++mounts);
    const field = K.input('Menu: open a screen, find a player or a guild, inspect an id, or name an act', 'Open · Find a player or guild · Type an id · Name an act', '', () => { sel = 0; paint(); });
    /* The row face is the Console's own label face, in capitals: the reading face's small w reads as a u at this size. */
    field.field.className = 'sui-text-label';
    field.field.setAttribute('role', 'combobox'); field.field.setAttribute('aria-expanded', 'true'); field.field.setAttribute('aria-autocomplete', 'list');
    field.field.setAttribute('aria-controls', uid); field.field.setAttribute('autocomplete', 'off'); field.field.setAttribute('spellcheck', 'false');
    const list = K.col(); list.style.gap = '1px'; list.id = uid; list.setAttribute('role', 'listbox'); list.setAttribute('aria-label', 'Results');
    const keys = K.el('div', 'sx-menu-keys'); keys.setAttribute('aria-hidden', 'true');
    let sel = 0, shown = [], seq = 0, alive = true;
    const live = () => alive && fit.isConnected;

    function paint() {
      shown = rows(field.field.value, env, data);
      if (sel >= shown.length) sel = Math.max(0, shown.length - 1);
      list.replaceChildren();
      let group = '';
      shown.forEach((r, i) => {
        /* A group's name is read as part of each of its rows; the heading itself is for the eye. */
        if (r.group !== group) { group = r.group; const g = K.L(group, 'hint'); g.style.padding = '3px var(--spacing-sm) 0'; g.setAttribute('role', 'presentation'); g.setAttribute('aria-hidden', 'true'); list.append(g); }
        const row = K.el('div', 'sx-menu-row' + (i === sel ? ' sx-on' : '') + (r.indent ? ' sx-in' : ''));
        row.id = uid + '-' + i;
        row.setAttribute('role', 'option'); row.setAttribute('aria-selected', i === sel ? 'true' : 'false');
        /* The highlighted row of a player says their standing, when their record has been read here already (never a read). */
        const desc = (i === sel && r.player && standingWords(r.player)) || r.desc || '';
        if (desc !== (r.desc || '')) row.dataset.standing = '1';
        row.setAttribute('aria-label', [title(r.group) + ': ' + r.name, desc, r.key && r.key !== '↵' ? r.key.replace('⌥', 'Option ') : ''].filter(Boolean).join(', '));
        if (r.route) row.dataset.route = r.route;
        const name = K.el('span', 'sui-text-label sx-name', r.name);
        if (r.tone) name.style.color = 'var(--' + r.tone + ')';
        row.append(name, K.sp(), K.el('span', 'sui-text-label sui-text-hint el', desc));
        if (r.key) row.append(K.el('span', 'sui-text-label sx-key', r.key));
        /* Any row that is a place can be kept at the top, and let go again, from the row itself. */
        if (canPin(r)) {
          const kept = isPinned(r), p = K.el('span', 'sui-text-label sx-pin', kept ? 'UNPIN' : 'PIN');
          p.setAttribute('role', 'button'); p.setAttribute('aria-label', (kept ? 'Unpin ' : 'Pin ') + r.name);
          p.addEventListener('click', e => { e.stopPropagation(); togglePin(i); });
          row.append(p);
        }
        row.addEventListener('click', () => run(i));
        list.append(row);
      });
      keys.replaceChildren(K.L('↵ OPEN', 'hint'), K.L('⌥P ' + (shown[sel] && canPin(shown[sel]) && isPinned(shown[sel]) ? 'UNPIN' : 'PIN'), shown[sel] && canPin(shown[sel]) ? 'accent' : 'hint'), K.sp(), K.L('ESC CLOSE', 'hint'));
      if (!shown.length) { const none = data.searching ? K.loading('SEARCHING', { quiet: true }) : K.empty('NOTHING BY THAT NAME'); none.setAttribute('role', 'status'); list.append(none); }
      const on = list.querySelector('.sx-on');
      if (on) field.field.setAttribute('aria-activedescendant', on.id); else field.field.removeAttribute('aria-activedescendant');
      if (on && on.scrollIntoView) on.scrollIntoView({ block: 'nearest' });
    }
    /* A row can be pinned when it is a route of its own (not the needs-you panel, a setting, or Stand down, which is always there). */
    const canPin = r => !!(r && said(r.route) && !r.act && !r.fixed && r.group !== 'NEEDS YOU');
    const isPinned = r => pins().some(p => p.route === r.route);
    function togglePin(i) {
      const r = shown[i]; if (!canPin(r)) return;
      const kept = isPinned(r);
      if (kept) unpin(r.route); else pin(r.name, r.desc, r.route);
      if (K.say) K.say((kept ? 'Unpinned ' : 'Pinned ') + r.name);
      const at = r.route; paint();
      const j = shown.findIndex(x => x.route === at && (x.group === 'PINNED') === !kept); if (j >= 0) { sel = j; paint(); }
      field.field.focus();
    }
    function run(i) {
      const r = shown[i]; if (!r) return;
      if (r.act === 'text' && env.text) { env.text.set(r.size); return paint(); }
      remember(r);
      if (env.close) env.close();
      /* "Hold all Orders" opens the panel with the keys on the act itself. */
      if (r.act === 'needs' && env.needs) return r.hold && env.holdAll ? env.holdAll() : env.needs();
      if (r.via === 'talk' && env.talk) return env.talk(r.route.split('/').pop());
      if (r.route && env.go) env.go(r.route);
    }
    const part = (read, put) => Promise.resolve().then(read).then(v => { if (live()) { put(v); paint(); } }).catch(() => { /* a part that cannot be read is left out */ });
    function read() {
      part(() => S.needsYou(), v => { data.needs = v; });
      if (S.unread) part(() => S.unread(), v => { data.unread = Number(v && v.count) || 0; });
      if (S.rosterNow) part(() => S.rosterNow(), v => { const me = ((v && v.rows) || []).find(r => r && r.role === 'primary'); data.planet = me && isId(me.planet_id, 2) ? me.planet_id : null; });
      part(() => raidsOnUs(), v => { data.raids = v; });
      if (S.guildConnections) part(() => S.guildConnections(), v => { data.guilds = Array.isArray(v) ? v : []; });
    }
    /* What the menu says of the player in front: their planet, whether it is open to a raid, whether they are an
       ally. Read after the rows are drawn (the list never waits on it); a part that cannot be read leaves the raid out. */
    async function readFacts(pid, planetId, guildId, mine) {
      const soft = f => Promise.resolve().then(f).catch(() => null);
      let planet = isId(planetId, 2) ? planetId : '', guild = guildId;
      if (!planet || !isId(guild, 0)) { const prof = S.playerProfile ? await soft(() => S.playerProfile(pid)) : null, e = (prof && prof.entity && prof.entity.Player) || {}; if (!planet && isId(e.planetId, 2)) planet = e.planetId; if (!isId(guild, 0) && isId(e.guildId, 0)) guild = e.guildId; }
      if (mine !== seq || !live() || !planet) return;
      const [st, war, me] = await Promise.all([S.raidState ? soft(() => S.raidState(planet)) : null, S.combatRelationships ? soft(() => S.combatRelationships()) : null, S.accountContext ? soft(() => S.accountContext()) : null]);
      if (mine !== seq || !live()) return;
      const s = st && st.snapshot, lists = war && war.lists, raided = s && ['initiated', 'ongoing', 'shieldsVulnerable'].includes(String(s.raid_status || ''));
      const allied = !lists || !me || me.player_id === pid || (isId(guild, 0) && (me.guild_id === guild || (lists.yours || []).includes(guild) || (lists.allied || []).some(a => a && a.guild_id === guild))) || (lists.protected_players || []).includes(pid);
      data.facts = { player: pid, planet, name: said(s && s.planet_name), open: !!s && s.owner_defenses_secure === false && !raided, ore: s && Number.isFinite(Number(s.stored_ore)) ? Number(s.stored_ore) : null, allied };
      paint();
    }
    /* People: a name is looked up once the player pauses typing — the chain's player search and, where this
       window may read it, the directory the Messages picker uses, as one list. An id's own card is read the same way. */
    const DEBOUNCE = 180;
    let moved = false;
    field.field.addEventListener('input', () => {
      moved = false;
      const q = field.field.value.trim(), mine = ++seq;
      data.people = []; data.planets = []; data.searching = false; data.facts = null;
      if (data.object && data.object.id !== q) data.object = null;
      /* A record word before a name ("awards meridian") is not part of the name looked for. */
      const asked = recordAsk(q), mv = moveAsk(q), term = asked ? asked.rest : mv ? mv.rest : q;
      /* A planet id after "move" is said by its name once that is read. */
      if (mv && isId(mv.rest, 2) && !K.places.name(mv.rest)) K.places.need([mv.rest]).then(() => { if (mine === seq && live()) paint(); });
      if (/^\d{1,2}-\d{1,9}$/.test(q)) {
        if (!S.objectSummaries) return;
        setTimeout(async () => {
          if (mine !== seq || !live()) return;
          try { const r = await S.objectSummaries([q]), card = ((r && r.refs) || []).find(c => c && c.id === q); if (mine === seq && live() && card) { data.object = card; paint(); } }
          catch (e) { /* the id still opens its dossier */ }
          if (isId(q, 1) && mine === seq && live()) readFacts(q, '', '', mine).catch(() => { /* the raid is left out */ });
        }, DEBOUNCE);
        return;
      }
      if (term.length < 2 || /^\d/.test(term)) return;
      data.searching = true; paint();
      setTimeout(async () => {
        if (mine !== seq || !live()) return;
        const listOf = r => (Array.isArray(r) ? r : (r && (r.results || r.rows || r.players || r.people)) || []);
        /* The Messages directory is read only where the host says this window may (the Console; not the window over the game). */
        const guild = async () => { if (!env.directory) return []; const me = S.accountContext ? await S.accountContext() : null; return me && me.guild_id && S.people ? listOf(await S.people(me.guild_id, term)) : []; };
        /* Planets by name ride the same pause: a local read, left out where the host has none. */
        const planets = S.planetSearch && !asked ? Promise.resolve().then(() => S.planetSearch(mv ? term : q)).then(r => (r && Array.isArray(r.found) ? r.found : [])).catch(() => []) : Promise.resolve([]);
        /* A move names a planet: no one is looked up. */
        const [chain, book, found] = await Promise.all([mv ? [] : Promise.resolve().then(() => S.playerSearch(term)).then(listOf).catch(() => []), mv ? [] : Promise.resolve().then(guild).catch(() => []), planets]);
        if (mine !== seq || !live()) return;
        const seen = new Set();
        data.people = chain.concat(book).filter(p => { const pid = p && (p.player_id || p.id); if (!pid || seen.has(pid)) return false; seen.add(pid); return true; });
        data.planets = found;
        data.searching = false;
        paint();
        const first = data.people.map(p => ({ p, pid: said(p.player_id) || said(p.id) })).find(x => isId(x.pid, 1));
        if (first && !asked) readFacts(first.pid, first.p.planet_id, said(first.p.guild_id), mine).catch(() => { /* the raid is left out */ });
      }, DEBOUNCE);
    });
    field.field.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown') { moved = true; sel = Math.min(shown.length - 1, sel + 1); paint(); e.preventDefault(); }
      else if (e.key === 'ArrowUp') { moved = true; sel = Math.max(0, sel - 1); paint(); e.preventDefault(); }
      /* Over the game, Enter on an untouched menu (nothing typed, no row chosen) opens the Console where it was left. */
      else if (e.key === 'Enter' && env.home && !moved && !field.field.value.trim()) { if (env.close) env.close(); env.home(); e.preventDefault(); }
      else if (e.key === 'Enter') { run(sel); e.preventDefault(); }
      else if (e.altKey && e.code === 'KeyP') { togglePin(sel); e.preventDefault(); }
      else if (e.altKey && /^Digit[1-9]$/.test(e.code || '')) {
        const i = shown.findIndex(r => r.key === '⌥' + e.code.slice(5));
        if (i >= 0) { run(i); e.preventDefault(); }
      }
    });
    /* The list scrolls inside the panel; the field above it and the keys under it stay in view. */
    fit.style.height = '100%'; fit.style.minHeight = '0';
    list.style.flex = '1 1 auto'; list.style.minHeight = '0'; list.style.overflow = 'hidden auto';
    fit.append(field, list, keys);
    paint();
    read();
    field.field.focus();
    return {
      field: field.field,
      focus() { field.field.focus(); },
      /* The window over the game is shown again: an empty field, fresh readings. */
      reset() { seq++; sel = 0; moved = false; field.field.value = ''; data.people = []; data.planets = []; data.object = null; data.facts = null; data.searching = false; paint(); read(); field.field.focus(); },
      stop() { alive = false; },
    };
  }

  let mounts = 0;
  /* Live raids on the player's own planets, kept for half a minute: the read is many pages. */
  let raidCache = null;
  async function raidsOnUs() {
    if (raidCache && Date.now() - raidCache.at < 30000) return raidCache.rows;
    const r = await S.raids();
    const found = ((r && r.raids) || []).filter(x => x && x.live && x.our_side === 'defender' && isId(x.planet_id, 2));
    raidCache = { at: Date.now(), rows: found };
    return found;
  }

  window.ConsoleMenu = { ROOMS, VERBS, rows, mount, needRoute, pins, pin, unpin, recents, forget() { raidCache = null; } };
})();
