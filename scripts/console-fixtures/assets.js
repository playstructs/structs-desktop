/* Sample data for Assets (holdings, ore, send, sweep, history), in the shapes the desktop app returns.
 * Amounts are base units: Alpha in ualpha, guild tokens in their own micro-unit (exponent 6). */
(function () {
  'use strict';
  const ME = '1-194', HEIGHT = 4124901;
  const signer = { label: 'You', id: ME, index: 0, kind: 'primary', right: null, via: 'owner', words: 'You · 1-194', held: true };
  const founder = (id, name, index) => ({ held: true, id, index, kind: 'founder', label: name, right: 'Treasury', via: 'guild_owner', words: name + ' · ' + id + ' · your founder account · Treasury' });
  const denoms = {
    ualpha: { base_name: 'μg Alpha', chain: 'ualpha', display_name: 'Alpha', exponent: 6, guild_id: '', guild_name: 'chain', guild_tag: '' },
    'uguild.0-1': { base_name: 'eep', chain: 'uguild.0-1', display_name: 'bleep', exponent: 6, guild_id: '0-1', guild_name: 'Orbital Hydro', guild_tag: 'OH' },
    'uguild.0-10': { base_name: 'ucarrot', chain: 'uguild.0-10', display_name: 'carrot', exponent: 6, guild_id: '0-10', guild_name: 'Redacted Club', guild_tag: 'RC' },
    'uguild.0-11': { base_name: 'uscowl', chain: 'uguild.0-11', display_name: 'scowl', exponent: 6, guild_id: '0-11', guild_name: 'Bad Kids', guild_tag: 'BAD' },
    'uguild.0-12': { base_name: 'uwon', chain: 'uguild.0-12', display_name: 'won', exponent: 6, guild_id: '0-12', guild_name: '우주상사', guild_tag: '우주' },
    'uguild.0-13': { base_name: 'usello', chain: 'uguild.0-13', display_name: 'sello', exponent: 6, guild_id: '0-13', guild_name: 'Burocracia Galáctica', guild_tag: 'BG' },
  };
  const asset = (denom, exact, more) => ({ amount: Number(exact), amount_exact: exact, base_name: denoms[denom].base_name, denom, display_name: denoms[denom].display_name, exponent: 6, guild_id: denoms[denom].guild_id, guild_tag: denoms[denom].guild_tag, sendable: true, ...more });
  const ore = amount => ({ amount, base_name: 'g', denom: 'ore', display_name: 'Ore', exponent: 0, note: 'not transferable — ore only moves by refining it into Alpha, or by being seized in battle', sendable: false });
  const inventories = {
    [ME]: { player: { player_id: ME, index: null, name: 'Marklifer', address: 'structs12wll0unjn6rzmjchnqy8e07txfeaf4w8y3x6ne', vault_address: 'structs1vault194', pfp_attrs: null },
      assets: [asset('ualpha', '240402039988'), asset('uguild.0-1', '535160'), asset('ualpha', '612000000', { sendable: false, retained: true }), ore(0)] },
    '1-271': { player: { player_id: '1-271', index: 1, name: 'Beverly-Mwangi', address: 'structs1xyf5r4evxttxftjdse68kx0uqd44lmntyerrss', vault_address: 'structs1vault271', pfp_attrs: null },
      assets: [asset('ualpha', '40500000000'), ore(149)] },
  };
  const row = (id, index, name, role, alpha, oreHeld, ground, more) => ({ alpha_ualpha: alpha, capacity: 0, chain_name: name, charge: 53580, err: null, fetched_at_ms: Date.now() - 31000, fleet_id: '9-' + id.slice(2), index, last_action_block: 4071319, load: 0,
    name, ore: oreHeld, pfp_attrs: null, planet_id: '2-' + (109000 + Number(id.slice(2))), planet_ore: ground, player_id: id, role, structs_load: 5965000, ...more });
  const roster = { current_block: HEIGHT, native_stream_current: true, perception: null, perception_refreshing: false, read_at_ms: Date.now() - 1000, refreshed_at_ms: Date.now() - 31000, refreshing: false, rows: [
    row(ME, null, 'Marklifer', 'primary', 240402039988, 0, 0, { planet_id: '2-223', capacity: 166940967950, load: 141001002000, structs_load: 6530000 }),
    row('1-271', 1, 'Beverly-Mwangi', 'bait', 40500000000, 149, 3), row('1-275', 5, 'Maureen-Walker', 'bait', 0, 334, 1, { day: { mine: [1, 3, 'todo'], refine: [4, 6, 'todo'], visited: false } }),
    row('1-1535', 40, 'Greg-Eastwood', 'productive', 1250000, 0, 12), row('1-2377', 77, 'Lorraine-Hamilton', 'raider', 0, 0, 0), row('1-579', 291, 'Wilbur-Howard', 'founder', 0, 0, 0, { planet_id: null }),
  ] };
  const stores = { guilds: [
    { assets: [{ amount: '1000000', denom: 'uguild.0-10', display_name: 'carrot', exponent: 6, sendable: true }], guild_id: '0-10', name: 'Redacted Club', owner: '1-579', owner_name: 'Wilbur-Howard', role: 'owner', signs_as: founder('1-579', 'Wilbur-Howard', 291), token_denom: 'uguild.0-10', vault_tokens: '1000000', vault_ualpha: 0 },
    { assets: [{ amount: '1000000', denom: 'uguild.0-11', display_name: 'scowl', exponent: 6, sendable: true }], guild_id: '0-11', name: 'Bad Kids', owner: '1-14664', owner_name: 'Denise-Lindqvist', role: 'owner', signs_as: founder('1-14664', 'Denise-Lindqvist', 2057), token_denom: 'uguild.0-11', vault_tokens: '1000000', vault_ualpha: 2500000 },
    /* Guild names as the galaxy writes them: Hangul, and an accent. The pixel face has no such letters. */
    { assets: [{ amount: '2000000', denom: 'uguild.0-12', display_name: 'won', exponent: 6, sendable: true }], guild_id: '0-12', name: '우주상사', owner: '1-2001', owner_name: 'Lorraine-Hamilton', role: 'owner', signs_as: founder('1-2001', 'Lorraine-Hamilton', 2100), token_denom: 'uguild.0-12', vault_tokens: '2000000', vault_ualpha: 0 },
    { assets: [{ amount: '3000000', denom: 'uguild.0-13', display_name: 'sello', exponent: 6, sendable: true }], guild_id: '0-13', name: 'Burocracia Galáctica', owner: '1-2002', owner_name: 'Nadine-Fairbairn', role: 'owner', signs_as: founder('1-2002', 'Nadine-Fairbairn', 2101), token_denom: 'uguild.0-13', vault_tokens: '3000000', vault_ualpha: 0 },
    { assets: [{ amount: '8400000000', denom: 'uguild.0-5', display_name: 'snack', exponent: 6, sendable: true }], guild_id: '0-5', name: 'SN Corp', owner: '1-471', owner_name: 'beezhan', role: 'officer', signs_as: { held: false, id: '1-471', label: 'beezhan', words: 'beezhan · 1-471' }, token_denom: 'uguild.0-5', vault_tokens: '8400000000', vault_ualpha: 0 },
  ] };
  const banks = { at_ms: Date.now() - 1000, banks: [
    { collateral: 20990008, collateral_exact: '20990008', denom: 'uguild.0-1', guild_id: '0-1', logo: null, name: 'Orbital Hydro', ratio: 0.000018892868715788535, supply: 1111001633249, supply_exact: '1111001633249', tag: null },
    { collateral: 1000000, collateral_exact: '1000000', denom: 'uguild.0-10', guild_id: '0-10', logo: null, name: 'Redacted Club', ratio: 1, supply: 1000000, supply_exact: '1000000', tag: null },
    { collateral: 1000000, collateral_exact: '1000000', denom: 'uguild.0-11', guild_id: '0-11', logo: null, name: 'Bad Kids', ratio: 1, supply: 1000000, supply_exact: '1000000', tag: null },
  ] };
  const loops = { sweep: { enabled: true, interval_secs: 600, min_send_alpha: 1, keep_reserve_alpha: 0, min_charge: 8, max_sends_per_scan: 25, include_bait: true, dry_run: false } };
  const sweepEntries = [{ player_id: '1-271', index: 1, name: 'Beverly-Mwangi', amount_ualpha: '40500000000', alpha_before: 40500 }, { player_id: '1-1535', index: 40, name: 'Greg-Eastwood', amount_ualpha: '1250000', alpha_before: 1.25 }];
  const balances = { [ME + '|ualpha']: 240402039988, [ME + '|uguild.0-1']: 535160, '1-271|ualpha': 40500000000, '0-10|uguild.0-10': 1000000, '0-11|uguild.0-11': 1000000, '0-11|ualpha': 2500000, '0-12|uguild.0-12': 2000000, '0-13|uguild.0-13': 3000000 };
  const names = { '1-1204': 'Sable', '1-271': 'Beverly-Mwangi', '1-2395': 'Vernon-Fenwick', '1-88': 'Tidewright', '1-907': 'Marrow' };
  const words = (denom, base) => (denom === 'ualpha' ? base / 1e6 + 'g' : base / 1e6 + ' ' + ((denoms[denom] || {}).display_name || denom));
  const infusion = (type, id, label, pid, name, fuel, cap, commission, ratio, reversible, more) => ({ key: id + '|' + pid, destination_type: type, destination_id: id, destination_label: label, guild_id: type === 'reactor' ? '0-1' : '', validator: type === 'reactor' ? 'structsvaloper1' + id : '',
    moniker: '', validator_jailed: false, validator_status: type === 'reactor' ? 'BOND_STATUS_BONDED' : '', player_id: pid, player_name: name, hd_index: 0, address: 'structs1' + pid, vault_held: true, fuel_ualpha: fuel, power_mw: cap, capacity_mw: cap, commission, commission_mw: 0, ratio,
    defusing_ualpha: 0, dead: false, generator_disabled: false, reversible, destroyed: false, holder_grid: { capacity_mw: 166940967950, load_mw: 141001002000, structs_load_mw: 6530000, capacity_secondary_mw: 0, allocatable_mw: 25939965950 }, ...more });
  const preview = a => {
    const r = a.args.to[0], treasury = a.act === 'guild_send', holder = treasury ? a.args.guild : a.args.from || ME, bal = balances[holder + '|' + a.args.denom] || 0, name = /^exact:/.test(r.player) ? (names[r.owner] || r.owner) + ' at ' + r.player.slice(6, 18) + '…' + r.player.slice(-6) : names[r.player] || r.player;
    const as = treasury ? stores.guilds.find(g => g.guild_id === holder).signs_as : holder === ME ? signer : { label: names[holder], id: holder, index: 1, kind: 'replicant', right: null, via: 'owner', words: names[holder] + ' · ' + holder + ' · your replicant', held: true };
    const out = { act: a.act, plan: { label: 'Send ' + words(a.args.denom, r.amount) + ' · ' + name + (treasury ? ' · from ' + holder + ' treasury' : ''), key: 'cmd-enter' },
      effect: [{ label: treasury ? holder + ' treasury' : holder === ME ? 'You' : 'Balance', value: words(a.args.denom, bal) + ' → ' + words(a.args.denom, bal - r.amount) }, { label: name, value: '+' + words(a.args.denom, r.amount) }],
      signs: [{ msg: 'send', count: 1 }], signs_words: 'send 1 · 1 signature', signatures: 1, steps: [{ msg: 'send', done: false, signs_as: as }], built_at_block: HEIGHT, signs_as: as, signs_as_list: [as], signers: { ['send@' + as.id]: as }, balance: bal };
    if (r.amount > bal) out.refusal = { words: 'Send not sent · ' + words(a.args.denom, r.amount) + ' of ' + words(a.args.denom, bal) + ' held', code: 'balance' };
    if (/^structs1/.test(r.player) && /^uguild\./.test(a.args.denom)) out.refusal = { words: 'Send to ' + r.player + ' not sent · ' + denoms[a.args.denom].display_name + ' is a guild token: the chain pays it only to a player, a guild or a vault, and ' + r.player + ' is none of those (recipient_not_eligible)', code: 'send_refused' };
    if (r.player === holder) out.refusal = { words: "Send to " + name + " not sent · destination is the sender's own vault", code: 'send_refused' };
    return out;
  };
  const hit = (id, name, guild, guildName) => ({ kind: 'player', id, name, guild_id: guild, guild_name: guildName, pfp: null, vault: 'structs1vault' + id.slice(2), address: null, via: 'name', to: id });
  const lookup = a => {
    const q = String(a.query || '').trim();
    if (/^sable$/i.test(q) || q === '1-1204') return { query: q, hits: [hit('1-1204', 'Sable', '0-7', 'VitalityDAO')] };
    if (/^v/i.test(q)) return { query: q, hits: [hit('1-2395', 'Vernon-Fenwick', '0-1', 'Orbital Hydro'), hit('1-9001', 'Vesk', '0-9', 'Mad Scientists')] };
    if (/^structs1/.test(q)) return { query: q, hits: [{ kind: 'address', id: null, name: null, vault: null, address: q, via: 'address', to: q }] };
    return { query: q, hits: [], why: 'nobody named ' + q };
  };
  /* Since v0.22 coins live in VAULTS: a ledger row's own address is the player's vault, and a sweep's counterparty is
     the replicant's vault (derived from its id), never its signing address. These are the chain's real derivations. */
  const VAULT = { '1-194': 'structs1xyf5r4evxttxftjdse68kx0uqd44lmntyerrss', '1-271': 'structs1h9xvpwzagtl5862zrth2z374fkrp4ewlhr6jge', '1-1535': 'structs1l60tm7esk7n0ak8hwzmdc94g8zsr0v2pa7nq02', '1-682': 'structs1tqm9l057me9pzcxfdw67raxfx8pfpn4fd4cut6' };
  /* The names the backend sends with the ledger: each held player's signing address and, with it, its vault. */
  const signing = { structs1q70442w2czp880wwaf93r2g3nhwxrfvc4ql585: 'Beverly-Mwangi (1-271)', structs1007saejnvq3w8pxqqdq3d5un289chqe000hwvt: 'Greg-Eastwood (1-1535)' };
  const ledgerNames = { ...signing, [VAULT['1-271']]: 'Beverly-Mwangi (1-271)', [VAULT['1-1535']]: 'Greg-Eastwood (1-1535)' };
  window.__ASSETS_SIGNING_ONLY__ = signing;
  const ledger = (id, action, direction, denom, amountP, counterparty, block, time) => ({ action, address: VAULT['1-194'], amount: String(Math.floor(amountP / 1e6)), amount_base: amountP, amount_p: String(amountP), block_height: String(block), chain_id: 'structstestnet-111',
    counterparty, denom, direction, event_index: 41, id: String(id), msg_index: -1, precise: true, time, tx_index: 28 });
  const pages = { 1: [
    ledger(2970011, 'received', 'credit', 'ualpha', 1000000, VAULT['1-271'], 4124901, '2026-12-12 04:41:19.79489+00'),
    ledger(2970010, 'received', 'credit', 'ualpha', 1250000, VAULT['1-1535'], 4124901, '2026-12-12 04:41:19.79489+00'),
    ledger(2969000, 'sent', 'debit', 'ualpha', 12500000, VAULT['1-682'], 4120000, '2026-12-11 21:10:02.1+00'),
    ledger(2968000, 'received', 'credit', 'uguild.0-1', 535160, 'structs1outsideoutsideoutsideoutsideoutside00', 4110000, '2026-12-11 06:00:00+00'),
    ledger(2967000, 'infused', 'debit', 'ualpha', 2319001349, null, 4100000, '2026-12-10 15:00:00+00'),
    ledger(2966000, 'minted', 'credit', 'uguild.0-1', 1000000, null, 4090000, '2026-12-10 00:00:00+00'),
    { ...ledger(2965000, 'refined', 'credit', 'ualpha', 3000000, null, 4080000, '2026-12-09 09:00:00+00'), amount_p: undefined, precise: false },
  ], 2: [ledger(2000001, 'genesis', 'credit', 'ualpha', 5000000, null, 12, '2026-06-01 00:00:00+00')] };

  Object.assign(window.__FIX__, {
    mcp_inventory: a => { const inv = inventories[a.player || ME]; if (!inv) throw 'no vault known for ' + a.player; return { ...JSON.parse(JSON.stringify(inv)), bank_error: null, denoms, team: { players: roster.rows.length, alpha_ualpha: 281153289988, ore: 483 }, sendable_denoms: ['ualpha', 'uguild.0-1', 'uguild.0-10', 'uguild.0-11'], roster_refreshed_at_ms: roster.refreshed_at_ms }; },
    mcp_alpha_stores: stores,
    terminal_guild_banks: banks,
    mcp_roster: roster,
    mcp_profiles_get: { profiles: [{ id: 'productive' }], assignments: [] },
    mcp_armada_structs: { at_block: HEIGHT, page: 1, page_size: 1, pages: 56880, rows: [{ id: '5-2358', owner: ME, owner_name: 'Marklifer', type: 'Frigate', state: 'online' }], sort: 'hp_share', total: 56880 },
    terminal_substations: { ok: true, owner: ME, guild_id: '0-1', substations: [{ id: '4-15', owner: ME, guild_owned: false, capacity_mw: 1000, load_mw: 0, usable_mw: 900, share_mw: 900, connection_count: 0, connection_max_mw: 0, can_update: true, standing: 'you own it', dark: 0 },
      { id: '4-1', owner: '1-1', guild_owned: false, capacity_mw: 41614860000, load_mw: 0, usable_mw: 37453374000, share_mw: 7375615, connection_count: 5078, connection_max_mw: 0, can_update: false, standing: null, dark: 0, joined: 3025 }] },
    terminal_providers: { ok: true, owner: ME, height: HEIGHT, providers: [{ id: '10-5', owner: ME, access: 'openMarket', substation_id: '4-15', rate: { amount: '1', denom: 'ualpha' }, capacity_min: 1000, capacity_max: 1000, duration_min: 10, duration_max: 10, earnings: [], collateral: [], agreements: [], sold_mw: 0 }] },
    mcp_allocations: { player_id: ME, mw_per_kw: 1000000, budget: { capacity_mw: 166940967950, load_mw: 141001002000, structs_load_mw: 6530000, capacity_secondary_mw: 0, allocatable_mw: 25939965950, available_mw: 25933435950, online: true },
      allocations: [{ id: '6-61', controller: ME, source_object_id: ME, destination_id: '4-9', type: 'dynamic', locked: false, power_mw: 100000000000 }, { id: '6-53', controller: ME, source_object_id: ME, destination_id: '4-1', type: 'dynamic', locked: false, power_mw: 40100000000 }],
      substations: [{ id: '4-1', name: '', capacity_mw: 41614860000, load_mw: 0, connection_count: 5078, connection_capacity_mw: 7375615, connection_max_mw: 0 }] },
    terminal_agreements: { player: ME, height: HEIGHT, bought: [], sold: [], purchases_complete: true, sales_complete: true, spend_per_block: 6000000, income_per_block: 4000000, first_expiry_block: null },
    /* (With nothing rented the live backend answers -0.0 for both: see the D16 check.) */
    terminal_rental_history: { player: ME, height: String(HEIGHT), rentals: [{ id: '11-62', provider: '10-1', allocation: '6-62', capacity: '1000', start: '2527865', end: '2527965' }] },
    mcp_collect_retained_preview: { ok: true, problems: [], player: { player_id: ME, index: null, name: 'Marklifer', address: 'structs12wll0unjn6rzmjchnqy8e07txfeaf4w8y3x6ne' }, vault_address: 'structs1vault194', coins: [{ denom: 'ualpha', amount: '612000000' }] },
    mcp_collect_retained: { ok: true, moved: [{ denom: 'ualpha', amount: '612000000' }], tx: '(pending)' },
    mcp_config_bundle: { loops, order_limits: [] },
    mcp_config_set: a => { Object.assign(loops[a.payload.loop], a.payload.config); return { ok: true, loops: JSON.parse(JSON.stringify(loops)) }; },
    mcp_orders_status: { orders: [{ id: 'sweep', name: 'Sweep', group: 'economy', room: 'industry', scope: 'armada', state: 'running', budget: { used: 2, limit: 25, unit: 'sends/h' }, set_by: { actor: 'YOU', at_ms: 0 }, spends_charge: true, on: true }], counts: {}, rooms: {}, signing: {}, held: [] },
    mcp_mass_action: a => (a.request.mode === 'dry_run'
      ? { mode: 'dry_run', respect_behaviour: false, total_alpha: 40501.25, to_owner_id: ME, roster_age_ms: 31000, note: "sending resets each sender's charge", entries: sweepEntries, skipped: [{ player_id: '1-275', name: 'Maureen-Walker', reason: 'nothing over the line' }] }
      : { mode: 'execute', job_id: 'sweep-1797050000000', accepted: a.request.plan.length, skipped_stale: 0, skipped_players: [] }),
    mcp_latest_sweep: null,
    mcp_feed_lines: a => (a.actor === 'ORDER Sweep'
      ? { lines: [{ actor: 'ORDER', door: { id: 'Sweep', kind: 'order', label: 'Order' }, id: 'fl-1', order: 'Sweep', refs: [{ id: ME, kind: 'player' }], severity: 'notice', subject: { id: 'Sweep', kind: 'order', label: 'Sweep' }, t_ms: Date.now() - 600000, words: 'swept 25g from 25 player(s) to you · 499 still over threshold' }] }
      : { lines: [{ actor: 'YOU', id: 'fl-9', severity: 'notice', subject: { id: '1-88', kind: 'player', label: 'Tidewright' }, refs: [{ id: '1-88', kind: 'player', label: 'Tidewright' }], t_ms: Date.now() - 7200000, words: 'sent 12.5g to Tidewright' },
        { actor: 'ORDER', id: 'fl-1', order: 'Sweep', refs: [{ id: ME, kind: 'player' }], severity: 'notice', subject: { id: 'Sweep', kind: 'order', label: 'Sweep' }, t_ms: Date.now() - 600000, words: 'swept 25g from 25 player(s) to you · 499 still over threshold' }] }),
    mcp_ticket_preview: preview,
    mcp_ticket_sign: a => ({ ok: true, key: a.act + '-1', result: { words: 'Sent to ' + (names[a.args.to[0].player] || String(a.args.to[0].player).replace(/^exact:(.{12}).*(.{6})$/, (_, x, y) => (names[a.args.to[0].owner] || a.args.to[0].owner) + ' at ' + x + '…' + y)), block: HEIGHT, signed_at_block: HEIGHT }, steps: [{ msg: 'send', done: true }], line: {} }),
    mcp_send_lookup: lookup,
    terminal_guild_members: a => ({ count: 3, dated: 3, guild_id: a.guildId, height: HEIGHT, members: [{ player_id: ME, name: 'Marklifer', rank: 5, online: true, tag: 'OH' }, { player_id: '1-2395', name: 'Vernon-Fenwick', rank: 101, online: true, tag: 'OH', substation_id: '4-1' }, { player_id: '1-1135', name: 'Gary-Carter', rank: 101, online: true, tag: 'OH', substation_id: '4-1' }] }),
    mcp_inventory_history: a => { const who = inventories[a.player || ME] || inventories[ME], page = a.page || 1; return { player: { player_id: who.player.player_id, name: who.player.name, address: who.player.address }, rows: JSON.parse(JSON.stringify(pages[page] || [])), page, has_more: page === 1,
      addresses: ledgerNames, denoms }; },
    /* What is infused, as the live account holds it: nearly all of it in a generator struct on the home planet (it never
       comes back), the rest in two reactors; one defusion on its way back; a replicant's own infusion. */
    mcp_infusions: { player_id: ME, address: 'structs12wll0unjn6rzmjchnqy8e07txfeaf4w8y3x6ne', guild_id: '0-1',
      infusions: [infusion('struct', '5-2300', '5-2300 · Field Generator', ME, 'Marklifer', 81813000000, 163626000000, 0, 2, false),
        infusion('reactor', '3-1', '3-1 · Hydro One', ME, 'Marklifer', 2319001349, 2226241295, 0.04, 1, true),
        infusion('reactor', '3-3', '3-3 · Slow Loris', ME, 'Marklifer', 1002000000, 961920000, 0.04, 1, true, { defusing_ualpha: 500000000 }),
        infusion('reactor', '3-1', '3-1 · Hydro One', '1-271', 'Beverly-Mwangi', 25000000, 24000000, 0.04, 1, true)],
      pending: [{ address: 'structs12wll0unjn6rzmjchnqy8e07txfeaf4w8y3x6ne', player_id: ME, player_name: 'Marklifer', hd_index: 0, validator: 'structsvaloper1ccc', reactor_id: '3-3', moniker: 'Slow Loris', amount_ualpha: 500000000, creation_height: '4100000', completion_time: '2026-12-16T10:00:00Z', eta_secs: 338400 }],
      migrations: [], reactors: [], candidates: [], totals: { fuel_ualpha: 85159001349, capacity_mw: 166838161295, commission_mw: 0, defusing_ualpha: 500000000, dead_fuel_ualpha: 0, holders: 2 }, unbonding_secs: 345600, max_entries: 7, auto_infuse: { enabled: false, keep_grams: 60000, interval_secs: 360 }, ualpha_per_gram: 1000000 },
  });
})();

/* ── D (app round 5): stance (mcp_diplomacy lists, guild_combat.rs) and this install's device (mcp_devices). ── */
(function () {
  'use strict';
  Object.assign(window.__FIX__, {
    /* A vault names its owner (recipient.rs vault derivation): the replicant-free counterparty of the SENT row is Wren. */
    mcp_send_lookup: (base => a => (String(a.query) === 'structs1tqm9l057me9pzcxfdw67raxfx8pfpn4fd4cut6' ? { query: a.query, hits: [{ kind: 'player', id: '1-682', name: 'Wren', guild_id: '0-7', guild_name: 'VitalityDAO', pfp: null, vault: a.query, address: a.query, via: 'vault', to: '1-682' }] } : base(a)))(window.__FIX__.mcp_send_lookup),
    mcp_diplomacy: a => ({ guild: a.guild, window: a.window, lists: { yours: ['0-1'], allied: [{ guild_id: '0-9', kind: 'ally', label: 'Mad Scientists' }], rival_guilds: [{ guild_id: '0-7', label: 'VitalityDAO' }] }, rows: [] }),
  });
})();

/* ── D2 (app round 5): TAKE BACK and INFUSE in place, and the record's work done for you.
   mcp_infusions reactors/candidates and mcp_infusion_preview (tools/infusions.rs: {ok, refusal, warnings, op, player_id,
   address, validator, amount_ualpha, facts}); mcp_infusion_defuse/_infuse; the generator's ticket preview (ticket_acts
   `infuse`); crew_ledger credits (crew_pay.rs Credit); each object's record (mcp_object_records); matrix_refs player cards. ── */
(function () {
  'use strict';
  const ME = '1-194', F = window.__FIX__;
  const infusions = F.mcp_infusions;
  F.mcp_infusions = a => Object.assign(JSON.parse(JSON.stringify(typeof infusions === 'function' ? infusions(a) : infusions)), {
    reactors: [{ id: '3-1', moniker: 'Hydro One', commission: 0.04, jailed: false, is_our_guild: true, validator: 'structsvaloper13-1', status: 'BOND_STATUS_BONDED' },
      { id: '3-3', moniker: 'Slow Loris', commission: 0.05, jailed: false, is_our_guild: false, validator: 'structsvaloper13-3', status: 'BOND_STATUS_BONDED' },
      { id: '3-19', moniker: 'Dross', commission: 0.06, jailed: true, is_our_guild: false, validator: 'structsvaloper13-19', status: 'BOND_STATUS_UNBONDED' }],
    candidates: [{ player_id: ME, name: 'Marklifer', alpha_ualpha: 2418250000, address: 'structs12wll0unjn6rzmjchnqy8e07txfeaf4w8y3x6ne' }] });
  const facts = (op, amount) => op === 'infuse'
    ? { balance_ualpha: 2418250000, balance_after_ualpha: 2418250000 - amount, net_mw: Math.round(amount * 0.96), commission: 0.04, capacity_mw: 166940967950, capacity_after_mw: 166940967950 + amount, load_mw: 141001002000, headroom_after_mw: 25939965950 + amount, stake_cap_headroom_ualpha: 900000000 }
    : { capacity_mw: 166940967950, capacity_after_mw: 166940967950 - amount, load_mw: 141001002000, headroom_after_mw: 25939965950 - amount, net_mw: -amount, cooldown_secs: 1814400 };
  F.mcp_infusion_preview = a => (a.op === 'infuse' && a.amountUalpha > 2418250000
    ? { ok: false, refusal: 'that is ' + a.amountUalpha / 1e6 + ' but this player holds 2418.25 of liquid Alpha', warnings: [], op: a.op, player_id: ME, address: a.address, validator: 'structsvaloper1' + a.destinationId, amount_ualpha: a.amountUalpha, facts: {} }
    : a.op === 'defuse' && a.amountUalpha > 2319001349
      ? { ok: false, refusal: 'only 2319.001349 Alpha is infused there', warnings: [], op: a.op, player_id: ME, address: a.address, validator: 'structsvaloper1' + a.destinationId, amount_ualpha: a.amountUalpha, facts: {} }
      : { ok: true, refusal: null, warnings: [], op: a.op, player_id: ME, player_name: 'Marklifer', hd_index: 0, address: a.address, validator: 'structsvaloper1' + a.destinationId, amount_ualpha: a.amountUalpha, facts: facts(a.op, a.amountUalpha) });
  F.mcp_infusion_defuse = { ok: true, tx: 'D2F05E' };
  F.mcp_infusion_infuse = { ok: true, tx: 'D21F05' };
  const ticket = F.mcp_ticket_preview, signTicket = F.mcp_ticket_sign;
  F.mcp_ticket_preview = a => (a.act === 'infuse' && a.args.generator
    ? { act: 'infuse', plan: { label: 'Burn ' + a.args.alpha + 'g into ' + a.args.generator, key: 'cmd-enter' }, effect: [{ label: 'Alpha', value: '2,418.25 → ' + (2418.25 - a.args.alpha) + 'g' }], gain_mw: a.args.alpha * 2000, signs_words: 'infuse 1 · 1 signature', signs_as: { label: 'Marklifer', id: ME, index: 0, kind: 'primary', held: true, words: 'Marklifer · 1-194' } }
    : ticket(a));
  F.mcp_ticket_sign = a => (a.act === 'infuse' ? { ok: true, key: 'infuse-1', result: { words: 'Burned ' + a.args.alpha + 'g into Field Generator' }, steps: [] } : signTicket(a));
  /* Work other players did for you: Tern refined on your planet (its record row is on page 1), and a proof for one of your
     replicants' structs (not this record's). */
  const at = iso => Date.parse(iso);
  F.crew_ledger = a => ({ credits: [
    { id: 'TX1|5-2358', ts_ms: at('2026-12-09T09:00:40Z'), room_id: '!tern:structs.test', helper_player: '1-61', object_id: '5-2358', category: 'refine', difficulty: 7, tx_hash: 'TX1', amount_base: 0, denom: 'ualpha', settled_at: null, settle_tx: null, paid_base: 0 },
    { id: 'TX2|5-9', ts_ms: at('2026-12-11T10:00:00Z'), room_id: '!tern:structs.test', helper_player: '1-61', object_id: '5-9', category: 'mine', difficulty: 6, tx_hash: 'TX2', amount_base: 0, denom: 'ualpha', settled_at: null, settle_tx: null, paid_base: 0 }],
    owed_base: 0, plan: [], spent_this_epoch: 0, unconfirmed: [] });
  const RECORDS = { '5-2358': { Struct: { id: '5-2358', type: '14', owner: ME, locationType: 'planet', locationId: '2-223', operatingAmbit: 'land' } },
    '5-9': { Struct: { id: '5-9', type: '14', owner: '1-271', locationType: 'planet', locationId: '2-4410', operatingAmbit: 'land' } },
    '1-907': { Player: { id: '1-907', planetId: '2-61', guildId: '0-7' } }, '1-88': { Player: { id: '1-88', planetId: '2-4410', guildId: '0-9' } } };
  F.mcp_object_records = a => ({ source: 'Configured chain LCD', records: (a.ids || []).map(id => (RECORDS[id] ? { id, path: '/structs/x/' + id, record: RECORDS[id], height: 4125000 } : { id, path: '/structs/x/' + id, error: 'object not found', absent: true })) });
  F.matrix_refs = a => ({ refs: (a.ids || []).filter(id => id === '1-61').map(id => ({ id, kind: 'player', title: 'Tern', subtitle: '[OH] PID #1-61' })) });
  /* A raid's other side is a player's primary address (structs-pg: seized/forfeited rows carry it as the counterparty). */
  const lookup = F.mcp_send_lookup;
  F.mcp_send_lookup = a => (String(a.query) === 'structs1marrow0000000000000000000000000000' ? { query: a.query, hits: [{ kind: 'player', id: '1-907', name: 'Marrow', guild_id: '0-7', guild_name: 'VitalityDAO', via: 'address', address: a.query, to: '1-907', to_exact: 'exact:' + a.query }] }
    : String(a.query) === 'structs1kestrel000000000000000000000000000' ? { query: a.query, hits: [{ kind: 'player', id: '1-88', name: 'Kestrel', guild_id: '0-9', guild_name: 'Mad Scientists', via: 'address', to: '1-88' }] } : lookup(a));
})();

/* ── AE (app round 8): every reactor at 4% (reactor_hooks.go), the owner's spread bonus (mcp_infusions `spread`) and each
   reactor's room under the 30% stake cap (`stake`, query_reactor_stake_share.go). HYDRO ONE 3-1 takes 900 more, SLOW LORIS
   3-3 has room, KILN 3-7 is at its cap, DROSS 3-19 is jailed. A preview says the spread bonus now and after. ── */
(function () {
  'use strict';
  const F = window.__FIX__, base = F.mcp_infusions, prev = F.mcp_infusion_preview, POOL = 3570000000000;
  const stake = (tokens, rn, rm) => ({ cap_active: true, cap_bps: 3000, tokens_ualpha: tokens, pool_ualpha: POOL, share: tokens / POOL, room_new_ualpha: rn, room_moved_ualpha: rm });
  const ROOM = { '3-1': stake(1070000000000, 900000000, 630000000), '3-3': stake(412000000000, 940000000000, 658000000000), '3-7': stake(1071000000000, 0, 0), '3-19': stake(90000000000, 1100000000000, 800000000000) };
  const PF = { '3-1': 2226241295, '3-3': 961920000 };
  const summary = pf => { const live = Object.values(pf).filter(p => p > 0), s = live.reduce((n, p) => n + p, 0), q = live.reduce((n, p) => n + p * p, 0), b = s > 0 && q > 0 ? Math.floor(s * 0.5 * Math.min(1, Math.max(0, (s * s / q - 1) / 9))) : 0; return { base_mw: s, bonus_mw: b, pct: s > 0 ? b / s : 0, reactors: live.length, even: q > 0 ? s * s / q : 0 }; };
  F.mcp_infusions = a => { const d = typeof base === 'function' ? base(a) : JSON.parse(JSON.stringify(base));
    d.reactors = [...d.reactors.filter(r => r.id !== '3-19'), { id: '3-7', moniker: 'Kiln', commission: 0.04, jailed: false, is_our_guild: false, validator: 'structsvaloper13-7', status: 'BOND_STATUS_BONDED' }, ...d.reactors.filter(r => r.id === '3-19')]
      .map(r => ({ ...r, commission: 0.04, primary_of: r.id === '3-1' ? ['0-1'] : [], stake: ROOM[r.id] }));
    d.spread = { ...summary(PF), applied_mw: 128726655, max_bps: 5000, target_extra: 9, portfolio: PF };
    return d; };
  F.mcp_infusion_preview = a => {
    const p = prev(a);
    if (a.op !== 'infuse' || !p.ok) return p;
    const gained = Math.floor(a.amountUalpha * 0.96), pf = { ...PF, [a.destinationId]: (PF[a.destinationId] || 0) + gained }, room = (ROOM[a.destinationId] || {}).room_new_ualpha;
    const over = room != null && a.amountUalpha > room;
    return { ...p, ok: !over, refusal: over ? 'reactor ' + a.destinationId + ' is at its stake cap: it can take ' + room / 1e6 + 'g more, not ' + a.amountUalpha / 1e6 + 'g' : null,
      facts: { ...p.facts, commission_mw: a.amountUalpha - gained, stake_cap_headroom_ualpha: room, stake_cap_active: true, stake_cap_room_after_ualpha: room - a.amountUalpha, spread_before: summary(PF), spread_after: summary(pf) } };
  };
})();
