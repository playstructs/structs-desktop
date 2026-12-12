/* Sample answers for the menu alone (console/menu.html over the game).
 * Shapes: mcp_needs_you rows (needs_you.rs), mcp_roster rows (roster_cache.rs),
 * mcp_raids (raid_view.rs), matrix_unread, mcp_player_search (tools/board_pages.rs). */
(function () {
  'use strict';
  Object.assign(window.__FIX__, {
    mcp_needs_you: { count: 2, rows: [
      { key: 'raid:2-223', kind: 'raid_on_us', room: 'military', title: 'Raid on 2-223', reason: 'Kestrel · shield 62%', plan: { act: 'map', args: { planet_id: '2-223' } } },
      { key: 'dark:4-17', kind: 'dark', room: 'industry', title: 'North Ring is dark', reason: '3 members offline', plan: { act: 'open', args: { substation_id: '4-17' } } }], status: [] },
    mcp_roster: { rows: [{ player_id: '1-194', role: 'primary', planet_id: '2-223', fleet_id: '9-194' }], refreshed_at_ms: Date.now() },
    mcp_raids: { raids: [{ planet_id: '2-223', fleet_id: '9-88', status: 'shieldsVulnerable', defender: 'You', attacker: 'Kestrel', our_side: 'defender', live: true }], live: 1, ours: 1 },
    matrix_unread: { count: 3, mention: 1 },
    mcp_player_search: a => ({ results: /zzz/i.test(a.query) ? [] : [
      { player_id: '1-3021', username: 'Asher', guild_id: '0-7', guild_name: 'Tidewright', planet_id: '2-8812', fleet_id: '9-3021' },
      { player_id: '1-1204', username: 'Sable', guild_id: '0-7', guild_name: 'Tidewright', planet_id: null, fleet_id: null }] }),
    open_console_window: a => ({ ok: true, route: a.route }),
    mcp_palette_overlay: a => ({ open: !!a.open }),
  });
})();
