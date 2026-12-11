/* Desktop room navigation. Uses Chat's existing membership and timeline routes. */
(function () {
  'use strict';
  var state, chat, rail, list, query;
  function node(tag, text) { var n = document.createElement(tag); if (text != null) n.textContent = text; return n; }
  function action(host, text, fn) { var b = host.appendChild(node('button', text)); b.type = 'button'; b.addEventListener('click', fn); return b; }
  function paint() {
    var top = list.scrollTop, focused = document.activeElement && document.activeElement.dataset.room;
    list.textContent = '';
    var term = query.value.trim().toLocaleLowerCase();
    var rooms = (state.rooms || []).filter(function (r) { return r.joined && (r.name || r.room_id || '').toLocaleLowerCase().indexOf(term) >= 0; });
    var groups = [ ['Pinned', function (r) { return r.home_rank != null; }],
      ['Direct', function (r) { return r.home_rank == null && r.section === 'direct'; }],
      ['Channels', function (r) { return r.home_rank == null && r.section !== 'direct'; }] ];
    groups.forEach(function (g) {
      var rows = rooms.filter(g[1]); if (!rows.length) return;
      list.appendChild(node('h2', g[0]));
      rows.forEach(function (r) {
        var b = action(list, '', function () { if (state.view !== 'room' || state.roomId !== r.room_id) chat.openRoom(r.room_id); });
        b.dataset.room = r.room_id; b.title = r.name || r.room_id;
        b.appendChild(node('span', r.name || r.room_id));
        if (r.unread > 0) { var unread = b.appendChild(node('span', String(r.unread))); unread.className = 'comms-unread'; b.setAttribute('aria-label', (r.name || r.room_id) + ', ' + r.unread + ' unread'); }
        if (state.view === 'room' && state.roomId === r.room_id) b.setAttribute('aria-current', 'page');
        if (focused === r.room_id) b.focus();
      });
    });
    if (!rooms.length) list.appendChild(node('p', term ? 'No matching rooms.' : 'Open Channels to find a conversation.'));
    list.scrollTop = top;
  }
  window.CommsWorkspace = { render: function (s, c) {
    state = s; chat = c;
    var input = document.getElementById('chat-input'), send = document.getElementById('chat-send');
    if (input) input.setAttribute('aria-label', s.replyTo?.thread_root
      ? 'Reply in thread to ' + (s.replyTo.sender_name || s.replyTo.sender)
      : 'Message ' + (s.room && s.room.name || 'room'));
    if (send) send.setAttribute('aria-label', 'Send message');
    if (!rail) {
      rail = document.getElementById('comms-room-rail'); if (!rail) return;
      rail.appendChild(node('h1', 'Comms'));
      var actions = rail.appendChild(node('div')); actions.className = 'comms-rail-actions';
      action(actions, 'Channels', function () { chat.go('channels'); });
      action(actions, 'People', function () { chat.go('people'); });
      var label = rail.appendChild(node('label', 'Find room'));
      query = label.appendChild(node('input')); query.type = 'search'; query.placeholder = 'Name';
      query.addEventListener('input', paint);
      list = rail.appendChild(node('nav')); list.setAttribute('aria-label', 'Rooms');
      action(rail, 'Connection', function () { chat.go('connection'); });
    }
    paint();
  } };
})();
