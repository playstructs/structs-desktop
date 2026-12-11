import {JSDOM} from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';

const dom=new JSDOM('<main></main>',{url:'https://console.test/#comms/g/r',runScripts:'outside-only'});
const w=dom.window,d=w.document,host=d.querySelector('main');
for(const name of ['comms','composer','message','conversation-history'])w.eval(fs.readFileSync('frontend/console/'+name+'.js','utf8'));
const node=(tag,text,cls)=>Object.assign(d.createElement(tag),{textContent:text??'',className:cls||''});
const button=(text,fn,cls)=>Object.assign(node('button',text,cls),{type:'button',onclick:fn});
const tick=()=>new Promise(r=>setTimeout(r,0));
const net={guild_id:'g',user_id:'@relay:fixture',logged_in:true};
const room={room_id:'r',name:'Defence',joined:true},other={room_id:'s',name:'Supply',joined:true};
let events;const reads=[],sent=[];
const services={commsStatus:async()=>({selected:'g',networks:[net]}),commsRooms:async()=>({rooms:[room,other]}),
  commsSend:async plan=>{sent.push(plan);return {event_id:"$sent"};},
  watchComms:async handler=>{events=handler;return ()=>{};},
  commsTimeline:(guild,id)=>new Promise((resolve,reject)=>reads.push({id,resolve,reject}))};
const emit=(kind,id,fields)=>events('matrix::'+kind,{guild_id:'g',room_id:id,...fields});
const control=(root,text)=>[...root.querySelectorAll('button')].find(b=>b.textContent===text);
const writer=()=>host.querySelector('.comms-composer textarea');
const open=w.ConsoleComms({host,node,button,services,current:()=>true});
await tick();assert.equal(reads[0].id,'r');
const draft=writer();assert.ok(draft);draft.focus();
draft.value='Cover the station';draft.dispatchEvent(new w.Event('input'));draft.setSelectionRange(2,6);
emit('timeline','r',{messages:[{event_id:'$arrive',sender:'Pilot',ts:50,body:'Inbound'}]});
assert.equal(host.querySelector('[data-event-id="$arrive"] .message-body').textContent,'Inbound');
reads[0].reject(Error('Index offline'));await open;
assert.equal(writer(),draft);assert.equal(d.activeElement,draft);
assert.equal(draft.selectionStart,2);assert.equal(draft.selectionEnd,6);
control(host,'Retry conversation').click();assert.equal(reads.length,2);
reads[1].resolve({room:other,messages:[{event_id:'$foreign',body:'Other room'}]});await tick();
assert.equal(host.querySelector('[data-event-id="$foreign"]'),null);assert.ok(control(host,'Retry conversation'));
control(host,'Retry conversation').click();
emit('edited','r',{event_id:'$arrive',body:'Arrived'});
reads[2].resolve({room,messages:[{event_id:'$old',ts:10,body:'First'},{event_id:'$arrive',ts:50,body:'Earlier text'}]});await tick();
assert.equal(writer(),draft);assert.equal(draft.value,'Cover the station');assert.equal(draft.selectionEnd,6);
assert.deepEqual([...host.querySelectorAll('.conversation-scroll [data-event-id]')].map(r=>r.dataset.eventId),['$old','$arrive']);
assert.equal(host.querySelector('[data-event-id="$arrive"] .message-body').textContent,'Arrived');
assert.equal(host.querySelector('.conversation-loading'),null);
control(host.querySelector('.channel-list'),'Supply').click();assert.equal(reads[3].id,'s');
assert.equal(writer().value,'');
writer().value='Relay confirmed';writer().dispatchEvent(new w.Event('input'));
host.querySelector('.comms-entry-bar button').click();await tick();
assert.deepEqual(sent.map(({guildId,roomId,userId,body})=>[guildId,roomId,userId,body]),[['g','s',net.user_id,'Relay confirmed']]);
emit('rooms','s',{rooms:[room,{...other,encrypted:true}]});await tick();
assert.equal(writer(),null);assert.match(host.textContent,/Sending is unavailable/);
reads[3].resolve({room:other,messages:[{event_id:'$stale',body:'Earlier access'}]});await tick();
assert.equal(host.querySelector('[data-event-id="$stale"]'),null);
host.consoleCleanup();w.close();console.log('Room drafts and their selection survive slow pages and retries. Live changes, room identity and membership remain scoped.');
