import {JSDOM} from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const dom=new JSDOM('<main></main>',{runScripts:'outside-only'}),w=dom.window,d=w.document;
const node=(tag,text,cls)=>Object.assign(d.createElement(tag),{textContent:text||'',className:cls||''});
const button=(label,fn,cls)=>Object.assign(node('button',label,cls),{type:'button',onclick:fn});
for(const file of ['services','object-summary','object-message'])w.eval(fs.readFileSync('frontend/console/'+file+'.js','utf8'));
const network={guild_id:'0-2',user_id:'@pilot:test',logged_in:true},room={room_id:'!ops:test',name:'Operations',joined:true};
let calls=[],identity=network;
w.ConsoleServices.commsStatus=async()=>({networks:[identity]});
w.ConsoleServices.commsRooms=async()=>({rooms:[room]});
w.__TAURI__={core:{invoke:async(cmd,args)=>{calls.push([cmd,args]);return {room_id:room.room_id,guild_id:network.guild_id,event_id:'$posted'};}}};
const main=d.querySelector('main');
w.ConsoleObjectMessage({node,button,services:w.ConsoleServices,inspect:(_,draw)=>draw(main,()=>true),current:()=>true,network,room});
const form=main.querySelector('form'),submit=()=>form.dispatchEvent(new w.Event('submit',{cancelable:true}));
const input=form.querySelector('input');input.value='4-7 2-3';submit();assert.match(main.textContent,/Enter one object ID/);
input.value='4-7';submit();assert.match(main.textContent,/Power request/);assert.equal(calls.length,0);
const post=[...main.querySelectorAll('button')].find(b=>b.textContent==='Post to Operations');
identity={...network,user_id:'@other:test'};await post.onclick();assert.equal(calls.length,0);assert.equal(post.disabled,false);
identity=network;await Promise.all([post.onclick(),post.onclick()]);assert.equal(calls.length,1);
assert.equal(calls[0][0],'matrix_ping_post');assert.equal(calls[0][1].room,'!ops:test');
assert.deepEqual(JSON.parse(JSON.stringify(calls[0][1].subject)),{kind:'substation',id:'4-7'});
assert.match(main.textContent,/Posted to Operations/);
const threadRoot='$defence',threadExcerpt='Keep the western relay online';
w.ConsoleObjectMessage({node,button,services:w.ConsoleServices,inspect:(_,draw)=>draw(main,()=>true),
  current:()=>true,network,room,threadRoot,threadExcerpt,initialId:'4-7',initialKind:'need_power'});
main.querySelector('form').dispatchEvent(new w.Event('submit',{cancelable:true}));
assert.match(main.textContent,/Thread in Operations/);assert.match(main.textContent,/western relay/);
const share=[...main.querySelectorAll('button')].find(b=>b.textContent==='Post to thread');
let destination=threadRoot;
w.__TAURI__.core.invoke=async(cmd,args)=>{calls.push([cmd,args]);return {guild_id:network.guild_id,room_id:room.room_id,event_id:'$new',thread_root:destination};};
await Promise.all([share.onclick(),share.onclick()]);
assert.equal(calls.length,2);
assert.equal(calls[1][0],'matrix_thread_ping_post');assert.equal(calls[1][1].thread_root,threadRoot);
assert.equal(calls[1][1].expected_actor,network.user_id);assert.match(main.textContent,/Posted to the thread/);
destination='$other';
await assert.rejects(()=>w.ConsoleServices.postObjectMessage({network,room,threadRoot,ping:{kind:'status',refs:[{id:'4-7',kind:'substation'}]},current:()=>true}),/Thread post acknowledgement/);
assert.equal(calls.filter(([cmd])=>cmd==='matrix_ping_post').length,1);
const estimate=w.ConsoleObjectSummary({node,button,services:w.ConsoleServices,current:()=>true,ping:{
  kind:'status',refs:[{kind:'substation',id:'4-7'},{kind:'agreement',id:'11-4'}],note:'Estimated share falls to 100 mW.'
}});
assert.equal(estimate.querySelector('h4 a').hash,'#energy/station/4-7');
assert.equal(estimate.querySelector('.request-references a').hash,'#lab/lookup/object/11-4');
assert.equal(estimate.querySelector(':scope > p').textContent,'Estimated share falls to 100 mW.');
assert.equal(estimate.querySelector('details').open,false);
for(const [guildIds,expected] of [[['0-17'],'/guild/0-17'],[[],''],[['0-17','0-18'],'']]){
  const request=w.ConsoleObjectSummary({node,button,services:w.ConsoleServices,current:()=>true,
    ping:{kind:'need_power',subject:{kind:'substation',id:'4-7'},refs:guildIds.map(id=>({kind:'guild',id}))}});
  assert.equal(request.querySelector('h4 a').hash,'#energy/station/4-7'+expected);
}
dom.window.close();
console.log('Object message: exact preview, account change and one reviewed post passed.');
