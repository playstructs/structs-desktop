import {JSDOM} from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const dom=new JSDOM('<main></main>',{runScripts:'outside-only'}),w=dom.window,d=w.document;
for(const file of ['growth-activation','lab'])w.eval(fs.readFileSync('frontend/console/'+file+'.js','utf8'));
const node=(tag,text,cls)=>Object.assign(d.createElement(tag),{textContent:text??'',className:cls||''});
const button=(label,fn)=>Object.assign(node('button',label),{onclick:fn});
const server={version:'tutorial-5',all:{started:100,signed_up:52},windows:[
  {days:7,started:0,signed_up:2},{days:30,started:null,signed_up:null}
],prior:{day:'2026-12-07',started:4,signed_up:3}};
const signup={steps:[
  {key:'signup.recovery_key',previous:null,next:'signup.finish',reached:40,skipped:0,dropped:6},
  {key:'signup.connect',next:'finish',reached:30,skipped:0,dropped:6},
  {key:'signup.wait',next:'finish',reached:1,skipped:0,dropped:1},
  {key:'signup.invalid',next:'finish',reached:1,skipped:0,dropped:9},
  {key:'signup.faq',previous:null,next:null,reached:0,skipped:0,dropped:null}
]};
const coverage={since:'2026-10-09',joined:20,tracked:13,guilds:[
  {guild:'0-1',joined:10,tracked:9},{guild:'0-2',joined:10,tracked:4}]};
const outcomes={recorded:{joined:8,activated:3,unresolved:2},unrecorded:{joined:2,activated:0,unresolved:2}};
const empty={joined:0,activated:0,unresolved:0};
const windows=[
  {days:7,joined:10,activated:3,tracked:8,signup_outcomes:outcomes},
  {days:30,joined:0,activated:0,tracked:0,signup_outcomes:{recorded:empty,unrecorded:empty}},
  {days:'all',joined:10,activated:3,tracked:8}
];
const cohorts={windows};
w.ConsoleGrowth({host:d.querySelector('main'),node,button,current:()=>true,services:{growthTelemetry:async()=>({segments:[{pirate_cohorts:cohorts,pirate_server:server,signup,coverage,shared_server:{guilds:3}}]})}});
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
const panel=()=>d.querySelector('.growth-acquisition').textContent;
await tick();assert.match(panel(),/Last 7 days/);assert.match(panel(),/Signup starts0Completed signups2/);assert.match(panel(),/across 3 guilds/);
async function period(value){d.querySelector('[aria-label="Join cohort window"]').value=value;d.querySelector('form').dispatchEvent(new w.Event('submit',{cancelable:true}));await tick();}
const groups=()=>[...d.querySelectorAll('.signup-outcomes tbody tr')].map(tr=>[...tr.cells].map(cell=>cell.textContent));
assert.deepEqual(groups(),[['Recorded','8','3 37.5% recorded','3','2'],['No record','2','0 Awaiting records','0','2']]);
assert.equal(d.querySelector('.signup-count'),null,'legacy aggregates stay readable');
const players=Array.from({length:12},(_,i)=>({player_id:'1-'+(100+i),name:'Pilot '+i,joined:'2026-12-08',
  signup_recorded:i<=8,outcome:i<=3?'activated':i<=6?'raided_only':'unresolved'}));
cohorts.activation_players=players;
windows[0].activation_range=[1,11];await period('7');
const open=(label)=>d.querySelector('.signup-count[aria-label="Show players: '+label+'"]');
open('Missing milestones · with a signup record').click();
const roster=()=>d.querySelector('.signup-outcomes .activation-players');
assert.deepEqual([...roster().querySelectorAll('li a')].map(a=>a.hash),['#lab/lookup/object/1-104','#lab/lookup/object/1-105','#lab/lookup/object/1-106']);
assert.match(roster().textContent,/Raided, no refinement recorded/);
open('Unresolved · without a signup record').click();
assert.deepEqual([...roster().querySelectorAll('li a')].map(a=>a.hash),['#lab/lookup/object/1-109','#lab/lookup/object/1-110']);
assert.equal(d.querySelectorAll('.signup-count[aria-expanded=true]').length,1);
open('Unresolved · without a signup record').click();assert.ok(roster().hidden);
for(const change of [{signup_recorded:undefined},{outcome:'neither'},{player_id:'1-102'}]){
 const original=players[1];players[1]={...original,...change};await period('7');
 assert.equal(d.querySelector('.signup-count'),null,'mismatched players are never attributed to a total');
 players[1]=original;
}
await period('30');assert.match(panel(),/No joiners in this window/);assert.match(panel(),/Full window unavailable/);assert.match(panel(),/Change since 2026-12-07/);assert.match(panel(),/Signup starts4Completed signups3/);
await period('all');assert.match(panel(),/All recorded sessions/);assert.match(panel(),/Signup starts100Completed signups52/);
assert.equal(d.querySelector('.signup-outcomes'),null);
assert.match(panel(),/Signup steps · all time/);
assert.match(panel(),/Recovery key400615%/);
assert.match(panel(),/FAQOptional step00——/);
assert.deepEqual([...d.querySelectorAll('.signup-dropoff li')].map(row=>row.textContent),['Recovery key → Finish · 6 of 40 sessions (15%)','Connect → Finish · 6 of 30 sessions (20%)','Wait → Finish · 1 of 1 session (100%)']);
const funnelRows=[...d.querySelectorAll('.growth-acquisition details tr')];
const recovery=funnelRows.find(row=>row.cells[0].textContent==='Recovery key');
const transition=d.querySelector('button[aria-label="Inspect signup transition from Recovery key to Finish"]');
transition.click();
assert.equal(recovery.closest('details').open,true);
assert.equal(d.activeElement,recovery.cells[0]);
assert.equal(recovery.querySelector('meter').value,6);
assert.equal(recovery.querySelector('meter').max,40);
assert.equal(recovery.cells[5].textContent,'Finish');
assert.equal(funnelRows.find(row=>row.cells[0].textContent==='Invalid').querySelector('meter'),null);
const order=d.querySelector('.growth-acquisition details select');
const ordered=()=>[...order.closest('details').querySelectorAll('tbody th')].map(cell=>cell.textContent);
for(const [value,first] of [['rate','Wait'],['count','Recovery key'],['steps','Recovery key']]){
 order.value=value;order.dispatchEvent(new w.Event('change'));assert.equal(ordered()[0],first);
 if(value==='rate')assert.deepEqual(ordered().slice(0,3),['Wait','Connect','Recovery key']);
}
assert.match(panel(),/Since 2026-10-09, 13 of 20 joiners had a recorded signup \(65%\)/);
const guildTable=d.querySelector('[aria-label="Signup coverage by guild"]');
assert.equal(guildTable.querySelector('tbody tr a').hash,'#lab/lookup/object/0-2');
assert.equal(guildTable.querySelector('tbody tr').cells[3].textContent,'6');
coverage.joined=0;coverage.tracked=0;coverage.guilds=[];await period('7');
assert.match(panel(),/no joiners were recorded/);
coverage.tracked=2;await period('7');assert.match(panel(),/Coverage unavailable/);
outcomes.unrecorded.unresolved=3;await period('7');assert.match(panel(),/Activation by signup record unavailable/);
dom.window.close();console.log('Signup readings: exact and partial windows, shared servers and independent zero counts passed.');
