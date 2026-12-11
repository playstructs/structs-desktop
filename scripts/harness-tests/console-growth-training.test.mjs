import {JSDOM} from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const dom=new JSDOM('<main></main>',{runScripts:'outside-only',url:'https://local.test/#lab'});
const w=dom.window,d=w.document;
for(const file of ['growth-training','lab'])w.eval(fs.readFileSync('frontend/console/'+file+'.js','utf8'));
const node=(tag,text,cls)=>Object.assign(d.createElement(tag),{textContent:text??'',className:cls??''});
const button=(label,click)=>Object.assign(node('button',label),{onclick:click});
const steps=Array.from({length:12},(_,i)=>({key:'tutorial.raid.step_'+i,reached:20-i,skipped:1,dropped:i===10?8:0,next:'next'}));
steps[0].dropped=9;
steps[11].dropped=null;steps[11].next=null;
const segment={key:'all',label:'Players',sessions:28,tutorial:{steps},dwell:{
  [steps[8].key]:{p50:0,p90:3,n:2},[steps[3].key]:{p50:125,p90:300,n:5},
  [steps[5].key]:{p50:660,n:0}
},run_comparison:[
  {run:'1',runs:12,completed:3,left:7,playing:2,time:{n:2,p50:84,p90:180}},
  {run:'unknown',runs:1,completed:0,left:0,playing:1,time:null}
]};
const services={growthTelemetry:async()=>({segments:[segment],idle_hours:168})};
w.ConsoleGrowth({host:d.querySelector('main'),current:()=>true,node,button,services});
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
await tick();
const panel=d.querySelector('.growth-training');panel.open=true;await tick();
const rows=()=>[...panel.querySelectorAll('tbody tr')];
const press=name=>[...panel.querySelectorAll('button')].find(b=>b.textContent===name).click();
const sort=value=>{const select=panel.querySelector('select');select.value=value;select.dispatchEvent(new w.Event('change'));};
assert.match(panel.textContent,/28 sampled signup sessions.*7 days/);
assert.equal(rows().length,8);assert.match(rows()[0].textContent,/Step 0.*9.*45%/);
sort('rate');assert.match(rows()[0].textContent,/Step 10.*80%/);
sort('median');assert.match(rows()[0].textContent,/Step 3.*2 min 5 s median.*P90 5 min 0 s · 5 timed/);
assert.match(rows()[1].textContent,/Step 8.*0 s median/);
press('Next');assert.match(panel.textContent,/9–12 of 12/);
const find=panel.querySelector('input');find.value='step_11';find.dispatchEvent(new w.Event('input'));
assert.equal(rows().length,1);assert.equal(rows()[0].cells[1].textContent,'—');
press('First and repeat runs');assert.match(rows()[0].textContent,/First run12 runs3 · 25%7 left · 2 playing.*2 timed/);
assert.match(rows()[1].textContent,/Run number unknown.*0%.*—/);
press('Training steps');assert.equal(rows().length,1);
panel.querySelector('input').value='no match';panel.querySelector('input').dispatchEvent(new w.Event('input'));
assert.equal(rows().length,0);assert.match(panel.textContent,/No matching/);
dom.window.close();console.log('Growth training: scoped counts, idle stops, sorting, paging, missing and zero timing, repeat runs and missing ordinals passed.');
