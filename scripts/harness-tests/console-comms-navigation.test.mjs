import {JSDOM} from 'jsdom';import fs from 'node:fs';import assert from 'node:assert/strict';
const dom=new JSDOM('<main></main>',{runScripts:'outside-only',url:'https://console.test/#comms/0-1/!second%3Atest'}),w=dom.window,d=w.document;for(const name of ['map-action','comms'])w.eval(fs.readFileSync('frontend/console/'+name+'.js','utf8'));w.__BOARD_WEB__=true;
const node=(tag,text,c)=>{const n=d.createElement(tag);if(c)n.className=c;if(text!=null)n.textContent=text;return n;},button=(text,fn)=>{const n=node('button',text);n.onclick=fn;return n;},tick=()=>new Promise(r=>setTimeout(r,10)),calls=[];
w.ConsoleMessage=({message})=>{const row=node('li',message.body);row.dataset.eventId=message.event_id||'';row.messageState=message;return row;};
const services={commsStatus:async()=>({selected:'0-2',networks:[{guild_id:'0-1',logged_in:true},{guild_id:'0-2',logged_in:true}]}),commsRooms:async()=>({rooms:[{room_id:'!first:test',name:'First',joined:true},{room_id:'!second:test',name:'Second',canonical_alias:'#planet-2-17:test',joined:true}]}),commsTimeline:async(guild,room)=>{calls.push([guild,room]);return {messages:[{body:room}]};}};
const mount=()=>w.ConsoleComms({host:d.querySelector('main'),services,node,button,current:()=>true});w.addEventListener('hashchange',mount);await mount();assert.deepEqual(calls.at(-1),['0-1','!second:test']);assert.equal(d.querySelector('.room-options a[href*=spectator]').hash,'#spectator/planet/2-17');[...d.querySelectorAll('.channel-list button')].find(b=>b.textContent==='First').click();await tick();assert.match(w.location.hash,/!first%3Atest$/);w.history.back();await tick();await tick();assert.deepEqual(calls.at(-1),['0-1','!second:test']);assert.match(d.querySelector('.conversation').textContent,/!second:test/);
d.querySelector('header button').click();await tick();assert.deepEqual(calls.at(-1),['0-1','!second:test']);const before=calls.length;w.location.hash='#comms/0-1/!missing%3Atest';await tick();assert.match(d.querySelector('.conversation').textContent,/unavailable/);assert.equal(calls.length,before);w.location.hash='#comms/0-9/!first%3Atest';await tick();assert.match(d.body.textContent,/account in this link is unavailable/);assert.equal(calls.length,before);w.location.hash='#comms/0-1/%XX';await tick();assert.equal(calls.length,before);assert.doesNotMatch(d.body.textContent,/Reading messages/);
const roomId='!second:test',eventId='$raid/a:b+9',route='#comms/0-1/'+encodeURIComponent(roomId)+'/event/'+encodeURIComponent(eventId);
services.commsContext=async(guild,room,event)=>{assert.deepEqual([guild,room,event],['0-1',roomId,eventId]);return {room_id:room,event_id:event,messages:[{event_id:event,body:'Archived rally'}]};};
w.location.hash=route;await tick();assert.equal(w.location.hash,route);assert.equal(d.activeElement.dataset.eventId,eventId);
assert.match(d.querySelector('.conversation-scroll').textContent,/Archived rally/);
[...d.querySelectorAll('.conversation button')].find(b=>b.textContent==='Conversation').click();
assert.doesNotMatch(w.location.hash,/event/);assert.doesNotMatch(d.querySelector('.conversation-scroll').textContent,/Archived rally/);
services.commsContext=async()=>({room_id:'!other:test',event_id:eventId,messages:[{event_id:eventId,body:'Wrong room'}]});
w.location.hash=route;await tick();assert.match(d.querySelector('.conversation').textContent,/Linked message unavailable/);assert.doesNotMatch(d.body.textContent,/Wrong room/);
// An incoming message must leave the reader at the rally until they choose Read updates.
let notify, finishLookup;
services.watchComms=async callback=>{notify=callback;return ()=>{};};
services.commsContext=async()=>({room_id:roomId,event_id:eventId,messages:[{event_id:eventId,body:'Archived rally'}]});
await mount();
notify('matrix::timeline',{guild_id:'0-1',room_id:roomId,messages:[{event_id:'$new',body:'On my way'}]});
assert.equal(d.activeElement.dataset.eventId,eventId);
services.commsTimeline=async()=>({messages:[{event_id:'$new',body:'On my way'}]});
d.querySelector('.comms-updates button').click();await tick();
assert.equal(w.location.hash,'#comms/0-1/'+encodeURIComponent(roomId));
assert.match(d.querySelector('.conversation-scroll').textContent,/On my way/);

// A delayed response from the old account must never capture focus in the new account.
services.commsContext=()=>new Promise(resolve=>{finishLookup=resolve;});
w.location.hash=route;await tick();
const account=d.querySelector('[aria-label="Comms network"]');
account.value='0-2';account.dispatchEvent(new w.Event('change'));await tick();
finishLookup({room_id:roomId,event_id:eventId,messages:[{event_id:eventId,body:'Stale rally'}]});
await tick();
assert.match(w.location.hash,/^#comms\/0-2\//);
assert.doesNotMatch(d.querySelector('.conversation').textContent,/Stale rally/);
assert.notEqual(d.activeElement.dataset.eventId,eventId);
console.log('Comms navigation: explicit network/room, Back, refresh continuity, missing-room/account isolation and invalid links passed.');dom.window.close();
