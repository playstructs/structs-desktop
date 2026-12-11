import {JSDOM} from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
const dom=new JSDOM('<main></main>',{url:'https://console.test',runScripts:'outside-only'}),w=dom.window,d=w.document;
Object.defineProperty(w.crypto,'randomUUID',{value:randomUUID});
let actor='1-1',writes=[],profiles=[{id:'a',replication_weight:1},{id:'b',replication_weight:3},{id:'c',replication_weight:0}];
w.__TAURI__={core:{invoke:async(cmd,args)=>{
 if(cmd==='mcp_roster')return {rows:[{player_id:actor,role:'primary'}]};
 if(cmd==='mcp_profiles_get')return {profiles};
 if(cmd==='mcp_config_set'){assert.equal(JSON.parse(w.localStorage.getItem('structs.console.replication.1-1')).rows.find(r=>r.id===args.payload.id).state,'Unconfirmed');writes.push(args.payload);if(args.payload.id==='b')throw Error('Disconnected');profiles.find(p=>p.id===args.payload.id).replication_weight=args.payload.weight;return {ok:true};}
 throw Error(cmd);
}}};
w.eval(fs.readFileSync('frontend/console/services.js','utf8'));
const plan={operator:actor,before:profiles.map(p=>({id:p.id,weight:p.replication_weight})),rows:[{id:'a',weight:2},{id:'b',weight:2},{id:'c',weight:1}]};
actor='1-2';await assert.rejects(()=>w.ConsoleServices.saveReplicationMix(plan,()=>{}),/Account changed/);actor='1-1';
profiles[0].replication_weight=4;await assert.rejects(()=>w.ConsoleServices.saveReplicationMix(plan,()=>{}),/mix changed/);profiles[0].replication_weight=1;
assert.equal(writes.length,0);
const report=await w.ConsoleServices.saveReplicationMix(plan,()=>{});
assert.deepEqual(Array.from(report.rows,r=>r.state),['Confirmed','Unconfirmed','Not attempted']);assert.equal(writes.length,2);
const node=(tag,text,cls)=>{const n=d.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n;};
const button=(text,fn,cls)=>{const n=node('button',text,cls);n.type='button';n.onclick=fn;return n;};
let saved;
w.eval(fs.readFileSync('frontend/console/replication.js','utf8'));
await w.ConsoleReplication({node,button,operator:'1-1',facts:()=>{},inspect:(_,fn)=>fn(d.querySelector('main'),()=>true),services:{capacity:async()=>({room_now:0}),profiles:async()=>({profiles:[{id:'a',replication_weight:1},{id:'b',replication_weight:3}]}),saveReplicationMix:async p=>{saved=p;return {rows:p.rows.map(r=>({...r,state:'Confirmed'}))};}}});
const savedRows=d.querySelectorAll('details ul li');
for(const [index,write] of writes.entries()){
 assert.equal(write.player,actor);assert.equal(savedRows[index].querySelector('a').hash,'#lab/lookup/request/'+actor+'/'+write.request_id);
}
assert.match(savedRows[1].textContent,/Disconnected/);assert.equal(savedRows[2].querySelector('a'),null);
const inputs=[...d.querySelectorAll('input')];assert.match(d.body.textContent,/25.0%/);inputs[0].value='3';inputs[0].dispatchEvent(new w.Event('input'));assert.match(d.body.textContent,/50.0%/);
inputs[0].value='101';inputs[0].dispatchEvent(new w.Event('input'));assert.equal(d.querySelector('form button').disabled,true);
inputs[0].value='3';inputs[0].dispatchEvent(new w.Event('input'));d.querySelector('form').dispatchEvent(new w.Event('submit',{cancelable:true}));
const save=[...d.querySelectorAll('button')].find(b=>b.textContent==='Save mix');save.click();save.click();await new Promise(r=>setTimeout(r,0));assert.equal(saved.rows.length,1);assert.equal(saved.rows[0].weight,3);assert.equal(saved.before[0].weight,1);assert.match(d.body.textContent,/Weights acknowledged/);
// The Replicate Order editor writes the four reviewed limits together.
const snapshot={room_now:2,replicants:3038,queue:7,room_reason:'energy',
 energy:{substation_id:'4-7',connection_capacity_mw:2000000,after_queue_mw:1900000,connection_max_mw:2000000},
 config:{ceiling:3040,max_per_round:5,interval_secs:300,min_share_mw:4000000,enabled:true,weights:{a:3}}};
const initial={ceiling:3040,max_per_round:5,interval_secs:300,min_share_mw:4000000};
const main=d.querySelector('main');main.replaceChildren();
const byText=text=>[...main.querySelectorAll('button')].find(b=>b.textContent===text);
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
let failSave=false,readFails=false,limitWrites=[];
w.__TAURI__.core.invoke=async(cmd,args)=>{
 if(cmd==='terminal_replication'){if(readFails)throw Error('Device unavailable');return snapshot;}
 if(cmd==='mcp_profiles_get')return {profiles};
 if(cmd==='mcp_config_set'){
  assert.equal(args.domain,'replication_limits');limitWrites.push(JSON.parse(JSON.stringify(args.payload)));
  if(failSave)throw Error('Replication limits changed.');
  Object.assign(snapshot.config,args.payload.limits);
  return {ok:true,limits:args.payload.limits};
 }
 throw Error(cmd);
};
await w.ConsoleReplication({node,button,operator:'1-1',facts:(parent,entries)=>entries.forEach(([key,v])=>parent.append(node('p',key+' '+v))),
 inspect:(_,render)=>render(main,()=>true),services:w.ConsoleServices});
assert.equal(main.querySelector('.replication-readings dd').textContent,'3038');
assert.equal(main.querySelector('.replication-capacity a').hash,'#energy/substations/4-7');
byText('Edit replication limits').click();
const changeCeiling=value=>{
 const field=main.querySelector('.order-settings input');field.value=value;field.dispatchEvent(new w.Event('input',{bubbles:true}));
};
const shareInput=main.querySelectorAll('.order-settings input')[3];
shareInput.value='5000000';shareInput.dispatchEvent(new w.Event('input',{bubbles:true}));byText('Review limits').click();
assert.match(main.textContent,/proposed minimum share exceeds the station cap of 2000000 mW/);
byText('Edit limits').click();shareInput.value=String(initial.min_share_mw);shareInput.dispatchEvent(new w.Event('input',{bubbles:true}));
changeCeiling('2.5');assert.equal(byText('Review limits').disabled,true);
changeCeiling('3041');byText('Review limits').click();assert.match(main.textContent,/leaves 3 places/);
assert.match(main.textContent,/4 births beyond the proposed ceiling/);
byText('Edit limits').click();
changeCeiling('3000');byText('Review limits').click();
assert.match(main.textContent,/3040 → 3000/);assert.match(main.textContent,/already has 3038 Replicants/);
byText('Edit limits').click();assert.equal(main.querySelector('.order-settings input').value,'3000');
changeCeiling('0');byText('Review limits').click();assert.match(main.textContent,/3040 → Unlimited/);
const confirm=byText('Save limits');confirm.click();confirm.click();await tick();
assert.deepEqual(limitWrites,[{operator:'1-1',expected:initial,limits:{...initial,ceiling:0}}]);
assert.match(main.textContent,/Replication limits saved/);assert.match(main.querySelector('.replication-capacity').textContent,/Roster ceiling Unlimited/);
byText('Edit replication limits').click();changeCeiling('5000');byText('Review limits').click();
failSave=true;byText('Save limits').click();await tick();assert.equal(byText('Save limits'),undefined);
readFails=true;byText('Read current limits').click();await tick();assert.match(main.textContent,/Device unavailable/);
readFails=false;byText('Retry capacity').click();await tick();assert.match(main.textContent,/Roster ceiling Unlimited/);
assert.equal(limitWrites.length,2);
// Follow a reviewed request through live queue changes and a lost acknowledgement.
await main.consoleCleanup?.();
main.replaceChildren();
let watcher,gone=false,ackLost=true,queueWrites=[],fetched=[],resolveCapacity;
Object.assign(snapshot,{order_held:false,queue_instance:'run1',queue_reading:1,incubating:[],held:{n:7}});
snapshot.config.dry_run=false;
w.__TAURI__.event={listen:async(name,fn)=>{assert.equal(name,'replication');watcher=fn;return ()=>{gone=true;};}};
w.__TAURI__.core.invoke=async(cmd,args)=>{
 if(cmd==='terminal_replication'){
  if(args.requestId){fetched.push(args.requestId);return {...snapshot,request_receipt:queueWrites.at(-1)};}
  if(resolveCapacity===null)return new Promise(resolve=>{resolveCapacity=resolve;});
  return snapshot;
 }
 if(cmd==='mcp_profiles_get')return {profiles};
 if(cmd==='mcp_queue_replication'){
  queueWrites.push({...args.request});
  if(ackLost)throw Error('Connection interrupted');
  return {accepted:{...args.request}};
 }
 throw Error(cmd);
};
await w.ConsoleReplication({node,button,operator:'1-1',facts:()=>{},
 inspect:(_,render)=>render(main,()=>!gone),services:w.ConsoleServices,queueFirst:true});
assert.equal(queueWrites.length,0);
const count=main.querySelector('.order-settings input');count.value='51';count.dispatchEvent(new w.Event('input'));
assert.equal(byText('Queue births').disabled,true);count.value='10';count.dispatchEvent(new w.Event('input'));
const push=(seq,num,instance='run1')=>watcher({payload:{queue_instance:instance,queue_reading:seq,queue:num,replicants:3038,incubating:[{name:'Echo',snapshot:'Scout'}],held:{n:num-1,reason:'energy'}}});
push(3,12);push(2,11);assert.equal(main.querySelectorAll('.replication-readings dd')[1].textContent,'12');
assert.match(main.textContent,/1 starting · 11 waiting/);assert.match(main.textContent,/Echo · Scout/);
assert.equal(main.querySelector('.order-settings input'),count);assert.equal(count.value,'10');
const queueButton=byText('Queue 10 births');queueButton.click();queueButton.click();await tick();
assert.equal(queueWrites.length,1);assert.equal(queueWrites[0].operator,'1-1');assert.equal(queueWrites[0].count,10);
watcher({payload:{queue_instance:'run1',queue_reading:4,replicants:3038,queue:22,last_request:queueWrites[0],held:{n:22}}});
assert.equal([...main.querySelectorAll('a')].find(a=>a.textContent==='Trace queue request').hash,'#lab/lookup/request/1-1/'+queueWrites[0].request_id);
assert.match(main.textContent,/Queue request unconfirmed/);byText('Check receipt').click();await tick();
assert.match(main.textContent,/Queue accepted 10 births/);assert.equal(queueWrites.length,1);assert.deepEqual(fetched,[queueWrites[0].request_id]);
assert.equal(main.querySelectorAll('.replication-readings dd')[1].textContent,'22');
resolveCapacity=null;byText('Refresh capacity').click();await tick();push(1,5,'restarted');resolveCapacity(snapshot);await tick();
assert.equal(main.querySelectorAll('.replication-readings dd')[1].textContent,'5');
snapshot.order_held=true;byText('Refresh capacity').click();await tick();
assert.equal(byText('Queue births…'),undefined);
assert.equal([...main.querySelectorAll('a')].find(a=>a.textContent==='Open held Replicate Order').hash,'#armada/orders/replicate');
main.consoleCleanup();await tick();assert.equal(gone,true);
console.log('Replication: proportions, invalid inputs, captured review, actor/stale checks, journal and partial failure passed.');dom.window.close();
