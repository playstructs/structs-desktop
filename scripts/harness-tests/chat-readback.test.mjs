import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {JSDOM} from 'jsdom';

const harness = new URL('../../frontend/_harness_chat.html',import.meta.url);
const dom = await JSDOM.fromFile(fileURLToPath(harness),{runScripts:'dangerously',resources:'usable',pretendToBeVisual:true});
const check=(description,result)=>assert.ok(result,description);
// A quiet reader keeps their place even when the live tail outgrows the retained window.
{
  const { window:w } = dom, d=w.document, room='!snc:matrix.beta.playstructs.com';
  const event=id=>({event_id:'$'+id,ts:id,kind:'text',body:String(id),sender:'@scout:g'});
  for (let i=0;i<100&&(!w.Chat || w.Chat._state.loading);i++) await new Promise(r=>setTimeout(r,50));
  let observed;
  w.StructsViewedRoom=(guild,room,scroll,recent,onRead)=>{observed=scroll?{guild,room,onRead}:null;};
  await w.Chat.openRoom(room);
  const previousView=observed;
  const state=w.Chat._state, log=d.getElementById('chat-timeline');
  Object.defineProperties(log,{scrollHeight:{value:3000},clientHeight:{value:300}});
  log.scrollTop=400;
  state.messages=Array.from({length:500},(_,i)=>event(i+1));
  const writer=d.getElementById('chat-input');
  writer.value='Keep this draft';writer.dispatchEvent(new w.Event('input'));
  const push=id=>w.Chat.onTimeline({guild_id:state.guildId,room_id:room,messages:[event(id)]});
  push(500);
  check('a replay alone does not pause a full log',!state.historyPaused&&state.messages.length===500);
  check('a replay preserves the mounted timeline',d.getElementById('chat-timeline')===log);
  push(501);push(501);push(500);
  const updates=[{...event(510),kind:'event'},{...event(511),self:true},{...event(512),local:true}];
  w.Chat.onTimeline({guild_id:state.guildId,room_id:room,messages:updates});
  const label=()=>d.getElementById('chat-jump-latest').textContent;
  check('only distinct new conversation posts count',label()==='1 new message · Jump to latest');
  check('an earlier transcript no longer suppresses room alerts',!observed);
  const readCount=()=>w.__HARNESS_CALLS__.filter(c=>c.cmd==='matrix_mark_read').length;
  const previousCount=readCount();previousView.onRead();
  check('even a delayed visibility callback cannot mark the paused transcript read',readCount()===previousCount);
  d.getElementById('chat-jump-latest').focus();
  w.Chat.render();
  check('reading position controls keep keyboard focus through room updates',d.activeElement.id==='chat-jump-latest');
  check('repainting history cannot register it as the live end',!observed);
  check('a full scrollback keeps the oldest line and offers the live end',
    state.messages[0].event_id==='$1' && !d.getElementById('chat-jump-latest').hidden);
  let respond;
  const original=w.__TAURI__.core.invoke;
  w.__TAURI__.core.invoke=(cmd,args)=>cmd==='matrix_timeline'?new Promise((resolve,reject)=>{respond={resolve,reject};}):original(cmd,args);
  const read=w.Chat.jumpLatest();respond.reject(Error('unavailable'));await read;
  check('a failed catch-up preserves the history and offers retry',
    state.messages[0].event_id==='$1' && d.getElementById('chat-jump-latest').textContent==='1 new message · Retry latest messages');
  const retry=w.Chat.jumpLatest();push(502);
  check('an in-flight catch-up remains focusable and counts overlapping arrivals',d.activeElement.id==='chat-jump-latest'&&label()==='2 new messages · Reading latest…');
  w.Chat.onRedacted({guild_id:state.guildId,room_id:room,event_id:'$501'});
  respond.resolve({room:{room_id:room},messages:[event(500),event(501)]});await retry;
  check('redaction received during catch-up survives the overlapping page',
    state.messages.find(m=>m.event_id==='$501')?.redacted === true);
  push(500);push(501);
  check('overlapping deliveries retain order and redactions',
    state.messages.map(m=>m.event_id).join()==='$500,$501,$502'&&state.messages[1].redacted===true);
  check('live reading resumes for the returned timeline',observed?.room===room&&state.unseenEvents.size===0);
  check('catch-up includes messages arriving during the read and returns focus to the draft',
    state.messages.map(m=>m.event_id).join()==='$500,$501,$502' && d.activeElement===writer && writer.value==='Keep this draft');
  w.__TAURI__.core.invoke = original;

  // Model the first visible row just above the top of the reader. WebKit covers real layout.
  const anchor = '$501', other = '!infra:matrix.beta.playstructs.com';
  const visible = d.getElementById('chat-timeline');
  Object.defineProperties(visible,{scrollHeight:{value:1200},clientHeight:{value:200}});
  visible.scrollTop = 200;
  visible.querySelector('[data-event="$501"]').getBoundingClientRect = () => ({top:-7,bottom:30});
  await w.Chat.openRoom(other);
  w.__HARNESS_TIMELINE__ = {messages:[event(900)]};
  let context, request;
  w.__TAURI__.core.invoke = (cmd,args) => {
    if (cmd !== 'matrix_message_context') return original(cmd,args);
    request = args;
    return new Promise(resolve => { context = resolve; });
  };
  const reopen = w.Chat.openRoom(room);
  await new Promise(r=>setTimeout(r,0));
  assert.equal(request.eventId,anchor);
  check('a pending restoration does not mark recent arrivals as read', !observed);
  const actor = request.expectedActor;
  context({actor,room_id:room,event_id:anchor,messages:[event(500),event(501)],later:'after'});
  await reopen;
  check('a historical return stays outside the live read marker', state.historyPaused && !observed);
  const next = w.Chat.loadNewer();
  context({actor:'@other:test',room_id:room,event_id:anchor,direction:'later',cursor:'after',messages:[event(600)]});
  await next;
  check('a mismatched page offers retry without changing the room', d.getElementById('chat-load-newer').textContent === 'Retry newer messages' && state.messages.length === 2);
  const retryPage = w.Chat.loadNewer();
  w.Chat.onRedacted({guild_id:state.guildId,room_id:room,event_id:'$502'});
  context({actor,room_id:room,event_id:anchor,direction:'later',cursor:'after',next:'continue',messages:[event(501),event(502)]});
  await retryPage;
  check('a forward page merges overlaps and concurrent removals', state.messages.length === 3 && state.messages.at(-1).redacted);
  const stale = w.Chat.loadNewer();
  w.Chat.onStatus({networks:state.networks.map(n=>n.guild_id===state.guildId?{...n,user_id:'@relief:test'}:n)});
  context({actor,room_id:room,event_id:anchor,direction:'later',cursor:'continue',messages:[event(503)]});
  await stale;
  check('a late page cannot restore the departing account’s room', !state.roomId && !state.messages.length && !d.getElementById('chat-timeline'));
}

dom.window.close();
console.log('Standalone Comms retained scrollback, retried catch-up, and returned focus to the saved draft.');
