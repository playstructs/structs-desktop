import {JSDOM} from 'jsdom';import fs from 'node:fs';import assert from 'node:assert/strict';
const dom=new JSDOM('<main></main>',{runScripts:'outside-only'}),w=dom.window,d=w.document;w.eval(fs.readFileSync('frontend/console/comms.js','utf8'));w.eval(fs.readFileSync('frontend/console/map-action.js','utf8'));w.eval(fs.readFileSync('frontend/console/rally-object.js','utf8'));w.eval(fs.readFileSync('frontend/console/guild-defence.js','utf8'));const node=(t,text,cls)=>{const n=d.createElement(t);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;},button=(text,fn)=>{const n=node('button',text);n.onclick=fn;return n;},tick=()=>new Promise(r=>setTimeout(r,0)),facts=(parent,entries)=>entries.forEach(([k,v])=>parent.append(node('p',k+': '+v)));let account='1-1',resolve;
const services={guildCommand:async()=>({guild:'0-1',me:{player:account},rally_room_id:'!guild:test',rally_user_id:'@pilot:test',rallies:[{closed:true,rally:{raid:{planet:'2-31'},note:'Escort returned'}},{event_id:'$rally-1',room_id:'!guild:test',rally:{raid:{planet:'2-7',member:'1-9',attacker:'1-4',fleet:'9-2'},home:'2-44',note:'Hold North Ring',asks:['defend']},tally:{keys:[{key:':defending:',count:3,names:['Vesk']},{key:':cant:',count:1,names:['private-name']}]}}],plans:[{version:1,event_id:'$older',by_name:'Orrin'},{version:2,event_id:'$plan',my_response:'declined',reach:{adopted:17,declined:3},by_name:'Vesk',lines:[{words:'Hold replication'}]}],priority:{items:[{task:'refine',player:'1-9'}]}})};const mount=()=>w.ConsoleGuildDefence({host:d.querySelector('main'),guild:{guild_id:'0-1',me:{player_id:'1-1'}},services,node,button,facts,inspect:()=>{},current:()=>true});
let warning;w.ConsoleShareReference=context=>{warning=context;};
mount();await tick();assert.match(d.body.textContent,/Defend 2-7/);assert.match(d.body.textContent,/Hold replication/);assert.match(d.body.textContent,/Refine · 1-9/);assert.match(d.body.textContent,/member can give more than one response/);assert.doesNotMatch(d.body.textContent,/Escort returned/);
const planDetails=d.querySelectorAll('.guild-plan');
assert.match(planDetails[0].querySelector('summary').textContent,/Plan 2.*17 adopted · 3 declined/);
assert.match(planDetails[1].textContent,/responses unavailable/);
assert.equal(planDetails[0].querySelector('a').getAttribute('href'),'#guild/0-1/defence/plan/%24plan');
let reviewed;
w.ConsoleGuildPlan=options=>{reviewed=options;};
[...planDetails[0].querySelectorAll('button')].find(b=>b.textContent==='Review plan').click();
assert.equal(reviewed.plan.event_id,'$plan');reviewed.onDecision('adopted');
assert.match(planDetails[0].textContent,/Your decision · Adopted/);
assert.match(planDetails[0].querySelector('summary').textContent,/17 adopted · 3 declined/);
const solo=node('section');d.body.append(solo);
function readPlan(planId){w.ConsoleGuildDefence({host:solo,guild:{guild_id:'0-1',me:{player_id:'1-1'}},planId,services,node,button,facts,inspect:()=>{},current:()=>true});}
readPlan('$plan');await tick();assert.match(solo.textContent,/Hold replication/);assert.match(solo.textContent,/Your decision · Declined/);assert.doesNotMatch(solo.textContent,/Plan 1|Defend 2-7/);
readPlan('$missing');await tick();assert.match(solo.textContent,/unavailable in the guild/);assert.equal(solo.querySelector('.guild-plan'),null);solo.remove();
const panel=d.querySelector('.rally-responses');
assert.match(panel.querySelector('summary').textContent,/Defending 3 · Can’t help 1/);
assert.doesNotMatch(d.body.textContent,/private-name|Read rally responses/);
let reads=0;services.rallyTally=async(event,scope)=>{
 reads++;assert.equal(event,'$rally-1');
 assert.deepEqual({...scope},{guildId:'0-1',roomId:'!guild:test',userId:'@pilot:test'});
 return {guild_id:scope.guildId,room_id:scope.roomId,event_id:event,tally:{keys:[{key:':raiding:',count:1,names:['Orrin']}]},claim:{name:'Orrin'}};
};
panel.open=true;await tick();
assert.equal(reads,0);assert.match(panel.querySelector('dl').textContent,/Vesk/);
panel.querySelector('button').click();await tick();assert.equal(reads,1);
assert.match(panel.textContent,/Target claimed by Orrin/);assert.doesNotMatch(panel.textContent,/Vesk/);
for(const [label,hash] of [['Member 1-9','#lab/lookup/object/1-9'],['Attacker 1-4','#lab/lookup/object/1-4']]){
 assert.equal(d.querySelector('details a[aria-label="'+label+'"]').hash,hash);
}
const targets=[
 ['Watch defended planet','2-7','#spectator/planet/2-7'],
 ['Follow fleet 9-2','9-2','#spectator/fleet/9-2'],
 ['View planet 2-44','2-44','#spectator/planet/2-44']
];
const openedMaps=[];
services.openMap=async id=>openedMaps.push(id);
for(const [label] of targets)[...d.querySelectorAll('button')].find(b=>b.textContent===label).click();
assert.deepEqual(openedMaps,targets.map(([,id])=>id));
w.__BOARD_WEB__=true;
mount();await tick();
for(const [label,,hash] of targets)assert.equal([...d.querySelectorAll('a')].find(a=>a.textContent===label).hash,hash);
[...d.querySelectorAll('button')].find(b=>b.textContent==='Share raid warning').click();
assert.deepEqual([warning.id,warning.kind,warning.preferredGuild],['2-7','raid_warning','0-1']);
assert.deepEqual(Array.from(warning.relatedIds),['9-2','1-9','1-4']);
const filter=d.querySelector('[aria-label="Rally status"]');filter.value='all';filter.dispatchEvent(new w.Event('change'));
const search=d.querySelector('[aria-label="Find rallies"]');search.value='Escort';search.dispatchEvent(new w.Event('input'));
assert.match(d.body.textContent,/Defend 2-31/);assert.doesNotMatch(d.body.textContent,/Defend 2-7/);
assert.equal([...d.querySelectorAll('a')].find(a=>a.textContent==='Open rally room').hash,'#comms/0-1/!guild%3Atest');account='1-2';mount();await tick();assert.match(d.body.textContent,/could not be verified/);services.guildCommand=()=>new Promise(r=>resolve=r);mount();d.querySelector('main').textContent='Other view';resolve({});await tick();assert.equal(d.querySelector('main').textContent,'Other view');let room=null;
services.guildCommand=async()=>({guild:'0-1',me:{player:'1-1'},rallies:[],plans:[],rally_room_id:room});
mount();await tick();assert.match(d.body.textContent,/Guild room unavailable/);assert.equal(d.querySelector('[aria-label="Rally status"]'),null);
assert.doesNotMatch(d.body.textContent,/0 rallies in the last/);
room='!guild:test';mount();await tick();assert.match(d.body.textContent,/last 6 hours of cached guild messages/);
assert.equal([...d.querySelectorAll('a')].find(a=>a.textContent==='Open rally room').hash,'#comms/0-1/!guild%3Atest');
console.log('Guild defence: typed rally details, plan/priority rendering, reaction-count semantics, identity and detached-view isolation passed.');dom.window.close();
