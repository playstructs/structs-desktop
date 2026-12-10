import {JSDOM} from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const dom=new JSDOM('<main></main>',{runScripts:'outside-only'}),w=dom.window,d=w.document;
w.eval(fs.readFileSync('frontend/console/lab.js','utf8'));
const node=(tag,text,cls)=>Object.assign(d.createElement(tag),{textContent:text??'',className:cls||''});
const button=(label,fn)=>Object.assign(node('button',label),{onclick:fn});
const segment=(label,cohort)=>({label,pirate_cohorts:{weeks:[],windows:[{days:7,...cohort}]}});
let reads=0;
const services={growthTelemetry:async()=>{reads++;return {segments:[
  segment('First',{joined:12,activated:3,days_to_activate:0,ledger_unread:1,activity_unread:0}),
  segment('Second',{joined:0,activated:0}),segment('Incomplete',{joined:2,activated:3})
]};}};
w.ConsoleGrowth({host:d.querySelector('main'),node,button,services,current:()=>true});
await new Promise(resolve=>setTimeout(resolve,0));
const rows=d.querySelector('.growth-comparison').tBodies[0].rows;
assert.equal(rows[0].cells[3].textContent,'25%');assert.equal(rows[0].cells[4].textContent,'0 days');
assert.equal(rows[1].cells[3].textContent,'No joiners');assert.equal(rows[2].cells[3].textContent,'Unavailable');
rows[1].querySelector('button').click();
assert.equal(d.querySelector('.lab-segment h2').textContent,'Second');assert.equal(reads,1);
assert.equal(rows[0].querySelector('button').getAttribute('aria-pressed'),'false');
rows[2].querySelector('button').click();assert.match(d.querySelector('.lab-segment').textContent,/Activation: Unavailable/);
const period=d.querySelector('[aria-label="Join cohort window"]');
period.value='30';period.dispatchEvent(new w.Event('change'));
assert.equal(reads,1);assert.equal(d.querySelector('.lab-segment h2').textContent,'Incomplete');
assert.equal(d.querySelector('button[aria-pressed=true]').textContent,'Incomplete');
const stages=d.querySelector('.lab-stages');
assert.equal(stages.querySelectorAll('button').length,3);
for(const [stage,detail] of [['acquisition','Acquisition · signup sessions'],['activation','Activation · joined in the last 30 days'],['retention','Retention by join week']]){
  stages.querySelector('[aria-label="View '+stage+' details"]').click();
  assert.equal(d.activeElement.textContent,detail);
}
dom.window.close();console.log('Growth comparison: denominators, missing evidence and segment selection passed.');
