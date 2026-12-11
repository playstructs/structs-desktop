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
}

dom.window.close();
console.log('Standalone Comms retained scrollback, retried catch-up, and returned focus to the saved draft.');
