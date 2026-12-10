// raidview-comms.js: the rail beside the board, driven with a stub __TAURI__
// and a stub StructsChatRow. Pins the id boundary, the two panels (own room
// vs search), that speaking is what joins you, and Comms' slash rules.
import { JSDOM } from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';

const src = fs.readFileSync(new URL('../../frontend/raidview-comms.js', import.meta.url), 'utf8');
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

function boot(target, fixtures = {}) {
  const dom = new JSDOM('<!doctype html><html><body><div id="rv-chat-head"><a id="rv-chat-title-btn"><span class="rv-chat-title"></span></a></div><div id="rv-chat-link-status"></div><div id="rv-chat-count"></div><div id="rv-chat-body"></div><div id="rv-chat-compose"><label id="rv-chat-speaker" hidden></label><div id="rv-chat-entry"></div></div><div id="rv-chat-error"></div></body></html>', { runScripts: 'outside-only' });
  const w = dom.window;
  const calls = [];
  const el = (tag, cls, text) => { const n = w.document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  w.__TAURI__ = { core: { invoke: (cmd, args) => { calls.push([cmd, args]); const f = fixtures[cmd]; return f instanceof Error ? Promise.reject(f) : Promise.resolve(typeof f === 'function' ? f(args) : f); } }, event: {} };
  w.StructsEvents = { listen: (name, fn) => calls.push(['listen', name]) };
  w.StructsChatRow = {
    notice: (t, d) => el('div', 'notice', t + ' ' + d),
    render: (m) => { const n = el('div', 'row'); n.appendChild(el('div', 'chat-msg-meta', m.sender_name || '')); return n; },
    /* The BODY is the shared row's too now. The rail used to hand-build a bare
     * `chat-msg-body` div, which is why a reply's quote line never appeared in
     * it and reactions drew as unstyled spans. Faithful to the real one: null
     * for the kinds `render` already drew whole. */
    idChips: (t) => { const f = el('span'); f.textContent = t; return f; },
    body: (m) => {
      const k = m.kind || 'text';
      if (k === 'gap' || k === 'event' || k === 'emote') return null;
      return el('div', 'chat-msg-body', m.body || '');
    },
    composer: (o) => { const node = el('div', 'composer'); const input = el('input'); input.id = o.inputId; const send = el('a', 'send'); const portrait = el('div', 'portrait'); portrait.appendChild(el('div', 'sui-screen-portrait-image')); node.appendChild(input); node.appendChild(send); node.appendChild(portrait); return { node, input, send, portrait, battery: el('div', 'battery') }; },
  };
  w.eval(src);
  const ctx = { el, target: () => target, paintPfp: () => calls.push(['paintPfp']), paintBattery: () => {}, whoLine: (n, i) => (n || '?') + ' (' + i + ')', fmtNum: String };
  return { w, rc: w.RaidComms(ctx), calls };
}
const planet = { id: '2-15361', kind: 'planet' };

// Object mentions use the shared row renderer on both desktop and browser maps.
{
  const { rc, w, calls } = boot(planet, {open_console_window: new Error('Window unavailable')});
  w.eval(fs.readFileSync(new URL('../../frontend/chatrow.js', import.meta.url), 'utf8'));
  rc.chatState.connected = true;
  rc.chatState.rows = [{message:{body:'2-32 9-45 1-8 11-4 7-1', sender_name:'Scout'}}];
  rc.renderChat();
  const links = () => Array.from(w.document.querySelectorAll('#rv-chat-body a.cm-id'));
  assert.deepEqual(links().map(a=>a.textContent), ['2-32','9-45','1-8','11-4']);
  links().forEach(a=>a.click());
  await tick();
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [
    ['mcp_raid_view_open',{planetId:'2-32'}], ['mcp_raid_view_open',{fleetId:'9-45'}],
    ['open_console_window',{route:'lab/lookup/object/1-8'}], ['open_console_window',{route:'lab/lookup/object/11-4'}]
  ]);
  assert.match(w.document.querySelector('#rv-chat-body [role=status]').textContent,/Window unavailable/);
  w.__BOARD_WEB__ = true;
  rc.renderChat();
  assert.deepEqual(links().map(a=>a.getAttribute('href')), ['console/index.html#spectator/planet/2-32',
    'console/index.html#spectator/fleet/9-45','console/index.html#lab/lookup/object/1-8','console/index.html#lab/lookup/object/11-4']);
  assert.ok(links().every(a=>a.target==='_blank'));
  w.close();
}

// A source room and a joined room both open full Comms under the reading identity.
{
  const { rc, w, calls } = boot(planet,{open_console_workspace:new Error('Window unavailable')});
  const d=w.document, title=d.getElementById('rv-chat-title-btn');
  Object.assign(rc.chatState,{connected:true,guildId:'0-1#1-8',rows:[
    {room_name:'Defence',room_id:'!ops:h',message:{event_id:'$a/b:c',body:'On station'}},
    {room_name:'Old result',message:{body:'No known room'}}
  ]});
  rc.renderChat();
  assert.equal(title.hasAttribute('href'),false);
  const links=d.querySelectorAll('a.rv-chat-room');
  assert.equal(links[1].hasAttribute('href'),false);
  links[0].click();
  await tick();
  assert.equal(calls[0][0],'open_console_workspace');
  assert.equal(calls[0][1].route,'comms/0-1%231-8/!ops%3Ah/event/%24a%2Fb%3Ac');
  assert.match(d.getElementById('rv-chat-link-status').textContent,/Window unavailable/);
  rc.chatState.room={joined:true,room_id:'!planet:h',guild_id:'0-2#1-9'};
  rc.chatState.rows=[];
  rc.renderChat();title.click();await tick();
  assert.equal(calls[1][1].route,'comms/0-2%231-9/!planet%3Ah');
  w.__BOARD_WEB__=true;rc.renderChat();
  assert.equal(title.getAttribute('href'),'console/index.html#comms/0-2%231-9/!planet%3Ah');
  assert.equal(title.target,'_blank');
  rc.chatState.connected=false;rc.renderChat();
  assert.equal(title.hasAttribute('href'),false);
  assert.equal(title.onclick,null);
  w.close();
}

// A pending mentions read cannot replace the timeline after joining. Timeline events
// for the same room and identity coalesce while the request is in flight.
{
  let resolveMentions,finishRead,reads=0;
  const { rc,w }=boot(planet,{
    matrix_object_room:{guild_id:'0-2',room_id:'!ops:h',joined:false},
    matrix_object_chatter:()=>new Promise(resolve=>{resolveMentions=resolve;}),
    matrix_timeline:()=>{
      ++reads;
      if(reads===1)return new Promise(resolve=>{finishRead=resolve;});
      return {room:{name:'Defence'},messages:[{event_id:'$latest',body:'Fleet arrived'}]};
    }
  });
  let timeline;
  w.StructsEvents.listen=(name,fn)=>{if(name==='matrix::timeline')timeline=fn;};
  rc.wireChat();await tick();
  rc.chatState.room.joined=true;rc.loadChat();
  resolveMentions({connected:true,guild_id:'0-1',hits:[{message:{body:'Old result'}}]});await tick();
  assert.equal(reads,1);assert.equal(rc.chatState.rows.length,0);
  const notify=(guild,room)=>timeline({payload:{guild_id:guild,room_id:room,messages:[{body:planet.id,self:true}]}});
  notify('0-1','!ops:h');notify('0-2','!other:h');
  notify('0-2','!ops:h');notify('0-2','!ops:h');
  finishRead({room:{name:'Defence'},messages:[]});await tick();
  assert.equal(reads,2);assert.equal(rc.chatState.rows[0].message.body,'Fleet arrived');
  notify('0-1','!ops:h');notify('0-2','!other:h');await tick();
  assert.equal(reads,2);assert.equal(rc.chatState.guildId,'0-2');
  w.close();
}

// 1. Naming this object, not one whose id merely starts the same way.
{
  const { rc } = boot(planet);
  assert.ok(rc.mentionsObject('raid 2-15361 now', '2-15361'));
  assert.ok(!rc.mentionsObject('raid 2-153610 now', '2-15361'), 'a longer id is a different object');
  assert.ok(!rc.mentionsObject('x2-15361', '2-15361'), 'a letter before it is not a boundary');
  assert.ok(rc.mentionsObject('(2-15361)', '2-15361'));
  assert.equal(rc.objectTitle(), 'Planet 2-15361');
  assert.equal(rc.defaultTopic(), 'Everything said about planet 2-15361.');
  assert.equal(boot({ id: '9-4', kind: 'fleet' }).rc.objectWord(), 'fleet');
}

// 2. Not connected says so; quiet says so; the search path names the room on each row.
{
  const { rc, w } = boot(planet);
  rc.chatState.connected = false; rc.renderChat();
  assert.ok(/Not connected/.test(w.document.getElementById('rv-chat-body').textContent));
  rc.chatState.connected = true; rc.chatState.rows = []; rc.renderChat();
  assert.ok(/Nothing has been said about this planet yet/.test(w.document.getElementById('rv-chat-body').textContent));
  assert.equal(w.document.querySelector('.rv-chat-title').textContent, 'Everything said about planet 2-15361.', 'the topic from the first paint');
  rc.chatState.rows = [{ message: { body: 'hi', sender_name: 'JPEG' }, room_name: 'Galaxy Net' }]; rc.renderChat();
  assert.ok(w.document.querySelector('.rv-chat-room'), 'searching: which room a line came from matters');
  rc.chatState.room = { room_id: '!p:x', joined: true }; rc.renderChat();
  assert.ok(!w.document.querySelector('.rv-chat-room'), 'in the object\'s own room every row would repeat the name');
  assert.equal(w.document.getElementById('rv-chat-count').textContent, '1');
}

// 3. The composer appears only when a message could go somewhere.
{
  const { rc, w } = boot(planet);
  rc.chatState.connected = true; rc.chatState.room = null; rc.syncComposer();
  assert.ok(w.document.getElementById('rv-chat-compose').classList.contains('hidden'), 'no room to reach: no composer');
  rc.chatState.room = { can_create: true }; rc.syncComposer();
  assert.ok(!w.document.getElementById('rv-chat-compose').classList.contains('hidden'));
  assert.ok(w.document.getElementById('rv-chat-input'), 'built once');
  const first = w.document.getElementById('rv-chat-input');
  rc.syncComposer();
  assert.equal(w.document.getElementById('rv-chat-input'), first, '…and kept, so a repaint never throws away the caret');
}

// 4. Speaking is what joins you: the room is created, then the message goes to it, with no id appended.
{
  const { rc, w, calls } = boot(planet, { matrix_object_room_create: { room_id: '!p:x', guild_id: '0-1' }, matrix_send: {}, matrix_timeline: { messages: [], room: {} } });
  rc.chatState.connected = true; rc.chatState.guildId = '0-1'; rc.chatState.room = { can_create: true }; rc.syncComposer();
  const input = w.document.getElementById('rv-chat-input');
  input.value = 'target the extractor';
  input.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Enter',isComposing:true}));
  input.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Enter',shiftKey:true}));
  assert.equal(calls.filter(c=>c[0]==='matrix_object_room_create').length,0);
  input.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Enter'}));
  await tick(5);
  const order = calls.filter((c) => ['matrix_object_room_create', 'matrix_send'].includes(c[0]));
  assert.equal(JSON.stringify(order.map((c) => c[0])), JSON.stringify(['matrix_object_room_create', 'matrix_send']));
  assert.equal(order[0][1].guildId,'0-1');
  assert.equal(JSON.stringify(order[1][1]), JSON.stringify({ guildId: '0-1', roomId: '!p:x', body: 'target the extractor', msgtype: null }));
  assert.ok(rc.inRoom()); assert.equal(input.value, '');
}

{
  let finish;
  const {rc,w}=boot(planet,{matrix_send:()=>new Promise(resolve=>{finish=resolve;}),
    mcp_inventory:{player:{player_id:'1-9',name:'Scout'}}});
  Object.assign(rc.chatState,{connected:true,guildId:'0-1',room:{room_id:'!p:x',joined:true}});
  rc.syncComposer();await rc.loadMyPfp();
  assert.equal(w.document.querySelector('#rv-chat-speaker').textContent,'Speaking as Scout (1-9)');
  const input=w.document.getElementById('rv-chat-input');
  input.value='First message';rc.sendChat();await tick();
  input.value='Follow-up';finish({});await tick();
  assert.equal(input.value,'Follow-up');
}

// 5. Comms' slash rules: `//` escapes, `/me` emotes, anything else is refused rather than published.
{
  const { rc, w, calls } = boot(planet, { matrix_send: {}, matrix_timeline: { messages: [], room: {} } });
  rc.chatState.connected = true; rc.chatState.guildId = '0-1'; rc.chatState.room = { room_id: '!p:x', joined: true }; rc.syncComposer();
  const input = w.document.getElementById('rv-chat-input');
  const sent = () => calls.filter((c) => c[0] === 'matrix_send').map((c) => c[1].body + '|' + c[1].msgtype);
  input.value = '//me waves'; rc.sendChat(); await tick(5);
  assert.equal(JSON.stringify(sent()), JSON.stringify(['/me waves|null']), 'the escape wins over the emote');
  input.value = '/me salutes'; rc.sendChat(); await tick(5);
  assert.equal(sent()[1], 'salutes|m.emote');
  input.value = '/leave'; rc.sendChat(); await tick(5);
  assert.equal(sent().length, 2, 'a command is not a message');
  assert.ok(/Commands live in Comms/.test(w.document.getElementById('rv-chat-error').textContent));
}

// 6. Wiring: the rail reads as soon as it has a target and listens live.
{
  const { rc, calls } = boot(planet, { mcp_inventory: { player: { pfp_attrs: '{}', name: 'Marklifer', player_id: '1-194' } }, matrix_object_room: { room_id: '!p:x', joined: true, guild_id: '0-1' }, matrix_timeline: { messages: [{ body: 'x' }], room: { name: 'Planet 2-15361', topic: 'ore' } } });
  rc.wireChat();
  await tick(10);
  assert.ok(calls.some((c) => c[0] === 'listen' && c[1] === 'matrix::timeline'));
  assert.equal(rc.chatState.myName, 'Marklifer');
  assert.equal(rc.chatState.rows.length, 1); assert.equal(rc.chatState.roomTopic, 'ore');
}

// 7. Whether Comms is up is StructsComms' word, not the rail's. A failed read
//    is named as a failed read; a sign-in in flight, a session being taken
//    again and a signed-out player each get their own notice; and the rail
//    reads the room by itself the moment the session comes up.
{
  const { rc, w, calls } = boot(planet, {
    mcp_inventory: { player: {} },
    matrix_object_room: { room_id: '!p:x', joined: true, guild_id: '0-1' },
    matrix_timeline: { messages: [{ body: 'x' }], room: { name: 'Planet 2-15361', topic: 'ore' } },
  });
  const listeners = [];
  let id = { key: '0-1', phase: 'connecting', step: 'Guild login', as_player: null };
  w.StructsComms = {
    known: () => true,
    can: (what) => id.phase === 'live' || id.phase === 'stalled',
    primary: () => id, signedIn: () => id.phase === 'live' || id.phase === 'stalled',
    onChange: (cb) => listeners.push(cb),
    describe: (i) => i.phase === 'connecting' ? { title: 'Signing in', detail: i.step + '\u2026' }
      : i.phase === 'expired' ? { title: 'Signing in again', detail: 'The last session ended: ' + i.reason }
      : i.phase === 'signed_out' ? { title: 'Signed out', detail: 'Open Comms to sign in.' } : null,
  };
  rc.wireChat();
  await tick(10);
  const body = () => w.document.getElementById('rv-chat-body').textContent;
  assert.ok(listeners.length === 1, 'the rail subscribes to the one source of connection state');
  assert.ok(/Signing in Guild login/.test(body()), 'mid-sign-in says so, in the shared words: ' + body());
  assert.ok(!/Not connected/.test(body()), 'a sign-in in flight is not "not signed in"');
  assert.equal(calls.filter((c) => c[0] === 'matrix_timeline').length, 0, 'nothing is read before the session is usable');
  const room = calls.find((c) => c[0] === 'matrix_object_room');
  assert.equal(room[1].guildId, '0-1', 'the primary\'s own session key rides every call, never the Comms window\'s selection');

  id = { key: '0-1', phase: 'expired', reason: 'token refresh refused (400)', as_player: null };
  listeners[0]();
  assert.ok(/Signing in again.*token refresh refused/.test(body()), 'an expired session says it is being taken again: ' + body());

  id = { key: '0-1', phase: 'live', as_player: null };
  listeners[0]();
  await tick(10);
  assert.equal(calls.filter((c) => c[0] === 'matrix_timeline').length, 1, 'coming up reads the room without being asked');
  assert.equal(rc.chatState.rows.length, 1);
  assert.ok(rc.chatState.connected);

  // Signed in, and the read fails: that is a failed read, in those words.
  rc.chatState.room = null;
  w.__TAURI__.core.invoke = (cmd) => cmd === 'matrix_object_chatter' ? Promise.reject(new Error('the homeserver is rate limiting this; try again in 5s')) : Promise.resolve({});
  rc.loadChat();
  await tick(10);
  assert.ok(/Could not read this channel/.test(body()), 'a failed read is named as one: ' + body());
  assert.ok(/rate limiting/.test(body()), '…with the reason');
  assert.ok(rc.chatState.connected, 'and the session is not declared dead by a read');

  id = { key: '0-1', phase: 'signed_out', as_player: null };
  listeners[0]();
  assert.ok(/Signed out/.test(body()), 'signed out says so: ' + body());
}

// The Battle Simulator gives the rail its room: shown only while there is
// one, read and spoken in directly, titled as the simulator says.
{
  const { rc, w, calls } = boot(planet, {
    sim_comms_room: { room_id: '!dm:h', guild_id: '0-1', topic: 'Spearpoint · with JPEG', empty: 'Nothing has been said yet.' },
    matrix_timeline: { room: { name: 'JPEG' }, messages: [] },
    matrix_send: { event_id: '$1' },
  });
  w.document.documentElement.setAttribute('data-sim', '');
  rc.chatState.connected = true;
  await rc.resolveRoom();
  assert.ok(w.document.documentElement.hasAttribute('data-sim-talk'), 'a room given: the rail shows');
  assert.ok(rc.inRoom(), '…as a joined room, read directly');
  assert.ok(!calls.some((c) => c[0] === 'matrix_object_room'), 'no planet room is looked up in the simulator');
  rc.loadChat();
  await tick(10);
  const read = calls.find((c) => c[0] === 'matrix_timeline');
  assert.equal(read[1].roomId, '!dm:h');
  assert.equal(w.document.querySelector('.rv-chat-title').textContent, 'Spearpoint · with JPEG', 'titled as the simulator says');
  assert.ok(/Nothing has been said yet/.test(w.document.getElementById('rv-chat-body').textContent), '…and quiet in its words, not a planet\'s');

  const none = boot(planet, { sim_comms_room: null });
  none.w.document.documentElement.setAttribute('data-sim', '');
  none.w.document.documentElement.setAttribute('data-sim-talk', '');
  await none.rc.resolveRoom();
  assert.ok(!none.w.document.documentElement.hasAttribute('data-sim-talk'), 'nothing to talk about: no rail');
  none.rc.chatState.connected = true;
  none.rc.loadChat();
  await tick(10);
  assert.ok(!none.calls.some((c) => c[0] === 'matrix_object_chatter'), '…and no planet search either');
}

console.log('raid-comms: all checks passed');
