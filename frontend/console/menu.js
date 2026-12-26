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
    { id: 'command', label: 'COMMAND', subs: [['now', 'NOW'], ['away', 'SINCE YOU LEFT']] },
    { id: 'armada', label: 'ARMADA', subs: [['field', 'FIELD'], ['orders', 'ORDERS'], ['settings', 'SETTINGS'], ['behaviours', 'BEHAVIOURS']] },
    { id: 'war', label: 'WAR', subs: [['targets', 'TARGETS'], ['fights', 'FIGHTS']] },
    { id: 'energy', label: 'ENERGY', subs: [['network', 'NETWORK'], ['capacity', 'CAPACITY'], ['stations', 'STATIONS'], ['market', 'MARKET']] },
    { id: 'you', label: 'YOU', subs: [['balances', 'BALANCES'], ['send', 'SEND'], ['history', 'HISTORY']] },
    { id: 'guild', label: 'GUILD', subs: [['rivalry', 'RIVALRY'], ['members', 'MEMBERS'], ['rights', 'RIGHTS'], ['bank', 'BANK'], ['depot', 'DEPOT'], ['run', 'RUN'], ['join', 'JOIN']] },
    { id: 'cluster', label: 'WORK', subs: [['proofs', 'PROOFS'], ['gpu', 'GPU'], ['running', 'RUNNING'], ['cluster', 'CLUSTER']] },
    { id: 'lab', label: 'INTEL', subs: [['stats', 'STATS'], ['history', 'HISTORY']] },
    { id: 'sim', label: 'SIM', subs: [['challenges', 'CHALLENGES'], ['record', 'RECORD']] },
    { id: 'metrics', label: 'METRICS', subs: [['funnel', 'FUNNEL'], ['fix', 'FIX NEXT'], ['first', 'FIRST HOUR'], ['playing', 'PLAYING'], ['staying', 'STAYING'], ['quiet', 'QUIET'], ['trends', 'TRENDS'], ['data', 'DATA']] },
    { id: 'settings', label: 'SYSTEM', subs: [['health', 'HEALTH'], ['signed', 'SIGNED'], ['devices', 'DEVICES'], ['settings', 'SETTINGS'], ['signals', 'SIGNALS']] },
  ];
  const MESSAGES = [['inbox', 'INBOX'], ['people', 'PEOPLE'], ['search', 'SEARCH'], ['identity', 'IDENTITY']];

  const said = v => (typeof v === 'string' && v.trim() ? v.trim() : '');
  const title = label => (label === 'GPU' ? label : label[0] + label.slice(1).toLowerCase());
  /* What an area holds is said from the screens it really has, never from a description that can go stale. */
  const holds = room => (room.subs || []).map(x => title(x[1])).join(', ');
  /* Messages ▸ Identity ▸ HIDE NAMES, read where both windows can. */
  const hideNames = () => { try { return localStorage.getItem('structs.console.hide-names') === '1'; } catch (e) { return false; } };
  const isId = (v, kind) => new RegExp('^' + (kind == null ? '\\d{1,2}' : kind) + '-\\d{1,9}$').test(String(v || ''));

  /* Where a needs-you row is fixed. One table for the panel (needs.js) and the menu. */
  const NEED = {
    raid_on_us: 'war/fights', response: 'war/fights', unguarded: 'armada/orders/defend', raid_advise: 'war/fights',
    agent: 'settings/settings/agents', join: 'guild/members', dark: 'energy/stations', rally: 'guild/rivalry', war_plan: 'guild/rivalry',
    invite: 'guild/join',
  };
  const NEED_ROOM = { military: 'armada', industry: 'energy', galaxy: 'guild', system: 'settings', now: 'command' };
  /* E: where the needs a loss or a deadline raises are answered, where no ticket opens in place (the window over the game). */
  function needRouteE(row, args) {
    switch (row.kind) {
      case 'rent_ending': return isId(args.agreement_id, 11) ? 'energy/market/@' + args.agreement_id : 'energy/market/rented';
      case 'over_power': return 'energy/capacity/infuse';
      case 'went_off': case 'cmd_ship_down': case 'structs_lost': case 'drained': return isId(args.planet_id, 2) ? (row.kind === 'structs_lost' || (row.kind === 'cmd_ship_down' && args.struct_id == null) ? 'map/' : 'lab/dossier/') + args.planet_id : 'armada';
      case 'reactor_jailed': return isId(args.reactor_id, 3) ? 'energy/network/@' + args.reactor_id + '/move' : 'energy/network';
      case 'chain_invite': return isId(args.guild_id, 0) ? 'guild/join/' + args.guild_id : 'guild/join';
      case 'power_ask': return isId(args.substation_id, 4) ? 'energy/capacity/give/' + args.substation_id + (isId(args.player_id, 1) ? '?for=' + args.player_id : '') : 'energy/capacity/give';
      default: return null;
    }
  }
  function needRoute(row) {
    const plan = (row && row.plan) || {}, args = plan.args || {};
    if (said(row && row.route)) return row.route.replace(/^#/, '');
    const e = needRouteE(row, args); if (e) return e;   /* E */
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
        return 'energy/capacity/give/' + args.substation_id + '?' + (need > 0 ? 'need=' + need + '&' : '') + 'for=' + dark[0].id;
      }
      if (dark.length === 1 && !sized) return dark[0].ours ? 'armada/roster/' + dark[0].id : 'guild/members/@' + dark[0].id + '/guild';
      if (dark.length > 1 && !sized && dark.some(d => !d.ours) && isId(args.substation_id, 4)) return 'guild/members/station/' + args.substation_id;
      if (isId(args.substation_id, 4)) return 'energy/stations/' + args.substation_id;
    }
    return NEED[row.kind] || NEED_ROOM[row.room] || 'armada';
  }
  /* One order everywhere: the raid on you, then what is urgent, then the rest as the app sent them. */
  const FIRST = { raid_on_us: 0, response: 1, cmd_ship_down: 2, rally: 2, reactor_jailed: 2 };
  const needOrder = list => list.map((r, i) => [r, FIRST[r.kind] === undefined ? 3 : FIRST[r.kind], i]).sort((a, b) => a[1] - b[1] || a[2] - b[2]).map(x => x[0]);
  const needRows = d => needOrder((Array.isArray(d) ? d : (d && (d.rows || d.items || d.needs)) || []).filter(r => r && typeof r === 'object'));

  /* What an id names, and what can be done with it. Each verb is a route. */
  const KIND = {
    0: ['Guild', id => [['Members', 'guild/members/' + id], ['Depot', 'guild/depot/' + id]]],
    1: ['Player', id => [['Message', 'comms/dm/' + id, 'talk'], ['Send', 'you/send/to/' + id], ['Awards', 'lab/dossier/' + id + '/awards'], ['Hulls', 'lab/dossier/' + id + '/hulls'], ['Versus', 'lab/dossier/' + id + '/versus']]],
    2: ['Planet', id => [['Watch on the map', 'map/' + id], ['Messages', 'comms/object/' + id, 'talk'], ['Raid history', 'lab/history/raid/' + id]]],
    3: ['Reactor', () => []],
    4: ['Substation', id => [['Open in Energy', 'energy/stations/' + id]]],
    5: ['Struct', id => [['Power on or off', 'lab/dossier/' + id]]],
    6: ['Allocation', () => []],
    9: ['Fleet', id => [['Watch on the map', 'map/' + id], ['Messages', 'comms/object/' + id, 'talk']]],
    10: ['Provider', id => [['Open the offer', 'energy/market/@' + id]]],
    12: ['Depot', id => [['Open the depot', 'guild/depot/0-' + id.slice(3)]]],
    11: ['Agreement', id => [['Open the agreement', 'energy/market/@' + id]]],
  };
  /* An object's page. The address is the one the app accepts from every window (lab/dossier/<id>); the Console
     opens it in place over the room in front (shell.js rewrites it to #<room screen>/@<id>). */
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
  /* ── E: verbs ─────────────────────────────────────────────────────────────────────────────────────────────────
     The verb index: every act a player signs, the plain words that find it, and the page or ticket that signs it.
     Each opens the screen where the act is previewed and signed (its ticket); the menu itself signs nothing.
     `keys` are the other words a player types for it; words match from the START of a word, so END never finds
     SEND, WITHDRAW never finds RECALL and POWER never finds a struct's name. `needs: true` opens the needs-you panel
     where the host has one (HOLD ALL ORDERS lives there). `area` leaves a verb out when that area is absent.
     `planet: 'map'` opens the map of your planet once it is read, `planet: 'page'` your planet's one page (where its
     structs' acts sign). `sub` lists, under the verb, the things it would act on (read only when the verb is typed). */
  const VERBS = [
    { name: 'Stand down', desc: 'Armada ▸ Orders · what stops, before it stops', route: 'armada/orders/standdown', keys: 'stop halt cease all orders' },
    { name: 'Hold all Orders', desc: 'Needs you ▸ Hold all Orders', route: 'armada/orders', needs: true, hold: true, keys: 'hold pause stop freeze' },
    /* Military */
    { name: 'Guard', desc: 'Armada ▸ Settings ▸ Defend ▸ Who guards whom', route: 'armada/orders/guards', keys: 'defend defence defense protect planet fleet guards' },
    { name: 'Stop guarding', desc: 'Your planet\'s map ▸ a struct ▸ Stop guarding', route: 'armada/field', planet: 'map', keys: 'unguard stop guarding defense clear' },
    { name: 'Raid targets', desc: 'War ▸ Targets', route: 'war/targets', keys: 'targets picks' },
    { name: 'Protect a player', desc: 'Their page · never raided', route: 'war/targets', keys: 'protect never safe list spare' },
    { name: 'Raid', desc: 'War ▸ Targets', route: 'war/targets', keys: 'attack siege strike target seize ore finish complete' },
    { name: 'Fire', desc: 'Your planet\'s map ▸ a struct ▸ Fire', route: 'armada/field', planet: 'map', keys: 'shoot attack weapon', own: true },
    { name: 'Build', desc: 'Your planet\'s map ▸ an empty slot ▸ Build', route: 'armada/field', planet: 'map', keys: 'construct new struct', own: true },
    { name: 'Cancel a build', desc: 'Your planet ▸ a struct ▸ Cancel build', route: 'lab/dossier', planet: 'page', keys: 'cancel build stop building', own: true },
    { name: 'Finish a build', desc: 'Work ▸ Running', route: 'cluster/running', keys: 'finish build complete proof', own: true },
    { name: 'Mine', desc: 'Work ▸ Proofs', route: 'cluster/proofs', keys: 'mining ore harvest proof', own: true },
    { name: 'Refine', desc: 'Work ▸ Proofs', route: 'cluster/proofs', keys: 'refining harvest proof', own: true },
    { name: 'Power on a struct', desc: 'Your planet ▸ a struct ▸ Power on', route: 'lab/dossier', planet: 'page', keys: 'activate online switch on', own: true },
    { name: 'Power off a struct', desc: 'Your planet ▸ a struct ▸ Power off', route: 'lab/dossier', planet: 'page', keys: 'deactivate offline switch off', own: true },
    { name: 'Power off several', desc: 'Your planet ▸ Power off several · up to 65', route: 'lab/dossier', planet: 'page', keys: 'deactivate shed batch many all down', own: true },
    { name: 'Scrap a struct', desc: 'Your planet ▸ a struct ▸ Scrap', route: 'lab/dossier', planet: 'page', keys: 'scrap trash destroy struct', own: true },
    { name: 'Fuel a generator', desc: 'Your planet ▸ a generator ▸ Fuel', route: 'lab/dossier', planet: 'page', keys: 'fuel generator burn alpha', own: true },
    { name: 'Rename your planet', desc: 'Your planet ▸ Rename', route: 'lab/dossier', planet: 'page', keys: 'rename name planet', own: true },
    /* Acts that live on a row of a screen: the screen that holds the row (the map of your planet where it is known). */
    { name: 'Recall a fleet', desc: 'Armada ▸ Field ▸ a replicant', route: 'armada/field', keys: 'recall return home call off retreat', own: true },
    { name: 'Explore', desc: 'Armada ▸ Field ▸ a replicant', route: 'armada/field', keys: 'explore new planet depart leave', own: true },
    { name: 'Move the fleet', desc: 'Map ▸ Move fleet', route: 'armada/field', planet: 'map', keys: 'move fleet travel go destination', own: true },
    { name: 'Move a struct', desc: 'Your planet\'s map ▸ a struct ▸ Move', route: 'armada/field', planet: 'map', keys: 'move struct ambit deploy reposition', own: true },
    { name: 'Stealth', desc: 'Your planet\'s map ▸ a struct ▸ Stealth', route: 'armada/field', planet: 'map', keys: 'cloak hide uncloak stealth off', own: true },
    { name: 'Sweep', desc: 'You ▸ Balances ▸ Sweep', route: 'you/balances/sweep', area: 'you', keys: 'collect gather alpha replicants' },
    { name: 'Replicate', desc: 'Armada ▸ Behaviours ▸ Make more', route: 'armada/behaviours/more', keys: 'replicant new create grow' },
    { name: 'Contribute', desc: 'Work ▸ Cluster', route: 'cluster/cluster', keys: 'cluster in sync hash share work' },
    /* Power */
    { name: 'Infuse', desc: 'Energy ▸ Capacity ▸ Infuse', route: 'energy/capacity/infuse', keys: 'infuse reactor stake fuel alpha' },
    { name: 'Defuse', desc: 'Energy ▸ Network ▸ a reactor ▸ Defuse', route: 'energy/network', keys: 'defuse unstake reactor infusion back', own: true },
    { name: 'Cancel a defusion', desc: 'Energy ▸ Network ▸ a reactor', route: 'energy/network', keys: 'cancel defusion defuse end reactor', own: true },
    { name: 'Move an infusion', desc: 'Energy ▸ Network ▸ a reactor ▸ Move', route: 'energy/network', keys: 'move infusion migrate reactor', own: true },
    { name: 'Restart a reactor', desc: 'Energy ▸ Network ▸ a reactor', route: 'energy/network', keys: 'restart reactor jailed', own: true },
    { name: 'Power of each player', desc: 'Energy ▸ Network ▸ Each player', route: 'energy/network/players', keys: 'margins spare power player supply load draw thin dark' },
    { name: 'Add power', desc: 'Energy ▸ Capacity ▸ Give to a station', route: 'energy/capacity/give', keys: 'add power allocate give feed', sub: 'dark' },
    { name: 'End a rental', desc: 'Energy ▸ Market ▸ You rent', route: 'energy/market/rented', keys: 'end rental cancel rent close agreement', own: true, sub: 'rentals' },
    { name: 'Renew a rental', desc: 'Energy ▸ Market ▸ You rent', route: 'energy/market/rented', keys: 'renew extend rental agreement', own: true, sub: 'rentals' },
    { name: 'Rent more or less', desc: 'Energy ▸ Market ▸ You rent ▸ Set power', route: 'energy/market/rented', keys: 'rent more less power increase decrease rental', own: true, sub: 'rentals' },
    { name: 'Set an allocation\'s power', desc: 'Energy ▸ Network ▸ an allocation', route: 'energy/network', keys: 'set power resize change allocation', own: true },
    { name: 'Connect an allocation', desc: 'Energy ▸ Network ▸ an allocation ▸ Move', route: 'energy/network', keys: 'connect feed station allocation move', own: true },
    { name: 'Disconnect an allocation', desc: 'Energy ▸ Network ▸ an allocation', route: 'energy/network', keys: 'disconnect allocation', own: true },
    { name: 'Hand over an allocation', desc: 'Energy ▸ Network ▸ an allocation', route: 'energy/network', keys: 'hand over transfer give allocation', own: true },
    { name: 'End an allocation', desc: 'Energy ▸ Network ▸ an allocation ▸ Stop', route: 'energy/network', keys: 'end stop revoke delete remove allocation', own: true },
    { name: 'Build a station', desc: 'Energy ▸ Stations ▸ Build', route: 'energy/stations/build', keys: 'new station create build substation' },
    { name: 'Close a station', desc: 'Energy ▸ Stations ▸ a station ▸ Close', route: 'energy/stations', keys: 'close end delete remove station substation', own: true },
    { name: 'Rename a station', desc: 'Energy ▸ Stations ▸ a station', route: 'energy/stations', keys: 'rename name station picture', own: true },
    { name: 'Station cap', desc: 'Energy ▸ Stations ▸ a station ▸ Most each', route: 'energy/stations', keys: 'cap limit connection connections station', own: true },
    { name: 'Connect a player', desc: 'Energy ▸ Stations ▸ a station ▸ Players', route: 'energy/stations', keys: 'connect player join station', own: true },
    { name: 'Disconnect a player', desc: 'Energy ▸ Stations ▸ a station ▸ Players', route: 'energy/stations', keys: 'disconnect player leave station', own: true },
    { name: 'Move players', desc: 'Energy ▸ Stations ▸ a station ▸ Players', route: 'energy/stations', keys: 'move players migrate station', own: true },
    /* Market */
    { name: 'Rent power', desc: 'Energy ▸ Market', route: 'energy/market', keys: 'rent buy capacity offer' },
    { name: 'Sell power', desc: 'Energy ▸ Market ▸ New offer', route: 'energy/market/new', keys: 'sell offer provider spare' },
    { name: 'End an offer', desc: 'Energy ▸ Market ▸ You sell', route: 'energy/market/yours', keys: 'end close withdraw delete offer', own: true },
    { name: 'Offer terms', desc: 'Energy ▸ Market ▸ You sell', route: 'energy/market/yours', keys: 'offer terms size sizes minimum maximum term duration', own: true },
    { name: 'Who may rent', desc: 'Energy ▸ Market ▸ You sell', route: 'energy/market/yours', keys: 'who may rent guild only access offer open closed', own: true },
    { name: 'Collect earnings', desc: 'Energy ▸ Market ▸ You sell ▸ Collect', route: 'energy/market/yours', keys: 'collect earnings withdraw balance', own: true },
    /* Holdings */
    { name: 'Send', desc: 'You ▸ Send', route: 'you/send', area: 'you', keys: 'pay give alpha token' },
    { name: 'Balances', desc: 'You ▸ Balances', route: 'you/balances', area: 'you', keys: 'alpha ore tokens balance vault what i hold' },
    { name: 'Send from the treasury', desc: 'Guild ▸ Bank ▸ Send', route: 'guild/bank/send', keys: 'pay from treasury vault guild send' },
    { name: 'Buy guild tokens', desc: 'Guild ▸ Bank ▸ Buy', route: 'guild/bank/buy', keys: 'mint buy tokens token bank' },
    { name: 'Redeem guild tokens', desc: 'Guild ▸ Bank ▸ Redeem', route: 'guild/bank', keys: 'redeem sell tokens cash out' },
    { name: 'Convert tokens', desc: 'Guild ▸ Bank', route: 'guild/bank', keys: 'convert tokens token' },
    { name: 'Seize tokens', desc: 'Guild ▸ Bank ▸ Seize', route: 'guild/bank', keys: 'seize confiscate burn', own: true },
    /* Guild */
    { name: 'Buy a ship', desc: 'Guild ▸ Depot', route: 'guild/depot', keys: 'buy ship depot fleet starfighter tank' },
    { name: 'Sell a ship', desc: 'Guild ▸ Depot', route: 'guild/depot', keys: 'sell ship depot stock', own: true },
    { name: 'Rally the guild', desc: 'Guild ▸ Rivalry', route: 'guild/rivalry', keys: 'rally call help defend' },
    { name: 'War plan', desc: 'Guild ▸ Rivalry ▸ War plan', route: 'guild/command/plan', keys: 'war plan adopt', own: true },
    { name: 'Found a guild', desc: 'Guild ▸ Run ▸ Found', route: 'guild/run/found', keys: 'found create new guild' },
    { name: 'Rename the guild', desc: 'Guild ▸ Run ▸ Identity', route: 'guild/run/mine/identity', keys: 'rename name guild emblem logo picture server endpoint' },
    { name: 'Change the owner', desc: 'Guild ▸ Run ▸ Owner', route: 'guild/run/mine/owner', keys: 'owner hand over guild change' },
    { name: 'Primary reactor', desc: 'Guild ▸ Run ▸ Money', route: 'guild/run/mine/money', keys: 'primary reactor guild' },
    { name: 'Price a rank', desc: 'Guild ▸ Run ▸ Money ▸ Rank price', route: 'guild/run/mine/money', keys: 'price rank sale sell rank', own: true },
    { name: 'Token fees', desc: 'Guild ▸ Run ▸ Money ▸ Fees', route: 'guild/run/mine/money', keys: 'token fee fees bank', own: true },
    { name: 'Entry station', desc: 'Guild ▸ Run ▸ Joining', route: 'guild/run/mine/joining', keys: 'entry station substation' },
    { name: 'Entry rank', desc: 'Guild ▸ Run ▸ Joining', route: 'guild/run/mine/joining', keys: 'entry rank', own: true },
    { name: 'Infusion to join', desc: 'Guild ▸ Run ▸ Joining', route: 'guild/run/mine/joining', keys: 'join minimum infusion invites skip requests skip policy', own: true },
    { name: 'Set a rank', desc: 'Guild ▸ Members ▸ a member', route: 'guild/members', keys: 'rank promote demote', own: true },
    { name: 'Rights', desc: 'Guild ▸ Rights', route: 'guild/rights', keys: 'access rights permission permissions set grant let take back rank rights' },
    /* Joining */
    { name: 'Invite a player', desc: 'Guild ▸ Members ▸ Invite', route: 'guild/members/invite', keys: 'invite recruit' },
    { name: 'Withdraw an invitation', desc: 'Guild ▸ Members ▸ Invite', route: 'guild/members/invite', keys: 'withdraw invite revoke invitation', own: true },
    { name: 'Approve who asks', desc: 'Guild ▸ Members ▸ Admit', route: 'guild/members/admit', keys: 'approve admit requests let in' },
    { name: 'Turn away who asks', desc: 'Guild ▸ Members ▸ Admit', route: 'guild/members/admit', keys: 'deny turn away reject requests', own: true },
    { name: 'Remove a member', desc: 'Guild ▸ Members ▸ a member', route: 'guild/members', keys: 'remove member kick', own: true },
    { name: 'Accept an invitation', desc: 'Guild ▸ Join', route: 'guild/join', keys: 'accept join invitation invited', own: true, sub: 'invites' },
    { name: 'Decline an invitation', desc: 'Guild ▸ Join', route: 'guild/join', keys: 'decline refuse invite invitation', own: true, sub: 'invites' },
    { name: 'Withdraw a request', desc: 'Guild ▸ Join', route: 'guild/join', keys: 'withdraw request', own: true },
    { name: 'Ask to join a guild', desc: 'Guild ▸ Join ▸ a guild', route: 'guild/join', keys: 'ask join request', own: true },
    { name: 'Join a guild', desc: 'Guild ▸ Join ▸ a guild', route: 'guild/join', keys: 'join', own: true },
    { name: 'Buy in', desc: 'Guild ▸ Join ▸ a guild selling a rank', route: 'guild/join', keys: 'buy in join rank', own: true },
    { name: 'Buy a rank', desc: 'Guild ▸ Bank', route: 'guild/bank', keys: 'buy rank', own: true },
    { name: 'Join by code', desc: 'Guild ▸ Join ▸ Code', route: 'guild/join/code', keys: 'join by code sign up proxy' },
    /* You */
    { name: 'Rename yourself', desc: 'Your page ▸ Identity', route: 'lab/dossier', keys: 'rename name portrait picture avatar appearance layers identity', own: true },
    { name: 'Devices', desc: 'System', route: 'settings/devices', keys: 'device devices account accounts address wallet register link revoke remove primary main rights' },
    /* Elsewhere */
    { name: 'What changed in the last hour', desc: 'Intel ▸ History', route: 'lab/history/hour', keys: 'changed recent hour news happened since' },
    { name: 'Update the app', desc: 'System ▸ Health', route: 'settings/health', keys: 'update version upgrade release new install restart' },
    { name: 'Alerts', desc: 'System ▸ Settings', route: 'settings/settings/alerts', keys: 'alert alerts notification notifications notify tell desktop feed told' },
    { name: 'Sound', desc: 'System ▸ Settings', route: 'settings/settings/sound', keys: 'sound volume mute cue audio quiet' },
    { name: 'Charts', desc: 'System ▸ Signals', route: 'settings/signals/charts', keys: 'chart charts graph plot measure trend' },
    { name: 'Text size', desc: 'System ▸ Settings', route: 'settings/settings/screen', keys: 'font larger smaller bigger projector zoom' },
    /* Your own dossier's views. (With no id the old addresses are the ones that name a view: each opens the page.) */
    { name: 'Awards', desc: 'Your page ▸ Awards', route: 'lab/record', keys: 'record awards medals ribbons service', own: true },
    { name: 'Hull tally', desc: 'Your page ▸ Hulls', route: 'lab/record/hulls', keys: 'tally hulls kills', own: true },
    { name: 'Versus', desc: 'Your page ▸ Versus', route: 'lab/record/versus', keys: 'versus compare', own: true },
    { name: 'Your page', desc: 'Your player', route: 'lab/dossier', keys: 'me my page profile dossier record identity name portrait', own: true },
  ];
  /* Every word typed begins a word of `text` (its name and keys): "end rent" finds END A RENTAL, never SEND. */
  const starts = (text, n) => { const words = String(text || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean); return n.split(/\s+/).filter(Boolean).every(part => words.some(w => w.startsWith(part))); };
  /* Where a verb goes: the map or the page of your planet once it is read. */
  const verbRoute = (v, data) => (v.planet === 'map' && isId(data.planet, 2) ? 'map/' + data.planet : v.planet === 'page' && isId(data.planet, 2) ? 'lab/dossier/' + data.planet : v.route);
  /* The things a verb would act on, from what this window has read (a part not read yet is asked for once). */
  function verbSubs(v, data) {
    const E = data.E || {};
    if (v.sub && v.sub !== 'dark' && typeof data.eRead === 'function') data.eRead(v.sub);
    const list = Array.isArray(E[v.sub]) ? E[v.sub] : [];
    if (v.sub === 'dark') return needRows(data.needs).filter(r => r.kind === 'dark').slice(0, 3).map(r => ({ name: K.places.words(said(r.title)) || 'A station', desc: K.places.words(said(r.reason)), route: needRoute(r) }));
    if (v.sub === 'rentals') return list.slice(0, 3).map(a => ({ name: [a.id, said(a.counterparty_name) || said(a.counterparty), a.capacity != null ? K.watts(Number(a.capacity)).textContent : ''].filter(Boolean).join(' · '), desc: a.blocks_remaining != null ? Math.round(Number(a.blocks_remaining)).toLocaleString('en-US') + ' blocks left' : '', route: 'energy/market/@' + a.id }));
    if (v.sub === 'invites') return list.slice(0, 3).map(i => ({ name: (said(i.guild_name) || i.guild_id) + (said(i.from_name) || said(i.proposer) ? ' · from ' + (said(i.from_name) || said(i.proposer)) : ''), desc: i.guild_id, route: 'guild/join/' + i.guild_id }));
    return [];
  }
  /* The ACTS rows for what was typed: each verb whose words begin with what was typed, then the things it acts on. */
  function verbRows(n, data, env, has, out) {
    /* A verb NAMED by what was typed leads; then one whose name holds a word that begins it; then one found by its other words. */
    const rank = v => (v.name.toLowerCase().startsWith(n) ? 0 : starts(v.name, n) ? 1 : 2);
    const found = VERBS.filter(v => !(v.area && !has(v.area)) && starts(v.name + ' ' + v.keys, n)).map((v, i) => [rank(v), i, v]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(x => x[2]);
    const rows = [];
    for (const v of found) {
      const route = verbRoute(v, data);
      /* The screen itself is already a row (OPEN …): the verb adds nothing. */
      if (!v.own && out.some(r => r.group !== 'ACTS' && r.route === route && !(v.needs && env.needs))) continue;
      /* #94: Hold all Orders is the board's destructive act: red, with its plan (how many it stops), as the HOLD ALL button says. */
      const plan = v.hold ? { tone: 'accent-destructive', desc: (typeof data.stops === 'number' ? 'Stops ' + data.stops + ' · ' : '') + 'Needs you ▸ Hold all', stops: data.stops } : null;
      rows.push(Object.assign({ group: 'ACTS', name: v.name, desc: v.desc, route }, plan, v.needs && env.needs ? { act: 'needs', hold: !!v.hold } : null));
      for (const s of verbSubs(v, data)) rows.push({ group: 'ACTS', name: s.name, desc: s.desc, route: s.route, indent: true });
    }
    return rows;
  }
  /* The parts a verb's rows need, read once per menu while it is open (Console and over the game alike). */
  function verbRead(part, data, paint) {
    data.E = data.E || {}; data.Eat = data.Eat || {};
    /* Read once a minute at most: the window over the game keeps its menu between showings. */
    if (data.E[part] !== undefined && Date.now() - (data.Eat[part] || 0) < 60000) return;
    data.E[part] = data.E[part] || null; data.Eat[part] = Date.now();
    const soft = p => Promise.resolve().then(p).catch(() => []);
    const me = () => (S.accountContext ? S.accountContext().then(a => (a && isId(a.player_id, 1) ? a.player_id : null)) : Promise.resolve(null));
    let read = null;
    if (part === 'rentals' && S.energyAgreements) read = () => me().then(pid => (pid ? S.energyAgreements(pid) : null)).then(r => ((r && r.bought) || []).filter(a => a && a.active && isId(a.id, 11)));
    if (part === 'invites' && S.guildInbox) read = () => S.guildInbox().then(r => ((r && r.invites) || []).filter(i => i && isId(i.guild_id, 0)));
    if (!read) { data.E[part] = []; return; }
    soft(read).then(list => { data.E[part] = Array.isArray(list) ? list : []; if (paint) paint(); });
  }
  /* ── end E: verbs ── */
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
    /* The raid is its ticket over the planet's page (the ONE raid ticket), opened in place. */
    if (f && f.open && !f.allied) out.push(['Raid ' + name, moveRoute(planet), '', 'Open' + (f.ore != null ? ' · ' + Math.round(f.ore).toLocaleString('en-US') + ' ore' : '')]);
    /* The planet's page first (a map cannot be read by ear), then the map. The quiet words say the planet by name; its id is not a description. */
    const quiet = real ? '' : K.places.by(planet) || '';
    out.push(['Open ' + name, 'lab/dossier/' + planet, '', quiet || 'Planet']);
    out.push(['Watch ' + name + ' on the map', 'map/' + planet, '', quiet]);
    return out;
  }

  /* #93: a row that names an object is coloured by side: you and yours teal (primary), rivals red (destructive), anyone
     else body text. data.side = {me, guild, mine: Set (your roster), yours: Set (your guilds), rivals: Set (players you
     hold a grudge on), rivalGuilds: Set}; absent while it is read (then no one is yours or a rival yet: body text). */
  function sideTone(id, guild, data) {
    const s = data.side, kind = String(id || '').split('-')[0];
    if (kind === '2') {
      if (id === data.planet) return 'accent-primary';
      const p = (data.planets || []).find(x => x && x.planet_id === id), owner = p && said(p.owner);
      return isId(owner, 1) ? sideTone(owner, said(p.owner_guild_id) || null, data) : 'text-body';
    }
    if (kind !== '1' && kind !== '0') return null;
    if (!s) return 'text-body';
    if (kind === '0') return guild === s.guild || s.yours.has(id) || id === s.guild ? 'accent-primary' : s.rivalGuilds.has(id) ? 'accent-destructive' : 'text-body';
    const g = guild || said(((data.people || []).find(p => p && (said(p.player_id) || said(p.id)) === id) || {}).guild_id);
    if (id === s.me || s.mine.has(id) || (g && (g === s.guild || s.yours.has(g)))) return 'accent-primary';
    return s.rivals.has(id) || (g && s.rivalGuilds.has(g)) ? 'accent-destructive' : 'text-body';
  }
  const OBJECT_ROUTE = /^(?:lab\/dossier\/|@)(\d{1,2}-\d{1,9})(?:\/|$)/;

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
      for (const p of recents()) if (has(p.route.split('/')[0]) || ['comms', 'map', 'lab'].includes(p.route.split('/')[0]) || p.route[0] === '@') push('RECENT', p.name, p.desc, p.route, { via: p.via });
    }

    for (const room of rooms) {
      const name = 'Open ' + title(room.label), subs = room.subs || [];
      if (!n || hit(name)) push('OPEN', name, holds(room), room.id);
      /* E: a tab by the start of its words ("end" never finds Assets ▸ Send). */
      if (n) for (const [sid, label] of subs) if (starts(label, n) || starts(name + ' ' + label, n)) push('OPEN', name + ' ▸ ' + title(label), '', room.id + '/' + sid);
    }

    /* Verbs: found by the words a player would use for them, each from the start of a word (E: verbs). */
    if (n) {
      out.push(...verbRows(n, data, env, has, out));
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
      /* (typed by its name, the planet search lists it as itself: one row) */
      if (isId(data.planet, 2) && n && (hit('planet') || hit('dossier'))) push('PLANETS', pn(data.planet) === data.planet ? 'Your planet' : pn(data.planet), 'Your planet · its page', dossier(data.planet), { key: 'Open' });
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
      const head = [{ group: 'OBJECTS', name: named, desc: whose, route: dossier(typed), key: 'Open', player: kind === 'Player' ? typed : undefined }];
      /* A planet that is not yours: the move ticket on its dossier. */
      const list = verbs(typed).concat(kind === 'Player' ? placeVerbs(typed, data.facts, null, data.planet) : kind === 'Planet' && typed !== data.planet ? [['Move fleet here', moveRoute(typed)]] : []);
      list.filter(v => has(v[1].split('/')[0]) || ['comms', 'map', 'lab'].includes(v[1].split('/')[0]) || v[1][0] === '@').forEach(([name, route, via, desc], i) => head.push({ group: 'OBJECTS', name, desc: desc || (kind === 'Player' ? viewWords(typed, name) : ''), route, via: via === 'talk' ? via : undefined, indent: true, key: '⌥' + (i + 1) }));
      out.unshift(...head);
    }

    /* Guilds this app knows, by name or tag. */
    if (n.length >= 2 && !id) {
      for (const g of (data.guilds || []).filter(g => g && isId(g.guild_id, 0) && (said(g.name).toLowerCase().includes(n) || said(g.guild_tag).toLowerCase() === n)).slice(0, 3)) {
        push('GUILDS', g.name + ' ' + g.guild_id, ['Guild', said(g.guild_tag)].filter(Boolean).join(' · '), dossier(g.guild_id), { key: 'Open', guild: g.guild_id });
      }
    }
    /* Planets found by their name (mcp_planet_names): the planet, whose it is, and the way to its map. */
    if (n.length >= 2 && !id) {
      (data.planets || []).filter(p => p && isId(p.planet_id, 2) && said(p.planet_name)).slice(0, 4).forEach((p, i) => {
        const owner = hideNames() ? '' : said(p.owner_name) || said(p.owner);
        push('PLANETS', p.planet_name, ['Planet', owner, p.planet_id].filter(Boolean).join(' · '), dossier(p.planet_id), { key: 'Open' });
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
      push('PEOPLE', hideNames() ? pid : (said(p.username) || said(p.name) || pid) + ' ' + pid, ['Player', said(p.guild_name) || said(known && known.name) || said(p.tag) || said(known && known.guild_tag) || gid].filter(Boolean).join(' · '), dossier(pid), { key: 'Open', player: pid, guild: gid || undefined });
      if (i) return;
      /* The first person, with what can be done: message, send, the three views, then their planet (the raid when it is open to one). */
      KIND[1][1](pid).concat(placeVerbs(pid, data.facts, p, data.planet)).filter(v => has(v[1].split('/')[0]) || ['comms', 'map', 'lab'].includes(v[1].split('/')[0]) || v[1][0] === '@')
        .forEach(([name, route, via, desc], j) => push('PEOPLE', name, desc || viewWords(pid, name), route, { via: via === 'talk' ? via : undefined, indent: true, key: '⌥' + (j + 1) }));
    });
    /* "awards meridian" · "tally 1-61" · "versus 1-61": that player's dossier, in that view, first in the list. */
    const ask = recordAsk(typed);
    if (ask) {
      const who = isId(ask.rest, 1) ? [{ player_id: ask.rest }] : people.filter(p => isId(said(p.player_id) || said(p.id), 1)).slice(0, 3);
      out.unshift(...who.map(p => {
        const pid = said(p.player_id) || said(p.id), name = hideNames() ? '' : said(p.username) || said(p.name);
        return { group: 'PAGES', name: ask.label + ' · ' + (name ? name + ' ' : '') + pid, desc: said(p.guild_name) || 'Their page', route: dossier(pid) + '/' + ask.view, player: pid };
      }));
    }
    /* "move korrin" · "move fleet 2-8840": that planet's dossier with the move ticket open, first in the list. */
    const mv = moveAsk(typed);
    if (mv) {
      const where = isId(mv.rest, 2) ? [{ planet_id: mv.rest }] : (data.planets || []).filter(p => p && isId(p.planet_id, 2) && said(p.planet_name)).slice(0, 3);
      out.unshift(...where.filter(p => p.planet_id !== data.planet).map(p => {
        const owner = hideNames() ? '' : said(p.owner_name);
        return { group: 'PAGES', name: 'Move fleet here · ' + K.placeText(p.planet_id, p.planet_name, true), desc: ['Planet', owner].filter(Boolean).join(' · '), route: moveRoute(p.planet_id) };
      }));
    }
    /* An act NAMED by what was typed ("hold" → Hold all Orders) is what was asked for: the acts go above the screens
       that merely hold the letters ("Open Assets ▸ Holdings"). What was asked for by id or by a record word stays first. */
    /* #93: an object's row (a player, a guild, a planet) is coloured by side; an indented act under it keeps its own. */
    for (const r of out) {
      if (r.tone || r.indent) continue;
      const m = OBJECT_ROUTE.exec(r.route || ''), id = r.player || (m && m[1]) || (r.group === 'GUILDS' && r.guild) || null;
      const t = id ? sideTone(id, r.guild || null, data) : null;
      if (t) { r.tone = t; r.side = t === 'accent-primary' ? 'yours' : t === 'accent-destructive' ? 'rival' : 'neutral'; }
    }
    if (n && out.some(r => r.group === 'ACTS' && r.name.toLowerCase().startsWith(n))) {
      const lead = new Set(['OBJECTS', 'PAGES']), w = r => (lead.has(r.group) ? 0 : r.group === 'ACTS' ? 1 : 2);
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
    /* E: a verb's things are read when the verb is typed. */
    data.eRead = part => verbRead(part, data, () => { if (live()) paint(); });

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
      const at = shown[sel], enter = at && at.hold ? '↵ HOLD ALL' + (typeof at.stops === 'number' ? ' · STOPS ' + at.stops : '') : '↵ OPEN';
      keys.replaceChildren(K.L(enter, at && at.hold ? 'destructive' : 'hint'), K.L('⌥P ' + (shown[sel] && canPin(shown[sel]) && isPinned(shown[sel]) ? 'UNPIN' : 'PIN'), shown[sel] && canPin(shown[sel]) ? 'accent' : 'hint'), K.sp(), K.L('ESC CLOSE', 'hint'));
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
      /* C3: Send to a player opens the send ticket over the room shown (comms-acts.js); the route stands where there is none. */
      const to = /^you\/send\/to\/(1-\d{1,9})$/.exec(r.route || ''); if (to && typeof window.ConsoleSendTicket === 'function') return window.ConsoleSendTicket(to[1], String((shown.slice(0, i).reverse().find(x => !x.indent && x.route === 'lab/dossier/' + to[1]) || {}).name || '').replace(/\s*1-\d+$/, '') || null);
      if (r.route && env.go) env.go(r.route);
    }
    const part = (read, put) => Promise.resolve().then(read).then(v => { if (live()) { put(v); paint(); } }).catch(() => { /* a part that cannot be read is left out */ });
    function read() {
      part(() => S.needsYou(), v => { data.needs = v; });
      if (S.unread) part(() => S.unread(), v => { data.unread = Number(v && v.count) || 0; });
      if (S.rosterNow) part(() => S.rosterNow(), v => { const me = ((v && v.rows) || []).find(r => r && r.role === 'primary'); data.planet = me && isId(me.planet_id, 2) ? me.planet_id : null; });
      /* #93: whose side each name is on: you, your roster and your guilds; the players and guilds you hold as rivals.
         Read in the Console only: the window over the game may not read the account (require_trusted), and asks only
         what opening a screen needs; there a name whose side is unknown is body text. */
      if (env.needs && S.accountContext && S.combatRelationships) part(() => Promise.all([S.accountContext(), S.combatRelationships().catch(() => null), S.rosterNow ? S.rosterNow().catch(() => null) : null]), ([me, war, roster]) => {
        const l = (war && war.lists) || {};
        data.side = { me: me && isId(me.player_id, 1) ? me.player_id : '', guild: me && isId(me.guild_id, 0) ? me.guild_id : '',
          mine: new Set(((roster && roster.rows) || []).map(r => r && r.player_id).filter(x => isId(x, 1))), yours: new Set((l.yours || []).filter(x => isId(x, 0))),
          rivals: new Set((l.grudges || []).filter(g => g && isId(g.player_id, 1) && !g.expired).map(g => g.player_id)), rivalGuilds: new Set((l.rival_guilds || []).map(g => g && g.guild_id).filter(x => isId(x, 0))) };
      });
      /* #94: how many Orders HOLD ALL would stop (those not already holding), for its row's plan. */
      if (env.needs && S.orders) part(() => S.orders(), v => { const o = (v && Array.isArray(v.orders)) ? v.orders : null; data.stops = o ? o.filter(x => x && x.id && x.state !== 'holding').length : undefined; });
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

  window.ConsoleMenu = { ROOMS, VERBS, rows, mount, needRoute, needOrder, pins, pin, unpin, recents, forget() { raidCache = null; } };
})();
