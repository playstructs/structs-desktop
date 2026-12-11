// chat-channels.js: the Channels page, driven with a stub invoke.
// Pins the reading order (what named you, then unread, then by name; silenced
// last), that Enter opens the SAME first row the eye sees, what a row says
// for a DM / an invitation / a directory hit, and that Join sends an id only.
import { JSDOM } from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';
// Values built inside jsdom's realm never deepEqual ours: compare by JSON.

const src = fs.readFileSync(new URL('../../frontend/chat-channels.js', import.meta.url), 'utf8');
// A room's portrait and sub-line are StructsChatRow.roomMark / roomSub.
const rowSrc = fs.readFileSync(new URL('../../frontend/chatrow.js', import.meta.url), 'utf8');
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

function boot(rooms, fixtures = {}, tweak = null) {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { runScripts: 'outside-only' });
  const w = dom.window;
  w.eval(rowSrc);
  w.eval(src);
  const calls = [];
  const S = { rooms, guildId: '0-1', profile: { user_id: '@1-194:matrix.oh.energy' }, roomFilter: '' };
  const el = (tag, cls, text) => { const n = w.document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const ctx = {
    el,
    icon: (name, size) => { const n = w.document.createElement('i'); n.className = size ? name + ' ' + size : name; return n; },
    invoke: (cmd, args) => { calls.push([cmd, args]); const f = fixtures[cmd]; return f instanceof Error ? Promise.reject(f) : Promise.resolve(f); },
    fmtCount: (n) => String(n ?? 0),
    go: (v) => calls.push(['go', v]),
    pfpPortrait: () => el('div', 'pfp'),
    presenceDot: (id) => (id ? el('i', 'dot') : null),
    render: () => calls.push(['render']),
    refreshRooms: () => { calls.push(['refreshRooms']); return Promise.resolve(); },
    showError: (m) => calls.push(['showError', m]),
    openRoom: (id) => calls.push(['openRoom', id]),
    headerResources: () => null,
    pageHeader: (label) => el('div', 'hdr', label),
    byId: (id) => w.document.getElementById(id),
    moveCaretToEnd: () => {},
    noticeBlock: (t, d) => el('div', 'notice', t + ' ' + d),
    S, Chat: {},
  };
  if (tweak) tweak(ctx);
  return { w, ch: w.ChatChannels(ctx), calls, S, ctx };
}

const R = (o) => Object.assign({ room_id: '!' + o.name + ':matrix.oh.energy', joined: true, section: 'galaxy', members: 3 }, o);

// 1. Reading order within a section.
{
  const { ch } = boot([]);
  const rows = [
    R({ name: 'b-quiet' }), R({ name: 'a-quiet' }),
    R({ name: 'unread', unread: 2 }), R({ name: 'busier', unread: 9 }),
    R({ name: 'named', unread: 1, mention: true }),
    R({ name: 'muted-named', unread: 40, mention: true, muted: true }),
  ];
  const order = rows.slice().sort(ch.roomOrder).map((r) => r.name);
  assert.equal(JSON.stringify(order), JSON.stringify(['named', 'busier', 'unread', 'a-quiet', 'b-quiet', 'muted-named']),
    'mentions first, then unread busiest-first, then by name; a silenced room never jumps the queue');
}

// 2. Enter opens the first row the eye sees: same list, same order, sections first.
{
  const rooms = [
    R({ name: 'zeta', section: 'galaxy', unread: 5, mention: true }),
    R({ name: 'alpha-dm', section: 'direct', player_id: '1-195' }),
    R({ name: 'ask', section: 'invite', joined: false, invited: true, invited_by: '1-61' }),
  ];
  const { ch, S } = boot(rooms);
  assert.equal(JSON.stringify(ch.filteredRooms().map((r) => r.name)), JSON.stringify(['ask', 'alpha-dm', 'zeta']), 'Invitations, Direct, Local, Galaxy');
  S.roomFilter = 'ZET';
  assert.equal(JSON.stringify(ch.filteredRooms().map((r) => r.name)), JSON.stringify(['zeta']), 'the filter is case-insensitive on name');
  assert.ok(ch.matchesFilter(R({ name: 'x', canonical_alias: '#zeta-net:matrix.oh.energy' })), '…and matches the alias too');
}

// 3. What a row says.
{
  const { ch, w } = boot([]);
  const dm = ch.roomRow(R({ name: 'Phoniffer', section: 'direct', player_id: '1-248', tag: 'SNC' }));
  assert.ok(/PID #1-248/.test(dm.textContent) && !/Players/.test(dm.textContent), 'a DM is a person, not a member count');
  assert.ok(dm.querySelector('.pfp'), 'a DM gets the portrait');
  const chan = ch.roomRow(R({ name: 'Galaxy', members: 1 }));
  assert.ok(/1 Player$/.test(chan.textContent.trim()) || /1 Player/.test(chan.textContent), 'singular for one');
  const inv = ch.roomRow(R({ name: 'ask', joined: false, invited: true, invited_by: '1-61' }));
  assert.ok(/Invited by 1-61/.test(inv.textContent), 'an invitation says who asked');
  const btns = [...inv.querySelectorAll('button')].map((b) => b.textContent);
  assert.equal(JSON.stringify(btns), JSON.stringify(['Decline', 'Accept']), 'an invitation can be turned down or accepted');
  const found = ch.roomRow(R({ name: 'Trade', joined: false, canonical_alias: '#trade:matrix.orbital.hydro', topic: 'ore for alpha' }), true);
  assert.ok(/#trade/.test(found.textContent) && /orbital\.hydro/.test(found.textContent) && /ore for alpha/.test(found.textContent),
    'browsing shows the address, the foreign server and the topic');
  assert.equal(JSON.stringify([...found.querySelectorAll('button')].map((b) => b.textContent)), JSON.stringify(['Join']), 'nothing to decline in a directory');
  const own = ch.roomRow(R({ name: 'Home', joined: false, canonical_alias: '#home:matrix.oh.energy' }), true);
  assert.ok(!/oh\.energy/.test(own.textContent), 'your own server is never stamped on a row');
  const muted = ch.roomRow(R({ name: 'Noise', unread: 3, mention: true, muted: true }));
  assert.ok(muted.querySelector('.chat-room-muted') && !muted.querySelector('.sui-mod-warning'), 'a silenced room shows its count without the warning colour');
}

// 4. Join sends an id and nothing else, then opens the room when browsing.
{
  const { ch, calls } = boot([], { matrix_join: {} });
  const row = ch.roomRow(R({ name: 'Trade', joined: false }), true);
  row.querySelector('button').click();
  await tick(5);
  const join = calls.find((c) => c[0] === 'matrix_join');
  assert.equal(JSON.stringify(join[1]), JSON.stringify({ guildId: '0-1', roomId: '!Trade:matrix.oh.energy' }));
  assert.ok(calls.some((c) => c[0] === 'openRoom' && c[1] === '!Trade:matrix.oh.energy'), 'joining from the directory is a decision to go there');
}

// A repaint during a remote join cannot submit twice or reopen the old identity’s room.
{
  let finish;
  const {ch,S,calls}=boot([],{matrix_join:new Promise(resolve=>{finish=resolve;})});
  S.networks=[{guild_id:S.guildId,user_id:'@pilot:test'}];S.view='browse';
  const room=R({room_id:'!opaque',name:'Assembly',canonical_alias:'#home:matrix.guild.test:8448',joined:false});
  const row=()=>ch.roomRow(room,true,'relay.test:8448');
  assert.match(row().textContent,/guild\.test:8448/);
  row().querySelector('button').click();
  const duplicate=row().querySelector('button');assert.ok(duplicate.disabled);duplicate.click();
  const writes=calls.filter(c=>c[0]==='matrix_join');assert.equal(writes.length,1);
  assert.deepEqual(JSON.parse(JSON.stringify(writes[0][1])),{guildId:'0-1',roomId:'!opaque',expectedActor:'@pilot:test',via:'relay.test:8448'});
  S.networks[0].user_id='@next:test';finish({ok:true});await tick();
  assert.ok(!calls.some(c=>c[0]==='openRoom'||c[0]==='refreshRooms'));
}

// 5. The page: home channels first in their own group, the filter only when the list is long.
{
  const rooms = [];
  for (let i = 0; i < 9; i++) rooms.push(R({ name: 'room' + i }));
  rooms.push(R({ name: 'SN Corp', home_rank: 0 }));
  const { ch, S, w } = boot(rooms);
  const page = ch.renderChannels();
  const labels = [...page.querySelectorAll('.chat-net-label')].map((n) => n.textContent);
  assert.equal(JSON.stringify(labels), JSON.stringify(['Pinned', 'Galaxy Net']), 'the pinned group sits above every section');
  assert.ok(page.querySelector('#chat-room-filter-q'), 'ten rooms earn a filter box');
  S.rooms = rooms.slice(0, 3);
  assert.ok(!ch.renderChannels().querySelector('#chat-room-filter-q'), 'three rooms do not');
  S.filterWanted = true;
  assert.ok(ch.renderChannels().querySelector('#chat-room-filter-q'), '…unless Ctrl-K asked for it');
}

// N. Pin, unpin and reorder from the row — without opening the room.
{
  const rooms = [
    R({ room_id: '!a', name: 'SN Corp', home_rank: 0, default_pin: true }),
    R({ room_id: '!b', name: 'Help', home_rank: 1, default_pin: true }),
    R({ room_id: '!c', name: 'Trade', home_rank: 2 }),
    R({ room_id: '!d', name: 'Elsewhere' }),
  ];
  const { w, ch, calls } = boot(rooms, { matrix_room_pin: { ok: true }, matrix_room_pin_move: { ok: true, moved: true } });
  w.document.body.appendChild(ch.renderChannels());
  const row = (name) => [...w.document.querySelectorAll('.sui-result-row')].find((n) => n.textContent.includes(name));
  const has = (name, cls) => !!row(name).querySelector('.' + cls);
  assert.ok(has('Elsewhere', 'chat-row-pin'), 'an unpinned room offers a pin');
  assert.ok(!has('Elsewhere', 'chat-row-pin-up') && !has('Elsewhere', 'chat-row-pin-down'), 'and has no place to move from');
  assert.ok(!has('SN Corp', 'chat-row-pin-up') && has('SN Corp', 'chat-row-pin-down'), 'the first cannot go up');
  assert.ok(has('Help', 'chat-row-pin-up') && has('Help', 'chat-row-pin-down'));
  assert.ok(has('Trade', 'chat-row-pin-up') && !has('Trade', 'chat-row-pin-down'), 'the last cannot go down');
  assert.ok(row('SN Corp').querySelector('img.chat-room-mark'), 'a default pin wears the mark');
  assert.ok(!row('Trade').querySelector('img.chat-room-mark'), 'a room the player pinned keeps its own glyph');

  row('Elsewhere').querySelector('.chat-row-pin').click();
  row('Help').querySelector('.chat-row-pin').click();
  row('Trade').querySelector('.chat-row-pin-up').click();
  row('SN Corp').querySelector('.chat-row-pin-down').click();
  await tick();
  const sent = calls.filter((c) => /^matrix_room_pin/.test(c[0])).map((c) => c[0] + ':' + JSON.stringify(c[1]));
  assert.equal(JSON.stringify(sent), JSON.stringify([
    'matrix_room_pin:{"guildId":"0-1","roomId":"!d","pinned":true}',
    'matrix_room_pin:{"guildId":"0-1","roomId":"!b","pinned":false}',
    'matrix_room_pin_move:{"guildId":"0-1","roomId":"!c","up":true}',
    'matrix_room_pin_move:{"guildId":"0-1","roomId":"!a","up":false}',
  ]));
  assert.ok(!calls.some((c) => c[0] === 'openRoom'), 'arranging the list does not open a room');
}

// 7b. The room helpers other lists of rooms share (the simulator's Post to…),
// with no window helpers handed in.
{
  const { w } = boot([]);
  const RowK = w.StructsChatRow;
  assert.equal(RowK.roomSub({ player_id: '1-61', tag: 'OH', section: 'direct' }), '[OH] PID #1-61', 'a DM is who it is with');
  assert.equal(RowK.roomSub({ section: 'galaxy', members: 25 }), '25 Players', 'a channel is how many are in it');
  assert.equal(RowK.roomSub({ section: 'galaxy', members: 1 }), '1 Player', '…singular for one');
  assert.equal(RowK.roomSub({ section: 'direct' }), '', 'a DM with no player says nothing');
  assert.equal(RowK.roomSub({ section: 'galaxy' }), '', 'and a count the server never gave is no line');
  assert.ok(RowK.roomMark({ section: 'direct' }).classList.contains('pfp-frame'), 'a DM wears a portrait');
  assert.equal(RowK.roomMark({ section: 'galaxy', home_rank: 0, default_pin: true }).getAttribute('src'), 'img/logo-snc.gif', 'SN Corp\'s channels wear its mark');
  const glyph = RowK.roomMark({ section: 'local', icon: 'icon-raid' });
  assert.ok(glyph.classList.contains('sui-result-row-portrait-icon') && glyph.querySelector('i.sui-icon.sui-icon-md.icon-raid'), 'any other room its glyph');
  assert.ok(RowK.roomMark({ section: 'galaxy' }).querySelector('i.icon-beacon'), '…the beacon by default');
}

console.log('chat-channels: all checks passed');

// 8. The work bus is machine traffic: joined, but not in the list until asked
//    for, and then back out again. The door exists only when the room does.
{
  const rooms = [R({ name: 'lobby' }), R({ name: 'bus', canonical_alias: '#bus:h', system: true, unread: 900 })];
  const { ch, S, w } = boot(rooms);
  assert.equal(JSON.stringify(ch.filteredRooms().map((r) => r.name)), JSON.stringify(['lobby']),
    'the bus is hidden by default');
  S.showSystem = true;
  assert.equal(JSON.stringify(ch.filteredRooms().map((r) => r.name).sort()), JSON.stringify(['bus', 'lobby']),
    'and shown when asked for');
  S.showSystem = false;
  // The stub header drops its actions; keep them so the door can be found.
  const keepActions = (ctx) => { ctx.pageHeader = (label, _x, right) => { const h = ctx.el('div', 'hdr', label); if (right) h.appendChild(right); return h; }; };
  const a = boot(rooms, {}, keepActions);
  a.w.document.body.appendChild(a.ch.renderChannels());
  const door = a.w.document.getElementById('chat-system-rooms');
  assert.ok(door, 'there is a door to the bus when a bus room is joined');
  door.click();
  assert.equal(a.S.showSystem, true, 'and it reveals the bus');
  const b = boot([R({ name: 'lobby' })], {}, keepActions);
  b.w.document.body.appendChild(b.ch.renderChannels());
  assert.equal(b.w.document.getElementById('chat-system-rooms'), null, 'and none when there is no bus');
  // Revealed, the bus carries no unread badge: nobody is meant to read it.
  const c = boot(rooms, {}, keepActions);
  c.S.showSystem = true;
  const page = c.ch.renderChannels();
  const busRow = Array.from(page.querySelectorAll('.sui-result-row')).find((r) => /bus/.test(r.textContent));
  assert.ok(busRow, 'the bus row is drawn when shown');
  assert.equal(busRow.querySelector('.chat-room-unread'), null, 'without an unread badge');
}

