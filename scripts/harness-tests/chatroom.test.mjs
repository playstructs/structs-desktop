// chat-room.js: the room page and composer, with stub collaborators.
import { JSDOM } from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';

const src = fs.readFileSync(new URL('../../frontend/chat-room.js', import.meta.url), 'utf8');
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const DAY = 86400000;

function boot(state = {}, fixtures = {}) {
  const dom = new JSDOM('<!doctype html><html><body><div id="chat-composer-host"></div></body></html>', { runScripts: 'outside-only' });
  const w = dom.window;
  const calls = [];
  const el = (tag, cls, text) => { const n = w.document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  w.StructsChatRow = { composer: (o) => { const node = el('div', 'wrap'); const panel = el('div', 'panel'); node.appendChild(panel); const input = el('input'); input.id = o.inputId; const send = el('a', 'send'); const portrait = el('div', 'portrait'); panel.appendChild(input); panel.appendChild(send); panel.appendChild(portrait); return { node, input, send, portrait }; } };
  w.eval(fs.readFileSync(new URL('../../frontend/console/map-action.js', import.meta.url),'utf8'));
  w.eval(src);
  const S = Object.assign({ guildId: '0-1', roomId: '!r:x', view: 'room', room: { name: 'Galaxy Net' }, messages: [], typing: [], lastRead: {}, networks: [{guild_id:'0-1', user_id:'@1-194:x'}], profile: { user_id:'@1-194:x', pfp_attrs: null, avatar_published: true } }, state);
  const ctx = {
    el, icon: (n, s) => { const i = el('i', s ? n + ' ' + s : n); return i; }, byId: (id) => w.document.getElementById(id),
    clear: (n) => { while (n.firstChild) n.removeChild(n.firstChild); },
    invoke: (cmd, args) => { calls.push([cmd, args]); const source = fixtures[cmd]; const f = typeof source === 'function' ? source(args) : source; return f instanceof Error ? Promise.reject(f) : Promise.resolve(f); },
    go: (v) => calls.push(['go', v]), S, Chat: { say: (t, alert) => calls.push(['say', t, alert]) },
    render: () => calls.push(['render']),
    pageHeader: (label, back, right) => { const h = el('div', 'hdr', label); if (right) h.appendChild(right); return h; },
    noticeBlock: (t, d) => el('div', 'notice', t + ' ' + d),
    dayKey: (ts) => Math.floor(Number(ts) / DAY), dayLabel: (ts) => 'day ' + Math.floor(Number(ts) / DAY),
    refreshRooms: () => { calls.push(['refreshRooms']); return Promise.resolve(); },
    openRoom: (id) => calls.push(['openRoom', id]),
    markRead: (room, id) => calls.push(['markRead', room, id]),
    typingLine: (names) => names.length ? names.join(', ') + ' typing' : '',
    setMuted: (m) => calls.push(['setMuted', m]), openSearch: (x) => calls.push(['openSearch', x]),
    setPinned: (m) => calls.push(['setPinned', m]),
    pinnedStrip: () => (S.pinsFixture ? el('div', 'pins') : null), seenLine: () => null,
    ruleNode: (l, a) => el('div', 'rule' + (a ? ' alert' : ''), l), historyButton: () => el('div', 'history', 'Load earlier'),
    messageNode: (m) => el('div', 'msg', m.body), excerpt: (t) => t,
    editChip: () => null, cancelEdit: () => calls.push(['cancelEdit']),
    maybeLoadHistory: () => {}, noteTyping: (v) => calls.push(['noteTyping', v]),
    submit: () => calls.push(['submit']), complete: (i, back) => { calls.push(['complete', back]); return fixtures.matches; },
    recall: (i, d) => calls.push(['recall', d]), resetCompletion: () => {}, clearCompletionHint: () => {},
  };
  w.eval(fs.readFileSync(new URL('../../frontend/chat-search.js',import.meta.url),'utf8'));
  ctx.linkToMessage=w.ChatSearch(ctx).linkToMessage;
  ctx.jumpTo=id=>calls.push(['jumpTo',id]);
  return { w, rm: w.ChatRoom(ctx), calls, S };
}

// 1. The header: who is here, silence, search this conversation, connection.
{
  const { rm, calls, S } = boot({ room: { name: 'Galaxy Net', topic: 'ore talk', muted: true } });
  const page = rm.renderRoom();
  assert.ok(/ore talk/.test(page.querySelector('.chat-topic').textContent), 'the topic is shown, as IRC always has');
  page.querySelector('#chat-room-people').click(); page.querySelector('#chat-room-mute').click(); page.querySelector('#chat-room-search').click();
  assert.ok(calls.some((c) => c[0] === 'go' && c[1] === 'members'));
  assert.ok(calls.some((c) => c[0] === 'setMuted' && c[1] === false), 'a silenced room is offered its voice back');
  assert.ok(calls.some((c) => c[0] === 'openSearch' && c[1] === true));
}

for (const [alias,arg,id] of [['#planet-2-17:s','planetId','2-17'],['#fleet-9-8:s','fleetId','9-8']]) {
  const { rm, calls } = boot({ room: { canonical_alias: alias } });
  const page = rm.renderRoom();
  const map = [...page.querySelectorAll('#chat-room-options button')].find(b=>b.textContent.includes('map'));
  assert.ok(map);map.click();await tick();
  assert.equal(calls.find(([cmd])=>cmd==='mcp_raid_view_open')[1][arg],id);
}

// 2. Notices: an upgraded room says where the conversation went; encryption is said once at the top.
{
  const { rm, calls } = boot({ room: { name: 'Old', replaced_by: '!new:x', encrypted: true } }, { matrix_join: {} });
  const page = rm.renderRoom();
  assert.ok(page.querySelector('.chat-mod-moved') && page.querySelector('.chat-encrypted'));
  page.querySelector('.chat-mod-moved .chat-ref-action').click();
  await tick(5);
  const order = calls.filter((c) => ['matrix_join', 'refreshRooms', 'openRoom'].includes(c[0])).map((c) => c[0]);
  assert.equal(JSON.stringify(order), JSON.stringify(['matrix_join', 'refreshRooms', 'openRoom']), 'join first, then go');
}

// 3. The timeline: what is above it, the day rules, the unread divider, and read receipts.
{
  const t0 = 10 * DAY + 1000;
  const messages = [
    { ts: t0, body: 'a', event_id: '$a' },
    { ts: t0 + 10, body: 'b', event_id: '$b' },
    { ts: t0 + DAY, body: 'c', event_id: '$c' },
    { kind: 'gap', ts: 0 },
    { ts: t0 + DAY + 50, body: 'd', event_id: '$d' },
  ];
  const { rm, calls, S } = boot({ messages, moreHistory: true, dividerTs: t0 + 5 });
  const page = rm.renderRoom();
  const rows = [...page.querySelectorAll('#chat-timeline > *')].map((n) => n.className + ':' + n.textContent);
  assert.equal(rows[0], 'history:Load earlier', 'more exists, so the top offers it');
  assert.ok(rows.includes('rule alert:New'), 'the unread divider, where reading stopped');
  assert.equal(rows.filter((r) => /^rule:day/.test(r)).length, 1, 'one date rule between the two days, none across the gap');
  assert.equal(page.querySelector('#chat-timeline').latestServerMessage.event_id, '$d');
  assert.ok(!calls.some(c => c[0] === 'markRead'), 'rendering alone never sends a receipt');
  const done = boot({ messages: messages.slice(0, 1), moreHistory: false }).rm.renderRoom();
  assert.equal(done.querySelector('#chat-timeline').firstChild.textContent, 'Beginning');
  assert.ok(/Quiet/.test(boot().rm.renderRoom().textContent), 'an empty room says so');
}

// 4. Typing line and the composer at the foot of the panel.
{
  const { rm, w, S, calls } = boot({ typing: ['Phoniffer'] });
  const page = rm.renderRoom();
  assert.equal(page.querySelector('#chat-typing').textContent, 'Phoniffer typing');
  assert.ok(!page.querySelector('#chat-typing').classList.contains('hidden'));
  const host = w.document.getElementById('chat-composer-host');
  const input = host.querySelector('#chat-input');
  assert.ok(input, 'the composer is mounted outside the page');
  input.value = 'hi'; input.dispatchEvent(new w.Event('input'));
  assert.ok(calls.some((c) => c[0] === 'noteTyping' && c[1] === 'hi'));
  for(const modifiers of [{shiftKey:true},{isComposing:true},{keyCode:229}]){
    input.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Enter',...modifiers}));
    assert.ok(!calls.some(c=>c[0]==='submit'));
  }
  input.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter' }));
  assert.ok(calls.some((c) => c[0] === 'submit'));
  input.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Tab', shiftKey: true }));
  assert.ok(calls.some((c) => c[0] === 'complete' && c[1] === true));
  input.setSelectionRange(0, 0);
  input.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'ArrowUp' }));
  assert.ok(calls.some((c) => c[0] === 'recall' && c[1] === -1), 'Up from the start of the line recalls');
  assert.ok(/published/.test(host.querySelector('.portrait').getAttribute('data-sui-tooltip')));
}

// Incoming messages preserve the live editor. Destination changes remount it.
{
  const fixtures={matches:0};
  const {rm,w,S}=boot({},fixtures);
  rm.renderRoom();
  const input=w.document.getElementById('chat-input');
  input.focus();input.value='Hold the line';input.setSelectionRange(2,8,'backward');
  S.messages.push({event_id:'$new',ts:7,body:'Incoming'});
  rm.renderRoom();
  assert.equal(w.document.activeElement,input);
  assert.equal(w.document.getElementById('chat-input'),input);
  assert.deepEqual([input.selectionStart,input.selectionEnd,input.selectionDirection],[2,8,'backward']);
  function key(value){return input.dispatchEvent(new w.KeyboardEvent('keydown',{key:value,cancelable:true}));}
  assert.equal(key('Tab'),true);
  fixtures.matches=3;
  assert.equal(key('Tab'),false);
  assert.equal(key('Escape'),false);
  assert.equal(key('Escape'),true);
  S.roomId='!other:x';rm.renderRoom();
  assert.notEqual(w.document.getElementById('chat-input'),input);
}

// 5. Escape drops the reply first; the chip above the bar names what is being answered.
{
  const { rm, w, S, calls } = boot({ replyTo: { sender_name: 'JPEG', body: 'raid?' } });
  rm.renderRoom();
  const host = w.document.getElementById('chat-composer-host');
  assert.ok(/JPEG/.test(host.querySelector('#chat-reply-chip').textContent) && /raid\?/.test(host.querySelector('#chat-reply-chip').textContent));
  const input=host.querySelector('#chat-input');
  input.value='Hold the station';input.setSelectionRange(5,8,'backward');
  const cancel=host.querySelector('button[aria-label="Stop replying"]');
  cancel.focus();cancel.click();
  assert.equal(S.replyTo,null);assert.equal(w.document.activeElement,input);
  assert.deepEqual([input.value,input.selectionStart,input.selectionEnd,input.selectionDirection],['Hold the station',5,8,'backward']);
  S.replyTo={sender_name:'JPEG',body:'raid?'};
  input.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape' }));
  assert.equal(S.replyTo, null);
  host.querySelector('#chat-reply-chip') && host.querySelector('.chat-reply-cancel').click();
}

// N. Pin above the list: the same switch for a guild default and for anything else.
{
  const { rm, calls, S, w } = boot({ room: { name: 'Galaxy Net', home_rank: null } });
  w.document.body.appendChild(rm.renderRoom());
  const pin = w.document.getElementById('chat-room-pin');
  assert.ok(pin, 'the header carries a pin switch');
  assert.ok(/Pin this room/.test(pin.title));
  pin.click();
  assert.deepEqual(calls.find((c) => c[0] === 'setPinned'), ['setPinned', true]);
  S.room.home_rank = 0;
  w.document.body.textContent = '';
  w.document.body.appendChild(rm.renderRoom());
  const pinned = w.document.getElementById('chat-room-pin');
  assert.ok(/unpin/.test(pinned.title), 'a pinned room offers to unpin: ' + pinned.title);
  pinned.click();
  assert.deepEqual(calls.filter((c) => c[0] === 'setPinned').pop(), ['setPinned', false]);
}

// C. A DM with a player offers a battle with them, first in the header; a
//    channel, a DM with no player behind it, and a DM with yourself do not.
{
  const dm = { name: 'JPEG', section: 'direct', player_id: '1-61' };
  const { rm, calls } = boot({ room: dm, profile: { user_id: '@1-194:x' } }, { sim_address_open: null });
  const page = rm.renderRoom();
  const fight = page.querySelector('#chat-room-challenge');
  assert.ok(fight && fight.classList.contains('sui-nav-btn'), 'a DM header carries the challenge');
  assert.equal(fight.title, 'Challenge to a battle');
  assert.ok(fight.querySelector('.icon-raid.sui-text-secondary'), 'the crossed swords, quiet like its siblings');
  assert.equal(page.querySelector('.chat-header-actions').firstElementChild, fight, 'first in the header');
  fight.click();
  await tick(5);
  assert.equal(JSON.stringify(calls.filter((c) => c[0] === 'sim_address_open').map((c) => c[1])), JSON.stringify([{ playerId: '1-61' }]), 'the simulator, addressed to the DM\'s player');
  assert.ok(!boot({ room: { name: 'Galaxy Net', section: 'galaxy' } }).rm.renderRoom().querySelector('#chat-room-challenge'), 'a channel has none');
  assert.ok(!boot({ room: { name: 'Indexer', section: 'direct' } }).rm.renderRoom().querySelector('#chat-room-challenge'), 'a DM with no player has none');
  assert.ok(!boot({ room: { name: 'Me', section: 'direct', player_id: '1-194' }, profile: { user_id: '@1-194:x' } }).rm.renderRoom().querySelector('#chat-room-challenge'), 'nor a DM with yourself');
  // A simulator that would not open is said in this timeline.
  const bad = boot({ room: dm }, { sim_address_open: new Error('that is not a player') });
  bad.rm.renderRoom().querySelector('#chat-room-challenge').click();
  await tick(5);
  assert.ok(bad.calls.some((c) => c[0] === 'say' && /not a player/.test(c[1]) && c[2] === true), 'said in the room, as an alert');
}

// Desktop context uses current loaded messages, never duplicate actionable rows.
{
  const original = {event_id:'$root', sender:'Vesk', body:'Old text', ts:1000};
  const {w, rm, S, calls} = boot({replyTo:original, messages:[
    {...original, body:'Current text'},
    {event_id:'$reply', reply_to:'$root', sender:'Ilse', body:'Acknowledged', ts:2000},
    {event_id:'$thread', thread_root:'$root', sender:'Quell', body:'Moving now', ts:3000},
    {event_id:'$other', reply_to:'$else', body:'Unrelated'}
  ]});
  assert.equal(rm.renderRoom().querySelector('.comms-reply-context'), null, 'standalone room unchanged');
  w.document.documentElement.classList.add('comms-desktop');
  const page = rm.renderRoom();
  const pane = page.querySelector('.comms-reply-context');
  assert.equal(pane.querySelectorAll('article').length, 3);
  assert.match(pane.textContent, /Current text/);
  assert.doesNotMatch(pane.textContent, /Old text|Unrelated/);
  assert.match(pane.textContent, /2 loaded replies/);
  assert.equal(page.querySelectorAll('#chat-timeline .msg').length, 4, 'canonical timeline retained');
  w.document.querySelector('.comms-context-toggle').click();
  assert.equal(S.replyContextHidden, true);
  assert.equal(rm.renderRoom().querySelector('.comms-reply-context'), null);
  assert.ok(S.replyTo, 'hiding context retains reply target');
  const destination=page.ownerDocument.querySelector('[aria-label="Reply destination"]');
  destination.value='thread';destination.dispatchEvent(new w.Event('change'));
  assert.equal(S.replyTo.thread_root,'$root');
  assert.equal(original.thread_root,undefined);
  S.replyContextHidden=false;
  const threaded=rm.renderRoom();
  assert.match(threaded.querySelector('.comms-reply-context').textContent,/1 loaded reply/);
  assert.doesNotMatch(threaded.querySelector('.comms-reply-context').textContent,/Acknowledged/);
  const back=w.document.querySelector('[aria-label="Reply destination"]');back.value='room';back.dispatchEvent(new w.Event('change'));
  assert.equal(S.replyTo.thread_root,null);
  pane.querySelector('button').click();
  assert.equal(S.replyTo, null);
  assert.ok(calls.some(c=>c[0]==='render'));
  assert.equal(w.document.activeElement.id, 'chat-input');
  w.close();
}

// Thread history keeps its own cursor and never replaces the room timeline.
{
  const root = {event_id:'$root', body:'Power allocation', sender:'@a:x', ts:1};
  const fixtures = {};
  const {w, rm, S, calls} = boot({replyTo:root, messages:[root]}, fixtures);
  w.document.documentElement.classList.add('comms-desktop');
  function pane() { return rm.renderRoom().querySelector('.comms-reply-context'); }
  const envelope={actor:'@1-194:x',room_id:'!r:x',event_id:'$root'};
  fixtures.matrix_thread_page = {...envelope,messages:[{event_id:'$r1',thread_root:'$root',body:'First reply',ts:2}],next_batch:'older'};
  pane().querySelector('.comms-thread-more').click();
  assert.equal(pane().querySelector('.comms-thread-more').disabled,true);
  await tick();
  assert.match(pane().textContent,/First reply/);
  assert.equal(S.messages.length,1);
  pane().querySelector('.chat-ref-action').click();
  assert.equal(calls.find(c=>c[0]==='open_console_window')[1].route,'comms/0-1/!r%3Ax/event/%24r1');
  pane().querySelector('.comms-context-message button').click();
  assert.deepEqual(calls.at(-1),['jumpTo','$root']);
  assert.equal(calls.find(c=>c[0]==='matrix_thread_page')[1].expectedActor,'@1-194:x');
  fixtures.matrix_thread_page={...envelope,actor:'@other:x',messages:[{event_id:'$wrong',thread_root:'$root',body:'Wrong session'}]};
  pane().querySelector('.comms-thread-more').click();await tick();
  assert.match(pane().textContent,/did not match this account/);
  assert.doesNotMatch(pane().textContent,/Wrong session/);
  assert.match(pane().textContent,/First reply/);

  fixtures.matrix_thread_page = {...envelope,messages:[],next_batch:'older'};
  pane().querySelector('.comms-thread-more').click(); await tick();
  assert.match(pane().textContent,/did not advance/);
  fixtures.matrix_thread_page = new Error('Thread offline');
  pane().querySelector('.comms-thread-more').click(); await tick();
  assert.match(pane().textContent,/Thread offline/);
  assert.match(pane().textContent,/First reply/);
  fixtures.matrix_thread_page = {...envelope,messages:[{event_id:'$r1',thread_root:'$root',body:'First reply',ts:2},{event_id:'$r2',thread_root:'$root',body:'<img src=x>',ts:3}],next_batch:null};
  pane().querySelector('.comms-thread-more').click(); await tick();
  assert.match(pane().textContent,/2 loaded replies/);
  assert.equal(pane().querySelector('.comms-thread-more'),null);
  assert.equal(pane().querySelector('img'),null);
  assert.equal(calls.filter(c=>c[0]==='matrix_thread_page').at(-1)[1].from,'older');
  S.replyTo = {event_id:'$new',thread_root:'$parent',body:'Another thread'};
  let resolve;
  fixtures.matrix_thread_page = () => new Promise(r=>{resolve=r;});
  pane().querySelector('.comms-thread-more').click();
  assert.equal(calls.filter(c=>c[0]==='matrix_thread_page').at(-1)[1].eventId,'$parent');
  S.roomId='!different:x'; S.profile.user_id='@other:x';
  resolve({messages:[{event_id:'$late',thread_root:'$new',body:'Old account message'}],next_batch:null}); await tick();
  assert.doesNotMatch(pane().textContent,/Old account message/);
  assert.equal(pane().querySelector('.comms-thread-more').disabled,false);
  w.close();
}

{
  const {w, rm, S} = boot({networks:[{guild_id:'0-1', user_id:'@1-271:x'}], profile:{user_id:'@1-194:x', display_name:'Other sender'}});
  w.document.documentElement.classList.add('comms-desktop');
  const bar=rm.composer();
  assert.equal(bar.querySelector('.chat-speaking-as').textContent,'Speaking as 1-271');
  assert.equal(bar.querySelector('#chat-input').getAttribute('aria-describedby'),'chat-speaking-as');
  S.profile={user_id:'@1-271:x',display_name:'Pilot'};
  assert.equal(rm.composer().querySelector('.chat-speaking-as').textContent,'Speaking as Pilot · 1-271');
  w.close();
}

console.log('chat-room: all checks passed');
