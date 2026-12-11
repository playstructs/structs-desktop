import {JSDOM} from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const dom=new JSDOM('<main></main>',{runScripts:'outside-only',url:'http://console.test'}),w=dom.window,d=w.document;
w.eval(fs.readFileSync('frontend/units.js','utf8'));
for(const file of ['transfers','energy','energy-rental','services'])w.eval(fs.readFileSync(`frontend/console/${file}.js`,'utf8'));
const node=(tag,text)=>{const n=d.createElement(tag);if(text!=null)n.textContent=text;return n;},button=(label,fn)=>{const n=node('button',label);n.onclick=fn;return n;},host=d.querySelector('main'),tick=()=>new Promise(r=>setTimeout(r,0)),click=label=>[...d.querySelectorAll('button')].find(b=>b.textContent===label).click();
let writes=0,result={ok:true,connected:false,agreement_id:'11-1'};
const offer={id:'10-1',policy:'openMarket',provider:{capacity_min:1000,capacity_max:2000,duration_min:10,duration_max:20,rate_amount:2,rate_denom:'ualpha'}};
const services={energyAgreements:async player=>({player,bought:[{provider_id:'10-1',id:'11-1',allocation_id:'6-8',capacity:1000},{provider_id:'10-2',id:'11-2'}]}),energy:async()=>({player_id:'1-1',substation:{id:'4-1'}}),rentEnergy:async plan=>{writes++;assert.equal(plan.capacity,1000);assert.equal(plan.substation,'4-1');return result;}};
function mount(){w.ConsoleEnergyRental({offer,player:'1-1',services,node,button,inspect:(title,render)=>{host.replaceChildren();render(host,()=>true);}});}
for(const upper of [undefined,null,false,' ',999,Number.MAX_SAFE_INTEGER+1]){
  offer.provider.capacity_max=upper;mount();
  assert.match(host.textContent,/Published rental limits are unavailable/);
  assert.ok(host.querySelector('form').hidden);
}
offer.provider.capacity_max=2000;
for(const invalid of ['', ' ', false]){
  offer.provider.rate_amount=invalid;mount();click('Review rental');await tick();
  assert.match(host.textContent,/quoted rate cannot be verified/);
  assert.doesNotMatch(host.textContent,/Rent and connect/);
}
offer.provider.rate_amount=0;mount();click('Review rental');await tick();assert.match(host.textContent,/0 ualpha/);
offer.provider.rate_amount=2;
mount();d.querySelector('input').value=999;d.querySelector('form').dispatchEvent(new w.Event('submit',{cancelable:true}));await tick();assert.match(host.textContent,/within the published/);assert.equal(writes,0);
d.querySelector('input').value='1 W';click('Review rental');await tick();click('Edit');assert.equal(d.querySelector('input').value,'1 W');click('Review rental');await tick();assert.match(host.textContent,/0\.02 Alpha \(20,000 ualpha\)/);assert.match(host.textContent,/4-1/);click('Rent and connect');click('Rent and connect');await tick();assert.equal(writes,1);assert.match(host.textContent,/not connected yet/);click('Check agreements for 10-1');await tick();assert.ok(host.querySelector('a[href="#lab/lookup/object/6-8"]'));assert.equal(host.querySelector('a[href="#lab/lookup/object/11-2"]'),null);assert.equal(writes,1);mount();assert.match(host.textContent,/previous rental needs checking/);click('I checked agreements — start a new review');click('Review rental');await tick();result={ok:true,connected:true,agreement_id:'11-3',allocation_id:'6-9',substation_id:'4-1'};click('Rent and connect');await tick();assert.equal(w.localStorage.length,0);assert.match(host.textContent,/Rental connected/);
for(const id of ['11-3','6-9','4-1'])assert.ok(host.querySelector('a[href="#lab/lookup/object/'+id+'"]'));
assert.equal([...host.querySelectorAll('button')].some(b=>b.textContent==='Rent and connect'),false);
result={ok:true,connected:null,agreement_id:'11-4',allocation_id:'6-10',substation_id:'4-1',note:'Agreement opened. Could not confirm the allocation connection: timed out'};
mount();click('Review rental');await tick();click('Rent and connect');await tick();
function checkReceipt(){
  assert.match(host.textContent,/Could not confirm the allocation connection: timed out/);
  for(const id of ['11-4','6-10','4-1'])assert.ok(host.querySelector('a[href="#lab/lookup/object/'+id+'"]'));
}
checkReceipt();mount();checkReceipt();assert.equal(writes,3);
click('I checked agreements — start a new review');
const readEnergy=services.energy;let resolveDestination;
services.energy=()=>new Promise(resolve=>resolveDestination=resolve);
mount();click('Review rental');
assert.ok([...host.querySelectorAll('input')].every(input=>input.readOnly));
resolveDestination({player_id:'1-1'});await tick();
assert.ok([...host.querySelectorAll('input')].every(input=>!input.readOnly));
services.energy=readEnergy;
let account='1-2',terms={...offer.provider},calls=[];
w.__TAURI__={core:{invoke:async(cmd,args)=>{calls.push(cmd);if(cmd==='terminal_energy')return {player_id:account,substation:{id:'4-1'}};if(cmd==='terminal_market')return {providers:[{...offer,provider:terms}]};return {ok:true};}}};
const plan={player:'1-1',substation:'4-1',provider:'10-1',capacity:1000,duration:10,terms:offer.provider};
await assert.rejects(w.ConsoleServices.rentEnergy(plan),/Account or destination/);account='1-1';terms.rate_amount=3;await assert.rejects(w.ConsoleServices.rentEnergy(plan),/terms changed/);assert.ok(!calls.includes('mcp_energy_rent'));terms.rate_amount=2;await w.ConsoleServices.rentEnergy(plan);assert.equal(calls.at(-1),'mcp_energy_rent');
services.rentEnergy=w.ConsoleServices.rentEnergy.bind(w.ConsoleServices);
services.energyMarket=w.ConsoleServices.energyMarket.bind(w.ConsoleServices);
mount();d.querySelector('input').value='1 W';click('Review rental');await tick();
terms.rate_amount=3;const previousWrites=calls.filter(c=>c==='mcp_energy_rent').length;
click('Rent and connect');await tick();
assert.match(host.textContent,/Rental not submitted/);assert.equal(w.localStorage.length,0);
click('Review current offer');await tick();assert.equal(d.querySelector('input').value,'1 W');
click('Review rental');await tick();assert.match(host.textContent,/30,000 ualpha/);
assert.equal(calls.filter(c=>c==='mcp_energy_rent').length,previousWrites);
console.log('Energy rental: bounded inputs, exact payment estimate, destination review, single submission, unresolved connection recovery and changed-account/terms refusal passed.');dom.window.close();
