import {JSDOM} from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const dom=new JSDOM('<main></main>',{runScripts:'outside-only',url:'https://console.test/#decks'});
const w=dom.window,d=w.document,host=d.querySelector('main'),node=(tag,text,cls)=>Object.assign(d.createElement(tag),{textContent:text??'',className:cls||''});
const button=(text,onclick)=>Object.assign(node('button',text),{type:'button',onclick});
for(const file of ['services','protected','decks','raid-settings'])w.eval(fs.readFileSync('frontend/console/'+file+'.js','utf8'));
const tick=()=>new Promise(r=>setTimeout(r,0));
const click=(text,root=host)=>[...root.querySelectorAll('button')].find(b=>b.textContent===text).click();
let reads=0,seat=false;const writes=[];
const lists={protected_players:['1-22'],allies:['0-2'],partners:['0-2'],priority_guilds:[{guild_id:'0-2',weight:5,label:'Relay'}]};
w.__TAURI__={core:{invoke:async(cmd,args)=>{
 if(cmd==='mcp_war_bundle'){reads++;return {lists:structuredClone(lists)};}
 assert.equal(cmd,'mcp_config_set');const p=args.payload;writes.push({...p});
 if(p.kind==='protected')lists.protected_players=p.action==='remove'?[]:[p.id];
 else{if(lists.priority_guilds[0].weight!==p.expected)throw Error('Guild priority changed. Refresh target lists.');
 lists.priority_guilds[0].weight=p.weight;}
 return {ok:true,lists:structuredClone(lists)};
}}};
const services={...w.ConsoleServices,decks:async()=>({names:['rule'],titles:{rule:'Guild leader'}}),deck:async()=>({cards:[{id:'legacy',type:'vetoes'}],...(seat?{seat:{owner:'1-19'}}:{})})};
const mount=async()=>{w.ConsoleDecks({host,node,button,services,current:()=>true});await tick();};
await mount();assert.equal(host.querySelector('.raid-target-rules ul a').hash,'#lab/lookup/object/1-22');
click('Remove');click('Cancel');assert.equal(writes.length,0);
click('Remove');click('Remove player protection');await tick();
assert.deepEqual(writes[0],{kind:'protected',id:'1-22',action:'remove',expected:true});
click('Protect player');host.querySelector('form input').value='1-31';click('Review change');click('Protect player',host.querySelector('.raid-target-rules>section'));await tick();
assert.deepEqual(lists.protected_players,['1-31']);
click('Allied guilds · 1');assert.equal(host.querySelector('.raid-target-rules ul a').hash,'#guild/0-2/diplomacy');assert.match(host.textContent,/Partner/);
click('Priority guilds · 1');assert.match(host.textContent,/excluded from raids/);click('Edit weight');
host.querySelector('[type=number]').value='0';click('Review change');click('Change priority weight');await tick();assert.equal(lists.priority_guilds[0].weight,0);
click('Edit weight');host.querySelector('[type=number]').value='2';click('Review change');lists.priority_guilds[0].weight=3;click('Change priority weight');await tick();assert.match(host.textContent,/Guild priority changed/);assert.equal(lists.priority_guilds[0].weight,3);
const count=reads;seat=true;await mount();assert.equal(reads,count);assert.equal(host.querySelector('.raid-target-rules'),null);
host.replaceChildren();w.ConsoleRaidSettings({host,order:{id:'raid'},operator:'1-9',node,button,current:()=>true,services:{...services,raidSettings:async()=>({})}});
const disclosure=host.querySelector('details');assert.equal(reads,count);disclosure.open=true;await tick();await tick();
assert.ok(disclosure.querySelector('.raid-target-rules'));assert.equal(reads,count+1);
dom.window.close();console.log('Protected Deck and Raid Order: scopes, guild diplomacy, partner veto, zero weight, stale review and owner-seat isolation passed.');
