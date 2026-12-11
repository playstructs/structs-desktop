import {JSDOM} from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const dom=new JSDOM('<main></main>',{url:'https://console.test/#comms',runScripts:'outside-only'});
const {window:w}=dom,d=w.document;
const node=(tag,text,cls)=>{const e=d.createElement(tag);if(text!=null)e.textContent=text;if(cls)e.className=cls;return e;};
const button=(text,fn)=>{const el=node('button',text);el.type='button';el.onclick=fn;return el;};
for(const name of ['services','composer','comms','message','thread','room-threads'])
  w.eval(fs.readFileSync('frontend/console/'+name+'.js','utf8'));
const host=d.querySelector('main'),tick=()=>new Promise(r=>setTimeout(r,0));
const net={guild_id:'g',user_id:'@scout:r',logged_in:true},room={room_id:'!relay:r',name:'Relay',joined:true};
const root={event_id:'$root',body:'Guild relay power',sender:'@pilot:r',sender_name:'Pilot',ts:100};
const reply={...root,body:'Which station?',event_id:'$reply',thread_root:'$root',ts:200};
const other={...root,event_id:'$other',body:'Fleet route'};
const record=message=>({event_id:message.event_id,message,count:2,latest_ts:300,latest:{event_id:message.event_id+'-last',sender_name:'Scout',body:'En route'}});
let older,update,send,fail=false;
const services={commsStatus:async()=>({networks:[net]}),commsRooms:async()=>({rooms:[room]}),
  commsTimeline:async()=>({room,messages:[root,reply]}),commsThread:async()=>({messages:[reply]}),
  commsRoomThreads:async(n,r,mine,from)=>{
    assert.equal(n.user_id,net.user_id);assert.equal(r,room.room_id);
    if(from)return new Promise(resolve=>older=resolve);
    if(fail)throw Error('Offline');
    return {threads:mine?[record(other)]:[record(root)],next_batch:mine?null:'next'};
  },
  commsSend:async plan=>{send=plan;return {event_id:'$sent'};},
  watchComms:async cb=>{update=cb;return ()=>{};}
};
await w.ConsoleComms({host,services,node,button,current:()=>true});
const find=(label,scope=host)=>[...scope.querySelectorAll('button')].find(b=>b.textContent===label);
const roomInput=host.querySelector('.conversation-channel textarea');
roomInput.value='Unfinished room message';roomInput.dispatchEvent(new w.Event('input'));
find('Reply in thread').click();await tick();
const pane=host.querySelector('.thread-pane');
assert.match(pane.querySelector('.comms-reply-preview').textContent,/Which station/);
let writer=pane.querySelector('textarea'); writer.value='Station four';writer.dispatchEvent(new w.Event('input'));pane.querySelector('.comms-entry-bar button').click();await tick();
assert.equal(send.threadRoot,root.event_id);assert.equal(send.reply.event_id,reply.event_id);assert.equal(roomInput.value,'Unfinished room message');
find('Close thread',pane).click();
assert.equal(d.activeElement.textContent,'Reply in thread');
const command=host.querySelector('[data-workspace-commands]').workspaceCommands().items.find(c=>c.label==='Browse room threads');
command.run()();await tick();
const panel=host.querySelector('.room-threads'),filter=panel.querySelector('select');
assert.match(panel.textContent,/Guild relay power/);
find('Older threads',panel).click();filter.value='participated';filter.onchange();await tick();
older({threads:[record(root)],next_batch:null});await tick();
assert.doesNotMatch(panel.textContent,/Guild relay power/);assert.match(panel.textContent,/Fleet route/);
update('matrix::edited',{guild_id:'g',room_id:room.room_id,event_id:other.event_id,body:'Fleet return'});
const item=panel.querySelector('.room-thread-list button');assert.match(item.textContent,/Fleet return/);
assert.match(item.textContent,/Scout · En route/);
update('matrix::redacted',{guild_id:'g',room_id:room.room_id,event_id:other.event_id+'-last'});
assert.doesNotMatch(item.textContent,/En route/);
item.click();await tick();assert.match(pane.querySelector('.thread-root').textContent,/Fleet return/);
find('Close thread',pane).click();assert.equal(d.activeElement,item);
update('matrix::redacted',{guild_id:'g',room_id:room.room_id,event_id:other.event_id});
assert.match(item.textContent,/Message removed/);assert.doesNotMatch(item.textContent,/Fleet return/);
fail=true;filter.value='all';filter.onchange();await tick();assert.match(panel.textContent,/Offline/);
fail=false;find('Refresh',panel).click();await tick();find('Older threads',panel).click();older({threads:[record(root),record(other)],next_batch:null});await tick();assert.equal(panel.querySelectorAll('li').length,2);
find('Conversation').click();assert.equal(roomInput.value,'Unfinished room message');
host.consoleCleanup();
w.__TAURI__={core:{invoke:async(name,plan)=>{assert.equal(name,'matrix_room_threads');assert.equal(plan.expectedActor,net.user_id);return {room_id:room.room_id,actor:'@different:r',participated:true,threads:[]};}}};
await assert.rejects(w.ConsoleServices.commsRoomThreads(net,room.room_id,true,null),/did not match/);
dom.window.close();
console.log('Room threads: directory, actor check, pagination, filter races, edits, redactions, thread-directed reply and independent room draft passed.');
