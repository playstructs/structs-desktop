import {JSDOM} from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const dom=new JSDOM('<main></main>',{runScripts:'outside-only'}),w=dom.window,d=w.document;
w.eval(fs.readFileSync('frontend/console/lab.js','utf8'));
const node=(tag,text,cls)=>Object.assign(d.createElement(tag),{textContent:text??'',className:cls||''});
const button=(label,fn)=>Object.assign(node('button',label),{onclick:fn});
const segment=(label,cohort)=>({label,pirate_cohorts:{weeks:[],windows:[{days:7,...cohort}]}});
let reads=0,lastFilters;
const services={growthTelemetry:async filters=>{reads++;lastFilters=filters;return {segments:[
  segment('First',{joined:12,activated:3,days_to_activate:0,ledger_unread:1,activity_unread:0}),
  segment('Second',{joined:0,activated:0}),segment('Incomplete',{joined:2,activated:3}),segment('Larger',{joined:100,activated:80}),segment('New',{joined:2,activated:0})
]};}};
w.location.hash='#lab/growth/retention';
w.ConsoleGrowth({host:d.querySelector('main'),node,button,services,current:()=>true});
await new Promise(resolve=>setTimeout(resolve,0));
assert.equal(d.activeElement.textContent,'Retention by join week');
const rows=d.querySelector('.growth-comparison').tBodies[0].rows;
assert.equal(rows[0].cells[3].textContent,'25%');assert.equal(rows[0].cells[5].textContent,'0 days');
assert.equal(rows[1].cells[3].textContent,'No joiners');assert.equal(rows[2].cells[3].textContent,'Unavailable');
rows[1].querySelector('button').click();
assert.equal(d.querySelector('.lab-segment h2').textContent,'Second');assert.equal(reads,1);
assert.equal(rows[0].querySelector('button').getAttribute('aria-pressed'),'false');
rows[2].querySelector('button').click();assert.match(d.querySelector('.lab-segment').textContent,/Activation: Unavailable/);
const order=d.querySelector('option[value="gap"]').parentElement;
const orderedNames=()=>[...rows].map(row=>row.cells[0].textContent);
order.value='gap';order.dispatchEvent(new w.Event('change'));
assert.deepEqual(orderedNames(),['Larger','First','New','Second','Incomplete']);
assert.equal(rows[0].cells[4].textContent,'20');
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
dom.window.close();console.log('Growth comparison: denominators, missing evidence and segment selection passed.');
