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
// A map launched inside an older thread returns to that reply before loading newer pages.
for(const name of ['composer','message','thread','map-action','object-summary'])w.eval(fs.readFileSync('frontend/console/'+name+'.js','utf8'));
w.ConsoleMessageTools=()=>{};
const ping={kind:'raid_warning',subject:{kind:'planet',id:'2-17'},note:'Protect the power station.'};
const linked={event_id:'$raid/a',sender:actor,body:'Raid warning',thread_root:'$defence',ping};
const root={event_id:'$defence',sender:actor,body:'Defend the power station',ping};
services.commsContext=async(g,r,e)=>({room_id:r,event_id:e,actor,messages:[e===linked.event_id?linked:root]});
let threadReads=0,failThreadRead=true;
services.commsThread=async(g,r,e,c,a)=>{
  assert.deepEqual([g,r,e,c,a],['0-1',roomId,root.event_id,null,actor]);threadReads++;
  if(failThreadRead)throw Error('Thread history unavailable.');
  return {messages:[{event_id:'$latest',sender:actor,body:'Back on station',thread_root:e}]};
};
let openedMap;services.openMap=async(...args)=>{openedMap=args;};w.__BOARD_WEB__=false;
const threaded=warning.replace('/warning/','/thread-warning/');w.location.hash=threaded;await tick();
const pane=d.querySelector('.thread-pane');
assert.equal(pane.hidden,false);assert.equal(d.activeElement,pane.querySelector('.linked-message'));
assert.match(d.activeElement.textContent,/Protect the power station/);assert.equal(threadReads,0);
await [...pane.querySelectorAll('.linked-message button')].find(b=>b.textContent==='Open planet map').onclick();
assert.deepEqual(openedMap,['2-17',undefined,threaded.slice(1)]);
const editor=pane.querySelector('textarea');editor.value='Holding position';editor.dispatchEvent(new w.Event('input'));
const latest=[...pane.querySelectorAll('button')].find(b=>b.textContent==='Read latest replies');
latest.focus();latest.click();await tick();assert.match(pane.textContent,/Thread history unavailable/);
assert.ok(pane.querySelector('.linked-message'));assert.equal(editor.value,'Holding position');
failThreadRead=false;latest.click();await tick();
assert.equal(d.activeElement,pane.querySelector('.comms-messages'));assert.equal(threadReads,2);assert.match(pane.textContent,/Back on station/);assert.equal(editor.value,'Holding position');
[...pane.querySelectorAll('button')].find(b=>b.textContent==='View in room').click();assert.equal(d.activeElement.dataset.eventId,linked.event_id);
assert.equal(w.location.hash,warning);
w.location.hash=threaded.replace('%24raid%2Fa','%24defence');await tick();
assert.ok(d.querySelector('.thread-root details').open);assert.equal(d.activeElement,d.querySelector('.thread-root'));
const rallyThread=w.ConsoleMessageLink('0-1',roomId,root.event_id)+'/thread';
w.location.hash=rallyThread;await tick();
assert.equal(w.location.hash,rallyThread);
assert.equal(d.querySelector('.thread-pane').hidden,false);
assert.match(d.querySelector('.thread-pane').textContent,/Back on station/);
const closeRally=[...d.querySelectorAll('.thread-pane button')].find(b=>b.textContent==='Close thread');
closeRally.click();
assert.equal(w.location.hash,w.ConsoleMessageLink('0-1',roomId,root.event_id));
assert.equal(d.activeElement.dataset.eventId,root.event_id);
await w.ConsoleComms({host:d.querySelector('main'),services,node,button,current:()=>true});
assert.ok(d.querySelector('.thread-pane').hidden);
assert.equal(d.activeElement.dataset.eventId,root.event_id);
w.location.hash=warning;await tick();assert.ok(d.querySelector('.thread-pane').hidden);
await [...d.querySelectorAll('.linked-message button')].find(b=>b.textContent==='Open planet map').onclick();
assert.deepEqual(openedMap,['2-17',undefined,warning.slice(1)]);w.__BOARD_WEB__=true;
services.commsContext=async(g,r,e)=>({room_id:r,event_id:e,actor,messages:[{event_id:e,body:'Original power request'}]});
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
services.commsRooms=async()=>({rooms:[
  {room_id:'!alpha:test',name:'Defence',canonical_alias:'#north:test',joined:true},
  {room_id:'!beta:test',name:'Defence',joined:true}
]});
await mount();
const directory=d.querySelector('.channel-list');
assert.deepEqual([...directory.querySelectorAll('.channel-identity small')].map(el=>el.textContent),['#north:test','!beta:test']);
const filter=d.querySelector('[aria-label="Find channel"]');
filter.value='#NORTH';filter.dispatchEvent(new w.Event('input'));
assert.equal(directory.querySelectorAll('button').length,1);
const north=directory.querySelector('button');
assert.match(north.getAttribute('aria-label'),/Defence, #north:test/);
north.click();await tick();
assert.equal(w.location.hash,'#comms/0-1/!alpha%3Atest');
const heading=d.querySelector('.conversation-title'),compact=d.querySelector('.compact-room-name');
assert.equal(heading.textContent,'Defence · #north:test');assert.equal(compact.textContent,heading.textContent);
const input=d.querySelector('.conversation textarea');input.value='Defend the station';
notify('matrix::rooms',{guild_id:'0-1',rooms:[{room_id:'!alpha:test',name:'North Defence',canonical_alias:'#north:test',joined:true}]});
assert.equal(heading.textContent,'North Defence');assert.equal(compact.textContent,heading.textContent);
assert.equal(d.querySelector('.conversation textarea'),input);assert.equal(input.value,'Defend the station');
console.log('Comms navigation passed, including search return, updated and missing matches, browser history and account isolation.');dom.window.close();
