import {JSDOM} from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const dom=new JSDOM('<main></main>',{runScripts:'outside-only'}),w=dom.window,d=w.document;
w.eval(fs.readFileSync('frontend/units.js','utf8'));
for(const file of ['energy','energy-market'])w.eval(fs.readFileSync(`frontend/console/${file}.js`,'utf8'));
const node=(tag,text)=>{const n=d.createElement(tag);if(text!=null)n.textContent=text;return n;},button=(label,fn)=>{const n=node('button',label);n.onclick=fn;return n;},host=d.querySelector('main'),tick=()=>new Promise(r=>setTimeout(r,0));
let details,fail=false,resolve;
const services={energyMarket:async()=>{if(fail)throw Error('Network unavailable');return {providers:[{id:'10-1',title:'North Ring',policy:'guildMarket',owner:{id:'1-4'},provider:{capacity_min:1000,capacity_max:1e6,alpha_per_kw_day:null,rate_amount:2,rate_denom:'ualpha'}}]};},energyAgreements:async player=>({player,height:20,bought:[{id:'11-1',capacity:1000,active:true,end_block:30,allocation_id:'6-7',provider_id:'10-1'}],sold:[{id:'11-2',counterparty:'1-5',allocation_id:'4-9'}]})};
const mount=marketSection=>w.ConsoleEnergyMarket({marketSection,host,services,node,button,current:()=>true,player:'1-2',inspect:(title,render)=>{details=node('div');render(details);}});
mount('agreements');await tick();assert.equal(d.activeElement.getAttribute('aria-label'),'Your agreements');assert.match(host.textContent,/1 W – 1 kW/);assert.match(host.textContent,/Guild permission/);assert.match(host.textContent,/Rented supply/);assert.match(host.textContent,/11-1Unavailable1 WActive30/);assert.match(host.textContent,/current provider rates/);
for(const [kind,id] of [['allocation','6-7'],['provider','10-1'],['player','1-5']]){
  assert.equal(host.querySelector('a[aria-label="Inspect '+kind+' '+id+'"]').hash,'#lab/lookup/object/'+id);
}
assert.equal(host.querySelector('a[href$="/4-9"]'),null);
[...d.querySelectorAll('button')].find(b=>b.textContent==='Terms').click();assert.match(details.textContent,/2 ualpha \/ mW \/ block/);
const input=d.querySelector('input');input.value='missing';input.dispatchEvent(new w.Event('input'));assert.match(host.textContent,/No offers match/);
fail=true;[...d.querySelectorAll('button')].find(b=>b.textContent==='Refresh offers').click();await tick();assert.match(host.textContent,/Offers unavailable/);assert.match(host.textContent,/11-1/);
services.energyAgreements=async player=>({player,height:20,bought:[],sold:[],sales_complete:false});
mount();await tick();
assert.match(host.textContent,/Sold capacitySome provider owners are unavailable/);
assert.doesNotMatch(host.textContent,/Sold capacityNo agreements/);
const offer=(id,max,rate)=>({id,title:id,policy:'openMarket',provider:{capacity_min:1,capacity_max:max,duration_min:5,duration_max:10,rate_amount:rate,rate_denom:'ualpha'}});
services.energyMarket=async()=>({providers:[offer('10-2',5000,2),offer('10-3',10000,1),offer('10-4',200,1),offer('10-5',5000,null),{...offer('10-6',5000,0),provider:{...offer('10-6',5000,0).provider,rate_denom:'zcoin'}}]});
mount('compare');await tick();assert.ok(d.querySelector('details').open);assert.equal(d.activeElement,d.querySelector('details input'));
const form=d.querySelector('details form'),[power,blocks]=form.querySelectorAll('input');
power.value='2 W';blocks.value=10;form.dispatchEvent(new w.Event('submit',{cancelable:true}));
const comparison=d.querySelector('table').textContent;
assert.match(comparison,/40,000 ualpha/);assert.match(comparison,/20,000 ualpha/);assert.doesNotMatch(comparison,/10-4/);
const offers=[...d.querySelector('table tbody').rows];
assert.deepEqual(offers.map(row=>row.querySelector('strong').textContent),['10-3','10-2','10-6','10-5']);
assert.match(offers[2].textContent,/0 zcoin/);
assert.match(offers[3].textContent,/Quote unavailable/);
let draft;w.ConsoleEnergyRental=plan=>{draft=plan.draft;};
[...d.querySelectorAll('button')].find(b=>b.textContent==='Review rental').click();
assert.equal(draft.capacity,'2 W');assert.equal(draft.duration,10);
services.energyAgreements=async player=>({player,height:100,bought:[
  {id:'11-1',active:true,capacity:4000,end_block:121},{id:'11-2',active:true,capacity:2000,end_block:104},
  {id:'11-3',active:true,capacity:1000,end_block:104},{id:'11-4',active:false,capacity:9500,end_block:99}
],sold:[{id:'11-5',active:true,capacity:1500,end_block:100}]});
mount();await tick();
assert.match(host.textContent,/Next expiry · in 4 blocks · 3 W across 2 agreements at block 104/);
assert.match(host.textContent,/Next expiry · at the observed block/);
const expiry=[...d.querySelectorAll('button')].find(b=>b.textContent==='Show next expiry only');
expiry.click();assert.equal(d.querySelector('a[aria-label="Inspect agreement 11-1"]'),null);
assert.ok(d.querySelector('a[aria-label="Inspect agreement 11-3"]'));
assert.ok(d.querySelector('a[aria-label="Inspect agreement 11-5"]'));
expiry.click();assert.ok(d.querySelector('a[aria-label="Inspect agreement 11-1"]'));
[...d.querySelectorAll('button')].find(b=>b.textContent==='Compare replacement supply').click();
const [requested,term]=d.querySelectorAll('details form input');assert.equal(requested.value,'3000');
assert.equal(term.value,'');assert.equal(d.activeElement,term);
term.value='6';term.form.dispatchEvent(new w.Event('submit',{cancelable:true}));
assert.match(d.querySelector('table').textContent,/18,000 ualpha/);
services.energyMarket=()=>new Promise(r=>resolve=r);mount();host.replaceChildren(node('p','Another view'));resolve({providers:[]});await tick();assert.equal(host.textContent,'Another view');
console.log('Energy market: native units, unpriced terms, access, filtering, independent failures and detached-view isolation passed.');dom.window.close();
