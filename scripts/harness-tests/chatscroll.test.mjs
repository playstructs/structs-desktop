// chat-scroll.js: typing announcements and scroll anchoring, with a stub invoke.
import { JSDOM } from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';

const src = fs.readFileSync(new URL('../../frontend/chat-scroll.js', import.meta.url), 'utf8');
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

function boot(state = {}, fixtures = {}, onRender = () => {}) {
  const dom = new JSDOM('<!doctype html><html><body><div id="chat-timeline"></div></body></html>', { runScripts: 'outside-only' });
  const w = dom.window;
  w.eval(src);
  const calls = [];
  const S = Object.assign({ guildId: '0-1', roomId: '!r:x', view: 'room', messages: [], moreHistory: true }, state);
  const ctx = {
    byId: (id) => w.document.getElementById(id),
    invoke: (cmd, args) => { calls.push([cmd, args]); const f = fixtures[cmd]; return f instanceof Error ? Promise.reject(f) : Promise.resolve(typeof f === 'function' ? f(args) : f); },
    render: anchor => { calls.push(['render']); onRender(anchor); },
    actor: () => S.actor ?? "@pilot:x", S, Chat: {},
  };
  return { w, sc: w.ChatScroll(ctx), calls, S };
}
const typingCalls = (calls) => calls.filter((c) => c[0] === 'matrix_typing').map((c) => c[1].roomId + ':' + c[1].typing);

// 1. Typing is announced once per 8 s, not per keystroke; a slash command is not a message.
{
  const { sc, calls } = boot();
  sc.noteTyping('h'); sc.noteTyping('he'); sc.noteTyping('hel');
  assert.equal(JSON.stringify(typingCalls(calls)), JSON.stringify(['!r:x:true']));
  sc.noteTyping('/help');
  assert.equal(JSON.stringify(typingCalls(calls)), JSON.stringify(['!r:x:true', '!r:x:false']), 'a command retracts the notice');
  sc.noteTyping('');
  assert.equal(typingCalls(calls).length, 2, 'nothing to retract twice');
}

// 2. Retraction goes to the room that was TOLD, not the one you moved to.
{
  const { sc, calls, S } = boot();
  sc.noteTyping('moving');
  S.roomId = '!other:x';
  S.guildId = '0-2';
  S.actor = '@other:x';
  sc.noteTyping('new draft');
  S.actor = '@third:x';
  sc.noteTyping('another speaker');
  sc.stopTyping();
  const notices = calls.filter(([cmd]) => cmd === 'matrix_typing').map(([, n]) => [n.guildId,n.roomId,n.expectedActor,n.typing]);
  assert.deepEqual(notices, [
    ['0-1','!r:x','@pilot:x',true], ['0-1','!r:x','@pilot:x',false],
    ['0-2','!other:x','@other:x',true], ['0-2','!other:x','@other:x',false],
    ['0-2','!other:x','@third:x',true], ['0-2','!other:x','@third:x',false],
  ]);
}

// 3. History: one page, prepended, then the beginning; a failed page stops asking.
{
  const { sc, S, calls } = boot({ messages: [{ body: 'now' }] }, { matrix_backfill: { actor:'@pilot:x', room_id:'!r:x', messages: [{ body: 'then' }], more: false } });
  await sc.loadHistory();
  assert.equal(JSON.stringify(calls.find((c) => c[0] === 'matrix_backfill')[1]), JSON.stringify({ guildId: '0-1', roomId: '!r:x', limit: 40, expectedActor:'@pilot:x', beforeEvent:null, cursor:null }));
  assert.equal(JSON.stringify(S.messages.map((m) => m.body)), JSON.stringify(['then', 'now']));
  assert.equal(S.moreHistory, false); assert.equal(S.loadingHistory, false);
  assert.equal(sc.following(), false, 'reading history is not following');
  sc.maybeLoadHistory();
  assert.equal(calls.filter((c) => c[0] === 'matrix_backfill').length, 1, 'the beginning is not asked for again');
}
{
  let attempts = 0;
  const { sc, S } = boot({messages:[{event_id:'$seen'}]}, { matrix_backfill: () => {
    if (++attempts === 1) return Promise.reject(Error('502'));
    return {actor:'@pilot:x',room_id:'!r:x',messages:[{event_id:'$earlier'},{event_id:'$seen'}],more:false};
  } });
  await sc.loadHistory();
  assert.equal(S.moreHistory,true);
  assert.equal(S.historyError,true);
  sc.maybeLoadHistory();
  assert.equal(attempts,1,'scroll does not keep retrying');
  await sc.loadHistory();
  assert.deepEqual(Array.from(S.messages,m=>m.event_id),['$earlier','$seen']);
  assert.equal(S.moreHistory,false);
  assert.equal(S.historyError,false);
}
{
  let release;
  const { sc, S } = boot({ messages: [{ body: 'a' }] }, { matrix_backfill: () => new Promise((r) => { release = r; }) });
  sc.loadHistory(); S.roomId = '!other:x';
  release({ messages: [{ body: 'stale' }], more: true });
  await tick(5);
  assert.equal(S.messages.length, 1, 'a page for a room you left is dropped');
}

// The smaller loading marker shifts the first row, but a reader may also scroll
// intentionally before the response arrives. Only undo the marker's shift.
for (const moves of [false, true]) {
  let top = 65, resolvePage;
  const anchors = [];
  const { w, sc } = boot({}, {
    matrix_backfill: () => new Promise(resolve => { resolvePage = resolve; }),
  }, anchor => { anchors.push(anchor); top = 41; });
  const log = w.document.getElementById('chat-timeline');
  const row = log.appendChild(w.document.createElement('div'));
  row.dataset.event = '$first';
  row.getBoundingClientRect = () => ({ top, bottom: top + 80 });
  const pending = sc.loadHistory();
  if (moves) top = -15;
  resolvePage({actor:'@pilot:x', room_id:'!r:x', messages:[], more:false});
  await pending;
  assert.deepEqual(anchors.map(anchor => anchor.offset), [65, moves ? -15 : 65]);
}

// A long run of overlapping pages yields control to the reader.
{
  let calls=0;
  const {sc,S}=boot({messages:[{event_id:'$here'}]}, {matrix_backfill: args=>{
    assert.equal(args.cursor,calls?String(calls):null);
    calls++;
    return {actor:'@pilot:x',room_id:'!r:x',more:calls<5,next:String(calls),
      messages:[{event_id:calls===5?'$older':'$here'}]};
  }});
  await sc.loadHistory();
  assert.equal(calls,4);assert.equal(S.moreHistory,true);
  await sc.loadHistory();
  assert.deepEqual(Array.from(S.messages,m=>m.event_id),['$older','$here']);
}

// A reader at the beginning cannot exhaust the other window.
{
  const requests = [];
  const openWindow = () => boot({messages:[{event_id:'$here'}]}, {matrix_backfill: args => {
    requests.push([args.beforeEvent, args.cursor]);
    return {actor:'@pilot:x',room_id:'!r:x',messages:[],more:!args.cursor,next:args.cursor?null:'page/+'};
  }});
  const first = openWindow(), second = openWindow();
  await first.sc.loadHistory();
  await first.sc.loadHistory();
  assert.equal(second.S.moreHistory,true);
  await second.sc.loadHistory();
  assert.deepEqual(requests,[['$here',null],[null,'page/+'],['$here',null],[null,'page/+']]);
  assert.equal(second.S.moreHistory,false);
  assert.equal(first.S.moreHistory,false);
}

{
  const {sc,S} = boot({messages:[{event_id:'$here'}]}, {matrix_backfill:{
    actor:'@elsewhere:x',room_id:'!r:x',messages:[{event_id:'$wrong'}],more:false
  }});
  await sc.loadHistory();
  assert.equal(S.historyError,true);
  assert.equal(S.moreHistory,true);
  assert.deepEqual(Array.from(S.messages,m=>m.event_id),['$here']);
}

// 4. Following: jsdom measures 0, which reads as "at the bottom"; opening a room says yes.
{
  const { sc } = boot();
  assert.equal(sc.atBottom(), true);
  sc.following(false); assert.equal(sc.following(), false);
  sc.noteScrollPosition(); assert.equal(sc.following(), true);
  sc.following(true); assert.equal(sc.following(), true);
}

console.log('chat-scroll: all checks passed');
