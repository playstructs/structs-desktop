import fs from 'node:fs';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';

const dom=new JSDOM('<main></main><aside></aside>',{url:'https://console.test/#comms/relay',runScripts:'outside-only'});
const w=dom.window,d=w.document,host=d.querySelector('main'),dialog=d.querySelector('aside');
const node=(tag,text,cls)=>{const n=d.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
const button=(label,action)=>Object.assign(node('button',label),{onclick:action});
const action=(where,label)=>[...where.querySelectorAll('button')].find(b=>b.textContent===label);
const wait=()=>new Promise(resolve=>setTimeout(resolve,0));
for(const file of ['direct-message','object-summary','message-text','services','transfers'])w.eval(fs.readFileSync('frontend/console/'+file+'.js','utf8'));
const actor={guild_id:'0-3#1-27',as_player:'1-27',guild_name:'Relay',user_id:'@1-27:relay',logged_in:true};
const primary={guild_id:'0-3',user_id:'@1-5:relay',logged_in:true};
const calls=[],inventories=[];
let session=actor,rows=[{player_id:'1-27',name:'Vesk'}],generation=0;
w.__TAURI__={core:{invoke:async(cmd,args)=>{
  calls.push({cmd,args});
  if(cmd==='matrix_status')return {selected:primary.guild_id,networks:[primary,session]};
  assert.equal(cmd,'matrix_dm');return {player_id:args.playerId,room_id:'!private:relay'};
}}};
const services={
  ...w.ConsoleServices,accountContext:async()=>({player_id:'1-5'}),
  objectSummaries:async ([id])=>({refs:[id==='1-49'?{id,title:'Mica',subtitle:'[OH] PID #1-49',planet_id:'2-9',fleet_id:'9-49'}:{id,title:'Fleet 9-49',owner:{id:'1-49',name:'Mica'}}]}),
  armada:async()=>({primary:{player_id:'1-5'},rows}),transferStores:async()=>({guilds:[]}),
  transferInventory:async id=>{inventories.push(id);return {player:{player_id:id},assets:[]};}
};
const inspect=(_,render)=>{const token=++generation;dialog.replaceChildren();render(dialog,()=>generation===token);};
host.append(w.ConsoleMessageText({services,node,button,inspect,facts:()=>{},network:actor,current:()=>true,text:'Mica 1-49 commands 9-49.'}));
host.querySelector('.message-prose a').click();await wait();
assert.equal(host.querySelector('.reference-controls > button').textContent,'Message player');
assert.ok(host.querySelector('[href="#spectator/planet/2-9"]'));assert.ok(host.querySelector('[href="#spectator/fleet/9-49"]'));
action(host,'Message player').click();await wait();
assert.equal(calls.length,1);assert.equal(calls[0].args.asPlayer,'1-27');
assert.equal(dialog.querySelector('select'),null);assert.match(dialog.textContent,/Speaking as @1-27:relay/);
action(dialog,'Open direct conversation').click();await wait();
assert.deepEqual({...calls.at(-1).args},{guildId:actor.guild_id,playerId:'1-49',expectedActor:actor.user_id});
assert.equal(w.location.hash,'#comms/0-3%231-27/!private%3Arelay');
action(host,'Send to this player').click();await wait();
assert.equal(dialog.querySelector('[aria-label="Transfer source"]').value,'1-27');
assert.equal(dialog.querySelector('[aria-label="Recipient"]').value,'1-49');
assert.deepEqual(inventories,['1-27']);
rows=[];action(host,'Send to this player').click();await wait();
assert.match(dialog.textContent,/Requested transfer source unavailable/);assert.deepEqual(inventories,['1-27']);
session={...actor,user_id:'@other:relay'};
action(host,'Send to this player').click();await wait();assert.match(host.textContent,/Comms account changed/);
action(host,'Message player').click();await wait();assert.match(dialog.textContent,/no longer connected/);assert.equal(action(dialog,'Open direct conversation'),undefined);
session=actor;host.querySelector('.message-prose a[href$="9-49"]').click();await wait();
action(host,'Message owner').click();await wait();
assert.match(dialog.textContent,/Mica1-49/);assert.equal(calls.filter(c=>c.cmd==='matrix_dm').length,1);
dom.window.close();
console.log('Verified Replicant-scoped player and owner messages, exact transfer source and recipient, and unavailable or changed actors.');
