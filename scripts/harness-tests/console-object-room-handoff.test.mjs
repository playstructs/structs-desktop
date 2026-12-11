import assert from 'node:assert/strict';
import fs from 'node:fs';
import {JSDOM} from 'jsdom';

const identity={guild_id:'0-2#1-27',user_id:'@1-27:test',logged_in:true};
const relay={room_id:'!watch:test',name:'Officer relay',joined:true};
const planet={room_id:'!planet:test',name:'Planet 2-19',joined:true};
const origin='#comms/0-2%231-27/!watch%3Atest';
const dom=new JSDOM('<header class="shell-header"></header><main></main>',{url:'https://console.test/'+origin,runScripts:'outside-only'});
const w=dom.window,d=w.document,host=d.querySelector('main');
const writes=[],reads=[];
let actor=identity.user_id,joined=false,rooms=[relay],watch;
w.__TAURI__={core:{invoke:async(cmd,args)=>{
  if(cmd==='matrix_status')return {networks:[{...identity,user_id:actor}]};
  if(cmd==='matrix_object_room'){
    reads.push({...args});
    assert.equal(args.expectedActor,identity.user_id);
    return {connected:true,guild_id:identity.guild_id,alias:'#planet-2-19:test',room_id:planet.room_id,server_name:'test',joined};
  }
  if(cmd==='matrix_object_room_create'){writes.push(JSON.parse(JSON.stringify(args)));joined=true;return {joined,room_id:planet.room_id};}
  throw Error(cmd);
}}};
for(const name of ['services','message-return','object-conversation','message-text','object-summary','composer','message','comms'])
  w.eval(fs.readFileSync('frontend/console/'+name+'.js','utf8'));
const node=(tag,text,cls)=>Object.assign(d.createElement(tag),{textContent:text??'',className:cls||''});
const button=(label,onclick)=>Object.assign(node('button',label),{type:'button',onclick});
const tick=()=>new Promise(resolve=>setTimeout(resolve,15));
const services={
  commsStatus:w.ConsoleServices.commsStatus,commsObjectRoom:w.ConsoleServices.commsObjectRoom,
  openObjectConversation:w.ConsoleServices.openObjectConversation,
  commsRooms:async()=>({rooms}),watchComms:async cb=>{watch=cb;return ()=>{};},
  commsTimeline:async(_,id)=>({room_id:id,messages:id===relay.room_id?[{event_id:'$watch',sender:'@mica:test',body:'Cover 2-19.',ts:101}]:[]}),
  objectSummaries:async()=>({refs:[{id:'2-19',title:planet.name}]})
};
function mount(){
  host.consoleCleanup?.();host.consoleCleanup=null;
  w.ConsoleMessageReturn.updateBack();return w.ConsoleComms({host,node,button,services,current:()=>true});
}
w.addEventListener('hashchange',mount);await mount();await tick();
const draft=()=>host.querySelector('.conversation-channel textarea');
const link=()=>host.querySelector('a[href^="#comms/object/"]');
const action=label=>[...d.querySelectorAll('button')].find(b=>b.textContent===label);
draft().value='Cover is ready.';draft().dispatchEvent(new w.Event('input'));
host.querySelector('.message-prose a').click();await tick();
link().closest('details').open=true;
const scoped=link().hash;
assert.match(scoped,/account=0-2%231-27&actor=%401-27%3Atest/);
link().click();await tick();
assert.equal(writes.length,0);
assert.ok(host.textContent.includes('Speaking as '+identity.user_id));
const join=action('Join conversation');join.click();join.click();await tick();
assert.deepEqual(writes,[{guildId:identity.guild_id,objectId:'2-19',review:{actor:identity.user_id,alias:'#planet-2-19:test',room_id:planet.room_id}}]);
assert.ok(host.textContent.includes('Waiting for the channel list'));
action('Check channel list').click();await tick();
assert.ok(action('Check channel list'));assert.equal(writes.length,1);
rooms=[relay,planet];
watch('matrix::rooms',{guild_id:identity.guild_id,rooms});await tick();
assert.equal(host.querySelector('.conversation-title').textContent,planet.name);
assert.equal(w.history.state.objectRoomReceipt,undefined);
action('Back to message').click();await tick();await tick();
assert.equal(w.location.hash,origin);
assert.equal(d.activeElement,link());assert.ok(link().closest('details').open);assert.equal(draft().value,'Cover is ready.');
link().click();await tick();await tick();
assert.equal(host.querySelector('.conversation-title').textContent,planet.name);assert.equal(writes.length,1);
action('Back to message').click();await tick();await tick();
actor='@other:test';const count=reads.length;link().click();await tick();
assert.ok(host.textContent.includes('speaking account is no longer connected'));
assert.equal(reads.length,count);assert.equal(writes.length,1);
host.consoleCleanup();dom.window.close();
console.log('Verified reviewed join, delayed membership, joined-room reuse, exact return and changed actor refusal.');
