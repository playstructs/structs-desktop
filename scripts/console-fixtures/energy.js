/* Sample data for the Energy room, in the shapes the desktop app returns.
 * Power is milliwatts, Alpha is ualpha, rates are base units per milliwatt per block. */
(function () {
  'use strict';
  const ME = '1-194', HEIGHT = 4050000;
  const signer = { label: 'You', id: ME, index: 0, kind: 'primary', right: null, via: 'owner', words: 'You · 1-194', held: true };
  const signedAs = { as: 'primary', player_id: ME, address: 'structs1you', founder: false };

  const rented = { id: '11-40', provider_id: '10-7', allocation_id: '6-55', owner: ME, counterparty: '1-88', capacity: 2000000, rate_amount: 3, denom_label: 'ualpha', start_block: 4045000, end_block: 4050400, blocks_remaining: 400, active: true, per_block: 6000000 };
  const sold = { id: '11-41', provider_id: '10-31', allocation_id: '6-56', owner: '1-77', counterparty: '1-77', capacity: 2000000, rate_amount: 2, denom_label: 'ualpha', start_block: 4040000, end_block: 4060000, blocks_remaining: 10000, active: true, per_block: 4000000 };

  const energy = {
    state: 'thin', own_mw: 8000000, shared_mw: 1500000, rented_mw: 500000, supply_mw: 10000000, draw_mw: 9200000, headroom_mw: 800000, load_mw: 2000000,
    build_mw: 500000, unit: 'struct', unit_mw: 500000, replicants: 3, room: 1, spare_mw: 900000, wallet_g: 2418, address: 'structs1you', player_id: ME,
    reactor: { id: '3-12', commission: 0.04, ready: true, fuel_ualpha: 5e12, infused_ualpha: 50000000 },
    substation: { id: '4-12', connections: 4 },
    destinations: [{ key: 'mine', id: '4-12', connections: 4, sharing: { allocation_id: '6-3', power_mw: 1500000 } }, { key: 'guild', id: '4-3', connections: 4852 }],
    rented_total_mw: 2000000, rentals: [rented],
    selling: { provider_id: '10-31', substation_id: '4-12', offered_mw: 5000000, sold_mw: 2000000, agreements: 1, income_g_day: 212 },
    offers: [], block_secs: 5.28, online_plan: { infuse_g: 0, pause: [] },
    keep: { enabled: false, target_builds: 0, reserve_grams: 10, interval_secs: 600 },
    infuse: { enabled: true, keep_grams: 500, interval_secs: 600, target_builds: 0, keep_powered_migrated: true },
  };

  const cells = [
    { id: ME, name: 'You', group: 'other', key: '4-12', substation: '4-12', share_mw: 1500000, capacity_mw: 8000000, draw_mw: 9200000, headroom_mw: 300000, dark: false, level: 4, stored_ore_g: 3, ready: null },
    { id: '1-271', name: 'Vanta-018', group: 'productive', key: '4-12', substation: '4-12', share_mw: 1500000, capacity_mw: 0, draw_mw: 1200000, headroom_mw: 300000, dark: false, level: 2, stored_ore_g: 1, ready: null },
    { id: '1-272', name: 'Lorraine-Hamilton', group: 'productive', key: '4-12', substation: '4-12', share_mw: 1500000, capacity_mw: 0, draw_mw: 1400000, headroom_mw: 100000, dark: false, level: 1, stored_ore_g: 0, ready: null },
    { id: '1-273', name: 'Vanta-021', group: 'bait', key: '4-3', substation: '4-3', share_mw: 5000, capacity_mw: 0, draw_mw: 300000, headroom_mw: -295000, dark: true, level: 0, stored_ore_g: null, ready: null },
  ];
  const wall = {
    scope: 'armada', scope_word: 'Armada', group_by: 'substation', height: HEIGHT, age_ms: 12000, legend: [], cells,
    groups: [{ key: '4-12', count: 3, dark: 0, stored_ore_g: 4 }, { key: '4-3', count: 1, dark: 1, stored_ore_g: null }],
    substations: [{ id: '4-12', members_in_scope: 3, dark: 0, largest_need_mw: null, capacity_mw: 10000000, load_mw: 2000000, connections: 4, share_mw: 1500000 },
      { id: '4-3', members_in_scope: 1, dark: 1, largest_need_mw: 295000, capacity_mw: 27000000, load_mw: 0, connections: 4852, share_mw: 5000 }],
    operator: ME, unread_players: [],
  };

  /* A station hands out 90% of what comes in (usable_total_mw), less what it allocates on (load_mw); drawn_mw is what its
     connections take through it. 4-12 is named by its owner; 4-3 (the guild's entry station) has no name, like most. */
  const substations = { ok: true, owner: ME, guild_id: '0-1', substations: [
    { id: '4-12', name: 'North Ring', owner: ME, guild_owned: false, closing: false, connection_count: 4, capacity_mw: 10000000, load_mw: 2000000, usable_mw: 7000000, usable_total_mw: 9000000, share_mw: 1500000, uncapped_share_mw: 1750000, connection_max_mw: 1500000, connection_max_exact_mw: '1500000', capped: true, can_update: true, standing: 'you own it', dark: 0, drawn_mw: 3900000, members_read: 4, joined: 3 },
    { id: '4-3', owner: '0-1', guild_owned: true, closing: false, connection_count: 4852, capacity_mw: 27000000, load_mw: 0, usable_mw: 24300000, usable_total_mw: 24300000, share_mw: 5000, uncapped_share_mw: 5008, connection_max_mw: 5000, connection_max_exact_mw: '5000', capped: true, can_update: false, standing: null, dark: 2, dark_need_mw: 10270000, drawn_mw: 23800000, members_read: 4852, joined: 1 },
  ] };
  /* Every allocation the player controls (their sum is the player's load_mw), and every substation on the chain. */
  const allocations = { player_id: ME, mw_per_kw: 1000000, budget: { capacity_mw: 8000000, load_mw: 2000000, structs_load_mw: 7200000, capacity_secondary_mw: 2000000, allocatable_mw: 800000, available_mw: 800000, online: true },
    allocations: [{ id: '6-3', controller: ME, creator: 'structs1you', source_object_id: ME, destination_id: '4-12', type: 'dynamic', locked: false, power_mw: 1500000 },
      { id: '6-9', controller: ME, creator: 'structs1you', source_object_id: ME, destination_id: '4-9', type: 'dynamic', locked: false, power_mw: 500000 }],
    /* Whose each station is and who sits on it (substations.rs station_who). 4-9 is the live shape of the station the
       player feeds: another player's, powering another guild whose name the pixel face cannot draw. */
    substations: [{ id: '4-12', name: 'North Ring', capacity_mw: 10000000, load_mw: 2000000, connection_count: 4, connection_capacity_mw: 1500000, connection_max_mw: 1500000, owner: ME, owner_name: 'You', closing: false, guild_id: '0-1', guild_name: 'Orbital Hydro', guild_members: 4, players_read: 4 },
      { id: '4-3', name: '', capacity_mw: 27000000, load_mw: 0, connection_count: 4852, connection_capacity_mw: 5000, connection_max_mw: 5000, owner: '0-1', owner_name: 'Orbital Hydro', closing: false, guild_id: '0-1', guild_name: 'Orbital Hydro', guild_members: 4852, players_read: 4852 },
      { id: '4-9', name: '', capacity_mw: 600000, load_mw: 0, connection_count: 2, connection_capacity_mw: 270000, connection_max_mw: 0, owner: '1-404', owner_name: 'Lorraine-Hamilton', closing: false, guild_id: '0-5', guild_name: '우주상사', guild_members: 2, players_read: 2 },
      { id: '4-40', name: 'Far Dock', capacity_mw: 90000000, load_mw: 0, connection_count: 0, connection_capacity_mw: 81000000, connection_max_mw: 0, owner: '1-902', closing: false }] };
  function capPreview(a) {
    const value = Number(a.args.value);
    return { ok: true, signed_as: signedAs, problems: [], warnings: value && value < 1400000 ? ['1 connected player(s) lose power at ' + value / 1e6 + 'KW per player'] : [],
      substation_id: a.substationId, action: 'connection_max', summary: 'Cap each player on ' + a.substationId + ' at ' + value / 1e6 + 'KW', message: 'MsgSubstationUpdateConnectionCapacityMaximum',
      payload: { substationId: a.substationId, connectionCapacityMaximum: String(a.args.value) }, standing: 'you own it', connection_count: 4, connection_max_mw: 1500000, connection_max_exact_mw: '1500000',
      new_connection_max_mw: value, share_mw: 1500000, share_after_mw: value ? Math.min(value, 2500000) : 2500000, uncapped_share_mw: 2500000,
      knocked_offline: value && value < 1400000 ? ['1-272'] : [], offline_checked: true, power_impact: { assessed: 4, losing: value && value < 1400000 ? ['1-272'] : [], regaining: [], still_short: [] }, review_key: 'a'.repeat(64) };
  }

  const market = { at_ms: 1796000000000, height: HEIGHT, providers: [
    /* The player's own offer is in the market read too, and it is the cheapest: it is never something to rent. */
    { id: '10-31', kind: 'provider', icon: 'icon-transfers', title: 'Provider 10-31', subtitle: 'From You', rows: [], actions: [], owner: { id: ME, name: 'You', tag: 'OH', pfp_attrs: null }, policy: 'openMarket',
      provider: { rate_amount: 2, rate_denom: 'ualpha', denom_label: 'μg Alpha', capacity_min: 1000000, capacity_max: 5000000, capacity_min_text: '1 kW', capacity_max_text: '5 kW', duration_min: 100, duration_max: 5000, duration_min_text: '9m', duration_max_text: '7h', open: true, rate_ualpha_per_mw_block: 2, alpha_per_kw_day: 32727.272727272728, fx_source: 'alpha', substation_id: '4-12', station_available_mw: 7000000 } },
    { id: '10-7', kind: 'provider', icon: 'icon-transfers', title: 'Provider 10-7', subtitle: 'From [TDW] Tidewright', rows: [], actions: [], owner: { id: '1-88', name: 'Tidewright', tag: 'TDW', pfp_attrs: null }, policy: 'openMarket',
      provider: { rate_amount: 1, rate_denom: 'ualpha', denom_label: 'ualpha', capacity_min: 100000, capacity_max: 4000000, capacity_min_text: '100 W', capacity_max_text: '4 kW', duration_min: 100, duration_max: 5000, duration_min_text: '9m', duration_max_text: '7h', open: true, rate_ualpha_per_mw_block: 1, alpha_per_kw_day: 16363.636363636364, fx_source: 'alpha',
        /* (The station is named and its room is not sent: the screen works it out from the station's own record.) */
        substation_id: '4-40' } },
    { id: '10-9', kind: 'provider', icon: 'icon-transfers', title: 'Provider 10-9', subtitle: 'From Cinder Works', rows: [], actions: [], owner: { id: '1-902', name: 'Cinder Works', tag: null, pfp_attrs: null }, policy: 'openMarket',
      provider: { rate_amount: 2, rate_denom: 'uguild.0-7', denom_label: 'ide', capacity_min: 1000000, capacity_max: 12500000, capacity_min_text: '1 kW', capacity_max_text: '12.5 kW', duration_min: 100, duration_max: 20000, duration_min_text: '9m', duration_max_text: '1d', open: true, rate_ualpha_per_mw_block: 2.4, alpha_per_kw_day: 39125, fx_source: 'guild bank', denom_display: 'tide' } },
    /* An unnamed seller: the chain has no name for the player, only the guild tag and the id. */
    { id: '10-14', kind: 'provider', icon: 'icon-transfers', title: 'Provider 10-14', subtitle: 'From 1-170', rows: [], actions: [], owner: { id: '1-170', name: null, tag: 'OH', pfp_attrs: null }, policy: 'openMarket',
      provider: { rate_amount: 1, rate_denom: 'uguild.0-1', denom_label: 'eep', capacity_min: 1000, capacity_max: 1000000000, capacity_min_text: '1W', capacity_max_text: '1MW', duration_min: 100, duration_max: 1000000, duration_min_text: '9m', duration_max_text: '61d', open: true, rate_ualpha_per_mw_block: 0.0000189, alpha_per_kw_day: 0.3091560335310851, fx_source: 'guild bank', denom_display: 'bleep',
        /* The live case (10-1, 10-2): it advertises 1 MW from a station that takes in 960 W and so gives 864 W. */
        substation_id: '4-4', station_available_mw: 864000 } },
    { id: '10-11', kind: 'provider', icon: 'icon-transfers', title: 'Provider 10-11', subtitle: 'From Sable Grid', rows: [], actions: [], owner: { id: '1-1204', name: 'Sable Grid', tag: null, pfp_attrs: null }, policy: 'guildMarket',
      provider: { rate_amount: 1, rate_denom: 'uguild.0-5', denom_label: 'ack', denom_display: 'snack', capacity_min: 50000, capacity_max: 400000, capacity_min_text: '50 W', capacity_max_text: '400 W', duration_min: 50, duration_max: 500, duration_min_text: '4m', duration_max_text: '44m', open: false, rate_ualpha_per_mw_block: 3.3e-7, alpha_per_kw_day: 0.005455090909090909, fx_source: 'guild bank' } },
  /* The backend's own summary is over EVERY offer on the chain: its lowest is the guild-only one, its median the player's own. */
  ], best_alpha_per_kw_day: 0.005455090909090909, median_alpha_per_kw_day: 8151, priced: 5, unpriced: 0, open_capacity_mw: 22364000 };

  const provider = { id: '10-31', owner: ME, guild_owned: false, substation_id: '4-12', substation_closing: false, rate: { denom: 'ualpha', amount: '2' }, access: 'openMarket',
    capacity_min: 1000000, capacity_max: 5000000, duration_min: 100, duration_max: 5000, provider_penalty: '0.1', consumer_penalty: '0', earnings: [{ denom: 'ualpha', amount: '1840000000' }], collateral: [],
    agreements: [{ id: '11-41', owner: '1-77', capacity_mw: 2000000, start_block: 4040000, end_block: 4060000, blocks_left: 10000 }], sold_mw: 2000000, income_per_block: 4000000, agreements_error: null, station_available_mw: 7000000 };
  function providerPreview(a) {
    const words = { withdraw: '10-31 pays out its earnings', delete: 'Delete 10-31', access: '10-31 sells to ' + ((a.args && a.args.policy) || '?'), capacity_max: 'Largest contract ' + (a.args && a.args.value) + ' mW' };
    return { ok: true, signed_as: signedAs, problems: [], warnings: a.action === 'delete' ? ['1 open agreement(s) close at the provider penalty'] : [], provider_id: a.providerId, action: a.action, summary: words[a.action] || a.action,
      message: 'MsgProvider', payload: { providerId: a.providerId, ...(a.args || {}) }, earnings: provider.earnings, collateral: [], open_agreements: 1,
      /* F11: END OFFER pays each renter their unused collateral plus the provider's penalty, then drains the rest. */
      settlement: a.action === 'delete' ? { denom: 'ualpha', height: 5000, renters: [{ agreement_id: '11-41', owner: '1-77', capacity_mw: 2000000, unused_back: '540000000', penalty: '60000000', paid: '600000000' }], unused_back: '540000000', penalty: '60000000', pools: '1900000000', keeps: '1300000000', short: false } : null };
  }

  const infusePreview = a => {
    const amount = a.amountUalpha, have = 2418000000;
    if (a.op === 'infuse' && amount > have) return { ok: false, refusal: 'that is ' + amount / 1e6 + ' but this player holds 2418 of liquid Alpha', warnings: [], op: 'infuse', player_id: ME, player_name: 'You', hd_index: 0, address: 'structs1vault194', validator: 'structsvaloper1aaa', amount_ualpha: amount, facts: {} };
    const gained = Math.round(amount * 0.002);
    if (a.op === 'infuse') return { ok: true, refusal: null, warnings: [], op: 'infuse', player_id: ME, player_name: 'You', hd_index: 0, address: 'structs1vault194', validator: a.destinationId === '3-40' ? 'structsvaloper1bbb' : 'structsvaloper1aaa', amount_ualpha: amount,
      facts: { balance_ualpha: have, balance_after_ualpha: have - amount, gained_mw: gained, bonus_before_mw: 0, bonus_after_mw: 0, bonus_applied_mw: 0, bonus_change_mw: 0, net_mw: gained, ratio: 1, commission_mw: Math.round(gained * 0.04), commission: 0.04,
        capacity_mw: 10000000, capacity_after_mw: 10000000 + gained, load_mw: 9200000, headroom_after_mw: 800000 + gained, online_after: true, stake_cap_headroom_ualpha: null } };
    return { ok: true, refusal: null, warnings: a.op === 'migrate' ? ['commission rises from 4.0% to 10.0% on the moved fuel'] : [], op: a.op, player_id: ME, player_name: 'You', hd_index: 0, address: a.address, validator: 'structsvaloper1aaa', amount_ualpha: amount,
      facts: { staked_ualpha: 50000000, from_reactor: a.destinationId, to_reactor: a.targetId, from_commission: 0.04, to_commission: 0.1, capacity_lost_mw: gained, capacity_gained_mw: gained, net_mw: -6000, capacity_mw: 10000000, capacity_after_mw: 10000000 - gained, load_mw: 9200000, headroom_after_mw: 800000 - gained, online_after: true, cooldown_secs: 345600 } };
  };

  const sweepEntries = [{ player_id: '1-271', index: 3, name: 'Vanta-018', amount_ualpha: '40000000000', alpha_before: 40500 }, { player_id: '1-272', index: 4, name: 'Vanta-019', amount_ualpha: '1200000000', alpha_before: 1700 }];
  const loops = { sweep: { enabled: true, interval_secs: 900, min_send_alpha: 5, keep_reserve_alpha: 500, min_charge: 8, max_sends_per_scan: 25, include_bait: false, dry_run: false },
    infuse: { enabled: true, keep_grams: 500, interval_secs: 600, target_builds: 0, keep_powered_migrated: true } };
  const sendPreview = a => {
    const row = a.args.to[0], exp = 1e6, bal = a.args.denom === 'ualpha' ? 2418000000 : 4200000000, unit = a.args.denom === 'ualpha' ? 'g' : ' Hydro';
    const out = { act: a.act, plan: { label: 'Send ' + row.amount / exp + unit + ' · ' + row.player, key: 'cmd-enter' }, effect: [{ label: 'You', value: bal / exp + ' → ' + (bal - row.amount) / exp + unit }, { label: row.player, value: '+' + row.amount / exp + unit }],
      signs: [{ msg: 'send', count: 1 }], signs_words: 'send 1 · 1 signature', signatures: 1, steps: [{ msg: 'send', done: false, signs_as: signer }], built_at_block: HEIGHT, signs_as: signer, signs_as_list: [signer], signers: { 'send@1-194': signer }, balance: bal };
    if (row.amount > bal) out.refusal = { words: 'Send not sent · ' + row.amount / exp + ' of ' + bal / exp + ' held', code: 'balance' };
    return out;
  };

  /* ── Allocations and stations (power_grid.rs) ── */
  const FOUNDER = { label: 'Dockmaster', id: '1-5124', index: 3015, kind: 'founder', right: 'Source allocation', via: 'guild_owner', words: 'Dockmaster · 1-5124 · your founder account' };
  const OH = { id: '0-1', name: 'Orbital Hydro' }, WJ = { id: '0-5', name: '우주상사' }, DU = { id: '0-9', name: 'Dockside Union' }, TW = { id: '0-7', name: 'Tidewright' };
  const st = (id, o) => ({ id, name: null, owner: '', owner_name: null, closing: false, entry_of: [], ours: false, load_mw: 0, connection_max_mw: 0, dark: 0, dark_need_mw: null, yours: 0, guild_count: 0, guilds: [], ...o,
    ...(o.capacity_mw == null ? {} : { usable_mw: o.capacity_mw * 0.9 - (o.load_mw || 0), usable_total_mw: o.capacity_mw * 0.9, players_read: o.connections }) });
  const gridStations = [
    st('4-3', { owner: '1-1', owner_name: 'Sable', entry_of: [OH], capacity_mw: 27000000, share_mw: 5000, uncapped_share_mw: 5008, connections: 4852, drawn_mw: 23800000, hungriest_mw: 4900, dark: 1, dark_need_mw: 10270000, yours: 1, guild_count: 2, guilds: [{ ...OH, members: 4846, dark: 1 }, { ...TW, members: 4, dark: 0 }, { id: '', name: null, members: 2, dark: 0 }] }),
    st('4-5', { owner: '1-88', owner_name: 'Marrow', entry_of: [TW], capacity_mw: 10300000000, share_mw: 7600000, connections: 1204, drawn_mw: 5900000000, guild_count: 1, guilds: [{ ...TW, members: 1188, dark: 0 }] }),
    st('4-9', { owner: '1-404', owner_name: 'Lorraine-Hamilton', capacity_mw: 600000, share_mw: 270000, connections: 2, drawn_mw: 120000, guild_count: 1, guilds: [{ ...WJ, members: 2, dark: 0 }] }),
    st('4-12', { name: 'North Ring', owner: ME, owner_name: 'You', ours: true, capacity_mw: 10000000, load_mw: 2000000, share_mw: 1500000, uncapped_share_mw: 1750000, connections: 4, connection_max_mw: 1500000, drawn_mw: 3900000, hungriest_mw: 1400000, yours: 3, guild_count: 1, guilds: [{ ...OH, members: 4, dark: 0 }] }),
    st('4-40', { name: 'Far Dock', owner: '1-902', owner_name: 'Cinder', capacity_mw: 90000000, share_mw: 81000000, connections: 0, drawn_mw: 0 }),
    st('4-61', { owner: '0-9', owner_name: 'Dockside Union', ours: true, entry_of: [DU], capacity_mw: 10500000000, share_mw: 393750000, connections: 24, drawn_mw: 1000000000, hungriest_mw: 210000000, guild_count: 1, guilds: [{ ...DU, members: 24, dark: 0 }] }),
  ];
  const gridSources = [
    { id: ME, kind: 'player', name: 'You', guild: null, primary: true, capacity_mw: 8000000, load_mw: 2000000, spare_mw: 6000000, allocations: 2, automated: false, signs_as: signer },
    { id: '0-9', kind: 'guild', name: 'Dockside Union', guild: DU, primary: false, capacity_mw: 91700000000, load_mw: 11000000000, spare_mw: 80700000000, allocations: 2, automated: false, signs_as: FOUNDER },
    { id: '0-18', kind: 'guild', name: 'Low Tide', guild: { id: '0-18', name: 'Low Tide' }, primary: false, capacity_mw: 8400000000, load_mw: 0, spare_mw: 8400000000, allocations: 0, automated: false, signs_as: { ...FOUNDER, label: 'Tidekeeper', id: '1-5125', index: 3016 } },
    { id: '4-12', kind: 'substation', name: 'North Ring', guild: null, primary: false, capacity_mw: 9000000, load_mw: 2000000, spare_mw: 7000000, allocations: 0, automated: false, signs_as: signer },
    { id: '1-271', kind: 'player', name: 'Vanta-018', guild: null, primary: false, capacity_mw: 500000, load_mw: 0, spare_mw: 500000, allocations: 0, automated: false, signs_as: { ...signer, label: 'Vanta-018', id: '1-271', index: 3, kind: 'replicant' } },
  ];
  const al = (id, o) => ({ id, kind: 'dynamic', source: ME, source_name: 'You', destination: '', controller: ME, controller_name: 'You', falls: 1, of: 2, yours: true, can_power: true, can_stop: true, can_move: true, ...o });
  const gridAllocs = [
    al('6-3', { destination: '4-12', power_mw: 1500000 }),
    al('6-9', { destination: '4-9', power_mw: 500000, falls: 2, kind: 'static', can_power: false, can_stop: false }),
    al('6-310', { source: '0-9', source_name: 'Dockside Union', controller: '0-9', controller_name: 'Dockside Union', destination: '4-61', power_mw: 10500000000 }),
    al('6-322', { source: '0-9', source_name: 'Dockside Union', controller: '0-9', controller_name: 'Dockside Union', power_mw: 500000000, falls: 2 }),
    al('6-55', { source: '4-40', source_name: null, kind: 'providerAgreement', destination: '4-12', power_mw: 2000000, falls: 1, of: 1, yours: false, can_power: false, can_stop: false }),
  ];
  const grid = { ok: true, player_id: ME, sources: gridSources, allocations: gridAllocs, stations: gridStations };
  const players = [
    { id: '1-4384', name: 'Bolo', guild: OH, own_mw: 0, draw_mw: 10270000, takes_mw: 5000, needs_mw: 10270000, yours: false },
    { id: ME, name: 'You', guild: OH, own_mw: 8000000, draw_mw: 9200000, takes_mw: 1200000, needs_mw: null, yours: true },
    { id: '1-271', name: 'Vanta-018', guild: OH, own_mw: 0, draw_mw: 1200000, takes_mw: 1200000, needs_mw: null, yours: true },
  ];
  const gridStation = a => {
    const s = gridStations.find(x => x.id === a.station), mine = s.ours, dark = a.view === 'dark';
    const rows = players.filter(p => (s.id === '4-3' ? p.needs_mw != null : p.needs_mw == null) && (!dark || p.needs_mw != null) && (!a.find || p.name.toLowerCase().includes(a.find.toLowerCase())));
    const fed = s.id === '4-3' ? [{ id: '6-40', kind: 'static', power_mw: 20000000, object: '1-1', name: 'Sable', guild: OH, yours: false }, { id: '6-41', kind: 'dynamic', power_mw: 7000000, object: '1-61', name: 'Tern', guild: OH, yours: false }]
      : gridAllocs.filter(x => x.destination === s.id).map(x => ({ id: x.id, kind: x.kind, power_mw: x.power_mw, object: x.source, name: x.source_name, guild: null, yours: x.yours }));
    return { ok: true, station: s, fed_by: fed, gives: [], players: { total: rows.length, page: 0, per: 10, rows }, may: mine ? { cap: signer, players: signer, close: signer, give: signer } : {} };
  };
  const shiftOf = (id, add, conns) => { const s = gridStations.find(x => x.id === id), n = s.connections + (conns || 0), after = Math.min(Math.floor(Math.max(0, (s.capacity_mw + add) * 0.9 - s.load_mw) / Math.max(1, n)), s.connection_max_mw || Infinity), lit = s.dark && after >= s.dark_need_mw;
    return { id, connections: s.connections, connections_after: n, share_mw: s.share_mw, share_after_mw: after, capped: !!s.connection_max_mw && after >= s.connection_max_mw, checked: true, losing: { count: 0, players: [] }, regaining: lit ? { count: 1, players: [{ id: '1-4384', name: 'Bolo' }] } : { count: 0, players: [] }, still_short: s.dark && !lit ? { count: 1, players: [{ id: '1-4384', name: 'Bolo' }] } : { count: 0, players: [] } }; };
  const gridPreview = ({ act, args: a }) => {
    const step = (words, s) => ({ words, signs_as: s }), out = { ok: true, act, title: act, problems: [], warnings: [], effect: {}, steps: [], review_key: 'c'.repeat(64) }, x = a.allocation && gridAllocs.find(y => y.id === a.allocation);
    if (act === 'allocate' || (act === 'build_station' && !a.allocation)) {
      const src = gridSources.find(y => y.id === a.source), mw = a.kind === 'automated' ? src.capacity_mw : a.power_mw;
      if (mw > src.spare_mw) out.problems.push('the source can spare ' + src.spare_mw / 1e6 + 'KW');
      out.effect.source = { id: src.id, spare_mw: src.spare_mw, spare_after_mw: Math.max(0, src.spare_mw - mw) };
      /* power_grid.rs giver_stays_on: yours to give, and your own structs run on it. */
      if (src.id === ME && mw > 800000 && mw <= src.spare_mw) out.warnings.push(ME + ' goes offline: its own structs need ' + (mw - 800000) / 1e6 + 'kW of this');
      const same = act === 'allocate' && a.kind === 'dynamic' && a.to && gridAllocs.find(y => y.source === a.source && y.destination === a.to && y.kind === 'dynamic');
      if (same) { out.effect.grows = { id: same.id, power_mw: same.power_mw, power_after_mw: same.power_mw + mw }; out.steps.push(step(same.id + ' carries more', src.signs_as)); } else out.steps.push(step('make a ' + a.kind + ' allocation', src.signs_as));
      if (a.to) { out.effect.station = shiftOf(a.to, mw); if (!same) out.steps.push(step('connect it to ' + a.to, src.signs_as)); }
      if (act === 'build_station') out.effect.built = { capacity_mw: mw, usable_mw: mw * 0.9 };
    }
    if (act === 'build_station') { if (a.allocation) out.effect.built = { capacity_mw: x.power_mw, usable_mw: x.power_mw * 0.9 }; out.steps.push(step('build the substation on it', signer)); if (a.name) out.steps.push(step('name it ' + a.name, signer)); }
    if (act === 'set_power') { if (a.power_mw > 7500000) out.problems.push(x.source + ' can give ' + x.id + ' 7.5kW at most'); out.effect.power = { power_mw: x.power_mw, power_after_mw: a.power_mw, up_to_mw: 7500000 }; out.effect.station = shiftOf(x.destination, a.power_mw - x.power_mw); out.steps.push(step(x.id + ' carries more', signer)); }
    if (act === 'stop') { out.effect.source = { id: ME, spare_mw: 6000000, spare_after_mw: 6000000 + x.power_mw }; out.effect.station = shiftOf(x.destination, -x.power_mw); out.steps.push(step('stop ' + x.id, signer)); }
    if (act === 'connect') { out.effect.station = shiftOf(a.to, x.power_mw); if (x.destination) out.effect.left = shiftOf(x.destination, -x.power_mw); out.steps.push(step('connect ' + x.id, x.controller === ME ? signer : FOUNDER)); }
    if (act === 'disconnect') { out.effect.left = shiftOf(x.destination, -x.power_mw); out.steps.push(step('disconnect ' + x.id, signer)); }
    if (act === 'transfer') { out.effect.to = { id: a.to, name: 'Sable' }; out.warnings.push('they will decide where this power goes'); out.steps.push(step(a.to + ' controls ' + x.id, signer)); }
    if (act === 'split') { const each = Math.floor(x.power_mw / a.parts); out.effect.parts = { count: a.parts, each_mw: each, first_mw: x.power_mw - each * (a.parts - 1), destination: x.destination }; for (let i = 0; i < 2 * a.parts - 1; i++) out.steps.push(step(i ? (i % 2 ? 'make one part' : 'connect it to ' + x.destination) : x.id + ' carries less', signer)); }
    if (act === 'restore') { out.effect.restored = a.items.map(i => ({ ...shiftOf(i.to, i.power_mw), source: i.source, power_mw: i.power_mw })); for (const i of a.items) out.steps.push(step('make it again from ' + i.source, signer), step('connect it to ' + i.to, signer)); }
    if (act === 'offer') { const s = gridStations.find(y => y.id === a.station), left = s.usable_mw; if (a.power_mw > left) out.problems.push(a.station + ' has ' + left / 1e6 + 'KW left to give'); out.effect.left = { left_mw: left }; out.effect.station = shiftOf(a.station, -a.power_mw / 0.9); if (s.drawn_mw && a.power_mw > s.usable_mw - s.drawn_mw) out.effect.station.losing = { count: 2, players: [{ id: '1-272', name: 'Lorraine-Hamilton' }, { id: '1-271', name: 'Vanta-018' }] }; out.steps.push(step('offer it from ' + a.station, signer)); }
    if (act === 'name_station') out.steps.push(step('name ' + a.station, signer));
    /* Yours off one station by count (the dark first), or the ones named. */
    if (act === 'move_players') { const picked = a.players || cells.filter(c => c.id !== ME && c.key === a.from).slice(0, a.count).map(c => c.id), left = a.from || '4-3';
      out.effect.picked = picked; out.effect.station = shiftOf(a.station, 0, picked.length); out.effect.movers_short = []; out.effect.from = [{ ...shiftOf(left, 0, -picked.length), leaving: picked.length }]; out.effect.unplaced = 0; if (!picked.length) out.problems.push('nobody of yours to move'); out.steps.push(step('connect them', signer)); }
    /* Several of your allocations at once (power_grid.rs `share`): what each source keeps and each station then gives. */
    if (act === 'share') {
      const ch = (a.changes || []).map(c => ({ x: gridAllocs.find(y => y.id === c.allocation), want: c.power_mw })).filter(c => c.want !== c.x.power_mw), gives = {}, gets = {};
      for (const { x: y, want } of ch) { if (!y.can_power) out.problems.push(y.id + ' is ' + y.kind + ': its power cannot be changed'); gives[y.source] = (gives[y.source] || 0) + want - y.power_mw; if (y.destination) gets[y.destination] = (gets[y.destination] || 0) + want - y.power_mw; out.steps.push(step(want ? y.id + ' carries ' + want / 1e6 + 'KW' : 'stop ' + y.id, signer)); }
      if (!ch.length) out.problems.push('nothing has changed');
      out.effect.sources = Object.keys(gives).map(id => { const y = gridSources.find(z => z.id === id); if (gives[id] > y.spare_mw) out.problems.push(id + ' can give ' + y.spare_mw / 1e6 + 'KW more'); return { id, spare_mw: y.spare_mw, spare_after_mw: Math.max(0, y.spare_mw - gives[id]) }; });
      out.effect.stations = Object.keys(gets).map(id => { const v = shiftOf(id, gets[id]), y = gridStations.find(z => z.id === id); return y.hungriest_mw && !y.dark && v.share_after_mw < y.hungriest_mw ? { ...v, losing: { count: 1, players: [{ id: '1-272', name: 'Lorraine-Hamilton' }] } } : v; });
    }
    if (act === 'close_station') { out.effect.players = gridStations.find(y => y.id === a.station).connections; out.effect.ends = [{ id: '6-3', power_mw: 1500000, source: ME, source_name: 'You', gives: false, only_disconnects: false }, { id: '6-55', power_mw: 2000000, source: '4-40', source_name: null, gives: false, only_disconnects: true }, { id: '6-41', power_mw: 2000000, source: a.station, source_name: null, gives: true, only_disconnects: false }];
      /* F11: the rental it sold ends; its renter is paid the offer's penalty and their unused collateral. */
      out.effect.sold_rentals = [{ agreement_id: '11-41', allocation_id: '6-41', provider_id: '10-31', owner: '1-77', owner_name: 'Tern', capacity_mw: 2000000, denom: 'ualpha', unused_back: '540000000', penalty: '60000000' }];
      out.effect.sold_totals = [{ denom: 'ualpha', penalty: '60000000', unused_back: '540000000' }]; if (a.to) out.effect.station = shiftOf(a.to, 0, 4); else out.warnings.push('4 players will be on no station'); out.steps.push(step('close ' + a.station, signer)); }
    if (out.problems.length) out.ok = false;
    return out;
  };

  /* ── What your power will do (power_outlook.rs) ── */
  const NOW = 1796000000000, ev = (in_secs, what, object, name, count, change_mw, after_mw, who_) => ({ in_secs, what, object, who: who_ || null, name, count, change_mw, after_mw });
  const subjects = [
    { id: '4-12', kind: 'substation', name: 'North Ring', headroom_mw: 100000, need_mw: 1400000, supply_mw: 9000000, players: 4, dark: 0, short_in_secs: 2112, worst_mw: -350000, fix_mw: 1556000,
      events: [ev(2112, 'rental_in', '6-55', 'Marrow', 1, -450000, -350000, '1-88'), ev(52800, 'rental_out', '6-56', 'Cinder', 1, 100000, -250000, '1-77')] },
    { id: ME, kind: 'player', name: 'You', headroom_mw: 800000, need_mw: 0, supply_mw: 10000000, players: 1, dark: 0, short_in_secs: null, worst_mw: 350000, fix_mw: 0,
      events: [ev(1500, 'build', '5-31', 'Ore Refinery', 2, 0, 800000), ev(2112, 'rental_in', '6-55', 'Marrow', 1, -450000, 350000, '1-88')] },
    { id: '0-9', kind: 'guild', name: 'Dockside Union', headroom_mw: 80700000000, need_mw: 0, supply_mw: 91700000000, players: 0, dark: 0, short_in_secs: null, worst_mw: 80700000000, fix_mw: 0, events: [] },
  ];
  const pastOf = s => [[NOW - 86400000, s.headroom_mw + s.supply_mw * 0.05], [NOW - 61000000, s.headroom_mw + s.supply_mw * 0.02], [NOW - 30000000, s.headroom_mw + s.supply_mw * 0.04], [NOW - 9000000, s.headroom_mw]];
  const outlook = ({ subject }) => { const s = subjects.find(x => x.id === subject) || subjects[0]; return { ok: true, player_id: ME, subjects, subject: s, past: pastOf(s), stations: gridStations, sources: gridSources, now_ms: NOW }; };
  const falls = [{ id: '6-3', source: ME, destination: '4-12', power_mw: 1500000, still_over_mw: 4700000, dark: 2 }, { id: '6-9', source: ME, destination: '4-9', power_mw: 500000, still_over_mw: 4200000, dark: 1 }];
  const myLosses = [
    { id: '5-2300', kind: 'generator', name: 'Field Generator', from: '', power_mw: 6700000, left_mw: -5900000, falls: 2, routes: 2, dark: 4, steps: falls },
    { id: '3-12', kind: 'reactor', name: 'AAA', from: '', power_mw: 1200000, left_mw: -400000, falls: 1, routes: 2, dark: 2, steps: [{ ...falls[0], still_over_mw: 0 }] },
    { id: '4-12', kind: 'share', name: null, from: '4-12', power_mw: 1500000, left_mw: -700000, falls: 0, routes: 2, dark: 1, steps: [] },
  ];
  const stationLosses = [{ id: '6-55', kind: 'rental', name: null, from: '4-40', power_mw: 2000000, left_mw: -350000, falls: 0, routes: 0, dark: 2, steps: [] }, { id: '6-3', kind: 'allocation', name: 'You', from: ME, power_mw: 1500000, left_mw: -237500, falls: 0, routes: 0, dark: 1, steps: [] }];
  const losses = ({ subject, loss, allocation, powerMw }) => {
    const s = subjects.find(x => x.id === subject) || subjects[1], rows = (s.id === ME ? myLosses : s.kind === 'substation' ? stationLosses : [{ id: s.id, kind: 'stake', name: null, from: '', power_mw: s.supply_mw, left_mw: -11000000000, falls: 2, routes: 2, dark: 20, steps: [{ id: '6-310', source: s.id, destination: '4-61', power_mw: 10500000000, still_over_mw: 0, dark: 20 }] }])
      .map(l => (allocation === '6-3' && powerMw < 1200000 && l.id === '3-12' ? { ...l, left_mw: 100000, falls: 0, dark: 0, steps: [] } : l));
    const chosen = (rows.find(l => l.id === loss) || (s.id === ME ? rows[1] : rows[0])).id;
    return { ok: true, player_id: ME, subjects: subjects.map(({ id, kind, name }) => ({ id, kind, name })), subject: s, losses: rows, chosen, stations: gridStations, sources: gridSources,
      remedies: chosen === '3-12' ? [{ act: 'set_power', allocation: '6-3', destination: '4-12', power_mw: 1100000, less_mw: 400000, each_before_mw: 1500000, each_after_mw: 1410000, dark_now: 0, dark_after: 0 }, { act: 'split', allocation: '6-3', destination: '4-12', parts: 4, signatures: 7, dark_now: 0, dark_after: 1 }] : [] };
  };
  const overview = { ok: true, player_id: ME, grid, share_mw: 1500000, structs_mw: 7200000, home: '4-12', soonest: subjects[0], worst: { ...myLosses[0], subject: { id: ME, name: 'You' } },
    fix: { subject: { id: ME, name: 'You' }, loss: myLosses[1], remedy: { act: 'set_power', allocation: '6-3', destination: '4-12', power_mw: 1100000, less_mw: 400000, each_before_mw: 1500000, each_after_mw: 1410000, dark_now: 0, dark_after: 0 } }, gone: [] };
  const rentedDays = Array.from({ length: 30 }, (_, i) => (i < 4 ? 0 : 1000000 * (2 + ((i * 7) % 9))));
  const prices = ({ series, windowS }) => ({ start_ms: Date.now() - windowS * 1000, end_ms: Date.now(), step_ms: windowS * 6.25, series: series.map(q => ({ ...q, values: Array.from({ length: 160 }, (_, i) => (i < 20 ? null : 0.3 + ((i * 13) % 40) / 100)) })) });

  Object.assign(window.__FIX__, {
    mcp_power_overview: overview,
    mcp_power_outlook: outlook,
    mcp_power_losses: losses,
    mcp_power_rented: { ok: true, days: rentedDays, agreements: 61 },
    terminal_chart_series: prices,
    terminal_guild_banks: { at_ms: NOW, banks: [{ denom: 'uguild.0-7', guild_id: '0-7', name: 'Tidewright', token_name: 'tide', ratio: 0.5, supply: 1e9, collateral: 5e8 }, { denom: 'uguild.0-1', guild_id: '0-1', name: 'Orbital Hydro', token_name: 'bleep', ratio: 0.0000189, supply: 1e12, collateral: 2e7 }] },
    terminal_energy: energy,
    mcp_grid: grid,
    mcp_grid_stations: { ok: true, stations: gridStations },
    mcp_grid_station: gridStation,
    mcp_grid_preview: gridPreview,
    mcp_grid_act: a => ({ ok: true, made: { allocation: a.act === 'allocate' ? '6-400' : null, station: a.act === 'build_station' ? '4-80' : null }, steps: 1 }),
    /* The guild's wall holds members who are not the player's own: Bolo (the live needs-you row: no power on the entry
       station, 71 days idle) and the guild's owner, who is on no station at all. */
    viz_wall: a => {
      const guild = /^guild:/.test(a.scope || ''), all = guild ? [...cells, { id: '1-4384', name: 'Bolo', group: 'other', key: '4-3', substation: '4-3', share_mw: 5000, capacity_mw: 0, draw_mw: 10270000, headroom_mw: -10265000, dark: true, level: 0, stored_ore_g: 0, ready: null },
        { id: '1-1', name: '1-1', group: 'other', key: 'none', substation: null, share_mw: null, capacity_mw: 0, draw_mw: 25000, headroom_mw: -25000, dark: true, level: 0, stored_ore_g: 0, ready: null }] : cells;
      const subsOf = guild ? wall.substations.map(s => (s.id === '4-3' ? { ...s, members_in_scope: 2, dark: 2, largest_need_mw: 10270000 } : s)) : wall.substations;
      if (a.station) return { ...wall, scope: a.scope, cells: all.filter(c => c.substation === a.station), substations: subsOf.filter(s => s.id === a.station) };
      return guild ? { ...wall, scope: a.scope, scope_word: 'Orbital Hydro', cells: all, substations: subsOf } : wall;
    },
    mcp_orders_status: { orders: [{ id: 'infuse', name: 'Infuse', group: 'economy', room: 'industry', scope: 'primary', state: 'running', budget: { used: 0, limit: 6, unit: 'infuses/h' }, set_by: { actor: 'YOU', at_ms: 0 }, spends_charge: false, on: true },
      { id: 'sweep', name: 'Sweep', group: 'economy', room: 'industry', scope: 'armada', state: 'running', budget: { used: 2, limit: 25, unit: 'sends/h' }, set_by: { actor: 'YOU', at_ms: 0 }, spends_charge: true, on: true }], counts: {}, rooms: {}, signing: {}, held: [] },
    mcp_orders_hold: { held: ['infuse'], dropped_writes: 0, dropped: [], resume_n: 1, newly: ['infuse'] },
    mcp_orders_resume: { resumed: ['infuse'], resume_n: 0 },
    mcp_roster: { refreshed_at_ms: 1796820000000, refreshing: false, current_block: HEIGHT, read_at_ms: 1796820005000, perception: null, native_stream_current: true, perception_refreshing: false,
      rows: [{ index: null, player_id: ME, name: 'You', chain_name: 'You', role: 'primary', alpha_ualpha: 2418000000, ore: 3, load: 2000000, capacity: 8000000, structs_load: 7200000, err: null },
        { index: 3, player_id: '1-271', name: 'Vanta-018', chain_name: null, role: 'productive', alpha_ualpha: 40500000000, ore: 0, load: 0, capacity: 0, structs_load: 1200000, err: null }] },
    mcp_profiles_get: { profiles: [{ id: 'productive' }], assignments: [] },

    mcp_infusions: { player_id: ME, address: 'structs1you', guild_id: '0-1', diversity_bonus_mw: 100000,
      infusions: [{ key: '3-12|structs1you', destination_type: 'reactor', destination_id: '3-12', destination_label: '3-12 · Aaa', guild_id: '0-1', validator: 'structsvaloper1aaa', moniker: 'Aaa', validator_jailed: false, validator_status: 'BOND_STATUS_BONDED',
        player_id: ME, player_name: 'You', hd_index: 0, address: 'structs1you', vault_held: false, fuel_ualpha: 50000000, power_mw: 1250000, capacity_mw: 1200000, commission: 0.04, commission_mw: 50000, ratio: 1, defusing_ualpha: 0, dead: false, generator_disabled: false, reversible: true, destroyed: false,
        holder_grid: { capacity_mw: 10000000, load_mw: 2000000, structs_load_mw: 7200000, capacity_secondary_mw: 0, allocatable_mw: 800000 } },
      /* A generator: a struct on the home planet. Its Alpha never comes back, and it has no validator. */
      { key: '5-2300|structs1you', destination_type: 'struct', destination_id: '5-2300', destination_label: '5-2300 · Field Generator', guild_id: '', validator: '', moniker: '', validator_jailed: false, validator_status: '',
        player_id: ME, player_name: 'You', hd_index: 0, address: 'structs1you', vault_held: false, fuel_ualpha: 3350000000, power_mw: 6700000, capacity_mw: 6700000, commission: 0, commission_mw: 0, ratio: 2, defusing_ualpha: 0, dead: false, generator_disabled: false, reversible: false, destroyed: false,
        holder_grid: { capacity_mw: 10000000, load_mw: 2000000, structs_load_mw: 7200000, capacity_secondary_mw: 0, allocatable_mw: 800000 } }],
      pending: [{ address: 'structs1you', player_id: ME, player_name: 'You', hd_index: 0, validator: 'structsvaloper1aaa', reactor_id: '3-12', moniker: 'Aaa', amount_ualpha: 2000000, creation_height: '3894025', completion_time: '2026-12-15T10:00:00Z', eta_secs: 338400 }],
      migrations: [],
      reactors: [{ id: '3-12', validator: 'structsvaloper1aaa', guild_id: '0-1', is_our_guild: true, commission: 0.04, moniker: 'Aaa', jailed: false, status: 'BOND_STATUS_BONDED', stake_commission: 0.05, our_fuel_ualpha: 50000000, infusers: 7, net_mw_per_gram: 2000 },
        { id: '3-40', validator: 'structsvaloper1bbb', guild_id: '0-1', is_our_guild: true, commission: 0.1, moniker: 'Bbb', jailed: true, status: 'BOND_STATUS_UNBONDED', stake_commission: 0.1, our_fuel_ualpha: 0, infusers: 2, net_mw_per_gram: null }],
      candidates: [{ player_id: ME, name: 'You', address: 'structs1you', hd_index: 0, alpha_ualpha: 2418000000, capacity_mw: 10000000, load_mw: 9200000 }],
      totals: { fuel_ualpha: 3400000000, capacity_mw: 7900000, commission_mw: 50000, defusing_ualpha: 2000000, dead_fuel_ualpha: 0, holders: 1 }, unbonding_secs: 345600, max_entries: 7, auto_infuse: { enabled: true, keep_grams: 500, interval_secs: 600 }, ualpha_per_gram: 1000000 },
    mcp_infusion_preview: infusePreview,
    mcp_infusion_infuse: a => ({ ok: true, tx: '(pending)', preview: infusePreview({ op: 'infuse', destinationId: a.reactorId, amountUalpha: a.amountUalpha }) }),
    mcp_infusion_defuse: { ok: true, tx: 'A1B2' },
    mcp_infusion_migrate: { ok: true, tx: 'A1B3' },
    mcp_infusion_cancel_defusion: { ok: true, tx: 'A1B4' },
    mcp_infusion_restart: { ok: true, tx: 'A1B5' },

    terminal_substations: substations,
    mcp_allocations: allocations,
    terminal_change_agreement: a => ({ state: 'submitted', action: a.action, tx: 'C0FFEE' }),
    terminal_substation_preview: capPreview,
    terminal_substation_action: a => ({ ok: true, summary: capPreview(a).summary, preview: capPreview(a), tx: 'ABCDEF' }),
    terminal_contribution_sources: { operator: ME, players: [{ id: ME, name: 'You' }, { id: '1-271', name: 'Vanta-018' }] },
    terminal_contribution_source: a => ({ player_id: a.player, name: a.player === ME ? 'You' : 'Vanta-018', own_mw: 8000000, load_mw: 2000000, headroom_mw: 800000, incoming_mw: 1500000, substation: { id: '4-12' },
      destinations: [{ key: 'mine', id: '4-12', connections: 4, sharing: a.player === ME ? { allocation_id: '6-3', power_mw: 1500000 } : null }] }),
    /* With a target share the backend answers the power that lifts every connection to it (station 4-3: 4,852 connections
       at 5 W each, 90% of what comes in handed out). */
    terminal_contribution_estimate: a => (a.substationId === '4-3'
      ? { additional_mw: a.targetShareMw ? String(Math.ceil((Number(a.targetShareMw) * 4852) / 0.9) - 27000000) : null, station: '4-3', connections: '4852', cap_mw: '0', current_mw: '5008', projected_mw: String(Math.floor(((27000000 + (a.targetShareMw ? Math.ceil((Number(a.targetShareMw) * 4852) / 0.9) - 27000000 : a.changeMw)) * 0.9) / 4852)), height: HEIGHT }
      : { additional_mw: null, station: a.substationId, connections: '4', cap_mw: '1500000', current_mw: '1500000', projected_mw: String(1500000 + Math.round(a.changeMw / 4)), height: HEIGHT }),
    terminal_contribute_power: a => (a.plan.additional ? { ok: true, allocation_id: '6-3', power_mw: (a.plan.sharing ? a.plan.sharing.power_mw : 0) + a.plan.additional, substation_id: a.plan.destination } : { ok: true, stopped: '6-3' }),

    terminal_market: market,
    terminal_agreements: { player: ME, height: HEIGHT, bought: [rented], sold: [sold], purchases_complete: true, unresolved_consumers: 0, sales_complete: true, unresolved_providers: 0, supply_w: 2000000, obligation_w: 2000000, spend_per_block: 6000000, income_per_block: 4000000, first_expiry_block: 4050400 },
    terminal_agreement_terms: { agreement: '11-40', owner: ME, provider: '10-7', capacity: '2000000', end_block: '4050400', rate: '3', denom: 'ualpha' },
    terminal_extend_agreement: { state: 'submitted', tx: 'D4E5F6' },
    terminal_rental_history: { player: ME, height: String(HEIGHT), rentals: [{ id: '11-12', provider: '10-11', allocation: '6-20', capacity: '300000', start: '4000000', end: '4016302' }] },
    mcp_energy_rent: { ok: true, agreement_id: '11-44', allocation_id: '6-60', substation_id: '4-12', connected: true },
    terminal_providers: { ok: true, owner: ME, height: HEIGHT, providers: [provider] },
    terminal_provider_preview: providerPreview,
    terminal_provider_action: a => ({ ok: true, summary: providerPreview(a).summary, preview: providerPreview(a), tx: 'A1B2C3' }),

    mcp_inventory: { player: { player_id: ME, index: null, name: 'You', address: 'structs1you', vault_address: 'structs1vault194', pfp_attrs: null },
      assets: [{ denom: 'ualpha', amount: 2418000000, amount_exact: '2418000000', sendable: true, base_name: null, display_name: null, exponent: 0, guild_id: null, guild_tag: null },
        { denom: 'uguild.0-1', amount: 535160, amount_exact: '535160', sendable: true, base_name: 'eep', display_name: 'bleep', exponent: 6, guild_id: '0-1', guild_tag: 'OH' },
        { denom: 'ualpha', amount: 612000000, amount_exact: '612000000', sendable: false, retained: true, base_name: null, display_name: null, exponent: 0, guild_id: null, guild_tag: null },
        { denom: 'ore', amount: 12, sendable: false, display_name: 'Ore', base_name: 'g', exponent: 0, note: 'not transferable' }],
      bank_error: null, team: { players: 3, alpha_ualpha: 44618000000, ore: 40 }, sendable_denoms: ['ualpha'], denoms: {}, roster_refreshed_at_ms: 1796820000000 },
    mcp_collect_retained_preview: { ok: true, problems: [], player: { player_id: ME, index: null, name: 'You', address: 'structs1you' }, vault_address: 'structs1vault194', coins: [{ denom: 'ualpha', amount: '612000000' }] },
    mcp_collect_retained: { ok: true, moved: [{ denom: 'ualpha', amount: '612000000' }], tx: '(pending)' },
    mcp_config_bundle: { loops, order_limits: [] },
    mcp_config_set: a => { Object.assign(loops[a.payload.loop], a.payload.config); return { ok: true, loops: JSON.parse(JSON.stringify(loops)) }; },
    mcp_mass_action: a => (a.request.mode === 'dry_run'
      ? { mode: 'dry_run', respect_behaviour: false, total_alpha: 41200, to_owner_id: ME, roster_age_ms: 4200, note: "sending resets each sender's charge", entries: sweepEntries, skipped: [{ player_id: '1-273', name: 'Vanta-021', reason: 'low charge' }] }
      : { mode: 'execute', job_id: 'sweep-1796820000000', accepted: a.request.plan.length, skipped_stale: 0, skipped_players: [] }),
    mcp_latest_sweep: { job_id: 'sweep-1796800000000', to_owner_id: ME, started_ms: Date.now() - 3600000, scope: 'armada', total: 2, ok: 1, failed_players: [{ player_id: '1-272', name: 'Vanta-019', stage: 'submit', reason: 'account sequence mismatch' }], skipped_players: [], swept_alpha: 40000, finished: true },
    mcp_ticket_preview: sendPreview,
    mcp_ticket_sign: a => ({ ok: true, key: a.act + '-1', result: { words: 'Sent to ' + a.args.to[0].player, block: HEIGHT, signed_at_block: HEIGHT }, steps: [{ msg: 'send', done: true }], line: {} }),
    mcp_send_lookup: a => (/sable/i.test(a.query) ? { query: a.query, hits: [{ kind: 'player', id: '1-1204', name: 'Sable', guild_id: '0-7', guild_name: 'Tidewright', pfp: null, vault: null, address: null, via: 'name', to: '1-1204' }] } : { query: a.query, hits: [], why: 'nobody named ' + a.query }),
  });

  /* ── Object pages (B, round 5): the reads and acts each kind's one page adds ── */
  const sendTicket = window.__FIX__.mcp_ticket_preview, signTicket = window.__FIX__.mcp_ticket_sign;
  const records = {
    '10-7': { Provider: { id: '10-7', owner: '1-88', substationId: '4-40', rate: { denom: 'ualpha', amount: '1' }, accessPolicy: 'openMarket', providerCancellationPenalty: '0.200000000000000000', consumerCancellationPenalty: '0.100000000000000000',
      capacityMinimum: '100000', capacityMaximum: '4000000', durationMinimum: '100', durationMaximum: '5000' } },
    '4-12': { Substation: { id: '4-12', owner: ME, name: 'North Ring', creator: 'structs1you' }, gridAttributes: { capacity: '10000000', load: '2000000', connectionCount: '4' } },
  };
  Object.assign(window.__FIX__, {
    mcp_object_records: a => ({ source: 'Configured chain LCD', records: a.ids.map(id => (records[id] ? { id, path: '/structs/x/' + id, record: records[id], height: HEIGHT } : { id, path: '/structs/x/' + id, error: 'object not found', absent: true })) }),
    /* A generator's infusion is the ticket preview (ticket_acts.rs preview_infuse): its rows, its gain; the Alpha is burned. */
    mcp_ticket_preview: a => (a.act === 'infuse' && a.args.generator
      ? { act: 'infuse', plan: { label: 'Infuse ' + a.args.alpha + 'g → generator ' + a.args.generator, key: 'cmd-enter' }, effect: [{ label: 'Generator', value: a.args.generator + ' · no defuse' }, { label: 'Your power used', value: '9.2 KW of 10.0 KW → of 11.0 KW' }],
        gain_mw: Math.round(a.args.alpha * 2000), signs_words: 'infuse 1 · 1 signature', signs_as: signer, steps: [{ msg: 'infuse', done: false, signs_as: signer }], ...(a.args.alpha > 2418 ? { refusal: { words: 'you hold 2,418g' } } : {}) }
      : sendTicket(a)),
    mcp_ticket_sign: a => (a.act === 'infuse' ? { ok: true, key: 'infuse-1', result: { words: 'Burned ' + a.args.alpha + 'g into ' + a.args.generator }, steps: [{ msg: 'infuse', done: true }] } : signTicket(a)),
    /* The guild's own preview for its entry station (guild_admin.rs entry_substation). */
    terminal_guild_admin_preview: a => ({ ok: true, guild_id: a.guildId, action: a.action, target: null, signed_as: signedAs, payload: { guildId: a.guildId, entrySubstationId: a.args.substation }, warnings: [], impact: null, summary: 'New members of ' + a.guildId + ' connect to ' + a.args.substation }),
    terminal_guild_admin: { ok: true, tx: 'E1E2E3' },
  });
})();


/* ── R3: energy history (charts.rs `energy`), a closing station's progress, a station's picture, an offer's penalties and
   chosen renters, renting a guild-only offer and renting for the guild. ── */
(function () {
  'use strict';
  const prices = window.__FIX__.terminal_chart_series, station = window.__FIX__.mcp_grid_station, preview = window.__FIX__.mcp_grid_preview;
  /* What the stat store holds per subject: null = nothing recorded in that slot (before the first reading). */
  const history = {
    '4-12': i => (i < 12 ? null : [1000000, 2600000, 3900000, 3100000][i % 4]),
    '6-3': () => 1500000,
    '3-12': i => (i < 30 ? 1000000 : 1200000),
    '10-31': i => (i < 2 ? null : 1840000000),
    '6-9': () => null,
  };
  Object.assign(window.__FIX__, {
    terminal_chart_series: a => {
      const q = (a.series || [])[0] || {};
      if (q.source !== 'energy') return prices(a);
      const n = a.points || 24, step = (a.windowS * 1000) / n, now = Date.UTC(2026, 11, 17);
      if (q.subject === '4-3') return { start_ms: now - a.windowS * 1000, end_ms: now, step_ms: step, series: [{ ...q, error: 'stat load 4-3: the guild could not be read', values: [] }] };
      const f = history[q.subject] || (() => null), values = Array.from({ length: n }, (_, i) => f(i));
      return { start_ms: now - a.windowS * 1000, end_ms: now, step_ms: step, series: [{ ...q, unit: q.metric === 'earned' ? 'ualpha' : 'power', label: q.metric, values, samples: values.filter(v => v != null).length, last: values[n - 1] }] };
    },
    mcp_grid_station: a => { const r = station(a); return a.station === '4-12' ? { ...r, station: { ...r.station, pfp: 'https://example.org/north-ring.png' } } : r; },
    mcp_grid_preview: a => {
      const r = preview(a);
      if (a.act !== 'offer') return r;
      const x = a.args || {};
      r.effect.penalties = { owner: Number(x.provider_penalty) || 0, renter: Number(x.consumer_penalty) || 0 };
      if (x.access === 'guildMarket') {
        if (x.rank == null && !(x.players || []).length) r.problems.push('choose who may rent: ranks of your guild, or players by name');
        r.effect.renters = { guild: '0-1', guild_name: 'Orbital Hydro', rank: x.rank === 'all' ? 1000000 : x.rank == null ? null : x.rank, reached: x.rank === 'all' ? 4 : x.rank == null ? null : 2,
          players: (x.players || []).map(id => ({ id, name: id === '1-1204' ? 'Sable' : null })) };
        if (r.steps.length) r.steps.push({ words: 'let them rent it', signs_as: r.steps[0].signs_as });
      }
      r.ok = !r.problems.length;
      return r;
    },
  });
})();

/* G1: Ask the guild for power (matrix/power_ask.rs). The preview is the asker's own facts (the snapshot) and the guild
   room the ask is posted to; send answers the event it posted; state is your standing ask (null) and the asks you may
   answer (none here). */
(function () {
  'use strict';
  Object.assign(window.__FIX__, {
    mcp_power_ask_preview: { player_id: '1-194', name: 'Larch', rank: 101, guild_id: '0-1', guild_name: 'Orbital Hydro', substation_id: '4-3', share_mw: 5000, connections: 4852, short_mw: 20000,
      room_id: '!guild:matrix.oh.test', room_name: '#orbital-hydro', open: null },
    mcp_power_ask_send: a => ({ ok: true, event_id: '$ask1', at_ms: Date.now(), room_id: '!guild:matrix.oh.test', message: 'asked Orbital Hydro', need: a.needMw }),
    mcp_power_ask_state: { mine: null, answerable: [] },
  });
})();

/* ── AE (app round 8): every reactor at 4% (reactor_hooks.go ReactorInitialize), the owner's spread bonus (mcp_infusions
   `spread`; a preview's spread_before / spread_after, types/reactor_diversity.go) and each reactor's stake share (`stake`,
   query_reactor_stake_share.go: room under the 30% cap for new Alpha and for Alpha moved in). OH 3-12 is yours; CINDER
   3-2 has room; KILN 3-7 is at its cap; BBB 3-40 is jailed. mcp_infusion_preview answers infuse, defuse, migrate and
   cancel (KEEP IT IN) as tools/infusions.rs does, with its refusals in its own words. ── */
(function () {
  'use strict';
  const ME = '1-194', F = window.__FIX__, base = F.mcp_infusions, POOL = 3570000000000, HAVE = 2418000000, STAKED = 50000000;
  const stake = (tokens, rn, rm) => ({ cap_active: true, cap_bps: 3000, tokens_ualpha: tokens, pool_ualpha: POOL, share: tokens / POOL, room_new_ualpha: rn, room_moved_ualpha: rm });
  const ROOM = { '3-12': stake(1066000000000, 5000000000, 3500000000), '3-2': stake(412000000000, 940000000000, 658000000000), '3-7': stake(1071000000000, 0, 0), '3-40': stake(100000000000, 1300000000000, 971000000000) };
  const VAL = { '3-12': 'structsvaloper1aaa', '3-40': 'structsvaloper1bbb', '3-2': 'structsvaloper1ccc', '3-7': 'structsvaloper1ddd' };
  const PF = { '3-12': 1200000 };
  const extra = () => [{ id: '3-2', validator: VAL['3-2'], guild_id: '0-9', is_our_guild: false, primary_of: [], commission: 0.04, moniker: 'Cinder', jailed: false, status: 'BOND_STATUS_BONDED', stake_commission: 0.05, our_fuel_ualpha: 0, infusers: 31, net_mw_per_gram: 1070000, stake: ROOM['3-2'] },
    { id: '3-7', validator: VAL['3-7'], guild_id: '0-7', is_our_guild: false, primary_of: [], commission: 0.04, moniker: 'Kiln', jailed: false, status: 'BOND_STATUS_BONDED', stake_commission: 0.05, our_fuel_ualpha: 0, infusers: 80, net_mw_per_gram: 960000, stake: ROOM['3-7'] }];
  /* The chain's bonus: floor(S × 50% × min(1, (S²/Q − 1) / 9)) over post-commission reactor power. */
  const summary = pf => { const live = Object.values(pf).filter(p => p > 0), s = live.reduce((n, p) => n + p, 0), q = live.reduce((n, p) => n + p * p, 0), b = s > 0 && q > 0 ? Math.floor(s * 0.5 * Math.min(1, Math.max(0, (s * s / q - 1) / 9))) : 0; return { base_mw: s, bonus_mw: b, pct: s > 0 ? b / s : 0, reactors: live.length, even: q > 0 ? s * s / q : 0 }; };
  const after = deltas => { const pf = { ...PF }; for (const [id, d] of deltas) pf[id] = Math.max(0, (pf[id] || 0) + d); return summary(pf); };
  /* On the merged page a file is handed the answer before its own as a function: then it is read when asked. */
  const build = d => { const ids = new Set((d.reactors || []).map(r => r.id));
    return { ...d, reactors: [...(d.reactors || []).map(r => ({ ...r, commission: 0.04, stake_commission: 0.05, stake: ROOM[r.id] || null })), ...extra().filter(r => !ids.has(r.id))], spread: { ...summary(PF), applied_mw: 100000, max_bps: 5000, target_extra: 9, portfolio: PF } }; };
  F.mcp_infusions = typeof base === 'function' ? a => build(base(a)) : build(JSON.parse(JSON.stringify(base)));
  const producing = id => id !== '3-40';
  /* Your 3-12 position credits 1.2 KW for its 50 Alpha (its own recorded power); new Alpha anywhere is 1 KW an Alpha less 4%. */
  const held = id => (id === '3-12' ? 1200000 / STAKED : 0.96);
  const alpha = u => (u / 1e6).toLocaleString('en-US', { maximumFractionDigits: 6 }) + 'g';
  F.mcp_infusion_preview = a => {
    const id = a.destinationId, amount = a.amountUalpha, s0 = summary(PF), room = ROOM[id] || stake(0, null, null), warnings = [];
    const out = (refusal, facts) => ({ ok: !refusal, refusal: refusal || null, warnings, op: a.op, player_id: ME, player_name: 'You', hd_index: 0, address: a.op === 'infuse' ? 'structs1vault194' : a.address, validator: VAL[id] || 'structsvaloper1aaa', amount_ualpha: amount, facts });
    if (a.op === 'infuse') {
      if (amount > HAVE) return out('that is ' + amount / 1e6 + ' but this player holds 2418 of liquid Alpha', {});
      if (!producing(id)) warnings.push('reactor ' + id + '\'s validator is JAILED — infusions there produce ZERO energy until it is back in the active set');
      const gained = producing(id) ? Math.floor(amount * 0.96) : 0, s1 = after([[id, gained]]), net = gained + s1.bonus_mw - s0.bonus_mw;
      return out(amount > room.room_new_ualpha ? 'reactor ' + id + ' is at its stake cap: it can take ' + alpha(room.room_new_ualpha) + ' more, not ' + alpha(amount) : null,
        { balance_ualpha: HAVE, balance_after_ualpha: HAVE - amount, gained_mw: gained, bonus_before_mw: s0.bonus_mw, bonus_after_mw: s1.bonus_mw, bonus_applied_mw: 100000, bonus_change_mw: s1.bonus_mw - s0.bonus_mw, net_mw: net, ratio: producing(id) ? 1 : 0,
          commission_mw: (producing(id) ? amount : 0) - gained, commission: 0.04, capacity_mw: 10000000, capacity_after_mw: 10000000 + net, load_mw: 9200000, headroom_after_mw: 800000 + net, online_after: true,
          stake_cap_headroom_ualpha: room.room_new_ualpha, spread_before: s0, spread_after: s1, stake_cap_active: true, stake_cap_room_after_ualpha: room.room_new_ualpha - amount });
    }
    if (a.op === 'defuse') {
      const lost = Math.floor(amount * held(id)), s1 = after([[id, -lost]]), gone = lost + s0.bonus_mw - s1.bonus_mw;
      return out(amount > STAKED ? 'only ' + alpha(STAKED) + ' is still removable here (' + alpha(STAKED) + ' staked, 0g already defusing)' : null,
        { staked_ualpha: STAKED, already_defusing_ualpha: 0, base_lost_mw: lost, bonus_before_mw: s0.bonus_mw, bonus_after_mw: s1.bonus_mw, bonus_applied_mw: 100000, bonus_change_mw: s1.bonus_mw - s0.bonus_mw, capacity_lost_mw: gone,
          spread_before: s0, spread_after: s1, capacity_mw: 10000000, capacity_after_mw: 10000000 - gone, load_mw: 9200000, headroom_after_mw: 800000 - gone, online_after: true, cooldown_secs: 345600 });
    }
    if (a.op === 'migrate') {
      const to = a.targetId, tr = ROOM[to] || stake(0, null, null), lost = Math.floor(amount * held(id)), gained = producing(to) ? Math.floor(amount * 0.96) : 0, s1 = after([[id, -lost], [to, gained]]), net = gained - lost + s1.bonus_mw - s0.bonus_mw;
      if (!producing(to)) warnings.push('reactor ' + to + '\'s validator is JAILED — moving there produces ZERO energy until it is back in the active set');
      return out(amount > STAKED ? 'only ' + alpha(STAKED) + ' is movable here' : amount > tr.room_moved_ualpha ? 'reactor ' + to + ' is at its stake cap: it can take ' + alpha(tr.room_moved_ualpha) + ' more, not ' + alpha(amount) : null,
        { staked_ualpha: STAKED, from_reactor: id, to_reactor: to, from_commission: 0.04, to_commission: 0.04, capacity_lost_mw: lost, capacity_gained_mw: gained, bonus_before_mw: s0.bonus_mw, bonus_after_mw: s1.bonus_mw, bonus_applied_mw: 100000,
          bonus_change_mw: s1.bonus_mw - s0.bonus_mw, net_mw: net, spread_before: s0, spread_after: s1, stake_cap_active: true, stake_cap_headroom_ualpha: tr.room_moved_ualpha, stake_cap_room_after_ualpha: tr.room_moved_ualpha - amount,
          capacity_mw: 10000000, capacity_after_mw: 10000000 + net, load_mw: 9200000, headroom_after_mw: 800000 + net, cooldown_secs: 345600 });
    }
    if (a.op === 'cancel') {
      const jailed = !producing(id), gained = jailed ? 0 : Math.floor(amount * 0.96), s1 = after([[id, gained]]), net = gained + s1.bonus_mw - s0.bonus_mw, left = room.room_new_ualpha - amount;
      return out(jailed ? 'reactor ' + id + ' is jailed: a defusion cannot be cancelled while it is' : left < 0 ? 'reactor ' + id + ' is at its stake cap: it can take ' + alpha(room.room_new_ualpha) + ' back, not ' + alpha(amount) + ' (over by ' + alpha(-left) + ')' : null,
        { jailed, gained_mw: gained, bonus_before_mw: s0.bonus_mw, bonus_after_mw: s1.bonus_mw, bonus_applied_mw: 100000, bonus_change_mw: s1.bonus_mw - s0.bonus_mw, net_mw: net, ratio: jailed ? 0 : 1, commission: 0.04,
          capacity_mw: 10000000, capacity_after_mw: 10000000 + net, load_mw: 9200000, headroom_after_mw: 800000 + net, spread_before: s0, spread_after: s1, stake_cap_active: true, stake_cap_headroom_ualpha: room.room_new_ualpha,
          stake_cap_room_after_ualpha: left, over_cap_ualpha: left < 0 ? -left : null });
    }
    throw Error('unknown op \'' + a.op + '\' (infuse, defuse, migrate or cancel)');
  };
  F.mcp_infusion_infuse = a => ({ ok: true, tx: '(pending)', preview: F.mcp_infusion_preview({ op: 'infuse', destinationId: a.reactorId, amountUalpha: a.amountUalpha }) });
  window.__AE__ = { ROOM, stake, summary };
})();
