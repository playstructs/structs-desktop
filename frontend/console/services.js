/* Native contracts only. No dependency on the legacy card or screen renderers. */
(function () {
  'use strict';
  async function read(command, args) {
    const bridge = window.__TAURI__ && window.__TAURI__.core;
    if (!bridge) throw new Error('Desktop connection unavailable.');
    return bridge.invoke(command, args || {});
  }
  window.ConsoleServices = {
    async armada() {
      const [roster, profiles] = await Promise.all([
        read('mcp_roster', {refreshIfOlderMs:120000}), read('mcp_profiles_get')
      ]);
      if (!roster || !Array.isArray(roster.rows) || !profiles || !Array.isArray(profiles.profiles)) throw new Error('Armada records were not returned.');
      return {primary:roster.rows.find(r => r.role === 'primary'), rows:roster.rows.filter(r => r.player_id && r.role !== 'primary'), profiles:profiles.profiles.filter(p => p.id && p.id !== 'founder')};
    },
    capacity: () => read('terminal_replication'),
    activity: id => read('mcp_feed_lines', {subject:{kind:'player',id},limit:100}),
    preview: (ids, behaviour) => read('mcp_behaviour_preview', {ids,behaviour})
  };
})();
