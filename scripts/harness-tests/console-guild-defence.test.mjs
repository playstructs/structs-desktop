import {JSDOM} from 'jsdom';import fs from 'node:fs';import assert from 'node:assert/strict';
const dom=new JSDOM('<main></main>',{runScripts:'outside-only'}),w=dom.window,d=w.document;w.eval(fs.readFileSync('frontend/console/services.js','utf8'));w.eval(fs.readFileSync('frontend/console/comms.js','utf8'));w.eval(fs.readFileSync('frontend/console/map-action.js','utf8'));w.eval(fs.readFileSync('frontend/console/rally-object.js','utf8'));w.eval(fs.readFileSync('frontend/console/guild-defence.js','utf8'));const node=(t,text,cls)=>{const n=d.createElement(t);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;},button=(text,fn)=>{const n=node('button',text);n.onclick=fn;return n;},tick=()=>new Promise(r=>setTimeout(r,0)),facts=(parent,entries)=>entries.forEach(([k,v])=>parent.append(node('p',k+': '+v)));let account='1-1',resolve;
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
const uncovered={player_id:'1-5',name:'Kestrel',planet_id:'2-25',under_attack:{by:'1-4',fleet:'9-8'}};
const covered={player_id:'1-9',name:'Vesk',planet_id:'2-7',under_attack:{by:'1-4',fleet:'9-2'}};
const frame=m=>({raid:{member:m.player_id,planet:m.planet_id,attacker:m.under_attack.by,fleet:m.under_attack.fleet}});
const rally={event_id:'$rally/test',room_id:room,rally:frame(covered)};
services.guildCommand=async()=>({guild:'0-1',me:{player:'1-1',rights:{rally:true}},rally_room_id:room,rallies:[rally,
 {event_id:'$stale',rally:{raid:{...frame(uncovered).raid,fleet:'9-88'}}},{closed:true,rally:frame(uncovered)}],plans:[]});
let retry=true;
services.guildMembers=async()=>retry?{guild_id:'0-other',members:[]}:{guild_id:'0-1',height:200,members:[covered,uncovered]};
mount();await tick();
assert.match(d.querySelector('.guild-member-raids').textContent,/Raid observations unavailable/);
assert.match(d.querySelector('.guild-rally').textContent,/Defend 2-7/);
retry=false;[...d.querySelectorAll('button')].find(b=>b.textContent==='Retry roster').click();await tick();
const rows=()=>[...d.querySelectorAll('.member-raid-list li')];
assert.match(rows()[0].textContent,/Kestrel/);assert.match(rows()[1].textContent,/Vesk/);
const coverageFilter=d.querySelector('[aria-label="Filter raids by rally coverage"]');
assert.equal(coverageFilter.options[1].textContent,'No open rally recorded · 1');
for(const [value,member] of [['without','Kestrel'],['with','Vesk']]){
  coverageFilter.value=value;coverageFilter.dispatchEvent(new w.Event('change'));
  assert.equal(rows().length,1);assert.ok(rows()[0].textContent.includes(member));
}
coverageFilter.value='';coverageFilter.dispatchEvent(new w.Event('change'));
let draft;w.ConsoleGuildRally=ctx=>{draft=ctx;};rows()[0].querySelector('button').click();assert.equal(draft.target,uncovered);
assert.equal([...rows()[1].querySelectorAll('a')].find(link=>link.textContent==='Open rally').hash,'#guild/0-1/defence/rally/%24rally%2Ftest');
assert.equal(rows()[1].querySelector('[aria-label="Open rally thread for Vesk"]').hash,'#comms/0-1/!guild%3Atest/event/%24rally%2Ftest/thread');
for(const route of ['#spectator/planet/2-25','#spectator/planet/2-25/guards','#spectator/fleet/9-8'])assert.ok(rows()[0].querySelector('a[href="'+route+'"]'));
room=null;mount();await tick();assert.match(d.querySelector('.guild-member-raids').textContent,/Rally history unavailable/);assert.ok(![...rows()[0].querySelectorAll('button')].some(b=>b.textContent==='Prepare rally'));
d.querySelector('.guild-member-raids [aria-label="Share raid warning for 2-25"]').click();
assert.equal(warning.preferredGuild,'0-1');assert.deepEqual([...warning.relatedIds],['9-8','1-5','1-4']);
let failComms;
services.guildMembers=async()=>({guild_id:'0-1',height:200,members:[uncovered,{player_id:'1-18',under_attack:null},{player_id:'1-19'}]});
services.guildCommand=()=>new Promise((_,reject)=>{failComms=reject;});
mount();await tick();
assert.match(d.querySelector('.guild-member-raids').textContent,/2 of 3 members with a raid reading.*Reading rally history/);
const guards=d.querySelector('.guild-member-raids a[href$="/guards"]');guards.focus();
failComms(Error('Coordination offline'));await tick();
assert.equal(d.activeElement,guards);
assert.equal(d.querySelector('[aria-label="Filter raids by rally coverage"]').options[1].disabled,true);
assert.equal(d.querySelector('.guild-member-raids a[href$="/raid-unread"]').hash,'#guild/0-1/members/raid-unread');
assert.match(d.body.textContent,/Coordination offline/);
assert.match(d.querySelector('.guild-member-raids').textContent,/Rally history unavailable/);
assert.equal(d.querySelector('.guild-member-raids a[href$="/guards"]'),guards);
services.guildCommand=async()=>({guild:'0-1',me:{player:'1-1'},rallies:[],plans:[],rally_room_id:null});
const rosterIdentity=d.querySelector('.member-raid-list li');
[...d.querySelectorAll('button')].find(b=>b.textContent==='Retry coordination').click();await tick();
assert.equal(d.querySelector('.member-raid-list li'),rosterIdentity);
const attacked=Array.from({length:58},(_,i)=>({...uncovered,player_id:'1-'+(100+i),planet_id:'2-'+(100+i),under_attack:{by:'1-4',fleet:'9-'+(i+1)}}));
services.guildMembers=async()=>({guild_id:'0-1',members:attacked});mount();await tick();
const raidList=d.querySelector('.guild-member-raids'),findRaid=raidList.querySelector('input[type=search]');
assert.equal(rows().length,5);
raidList.querySelectorAll('.actions > button')[1].click();assert.match(rows()[0].textContent,/2-105/);
findRaid.value='9-5';findRaid.dispatchEvent(new w.Event('input'));
assert.equal(rows().length,1);assert.ok(rows()[0].querySelector('a[href="#spectator/fleet/9-5"]'));
assert.ok(rows()[0].querySelector('a[href="#spectator/planet/2-104"]'));
findRaid.value='unobserved';findRaid.dispatchEvent(new w.Event('input'));
assert.equal(rows().length,0);assert.match(raidList.textContent,/No matching raids/);
findRaid.value='9-5';findRaid.dispatchEvent(new w.Event('input'));
services.guildMembers=async()=>({guild_id:'0-1',members:attacked.slice(0,3)});
const refreshRaidList=()=>[...d.querySelectorAll('button')].find(b=>b.textContent==='Refresh coordination').click();
refreshRaidList();await tick();
const retained=d.querySelector('.guild-member-raids input[type=search]');
assert.equal(retained.value,'9-5');assert.equal(retained.parentElement.hidden,false);assert.equal(rows().length,0);
retained.value='';retained.dispatchEvent(new w.Event('input'));assert.equal(rows().length,3);
services.guildMembers=async()=>({guild_id:'0-1',members:attacked});
refreshRaidList();await tick();
d.querySelectorAll('.guild-member-raids .actions > button')[1].click();
refreshRaidList();await tick();assert.match(rows()[0].textContent,/2-105/);
let finish;services.guildMembers=()=>new Promise(r=>{finish=r;});mount();await tick();const old=d.querySelector('.guild-member-raids');d.querySelector('main').replaceChildren();finish({guild_id:'0-1',members:[]});await tick();assert.doesNotMatch(old.textContent,/No raids observed/);
w.eval(fs.readFileSync('frontend/console/rally-outcome.js','utf8'));
const archived={event_id:'$archived/rally',room_id:'!original:test',planet:'2-7',outcome:{word:'repelled',kept_ore:0,hulls_lost:null},
 to_ms:1600000000000,answers:{defending:2,contributing:1,cant:1},named:[{key:':defending:',names:['Echo · 1-1','Echo · 1-2']},{key:':cant:',names:['private']}]};
const older={...archived,event_id:'$old',room_id:undefined,planet:'2-8',outcome:{word:''},named:[]};
const log=[archived,older].map(payoff=>({kind:'payoff',payoff}));
const calls=[];
services.guildCommand=async(guild,event)=>{calls.push(event);return {guild,me:{player:'1-1'},rallies:[],plans:[],log:event?[]:log,
 rally_room_id:'!current:test',rally_outcome:event===archived.event_id?archived:event===older.event_id?older:null};};
services.guildMembers=async()=>({guild_id:'0-1',members:[]});
mount();await tick();const history=d.querySelector('.rally-history');history.open=true;await tick();await tick();
const searchOutcomes=history.querySelector('input');
searchOutcomes.value='Echo';searchOutcomes.dispatchEvent(new w.Event('input'));
assert.equal(history.querySelectorAll('li').length,1);
assert.equal(history.querySelector('li a').hash,'#guild/0-1/defence/rally/%24archived%2Frally');
function openOutcome(event){w.ConsoleGuildDefence({host:d.querySelector('main'),guild:{guild_id:'0-1',me:{player_id:'1-1'}},rallyId:event,services,node,button,facts,current:()=>true});}
openOutcome(archived.event_id);await tick();
assert.equal(calls.at(-1),archived.event_id);assert.match(d.body.textContent,/Raid repelled.*Ore on planet at close0/s);
assert.match(d.body.textContent,/Echo · 1-1, Echo · 1-2/);
assert.doesNotMatch(d.body.textContent,/private|Hulls lost|Respond or manage claim/);
assert.equal([...d.querySelectorAll('a')].find(a=>a.textContent==='Open original rally').hash,'#comms/0-1/!original%3Atest/event/%24archived%2Frally');
openOutcome(older.event_id);await tick();
assert.match(d.body.textContent,/Raid result unknown/);
assert.doesNotMatch(d.body.textContent,/Open original rally|Ore on planet/);
console.log('Guild defence: typed rally details, plan/priority rendering, reaction-count semantics, identity and detached-view isolation passed.');dom.window.close();
