import {JSDOM} from 'jsdom';import fs from 'node:fs';import assert from 'node:assert/strict';
const dom=new JSDOM('<main></main>',{runScripts:'outside-only',url:'https://console.test/#comms'}),w=dom.window,d=w.document;for(const f of ['conversation-history','comms'])w.eval(fs.readFileSync('frontend/console/'+f+'.js','utf8'));
const node=(t,text,c)=>{const n=d.createElement(t);if(text!=null)n.textContent=text;if(c)n.className=c;return n;},button=(text,fn)=>{const n=node('button',text);n.onclick=fn;return n;},tick=()=>new Promise(r=>setTimeout(r,0));let calls=0,resolve,mode='pending',scrollShift=0;w.scrollBy=(x,y)=>scrollShift+=y;w.ConsoleMessage=({message:m})=>{const row=node('li',m.body);row.dataset.eventId=m.event_id;row.messageState=m;row.getBoundingClientRect=()=>({top:[...row.parentElement.children].indexOf(row)*100,bottom:([...row.parentElement.children].indexOf(row)+1)*100});return row;};w.ConsoleComposer=({host})=>{host.append(node('textarea'));return {};};
const actor='@pilot:x',requests=[];
const services={
  commsStatus:async()=>({networks:[{guild_id:'0-1',user_id:actor,logged_in:true}]}),
  commsRooms:async()=>({rooms:[{room_id:'!a',name:'A',joined:true},{room_id:'!b',name:'B',joined:true}]}),
  commsTimeline:async()=>({messages:[{event_id:'$new',ts:20,body:'Recent'}]}),
  commsPinned:async()=>({room_id:'!a',messages:[]}),
  commsHistory:async(guild,room,reader,before,cursor)=>{
    calls++;
    assert.equal(guild,'0-1');assert.equal(room,'!a');assert.equal(reader,actor);
    requests.push([before,cursor]);
    if(mode==='fail')throw Error('offline');
    return new Promise(r=>resolve=r);
  }
};
await w.ConsoleComms({host:d.querySelector('main'),services,node,button,current:()=>true});const click=text=>[...d.querySelectorAll('button')].find(b=>b.textContent===text).click(),draft=d.querySelector('textarea'),recent=d.querySelector('[data-event-id]');draft.value='Keep this draft';click('Load older messages');click('Load older messages');assert.equal(calls,1);
resolve({actor,room_id:'!a',messages:[{event_id:'$new',ts:20,body:'Duplicate'}],more:true,next:'overlap'});
await tick();assert.equal(calls,2);assert.equal(d.querySelector('textarea'),draft);
resolve({actor:'@pilot:x',room_id:'!a',messages:[{event_id:'$old',ts:10,body:'Older'},{event_id:'$new',ts:20,body:'Duplicate'}],more:true,next:'prior/+'});await tick();assert.equal(d.querySelectorAll('[data-event-id]').length,2);assert.equal(d.querySelectorAll('[data-event-id]')[1],recent);assert.equal(scrollShift,0);assert.equal(d.querySelector('.conversation-scroll').scrollTop,100);assert.equal(d.querySelector('textarea'),draft);assert.equal(draft.value,'Keep this draft');click('Pinned messages');await tick();assert.equal(d.querySelector('.conversation-history').hidden,true);click('Conversation');assert.equal(d.querySelectorAll('[data-event-id]').length,2);
mode='fail';click('Load older messages');await tick();assert.match(d.body.textContent,/offline/);assert.ok([...d.querySelectorAll('button')].find(b=>b.textContent==='Retry older messages'&&!b.disabled));mode='pending';click('Retry older messages');resolve({actor:'@pilot:x',room_id:'!a',messages:[],more:false});await tick();assert.ok(d.querySelector('.conversation-history button').hidden);assert.equal(d.querySelector('.conversation-history [role=status]').textContent,'Beginning of available history.');
// A pending page cannot populate a different room.
click('Refresh');await tick();click('Load older messages');const oldResolve=resolve;[...d.querySelectorAll('.channel-list button')].find(b=>b.textContent==='B').click();await tick();oldResolve({messages:[{event_id:'$wrong',body:'Wrong room'}],more:true});await tick();assert.doesNotMatch(d.querySelector('.conversation').textContent,/Wrong room/);
assert.deepEqual(requests,[['$new',null],[null,'overlap'],[null,'prior/+'],[null,'prior/+'],['$new',null]]);
// Resizing the draft follows a previously bottom-aligned transcript only.
const scroller=node('div');d.body.append(scroller);
let resized,disconnected=false,height=200;
w.ResizeObserver=class{
 constructor(fn){resized=fn;}
 observe(target){assert.equal(target,scroller);}
 disconnect(){disconnected=true;}
};
Object.defineProperties(scroller,{clientHeight:{get:()=>height},clientWidth:{value:450},scrollHeight:{value:600}});
scroller.scrollTop=400;
w.ConsoleFollowTranscriptResize(scroller,()=>true);
height=140;resized();assert.equal(scroller.scrollTop,600);
scroller.scrollTop=170;height=100;resized();assert.equal(scroller.scrollTop,170);
scroller.remove();resized();assert.equal(disconnected,true);
console.log('Conversation history: overlap dedupe, chronological rows, retained composer/draft, tab isolation, explicit retry/end and stale-room guard passed.');dom.window.close();
