import {JSDOM} from 'jsdom';import fs from 'node:fs';import assert from 'node:assert/strict';
const dom=new JSDOM('<main></main>',{runScripts:'outside-only'}),w=dom.window,d=w.document;let joined=false,actor='@me:test',writes=[],search=[];
const room={room_id:'!ops:test',name:'Operations',invited:true,invited_by:'Vesk',encrypted:true};w.__TAURI__={core:{invoke:async(cmd,args)=>{if(cmd==='matrix_status')return {networks:[{guild_id:'0-1',user_id:actor,logged_in:true}]};if(cmd==='matrix_rooms')return {guild_id:'0-1',rooms:[{...room,joined}]};if(cmd==='matrix_servers')return {servers:[{guild_id:'0-2',server:'other.test',name:'Other guild'}]};if(cmd==='matrix_browse'){search.push(args);return {guild_id:'0-1',rooms:[{...room,invited:false}]};}assert.ok(['matrix_join','matrix_leave'].includes(cmd));writes.push({cmd,args});return {ok:true};}}};for(const f of ['services','comms-discovery'])w.eval(fs.readFileSync('frontend/console/'+f+'.js','utf8'));
const node=(tag,text,cls='')=>{const n=d.createElement(tag);n.className=cls;if(text!=null)n.textContent=text;return n;},button=(text,fn)=>{const n=node('button',text);n.onclick=fn;return n;},tick=()=>new Promise(r=>setTimeout(r,0)),click=text=>[...d.querySelectorAll('button')].find(b=>b.textContent===text).click(),network={guild_id:'0-1',user_id:'@me:test',guild_name:'North Ring'};
const mount=()=>w.ConsoleCommsDiscovery({network,services:w.ConsoleServices,node,button,current:()=>true,inspect:(title,render)=>render(d.querySelector('main'),()=>true)});mount();await tick();assert.match(d.body.textContent,/Invited by Vesk/);click('Review invitation');assert.equal(writes.length,0);assert.match(d.body.textContent,/cannot read/);click('Join conversation');click('Join conversation');await tick();assert.equal(writes.length,1);assert.equal(writes[0].args.roomId,'!ops:test');assert.equal(writes[0].cmd,'matrix_join');assert.match(d.querySelector('a').hash,/!ops%3Atest/);
mount();await tick();click('Public channels');await tick();assert.equal(d.querySelector('datalist option').value,'other.test');d.querySelector('[aria-label="Directory server"]').value='other.test';d.querySelector('form').dispatchEvent(new w.Event('submit',{cancelable:true}));await tick();assert.equal(search.at(-1).server,'other.test');assert.doesNotMatch(d.body.textContent,/Decline invitation/);
joined=true;await assert.rejects(w.ConsoleServices.commsRoomMembership({network,room,action:'decline'}),/no longer/);actor='@other:test';await assert.rejects(w.ConsoleServices.commsRoomMembership({network,room,action:'join'}),/account changed/);assert.equal(writes.length,1);
const services=w.ConsoleServices, calls=[];
const sample=id=>({room_id:'!'+id+':other.test',name:id,joined:false});
let pending,readLate,releaseLate,unavailable=false;
services.commsRoomMembership=async()=>{throw Error('Connection interrupted');};
services.commsBrowse=async(guild,q,server,since)=>{
  calls.push({guild,q,server,since});
  if(q==='late'){readLate=true;await new Promise(resolve=>releaseLate=resolve);}
  if(unavailable)return {guild_id:guild,server,rooms:[sample('known')],directory_available:false};
  if(since&&pending){pending=false;throw Error('Directory interrupted');}
  return {guild_id:guild,server,rooms:since?[sample('one'),sample('two')]:[sample('one')],next_batch:'cursor+/='};
};
mount();await tick();click('Public channels');await tick();
const form=d.querySelector('form'),term=d.querySelector('[aria-label="Search public channels"]');
term.value='strategy';d.querySelector('[aria-label="Directory server"]').value='other.test';
form.dispatchEvent(new w.Event('submit',{cancelable:true}));await tick();
pending=true;click('Load more channels');await tick();
assert.deepEqual([...d.querySelectorAll('.discovery-room h3')].map(r=>r.textContent),['one']);
click('Retry');await tick();
assert.deepEqual(calls.at(-1),{guild:'0-1',q:'strategy',server:'other.test',since:'cursor+/='});
assert.deepEqual([...d.querySelectorAll('.discovery-room h3')].map(r=>r.textContent),['one','two']);
assert.match(d.body.textContent,/page already read/);
click('Join…');click('Back');assert.equal(d.querySelectorAll('.discovery-room').length,2);
click('Join…');click('Join conversation');await tick();assert.match(d.body.textContent,/Connection interrupted/);
click('Read conversations');await tick();assert.equal(calls.at(-1).since,null);
assert.equal(term.value,'strategy');assert.equal(d.querySelectorAll('.discovery-room').length,1);
term.value='late';form.dispatchEvent(new w.Event('submit',{cancelable:true}));assert.ok(readLate);
click('Invitations');await tick();releaseLate();await tick();assert.doesNotMatch(d.body.textContent,/Join…/);
unavailable=true;click('Public channels');releaseLate();await tick();
assert.match(d.body.textContent,/Directory access was declined/);assert.match(d.body.textContent,/known/);
console.log('Comms discovery: invitations, known servers, scoped public search, explicit join, duplicate suppression, encrypted disclosure and changed membership/identity checks passed.');dom.window.close();
