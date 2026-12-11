import {JSDOM} from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';

const room={room_id:'!watch:test',name:'Watch',joined:true},network={guild_id:'0-2',user_id:'@helm:test',logged_in:true};
const dom=new JSDOM('<header class="shell-header"></header><main></main>',{url:'https://local.test/#comms/0-2/!watch%3Atest',runScripts:'outside-only'});
const w=dom.window,d=w.document,host=d.querySelector('main');
for(const file of ['message-return','guild-plan-post','composer','message','thread','comms'])w.eval(fs.readFileSync('frontend/console/'+file+'.js','utf8'));
const node=(tag,text,cls)=>Object.assign(d.createElement(tag),{textContent:text??'',className:cls||''});
const button=(text,onclick)=>Object.assign(node('button',text),{type:'button',onclick});
const tick=()=>new Promise(r=>setTimeout(r,12)),clickText=(root,text)=>[...root.querySelectorAll('button')].find(b=>b.textContent===text).click();
const note=(event_id,extra)=>({event_id,body:'Power plan',ts:100,sender:'@helm:test',sender_name:'Helm',...extra});
const plan={kind:'guild_plan',guild_plan:{version:2,settings:['Reserve power']}},post=note('$plan',plan),reply=note('$reply',{...plan,thread_root:post.event_id});
let recent=[post],pinned=[post],threadReads=[],contextReads=[],actor=network.user_id;
const services={commsStatus:async()=>({networks:[{...network,user_id:actor}]}),commsRooms:async()=>({rooms:[room]}),
 commsTimeline:async()=>({room_id:room.room_id,messages:recent}),commsPinned:async()=>({room_id:room.room_id,messages:pinned}),
 commsThread:async(g,r,root,from)=>{threadReads.push(from);assert.equal(root,post.event_id);return {messages:from?[reply]:[],next_batch:from?null:'older-page'};},
 commsContext:async(g,r,id,user)=>{contextReads.push([id,user]);return {room_id:r,event_id:id,actor:user,messages:[id===reply.event_id?reply:post]};}};
function mount(){
 host.consoleCleanup?.();host.consoleCleanup=null;w.ConsoleMessageReturn.updateBack();
 if(w.location.hash.startsWith('#comms'))return w.ConsoleComms({host,services,node,button,current:()=>w.location.hash.startsWith('#comms')});
 host.replaceChildren(node('h1','Guild defence'));
}
w.addEventListener('hashchange',mount);await mount();await tick();
const channel=()=>host.querySelector('.conversation-channel'),field=()=>channel().querySelector('textarea');
function draft(input,text){input.value=text;input.dispatchEvent(new w.Event('input'));}
const link=()=>channel().querySelector('.guild-plan-post a');
draft(field(),'Reserve is ready');link().click();await tick();
assert.equal(w.location.hash,'#guild/0-2/defence/plan/%24plan');
assert.equal(d.querySelector('.message-return').textContent,'Back to message');
recent=[];clickText(d,'Back to message');await tick();await tick();
assert.equal(d.activeElement.hash,'#guild/0-2/defence/plan/%24plan');
assert.equal(field().value,'Reserve is ready');assert.deepEqual(contextReads.at(-1),['$plan',actor]);
clickText(host,'Pinned messages');await tick();link().click();await tick();
assert.equal(d.querySelector('.message-return').textContent,'Back to pinned message');w.history.back();await tick();await tick();
assert.equal([...host.querySelectorAll('button')].find(b=>b.textContent==='Pinned messages').getAttribute('aria-pressed'),'true');
assert.equal(d.activeElement,link());clickText(channel(),'Thread');await tick();
const thread=()=>host.querySelector('.thread-pane');
assert.equal(thread().querySelector('.thread-root .guild-plan-post a').hash,'#guild/0-2/defence/plan/%24plan');
draft(thread().querySelector('textarea'),'Hold the west gate');
clickText(thread(),'Load older replies');await tick();
thread().querySelector('[data-event-id="$reply"] .guild-plan-post a').click();await tick();
assert.equal(d.querySelector('.message-return').textContent,'Back to thread');
clickText(d,'Back to thread');await tick();await tick();
assert.equal(thread().hidden,false);assert.equal(threadReads.at(-1),'older-page');
assert.equal([...host.querySelectorAll('button')].find(b=>b.textContent==='Pinned messages').getAttribute('aria-pressed'),'true');
assert.equal(d.activeElement.closest('[data-event-id]').dataset.eventId,'$reply');
assert.equal(thread().querySelector('textarea').value,'Hold the west gate');
clickText(thread(),'Read latest replies');await tick();assert.equal(threadReads.at(-1),null);assert.equal(thread().querySelector('[data-event-id="$reply"]'),null);
// A history entry for one Matrix identity cannot restore that post or its draft for another.
clickText(thread(),'Close thread');const origin=host.querySelector('.comms-messages .guild-plan-post a');
origin.click();await tick();actor='@relief:test';recent=[];const reads=contextReads.length;
w.history.back();await tick();await tick();assert.equal(contextReads.length,reads);assert.equal(field().value,'');
host.consoleCleanup();dom.window.close();console.log('Comms return: timeline, older context, pins, older thread page, both drafts and changed Matrix actor passed.');
