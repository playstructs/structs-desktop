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
  Object.assign(window.__FIX__, {
    desktop_account_context: { player_id: '1-194', name: 'You', guild_id: '0-1', guild_name: 'Orbital Hydro', planet_id: '2-223' },
    /* Real shapes: see src-tauri needs-you rows and mcp_health's chain part. */
    mcp_needs_you: { count: 1, rows: [{ key: 'raid-no-cmd', kind: 'order_blocked', room: 'armada', subject: 'raid', title: 'Raid has no Command Ship', reason: '16 raiders', plan: null, since_ms: 1797000000000, scope: 'armada' }], status: [] },
    mcp_health: { chain: { live_head: 2612440 } },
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
