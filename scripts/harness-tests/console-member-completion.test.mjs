import assert from 'node:assert/strict';
import fs from 'node:fs';
import {JSDOM} from 'jsdom';

const dom=new JSDOM('<main></main>',{url:'https://console.test',runScripts:'outside-only'});
const w=dom.window,d=w.document,host=d.querySelector('main');
for(const file of ['chat-complete','console/member-completion','console/composer'])
  w.eval(fs.readFileSync('frontend/'+file+'.js','utf8'));
const node=(tag,text,cls)=>{const el=d.createElement(tag);if(text!=null)el.textContent=text;if(cls)el.className=cls;return el;};
const button=(label,fn)=>{const el=node('button',label);el.onclick=fn;return el;};
const members=[
  {user_id:'@1-1:relay',name:'Pilot',is_self:true},{name:'Ash',user_id:'@1-2:relay',player_id:'1-2'},
  {name:'Ash',user_id:'@1-3:guest',player_id:'1-3'},{name:'Quiet Pilot',user_id:'@1-4:relay',player_id:'1-4'}
];
let plans=[],requests=[],generation=0,readMembers=async()=>({members});
const network={guild_id:'0-7',user_id:'@1-1:relay'},room={room_id:'!ops:relay',joined:true};
function mount(threadRoot=null){
  const turn=++generation;host.replaceChildren();
  w.ConsoleComposer({node,button,host,network,room,current:()=>generation===turn,threadRoot,
    services:{commsMembers:(...args)=>{requests.push(args);return readMembers();},commsSend:async plan=>{plans.push(plan);return {event_id:'$ok'};}}});
  const input=host.querySelector('textarea');input.focus();return input;
}
const tick=()=>new Promise(r=>setTimeout(r,0));
async function type(input,text,caret=text.length){
  input.value=text;input.setSelectionRange(caret,caret);input.dispatchEvent(new w.Event('input'));await tick();
}
const key=(el,key,more={})=>el.dispatchEvent(new w.KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,...more}));
let input=mount();
await type(input,'Still writing.');assert.equal(requests.length,0);
await type(input,'Cover @As at dawn',9);const list=host.querySelector('[role=listbox]');
assert.equal(list.children.length,2);assert.deepEqual(requests,[['0-7','!ops:relay']]);
key(input,'ArrowDown');key(input,'ArrowDown');key(input,'Enter');
assert.equal(plans.length,0);assert.equal(input.value,'Cover @1-3:guest at dawn');
assert.equal(input.selectionStart,input.value.indexOf('at dawn'));assert.equal(list.hidden,true);
// A restored draft retains its exact selection if the homeserver is unavailable.
readMembers=async()=>{throw Error('offline');};input=mount();await host.querySelector('.primary').onclick();
assert.deepEqual(JSON.parse(JSON.stringify(plans[0].mentions)),[{name:'1-3:guest',user_id:'@1-3:guest'}]);
// Room and thread composers use the same controls and keep distinct destinations.
readMembers=async()=>({members});input=mount('$root');await type(input,'Ready @Qui');
host.querySelector('[role=option]').click();assert.equal(input.value,'Ready @Quiet Pilot ');
await host.querySelector('.primary').onclick();assert.equal(plans[1].threadRoot,'$root');
assert.equal(plans[1].mentions[0].user_id,'@1-4:relay');assert.equal(plans[1].roomMentionsOnly,true);
await type(input,'@Ash @1-2 @1-4:elsewhere');await host.querySelector('.primary').onclick();
assert.deepEqual(JSON.parse(JSON.stringify(plans[2].mentions)),[{name:'1-2',user_id:'@1-2:relay'}]);
await type(input,'@Ash');await host.querySelector('.primary').onclick();
assert.equal(plans[3].mentions.length,0);assert.equal(plans[3].roomMentionsOnly,true);
w.eval(fs.readFileSync('frontend/console/services.js','utf8'));let envelope;
w.__TAURI__={core:{invoke:async(cmd,args)=>{
  if(cmd==='matrix_status')return {networks:[{...network,logged_in:true}]};
  envelope=args;return {event_id:'$accepted'};
}}};
await w.ConsoleServices.commsSend(plans[3]);assert.equal(envelope.roomMentionsOnly,true);
assert.equal(envelope.eventId,'$root');
let finish;readMembers=()=>new Promise(r=>{finish=r;});input=mount();await type(input,'@Qui');
await type(input,'Switched plans');finish({members});await tick();assert.equal(host.querySelector('[role=listbox]').hidden,true);
await type(input,'@Qui');key(input,'Escape');assert.equal(host.querySelector('[role=listbox]').hidden,true);
assert.equal(input.value,'@Qui');assert.equal(d.activeElement,input);
dom.window.close();console.log('Member completion: quiet members, duplicate names, room and thread destinations, offline draft recovery, cancellation and unchanged caret passed.');
