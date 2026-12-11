import {JSDOM} from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';

const dom=new JSDOM('<main></main><aside></aside>',{runScripts:'outside-only'});
const w=dom.window,d=w.document,host=d.querySelector('main'),inspector=d.querySelector('aside');
for(const name of ['energy','agreement-supply','energy-market'])w.eval(fs.readFileSync('frontend/console/'+name+'.js','utf8'));
const node=(tag,text,cls)=>{const n=d.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
const button=(text,fn)=>Object.assign(node('button',text),{onclick:fn});
const tick=()=>new Promise(r=>setTimeout(r,0));
const row=(n,end,capacity)=>({id:'11-'+n,allocation_id:'6-'+n,end_block:end,active:true,capacity});
let bought=[row(1,110,4000),row(2,130,3000),row(3,130,3000),row(4,140,null)];
let quoteHeight=102,hold,delay=false;
const deltas=[];
const services={
  energyAgreements:async player=>({player,height:100,bought,sold:[row(7,130,8000)]}),
  energyMarket:async()=>({providers:[]}),
  objectRecords:async ids=>{
    const records=bought.flatMap(r=>[
      {id:r.id,height:101,record:{Agreement:{id:r.id,allocationId:r.allocation_id,startBlock:90,endBlock:r.end_block}}},
      {id:r.allocation_id,height:101,record:{Allocation:{id:r.allocation_id,destinationId:'4-2'},gridAttributes:{power:r.capacity}}}
    ]).filter(r=>ids.includes(r.id));
    if(delay){delay=false;await new Promise(r=>{hold=r;});}
    return {records};
  },
  contributionEstimate:async(station,delta)=>{deltas.push(delta);return {station,current_mw:12000,projected_mw:12000+delta,connections:2,height:quoteHeight};}
};
w.ConsoleContributionPlayers=()=>{};
w.ConsoleEnergyMarket({host,services,node,button,inspect:(_,render)=>{inspector.replaceChildren();render(inspector,()=>true);},player:'1-9',current:()=>true});
await tick();
const choose=end=>host.querySelector('[aria-label="Review rented supply at block '+end+'"]');
const schedule=host.querySelector('.expiry-schedule table');
assert.deepEqual([...schedule.rows].slice(1).map(tr=>[...tr.cells].map(c=>c.textContent)),[
  ['110','1','4 W','Unavailable'],['130','2','6 W','Unavailable'],['140','1','Unavailable','0 mW']
]);
const order=()=>host.querySelector('[aria-label="Rented supply expiry order"]');
order().value='capacity';order().dispatchEvent(new w.Event('change'));
assert.deepEqual([...host.querySelectorAll('.expiry-schedule tbody tr')].map(row=>row.cells[0].textContent),['130','110','140']);
choose(130).click();
assert.equal(host.querySelector('[aria-label="Inspect agreement 11-1"]'),null);
assert.ok(host.querySelector('[aria-label="Inspect agreement 11-7"]'));
assert.ok(host.querySelector('[aria-label="Inspect agreement 11-2"]'));
assert.match(d.activeElement.textContent,/Selected expiry/);
[...host.querySelectorAll('button')].find(b=>b.textContent==='Replace capacity ending at this block').click();
assert.equal(host.querySelector('details form input').value,'6000');
const launch=()=>host.querySelector('[aria-label="Trace rented supply through block 130"]').click();
launch();await tick();
assert.deepEqual(deltas,[-10000]);assert.match(inspector.textContent,/3 of 3 agreement routes verified/);
assert.match(inspector.textContent,/ends at 110/);
const scope=()=>inspector.querySelector('select');
function changeScope(value){scope().value=value;scope().dispatchEvent(new w.Event('change'));}
changeScope('at');await tick();
assert.deepEqual(deltas,[-10000,-6000]);assert.match(inspector.textContent,/2 of 2 agreement routes verified/);
quoteHeight=111;changeScope('through');await tick();assert.match(inspector.textContent,/comparable station reading is unavailable/);
changeScope('at');await tick();assert.match(inspector.textContent,/Without verified allocations6 W/);
delay=true;changeScope('through');await tick();changeScope('at');await tick();
const count=deltas.length;hold();await tick();assert.equal(deltas.length,count);assert.equal(scope().value,'at');
bought=[row(1,110,4000),row(2,150,6000)];
[...host.querySelectorAll('button')].find(b=>b.textContent==='Refresh agreements').click();await tick();
assert.match(host.textContent,/130 is no longer listed/);
assert.ok(host.querySelector('[aria-label="Inspect agreement 11-2"]'));
assert.ok(choose(110));assert.ok(!choose(130));
bought=Array.from({length:30},(_,i)=>row(i+10,200+i,1000));
bought.push({...row(90,250,36000),active:false,start_block:210});
const refresh=()=>[...host.querySelectorAll('button')].find(b=>b.textContent==='Refresh agreements').click();
refresh();await tick();
const page=host.querySelector('[aria-label="Rented supply expiry schedule page"]');
assert.equal(page.options.length,2);assert.equal(choose(229),null);
page.value='1';page.dispatchEvent(new w.Event('change'));
assert.ok(choose(229));assert.equal(choose(250),null);choose(229).click();
refresh();await tick();assert.match(host.textContent,/Selected expiry · in 129 blocks/);
assert.equal(host.querySelector('[aria-label="Inspect agreement 11-10"]'),null);
dom.window.close();
console.log('Expiry schedules preserve sides, unknown capacity and selected-block scope; cumulative traces enforce common observation periods.');
