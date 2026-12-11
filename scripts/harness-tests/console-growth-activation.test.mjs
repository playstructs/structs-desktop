import {JSDOM} from 'jsdom';import fs from 'node:fs';import assert from 'node:assert/strict';const dom=new JSDOM('<main></main>',{runScripts:'outside-only',url:'https://console.test/#lab'}),w=dom.window,d=w.document;for(const f of ['growth-activation','lab'])w.eval(fs.readFileSync('frontend/console/'+f+'.js','utf8'));const node=(tag,text,cls)=>{const n=d.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;},button=(text,fn)=>{const n=node('button',text);n.onclick=fn;return n;},host=d.querySelector('main'),tick=()=>new Promise(r=>setTimeout(r,0));const cohort={days:7,joined:100,acted:90,mined:80,refined:60,raided:40,activated:30,ledger_unread:0,activity_unread:0,days_to_activate:0};
w.ConsoleGrowthActivation({host,node,cohort});assert.equal(host.querySelectorAll('meter').length,5);assert.equal(host.querySelector('tbody tr:last-child td:last-child').textContent,'0 min');assert.match(host.textContent,/Refined, no raid recorded30/);assert.match(host.textContent,/Raided, no refinement recorded10/);assert.match(host.textContent,/Neither milestone recorded30/);
host.replaceChildren();w.ConsoleGrowthActivation({host,node,cohort:{...cohort,ledger_unread:2}});assert.doesNotMatch(host.textContent,/Where activation is incomplete/);assert.match(host.textContent,/Resolve unread/);host.replaceChildren();w.ConsoleGrowthActivation({host,node,cohort:{...cohort,refined:20}});assert.doesNotMatch(host.textContent,/Where activation is incomplete/);
host.replaceChildren();w.ConsoleGrowthActivation({host,node,cohort:{...cohort,refined:70}});
assert.match(host.textContent,/70 of 100 joiners/);
assert.deepEqual([...host.querySelectorAll('.activation-groups li')].map(row=>row.textContent),[
  'Refined, no raid recorded40 · 57.1%','Neither milestone recorded20 · 28.6%','Raided, no refinement recorded10 · 14.3%'
]);
host.replaceChildren();w.ConsoleGrowthActivation({host,node,cohort:{...cohort,refined:100,raided:100,activated:100}});
assert.match(host.textContent,/All 100 joiners reached both milestones/);
assert.equal(host.querySelector('.activation-groups'),null);
host.replaceChildren();w.ConsoleGrowthActivation({host,node,cohort:{...cohort,joined:3000,acted:3000,mined:2999,refined:1,raided:1,activated:0}});
assert.deepEqual([...host.querySelectorAll('.activation-milestones td span')].map(el=>el.textContent),['100%','>99%','<1%','<1%','0%']);
const week={...cohort,week:'2026-11-09',exact:false,joined:10,mined:8,refined:6,raided:3,activated:0,
 days_to_mine:0.0001,days_to_refine:0.125,days_to_raid:1.25,days_to_activate:0,timed:{days_to_refine:4}};
host.replaceChildren();w.ConsoleGrowthActivation({host,node,cohort,weeks:[week]});
const scope=host.querySelector('select');
assert.match(scope.options[1].textContent,/2026-11-09.*approximate/);
scope.value=week.week;scope.dispatchEvent(new w.Event('change'));
assert.deepEqual([...host.querySelectorAll('tbody tr')].map(row=>row.lastChild.textContent),['Not tracked','<1 min','3 h4 of 6 timed','1.3 d','—']);
assert.equal(host.querySelector('meter').max,10);
scope.value='';scope.dispatchEvent(new w.Event('change'));
assert.equal(host.querySelector('meter').max,100);
const evidence={
 refined_only:{count:40,players:[{player_id:'1-8',name:'Scout'}]},
 raided_only:{count:10,players:[]},neither:{count:18,players:[]},
 unresolved:{count:2,players:[{player_id:'1-x',name:'Unknown'}]}
};
host.replaceChildren();
w.ConsoleGrowthActivation({host,node,cohort:{...cohort,ledger_unread:2,activation_gaps:evidence},weeks:[week]});
assert.deepEqual([...host.querySelectorAll('.activation-evidence summary')].map(el=>el.textContent),[
 'Refined, no raid recorded40','Neither milestone recorded18','Raided, no refinement recorded10','Insufficient records2'
]);
assert.equal(host.querySelector('.activation-evidence a').hash,'#lab/lookup/object/1-8');
assert.equal(host.querySelectorAll('.activation-evidence a').length,1);
assert.match(host.textContent,/Most recent joiners shown/);
const changeWeek=host.querySelector('select');
changeWeek.value=week.week;changeWeek.dispatchEvent(new w.Event('change'));
assert.equal(host.querySelector('.activation-evidence'),null);
const players=Array.from({length:33},(_,i)=>({player_id:'1-'+(i+1),name:'Scout '+(i+1),joined:'2026-11-15',outcome:i===32?'activated':'neither'}));
const outcomes={refined_only:{count:0},raided_only:{count:0},neither:{count:30},unresolved:{count:0}};
const full={joined:31,activated:1,activation_range:[2,33],activation_gaps:outcomes};
let inspected;
host.replaceChildren();
w.ConsoleGrowthActivation({host,node,cohort:full,players,inspectPlayer:(id,name)=>{inspected=[id,name];}});
host.querySelector('.activation-outcomes button').click();
const openGroup=host.querySelector('.activation-players');
assert.equal(openGroup.querySelector('li a').hash,'#lab/lookup/object/1-3');
assert.equal(openGroup.querySelectorAll('li').length,25);
[...openGroup.querySelectorAll('button')].find(b=>b.textContent==='Next players').click();
assert.equal(openGroup.querySelectorAll('li').length,5);
const field=openGroup.querySelector('input');field.value='Scout 32';field.dispatchEvent(new w.Event('input'));
openGroup.querySelector('li a').click();
assert.deepEqual(inspected,['1-32','Scout 32']);
assert.equal(field.value,'Scout 32');
assert.equal(w.location.hash,'#lab');
field.value='Scout 33';field.dispatchEvent(new w.Event('input'));
assert.match(openGroup.textContent,/No matching players/);
assert.match(host.querySelector('.activation-outcomes button:last-child').textContent,/Reached both milestones1/);
host.replaceChildren();
w.ConsoleGrowthActivation({host,node,cohort:full,players:[...players.slice(0,-1),players[30]]});
assert.match(host.textContent,/full player list does not match/);
assert.equal(host.querySelector('.activation-player-list'),null);
const services={growthTelemetry:async()=>({segments:[{label:'Players',pirate_cohorts:{windows:[cohort,{...cohort,days:30,joined:200,from:'2026-11-09'}],weeks:[]}}]})};w.ConsoleGrowth({host,services,node,button,current:()=>true});await tick();const period=host.querySelector('[aria-label="Join cohort window"]');assert.equal(period.value,'7');period.value='30';host.querySelector('form').dispatchEvent(new w.Event('submit',{cancelable:true}));await tick();assert.match(host.textContent,/Joined in the last 30 days/);assert.match(host.textContent,/Join dates from 2026-11-09/);assert.equal(host.querySelector('meter').max,200);assert.match(host.querySelector('.lab-stages li:nth-child(4)').textContent,/Referral attribution not recorded/);assert.match(host.querySelector('.lab-stages li:nth-child(5)').textContent,/Payment attribution not recorded/);
console.log('Growth activation: shared cohort denominators, independent milestones, zero timing, mutually exclusive incomplete groups, read-gap suppression and period selection passed.');dom.window.close();
