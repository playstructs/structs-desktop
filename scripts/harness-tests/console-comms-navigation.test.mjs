import {JSDOM} from 'jsdom';import fs from 'node:fs';import assert from 'node:assert/strict';
const dom=new JSDOM('<main></main>',{runScripts:'outside-only',url:'https://console.test/#comms/0-1/!second%3Atest'}),w=dom.window,d=w.document;for(const name of ['map-action','comms','conversation-search'])w.eval(fs.readFileSync('frontend/console/'+name+'.js','utf8'));w.__BOARD_WEB__=true;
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
// Stay at the linked rally until the player returns to the buffered conversation.
let notify, finishLookup;
services.watchComms=async callback=>{notify=callback;return ()=>{};};
services.commsContext=async()=>({room_id:roomId,event_id:eventId,messages:[{event_id:eventId,body:'Archived rally'}]});
w.ConsoleComposer=({host})=>{host.append(node('textarea'));return {};};
await mount();
const draft=d.querySelector('textarea');
draft.value='Hold the station';
const timelineReads=calls.length;
notify('matrix::timeline',{guild_id:'0-1',room_id:roomId,messages:[{event_id:'$new',body:'On my way'}]});
assert.equal(d.activeElement.dataset.eventId,eventId);
assert.equal(d.querySelector('.comms-updates').hidden,true);
const conversationButton=[...d.querySelectorAll('.conversation button')].find(b=>b.textContent==='Conversation · 1 new');
notify('matrix::timeline',{guild_id:'0-1',room_id:roomId,messages:[{event_id:'$new',body:'On my way'}]});
assert.equal(conversationButton.textContent,'Conversation · 1 new');
conversationButton.click();await tick();
assert.equal(conversationButton.textContent,'Conversation');
assert.equal(calls.length,timelineReads);
assert.equal(d.querySelector('textarea'),draft);assert.equal(draft.value,'Hold the station');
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
// Leave a two-page, account-wide search to inspect the other room, then return.
let actor='@secondary:test',edited=false;
services.commsStatus=async()=>({selected:'0-1',networks:[{guild_id:'0-1',logged_in:true,user_id:actor}]});
const searches=[];
services.commsSearch=async(g,r,query,cursor,expected)=>{
  searches.push([g,r,query,cursor,expected]);
  return {actor,query,next_batch:cursor?null:'page-2',hits:[{
    room_id:cursor?'!second:test':'!first:test',
    message:{event_id:cursor?'$two':'$one',body:edited?'Updated power level':'Planet power'}
  }]};
};
services.commsContext=async(g,r,e)=>({room_id:r,event_id:e,actor,messages:[{event_id:e,body:'Original power request'}]});
const warning='#'+w.StructsRaidWarningRoute('0-1','!second:test','$raid/a',actor);
w.location.hash=warning;await tick();assert.equal(w.location.hash,warning);assert.equal(d.activeElement.dataset.eventId,'$raid/a');
actor='@different:test';await w.ConsoleComms({host:d.querySelector('main'),services,node,button,current:()=>true});
assert.match(d.body.textContent,/reading account for this raid warning has changed/);actor='@secondary:test';
const named=t=>[...d.querySelectorAll('button')].find(b=>b.textContent===t);
w.location.hash='#comms/0-1/!first%3Atest';await tick();named('Search messages').click();
d.querySelector('.conversation-search input').value='power';
const select=d.querySelector('.conversation-search select');select.value='account';select.dispatchEvent(new w.Event('change'));
await tick();named('Load more results').click();await tick();
const result=()=>d.querySelector('[data-search-result="$two"]');
result().click();await tick();
assert.equal(d.activeElement.dataset.eventId,'$two');
assert.doesNotMatch(JSON.stringify(w.history.state),/power|secondary/);
edited=true;named('Back to search results').click();await tick();await tick();
assert.equal(d.querySelector('.conversation-search input').value,'power');
assert.equal(d.querySelector('.conversation-search select').value,'account');
assert.equal(d.activeElement,result());
assert.equal(d.querySelectorAll('[data-search-result]').length,2);
assert.match(result().parentElement.textContent,/Updated power level/);
assert.deepEqual(searches.slice(-2),[['0-1',null,'power',null,actor],['0-1',null,'power','page-2',actor]]);
// A result room can disappear while the player reviews the list. Its return path still works.
const allRooms=services.commsRooms;
services.commsRooms=async()=>({rooms:(await allRooms()).rooms.filter(r=>r.room_id==='!first:test')});
w.history.forward();await tick();await tick();assert.match(d.querySelector('.conversation').textContent,/unavailable/);
named('Back to search results').click();await tick();await tick();
assert.equal(result(),null);
assert.match(d.querySelector('.conversation-search [role=status]').textContent,/original match is no longer/);
services.commsRooms=allRooms;
// The browser's Forward and Back buttons also work. A different identity cannot replay the search.
w.history.forward();await tick();await tick();assert.equal(d.activeElement.dataset.eventId,'$two');
const beforeSwitch=searches.length;
actor='@different:test';w.history.back();await tick();await tick();
assert.equal(d.querySelector('.conversation-search'),null);assert.equal(searches.length,beforeSwitch);
console.log('Comms navigation passed, including search return, updated and missing matches, browser history and account isolation.');dom.window.close();
