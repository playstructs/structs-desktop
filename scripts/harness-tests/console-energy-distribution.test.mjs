import {JSDOM} from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const dom=new JSDOM('<main></main>',{runScripts:'outside-only',url:'http://console.test'}),w=dom.window,d=w.document;
w.eval(fs.readFileSync('frontend/units.js','utf8'));
for(const f of ['energy','energy-station','contribution-players','energy-distribution','services'])w.eval(fs.readFileSync(`frontend/console/${f}.js`,'utf8'));
const node=(tag,text)=>{const n=d.createElement(tag);if(text!=null)n.textContent=text;return n;},button=(label,fn)=>{const n=node('button',label);n.onclick=fn;return n;},host=d.querySelector('main'),tick=()=>new Promise(r=>setTimeout(r,0)),click=label=>[...d.querySelectorAll('button')].find(b=>b.textContent===label&&!b.closest('form[hidden]')).click();
let plan,writes=0,failure=false;
const snapshot={player_id:'1-1',own_mw:1000000,load_mw:200000,headroom_mw:400000,destinations:[{id:'4-7',key:'guild',connections:10,sharing:{allocation_id:'6-3',power_mw:200000}}]};
const projection={station:'4-7',connections:'10',cap_mw:'0',current_mw:'200000',projected_mw:'209000',height:450};
const changes=[];
const services={contributionEstimate:async(id,change)=>{changes.push([id,change]);return projection;},energy:async()=>snapshot,distributeEnergy:async p=>{writes++;plan=p;if(failure)throw Error('Connection lost');return p.additional?{ok:true,power_mw:300000,allocation_id:"6-3"}:{ok:true,stopped:"6-3"};}};
function mount(destination){w.ConsoleDistribution({destination,services,node,button,player:'1-1',inspect:(title,render)=>{host.replaceChildren();render(host,()=>true);}});}
mount('4-99');await tick();assert.match(host.textContent,/4-99 is no longer/);assert.equal(host.querySelector('form'),null);
snapshot.destinations.unshift({id:'4-8',key:'mine',connections:2});mount('4-7');await tick();assert.equal(d.querySelector('select').value,'4-7');snapshot.destinations.shift();for(const entry of ['0.0001 W','9007199254740993 mW','2,5 kW','-1 W']){
  d.querySelector('input').value=entry;click('Review addition');assert.equal(host.querySelector('form').hidden,false);assert.equal(writes,0);
}
d.querySelector('input').value='0.1 kW';click('Review addition');assert.match(host.textContent,/Your projected balance300 W headroom/);assert.match(host.textContent,/300 W/);await tick();assert.match(host.textContent,/9 W more per connection/);assert.deepEqual(changes.at(-1),['4-7',100000]);click('Add power');click('Add power');await tick();assert.equal(writes,1);assert.equal(plan.additional,100000);assert.equal(plan.destination,'4-7');assert.equal(w.localStorage.length,0);
assert.equal(d.activeElement.textContent,'Contribution updated');
assert.match(host.textContent,/Recorded contribution 300 W · Station 4-7/);
assert.ok(host.querySelector('a[href="#lab/lookup/object/6-3"]'));
assert.ok(host.querySelector('a[href="#armada/station/4-7/affected"]'));
services.objectRecords=async()=>({records:[]});
click('Check station supply');await tick();assert.match(host.textContent,/No matching station record/);
services.objectRecords=async()=>({records:[{id:'4-7',height:451,record:{Substation:{id:'4-7'},gridAttributes:{capacity:'2000000',connectionCount:10,connectionCapacity:200000}}}]});
click('Check station supply');await tick();assert.match(host.textContent,/Supply 2 kW · Share per connection 200 W · Connections 10/);
assert.match(host.textContent,/reviewed estimate was 209 W/);
assert.equal(writes,1);
mount();await tick();d.querySelector('input').value=500000;click('Review addition');assert.match(host.textContent,/Your projected balance100 W shortfall/);click('Edit');click('Stop contribution');assert.match(host.textContent,/Your projected balance600 W headroom/);assert.match(host.textContent,/Remove allocation 6-3/);failure=true;click('Stop contribution');await tick();assert.equal(plan.additional,0);assert.ok(host.querySelector('a[href="#lab/lookup/object/6-3"]'));mount();await tick();assert.match(host.textContent,/previous distribution change needs checking/);assert.equal(host.querySelector('a').hash,'#energy/station/4-7');
click('I checked the allocation — continue');await tick();failure=false;
click('Stop contribution');click('Stop contribution');await tick();
assert.match(host.textContent,/Removed allocation 6-3 · Station 4-7/);
assert.equal(host.querySelector('a[href="#lab/lookup/object/6-3"]'),null);
assert.deepEqual(changes.at(-1),['4-7',-200000]);
snapshot.substation={id:'4-7'};snapshot.shared_mw=250000;snapshot.rented_mw=50000;
Object.assign(projection,{current_mw:'300000',cap_mw:'301000',projected_mw:'301000'});
mount('4-7');await tick();d.querySelector('input').value='25 W';click('Review addition');await tick();
assert.match(host.textContent,/1 W more per connection/);
assert.match(host.textContent,/reaches the per-player cap/);
assert.match(host.textContent,/Your projected balance376 W headroom/);
click('Edit');projection.projected_mw='280000';click('Stop contribution');await tick();
assert.match(host.textContent,/20 W less per connection/);
assert.match(host.textContent,/Your projected balance580 W headroom/);
click('Edit');projection.connections='0';click('Stop contribution');await tick();
assert.match(host.textContent,/No players connected/);
assert.match(host.textContent,/Your projected balanceUnavailable/);
click('Edit');services.contributionEstimate=async()=>{throw Error('Missing station load');};click('Stop contribution');await tick();
assert.match(host.textContent,/Projected share unavailable.*Missing station load/);
assert.match(host.textContent,/Your projected balanceUnavailable/);
// The supplier has a separate personal balance. Only other players on this station
// whose own read agrees with the quoted share can enter the before/after counts.
const member=(id,headroom,extra={})=>({id,name:'Pilot '+id,substation:'4-7',share_mw:200000,capacity_mw:500000,draw_mw:700000-headroom,headroom_mw:headroom,...extra});
const cells=[member('1-1',-1000),member('1-800',-6000,{substation:'4-8'}),member('1-801',-100,{share_mw:91}),
 member('1-802',-50,{draw_mw:null}),member('1-803',-12000),member('1-804',3000),
 ...Array.from({length:12},(_,i)=>member('1-'+(i+40),-9000+i))];
services.stations=async id=>{assert.equal(id,'4-7');return {scope:'armada',height:448,cells};};
Object.assign(projection,{current_mw:'200000',projected_mw:'209000',connections:'20',cap_mw:'0'});
services.contributionEstimate=async()=>projection;
mount('4-7');await tick();d.querySelector('input').value='100 W';click('Review addition');await tick();
assert.match(host.textContent,/12 would cover demand. 1 of 14 would be short/);
assert.match(host.textContent,/Block 448 · 2 incomplete or inconsistent readings excluded/);
const comparison=host.querySelector('section section details');comparison.open=true;await tick();
assert.equal(comparison.querySelectorAll('tbody tr').length,10);
assert.equal(comparison.querySelector('tbody td:last-child').textContent,'0 mW');
click('Next');assert.equal(comparison.querySelectorAll('tbody tr').length,2);
const group=comparison.querySelector('select');group.value='short';group.dispatchEvent(new w.Event('change'));
assert.equal(comparison.querySelector('tbody a').hash,'#lab/lookup/object/1-803');
assert.match(comparison.querySelector('tbody').textContent,/−12 W−3 W/);
click('Edit');projection.projected_mw='190000';click('Stop contribution');await tick();
assert.match(host.textContent,/1 would fall short. 14 of 14 would be short/);
let late;services.stations=()=>new Promise(resolve=>{late=resolve;});
click('Edit');click('Stop contribution');await tick();click('Edit');
late({scope:'armada',cells});await tick();
assert.equal(host.querySelector('section section details'),null);assert.equal(d.querySelector('form').hidden,false);
// Sizing is an explicit draft edit. Only reviewed and submitted changes may write.
services.stations=async()=>({scope:'armada',cells});
const writesBeforeSizing=writes;
const targets=[];
services.contributionEstimate=async(id,change,target)=>{
  if(target)targets.push(target);
  return {...projection,cap_mw:'209000',projected_mw:target||projection.current_mw,additional_mw:target?'200000':null};
};
const sizePanel=host.querySelector('form details'),amount=d.querySelector('input');
amount.value='1 W';sizePanel.open=true;await tick();await tick();
assert.match(sizePanel.textContent,/1 above the station cap/);
assert.match(sizePanel.textContent,/12 of 13 observed shortfalls covered/);
assert.equal(targets.at(-1),'209000');
const who=sizePanel.querySelector('select');
who.value='1-51';who.dispatchEvent(new w.Event('change'));await tick();
assert.equal(targets.at(-1),'208989');assert.match(sizePanel.textContent,/1 of 13 observed shortfalls covered/);
assert.equal(amount.value,'1 W');sizePanel.querySelector('button').click();
assert.equal(amount.value,'200000 mW');assert.equal(d.activeElement,amount);assert.equal(writes,writesBeforeSizing);
click('Review addition');await tick();assert.match(host.textContent,/Add 200 W to 4-7/);
assert.equal(writes,writesBeforeSizing);
// Switch the source while keeping the station, re-read its balance, and bind the review to that player.
const other={...snapshot,player_id:'1-42',name:'Pike',incoming_mw:200000,own_mw:255000,load_mw:25000,headroom_mw:125000,
  destinations:[{id:'4-7',key:'requested',connections:10,sharing:{allocation_id:'6-8',power_mw:15000}}]};
const scopedReads=[];
services.contributionSources=async operator=>({operator,players:[{id:operator,name:'Leader'},{id:'1-42',name:'Pike'}]});
services.contributionSource=async(...args)=>{scopedReads.push(args);return other;};
mount('4-7');await tick();click('Change source');await tick();
let query=host.querySelector('input[type=search]');query.value='Pi';query.dispatchEvent(new w.Event('input'));
assert.equal(host.querySelector('[aria-label="Source players"]').value,'1-42');
click('Use player');await tick();
assert.deepEqual(scopedReads.at(-1),['1-1','1-42','4-7']);
assert.match(host.textContent,/Pike · 1-42/);assert.match(host.textContent,/125 W/);
host.querySelector('form input').value='100 W';click('Review addition');await tick();
assert.match(host.textContent,/Signing playerPike · 1-42/);assert.match(host.textContent,/Contribution after change115 W/);
assert.match(host.textContent,/Projected balance · 1-4225 W headroom/);assert.equal(writes,writesBeforeSizing);
const plans=[];
services.distributeEnergy=async p=>{plans.push(structuredClone(p));return {ok:false,created:'6-91',error:'Connection not confirmed'};};
click('Add power');await tick();assert.equal(plans[0].operator,'1-1');assert.equal(plans[0].player,'1-42');
assert.equal(plans[0].sharing.allocation_id,'6-8');assert.ok(host.querySelector('a[href="#lab/lookup/object/6-91"]'));
assert.equal(JSON.parse(w.localStorage.getItem('structs.console.distribution.1-42')).createdAllocation,'6-91');
let calls=[];w.__TAURI__={core:{invoke:async(cmd,args)=>{calls.push([cmd,args]);return {ok:true};}}};
await w.ConsoleServices.distributeEnergy(plans[0]);
assert.equal(calls.at(-1)[0],'terminal_contribute_power');assert.deepEqual(calls.at(-1)[1].plan,plans[0]);
console.log('Distribution: additive review, per-connection estimate, stop allocation, single submission, uncertain-outcome recovery and player-scoped signing plan and partial allocation recovery passed.');dom.window.close();
