/* Recent destinations for the signed-in player's game and Console palettes. */
(function () {
  'use strict';
  const limit = 12;
  function keys(player) {
    return ['structs.console.commands.' + player, 'structs.game.commands.' + player];
  }
  function readList(key) {
    try {
      const list = JSON.parse(localStorage.getItem(key) || '[]');
      return Array.isArray(list) ? list.filter(item => typeof item === 'string' && item && item.length <= 2048) : [];
    } catch { return []; }
  }
  function read(player) {
    if (!player) return [];
    // Older builds kept two untimestamped lists. Preserve order within each.
    return [...new Set(keys(player).flatMap(readList))].slice(0, limit);
  }
  function update(player, change) {
    if (!player) return;
    const [shared, legacy] = keys(player);
    function write() {
      try {
        const list = change(read(player));
        if (list.length) localStorage.setItem(shared, JSON.stringify(list));
        else localStorage.removeItem(shared);
        localStorage.removeItem(legacy);
      } catch { /* Navigation is still available when storage is disabled. */ }
    }
    if (navigator.locks) return navigator.locks.request(shared, write).catch(() => {});
    write();
  }
  window.StructsCommandHistory = {
    read,
    changed(player, event) { return !!player && (event.key === null || keys(player).includes(event.key)); },
    remember(player, item) {
      if (typeof item === 'string' && item && item.length <= 2048)
        return update(player, list => [item, ...list.filter(previous => previous !== item)].slice(0, limit));
    },
    clear(player) { return update(player, () => []); }
  };
})();
