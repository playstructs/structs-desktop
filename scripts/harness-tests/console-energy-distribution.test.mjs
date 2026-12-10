import {JSDOM} from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const dom=new JSDOM('<main></main>',{runScripts:'outside-only',url:'http://console.test'}),w=dom.window,d=w.document;
w.eval(fs.readFileSync('frontend/units.js','utf8'));
for(const f of ['energy','energy-station','energy-distribution','services'])w.eval(fs.readFileSync(`frontend/console/${f}.js`,'utf8'));
const node=(tag,text)=>{const n=d.createElement(tag);if(text!=null)n.textContent=text;return n;},button=(label,fn)=>{const n=node('button',label);n.onclick=fn;return n;},host=d.querySelector('main'),tick=()=>new Promise(r=>setTimeout(r,0)),click=label=>[...d.querySelectorAll('button')].find(b=>b.textContent===label&&!b.closest('form[hidden]')).click();
let plan,writes=0,failure=false;
const snapshot={player_id:'1-1',own_mw:1000000,load_mw:200000,headroom_mw:400000,destinations:[{id:'4-7',key:'guild',connections:10,sharing:{allocation_id:'6-3',power_mw:200000}}]};
const services={energy:async()=>snapshot,distributeEnergy:async p=>{writes++;plan=p;if(failure)throw Error('Connection lost');return p.additional?{ok:true,power_mw:300000,allocation_id:"6-3"}:{ok:true,stopped:"6-3"};}};
function mount(destination){w.ConsoleDistribution({destination,services,node,button,player:'1-1',inspect:(title,render)=>{host.replaceChildren();render(host,()=>true);}});}
mount('4-99');await tick();assert.match(host.textContent,/4-99 is no longer/);assert.equal(host.querySelector('form'),null);
snapshot.destinations.unshift({id:'4-8',key:'mine',connections:2});mount('4-7');await tick();assert.equal(d.querySelector('select').value,'4-7');snapshot.destinations.shift();for(const entry of ['0.0001 W','9007199254740993 mW','2,5 kW','-1 W']){
  d.querySelector('input').value=entry;click('Review addition');assert.equal(host.querySelector('form').hidden,false);assert.equal(writes,0);
}
d.querySelector('input').value='0.1 kW';click('Review addition');assert.match(host.textContent,/Your projected balance300 W headroom/);assert.match(host.textContent,/300 W/);assert.match(host.textContent,/10 W additional power per connection/);click('Add power');click('Add power');await tick();assert.equal(writes,1);assert.equal(plan.additional,100000);assert.equal(plan.destination,'4-7');assert.equal(w.localStorage.length,0);
assert.equal(d.activeElement.textContent,'Contribution updated');
assert.match(host.textContent,/Recorded contribution 300 W · Station 4-7/);
assert.ok(host.querySelector('a[href="#lab/lookup/object/6-3"]'));
assert.ok(host.querySelector('a[href="#armada/station/4-7/affected"]'));
services.stations=async()=>({substations:[{id:'4-8',capacity_mw:999}]});
click('Check station supply');await tick();assert.match(host.textContent,/No reading returned for station 4-7/);
services.stations=async()=>({substations:[{id:'4-7',capacity_mw:2000000,connections:10,share_mw:200000}]});
click('Check station supply');await tick();assert.match(host.textContent,/Supply 2 kW · Share per connection 200 W · Connections 10/);
assert.equal(writes,1);
mount();await tick();d.querySelector('input').value=500000;click('Review addition');assert.match(host.textContent,/Your projected balance100 W shortfall/);click('Edit');click('Stop contribution');assert.match(host.textContent,/Your projected balance600 W headroom/);assert.match(host.textContent,/Remove allocation 6-3/);failure=true;click('Stop contribution');await tick();assert.equal(plan.additional,0);assert.ok(host.querySelector('a[href="#lab/lookup/object/6-3"]'));mount();await tick();assert.match(host.textContent,/previous distribution change needs checking/);assert.equal(host.querySelector('a').hash,'#energy/station/4-7');
click('I checked the allocation — continue');await tick();failure=false;
click('Stop contribution');click('Stop contribution');await tick();
assert.match(host.textContent,/Removed allocation 6-3 · Station 4-7/);
assert.equal(host.querySelector('a[href="#lab/lookup/object/6-3"]'),null);
services.objectRecords=async ids=>({records:[{id:ids[0],record:{Substation:{id:ids[0]},gridAttributes:{connectionCapacity:'300000',connectionCapacityMaximum:'300000'}}}]});
mount('4-7');await tick();d.querySelector('input').value='25 W';click('Review addition');await tick();
assert.match(host.textContent,/already receiving the maximum share/);assert.match(host.textContent,/Current share 300 W · Per-player cap 300 W/);
assert.doesNotMatch(host.textContent,/additional power per connection/);
let changed=false,calls=[];w.__TAURI__={core:{invoke:async(cmd,args)=>{calls.push([cmd,args]);return cmd==='terminal_energy'?{...snapshot,player_id:changed?'1-2':'1-1'}:{ok:true};}}};const nativePlan={player:'1-1',destination:'4-7',additional:100000,sharing:snapshot.destinations[0].sharing};changed=true;await assert.rejects(w.ConsoleServices.distributeEnergy(nativePlan),/Account changed/);changed=false;await assert.rejects(w.ConsoleServices.distributeEnergy({...nativePlan,sharing:{allocation_id:'6-3',power_mw:1}}),/contribution changed/);await w.ConsoleServices.distributeEnergy(nativePlan);assert.equal(calls.at(-1)[0],'mcp_energy_share');assert.equal(calls.at(-1)[1].powerMw,100000);
console.log('Distribution: additive review, per-connection estimate, stop allocation, single submission, uncertain-outcome recovery and fresh identity/contribution checks passed.');dom.window.close();
