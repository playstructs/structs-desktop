/* Sample data for the Console harness and its tests.
 *
 * Stands in for the desktop app: `__TAURI__.core.invoke(command, args)` answers
 * from `window.__FIX__[command]`, which is a value or a function of the args.
 * A command with no fixture is refused by name, so a room that calls something
 * new fails loudly instead of drawing an empty screen. Every call is recorded in
 * `window.__CALLS__` for tests. Each room adds its own commands in its own file:
 *
 *   Object.assign(window.__FIX__, { mcp_orders_status: {...}, mcp_roster: args => ({...}) });
 */
(function () {
  'use strict';
  window.__FIX__ = window.__FIX__ || {};
  window.__PLANET_NAMES__ = { '2-223': 'Oymop Major', '2-4410': 'Brell IV', '2-17': 'Proxima Thrun', '2-501': 'New Calder', '2-5512': 'Vossa Prime', '2-611': 'Ketch Minor', '2-3309': 'Anwyl Beta', '2-5851': 'Tessaly Gamma', '2-322': 'Ardent Minor', '2-8840': 'Korrin II', '2-61': 'Nega Halvor', '2-95905': 'Wyndle Prime', '2-500': 'Chastra' };
  window.__CALLS__ = [];
  window.__LISTENERS__ = {};
  window.__EMIT__ = (event, payload) => (window.__LISTENERS__[event] || []).forEach(f => f({ event, payload }));
  window.__TAURI__ = {
    core: {
      invoke(command, args) {
        window.__CALLS__.push({ command, args: args || {} });
        if (!Object.prototype.hasOwnProperty.call(window.__FIX__, command)) return Promise.reject(new Error('No sample data for ' + command));
        const f = window.__FIX__[command];
        try { return Promise.resolve(typeof f === 'function' ? f(args || {}) : JSON.parse(JSON.stringify(f))); }
        catch (e) { return Promise.reject(e); }
      },
    },
    event: {
      listen(event, handler) { (window.__LISTENERS__[event] = window.__LISTENERS__[event] || []).push(handler); return Promise.resolve(() => { window.__LISTENERS__[event] = window.__LISTENERS__[event].filter(h => h !== handler); }); },
      emit() { return Promise.resolve(); },
    },
  };
  /* A replicant's two daily runs and the account's day, as mcp_roster sends them (src-tauri mcp/auto_harvest.rs `day_rows`,
     tools/board_pages.rs `day_of_rows`): three days in a row mine an ore, six refine one, and a missed day loses the run. */
  window.__DAY__ = {
    of(i, ground, ore, dark, visited) {
      const word = (n, has, at) => (n % 5 < 2 && has && !dark ? 'done' : !has ? 'no_ore' : visited && !at ? 'under_raid' : dark ? 'dark' : n % 11 === 3 ? 'open' : 'todo');
      const run = (n, of, has) => { const at = has ? n % of : 0, w = word(n, has, at); return [w === 'done' ? at + 1 === of ? 0 : at + 1 : at, of, w]; };
      return { mine: run(i * 7 + 2, 3, !!ground), refine: run(i * 11 + 4, 6, !!ore), visited: !!visited };
    },
    /* What Rust's `today_now` says of these rows. `unread`: most of a first launch; `guess`: no solve timed yet;
       `limit`: Harvest's signature limit, not the hashing, sets the pace; `short`: the day is too short. */
    roster(rows, kind) {
      const KINDS = ['mine', 'refine'], now = Date.now(), ends = (Math.floor(now / 864e5) + 1) * 864e5, left = Math.floor((ends - now) / 1000), day = Math.floor(now / 864e5);
      if (kind === 'unread') rows.forEach((r, i) => { if (r.day && i % 6 && !/^no_|not_/.test(r.day.mine[2])) r.day = { mine: [null, null, 'unread'], refine: [null, null, 'unread'], visited: r.day.visited }; });
      const say = r => (r.err || !r.day || (r.role === 'primary' && rows.length > 1) ? null : r.day), tally = k => { const c = [0, 0, 0]; for (const r of rows) { const d = say(r), i = d ? ['done', 'open', 'todo'].indexOf(d[k][2]) : -1; if (i >= 0) c[i]++; } return c; };
      const mine = tally('mine'), refine = tally('refine'), todo = mine[1] + mine[2] + refine[1] + refine[2], runs = held => KINDS.map(k => rows.filter(r => { const d = say(r); return d && d[k][0] > 0 && d[k][2] !== 'done' && (d.visited || !['open', 'todo'].includes(d[k][2])) === held; }).length);
      const needs = !todo ? 0 : kind === 'guess' ? null : Math.round(left * (kind === 'short' ? 1.3 : kind === 'limit' ? 1.8 : .45)), over = needs > left ? Math.round(todo * (1 - left / needs)) : 0, half = Math.min(mine[2], Math.ceil(over * .7));
      const past = (n, lost) => ({ day: day - n, mine_steps: mine[0] * 2, refine_steps: refine[0] * 2, ore: Math.round(rows.length / 4), alpha: Math.round(rows.length / 9), runs_lost: lost, steps_lost: lost * 2 });
      return { day, ends_ms: ends, today: { day, mine_steps: mine[0], refine_steps: refine[0], ore: Math.round(mine[0] / 3), alpha: Math.round(refine[0] / 6), runs_lost: 0, steps_lost: 0 },
        count: { mine, refine, unread: rows.filter(r => say(r) && r.day.mine[2] === 'unread').length, ends: runs(false), held: runs(true), needs_secs: needs, hash_secs: needs && kind === 'limit' ? Math.round(needs * .3) : needs, sign_secs: needs === null ? null : kind === 'limit' ? needs : Math.round(needs * .2), by_limit: kind === 'limit', miss: needs === null ? null : { steps: [half, over - half], runs: Math.round(over * .3) }, secs_left: left },
        rate_hps: kind === 'guess' ? null : 4e6, hashing: kind !== 'paused' && kind !== 'off', off: kind === 'off', before: [past(2, 0), past(1, 3)] };
    },
  };
  Object.assign(window.__FIX__, {
    desktop_account_context: { player_id: '1-194', name: 'You', guild_id: '0-1', guild_name: 'Orbital Hydro', planet_id: '2-223' },
    /* Real shapes: see src-tauri needs-you rows and mcp_health's chain part. */
    mcp_needs_you: { count: 1, rows: [{ key: 'raid-no-cmd', kind: 'order_blocked', room: 'armada', subject: 'raid', title: 'Raid has no Command Ship', reason: '16 raiders', plan: null, since_ms: 1797000000000, scope: 'armada' }], status: [] },
    mcp_health: { chain: { live_head: 2612440 } },
    /* This world was recorded when a block took 5.28 s. */
    mcp_chain_pace: { block_ms: 5280 },
    /* Planet names as the chain has them (the perception snapshot's planet rows). 2-8812 and 2-9001 have none.
       `owners`: for an unnamed planet whose owner is known, whose it is (window.__PLANET_OWNERS__, {planet: {id, name}}). */
    mcp_planet_names: args => {
      const book = window.__PLANET_NAMES__, names = {};
      for (const id of (args && args.ids) || []) if (book[id]) names[id] = book[id];
      const q = String((args && args.query) || '').trim().toLowerCase();
      const found = q.length < 2 ? [] : Object.keys(book).filter(id => book[id].toLowerCase().includes(q)).slice(0, 8).map(id => ({ planet_id: id, planet_name: book[id], owner: id === '2-4410' ? '1-88' : undefined, owner_name: id === '2-4410' ? 'Kestrel' : undefined }));
      const whose = window.__PLANET_OWNERS__ || {}, owners = {};
      for (const id of (args && args.ids) || []) if (!book[id] && whose[id]) owners[id] = whose[id];
      return { names, owners, found };
    },
  });

  /* Invitations with a rank and rights, and a guild's owner (src-tauri/src/mcp/guild_invite.rs). One small world: North Ring
     0-16 (founder Ashfall Ops 1-5124) is yours; Slipway 0-15 is Tern's, and you are invited to it. window.__INVITES__ holds
     what is open, so an act changes what the next read says. Tern 1-61 is no member of North Ring; Quill 1-5130 is, with
     the right to admit members; 1-5401 is a replicant of Kestrel's. */
  const DAY = 86400000, at = Date.now(), goes = { treasury_ualpha: 6410000000, stake_ualpha: 900000000, stations: ['4-160'], members: 4 };
  const H = window.__INVITES__ = { offers: {}, accounts: [] };
  const OWN = { ok: true, why: null, leaves: '0-1', leaves_name: 'Orbital Hydro', rank: 4, impact: { share_now_mw: 166000, share_after_mw: 1400, draw_mw: 1000, capacity_mw: 0, online_after: true } };
  const view = o => Object.assign({ id: '$ho1', guild: '0-15', guild_name: 'Slipway', room: '!tern:matrix.oh.test', mine: false, local: false, from: '1-61', from_name: 'Tern', to: '1-194', to_name: 'Marrow', rank: 5, rights: ['members', 'token', 'treasury'], state: 'offered', at_ms: at, ends_ms: at + 6.5 * DAY, done_ms: 0,
    player: null, error: null, new_account: false, owner: '1-61', owner_name: 'Tern', members: 9, own: OWN }, o);
  H.view = view; H.OWN = OWN;
  H.offers.$ho1 = view({});
  const CODE = 'invite.eyJndWlsZCI6IjAtMTYifQ', ALL = ['members', 'token', 'treasury', 'stations', 'join_rules', 'details', 'admin'];
  const need = id => { const o = H.offers[id]; if (!o) throw 'that invitation is not known here'; return o; };
  const person = (player, name, o) => Object.assign({ player, name, member: false, rank: null, rights: [], guild: '0-1', guild_name: 'Orbital Hydro', holder: player, holder_name: name, account: false, shared: false, owns: null, can: 'ask', why: null, pfp: null }, o || {});
  const held = H.held = { '1-5130': ['members'] };
  const standing = (a, o) => Object.assign({ ok: true, problems: [], guild: a.guild, guild_name: a.guild === '0-16' ? 'North Ring' : 'Orbital Hydro', player: a.player, name: a.player === '1-5130' ? 'Quill' : a.player === '1-907' ? 'Marrow' : '', signer: a.guild === '0-16' ? '1-5124' : '1-194', signer_label: a.guild === '0-16' ? 'ashfall-ops' : 'Marrow',
    rank_now: a.player === '1-907' ? 50 : 101, rank: a.rank, rights_now: held[a.player] || [], rights: ALL.filter(r => a.rights.includes(r)), entry_rank: 101, messages: [{ message: 'MsgPlayerUpdateGuildRank', payload: { playerId: a.player, guildRank: String(a.rank), guildId: a.guild } }] }, o);
  Object.assign(window.__FIX__, {
    mcp_invite_lookup: a => (/^invite\./.test(a.query) ? (a.query === CODE ? { code: { id: 'code:structs1new', holder: '1-61', holder_name: 'Tern', ok: true, why: null, player: H.admitted || null } } : { hits: [], why: 'that code is cut short or changed' })
      : /^ter/i.test(a.query) || a.query === '1-61' ? { hits: [person('1-61', 'Tern')].concat(a.query === '1-61' ? [] : [person('1-6100', 'Ternary', { guild: '0-7', guild_name: 'Tidewright' })]), why: null }
      : /^quill$/i.test(a.query) || a.query === '1-5130' ? { hits: [person('1-5130', 'Quill', { member: true, rank: 101, rights: held['1-5130'], guild: '0-16', guild_name: 'North Ring', can: 'member' })], why: null }
      : a.query === '1-5401' ? { hits: [person('1-5401', 'Quill-Anvil-077', { holder: '1-88', holder_name: 'Kestrel', account: true, can: '', why: "this account is Kestrel's" })], why: null }
      : { hits: [], why: 'nobody named ' + a.query }),
    mcp_invites: a => ({ invites: JSON.parse(JSON.stringify(Object.values(H.offers).filter(o => (a.guild ? o.mine && o.guild === a.guild : !o.mine && H.listed) && ['offered', 'accepted', 'stuck'].includes(o.state)))) }),
    mcp_invite_send: a => { H.offers.$mine = view({ id: '$mine', guild: a.guild, guild_name: 'North Ring', mine: true, local: true, from: '1-194', from_name: 'Marrow', to: a.to, to_name: 'Tern', rank: a.rank, rights: a.rights, owner: '1-5124', owner_name: 'ashfall-ops', own: null }); return { ok: true, id: '$mine', room_id: '!tern:matrix.oh.test', told: true, why: null }; },
    mcp_invite_state: a => JSON.parse(JSON.stringify(need(a.id))),
    mcp_invite_withdraw: a => { need(a.id).state = 'withdrawn'; return { ok: true }; },
    mcp_invite_decline: a => { need(a.id).state = 'declined'; return { ok: true }; },
    mcp_invite_accept: a => { Object.assign(need(a.id), { state: 'accepted', new_account: !a.own, player: a.own ? '1-194' : null }); return { ok: true, label: a.label || null }; },
    mcp_invite_prepare: a => { H.accounts.push({ guild: a.guild, guild_name: 'Tidewright', owner: '1-700', owner_person: '1-61', owner_name: 'Tern', label: a.label || 'tidewright', name: 'Slipkeeper', address: 'structs1new', player: null, offer: '', code: CODE, at_ms: at }); return { ok: true, address: 'structs1new' }; },
    mcp_invite_accounts: () => ({ accounts: JSON.parse(JSON.stringify(H.accounts)) }),
    mcp_invite_discard: a => { H.accounts = H.accounts.filter(x => x.address !== a.address); return { ok: true }; },
    mcp_invite_admit: a => { H.admitted = '1-5410'; if (a.id) Object.assign(need(a.id), { state: 'joined', player: '1-5410', error: null, done_ms: Date.now() }); return { ok: true, id: a.id || 'code:structs1new', player: '1-5410' }; },
    mcp_member_preview: a => standing(a),
    mcp_member_set: a => { held[a.player] = a.rights; return { ok: true, tx: 'A1B2' }; },
    mcp_owner_goes: () => goes,
    mcp_owner_preview: a => ({ ok: true, problems: [], guild: a.guild, guild_name: 'North Ring', from: '1-5124', from_label: 'ashfall-ops', account: { player: a.player, member: true, rank: 101, held: true, owns: null }, holder: a.holder, holder_name: a.holder === '1-61' ? 'Tern' : 'Quill', proved: true, old_rank: 1, old_after: a.stay ? 2 : 101, stay: a.stay,
      kept: a.stay ? [{ player: '1-194', name: 'Marrow', rights: ['admin'] }] : [], take_back: [{ player: '1-194', name: 'Marrow', bits: ['admin'] }], takes_back: !a.stay, keeps: a.stay ? [{ player: '1-194', name: 'Marrow', yours: true, bits: ['admin'] }] : [], goes,
      messages: (a.stay ? [] : [{ message: 'MsgPermissionRevokeOnObject', payload: { objectId: a.guild, playerId: '1-194', permissions: '2' } }]).concat([{ message: 'MsgPlayerUpdateGuildRank', payload: { playerId: a.player, guildRank: '1', guildId: a.guild } }, { message: 'MsgPlayerUpdateGuildRank', payload: { playerId: '1-5124', guildRank: a.stay ? '2' : '101', guildId: a.guild } }, { message: 'MsgGuildUpdateOwnerId', payload: { guildId: a.guild, owner: a.player } }]) }),
    mcp_owner_sign: () => ({ ok: true, done: true, tx: 'A1B2' }),
  });
})();

/* ── Access (mcp/access.rs): who may do what on a guild and its stations, in one small guild of every rank. ── */
(function () {
  'use strict';
  const ME = '1-194', names = { '1-12': 'Sable', '1-61': 'Tern', '1-194': 'You', '1-322': 'Ilex', '1-902': 'Cinder', '1-1560': 'Wren', '1-1933': 'Larch', '1-5124': 'Ashfall Ops' };
  const ranks = [{ rank: 1, count: 1 }, { rank: 2, count: 1 }, { rank: 3, count: 1 }, { rank: 5, count: 1 }, { rank: 8, count: 1 }, { rank: 50, count: 10 }, { rank: 60, count: 3 }, { rank: 101, count: 5060 }];
  const r = (set, reach) => ({ set, reach: reach === undefined ? set : reach });
  const nm = (player, rank, rights, admin, owner) => ({ player, name: names[player] || player, owner: !!owner, admin: !!admin, rights, rank, rank_unread: false });
  const held = { held: true, label: 'You', id: ME, index: 0, kind: 'primary', right: 'Admin', via: 'grant', words: 'You · 1-194 · Admin' }, none = { none_held: true, object: '0-1', who_can: '1-12', who_name: 'Sable', right: 'Admin', words: 'needs Sable (Admin on 0-1)' };
  const st = (id, o) => ({ id, name: null, owner: '0-1', owner_name: 'Orbital Hydro', entry: false, guild_owned: true, also: [], setter: held, names: [], rights: { connect: r(0), give: r(0), cap: r(0), close: r(0), cut: r(0) }, ...o });
  const stations = [st('4-3', { name: 'Oh Entry', entry: true, rights: { connect: r(5), give: r(5), cap: r(1), close: r(0), cut: r(0) }, names: [nm('1-322', 8, ['connect']), nm('1-1933', 60, ['connect', 'give'])] }),
    st('4-2', { name: 'Oh Elites', rights: { connect: r(50), give: r(0), cap: r(0), close: r(0), cut: r(0) }, names: [nm('1-1560', null, ['connect'])] }), st('4-40')];
  const guild = a => ({ ok: true, guild_id: a.guild || '0-1', name: 'Orbital Hydro', owner: '1-12', owner_name: 'Sable', entry_rank: 101, ranks, sold_to: 0, invites: 'permissioned', requests: 'permissioned', setter: held, also: [],
    rights: { members: r(5), names: r(1), spend: r(5), stake: r(5), unstake: r(1), mint: r(50, 5), seize: r(0), power: r(1), build: r(1), join_rules: r(5), entry: r(5), profile: r(1), file: r(1) },
    names: [nm('1-12', 1, ['members', 'spend'], true, true), nm('1-61', 2, ['members'], true), nm(ME, 3, ['members', 'spend'], true), nm('1-322', 8, ['spend', 'power']), nm('1-902', 5, ['stake']), nm('1-1560', null, ['members'])],
    depot: { id: '12-1', rights: { trade: r(5), feed: r(1) }, names: [nm('1-61', 2, ['trade'])], also: [], setter: held },
    stations, me: { player: ME, member: true, rank: 3, owner: false } });
  const station = a => { const s = stations.find(x => x.id === a.station) || st(a.station, { owner: '1-12', owner_name: 'Sable', guild_owned: false, setter: none, rights: { connect: r(50), give: r(1), cap: r(0), close: r(0), cut: r(0) } });
    return { ...s, ok: true, answers: '1-12', answers_name: 'Sable', guild_id: a.guild || '0-1', guild_name: a.guild ? 'Tidewright' : 'Orbital Hydro', entry_rank: 101, ranks, me: { player: ME, member: !a.guild, rank: a.guild ? null : 3, owner: false } }; };
  const worth = v => (v === 'all' ? 1000000 : v), at = id => (id === '12-1' ? guild({}).depot : id.startsWith('0-') ? guild({}) : stations.find(x => x.id === id) || station({ station: id }));
  const crowd = (lo, hi) => ({ count: ranks.filter(x => x.rank > lo && x.rank <= hi).reduce((n, x) => n + x.count, 0), players: lo < 8 && hi >= 8 ? [{ id: '1-322', name: 'Ilex' }, { id: '1-700', name: 'Mole' }] : [{ id: '1-902', name: 'Cinder' }] });
  const preview = a => {
    const effects = a.changes.map(c => {
      if (c.kind === 'rank') return { kind: 'rank', guild: c.guild, player: c.player, name: names[c.player] || c.player, from: 8, to: c.rank };
      if (c.kind === 'name') return { kind: 'name', object: c.object, player: c.player, name: names[c.player] || c.player, right: c.right, on: c.on };
      const from = at(c.object).rights[c.right].set, to = worth(c.rank);
      return { kind: 'rule', object: c.object, guild: c.guild, right: c.right, from, to, gains: to > from ? crowd(from, to) : { count: 0, players: [] }, loses: to < from ? crowd(to, from) : { count: 0, players: [] }, read: true };
    });
    return { ok: true, problems: [], warnings: effects.some(e => e.kind === 'rule' && e.to >= 101 && e.to > e.from) ? ['anyone who joins gets this'] : [], effects, messages: effects.length, signers: [held], review_key: 'd'.repeat(64) };
  };
  Object.assign(window.__FIX__, { mcp_access: guild, mcp_access_station: station, mcp_access_preview: preview, mcp_access_set: { ok: true, signed: 1 },
    mcp_access_player: a => ({ ok: true, player: a.player, name: names[a.player] || a.player, rank: { '1-12': 1, '1-61': 2, '1-194': 3, '1-902': 5, '1-322': 8, '1-1933': 60 }[a.player] || null, guild: a.guild, guild_name: 'Orbital Hydro' }) });
})();

/* ── R: signers (app round 5): mcp/chain_acts.rs — the acts the Console could not sign, and device pairing. ── */
(function () {
  'use strict';
  const held = { held: true, label: 'You', id: '1-194', index: 0, kind: 'primary', right: null, via: 'owner', words: 'You · 1-194' };
  const titles = { struct_trash: ['Scrap a struct', 'SCRAP', 'destructive'], struct_power_off: ['Power off structs', 'POWER OFF', 'primary'], player_pfp: ['Portrait', 'SET', 'primary'],
    station_pfp: ['Station portrait', 'SET', 'primary'], player_rename: ['Rename', 'RENAME', 'primary'], planet_rename: ['Rename planet', 'RENAME', 'primary'],
    object_set_rights: ['Set rights', 'SET', 'primary'], address_grant: ['Address rights', 'GRANT', 'primary'], address_revoke_rights: ['Address rights', 'REVOKE', 'primary'],
    address_set_rights: ['Address rights', 'SET', 'primary'], address_revoke: ['Remove an address', 'REMOVE', 'destructive'], primary_address: ['Primary address', 'MAKE PRIMARY', 'warning'],
    address_register: ['Add a device', 'APPROVE', 'warning'], guild_confiscate: ['Seize tokens', 'SEIZE', 'destructive'], station_connect: ['Connect to a station', 'CONNECT', 'primary'],
    station_disconnect: ['Disconnect from a station', 'DISCONNECT', 'warning'] };
  const rows = { struct_trash: a => [['STRUCT', 'Ore Extractor · ' + a.struct_id, ''], ['OWNER', 'You · 1-194', ''], ['CHARGE', '8', ''], ['THE STRUCT', 'DESTROYED', 'destructive']],
    struct_power_off: a => [['STRUCTS', String((a.struct_ids || []).length), ''], ['OWNER', 'You · 1-194', ''], ['POWER', 'OFF', 'warning']],
    address_register: a => [['DEVICE', 'structs1newdevice0000000000000000000000000', ''], ['PLAYER', 'You · 1-194', ''], ['MANAGE DEVICES', a.manage ? 'YES' : 'NO', a.manage ? 'warning' : ''], ['SEND ASSETS', a.assets ? 'YES' : 'NO', a.assets ? 'warning' : '']] };
  const preview = a => {
    const t = titles[a.act];
    if (!t) return Promise.reject(new Error("'" + a.act + "' is not an act here"));
    const args = a.args || {};
    return { ok: true, act: a.act, title: t[0], verb: t[1], tone: t[2], rows: (rows[a.act] || (() => [['ON', JSON.stringify(args), '']]))(args), problems: [], warnings: [], signs_as: held,
      messages: [{ type_url: '/structs.structs.Msg', payload: args }], review_key: 'e'.repeat(64) };
  };
  Object.assign(window.__FIX__, {
    mcp_chain_act_preview: preview,
    mcp_chain_act_sign: a => ({ ok: true, act: a.act, tx: 'C0FFEE', signed_as: held }),
    mcp_devices: () => ({ ok: true, player: '1-194', primary: 'structs1primary000000000000000000000000000',
      addresses: [{ address: 'structs1primary000000000000000000000000000', permissions: '33554431', rights: 'all', primary: true, this_install: true },
        { address: 'structs1phone0000000000000000000000000000', permissions: '16252929', rights: 'play · source allocation · membership', primary: false, this_install: false }] }),
    mcp_device_code_create: { ok: true, code: 'K7Q2-M9XD', activation_id: 'act-1', data: { code: 'K7Q2-M9XD', activation_id: 'act-1' } },
    mcp_device_pending: { ok: true, waiting: false, mine: true, address: 'structs1newdevice0000000000000000000000000', player_id: '1-194',
      device: { player_id: '1-194', address: 'structs1newdevice0000000000000000000000000', activation_id: 'act-1', proof_nonce: '0' } },
    mcp_device_code_deny: { ok: true },
  });
})();

/* ── Z (app round 5): chain_acts.rs member_remove — the kick and the rights taken back in one signature. Here the
   member holds nothing by name the remover may take (rights_taken 0: the page signs the plain kick). ── */
(function () {
  'use strict';
  const prev = window.__FIX__.mcp_chain_act_preview;
  window.__FIX__.mcp_chain_act_preview = a => (a.act !== 'member_remove' ? prev(a) : { ok: true, act: a.act, title: 'Remove from the guild', verb: 'REMOVE', tone: 'destructive',
    rows: [['WHO', String((a.args || {}).player || ''), ''], ['FROM', String((a.args || {}).guild || ''), ''], ['CHARGE', 'none', '']], problems: [], warnings: [],
    signs_as: { held: true, label: 'You', id: '1-194', index: 0, kind: 'primary', right: 'Admit and remove', via: 'owner', words: 'You · 1-194 · Admit and remove' },
    messages: [{ type_url: '/structs.structs.MsgGuildMembershipKick', payload: { guildId: (a.args || {}).guild, playerId: (a.args || {}).player } }], review_key: 'e'.repeat(64),
    guild: (a.args || {}).guild, player: (a.args || {}).player, taken: [], kept: [], rights_taken: 0 });
})();

/* ── R2: reads (app round 5): mcp/r2_reads.rs — token holders, device labels and last use, Alpha a day, proof worth,
   their raiders by name. Absent readings are null, never 0. ── */
(function () {
  'use strict';
  const now = Date.now(), DAY = 86400000, today = Math.floor(now / DAY) * DAY;
  /* mcp_devices gains `label` (PHONE · TABLET · COMPUTER · BROWSER, never a product) and `last_used_ms` from the guild. */
  const devices = window.__FIX__.mcp_devices;
  const meta = { structs1primary000000000000000000000000000: ['COMPUTER', now - 120000], structs1phone0000000000000000000000000000: ['PHONE', now - 3 * DAY] };
  const holder = (kind, id, name, amount, share, o) => Object.assign({ kind, id, name, treasury: false, amount: String(amount), share, via: ['vault'], guild_id: null, guild_name: null, stance: null, member: null }, o || {});
  Object.assign(window.__FIX__, {
    mcp_devices: a => { const v = JSON.parse(JSON.stringify(typeof devices === 'function' ? devices(a) : devices));
      for (const d of v.addresses || []) { const m = meta[d.address]; d.label = m ? m[0] : null; d.last_used_ms = m ? m[1] : null; }
      v.meta_error = null; return v; },
    mcp_token_holders: a => (a.guildId !== '0-1' ? { ok: true, guild_id: a.guildId, denom: 'uguild.' + a.guildId, holders: [], total: '0', truncated: false, unresolved: 0, read_ms: now } : {
      ok: true, guild_id: '0-1', denom: 'uguild.0-1', total: '120000000000', truncated: false, unresolved: 0, read_ms: now,
      holders: [holder('guild', '0-1', 'Orbital Hydro', 88000000000, 0.7333, { treasury: true, guild_id: '0-1', guild_name: 'Orbital Hydro', stance: 'yours' }),
        holder('player', '1-61', 'Tern', 9400000000, 0.0783, { guild_id: '0-1', guild_name: 'Orbital Hydro', stance: 'yours', member: true }),
        holder('player', '1-194', 'Meridian', 4200000000, 0.035, { via: ['key', 'vault'], guild_id: '0-1', guild_name: 'Orbital Hydro', stance: 'yours', member: true }),
        holder('player', '1-2788', 'Kestrel', 3900000000, 0.0325, { guild_id: '0-12', guild_name: 'Tidewright', stance: 'rival', member: false }),
        holder('player', '1-322', 'Ilex', 2100000000, 0.0175, { guild_id: '0-1', guild_name: 'Orbital Hydro', stance: 'yours', member: true }),
        { kind: 'address', address: 'structs1outsider00000000000000000000000000', amount: '1500000000', share: 0.0125 }] }),
    mcp_alpha_days: a => ({ ok: true, player: a.player || '1-194', days: a.days || 14, unit: 'ualpha', first_record_ms: today - 40 * DAY,
      rows: Array.from({ length: a.days || 14 }, (_, i) => { const d = today - ((a.days || 14) - 1 - i) * DAY, gap = i === 3;
        return { day: new Date(d).toISOString().slice(0, 10), start_ms: d, in_ualpha: gap ? null : (2 + (i % 4)) * 1e6, out_ualpha: gap ? null : (i % 3) * 1e6, partial: i === (a.days || 14) - 1 }; }) }),
    mcp_proof_worth: () => ({ ok: true, unit: 'ualpha', proofs: {
      '5-31': { task_type: 'MINE', owner: '1-194', owner_name: 'Meridian', owner_dark: false, victim: null, planet: null, payoff: { of: 3, step: 2, gives: 'ore', worth_ualpha: 333333 } },
      '5-44': { task_type: 'MINE', owner: '1-907', owner_name: 'Marrow', owner_dark: true, victim: null, planet: null, payoff: { of: 3, step: 2, gives: 'ore', worth_ualpha: 333333 } },
      '5-32': { task_type: 'REFINE', owner: '1-194', owner_name: 'Meridian', owner_dark: false, victim: null, planet: null, payoff: { of: 6, step: 4, gives: 'alpha', worth_ualpha: 166666 } },
      '2-8812': { task_type: 'RAID', owner: '1-194', owner_name: 'Meridian', owner_dark: false, victim: '1-907', victim_name: 'Marrow', planet: '2-8812', payoff: { prize_ore: 212, worth_ualpha: 212000000 } },
      '5-60': { task_type: 'BUILD', owner: '1-194', owner_name: 'Meridian', owner_dark: null, victim: null, planet: null, payoff: { struct_type: 'Starfighter' } },
      '5-29': { task_type: 'MINE', owner: '1-194', owner_name: 'Meridian', owner_dark: false, victim: null, planet: null, payoff: { of: 3, step: 2, gives: 'ore', worth_ualpha: 333333 } } } }),
    mcp_guild_raiders: a => ({ ok: true, guild_id: a.guild, from_ms: now - 7 * DAY, now_ms: now,
      raiders: a.guild === '0-12' ? [{ player_id: '1-2788', name: 'Kestrel', raids: 6, landed: 4, ore: 212, last_ms: now - 3 * 3600000 }, { player_id: '1-3366', name: null, raids: 3, landed: 1, ore: 96, last_ms: now - 2 * DAY }] : [] }),
  });
})();

/* ── R3: Energy backend gaps (app round 5): the grant-on-object act beside the signers' acts, and the energy chart source. ── */
(function () {
  'use strict';
  const prev = window.__FIX__.mcp_chain_act_preview;
  window.__FIX__.mcp_chain_act_preview = a => (a && a.act === 'object_grant_rights'
    ? { ok: true, act: a.act, title: 'Grant rights', verb: 'GRANT', tone: 'primary', rows: [['ON', a.args.object, ''], ['PLAYER', a.args.player, ''], ['NOW', 'none', ''], ['AFTER', 'provider open', 'warning']], problems: [], warnings: [],
      signs_as: { held: true, label: 'You', id: '1-194', index: 0, kind: 'primary', via: 'owner', words: 'You · 1-194' }, messages: [{ type_url: '/structs.structs.MsgPermissionGrantOnObject', payload: a.args }], review_key: 'e'.repeat(64) }
    : typeof prev === 'function' ? prev(a) : prev);
  /* charts.rs `energy`: power 'p' per slot, null before the first reading; 'earned' a day. Rooms override by subject. */
  if (!window.__FIX__.terminal_chart_series) window.__FIX__.terminal_chart_series = a => {
    const n = a.points || 24, s = (a.series || [])[0] || {}, step = (a.windowS * 1000) / n;
    const values = Array.from({ length: n }, (_, i) => (s.metric === 'earned' ? (i < 2 ? null : 1000000 * (i + 1)) : i < n / 4 ? null : 1000000 + 100000 * (i % 5)));
    return { start_ms: Date.now() - a.windowS * 1000, end_ms: Date.now(), step_ms: step, series: [{ source: s.source, metric: s.metric, subject: s.subject, unit: s.metric === 'earned' ? 'ualpha' : 'power', label: s.metric, values, samples: n, last: values[n - 1] }] };
  };
})();

/* ── G2: recorded reads (app round 5): mcp/join_record.rs `mcp_entry_stayed` and mcp_devices' `activity` (device_activity.rs).
   Absent readings are null, never 0. ── */
(function () {
  'use strict';
  const now = Date.now(), DAY = 86400000, today = Math.floor(now / DAY) * DAY;
  const t = (joined, stayed, left, unread, pct) => ({ joined, stayed, left, unread, pct });
  /* 0-1: recorded long enough (the indexer reached 14 days back); 0-16: recording began two days ago. */
  window.__FIX__.mcp_entry_stayed = a => (a.guildId === '0-16'
    ? { ok: true, guild_id: '0-16', from_ms: now - 2 * DAY, since_ms: now - 2 * DAY, covered: { d7: false, d14: false }, entry_substation_id: '4-160',
      stations: [{ station: '4-160', entry: true, d7: t(3, 2, 0, 0, null), d14: t(3, 2, 0, 0, null) }], unplaced: { d7: 0, d14: 0 }, replicants_left_out: 0, active_days: 7 }
    : { ok: true, guild_id: a.guildId || '0-1', from_ms: now - 14 * DAY, since_ms: now - 3 * DAY, covered: { d7: true, d14: true }, entry_substation_id: '4-9',
      stations: [{ station: '4-8', entry: false, d7: t(9, 7, 1, 0, 78), d14: t(12, 8, 2, 0, 67) }, { station: '4-9', entry: true, d7: t(22, 9, 6, 0, 41), d14: t(40, 15, 11, 1, 38) },
        { station: '4-70', entry: false, d7: t(0, 0, 0, 0, null), d14: t(1, 0, 1, 0, 0) }], unplaced: { d7: 2, d14: 5 }, replicants_left_out: 180, active_days: 7 });
  /* Each device's last 14 days: used, quiet (observed, not used) or not observed (null: a gap, never a zero). */
  const strip = pattern => ({ span_days: 14, since_ms: today - 9 * DAY,
    days: Array.from({ length: 14 }, (_, i) => { const c = pattern[i]; return { start_ms: today - (13 - i) * DAY, used: c === '.' ? null : c !== '0', uses: c === '.' ? null : Number(c) }; }) });
  const strips = { structs1primary000000000000000000000000000: strip('.....1102310021'.slice(1)), structs1phone0000000000000000000000000000: strip('.....100000.010'.slice(1)) };
  const devices = window.__FIX__.mcp_devices;
  window.__FIX__.mcp_devices = a => { const v = JSON.parse(JSON.stringify(typeof devices === 'function' ? devices(a) : devices));
    for (const d of v.addresses || []) d.activity = strips[d.address] || { span_days: 14, since_ms: today, days: Array.from({ length: 14 }, (_, i) => ({ start_ms: today - (13 - i) * DAY, used: null, uses: null })) };
    return v; };
})();

/* ── Z2 (app round 5): guild_command.rs mcp_rally_answer_as / mcp_rally_claim_as — a rally answered and its target
   claimed as the account a Comms session key names (`0-16#1-5124`); the answer says who it spoke as. ── */
(function () {
  'use strict';
  const F = window.__FIX__, who = key => String(key || '').split('#')[1] || null;
  if (!F.mcp_rally_answer_as) F.mcp_rally_answer_as = a => ({ ok: true, guild: String(a.guild_id || '').split('#')[0], event_id: a.event_id, answer: a.answer, as: who(a.guild_id), session_key: a.guild_id });
  if (!F.mcp_rally_claim_as) F.mcp_rally_claim_as = a => (a.release ? { ok: true, released: true, as: who(a.guild_id), session_key: a.guild_id }
    : { ok: true, claim: { player: who(a.guild_id), name: who(a.guild_id) }, as: who(a.guild_id), session_key: a.guild_id });
})();

/* ── AS (app round 8): mcp/siege_plan.rs `mcp_siege_plan` — a shut planet's siege for our lead. THRESH 2-8851 of GRIMSBY
   1-8851 by default (any planet answers in its shape): their Command Ship home and online in land, Tank 5-2219 (1/3) and
   Tank 5-2231 soak in that order, Pursuit Fighter 5-2240 stands in air and only counters; our Battleship from space
   takes 6 shots of 5 charge and draws no counter. Absent readings are null, never 0. Rooms override it. ── */
(function () {
  'use strict';
  if (window.__FIX__.mcp_siege_plan) return;
  const g = (id, type, ambit, hp, max, o) => Object.assign({ struct_id: id, type_name: type, ambit, health: hp, max_health: max, online: true, blocks: false, order: null, why_not: null, counters: false, counter: 0, counter_reaches: [] }, o || {});
  const shot = (n, at, hit, type, soaked, b, a) => ({ n, at_blocks: at, at_seconds: at * 6, hit, type_name: type, soaked, health_before: b, health_after: a, destroyed: a === 0, back: 0 });
  window.__FIX__.mcp_siege_plan = a => ({
    planet_id: a.planetId, owner: '1-8851', shield: 88, ore: 610, block_start_raid: 0, height: 2612440, tip: 2612440, open: false, why_open: null,
    their_cmd: { struct_id: '5-2207', type_name: 'Command Ship', ambit: 'land', health: 6, max_health: 6, online: true, home: true, fleet_id: '9-8851', counter_reaches: ['land'] },
    their_charge: 4,
    guards: [g('5-2219', 'Tank', 'land', 1, 3, { blocks: true, order: 1, counter_reaches: ['land'] }), g('5-2231', 'Tank', 'land', 3, 3, { blocks: true, order: 2, counter_reaches: ['land'] }),
      g('5-2240', 'Pursuit Fighter', 'air', 3, 3, { why_not: 'ambit', counter_reaches: ['air'] })],
    lead: { player_id: a.lead || '1-2917', fleet_id: '9-2917', home: '2-9001', at_home: true, charge: 5, cmd: { struct_id: '5-2918', type_name: 'Command Ship', ambit: 'air', health: 6, max_health: 6, online: true } },
    reaches: true,
    shooter: { struct_id: '5-2920', type_name: 'Battleship', ambit: 'space', health: 3, weapon: 'primary', weapon_name: 'unguidedWeaponry', damage: 2, shots: 1, charge: 5, control: 'unguided', armour_piercing: true, blockable: true, counterable: true, reaches: ['land', 'water'], hit_chance: 1, certain: true },
    shots: [shot(1, 2, '5-2219', 'Tank', true, 1, 0), shot(2, 7, '5-2231', 'Tank', true, 3, 1), shot(3, 12, '5-2231', 'Tank', true, 1, 0), shot(4, 17, '5-2207', 'Command Ship', false, 6, 4), shot(5, 22, '5-2207', 'Command Ship', false, 4, 2), shot(6, 27, '5-2207', 'Command Ship', false, 2, 0)],
    shots_total: 6, expected_shots: 6, kills: true, charge_total: 30, kill_blocks: 27, kill_seconds: 162, counters_first_shot: 0, counters_total: 0, attacker_dies_at_shot: null,
    others: [{ struct_id: '5-2931', type_name: 'Stealth Bomber', ambit: 'air', weapon: 'primary', shots: 6, charge: 5, kills: true, back_per_shot: 1, dies_at_shot: null },
      { struct_id: '5-2933', type_name: 'Tank', ambit: 'land', weapon: 'primary', shots: 9, charge: 3, kills: true, back_per_shot: 3, dies_at_shot: 1 }],
    their_answer: { struct_id: '5-2240', type_name: 'Pursuit Fighter', ambit: 'air', health: 3, shots: 3, charge: 3, kills: true, kill_blocks: 8, kill_seconds: 48, back_per_shot: 3, dies_at_shot: 1, target: '5-2918' },
    rebuild: { range: 200, build_charge: 1, blocks_range: [20, 40], seconds_range: [120, 240], basis: 'our_rate' },
    proof: { range: 88, blocks_range: [8, 17], seconds_range: [45, 100], seconds_p50: 70, basis: 'our_rate' },
    seized_seconds_range: [207, 262], rebuilt_seconds_range: [282, 402],
    exposed: { planet: '2-9001', ore: 912, seconds_range: [213, 268], at_home: true },
    signs: 'FleetMove', our_rate_hps: 5e7, secs_per_block: 6, age_ms: 40000, read_at_ms: Date.now(),
  });
})();
