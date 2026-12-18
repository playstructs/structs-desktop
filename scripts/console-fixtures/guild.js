/* Sample data for the Guild room. You are 1-194, rank 3 in Orbital Hydro 0-1 (owner Sable 1-12).
 * Shapes follow src-tauri: terminal_guild_admin_overview / _preview / terminal_guild_admin (mcp/guild_admin.rs),
 * terminal_guild_members (mcp/terminal.rs), terminal_guild_inbox / _door / _membership (mcp/guild_membership.rs),
 * mcp_guild_command and the rally, plan, priority and ladder acts (mcp/guild_command.rs), matrix_rally_post
 * (matrix/ping.rs), terminal_found_plan_* (mcp/guild_founding.rs), terminal_rank_* (mcp/guild_economy.rs),
 * terminal_guild_banks / _bank_history / _bank_redeem (mcp/terminal.rs), mcp_alpha_stores (mcp/industry.rs),
 * mcp_ticket_preview / _sign (mcp/ticket_acts.rs), mcp_signer_for / mcp_held_guilds (mcp/signer.rs),
 * mcp_inventory (tools/board_pages.rs), mcp_send_lookup (mcp/recipient.rs), mcp_diplomacy (mcp/diplomacy.rs),
 * mcp_war_targets (mcp/war.rs), mcp_config_set combat_lists (mcp/combat_lists.rs), terminal_guild_bank_quote / _convert
 * (mcp/guild_admin.rs `bank`, mcp/terminal.rs), mcp_founders / mcp_founder_label (mcp/founders.rs).
 * As on the live chain, a guild's own record carries no name (`chain_name` ""): the name is the directory's, and the
 * overview answers it in `name`. A founder account of yours (Ashfall Ops 1-5124) owns North Ring 0-16; another
 * (Paul-Sanders 1-14674) owns 우주상사 0-22, whose name the pixel face cannot draw. */
(function () {
  'use strict';
  const now = Date.now(), ROOM = '!oh:structs.test', USER = '@you:structs.test', ME = '1-194', G = '0-1';
  const copy = v => JSON.parse(JSON.stringify(v));
  const signer = { label: 'You', id: ME, index: 0, kind: 'primary', right: 'Mint, Treasury', via: 'rank', words: 'You · 1-194 · Treasury · Orbital Hydro rank 3' };

  /* guild_admin.rs `levers`: every guild-side action, whether the chain lets the signer pull it, and the state word when not. */
  const LEVERS = ['invite', 'invite_revoke', 'approve', 'deny', 'kick', 'set_rank', 'grant_admin', 'revoke_admin', 'entry_rank', 'entry_substation', 'join_minimum', 'bypass_request', 'bypass_invite', 'endpoint',
    'name', 'rank_sale', 'convert_in_fee', 'convert_out_fee', 'primary_reactor', 'owner', 'pfp', 'rank_permission', 'rank_permission_revoke', 'join_proxy', 'grant', 'revoke'];
  const levers = shut => Object.fromEntries(LEVERS.map(a => [a, Object.prototype.hasOwnProperty.call(shut, a) ? { ok: false, why: shut[a] } : shut['*'] ? { ok: false, why: shut['*'] } : { ok: true, why: null }]));
  const FOUNDER = { label: 'Ashfall Ops', id: '1-5124', index: 3015, kind: 'founder', right: 'Admit', via: 'guild_owner', words: 'Ashfall Ops · 1-5124 · your founder account · Admit' };
  const FOUNDER2 = { label: 'Paul-Sanders', id: '1-14674', index: 3009, kind: 'founder', right: 'Admit', via: 'guild_owner', words: 'Paul-Sanders · 1-14674 · your founder account · Admit' };
  const guilds = {
    '0-1': {
      ok: true, guild_id: G, name: 'Orbital Hydro', chain_name: '', owner: '1-12',
      signed_as: { as: 'primary', player_id: ME, address: 'structs1you', founder: false },
      /* You hold admin and membership directly: the admin levers and the door are yours, the rest are not. */
      levers: levers({ name: 'needs update', pfp: 'needs update', endpoint: 'needs endpoint', join_minimum: 'needs join rules', bypass_request: 'needs join rules', bypass_invite: 'needs join rules', entry_substation: 'needs entry substation', owner: 'owner only' }),
      names: { '1-12': 'Sable', '1-61': 'Tern', [ME]: 'You', '1-2155': 'Lorraine-Hamilton', '1-1985': 'Cheryl-Ashworth', '1-73': 'Reginald-Bennett-Longname' }, endpoint: 'https://oh.structs.test/guild.json', pfp: '',
      entry_rank: 101, entry_substation_id: '4-9', primary_reactor_id: '3-1', join_minimum: '18446744073709551615',
      bypass_by_request: 'permissioned', bypass_by_invite: 'permissioned', convert_in_fee: '0.010000000000000000', convert_out_fee: '0.050000000000000000',
      rank_sale: { base_price: '25000000', step_increase: '1000000', minimum_rank: '50', join_enabled: false },
      member_count: 5078,
      /* The live guild's shape (round 3): fifteen officers and ten admins, some with no name on chain, one with the longest callsign. */
      officers: [{ player_id: '1-12', rank: 1 }, { player_id: '1-61', rank: 3 }, { player_id: ME, rank: 3 }].concat(['1-7', '1-73', '1-2155', '1-1985', '1-301', '1-302', '1-303', '1-304', '1-305', '1-306', '1-307', '1-308'].map((id, i) => ({ player_id: id, rank: 4 + i }))),
      grants: [{ player_id: '1-12', bits: '262656', labels: ['membership', 'provider open'], admin: false, owner: true }, { player_id: '1-61', bits: '2', labels: ['admin'], admin: true, owner: false }, { player_id: ME, bits: '514', labels: ['admin', 'membership'], admin: true, owner: false }]
        .concat(['1-107', '1-2', '1-73', '1-7', '1-2155', '1-1985', '1-301'].map(id => ({ player_id: id, bits: '2', labels: ['admin'], admin: true, owner: false })),
          ['1-10', '1-1', '1-9'].map(id => ({ player_id: id, bits: '512', labels: ['membership'], admin: false, owner: false }))),
      rank_grants: [{ rank: 3, bits: '16777216', labels: ['names and pictures'], stale_admin: false }],
      permission_coverage: { direct: true, rank: true, applications: true, direct_error: null, rank_error: null, applications_error: null },
      pending: [{ guild_id: G, player_id: '1-5102', kind: 'request', status: null, proposer: '1-5102', substation_id: '', mine: false }],
      me: { player_id: ME, member: true, rank: 3, owner: false, direct_bits: ['admin', 'membership'], rank_bits: ['names and pictures'], admin: true, key_bits: ['play', 'admin', 'membership'] },
    },
    /* North Ring, read as its founder: the owner, every lever open but the invites the guild has closed. */
    '0-16': {
      ok: true, guild_id: '0-16', name: 'North Ring', chain_name: 'North Ring', owner: '1-5124', endpoint: 'https://northring.structs.test/guild.json', pfp: '', entry_rank: 101, entry_substation_id: '4-160', primary_reactor_id: '3-1',
      signed_as: { as: 'ashfall-ops', player_id: '1-5124', address: 'structs1ashfall', founder: true },
      levers: levers({ invite: 'invites closed', invite_revoke: 'invites closed' }), names: { '1-5124': 'Ashfall Ops' },
      join_minimum: '5000000', bypass_by_request: 'member', bypass_by_invite: 'closed', convert_in_fee: '0.000000000000000000', convert_out_fee: '0.000000000000000000',
      rank_sale: { base_price: '0', step_increase: '0', minimum_rank: '0', join_enabled: false }, member_count: 4, officers: [{ player_id: '1-5124', rank: 1 }],
      grants: [{ player_id: '1-5124', bits: '17166862', labels: ['admin', 'update', 'delete', 'membership', 'token burn', 'token mint', 'endpoint', 'join rules', 'entry substation', 'provider open', 'names and pictures'], admin: true, owner: true },
        { player_id: '1-5130', bits: '512', labels: ['membership'], admin: false, owner: false }],
      rank_grants: [{ rank: 5, bits: '8192', labels: ['token mint'], stale_admin: false }],
      permission_coverage: { direct: true, rank: true, applications: true, direct_error: null, rank_error: null, applications_error: null }, pending: [],
      me: { player_id: '1-5124', member: true, rank: 1, owner: true, direct_bits: ['admin', 'update', 'membership'], rank_bits: [], admin: true, key_bits: ['play', 'admin', 'update', 'membership'] },
    },
    '0-7': {
      ok: true, guild_id: '0-7', name: 'Tidewright', chain_name: '', owner: '1-700', levers: levers({ '*': 'not a member' }), names: { '1-700': 'Mole' },
      signed_as: { as: 'primary', player_id: ME, address: 'structs1you', founder: false }, endpoint: '', pfp: '', entry_rank: 101, entry_substation_id: '4-70', primary_reactor_id: '3-2',
      join_minimum: '0', bypass_by_request: 'member', bypass_by_invite: 'permissioned', convert_in_fee: '0.000000000000000000', convert_out_fee: '0.020000000000000000',
      rank_sale: { base_price: '25000000', step_increase: '1000000', minimum_rank: '90', join_enabled: true }, member_count: 1204, officers: [{ player_id: '1-700', rank: 1 }], grants: [], rank_grants: [],
      permission_coverage: { direct: true, rank: true, applications: true, direct_error: null, rank_error: null, applications_error: null }, pending: [],
      me: { player_id: ME, member: false, rank: null, owner: false, direct_bits: [], rank_bits: [], admin: false, key_bits: ['play'] },
    },
  };

  const m = (id, name, rank, headroom, quiet, o) => Object.assign({ player_id: id, name, tag: 'OH', pfp: null, last_action_block: 2612440 - quiet, quiet_blocks: quiet,
    online: headroom >= 0, headroom_mw: headroom, power_height: 2612440, fleet_id: '9-' + id.slice(2), rank, substation_id: '4-9', planet_id: '2-' + id.slice(2), under_attack: null }, o || {});
  const members = [
    m('1-12', 'Sable', 1, 500000, 2, { substation_id: '4-8' }),
    m('1-61', 'Tern', 3, 320000, 4, { substation_id: '4-8' }),
    m(ME, 'You', 3, 166000, 0, { planet_id: '2-223', armada: 182, raiders: 16, in_sync: true, cluster: { guild: 41 } }),
    m('1-322', 'Ilex', 50, 50000, 9),
    m('1-907', 'Marrow', 50, 50000, 140, { planet_id: '2-8812', under_attack: { by: '1-2788', by_name: 'Kestrel', fleet: '9-2788', home: '2-5851', planet: '2-8812', observed_ms: now - 220000 } }),
    /* The longest callsign on the live roster, raided: its planet reads "LORRAINE-HAMILTON'S PLANET". */
    m('1-1560', 'Lorraine-Hamilton', 50, 12000, 700, { under_attack: { by: '1-3004', by_name: 'Grell', fleet: '9-3004', home: '2-6100', planet: '2-1560', observed_ms: now - 60000 } }),
    m('1-702', 'Cairn', 101, 5000, 60),
    m('1-3310', 'Brine', 101, -3000, 34000),
    m('1-4127', 'Dross', 101, 5000, 51000),
    m('1-455', 'Halcyon', 101, 5000, 150000),
    m('1-5200', 'Osier', 101, 5000, 88),
    /* Not in the perception snapshot: no power, rank or raid reading at all. */
    { player_id: '1-5300', name: 'Pell', tag: 'OH', pfp: null, last_action_block: null, quiet_blocks: null },
  ];

  const frame = { v: 1, kind: 'rally', raid: { planet: '2-8812', member: '1-907', attacker: '1-2788', fleet: '9-2788' }, home: '2-5851', asks: ['raid', 'contribute', 'watch'], direct: false, note: 'Kestrel is on Ashfall. His home is open.' };
  const closedFrame = { v: 1, kind: 'rally', raid: { planet: '2-322', member: '1-322', attacker: '1-3004', fleet: '9-3004' }, home: null, asks: ['watch'], direct: false, note: '' };
  const payoff = { event_id: '$r0', room_id: ROOM, member: '1-322', attacker: '1-3004', planet: '2-322', fleet: '9-3004', from_ms: now - 4 * 3600000, to_ms: now - 3 * 3600000,
    outcome: { word: 'repelled', kept_ore: 640, taken_ore: null, taker: null, hulls_lost: null, hours_erased: null, contest: null, at_ms: now - 3 * 3600000 },
    answers: { defending: 1, raiding: 0, contributing: 4, cant: 2 }, answered: 7, named: [{ key: ':contributing:', names: ['Tern', 'Wren'] }] };
  const planLines = [
    { loop: 'Patrol', words: 'Cinder Works 0-12 · Rival · Patrol hunts them first · their replicants', line: { kind: 'guild_standing', guild: '0-12', name: 'Cinder Works', standing: 'rival' } },
    { loop: 'Raid', words: 'leave players under 1,000 ore', line: { kind: 'raid_floor', min_ore: 1000 } },
    { loop: 'Cluster work', words: 'up to 30% spare · the guild\'s priority first', line: { kind: 'cluster_cap', cap_pct: 30 } },
  ];
  const adopt = { version: 3, changes: 2, applies: 3, total: 3, label: 'Adopt 2 settings', lines: [
    Object.assign({ index: 0, applies: { state: 'change', words: 'Patrol\'s hunt list: + Cinder Works first · their replicants' } }, planLines[0]),
    Object.assign({ index: 1, applies: { state: 'already', words: 'already yours: 1,000' } }, planLines[1]),
    Object.assign({ index: 2, applies: { state: 'change', words: 'Cluster work: 100% → 30% spare' } }, planLines[2]),
  ] };
  const priorityItems = [
    { task: 'refine', player: '1-61', object: '5-3', ore: 880, set_by: '1-12', at_ms: now - 3600000, from_epoch: 43190, until_ms: now + 7200000 },
    { task: 'mine', player: '1-322', set_by: '1-12', at_ms: now - 1800000, from_epoch: 43192 },
    { task: 'mine', player: '1-907', set_by: ME, at_ms: now - 600000, from_epoch: 43194 },
  ];
  const command = {
    guild: G, tip: 2612440,
    draft: [
      { loop: 'Patrol', words: 'Cinder Works 0-12 · Rival · Patrol hunts them first · their replicants', line: planLines[0].line, new: false },
      { loop: 'Raid', words: 'Kestrel 1-2788 · Rival until Dec 18 · Raid takes Rivals first', line: { kind: 'player_rival', player: '1-2788', name: 'Kestrel', guild: null, until_ms: now + 7 * 86400000 }, new: true },
      { loop: 'Raid', words: 'leave players under 1,500 ore', line: { kind: 'raid_floor', min_ore: 1500 }, new: true },
    ],
    standings: 'Rivals 2 · 1 guild (Cinder Works) · 1 player (Kestrel) · Partners 1',
    audience: { needs_you: 212, room_only: 4866, members: 5078 },
    me: { player: ME, rank: 3, rights: { rally: true, direct: true, publish: true, set_ladder: false } },
    ladder: { set_ladder: 1, rally: 5, direct: 3, publish: 3, by: '1-12', at_ms: now - 86400000 },
    ladder_words: { rally: 'posting a rally: rank 5 and better', direct: 'directing the Cluster: rank 3 and better', publish: 'publishing: rank 3 and better' },
    owner: '1-12',
    rallies: [
      { event_id: '$r1', room_id: ROOM, poster: '1-61', poster_name: 'Tern', poster_rank: 3, at_ms: now - 200000, rally: frame, claim: null, closed: false, mine: null, my_answers: [],
        tally: { total: 14, keys: [{ key: ':contributing:', count: 9, names: ['Ilex', 'Sable', 'Tern'] }, { key: ':cant:', count: 3 }, { key: ':defending:', count: 2, names: ['Marrow'] }] } },
      { event_id: '$r0', room_id: ROOM, poster: '1-12', poster_name: 'Sable', poster_rank: 1, at_ms: now - 4 * 3600000, rally: closedFrame, claim: null, closed: true, mine: ':contributing:', my_answers: [':contributing:'],
        tally: { total: 7, keys: [{ key: ':contributing:', count: 4, names: ['Tern', 'Wren'] }, { key: ':cant:', count: 2 }, { key: ':defending:', count: 1, names: ['Ilex'] }] } },
    ],
    rally_outcome: null, rally_room_id: ROOM, rally_user_id: USER,
    priority: { items: priorityItems, asked: [{ task: 'mine', player: '1-702', set_by: '', at_ms: 0 }], by: '1-12', at_ms: now - 3600000 },
    plans: [
      { version: 2, by: '1-12', by_name: 'Sable', at_ms: now - 5 * 86400000, event_id: '$w2', room_id: ROOM, lines: [planLines[1]], adopt: { version: 2, lines: [], changes: 0, applies: 1, total: 1, label: 'Adopt 0 settings' }, my_response: 'adopted', reach: { adopted: 31, declined: 2, no_answer: null, of: null } },
      { version: 3, by: '1-12', by_name: 'Sable', at_ms: now - 86400000, event_id: '$w3', room_id: ROOM, lines: planLines, adopt, my_response: null, reach: { adopted: 17, declined: 3, no_answer: null, of: null } },
    ],
    answered: { 2: 'adopted' },
    log: [
      { at_ms: now - 200000, words: 'Tern rallied · Marrow\'s 2-8812', kind: 'rally' },
      { at_ms: now - 3 * 3600000, words: 'Rally · Grell on Ilex\'s 2-322 · repelled · kept 640 ore', kind: 'payoff', payoff },
      { at_ms: now - 86400000, words: 'Sable published War plan v3', kind: 'war_plan' },
    ],
  };

  const impact = { draw_mw: 141000, capacity_mw: 0, share_now_mw: 166000, share_after_mw: 250000, substation_after: '4-70', online_now: true, online_after: true };
  const inbox = {
    application_coverage: { complete: true, error: null }, player_id: ME, guild_id: G,
    invites: [
      { guild_id: '0-7', guild_name: 'Tidewright', join_type: 'invite', proposer: '1-700', substation_id: '', since: new Date(now - 3600000).toISOString(), impact },
      { guild_id: '0-9', guild_name: 'Dockside', join_type: 'invite', proposer: '1-1560', substation_id: '4-90', since: new Date(now - 7200000).toISOString(),
        impact: { draw_mw: 141000, capacity_mw: 0, share_now_mw: 166000, share_after_mw: 50000, substation_after: '4-90', online_now: true, online_after: false } },
    ],
    requests: [{ guild_id: '0-12', guild_name: 'Cinder Works', join_type: 'request', proposer: ME, substation_id: '', since: new Date(now - 2 * 86400000).toISOString(),
      impact: { draw_mw: 141000, capacity_mw: 0, share_now_mw: 166000, share_after_mw: 100000, substation_after: '4-120', online_now: true, online_after: false } }],
    history: [{ guild_id: '0-3', player_id: ME, join_type: 'request', status: 'denied', proposer: ME, created_at: new Date(now - 9 * 86400000).toISOString(), updated_at: new Date(now - 8 * 86400000).toISOString() }],
    history_error: null,
  };
  const policy = { label: 'application', minimum: '18446744073709551615', direct_open: false, request: 'permissioned', invite: 'permissioned', rank_join: false, entry_rank: 101, entry_substation: '4-9' };
  const membership = {
    guild_id: G, treasury: { alpha: 2400, tokens: 64000 }, token: { alpha_per_token: 0.068 }, owner: '1-12', policy,
    me: { player_id: ME, guild_id: G, member: true, owner: false, owns_own_guild: false, rank: 3, can_invite: true, can_answer: true, can_kick: true, can_set_rank: true },
    power: { substation: '4-9', connections: 3104, share_now_mw: 5000, share_after_mw: 4998, admitting: 1 },
    application_coverage: { complete: true, error: null },
    requests: [
      { player_id: '1-5102', name: 'Osprey', pfp: null, guild_id: null, rank: null, draw_mw: 5000, quiet_blocks: 12, join_type: 'request', proposer: '1-5102', substation_id: '', since: new Date(now - 7200000).toISOString() },
      { player_id: '1-5140', name: 'Flint', pfp: null, guild_id: '0-3', rank: '101', draw_mw: 4000, quiet_blocks: 900, join_type: 'request', proposer: '1-5140', substation_id: '4-8', since: new Date(now - 1200000).toISOString() },
    ],
    invites: [{ player_id: '1-6001', name: 'Reed', pfp: null, guild_id: null, rank: null, draw_mw: 3000, quiet_blocks: 40, join_type: 'invite', proposer: ME, substation_id: '', since: new Date(now - 86400000).toISOString() }],
    history: [], history_error: null,
  };

  const SUMMARY = { approve: 'Admit {p} to 0-1, connected to {s}', deny: 'Deny {p}\'s request to join 0-1', invite: 'Invite {p} to 0-1, connected to {s}', invite_revoke: 'Withdraw the invitation to {p}', kick: 'Remove {p} from 0-1',
    set_rank: 'Set {p} to rank {r} in 0-1', grant_admin: 'Grant admin on 0-1 to {p}', revoke_admin: 'Revoke admin on 0-1 from {p}', entry_rank: 'Set the entry rank of 0-1 to {r}',
    name: 'Rename {g} to {v}', pfp: 'Set {g}\'s picture', endpoint: '{g}\'s endpoint becomes {v}', join_minimum: 'Joining {g} directly needs {v} infused', bypass_request: 'Who may waive the stake minimum by request: {v}',
    bypass_invite: 'Who may waive the stake minimum by invite: {v}', entry_substation: 'New members of {g} connect to {v}', convert_in_fee: '{g}\'s fee for converting into its token: {v}', convert_out_fee: '{g}\'s fee for converting out of its token: {v}',
    rank_sale: '{g} sells ranks down to {v}', primary_reactor: '{g}\'s primary reactor becomes {v}', owner: 'Hand {g} to {p}: they own it, its vault and everything it owns; you keep only what they grant back',
    grant: '{p} may {v} on {g}', revoke: '{p} may no longer {v} on {g}', rank_permission: 'Members of {g} at rank {r} or better may {v} on {g}', rank_permission_revoke: 'No rank in {g} confers {v} on {g} any more',
    accept_invite: 'Accept the invitation to {g}', decline_invite: 'Decline the invitation to {g}', request_revoke: 'Withdraw your request to join {g}', request: 'Ask to join {g}', join: 'Join {g}' };
  function preview(a) {
    const args = a.args || {}, own = ['accept_invite', 'decline_invite', 'request_revoke', 'request', 'join'].includes(a.action);
    if (!SUMMARY[a.action]) throw 'unknown guild action \'' + a.action + '\'';
    const station = args.substation || '4-9';
    const value = args.name || args.endpoint || args.level || args.fee || args.reactor || (args.permissions || []).join(' + ') || (a.action === 'entry_substation' ? args.substation : a.action === 'join_minimum' ? args.amount : a.action === 'rank_sale' ? args.minimum_rank : '');
    /* `signer` names a founder this app holds: the act is then read and signed as that account. */
    const as = a.signer === '1-5124' ? { as: 'ashfall-ops', player_id: '1-5124', address: 'structs1ashfall', founder: true } : a.signer ? null : { as: 'primary', player_id: ME, address: 'structs1you', founder: false };
    if (!as) throw 'no founder labelled \'' + a.signer + '\'';
    const out = { ok: true, problems: [], warnings: [], signed_as: as, guild_id: a.guildId, action: a.action,
      summary: SUMMARY[a.action].replace('{p}', args.player).replace('{s}', station).replace('{r}', args.rank).replace(/\{g\}/g, a.guildId).replace('{v}', value), target: own || !args.player ? null : args.player,
      message: 'MsgGuild', payload: own ? { guildId: a.guildId, playerId: ME } : { guildId: a.guildId, playerId: args.player }, impact: null };
    if (a.action === 'approve' || a.action === 'invite') out.impact = { substation: station, connections: 3104, share_now_mw: 5000, share_after_mw: 4998, admitting: 1 };
    if (a.action === 'accept_invite') out.impact = (inbox.invites.find(i => i.guild_id === a.guildId) || {}).impact || null;
    if (a.action === 'kick' && args.player === '1-12') { out.ok = false; out.problems = ['1-12 owns 0-1; an owner cannot be removed']; }
    if (a.action === 'owner' && !as.founder) { out.ok = false; out.problems = ['only ' + a.guildId + '\'s owner can hand it over']; }
    if (a.action === 'accept_invite' && a.guildId === '0-9') out.warnings = ['you would be short of power on 4-90'];
    return out;
  }

  /* terminal_guild_banks: `tag` is the GUILD's tag (the directory's), `token_name` the token's own name from the denom registry. */
  const bank = { guild_id: G, name: 'Orbital Hydro', tag: 'OH', token_name: 'Hydro', logo: null, denom: 'uguild.0-1', collateral: 8200000000, collateral_exact: '8200000000', supply: 120000000000, supply_exact: '120000000000', ratio: 0.068 };
  const store = { guild_id: G, name: 'Orbital Hydro', owner: '1-12', owner_name: 'Sable', role: 'member', rank: 3, vault_ualpha: 2400000000, vault_tokens: '64000000000', token_denom: 'uguild.0-1', signs_as: Object.assign({ held: true }, signer),
    assets: [{ denom: 'ualpha', amount: '2400000000', sendable: true, display_name: 'Alpha', exponent: 6 }, { denom: 'uguild.0-1', amount: '64000000000', sendable: true, display_name: 'Hydro', exponent: 6 }] };
  function ticket(a) {
    const args = a.args || {};
    const base = { act: a.act, signs: [{ msg: a.act === 'mint' ? 'mint' : 'send', count: 1 }], signs_words: (a.act === 'mint' ? 'mint' : 'send') + ' 1 · 1 signature', signatures: 1, steps: [], built_at_block: 2612440, signs_as: signer, signs_as_list: [signer], signers: {} };
    if (a.act === 'mint') {
      const over = args.ualpha > 2400000000;
      return Object.assign(base, { plan: { label: 'Mint ' + args.amount_token / 1e6 + ' Hydro · ' + args.ualpha / 1e6 + 'g from the treasury', key: 'cmd-enter' },
        effect: [{ label: 'Orbital Hydro treasury', value: '2,400 → ' + (2400 - args.ualpha / 1e6).toLocaleString('en-US') + 'g' }, { label: 'Supply', value: '120,000 → ' + (120000 + args.amount_token / 1e6).toLocaleString('en-US') }, { label: 'Price', value: '0.068 → 0.066g per token', warn: true }] },
      over ? { refusal: { words: 'Mint not sent · ' + (args.ualpha / 1e6).toLocaleString('en-US') + 'g of 2,400g in the Orbital Hydro treasury', code: 'balance' } } : {});
    }
    if (a.act === 'fund') {
      const options = [{ id: ME, kind: 'vault', name: 'You', balance_ualpha: 2418000000, foreign: false, owner_name: null, can_pay: true, signs_as: Object.assign({ held: true }, signer) },
        { id: '0-16', kind: 'treasury', name: 'North Ring', balance_ualpha: null, foreign: false, owner_name: 'Sable', can_pay: false, none_held: { none_held: true, object: '0-16', who_can: '1-12', who_name: 'Sable', right: 'Treasury', words: 'needs Sable (Treasury on 0-16)' } }];
      return Object.assign(base, { plan: { label: 'Fund Orbital Hydro ' + (args.ualpha || 0) / 1e6 + 'g · from your vault', key: 'cmd-enter' }, effect: [{ label: 'Orbital Hydro treasury', value: '2,400 → ' + (2400 + (args.ualpha || 0) / 1e6) + 'g' }, { label: 'You', value: '2,418 → ' + (2418 - (args.ualpha || 0) / 1e6) + 'g' }],
        from: ME, can_pay: 1, options }, args.ualpha ? {} : { refusal: { words: 'Fund Orbital Hydro not sent · 0g', code: 'zero' } });
    }
    const to = (args.to || [])[0] || {};
    return Object.assign(base, { plan: { label: 'Send ' + to.amount / 1e6 + ' · ' + to.to + ' · from Orbital Hydro treasury', key: 'cmd-enter' }, effect: [{ label: 'Orbital Hydro treasury', value: '64,000 → ' + (64000 - to.amount / 1e6).toLocaleString('en-US') }, { label: 'Tern', value: '+' + to.amount / 1e6 }], balance: 64000000000 });
  }

  const combat = () => ({ grudges: [], priority_guilds: [], allies: ['0-7'], allied: [{ guild_id: '0-7', kind: 'ally', since_ms: now - 9 * 86400000 }], partners: [], rival_guilds: [{ guild_id: '0-12', label: 'Cinder Works', since_ms: now - 86400000 }], yours: [G],
    counts: { yours: 1, allies: 1, partners: 0, rivals: 1, rival_guilds: 1, rival_players: 0 }, protected_players: [] });
  const totals = (by, on, took, lost) => ({ raids_by: { landed: by, defeated: 0, left: 0, voided: 0, total: by }, raids_on: { landed: on, repelled: 0, left: 0, voided: 0, total: on }, ore_taken_g: took, ore_lost_g: lost, hulls_killed: 12, hulls_lost: 9,
    erased_blocks: { by_fire: 5400, dealt: 4200, their_own_act: 0, by_fire_words: '~9 h', dealt_words: '~7 h', their_own_act_words: null }, alpha_paid_out_ualpha: 0, alpha_paid_in_ualpha: 0 });
  const dipGuilds = [
    { guild_id: '0-12', totals: totals(38, 41, 1912, 2410), marks: [{ t_ms: now - 120000, guild: '0-12', side: 'on', kind: 'landed', count: 1, ours: '1-907', theirs: '1-2788', planet: '2-8812' }] },
    { guild_id: '0-9', totals: totals(3, 2, 640, 377), marks: [{ t_ms: now - 2 * 86400000, guild: '0-9', side: 'by', kind: 'landed', count: 1 }] },
    { guild_id: '0-20', totals: null, marks: [] },
    /* Real shapes: the longest guild name in the directory with five-figure tallies, a name in Hangul, and a guild the directory has no name for. */
    { guild_id: '0-31', totals: totals(1081, 62, 12345, 10987), marks: [{ t_ms: now - 3 * 86400000, guild: '0-31', side: 'by', kind: 'landed', count: 4 }] },
    { guild_id: '0-33', totals: totals(0, 2, 0, 5), marks: [] },
    { guild_id: '0-6', totals: totals(1, 0, 5, 0), marks: [] },
  ];

  /* diplomacy.rs `series`: one value a 6-hour slot over the fourteen days (null where there is no record: the first day). */
  const BINS = Array.from({ length: 56 }, (_, i) => Math.floor(now - 14 * 86400000 + i * 21600000));
  const series = id => { const k = { '0-12': [7, 9], '0-9': [2, 1], '0-31': [40, 36] }[id] || [0, 0];
    return { ore_taken: BINS.map((b, i) => (i < 4 ? null : (i * k[0]) % 61)), ore_lost: BINS.map((b, i) => (i < 4 ? null : (i * k[1]) % 53)) }; };
  const founding = { state: null };
  const foundPreview = c => {
    const short = c.name === 'Poor Guild';
    return { ok: !short, problems: short ? ['your vault holds 1.2g; founding needs 21.12g'] : [], warnings: [],
      issues: short ? [{ level: 'block', text: 'your vault holds 1.2g; founding needs 21.12g', fix: 'vault' }] : [{ level: 'warn', text: 'no guild server named: members find you by id', fix: 'signup' }],
      choices: Object.assign({ tag: (c.tag || 'DOCK'), members: 5, policy: 'application', hosting: 'none' }, c),
      founder: { player_id: ME, guild_id: G, rank: 3, owns: null, vault_ualpha: short ? '1200000' : '2418000000', replicants_stay: 182, draw_mw: 141000, capacity_mw: 0, spare_mw: 0, substation_now: '4-9', share_now_mw: 166000, moves: true, substation_after: 'new', share_after_mw: 16350000, online_after: true, unpowered_steps: 0, by_founder: false, primary: { guild_id: G, rank: 3, substation: '4-9', share_mw: 166000, draw_mw: 141000 }, founder_new: null },
      reactor: { id: '3-1', moniker: 'val', jailed: false, bonded: true, commission: 0.04, tokens: '1.2e12', guilds: [G], validator_fee: 0.05, website: '', owner: '1-1', infusers: 40, rank: 1, share: 0.3 }, reactors: [],
      substation: { choice: 'new', picked: null, options: [] },
      power: { members: c.members || 5, member_choices: [5, 10, 25, 50], p75_draw_mw: 2180000, headroom: 1.5, allocation_mw: 1000000, share_alone_mw: 900000, share_full_mw: 180000, infuse_ualpha: '19120000', route: c.power || 'personal', route_auto: !c.power, routes: {} },
      cost: { founding_ualpha: '2000000', burned_ualpha: '1000000', collateral_ualpha: '1000000', infuse_ualpha: '19120000', total_ualpha: '21120000' },
      treasury: { guild_id: '0-?', denom: 'uguild.0-?', vault_tokens: '1000000', collateral_ualpha: '1000000' }, policy: { actions: [] },
      steps: ['infuse', 'allocation', 'substation', 'found', 'policy'].map(id => ({ id, label: { infuse: 'Stake Alpha for power', allocation: 'Allocate power', substation: 'Build the entry substation', found: 'Found the guild', policy: 'Set who may join' }[id], status: 'pending', tx: '', error: '' })),
      guild_json: { guild: { schema_version: 1, id: '0-?', name: c.name, tag: c.tag } }, resuming: null };
  };

  Object.assign(window.__FIX__, {
    desktop_account_context: { player_id: ME, name: 'You', guild_id: G, guild_name: 'Orbital Hydro', wallet_address: 'structs1you' },
    mcp_roster: { rows: [{ player_id: ME, role: 'primary', name: 'You' }], read_at_ms: now, refreshed_at_ms: now, refreshing: false },
    mcp_profiles_get: { profiles: [], assignments: [] },
    terminal_guild_admin_overview: a => { const g = guilds[a.guildId || G]; if (!g) throw 'guild ' + a.guildId + ' not found'; return copy(g); },
    /* The bank's own quote (guild_admin.rs `bank::quote`): whole numbers, the fee rounded up. */
    terminal_guild_bank_quote: a => {
      const banks = window.__FIX__.terminal_guild_banks.banks, pool = id => { const b = banks.find(x => x.guild_id === id); if (!b || !b.collateral_exact || b.collateral_exact === '0') throw id + ' has no bank'; return [BigInt(b.collateral_exact), BigInt(b.supply_exact)]; };
      const rate = t => BigInt(t.replace('.', '')), fee = (r, n) => { const p = r * n, one = 10n ** 18n; return p / one + (p % one ? 1n : 0n); }, n = BigInt(a.amount), t = String;
      const g = guilds[a.guildId];
      if (a.act === 'redeem') { const [c, s] = pool(a.guildId), gross = n * c / s, f = fee(rate(g.convert_out_fee), gross); return { ok: true, act: a.act, guild_id: a.guildId, amount: t(n), collateral: t(c), supply: t(s), fee_rate: g.convert_out_fee, gross: t(gross), fee: t(f), net: t(gross - f) }; }
      if (a.act === 'convert') { const [c, s] = pool(a.guildId), f = fee(rate(g.convert_in_fee), n), net = n - f; return { ok: true, act: a.act, guild_id: a.guildId, amount: t(n), collateral: t(c), supply: t(s), fee_rate: g.convert_in_fee, fee: t(f), net_alpha: t(net), tokens_out: t(net * s / c) }; }
      if (a.act === 'convert_token') { const from = guilds[a.fromGuildId], [fc, fs] = pool(a.fromGuildId), gross = n * fc / fs, of = fee(rate(from.convert_out_fee), gross), bridge = gross - of, [c, s] = pool(a.guildId), f = fee(rate(g.convert_in_fee), bridge), net = bridge - f;
        return { ok: true, act: a.act, guild_id: a.guildId, from_guild_id: a.fromGuildId, amount: t(n), out: { fee_rate: from.convert_out_fee, gross: t(gross), fee: t(of), net: t(bridge) }, in: { fee_rate: g.convert_in_fee, fee: t(f), net_alpha: t(net) }, tokens_out: t(net * s / c) }; }
      throw 'unknown bank act \'' + a.act + '\'';
    },
    terminal_guild_bank_convert: a => ({ ok: true, guild_id: a.guildId, amount: a.amount, min_amount_token: a.minAmountToken, from_denom: a.fromDenom || null, signs_as: signer, tx: 'C0FFEE0011223344' }),
    terminal_guild_members: a => { if (a.guildId === '0-16') return { guild_id: a.guildId, height: 2612440, count: 2, dated: 2, members: [m('1-5124', 'Ashfall Ops', 1, 90000, 3, { substation_id: '4-160' }), m('1-5130', 'Quill', 101, 4000, 55, { substation_id: '4-160' })] };
      if (a.guildId !== G) return { guild_id: a.guildId, height: 2612440, count: 1, dated: 1, members: [{ player_id: '1-700', name: 'Mole', tag: 'TW', pfp: null, last_action_block: 2612400, quiet_blocks: 40 }] }; return { guild_id: G, height: 2612440, block_secs: 6, count: members.length, dated: members.length - 1, members: copy(members) }; },
    terminal_guild_membership: a => Object.assign(copy(membership), { guild_id: a.guildId }),
    terminal_guild_inbox: inbox,
    /* guild_membership.rs `doors`: invited by Tidewright and Dockside (the inbox), a request standing at Cinder Works,
       Kelp Row open by stake, every other guild by request. */
    terminal_guild_door: a => (a.guildId === G
      ? { guild_id: G, policy, me: membership.me, doors: [], infused: null, impact: null, pending_elsewhere: 1 }
      : { guild_id: a.guildId, policy: Object.assign({}, policy, { label: a.guildId === '0-19' ? 'open' : 'application', request: 'member', direct_open: a.guildId === '0-19', minimum: a.guildId === '0-19' ? '500000000' : policy.minimum, entry_substation: a.guildId === '0-7' ? '4-70' : '4-120', rank_join: a.guildId === '0-7' }),
        me: { player_id: ME, guild_id: G, member: false, owner: false, owns_own_guild: false, rank: null, can_invite: false, can_answer: false, can_kick: false, can_set_rank: false },
        doors: ['0-7', '0-9'].includes(a.guildId) ? [{ action: 'accept_invite', label: 'Accept invite', primary: true, enabled: true, why: null }, { action: 'decline_invite', label: 'Decline', primary: false, enabled: true, why: null }]
          : a.guildId === '0-12' ? [{ action: 'request_revoke', label: 'Withdraw request', primary: false, enabled: true, why: null }]
          : a.guildId === '0-19' ? [{ action: 'join', label: 'Join', primary: true, enabled: true, why: null }, { action: 'request', label: 'Ask to join', primary: false, enabled: true, why: null }]
          : [{ action: 'request', label: 'Ask to join', primary: true, enabled: true, why: null }, { action: 'rank', label: 'Buy a rank', primary: false, enabled: false, why: 'rank sale is closed to non-members' }], infused: null, impact: copy(impact), pending_elsewhere: 1 }),
    terminal_guild_admin_preview: preview,
    terminal_guild_admin: a => { const p = preview(a); if (!p.ok) throw 'refused: ' + p.problems.join('; '); return { ok: true, signed_as: p.signed_as, summary: p.summary, preview: p, tx: 'A1B2C3D4E5F60718293A' }; },
    terminal_rank_quote: a => (a.targetRank < 50
      ? { ok: false, refusal: 'rank ' + a.targetRank + ' is not for sale: the best rank sold is 50', guild_id: a.guildId, member: true, current_guild_id: G, current_rank: 3, entry_rank: 101, minimum_rank: 50, target_rank: a.targetRank, price: '0', denom: 'uguild.' + a.guildId, denom_info: null, balance: '4200000000', kind: 'rank_purchase' }
      : { ok: true, refusal: null, guild_id: a.guildId, member: true, current_guild_id: G, current_rank: 101, entry_rank: 101, minimum_rank: 50, target_rank: a.targetRank, price: '25000000', denom: 'uguild.' + a.guildId, denom_info: null, balance: '4200000000', kind: 'rank_purchase' }),
    terminal_rank_purchase: a => ({ ok: true, quote: {}, max_price: a.maxPrice, tx: '(pending)' }),
    terminal_tearsheet: a => ({ kind: 'guild', id: a.id, height: 2612440, board: { guild_id: a.id, name: a.id === '0-7' ? 'Tidewright' : 'Guild', logo: null, members: 1204, alpha: 40000000000, planets_complete: 311 }, members_in_snapshot: 1204, guild: {}, power: {}, planets: {} }),
    desktop_guild_mark: null,
    mcp_held_guilds: { guilds: [{ guild_id: '0-16', name: 'North Ring', signs_as: FOUNDER }, { guild_id: '0-22', name: '우주상사', signs_as: FOUNDER2 }] },
    mcp_founders: { ok: true, unlabelled: 1, founders: [
      { label: 'ashfall-ops', player_id: '1-5124', name: 'Ashfall Ops', index: 3015, address: 'structs1ashfall0000000000000000000000000000', guild_id: '0-16', guild_name: 'North Ring', founding: null },
      { label: null, player_id: '1-14674', name: 'Paul-Sanders', index: 3009, address: 'structs1paul00000000000000000000000000000000', guild_id: '0-22', guild_name: '', founding: null }] },
    mcp_founder_label: a => { if (!/^[a-z0-9-]{2,32}$/.test(a.label)) throw 'a label is 2 to 32 letters, digits or dashes'; return { ok: true, founder: { as: a.label, player_id: a.founder, address: 'structs1x', founder: true } }; },
    terminal_substations: { owner: ME, substations: [{ id: '4-160', owner: '0-16', name: 'NR Entry', capacity_mw: 400000, share_mw: 100000, connection_count: 4, dark: 0 }, { id: '4-8', owner: G, name: 'OH Elites', capacity_mw: 9000000, share_mw: 500000, connection_count: 18, dark: 0 }, { id: '4-9', owner: G, name: 'OH Entry', capacity_mw: 15000000, share_mw: 5000, connection_count: 3104, dark: 1 }, { id: '4-300', owner: ME, name: '', capacity_mw: 100000, share_mw: 100000, connection_count: 1, dark: 0 }] },

    mcp_guild_command: a => { if (a.guild && a.guild !== G) throw 'Guild command reads the guild you serve in'; const c = copy(command); if (a.rallyEvent === '$r0') c.rally_outcome = copy(payoff); return c; },
    mcp_rally_answer: a => ({ ok: true, guild: G, event_id: a.eventId, answer: a.answer }),
    mcp_rally_claim: a => (a.release ? { ok: true, released: true } : { ok: true, claim: { player: ME, name: 'You' } }),
    matrix_rally_post: a => ({ posted: [{ event_id: '$new', room_id: ROOM }], rally: { v: 1, kind: 'rally', raid: { planet: a.planet, member: a.member, attacker: a.attacker, fleet: a.fleet }, home: a.home, asks: a.asks, direct: a.direct, note: a.words }, body: 'Rally · ' + a.planet, unconfirmed_direct: null, guild_id: G }),
    mcp_rally_activity: a => ({ planet_id: a.planetId, from_ms: a.fromMs, to_ms: a.toMs, page: 51, next_page: null, rows: [
      { time: '18:02:51', date: '2026-12-10', actor: '1-3004', target: '1-322', category: 'struct_attack', kind: 'combat', detail: 'Grell\'s Battleship hit Ilex\'s Tank for 2', block: 2611300, at_ms: now - 3.5 * 3600000, event_key: '["a",1]' },
      { time: '17:58:10', date: '2026-12-10', actor: '1-3004', target: null, category: 'fleet_arrive', kind: 'movement', detail: 'Fleet 9-3004 arrived', block: 2611250, at_ms: now - 3.6 * 3600000, event_key: '["a",2]' }] }),
    mcp_guild_priority_set: a => { const exp = (a.item.review && a.item.review.expected) || []; const items = a.item.positions ? a.item.positions.map(i => exp[i]) : a.undo ? a.item.items : [{ task: a.item.task, player: a.item.player, set_by: ME, at_ms: now, from_epoch: 43200 }].concat(exp); return { ok: true, event_id: '$p9', items, before: exp }; },
    mcp_war_plan_preview: a => { const p = command.plans.find(x => x.version === (a.version || 3)); if (!p) throw 'no matching War plan published'; return { plan: { room_id: ROOM, version: p.version, by: p.by, at_ms: p.at_ms, event_id: p.event_id, lines: p.lines.map(l => l.line) }, review: { player: ME, guild: G, event_id: p.event_id, room_id: ROOM, user_id: USER, answer: p.my_response }, adopt: copy(p.adopt), by_name: p.by_name }; },
    mcp_war_plan_adopt: a => ({ ok: true, changed: (a.lines || []).length, of: 3, words: 'adopted War plan v' + a.version, lines: (a.lines || []).map(i => planLines[i].words), doctrine_version: { v: 12 }, response_confirmed: true }),
    mcp_war_plan_decline: a => ({ ok: true, version: a.version, event_id: a.expected.event_id, declined: true, response_confirmed: true }),
    mcp_war_plan_publish: a => ({ ok: true, version: a.expected.previous_version + 1, event_id: '$w4', room_id: a.expected.room_id, guild: a.expected.guild, user_id: a.expected.user_id }),
    mcp_guild_ladder_set: a => ({ ok: true, event_id: '$l2', ladder: { set_ladder: 1, rally: a.rally, direct: a.direct, publish: a.publish } }),

    terminal_found_plan_get: () => ({ label: '', state: copy(founding.state), running: !!founding.state && founding.running === true, queued: false }),
    terminal_found_plan_preview: a => foundPreview(a.choices || {}),
    terminal_found_plan_start: a => { if (!founding.state) { const p = foundPreview(a.choices || {}); if (!p.ok) throw 'refused: ' + p.problems.join('; '); founding.state = { founder: ME, choices: p.choices, route: 'personal', reactor_id: '3-1', infuse_ualpha: 19120000, allocation_mw: 1000000, allocation_id: '', substation_id: '', guild_id: '', steps: p.steps.map((s, i) => Object.assign({}, s, i ? {} : { status: 'running' })), started_ms: now, updated_ms: now }; } founding.running = true; return { label: '', state: copy(founding.state), running: true, queued: false }; },
    terminal_found_plan_abandon: () => { founding.state = null; founding.running = false; return { ok: true }; },

    terminal_guild_banks: { at_ms: now, height: 2612440, banks: [bank, { guild_id: '0-7', name: 'Tidewright', tag: 'TIDE', logo: null, denom: 'uguild.0-7', collateral: 1000000000, collateral_exact: '1000000000', supply: 40000000000, supply_exact: '40000000000', ratio: 0.025 },
      { guild_id: '0-12', name: 'Cinder Works', tag: 'CW', logo: null, denom: 'uguild.0-12', collateral: null, collateral_exact: null, supply: null, supply_exact: null, ratio: null }, { guild_id: '0-9', name: 'Dockside', tag: 'DOCK', logo: null, denom: 'uguild.0-9', collateral: 0, collateral_exact: '0', supply: 0, supply_exact: '0', ratio: null },
      { guild_id: '0-16', name: 'North Ring', tag: 'NR', logo: null, denom: 'uguild.0-16', collateral: 1000000, collateral_exact: '1000000', supply: 1000000, supply_exact: '1000000', ratio: 1 },
      { guild_id: '0-33', name: '별빛상사', tag: null, logo: null, denom: 'uguild.0-33', collateral: null, collateral_exact: null, supply: null, supply_exact: null, ratio: null },
      { guild_id: '0-31', name: 'Celestine Sloth Society', tag: 'CSS', logo: null, denom: 'uguild.0-31', collateral: null, collateral_exact: null, supply: null, supply_exact: null, ratio: null },
      { guild_id: '0-22', name: '우주상사', tag: null, logo: null, denom: 'uguild.0-22', collateral: 1000000, collateral_exact: '1000000', supply: 1000000, supply_exact: '1000000', ratio: 1 }],
      history: { '0-1': [60, 62, 61, 64, 66, 65, 68, 70, 72, 71, 75, 78, 80, 82].map((v, i) => ({ ts_ms: now - (14 - i) * 2 * 86400000, height: 2600000 + i * 800, ratio: 0.068, collateral: v * 100000000, supply: 120000000000, vault_ualpha: 2400000000, members: 5078 })) } },
    terminal_guild_bank_history: a => ({ guild_id: a.guildId, denom: 'uguild.' + a.guildId, current_supply: 120000000000, current_supply_exact: '120000000000', series: a.guildId !== G ? [] : [
      { bucket: '2026-12-09T09:00:00Z', minted: 0, burned: -120000000, infused: 0, supply: 115000000000, minted_exact: '0', burned_exact: '-120000000', infused_exact: '0', supply_exact: '115000000000' },
      { bucket: '2026-12-10T11:00:00Z', minted: 5000000000, burned: 0, infused: 0, supply: 120000000000, minted_exact: '5000000000', burned_exact: '0', infused_exact: '0', supply_exact: '120000000000' }] }),
    mcp_alpha_stores: { guilds: [store] },
    mcp_ticket_preview: ticket,
    mcp_ticket_sign: a => ({ ok: true, key: a.act + '-1', result: { words: a.act === 'mint' ? 'Minted ' + a.args.amount_token / 1e6 + ' Hydro' : a.act === 'fund' ? 'Funded Orbital Hydro ' + a.args.ualpha / 1e6 + 'g' : 'Sent from Orbital Hydro treasury', block: 2612441, signed_at_block: 2612441 }, steps: [{ msg: 'send', done: true }] }),
    mcp_signer_for: Object.assign({ held: true }, signer, { right: null, via: 'owner', words: 'You · 1-194 · your vault' }),
    mcp_inventory: a => ({ player: { player_id: a.player, index: null, name: 'You', address: 'structs1you', vault_address: 'structs1vault', pfp_attrs: null }, assets: [
      { denom: 'ualpha', amount: 2418000000, amount_exact: '2418000000', sendable: true, base_name: 'μg Alpha', display_name: 'Alpha', exponent: 6, guild_id: '', guild_tag: '' },
      { denom: 'uguild.0-1', amount: 4200000000, amount_exact: '4200000000', sendable: true, base_name: 'uhydro', display_name: 'Hydro', exponent: 6, guild_id: G, guild_tag: 'OH' },
      { denom: 'uguild.0-7', amount: 900000000, amount_exact: '900000000', sendable: true, base_name: 'utide', display_name: 'Tide', exponent: 6, guild_id: '0-7', guild_tag: 'TW' },
      { denom: 'ore', amount: 310, sendable: false, display_name: 'Ore', base_name: 'g', exponent: 0, note: 'not transferable' }], bank_error: null, sendable_denoms: ['ualpha', 'uguild.0-1'] }),
    terminal_guild_bank_redeem: a => ({ ok: true, denom: a.denom, amount: a.amount, min_amount_alpha: a.minAmountAlpha, signs_as: signer, tx: 'FEEDBEEF00112233' }),
    mcp_send_lookup: a => (/^ter/i.test(a.query)
      ? { query: a.query, hits: [{ kind: 'player', id: '1-61', name: 'Tern', guild_id: G, guild_name: 'Orbital Hydro', pfp: null, vault: 'structs1ternvault', address: null, via: 'name', to: '1-61' }, { kind: 'player', id: '1-6100', name: 'Ternary', guild_id: '0-9', guild_name: 'Dockside', pfp: null, vault: 'structs1x', address: null, via: 'name', to: '1-6100' }] }
      : { query: a.query, hits: [], why: 'no player or guild is named ' + a.query }),

    mcp_diplomacy: a => ({ window: a.window || '14d', now_ms: now, from_ms: now - 14 * 86400000, bin_ms: 21600000, bins: [], block_ms: 6000, first_record_ms: now - 12.7 * 86400000, record_from_ms: now - 12.7 * 86400000, gap_until_ms: now - 12.7 * 86400000,
      ...(a.guild ? { bins: BINS } : {}), guilds: a.guild ? copy(dipGuilds.filter(g => g.guild_id === a.guild)).map(g => Object.assign(g, { series: series(g.guild_id) })) : copy(dipGuilds), lists: combat() }),
    mcp_war_targets: a => ({ rows: [
      { player: '1-2788', name: 'Kestrel', planet: '2-5851', guild: a.filter.guild, standing: 'rival', stored_ore: 912, shield: 3, defenders: 2, score: 61.3, window: { kind: 'cmd_offline', open: true, words: 'open · Command Ship offline' }, gate: { picked: true, blocked_by: null }, reach: { ambit: 'land', raiders: 3, of: 16 } },
      { player: '1-2790', name: 'Ember', planet: '2-8851', guild: a.filter.guild, standing: null, stored_ore: 310, shield: 9, defenders: 4, score: 22, window: { kind: 'absent', open: false, words: 'shut' }, gate: { picked: false, blocked_by: 'ore 310 · min 1,000' }, reach: { ambit: null, raiders: null, of: 16 } }],
      total: 27, page: a.page || 0, page_size: 25, pages: 2, sort: a.sort, counts: { raidable: 27, picked: 5, window_open: 8, rivals: 3 }, at_block: 2612440, scanned_at_ms: now - 240000, gaps: [] }),
    mcp_config_set: a => { const l = combat(), p = a.payload; l.rival_guilds = l.rival_guilds.filter(r => r.guild_id !== p.id); l.allied = l.allied.filter(r => r.guild_id !== p.id);
      if (p.standing === 'rival') l.rival_guilds.push({ guild_id: p.id, label: p.label }); else if (p.standing === 'ally' || p.standing === 'partner') l.allied.push({ guild_id: p.id, kind: p.standing }); return { ok: true, lists: l }; },
  });

  /* ── C (app round 5): the grid every guild page reads (mcp/power_grid.rs `mcp_grid_stations`), and the raided planet as
     it stands for FIRE and GUARD (mcp_raid_state → spectator.rs snapshot). ── */
  const OHG = { id: G, name: 'Orbital Hydro' }, TWG = { id: '0-7', name: 'Tidewright' };
  const gst = (id, o) => Object.assign({ id, name: null, owner: '', owner_name: null, closing: false, entry_of: [], load_mw: 0, connection_max_mw: 0, dark: 0, guild_count: 1, guilds: [] }, o,
    o.capacity_mw == null ? {} : { usable_mw: o.capacity_mw * 0.9 - (o.load_mw || 0), usable_total_mw: o.capacity_mw * 0.9, players_read: o.connections });
  Object.assign(window.__FIX__, {
    mcp_grid_stations: { ok: true, player_id: ME, sources: [], allocations: [], stations: [
      gst('4-9', { name: 'OH Entry', owner: G, owner_name: 'Orbital Hydro', entry_of: [OHG], capacity_mw: 15000000, share_mw: 5000, connections: 3104, drawn_mw: 13000000, dark: 1, guilds: [Object.assign({ members: 3100, dark: 1 }, OHG)] }),
      gst('4-8', { name: 'OH Elites', owner: G, owner_name: 'Orbital Hydro', capacity_mw: 9000000, share_mw: 500000, connections: 18, drawn_mw: 5700000, guilds: [Object.assign({ members: 18, dark: 0 }, OHG)] }),
      gst('4-70', { name: 'TW Entry', owner: '0-7', owner_name: 'Tidewright', entry_of: [TWG], capacity_mw: 250000000, share_mw: 250000, connections: 1188, drawn_mw: 139000000, guilds: [Object.assign({ members: 1188, dark: 0 }, TWG), Object.assign({ members: 12, dark: 0 }, OHG)] })] },
    mcp_raid_state: a => (a.planetId !== '2-223' ? { ok: false, reason: 'no raid reading for ' + (a.planetId || a.fleetId) } : { ok: true, snapshot: {
      planet_id: '2-223', owner: ME, raider_id: '1-2788', owner_charge: 5, raider_charge: 2,
      struct_types: { 1: { class_name: 'Command Ship', primary_weapon_ambits: 16, primary_weapon_damage: 2, primary_weapon_charge: 3, defend_change_charge: 1 }, 7: { class_name: 'Tank', primary_weapon_ambits: 4, primary_weapon_damage: 2, primary_weapon_charge: 3, defend_change_charge: 1 }, 9: { class_name: 'Frigate', primary_weapon_ambits: 24, primary_weapon_damage: 2 } },
      structs: [{ id: '5-1', type_id: 1, owner: ME, side: 'defender', ambit: 'space', category: 'fleet', built: true, destroyed: false, health: 6 },
        { id: '5-812', type_id: 7, owner: ME, side: 'defender', ambit: 'land', category: 'fleet', built: true, destroyed: false, health: 3, protects: null },
        { id: '5-901', type_id: 9, owner: '1-2788', side: 'attacker', ambit: 'space', category: 'fleet', built: true, destroyed: false, health: 3 }] } }),
  });
})();

/* ── C2 (app round 5): the reads the guild pages gained. Shapes: onboarding.rs `terminal_onboarding` (guilds[]: players
   counts humans with no filter, replicants the watermark's), charts.rs `terminal_chart_series` source `stat` (fuel =
   Alpha infused, capacity = power, per guild), tools/board_pages.rs `mcp_object_records` (a player's chain record, its
   gridAttributes.ore = stored ore). Each wraps what another fixture set may already answer. ── */
(function () {
  'use strict';
  const F = window.__FIX__;
  const prevBoard = F.terminal_onboarding;
  F.terminal_onboarding = a => {
    const base = typeof prevBoard === 'function' ? prevBoard(a) : prevBoard || { guilds: [] };
    const mine = [{ id: '0-7', name: 'Tidewright', tag: 'TW', status: 'ok', players: 64, replicants: 1140, active: 41 }, { id: '0-1', name: 'Orbital Hydro', tag: 'OH', status: 'ok', players: 2210, replicants: 2868, active: 640 }];
    return Object.assign({}, base, { guilds: mine.concat(((base && base.guilds) || []).filter(g => !mine.some(m => m.id === g.id))) });
  };
  const prevSeries = F.terminal_chart_series;
  F.terminal_chart_series = a => {
    const reqs = a.series || [], n = a.points || 160, ours = reqs.some(q => q.source === 'stat' && q.subject === '0-7' && (q.metric === 'fuel' || q.metric === 'capacity'));
    if (!ours) return typeof prevSeries === 'function' ? prevSeries(a) : prevSeries;
    const values = q => Array.from({ length: n }, (_, i) => (i < 8 ? null : q.metric === 'fuel' ? 30600000000 + Math.round((1300000000 * (i - 8)) / (n - 9)) : 250000000));
    return { start_ms: Date.now() - a.windowS * 1000, end_ms: Date.now(), step_ms: (a.windowS * 1000) / n, series: reqs.map(q => (q.source === 'stat' && q.subject === '0-7' ? { source: 'stat', metric: q.metric, subject: q.subject, unit: q.metric === 'fuel' ? 'alpha' : 'power', label: q.metric + ' · 0-7', values: values(q), samples: n } : { source: q.source, metric: q.metric, subject: q.subject, error: 'not recorded' })) };
  };
  const ORE = { '1-12': 880, '1-61': 96, '1-194': 412, '1-322': 210, '1-907': 64, '1-1560': 0, '1-702': 44, '1-3310': 0, '1-4127': 0, '1-455': 0, '1-5200': 31 };
  const prevRecords = F.mcp_object_records;
  F.mcp_object_records = a => {
    const ids = a.ids || [];
    if (!ids.some(id => /^1-\d+$/.test(id))) return typeof prevRecords === 'function' ? prevRecords(a) : prevRecords;
    const other = typeof prevRecords === 'function' ? prevRecords({ ids: ids.filter(id => !/^1-\d+$/.test(id)) }) : null;
    return { source: 'Configured chain LCD', records: ids.map(id => (!/^1-\d+$/.test(id) ? ((other && other.records) || []).find(r => r.id === id) || { id, path: '/structs/x/' + id, error: 'not found', absent: true }
      : Object.prototype.hasOwnProperty.call(ORE, id) ? { id, path: '/structs/player/' + id, record: { Player: { id }, gridAttributes: { ore: String(ORE[id]), capacity: '0', load: '0' } }, height: 2612440 }
      : { id, path: '/structs/player/' + id, error: 'rpc error: object not found', absent: true })) };
  };
  /* ticket_acts.rs `send` from your own vault to a player by id (the Assets room's act): who signs, or the refusal. */
  const prevTicket = F.mcp_ticket_preview;
  F.mcp_ticket_preview = a => {
    if (!a || a.act !== 'send') return typeof prevTicket === 'function' ? prevTicket(a) : prevTicket;
    const to = ((a.args && a.args.to) || [])[0] || {}, held = a.args.denom === 'ualpha' ? 2418000000 : a.args.denom === 'uguild.0-1' ? 4200000000 : 900000000;
    const signer = { held: true, label: 'You', id: '1-194', index: 0, kind: 'primary', via: 'owner', words: 'You · 1-194 · your vault' };
    const base = { act: 'send', signs: [{ msg: 'send', count: 1 }], signs_words: 'send 1 · 1 signature', signatures: 1, steps: [], built_at_block: 2612440, signs_as: signer, signs_as_list: [signer], signers: {},
      plan: { label: 'Send ' + to.amount / 1e6 + ' to ' + to.player, key: 'cmd-enter' }, effect: [{ label: 'You', value: held / 1e6 + ' → ' + (held - to.amount) / 1e6 }], balance: held };
    return to.amount > held ? Object.assign(base, { refusal: { words: 'Send not sent · ' + to.amount / 1e6 + ' of ' + held / 1e6 + ' held', code: 'balance' } }) : base;
  };
  const prevSign = F.mcp_ticket_sign;
  F.mcp_ticket_sign = a => (a && a.act === 'send' ? { ok: true, key: 'send-1', result: { words: 'Sent ' + a.args.to[0].amount / 1e6 + ' to ' + a.args.to[0].player, block: 2612441, signed_at_block: 2612441 }, steps: [{ msg: 'send', done: true }] } : typeof prevSign === 'function' ? prevSign(a) : prevSign);
})();

/* ── C3 ── */
(function () {
  'use strict';
  /* C3: this guild's members on their ONE player page (dossier.js + objects.js, loaded after intel.js and objects.js): the
     roster's own people by the same ids, so a Members row opens THIS guild's Tern 1-61 at its GUILD tab (intel.js's sample
     names 1-61 Marrow of Tidewright). On the merged page the object pages' sample wraps this answer in the Guild room.
     Anyone not on this roster keeps the answer before this file. */
  const F = window.__FIX__, G = '0-1', ME = '1-194', ORE = { '1-12': 880, '1-61': 96, '1-322': 210, '1-907': 64, '1-1560': 0, '1-702': 44, '1-3310': 0, '1-4127': 0, '1-455': 0, '1-5200': 31 };
  const roster = F.terminal_guild_members, rosterOf = id => { if (id === ME) return null; const r = typeof roster === 'function' ? roster({ guildId: G }) : roster; return ((r && r.members) || []).find(x => x && x.player_id === id && x.rank != null) || OUT[id] || null; };
  /* Who invited you to Tidewright (the inbox's proposer): named by their own record. */
  const OUT = { '1-700': { player_id: '1-700', name: 'Mole', rank: 1, guild: '0-7', planet_id: '2-700', fleet_id: '9-700', substation_id: '4-70' } };
  const entityOf = x => ({ Player: { id: x.player_id, index: x.player_id.slice(2), guildId: x.guild || G, guildRank: String(x.rank), substationId: x.substation_id || '', creator: 'structs1' + x.name.toLowerCase(),
    primaryAddress: 'structs1' + x.name.toLowerCase(), planetId: x.planet_id || '', fleetId: x.fleet_id || '', name: x.name, pfpClientRenderAttributes: '' },
    gridAttributes: { ore: String(ORE[x.player_id] || 0), capacity: '600000', load: '200000', structsLoad: '80000' }, playerInventory: { rocks: { denom: 'ualpha', amount: '0' } } });
  /* The answer before this file. On the merged page this file loads before intel.js and shared.js, so theirs is found when
     asked (_merge.js: a file reading while it loads gets the answer that is not its own). */
  const before = (cmd, kept) => (typeof kept === 'function' ? kept : typeof window.__FIXTURE__ === 'function' ? (() => { window.__FIXTURE__('guild'); try { return F[cmd]; } finally { window.__FIXTURE__(''); } })() : null);
  const prevProfile = F.mcp_player_profile, prevDetail = F.mcp_player_detail, notFound = () => { throw new Error('rpc error: object not found'); };
  const elseProfile = a => { const f = before('mcp_player_profile', prevProfile); return typeof f === 'function' ? f(a) : prevProfile || notFound(); };
  const elseDetail = a => { const f = before('mcp_player_detail', prevDetail); return typeof f === 'function' ? f(a) : prevDetail || notFound(); };
  F.mcp_player_profile = a => { const x = rosterOf(a.player); if (!x) return elseProfile(a);
    return { player_id: x.player_id, entity: entityOf(x), guild: x.guild ? { id: x.guild, guild_id: x.guild, name: 'Tidewright', tag: 'TW' } : { id: G, guild_id: G, name: 'Orbital Hydro', tag: 'OH' }, ore_stats: { player_id: x.player_id, mined: '0', seized: '0', forfeited: '0' }, planets_completed: { count: 0 }, raids_launched: { count: 0 }, activity: null, infusions: [], allocations: [] }; };
  F.mcp_player_detail = a => { const x = rosterOf(a.player); if (!x) return elseDetail(a);
    return { player_id: x.player_id, index: null, name: x.name, role: 'primary', entity: entityOf(x), struct_ids: [], struct_count: 0, structs_available: true, structs_error: null }; };
})();

/* ── Z2 (app round 5): Guild command for North Ring 0-16, read as your founder ASHFALL OPS (guild_command.rs signs_as,
   session_key): no rally open by default; a test lays one on. ── */
(function () {
  'use strict';
  const F = window.__FIX__, now = Date.now(), NR = '0-16', ASH = '1-5124';
  const prev = F.mcp_guild_command;
  F.mcp_guild_command = a => (a.guild !== NR ? (typeof prev === 'function' ? prev(a) : prev) : {
    guild: NR, tip: 2612440, me: { player: ASH, rank: 1, rights: { rally: true, direct: false, publish: false, set_ladder: false } },
    ladder: { set_ladder: 1, rally: 50, direct: 1, publish: 1, by: ASH, at_ms: now - 3600000 }, ladder_words: { rally: 'posting a rally: rank 50 and better', direct: 'directing the Cluster: rank 1', publish: 'publishing: rank 1' },
    audience: { needs_you: 1, room_only: 0, members: 2 }, owner: ASH, rallies: [], rally_outcome: null, rally_room_id: '!nr:matrix.nr.test', rally_user_id: '@1-5124:matrix.nr.test',
    signs_as: { label: 'Ashfall Ops', id: ASH, index: 3015, kind: 'founder' }, session_key: NR + '#' + ASH, draft: [], standings: [], priority: null, plans: [], answered: {}, log: [] });
})();

/* AG (app round 8): FOUND as one ticket (mcp/guild_founding.rs `preview` on route "existing"/"none": found → policy →
   name → picture, the reactors with their jailed validators, the stations you may connect players to), the guild server
   check (terminal_found_check_endpoint → guild_founding::check_endpoint) and your infusions (mcp_infusions,
   tools/infusions.rs: every reactor with its validator's state, and what you have infused where). */
(function () {
  'use strict';
  const F = window.__FIX__, ME = '1-194', G = '0-1', now = Date.now();
  const copy = v => JSON.parse(JSON.stringify(v));
  const REACTORS = [
    { id: '3-1', moniker: 'Hydro Core', jailed: false, bonded: true, commission: 0.04, tokens: '1200000000000', guilds: [G], validator_fee: 0.05, website: '', owner: '1-1', infusers: 40, rank: 1, share: 0.5 },
    { id: '3-2', moniker: 'Cinder', jailed: false, bonded: true, commission: 0.06, tokens: '900000000000', guilds: ['0-12'], validator_fee: 0.05, website: '', owner: '1-3', infusers: 22, rank: 2, share: 0.375 },
    { id: '3-19', moniker: 'Dross', jailed: true, bonded: false, commission: 0.02, tokens: '300000000000', guilds: [], validator_fee: 0.1, website: '', owner: '1-9', infusers: 0, rank: 0, share: 0 },
  ];
  const sub = (id, name, access, cap, load, n) => ({ id, owner: access === 'owner' ? ME : '0-1', name, deleting: false, access, capacity_mw: cap, load_mw: load, connections: n,
    share_now_mw: n ? (cap * 0.9 - load) / n : cap * 0.9 - load, each_mw: (cap * 0.9 - load) / (n + 5), here: id === '4-9', founder_ok: access === 'owner' });
  const STATIONS = [sub('4-40', 'Vanta Yard', 'owner', 10000000, 800000, 182), sub('4-8', 'OH Elites', 'grant', 2000000, 1420000, 18), sub('4-9', 'OH Entry', 'none', 30000000, 28800000, 3104)];
  const POLICY = { application: [['join_minimum', { amount: '18446744073709551615' }], ['bypass_request', { level: 'permissioned' }], ['bypass_invite', { level: 'permissioned' }]],
    invite: [['join_minimum', { amount: '18446744073709551615' }], ['bypass_invite', { level: 'permissioned' }]], stake: [['join_minimum', { amount: '5000000' }], ['bypass_invite', { level: 'permissioned' }]], open: [['bypass_invite', { level: 'permissioned' }]] };
  const LABEL = { founder_create: 'Create the founder', founder_fund: 'Fund the founder', founder_grant: 'Let the founder use your substation', found: 'Found the guild', policy: 'Set who may join', name: 'Name the guild', pfp: 'Set the guild\'s picture', controls: 'Give you the guild\'s controls' };
  /* The primary owns no guild (Sable owns Orbital Hydro); `F.__found_owns` stands in for one that does. */
  function foundPreview(c0) {
    const c = Object.assign({ name: '', tag: '', members: 5, policy: 'application', stake_ualpha: 0, founder: '', reactor: '', substation: '', hosting: 'none', endpoint: '', logo: '' }, c0 || {});
    const byNew = c.founder === 'new', owns = F.__found_owns || null, problems = [], warnings = [];
    if (!c.name.trim()) problems.push('name the guild'); else if (c.name.trim().length < 3) problems.push('name: at least 3 characters');
    if (owns && !byNew) problems.push('you own ' + owns + '; an owner cannot found another guild, but a founder can');
    const reactor = REACTORS.find(r => r.id === (c.reactor || '3-1')) || null;
    if (!reactor) problems.push('no reactor ' + c.reactor + ' on chain'); else if (reactor.jailed) problems.push('the validator of ' + reactor.id + ' is jailed');
    const picked = /^4-/.test(c.substation) ? STATIONS.find(s => s.id === c.substation) || null : null;
    if (/^4-/.test(c.substation)) {
      if (!picked) problems.push('no substation ' + c.substation + ' on chain');
      else if (byNew && picked.access !== 'owner') problems.push(picked.id + ': a founder can only be handed a substation you own');
      else if (picked.access === 'none') problems.push(picked.id + ': you hold no substation_connection grant');
    } else if (c.substation === 'none') warnings.push('no entry substation: joiners get no connection until you set one');
    if (c.name === 'Poor Guild') problems.push('your vault holds 1.2g; founding needs 2g');
    if (c.hosting === 'self' && !/^https:\/\/\S{8,}$/.test(c.endpoint)) problems.push('self-hosted: give the https URL your guild.json will be served from');
    if (c.hosting !== 'self') warnings.push('no sign-up site: new players can only join from a client that already plays');
    const route = c.substation === 'none' ? 'none' : /^4-/.test(c.substation) ? 'existing' : 'personal', grant = byNew && !!picked && picked.access === 'owner';
    const ids = (byNew ? ['founder_create', 'founder_fund'].concat(grant ? ['founder_grant'] : []) : []).concat(['found', 'policy', 'name'], c.logo.trim() ? ['pfp'] : [], byNew ? ['controls'] : []);
    return { ok: !problems.length, problems, warnings, issues: problems.map(t => ({ level: 'block', text: t, fix: 'identity' })).concat(warnings.map(t => ({ level: 'warn', text: t, fix: 'signup' }))),
      choices: Object.assign({}, c, { tag: c.tag || 'DU', founder: c.founder || '' }),
      founder: { player_id: ME, guild_id: G, rank: 3, owns, vault_ualpha: c.name === 'Poor Guild' ? '1200000' : '2418000000', replicants_stay: byNew ? 0 : 182, draw_mw: 141000, capacity_mw: 0, spare_mw: 0,
        substation_now: '4-9', share_now_mw: 166000, moves: true, substation_after: picked ? picked.id : '', share_after_mw: picked ? picked.share_now_mw : 0, online_after: true, unpowered_steps: 0, by_founder: byNew,
        primary: { guild_id: G, rank: 3, substation: '4-9', share_mw: 166000, draw_mw: 141000 },
        founder_new: byNew ? { index: 3031, name: 'Vanta-031', fund_ualpha: '2000000', grant_substation: grant ? picked.id : '' } : null },
      reactor: reactor ? copy(reactor) : null, reactors: copy(REACTORS),
      substation: { choice: c.substation || 'new', picked: picked ? copy(picked) : null, options: copy(STATIONS) },
      power: { members: 5, member_choices: [5, 10, 25, 50], p75_draw_mw: 2180000, headroom: 1.5, allocation_mw: 0, share_alone_mw: 0, share_full_mw: 0, infuse_ualpha: '0', route, route_auto: true, routes: {} },
      cost: { founding_ualpha: '2000000', burned_ualpha: '1000000', collateral_ualpha: '1000000', infuse_ualpha: '0', total_ualpha: '2000000' },
      treasury: { guild_id: '0-41', denom: 'uguild.0-41', vault_tokens: '1000000', collateral_ualpha: '1000000', convert_in_fee: '0', convert_out_fee: '0', capacity_mw: 0, join_minimum: 0, entry_rank: 101 },
      policy: { actions: (POLICY[c.policy] || []).map(([action, args]) => ({ action, args })) },
      steps: ids.map(id => ({ id, label: LABEL[id], status: 'pending', tx: '', error: '' })), guild_json: { guild: { schema_version: 1, id: '0-?', name: c.name } }, resuming: null };
  }
  const founding = { state: null, running: false };
  Object.assign(F, {
    terminal_found_plan_get: () => ({ label: '', state: copy(founding.state), running: !!founding.state && founding.running === true, queued: false }),
    terminal_found_plan_preview: a => foundPreview(a.choices || {}),
    terminal_found_plan_start: a => {
      if (!founding.state) {
        const p = foundPreview(a.choices || {});
        if (!p.ok) throw 'refused: ' + p.problems.join('; ');
        founding.state = { founder: ME, choices: p.choices, route: p.power.route, reactor_id: p.reactor.id, infuse_ualpha: 0, allocation_mw: 0, allocation_id: '', substation_id: /^4-/.test(p.choices.substation) ? p.choices.substation : '', guild_id: '',
          steps: p.steps.map((s, i) => Object.assign({}, s, i ? {} : { status: 'running' })), started_ms: now, updated_ms: now };
      }
      founding.running = true;
      return { label: '', state: copy(founding.state), running: true, queued: false };
    },
    terminal_found_plan_abandon: () => { founding.state = null; founding.running = false; return { ok: true }; },
    terminal_found_check_endpoint: F.terminal_found_check_endpoint || (a => (/oh2/.test(a.endpoint) ? { ok: true, name: 'Orbital Hydro', tag: 'OH', guild_api: 'https://oh2.structs.test/api', grass: 'wss://oh2.structs.test/grass' } : { ok: false, why: 'fetch ' + a.endpoint + ': 404 Not Found' })),
    /* Another area's fixture may already answer it in its own shape: that one stands. */
    mcp_infusions: F.mcp_infusions || { player_id: ME, address: 'structs1you', guild_id: G, diversity_bonus_mw: 0,
      infusions: [{ key: '3-1|structs1you', destination_type: 'reactor', destination_id: '3-1', destination_label: '3-1 · Hydro Core', guild_id: G, validator: 'structsvaloper1hydro', moniker: 'Hydro Core', validator_jailed: false, validator_status: 'BOND_STATUS_BONDED',
        player_id: ME, player_name: 'You', hd_index: 0, address: 'structs1you', vault_held: false, fuel_ualpha: 28438000000, power_mw: 1250000, capacity_mw: 1200000, commission: 0.04, commission_mw: 50000, ratio: 1, defusing_ualpha: 0, dead: false, generator_disabled: false, reversible: true, destroyed: false }],
      pending: [], migrations: [],
      reactors: [{ id: '3-1', validator: 'structsvaloper1hydro', guild_id: G, is_our_guild: true, primary_of: [G], commission: 0.04, moniker: 'Hydro Core', jailed: false, status: 'BOND_STATUS_BONDED', stake_commission: 0.05, our_fuel_ualpha: 28438000000, infusers: 40, net_mw_per_gram: 2000 },
        { id: '3-2', validator: 'structsvaloper1cinder', guild_id: '0-12', is_our_guild: false, primary_of: ['0-12'], commission: 0.06, moniker: 'Cinder', jailed: false, status: 'BOND_STATUS_BONDED', stake_commission: 0.05, our_fuel_ualpha: 0, infusers: 22, net_mw_per_gram: 1900 },
        { id: '3-19', validator: 'structsvaloper1dross', guild_id: '', is_our_guild: false, primary_of: [], commission: 0.02, moniker: 'Dross', jailed: true, status: 'BOND_STATUS_UNBONDED', stake_commission: 0.1, our_fuel_ualpha: 0, infusers: 0, net_mw_per_gram: null }],
      candidates: [{ player_id: ME, name: 'You', address: 'structs1you', hd_index: 0, alpha_ualpha: 2418000000, capacity_mw: 10000000, load_mw: 9200000 }],
      totals: { fuel_ualpha: 28438000000, capacity_mw: 1200000, commission_mw: 50000, defusing_ualpha: 0, dead_fuel_ualpha: 0, holders: 1 }, unbonding_secs: 345600, max_entries: 7, auto_infuse: { enabled: true, keep_grams: 500, interval_secs: 600 }, ualpha_per_gram: 1000000 },
  });
})();
