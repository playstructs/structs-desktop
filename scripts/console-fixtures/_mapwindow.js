/* Sample data for the map window (frontend/console/map-window.html), loaded after map.js.
 *
 * A `raid-*` window is one the desktop app lets read and no more (`require_trusted`,
 * src-tauri/src/mcp/tools/board_pages.rs): the commands gated there REFUSE here in the app's
 * own words, so a window that leaned on one would fail in its tests. What it reads instead,
 * in the shapes the app returns: mcp_inventory (tools/board_pages.rs), matrix_state
 * (matrix/session.rs), matrix_object_room / matrix_object_chatter / matrix_timeline /
 * matrix_object_room_create / matrix_send (matrix/mod.rs), matrix_refs (matrix/refs.rs). */
(function () {
  'use strict';
  const HS = 'matrix.oh.test', now = Date.now(), min = 60000;
  const refused = label => () => { throw "'" + label + "' shows other players' content and may not sign or change settings"; };
  const GATED = ['desktop_account_context', 'terminal_fleet_where', 'terminal_fleet_move', 'mcp_ticket_preview', 'mcp_ticket_sign'];
  const msg = (id, pid, name, tag, body, ago, more) => Object.assign({ event_id: '$' + id, sender: '@' + pid + ':' + HS, sender_name: name, sender_tag: tag, body, kind: 'text',
    self: pid === '1-194', admin: false, ts: now - ago * min, player_id: pid }, more || {});
  const ASH = '!ash:' + HS;
  const T = { [ASH]: [
    msg('a0', '1-61', 'Tern', 'OH', 'joined', 60, { kind: 'event' }),
    msg('a1', '1-61', 'Tern', 'OH', 'Kestrel is on my cannon. Anyone close?', 9),
    msg('a2', '1-194', 'You', 'OH', 'Two starfighters, four minutes out.', 7),
    msg('a3', '1-61', 'Tern', 'OH', '<img src=x onerror=alert(1)> hold the water slots', 2),
  ] };
  let sent = 0;
  const earlierRefs = window.__FIX__.matrix_refs;
  const PLACES = {
    '2-223': { id: '2-223', kind: 'planet', icon: 'icon-planet', title: 'Planet 2-223', subtitle: 'Owned by [OH] You', rows: [], actions: [] },
    '2-8812': { id: '2-8812', kind: 'planet', icon: 'icon-planet', title: 'Ashfall', subtitle: 'Owned by [OH] Tern', rows: [], actions: [] },
    '2-95905': { id: '2-95905', kind: 'planet', icon: 'icon-planet', title: 'Planet 2-95905', subtitle: 'Owned by [OH] Tern', rows: [], actions: [] },
    '1-61': { id: '1-61', kind: 'player', icon: 'icon-member', title: 'Tern', subtitle: '[OH] PID #1-61', rows: [], actions: [] },
    '1-194': { id: '1-194', kind: 'player', icon: 'icon-member', title: 'You', subtitle: '[OH] PID #1-194', rows: [], actions: [] },
  };
  Object.assign(window.__FIX__, {
    mcp_inventory: a => ({ player: { player_id: '1-194', index: null, name: 'You', address: 'structs1you', vault_address: 'structs1vault', pfp_attrs: null }, assets: [], bank_error: null }),
    matrix_state: { identities: { '0-1': { key: '0-1', phase: 'live', since_ms: now - 58 * min, as_player: null, user_id: '@1-194:' + HS, capabilities: { read: true, send: true, rooms_on: HS, speaking_as: '1-194' } } },
      unread: { count: 0, mention: false }, seq: 3 },
    matrix_refs: a => ({ refs: (a.ids || []).map(id => PLACES[id] || ((typeof earlierRefs === 'function' ? earlierRefs({ ids: [id] }) : { refs: [] }).refs || [])[0]).filter(Boolean) }),
    matrix_object_room: a => (a.objectId === '2-8812'
      ? { connected: true, alias: '#planet-2-8812:' + HS, can_create: false, room_id: ASH, joined: true, guild_id: a.guildId, server_name: HS }
      : { connected: true, alias: '#planet-' + a.objectId + ':' + HS, can_create: true, room_id: null, joined: false, guild_id: a.guildId, server_name: HS }),
    matrix_timeline: a => ({ room: { room_id: a.roomId, name: a.roomId === ASH ? 'Ashfall 2-8812' : '', topic: '' }, messages: JSON.parse(JSON.stringify(T[a.roomId] || [])), seen: null }),
    matrix_object_chatter: a => ({ connected: true, guild_id: a.guildId || '0-1', hits: [] }),
    matrix_object_room_create: a => ({ room_id: '!obj-' + a.objectId + ':' + HS, created: true, joined: true, server_name: HS }),
    matrix_send: a => { (T[a.roomId] = T[a.roomId] || []).push(msg('sent' + (++sent), '1-194', 'You', 'OH', a.body, 0, a.msgtype === 'm.emote' ? { kind: 'emote' } : {})); return { event_id: '$sent' + sent, room_id: a.roomId }; },
    open_console_window: null,
    events_listening: null,
  });
  for (const command of GATED) window.__FIX__[command] = refused('raid-2-223');
  window.__MAPWINDOW__ = { HS, ASH, T, GATED, msg };
})();
