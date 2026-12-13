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
})();
