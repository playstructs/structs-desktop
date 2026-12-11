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
  await w.Chat.openRoom(room);
  const state=w.Chat._state, log=d.getElementById('chat-timeline');
  Object.defineProperties(log,{scrollHeight:{value:3000},clientHeight:{value:300}});
  log.scrollTop=400;
  state.messages=Array.from({length:500},(_,i)=>event(i+1));
  const writer=d.getElementById('chat-input');
  writer.value='Keep this draft';writer.dispatchEvent(new w.Event('input'));
  const push=id=>w.Chat.onTimeline({guild_id:state.guildId,room_id:room,messages:[event(id)]});
  push(501);
  check('a full scrollback keeps the oldest line and offers the live end',
    state.messages[0].event_id==='$1' && !d.getElementById('chat-jump-latest').hidden);
  let respond;
  const original=w.__TAURI__.core.invoke;
  w.__TAURI__.core.invoke=(cmd,args)=>cmd==='matrix_timeline'?new Promise((resolve,reject)=>{respond={resolve,reject};}):original(cmd,args);
  const read=w.Chat.jumpLatest();respond.reject(Error('unavailable'));await read;
  check('a failed catch-up preserves the history and offers retry',
    state.messages[0].event_id==='$1' && d.getElementById('chat-jump-latest').textContent==='Retry latest messages');
  const retry=w.Chat.jumpLatest();push(502);
  w.Chat.onRedacted({guild_id:state.guildId,room_id:room,event_id:'$501'});
  respond.resolve({room:{room_id:room},messages:[event(500),event(501)]});await retry;
  check('redaction received during catch-up survives the overlapping page',
    state.messages.find(m=>m.event_id==='$501')?.redacted === true);
  check('catch-up includes messages arriving during the read and returns focus to the draft',
    state.messages.map(m=>m.event_id).join()==='$500,$501,$502' && d.activeElement===writer && writer.value==='Keep this draft');
}

dom.window.close();
console.log('Standalone Comms retained scrollback, retried catch-up, and returned focus to the saved draft.');
