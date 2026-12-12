/* Structs Desktop — the one menu (⌘K).
 *
 * The same list in two places: floating over a Console room (shell.js opens it
 * in a float) and alone in the borderless window over the game (menu.html).
 * This file owns what the list holds and how it is driven; the host says where
 * a pick goes:
 *
 *   ConsoleMenu.mount(fit, {
 *     go(route),            // a Console route without its '#': 'energy/grid'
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
    { id: 'armada', label: 'ARMADA', about: 'Orders, roster, replicate, behaviours, raids', subs: [['orders', 'ORDERS'], ['roster', 'ROSTER'], ['replicate', 'REPLICATE'], ['behaviours', 'BEHAVIOURS'], ['raids', 'RAIDS']] },
    { id: 'energy', label: 'ENERGY', about: 'Power, grid, market, offers, vault', subs: [['power', 'POWER'], ['grid', 'GRID'], ['market', 'MARKET'], ['offers', 'OFFERS'], ['vault', 'VAULT']] },
    { id: 'guild', label: 'GUILD', about: 'Rally, war plan, members, token, diplomacy', subs: [['command', 'COMMAND'], ['members', 'MEMBERS'], ['token', 'TOKEN'], ['diplomacy', 'DIPLOMACY'], ['inbox', 'INBOX']] },
    { id: 'cluster', label: 'WORK', about: 'Proofs, the Cluster, the hash engine', subs: [['queue', 'QUEUE'], ['cluster', 'CLUSTER'], ['engine', 'ENGINE']] },
    { id: 'lab', label: 'INTEL', about: 'stats, telemetry, grass, history, record', subs: [['stats', 'STATS'], ['telemetry', 'TELEMETRY'], ['grass', 'GRASS'], ['history', 'HISTORY'], ['record', 'RECORD']] },
    { id: 'decks', label: 'DECKS', about: 'Saved layouts of live cards', subs: [['library', 'LIBRARY']] },
    { id: 'sim', label: 'SIM', about: 'challenges, your record', subs: [['challenges', 'CHALLENGES']] },
    { id: 'settings', label: 'SYSTEM', about: 'Status, settings, sound, accounts', subs: [['status', 'STATUS'], ['settings', 'SETTINGS'], ['sound', 'SOUND'], ['accounts', 'ACCOUNTS']] },
  ];
  const MESSAGES = [['inbox', 'INBOX'], ['people', 'PEOPLE'], ['search', 'SEARCH'], ['identity', 'IDENTITY']];

  const said = v => (typeof v === 'string' && v.trim() ? v.trim() : '');
  const title = label => label[0] + label.slice(1).toLowerCase();
  const enc = encodeURIComponent;
  const isId = (v, kind) => new RegExp('^' + (kind == null ? '\\d{1,2}' : kind) + '-\\d{1,9}$').test(String(v || ''));

  /* Where a needs-you row is fixed. One table for the panel (needs.js) and the menu. */
  const NEED = {
    raid_on_us: 'armada/raids', response: 'armada/raids', unguarded: 'armada/orders/defend', raid_advise: 'armada/raids',
    agent: 'settings/status/agents', join: 'guild/members', dark: 'energy/grid', rally: 'guild/command', war_plan: 'guild/command',
  };
  const NEED_ROOM = { military: 'armada', industry: 'energy', galaxy: 'guild', system: 'settings', now: 'armada' };
  function needRoute(row) {
    const plan = (row && row.plan) || {}, args = plan.args || {};
    if (said(row && row.route)) return row.route.replace(/^#/, '');
    if (row.kind === 'raid_on_us' && plan.act === 'map' && isId(args.planet_id, 2)) return 'map/' + args.planet_id;
    if (row.kind === 'rally' && plan.act === 'map' && isId(args.planet, 2)) return 'map/' + args.planet;
    if (row.kind === 'dark' && isId(args.substation_id, 4)) return 'energy/grid/' + args.substation_id;
    return NEED[row.kind] || NEED_ROOM[row.room] || 'armada';
  }
  const needRows = d => (Array.isArray(d) ? d : (d && (d.rows || d.items || d.needs)) || []).filter(r => r && typeof r === 'object');

  /* What an id names, and what can be done with it. Each verb is a route. */
  const KIND = {
    0: ['Guild', id => [['Members', 'guild/members/' + id], ['Diplomacy', 'guild/diplomacy/' + id]]],
    1: ['Player', id => [['Message', 'comms/dm/' + id, 'talk'], ['Service record', 'lab/record/' + id]]],
    2: ['Planet', id => [['Watch on the map', 'map/' + id], ['Open its room', 'comms/object/' + id, 'talk'], ['Raid history', 'lab/history/raid/' + id]]],
    3: ['Reactor', () => []],
    4: ['Substation', id => [['Open on the grid', 'energy/grid/' + id]]],
    5: ['Struct', () => []],
    6: ['Allocation', () => []],
    9: ['Fleet', id => [['Watch on the map', 'map/' + id], ['Open its room', 'comms/object/' + id, 'talk']]],
    10: ['Provider', id => [['Open the offer', 'energy/market/' + id]]],
    11: ['Agreement', id => [['Open the agreement', 'energy/offers/' + id]]],
  };
  const dossier = id => 'lab/lookup/object/' + id;

  const STAND_DOWN = { name: 'Stand down', desc: 'Armada ▸ Orders', route: 'armada/orders/standdown' };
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

  /* The rows for what is typed. `data` is what has been read so far:
     {needs, unread, planet, raids, people}; each part may be absent. */
  function rows(q, env, data) {
    env = env || {}; data = data || {};
    const out = [], typed = String(q || '').trim(), n = typed.toLowerCase();
    const rooms = (env.rooms && env.rooms()) || ROOMS;
    const push = (group, name, desc, route, more) => out.push(Object.assign({ group, name, desc: desc || '', route }, more));
    const hit = text => text.toLowerCase().includes(n);

    if (!n) {
      const needs = needRows(data.needs), count = data.needs && typeof data.needs.count === 'number' ? data.needs.count : needs.length;
      if (env.needs) {
        const first = needs[0] && said(needs[0].title);
        push('NEXT', 'Now', count ? count + ' needs you' + (first ? ' · ' + first : '') : 'Nothing needs you', null, { act: 'needs', key: '↵' });
      } else if (!needs.length) {
        push('NEXT', 'Now', data.needs ? 'Nothing needs you' : '', 'armada', { key: '↵' });
      } else {
        for (const r of needs.slice(0, 4)) push('NEXT', said(r.title) || 'Needs you', said(r.reason) || said(r.detail), needRoute(r), { tone: 'text-warning' });
      }
      /* Stand down is always at hand; the player's own pins follow it. */
      [STAND_DOWN].concat(pins().filter(p => p.route !== STAND_DOWN.route)).forEach((p, i) => push('PINNED', p.name, p.desc, p.route, { tone: 'text-warning', key: '⌥' + (i + 1) }));
    }

    for (const room of rooms) {
      const name = 'Open ' + title(room.label), subs = room.subs || [];
      if (!n || hit(name)) push('ROOMS', name, room.about || subs.map(s => title(s[1])).join(', '), room.id);
      if (n) for (const [sid, label] of subs) if (hit(label) || hit(name + ' ' + label)) push('ROOMS', name + ' ▸ ' + title(label), '', room.id + '/' + sid);
    }

    if (!n || hit('open messages')) push('MESSAGES', 'Open Messages', data.unread ? data.unread + ' unread' : '', 'comms');
    if (!n || hit('message a player')) push('MESSAGES', 'Message a player', 'Name or id', 'comms/inbox/new');
    if (n) for (const [sid, label] of MESSAGES) if (hit(label) || hit('messages ' + label)) push('MESSAGES', 'Open Messages ▸ ' + title(label), '', 'comms/' + sid);

    if (!n || hit('map') || hit('planet') || hit('raid')) {
      if (isId(data.planet, 2)) push('MAPS', 'Open ' + data.planet, 'Your planet', 'map/' + data.planet);
      for (const r of (data.raids || []).slice(0, 4)) push('MAPS', 'Watch ' + r.planet_id, 'Raided' + (said(r.attacker) ? ' · ' + r.attacker : ''), 'map/' + r.planet_id, { tone: 'accent-destructive' });
    }
    if (!n || hit('open the simulator') || hit('sim')) push('MAPS', 'Open the Simulator', '', 'sim');

    const id = /^(\d{1,2})-(\d{1,9})$/.exec(typed);
    if (id && KIND[id[1]]) {
      const [kind, verbs] = KIND[id[1]];
      /* The object goes first: it is what was asked for. */
      const head = [{ group: 'OBJECTS', name: typed, desc: kind, route: dossier(typed), key: 'Dossier' }];
      verbs(typed).forEach(([name, route, via], i) => head.push({ group: 'OBJECTS', name, desc: '', route, via, indent: true, key: '⌥' + (i + 1) }));
      out.unshift(...head);
    }

    const people = data.people || [];
    people.slice(0, 6).forEach((p, i) => {
      const pid = said(p.player_id) || said(p.id);
      if (!isId(pid, 1)) return;
      push('PEOPLE', (said(p.username) || said(p.name) || pid) + ' ' + pid, said(p.guild_name) || said(p.guild_id) || '', dossier(pid), { key: 'Dossier' });
      if (i) return;
      push('PEOPLE', 'Message', '', 'comms/dm/' + pid, { via: 'talk', indent: true });
      if (isId(p.planet_id, 2)) push('PEOPLE', 'Watch ' + p.planet_id + ' on the map', '', 'map/' + p.planet_id, { indent: true });
    });
    return out;
  }

  /* Draws the field and the list into `fit` and drives them. Returns {reset, focus}. */
  function mount(fit, env) {
    env = env || {};
    const data = { needs: env.needsData || null, unread: (env.counts && env.counts().unread) || 0, planet: null, raids: [], people: [] };
    fit.style.gap = '1px';
    const field = K.input('Command', 'Open a room · Find a player · Inspect an object', '', () => { sel = 0; paint(); });
    field.field.className = 'sui-text-tiny';
    const list = K.col(); list.style.gap = '1px'; list.setAttribute('role', 'listbox');
    let sel = 0, shown = [], seq = 0, alive = true;
    const live = () => alive && fit.isConnected;

    function paint() {
      shown = rows(field.field.value, env, data);
      if (sel >= shown.length) sel = Math.max(0, shown.length - 1);
      list.replaceChildren();
      let group = '';
      shown.forEach((r, i) => {
        if (r.group !== group) { group = r.group; const g = K.L(group, 'hint'); g.style.padding = '3px var(--spacing-sm) 0'; list.append(g); }
        const row = K.el('div', 'sx-menu-row' + (i === sel ? ' sx-on' : '') + (r.indent ? ' sx-in' : ''));
        row.setAttribute('role', 'option'); row.setAttribute('aria-selected', i === sel ? 'true' : 'false');
        if (r.route) row.dataset.route = r.route;
        const name = K.el('span', 'sui-text-tiny sx-name', r.name);
        if (r.tone) name.style.color = 'var(--' + r.tone + ')';
        row.append(name, K.sp(), K.el('span', 'sui-text-tiny el', r.desc || ''));
        if (r.key) row.append(K.el('span', 'sui-text-tiny sx-key', r.key));
        row.addEventListener('click', () => run(i));
        list.append(row);
      });
      if (!shown.length) list.append(K.empty('NOTHING BY THAT NAME'));
      const on = list.querySelector('.sx-on');
      if (on && on.scrollIntoView) on.scrollIntoView({ block: 'nearest' });
    }
    function run(i) {
      const r = shown[i]; if (!r) return;
      if (env.close) env.close();
      if (r.act === 'needs' && env.needs) return env.needs();
      if (r.via === 'talk' && env.talk) return env.talk(r.route.split('/').pop());
      if (r.route && env.go) env.go(r.route);
    }
    const part = (read, put) => Promise.resolve().then(read).then(v => { if (live()) { put(v); paint(); } }).catch(() => { /* a part that cannot be read is left out */ });
    function read() {
      part(() => S.needsYou(), v => { data.needs = v; });
      if (S.unread) part(() => S.unread(), v => { data.unread = Number(v && v.count) || 0; });
      if (S.rosterNow) part(() => S.rosterNow(), v => { const me = ((v && v.rows) || []).find(r => r && r.role === 'primary'); data.planet = me && isId(me.planet_id, 2) ? me.planet_id : null; });
      part(() => raidsOnUs(), v => { data.raids = v; });
    }
    /* People: a name is looked up once the player pauses typing. */
    field.field.addEventListener('input', () => {
      const q = field.field.value.trim(), mine = ++seq;
      data.people = [];
      if (q.length < 2 || /^\d/.test(q)) return;
      setTimeout(async () => {
        if (mine !== seq || !live()) return;
        try {
          const r = await S.playerSearch(q), found = Array.isArray(r) ? r : (r && (r.results || r.rows || r.players)) || [];
          if (mine !== seq || !live()) return;
          data.people = found;
          paint();
        } catch (e) { /* a failed search shows nothing */ }
      }, 140);
    });
    field.field.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown') { sel = Math.min(shown.length - 1, sel + 1); paint(); e.preventDefault(); }
      else if (e.key === 'ArrowUp') { sel = Math.max(0, sel - 1); paint(); e.preventDefault(); }
      else if (e.key === 'Enter') { run(sel); e.preventDefault(); }
      else if (e.altKey && /^Digit[1-9]$/.test(e.code || '')) {
        const i = shown.findIndex(r => r.key === '⌥' + e.code.slice(5));
        if (i >= 0) { run(i); e.preventDefault(); }
      }
    });
    fit.append(field, list);
    paint();
    read();
    field.field.focus();
    return {
      field: field.field,
      focus() { field.field.focus(); },
      /* The window over the game is shown again: an empty field, fresh readings. */
      reset() { seq++; sel = 0; field.field.value = ''; data.people = []; paint(); read(); field.field.focus(); },
      stop() { alive = false; },
    };
  }

  /* Live raids on the player's own planets, kept for half a minute: the read is many pages. */
  let raidCache = null;
  async function raidsOnUs() {
    if (raidCache && Date.now() - raidCache.at < 30000) return raidCache.rows;
    const r = await S.raids();
    const found = ((r && r.raids) || []).filter(x => x && x.live && x.our_side === 'defender' && isId(x.planet_id, 2));
    raidCache = { at: Date.now(), rows: found };
    return found;
  }

  window.ConsoleMenu = { ROOMS, rows, mount, needRoute, pins, pin, unpin, forget() { raidCache = null; } };
})();
