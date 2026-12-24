/* Sample data for Fleet Depots (src-tauri/src/mcp/depots.rs): Orbital Hydro's trades, Cinder Works is short of power and
 * open to attack, Tidewright's sells, Dockside's has no station yet. */
(function () {
  'use strict';
  const now = Date.now(), ME = '1-194', SHIPS = [[2, 'Battleship', 'space', 540000], [3, 'Starfighter', 'space', 400000], [4, 'Frigate', 'space', 300000], [5, 'Pursuit Fighter', 'air', 240000], [6, 'Stealth Bomber', 'air', 500000], [7, 'High Altitude Interceptor', 'air', 500000], [8, 'Mobile Artillery', 'land', 300000], [9, 'Tank', 'land', 300000], [10, 'SAM Launcher', 'land', 300000], [11, 'Cruiser', 'water', 440000], [12, 'Destroyer', 'water', 600000], [13, 'Submersible', 'water', 500000]];
  const no = why => ({ ok: false, as: null, label: null, why }), yes = { ok: true, as: ME, label: 'You', why: null };
  const D = {}, make = (n, name, token, o) => {
    const set = o.set || {}, listings = SHIPS.map(([t, ship, , w]) => { const [bid, ask, max, stock] = set[t] || [0, 0, 0, 0]; return { type_id: t, name: ship, bid: bid * 1e6, bid_exact: String(bid * 1e6), ask: ask * 1e6, ask_exact: String(ask * 1e6), maximum: max, stock, unit_mw: w * 4, work: 6e8 }; });
    D['12-' + n] = Object.assign({ id: '12-' + n, guild_id: '0-' + n, guild_name: name, token, exponent: 6, denom: 'uguild.0-' + n, station: null, station_name: null, closing: false, supply_mw: 0, balance: 0, balance_exact: '0', treasury_exact: null, listings, may: { fund: no(name + ' decides this.'), list: no(name + ' decides this.'), connect: no(name + ' decides this.') } }, o.d); settle(D['12-' + n]);
  };
  function settle(d) {
    d.draw_mw = d.listings.reduce((n, l) => n + l.stock * l.unit_mw, 0); d.short_mw = Math.max(0, d.draw_mw - d.supply_mw); d.room_mw = Math.max(0, d.supply_mw - d.draw_mw); d.balance = Number(d.balance_exact);
    for (const l of d.listings) { const open = !!d.station && !d.short_mw; l.exposed = d.short_mw ? Math.min(l.stock, Math.ceil(d.short_mw / l.unit_mw)) : 0; l.can_buy = open && l.ask > 0 ? l.stock : 0; l.can_sell = open && l.bid > 0 && d.balance >= l.bid ? Math.max(0, Math.min(l.maximum - l.stock, Math.floor(d.room_mw / l.unit_mw))) : 0; }
  }
  make(1, 'Orbital Hydro', 'HYDRO', { set: { 2: [120, 150, 4, 1], 3: [60, 80, 8, 3], 5: [40, 55, 6, 2], 9: [45, 60, 6, 0], 13: [70, 0, 2, 0] }, d: { station: '4-3', station_name: 'OH Elites', supply_mw: 16000000, balance_exact: '420500000', treasury_exact: '9100000000', may: { fund: yes, list: yes, connect: yes } } });
  make(12, 'Cinder Works', 'CINDER', { set: { 3: [50, 90, 10, 7], 10: [30, 44, 6, 5] }, d: { station: '4-61', station_name: 'Cinder Main', supply_mw: 9000000, balance_exact: '88000000' } });
  make(7, 'Tidewright', 'TIDE', { set: { 4: [40, 52, 5, 4], 8: [36, 48, 6, 3], 9: [0, 40, 4, 4] }, d: { station: '4-9', station_name: 'Tide Yard', supply_mw: 20000000, balance_exact: '1200000000' } });
  make(9, 'Dockside', 'DOCK', { d: {} });
  const tokens = { '12-1': '214000000', '12-7': '41000000' }, mine = [{ id: '5-7001', type_id: 3, slot: 0 }, { id: '5-7002', type_id: 9, slot: 0 }, { id: '5-7003', type_id: 13, slot: 1, hurt: true }];
  const units = v => (Number(v) / 1e6).toLocaleString('en-US'), coin = (d, v) => units(v) + ' ' + d.token;
  function plan(op, a) {
    const d = D[a.depot], sold = op === 'sell' ? mine.find(m => m.id === a.struct) : null, l = d.listings.find(x => x.type_id === Number(sold ? sold.type_id : a.type_id)), p = { op, ok: true, why: null, signer: { id: ME, label: 'You' }, lines: [], total: null, total_exact: null, denom: d.denom, after: { stock: 0, draw_mw: d.draw_mw, supply_mw: d.supply_mw, balance_exact: d.balance_exact }, warnings: [] }, line = (k, v) => p.lines.push({ k, v });
    if (op === 'fund' || op === 'withdraw') { line(op === 'fund' ? 'Into the depot' : 'Out of the depot', coin(d, a.amount)); if (op === 'withdraw' && Number(a.amount) > d.balance) { p.ok = false; p.why = 'The depot holds ' + coin(d, d.balance_exact) + '.'; } if (Number(a.amount) <= 0) { p.ok = false; p.why = 'Enter an amount.'; } }
    if (op === 'list') { line('Buys at', Number(a.bid) ? coin(d, a.bid) : 'Not buying'); line('Sells at', Number(a.ask) ? coin(d, a.ask) : 'Not selling'); line('Holds up to', String(a.maximum)); if (Number(a.bid) > Number(a.ask) && Number(a.ask)) p.warnings.push('It pays more than it sells for: anybody can buy a ship here and sell it straight back.'); if (String(a.bid) === l.bid_exact && String(a.ask) === l.ask_exact && Number(a.maximum) === l.maximum) { p.ok = false; p.why = 'Those are already the prices and the limit.'; } }
    if (op === 'buy') { line('Ship', l.name); line('Price', coin(d, l.ask_exact)); line('For', 'You'); line('Place', a.ambit + ' ' + (Number(a.slot) + 1)); p.after.draw_mw -= l.unit_mw; }
    if (op === 'sell') { line('Ship', l.name); line('It pays', coin(d, l.bid_exact)); line('First', 'A proof is hashed, then it is sold'); p.after.draw_mw += l.unit_mw; }
    if (op === 'sabotage') { line('Destroys', l.exposed + ' ' + l.name); line('Of', D[a.depot].guild_name); p.after.draw_mw -= l.exposed * l.unit_mw; }
    if (op === 'connect') line('Station', a.station); if (op === 'disconnect') { line('Station', d.station_name); p.after.supply_mw = 0; p.warnings.push('With no power, anybody can destroy what it holds.'); }
    if (op === 'import') { const s = D[a.from], q = s.listings.find(x => x.type_id === Number(a.type_id)); line('Ships', a.quantity + ' ' + q.name); line('From', s.guild_name); line('Costs', coin(s, String(Number(q.ask_exact) * a.quantity))); if (a.from !== '12-7') { p.ok = false; p.why = 'The depot has none of that token.'; } }
    p.key = op + JSON.stringify(a); return p;
  }
  Object.assign(window.__FIX__, {
    mcp_depots: () => ({ height: 2612440, at_ms: Date.now(), depots: Object.values(D) }),
    mcp_depot: a => {
      const d = D[a.depot], me = a.player || ME, held = tokens[a.depot] || '0';
      return { depot: d, me: { player: me, name: me === ME ? 'You' : null, token_exact: held, home: true, why_not: null },
        fits: d.listings.map(l => { const s = SHIPS.find(x => x[0] === l.type_id), slots = [0, 1, 2, 3].filter(i => !mine.some(m => m.slot === i && SHIPS.find(x => x[0] === m.type_id)[2] === s[2])), why = !l.can_buy ? (d.short_mw ? 'It is short of power, so it is closed.' : !l.ask ? 'It is not selling these.' : 'It has none.') : Number(held) < l.ask ? 'It costs ' + coin(d, l.ask_exact) + '.' : null; return { type_id: l.type_id, name: l.name, ambit: s[2], slots, built: 0, limit: null, power_mw: s[3], can: !why, why }; }),
        ships: mine.map(m => { const l = d.listings.find(x => x.type_id === m.type_id), why = m.hurt ? 'It is damaged.' : !l.bid ? 'It is not buying these.' : !l.can_sell ? 'It has no room for one.' : null; return { id: m.id, type_id: m.type_id, name: l.name, ambit: SHIPS.find(x => x[0] === m.type_id)[2], slot: m.slot, can: !why, why, bid: l.bid, bid_exact: l.bid_exact }; }),
        imports: Object.values(D).filter(x => x.id !== d.id).flatMap(x => x.listings.filter(l => l.can_buy).map(l => ({ depot: x.id, guild_id: x.guild_id, type_id: l.type_id, ask: l.ask, ask_exact: l.ask_exact, stock: l.stock, denom: x.denom, held_exact: x.id === '12-7' ? '300000000' : '0' }))) };
    },
    mcp_depot_preview: a => plan(a.op, a.args),
    mcp_depot_act: q => {
      const a = q.args, p = plan(q.op, a), d = D[a.depot], l = d.listings.find(x => x.type_id === Number(a.type_id)); if (!p.ok) throw p.why; if (p.key !== q.reviewed) throw 'What this would sign has changed. Review it again.';
      if (q.op === 'fund') d.balance_exact = String(BigInt(d.balance_exact) + BigInt(a.amount)); if (q.op === 'withdraw') d.balance_exact = String(BigInt(d.balance_exact) - BigInt(a.amount)); if (q.op === 'list') { l.bid_exact = String(a.bid); l.bid = Number(a.bid); l.ask_exact = String(a.ask); l.ask = Number(a.ask); l.maximum = Number(a.maximum); }
      if (q.op === 'buy') l.stock--; if (q.op === 'sabotage') l.stock -= l.exposed; if (q.op === 'connect') { d.station = a.station; d.station_name = null; d.supply_mw = 8000000; } if (q.op === 'disconnect') { d.station = null; d.station_name = null; d.supply_mw = 0; }
      if (q.op === 'sell') return { ok: true, task: 'sale-1', said: 'Its proof is hashing; it sells when that lands.' }; settle(d); return { ok: true, tx: 'D3P07', said: 'Done.' };
    },
  });
})();
