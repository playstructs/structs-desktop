/* Sample data for Sim: what a search of the chat account answers. Loaded after
 * shared.js, which holds the conversations and the battle threads; the hits
 * are the battle messages of those same conversations, in the shape
 * `matrix_search` returns (src-tauri/src/matrix: {actor, query, hits, next_batch}). */
(function () {
  'use strict';
  const F = window.__FIX__, ask = (cmd, args) => (typeof F[cmd] === 'function' ? F[cmd](args) : F[cmd]);
  Object.assign(F, {
    matrix_search: a => {
      const dir = ask('matrix_rooms', { guildId: a.guildId }), hits = [];
      for (const room of (dir && dir.rooms) || []) {
        if (!room.joined || (a.roomId && a.roomId !== room.room_id)) continue;
        let t = null;
        try { t = ask('matrix_timeline', { guildId: a.guildId, roomId: room.room_id, limit: 60 }); } catch (e) { continue; }
        for (const m of (t && t.messages) || []) if (String(m.body || '').includes(a.query)) hits.push({ room_id: room.room_id, room_name: room.name, message: JSON.parse(JSON.stringify(m)) });
      }
      hits.sort((x, y) => y.message.ts - x.message.ts);
      return { actor: a.expectedActor, query: a.query, hits, next_batch: null };
    },
  });
})();
