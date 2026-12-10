import {JSDOM} from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const dom=new JSDOM('<main></main>',{runScripts:'outside-only',url:'https://console.test/#comms'}),w=dom.window,d=w.document;const node=(t,text,c)=>{const n=d.createElement(t);if(text!=null)n.textContent=text;if(c)n.className=c;return n;};const button=(text,fn)=>{const n=node('button',text);n.onclick=fn;return n;};for(const f of ['message','reactions','comms'])w.eval(fs.readFileSync('frontend/console/'+f+'.js','utf8'));w.ConsoleComposer=({host})=>{host.append(node('textarea'));return {reply:()=>{}};};let event;
await w.ConsoleComms({host:d.querySelector('main'),node,button,current:()=>true,services:{watchComms:async cb=>{event=cb;return()=>{};},commsStatus:async()=>({networks:[{guild_id:'g',user_id:'me',logged_in:true}]}),commsRooms:async()=>({rooms:[{room_id:'r',name:'Room',joined:true}]}),commsTimeline:async()=>({messages:[{event_id:'m',sender:'Vesk',body:'First',ts:1}]})}});
const input=d.querySelector('textarea');input.value='Unfinished reply';input.focus();const row=d.querySelector('[data-event-id=m]');event('matrix::timeline',{guild_id:'g',room_id:'r',messages:[{event_id:'m',body:'Duplicate',ts:1},{event_id:'n',body:'New message',ts:2}]});assert.equal(d.querySelector('textarea'),input);assert.equal(d.activeElement,input);assert.equal(input.value,'Unfinished reply');assert.equal(d.querySelector('[data-event-id=m]'),row);assert.equal(d.querySelectorAll('.conversation [data-event-id]').length,2);event('matrix::reactions',{guild_id:'g',room_id:'r',event_id:'m',reactions:[{key:'Ready',count:2,mine:false,who:['A','B']}]});assert.match(row.textContent,/Ready 2/);event('matrix::rooms',{guild_id:'g',rooms:[{room_id:'r',name:'Updated room',joined:true,unread:4}]});assert.match(d.querySelector('.channel-list').textContent,/Updated room4/);assert.equal(d.querySelector('textarea'),input);event('matrix::rooms',{guild_id:'g',rooms:[]});assert.match(d.querySelector('.conversation').textContent,/no longer joined/);assert.equal(d.querySelector('textarea'),null);
event('matrix::state',{identities:{g:{user_id:'other',capabilities:{read:true,send:true}}}});assert.match(d.querySelector('.conversation').textContent,/connection unavailable/);
w.eval(fs.readFileSync('frontend/console/composer.js','utf8'));
let roomReads=0,timelineReads=0;
const room={room_id:'r',name:'Defence',joined:true};
const services={
  watchComms:async cb=>{event=cb;return()=>{};},
  commsStatus:async()=>({networks:[{guild_id:'g',user_id:'me',logged_in:true,state:'stalled',reason:'Sync timeout'}]}),
  commsRooms:async()=>{roomReads++;return {rooms:[room]};},
  commsTimeline:async()=>{timelineReads++;return {messages:[]};}
};
await w.ConsoleComms({host:d.querySelector('main'),node,button,current:()=>true,services});
const draft=d.querySelector('textarea'),notice=d.querySelector('.comms-sync-notice');
draft.value='Hold until the station is powered';draft.dispatchEvent(new w.Event('input'));draft.focus();
assert.match(notice.textContent,/Sync timeout/);
event('matrix::sync_health',{guild_id:'g',ok:true});
assert.equal(notice.textContent,'');
event('matrix::sync_health',{guild_id:'g',ok:false,reason:'Homeserver unavailable'});
assert.match(notice.textContent,/Homeserver unavailable/);
assert.equal(d.activeElement,draft);assert.equal(draft.disabled,false);
const phase=(seq,read,user='me')=>event('matrix::state',{seq,identities:{g:{user_id:user,capabilities:{read,send:read}}}});
phase(15,false);assert.equal(d.querySelector('textarea'),null);assert.equal(d.querySelector('.channel-list button'),null);
phase(14,true);phase(16,true,'other');
assert.equal(roomReads,1);
event('matrix::rooms',{guild_id:'g',rooms:[room]});assert.equal(d.querySelector('.channel-list button'),null);
phase(17,true);
await new Promise(resolve=>setTimeout(resolve,0));
assert.equal(roomReads,2);assert.equal(timelineReads,2);
assert.equal(d.querySelector('textarea').value,'Hold until the station is powered');
assert.equal(w.location.hash,'#comms/g/r');
console.log('Live Comms: incremental insertion, deduplication, draft/focus preservation, reaction updates, room labels and membership loss passed.');dom.window.close();
