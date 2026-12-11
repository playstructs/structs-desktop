import {JSDOM} from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const dom=new JSDOM('<main></main>',{runScripts:'outside-only'}),w=dom.window,d=w.document;
for(const file of ['lab','command-syntax','growth-activation'])w.eval(fs.readFileSync('frontend/console/'+file+'.js','utf8'));
const node=(tag,text,cls)=>Object.assign(d.createElement(tag),{textContent:text??'',className:cls||''});
const button=(label,fn)=>Object.assign(node('button',label),{onclick:fn});
const segment=(label,cohort)=>({label,pirate_cohorts:{weeks:[],windows:[{days:7,...cohort}]}});
let reads=0,lastFilters;
const services={growthTelemetry:async filters=>{reads++;lastFilters=filters;return {segments:[
  segment('First',{joined:12,activated:3,days_to_activate:5/1440,timed:{days_to_activate:2},ledger_unread:1,activity_unread:0}),
  segment('Second',{joined:0,activated:0}),segment('Incomplete',{joined:2,activated:3}),segment('Larger',{joined:100,activated:80}),segment('New',{joined:2,activated:0})
]};}};
w.location.hash='#lab/growth/retention';
w.ConsoleGrowth({host:d.querySelector('main'),node,button,services,current:()=>true});
await new Promise(resolve=>setTimeout(resolve,0));
assert.equal(d.activeElement.textContent,'Retention by join week');
const table=d.querySelector('.growth-comparison');
assert.ok(d.querySelector('.lab-stages').compareDocumentPosition(table)&w.Node.DOCUMENT_POSITION_FOLLOWING);
assert.match(d.querySelector('.lab-stages li:nth-child(2)').textContent,/3 of 12 joiners.*Some play records are unread/);
const rows=table.tBodies[0].rows;
assert.equal(rows[0].cells[3].querySelector('meter').value,3);assert.equal(rows[0].cells[3].querySelector('meter').max,12);
assert.equal(rows[1].cells[3].querySelector('meter'),null);
assert.equal(rows[0].cells[3].textContent,'25%');assert.equal(rows[0].cells[5].textContent,'5 min2 of 3 timed');
assert.equal(rows[1].cells[3].textContent,'No joiners');assert.equal(rows[2].cells[3].textContent,'Unavailable');
rows[1].querySelector('button').focus();rows[1].querySelector('button').click();
assert.equal(d.activeElement,rows[1].querySelector('button'));
assert.equal(d.querySelector('.lab-segment h2').textContent,'Second');assert.equal(reads,1);
assert.equal(rows[0].querySelector('button').getAttribute('aria-pressed'),'false');
rows[2].querySelector('button').click();assert.match(d.querySelector('.lab-segment').textContent,/Activation: Unavailable/);
const order=d.querySelector('option[value="gap"]').parentElement;
const orderedNames=()=>[...rows].map(row=>row.cells[0].textContent);
order.value='gap';order.dispatchEvent(new w.Event('change'));
assert.deepEqual(orderedNames(),['Larger','First','New','Second','Incomplete']);
assert.equal(rows[0].cells[4].textContent,'20Breakdown unavailable');
order.value='rate';order.dispatchEvent(new w.Event('change'));
assert.deepEqual(orderedNames(),['New','First','Larger','Second','Incomplete']);
assert.equal(rows[4].querySelector('button').getAttribute('aria-pressed'),'true');
const period=d.querySelector('[aria-label="Join cohort window"]');
period.value='30';period.dispatchEvent(new w.Event('change'));
assert.equal(reads,1);assert.equal(d.querySelector('.lab-segment h2').textContent,'Incomplete');
assert.equal(d.querySelector('button[aria-pressed=true]').textContent,'Incomplete');
assert.equal(d.querySelector('option[value="gap"]').parentElement.value,'rate');
const stages=d.querySelector('.lab-stages');
assert.equal(stages.querySelectorAll('button').length,3);
for(const [stage,detail] of [['acquisition','Acquisition · signup sessions'],['activation','Activation · joined in the last 30 days'],['retention','Retention by join week']]){
  stages.querySelector('[aria-label="View '+stage+' details"]').click();
  assert.equal(d.activeElement.textContent,detail);
}
const guild=d.querySelector('[aria-label="Guild filter"]');
guild.value='0-17';
const action=label=>[...d.querySelectorAll('button')].find(b=>b.textContent===label);
action('Refresh').click();await new Promise(resolve=>setTimeout(resolve,0));
assert.equal(lastFilters.guild,null);
assert.equal(d.querySelector('.lab-segment h2').textContent,'Incomplete');
action('Apply filters').click();await new Promise(resolve=>setTimeout(resolve,0));
assert.equal(lastFilters.guild,'0-17');
action('Larger').click();
w.ConsoleGrowth({host:d.querySelector('main'),node,button,services,current:()=>true});
await new Promise(resolve=>setTimeout(resolve,0));
assert.equal(d.querySelector('[aria-label="Guild filter"]').value,'0-17');
assert.equal(d.querySelector('[aria-label="Join cohort window"]').value,'30');
assert.equal(d.querySelector('option[value="rate"]').parentElement.value,'rate');
assert.equal(d.querySelector('.lab-segment h2').textContent,'Larger');
let command;
Object.defineProperty(w.navigator,'clipboard',{value:{writeText:async value=>{command=value;}}});
d.querySelector('[aria-label="Guild filter"]').value='0-9'; // An unapplied edit is outside the copied view.
await action('Copy view for ⌘K').onclick();
const target=w.ConsoleCommandSyntax.parse(command);
assert.equal(target.hash,'#lab/growth/view/0-17/combined/players/30/0/rate/Larger');
w.location.hash=target.hash;
w.eval(fs.readFileSync('frontend/console/lab.js','utf8')); // Fresh window state.
w.ConsoleGrowth({host:d.querySelector('main'),node,button,services,current:()=>true});
await new Promise(resolve=>setTimeout(resolve,0));
assert.equal(lastFilters.guild,'0-17');assert.equal(d.querySelector('.lab-segment h2').textContent,'Larger');
assert.equal(d.querySelector('[aria-label="Join cohort window"]').value,'30');
assert.equal(d.querySelector('option[value="rate"]').parentElement.value,'rate');
w.location.hash=target.hash.replace(/Larger$/,'Vanished');
w.ConsoleGrowth({host:d.querySelector('main'),node,button,services,current:()=>true});
await new Promise(resolve=>setTimeout(resolve,0));
assert.match(d.body.textContent,/Cohort Vanished is unavailable/);assert.equal(d.querySelector('.lab-stages'),null);
action('First').click();assert.ok(d.querySelector('.lab-stages'));
assert.equal(w.ConsoleCommandSyntax.parse(command.replace(/Larger$/,'%0A')),null);
// Read the existing native training groups and keep their stable keys in shared views.
const trainingKeys=['finished','quit','skipped','none'];
services.growthTelemetry=async filters=>{
  lastFilters=filters;
  return {segments:trainingKeys.map((key,index)=>{
    const group={...segment(key,{days:30,joined:5,activated:index}),key};
    if(index===2)group.pirate_cohorts.weeks=[{week:'2026-11-09',joined:5,retained_w1:2}];
    return group;
  })};
};
const comparison=d.querySelector('[aria-label="Comparison"]');
comparison.value='tutorial';
action('Apply filters').click();
await new Promise(resolve=>setTimeout(resolve,0));
assert.equal(lastFilters.compare,'tutorial');
assert.equal(lastFilters.guild,'0-17');
assert.match(d.querySelector('.growth-comparison').textContent,/Completed training/);
action('Offered without starting').click();
assert.equal(d.querySelector('.lab-segment h2').textContent,'Offered without starting');
assert.match(d.querySelector('.lab-stages').textContent,/2 of 5 joiners/);
action('View retention for Offered without starting').click();
assert.equal(d.activeElement.textContent,'Retention by join week');
await action('Copy view for ⌘K').onclick();
const trainingRoute=w.ConsoleCommandSyntax.parse(command);
assert.equal(trainingRoute.label,'Open growth view · Offered without starting');
assert.match(trainingRoute.hash,/0-17\/tutorial\/players\/30\/0\/rate\/skipped$/);
w.location.hash=trainingRoute.hash;
w.ConsoleGrowth({host:d.querySelector('main'),node,button,services,current:()=>true});
await new Promise(resolve=>setTimeout(resolve,0));
assert.equal(d.querySelector('[aria-label="Comparison"]').value,'tutorial');
assert.equal(d.querySelector('button[aria-pressed=true]').textContent,'Offered without starting');
action('No training record').click();
assert.ok(action('View retention for No training record').hidden);
assert.equal(d.querySelector('.lab-segment h2').textContent,'No training record');
// Read the selected window's outcome partition even when both sources failed for the same players.
const outcomes=(neither,unknown)=>Object.fromEntries(Object.entries({
  refined_only:0,raided_only:0,neither,unresolved:unknown
}).map(([key,count])=>[key,{count}]));
services.growthTelemetry=async()=>({segments:[
  segment('Partial',{days:30,joined:8,activated:2,activation_gaps:outcomes(1,5),ledger_unread:5,activity_unread:5}),
  segment('Measured',{days:30,joined:8,activated:2,activation_gaps:outcomes(6,0)}),
  segment('Awaiting',{days:30,joined:10,activated:0,activation_gaps:outcomes(0,10)}),
  segment('Broken',{days:30,joined:10,activated:0,activation_gaps:outcomes(20,0)})
]});
w.location.hash='#lab/growth/view/all/combined/players/30/0/incomplete/Partial';
w.ConsoleGrowth({host:d.querySelector('main'),node,button,services,current:()=>true});
await new Promise(resolve=>setTimeout(resolve,0));
const currentRows=[...d.querySelectorAll('.growth-comparison tbody tr')];
assert.deepEqual(currentRows.map(row=>row.cells[0].textContent),['Measured','Partial','Awaiting','Broken']);
assert.match(d.querySelector('.lab-stages').textContent,/25% recorded.*5 unresolved/);
assert.equal(currentRows[2].cells[3].textContent,'Awaiting records');
assert.equal(currentRows[2].querySelector('meter'),null);
assert.match(currentRows[3].cells[4].textContent,/Breakdown unavailable/);
d.querySelector('[aria-label="Inspect unresolved activation for Awaiting"]').click();
assert.equal(d.querySelector('.lab-segment h2').textContent,'Awaiting');
assert.equal(d.activeElement.dataset.outcome,'unresolved');
assert.equal(d.activeElement.parentElement.open,true);
assert.equal(d.querySelector('.activation-milestones tbody tr:last-child td:nth-child(3)').textContent,'Awaiting records');
assert.match(d.querySelector('.lab-stages li:nth-child(2)').textContent,/Awaiting records/);
await action('Copy view for ⌘K').onclick();
assert.match(w.ConsoleCommandSyntax.parse(command).hash,/incomplete\/Awaiting$/);
services.growthTelemetry=async()=>({segments:[
  segment('Rare',{days:30,joined:3000,activated:1}),segment('Nearly all',{days:30,joined:3000,activated:2999}),
  segment('None',{days:30,joined:3000,activated:0}),segment('All',{days:30,joined:3000,activated:3000})
]});
w.location.hash='#lab';
w.ConsoleGrowth({host:d.querySelector('main'),node,button,services,current:()=>true});
await new Promise(resolve=>setTimeout(resolve,0));
const rates=Object.fromEntries([...d.querySelectorAll('.growth-comparison tbody tr')].map(row=>[row.cells[0].textContent,row.cells[3].textContent]));
assert.deepEqual(rates,{Rare:'<1%','Nearly all':'>99%',None:'0%',All:'100%'});
const previous=d.querySelector('.lab-stages');
services.growthTelemetry=async()=>{throw Error('Offline');};
action('Refresh').click();await new Promise(resolve=>setTimeout(resolve,0));
assert.equal(d.querySelector('.lab-stages'),previous);
assert.match(d.querySelector('main').textContent,/Showing the previous reading. Offline/);
d.querySelector('[aria-label="Guild filter"]').value='0-31';
action('Apply filters').click();await new Promise(resolve=>setTimeout(resolve,0));
assert.equal(d.querySelector('.lab-stages'),null);
assert.match(d.querySelector('main').textContent,/Growth telemetry unavailable. Offline/);
dom.window.close();console.log('Growth comparison: denominators, missing evidence and segment selection passed.');
