import {JSDOM} from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const dom=new JSDOM('<main></main><aside></aside>',{runScripts:'outside-only',url:'https://example.test/console/'});
const w=dom.window,d=w.document,host=d.querySelector('main'),body=d.querySelector('aside');
for(const file of ['energy','contribution-players','agreement-supply','energy-market'])w.eval(fs.readFileSync('frontend/console/'+file+'.js','utf8'));
const node=(tag,text,cls)=>{const el=d.createElement(tag);if(text!=null)el.textContent=text;if(cls)el.className=cls;return el;};
const button=(text,fn)=>{const el=node('button',text);el.onclick=fn;return el;};
const agreement={id:'11-4',allocation_id:'6-9',capacity:20000,active:true,end_block:90};
const deal={id:'11-4',allocationId:'6-9',startBlock:'1',endBlock:'90',capacity:'20000'};
const alloc={id:'6-9',destinationId:'4-7'};
const records=[{id:'11-4',height:82,record:{Agreement:deal}},
  {id:'6-9',height:83,record:{Allocation:alloc,gridAttributes:{power:'10000'}}}];
let requests=0,quotes=0,snapshotHeight=84,stationHeight='84',alive=true;
const services={
 energyMarket:async()=>({providers:[]}),energyAgreements:async player=>({player,height:81,bought:[agreement],sold:[]}),
 objectRecords:async ids=>{requests++;assert.deepEqual(Array.from(ids),['11-4','6-9']);return {records};},
 contributionEstimate:async(id,delta)=>{quotes++;assert.equal(id,'4-7');assert.equal(delta,-10000);return {station:id,current_mw:'1000',projected_mw:'100',connections:'10',height:stationHeight};},
 stations:async()=>({scope:'armada',height:snapshotHeight,cells:[{id:'1-8',substation:'4-7',capacity_mw:30,draw_mw:200,share_mw:1000,headroom_mw:830}]})
};
const inspect=(title,render)=>{body.replaceChildren();render(body,()=>alive);};
w.ConsoleEnergyMarket({host,services,node,button,inspect,player:'1-8',current:()=>true,marketSection:'agreements'});
const tick=()=>new Promise(r=>setTimeout(r,0));await tick();
const trace=()=>host.querySelector('[aria-label="Trace supply from agreement 11-4"]').click();
let staged;
w.ConsoleShareReference=draft=>{staged=draft;};
assert.equal(requests,0);trace();await tick();
assert.match(body.textContent,/Contracted capacity 20 W/);assert.match(body.textContent,/Allocated power10 W/);
assert.match(body.textContent,/1 of 1 observed player would be short/);assert.match(body.textContent,/Without this allocation100 mW/);
assert.equal(body.querySelector('a[href="#energy/station/4-7"]').textContent,'Station 4-7');
body.querySelector('details').open=true;await tick();
assert.equal(body.querySelector('tbody a').hash,'#lab/lookup/object/1-8');
assert.equal(body.querySelector('tbody tr').lastChild.textContent,'−70 mW');
const requestCoverage=()=>[...body.querySelectorAll('button')].find(b=>b.textContent==='Request expiry coverage in Comms');
requestCoverage().click();
assert.equal(staged.kind,'need_power');assert.equal(staged.id,'4-7');
assert.deepEqual(Array.from(staged.relatedIds),['11-4','1-8']);
assert.match(staged.note,/by block 90.*Losing 10 W would reduce share per connection from 1 W to 100 mW/);
assert.match(staged.note,/1 of 1 compared player would be short \(0 already short\)/);
assert.match(staged.note,/70 mW for 1-8.*block 84/);
snapshotHeight=91;trace();await tick();assert.match(body.textContent,/No Armada reading within/);
assert.equal(requestCoverage(),undefined);
const shareEstimate=()=>[...body.querySelectorAll('button')].find(b=>b.textContent==='Share station estimate');
shareEstimate().click();
assert.equal(staged.kind,'status');assert.equal(staged.id,'4-7');assert.deepEqual(Array.from(staged.relatedIds),['11-4']);
assert.match(staged.note,/expires by block 90.*1 W → 100 mW.*10 W removed.*block 84/);
assert.doesNotMatch(staged.note,/player|shortfall/);
stationHeight='91';trace();await tick();assert.match(body.textContent,/comparable station reading is unavailable/);
assert.equal(shareEstimate(),undefined);
stationHeight='84';alloc.destinationId='';trace();await tick();assert.match(body.textContent,/Unconnected/);assert.equal(body.querySelector('section'),null);
alloc.destinationId='1-43';trace();await tick();assert.equal(body.querySelector('a[href="#lab/lookup/object/1-43"]').textContent,'1-43');
alloc.destinationId='4-7';records[1].height=92;trace();await tick();assert.match(body.textContent,/do not establish/);
records[1].height=83;records[1].record.gridAttributes={};trace();await tick();assert.match(body.textContent,/Allocated power is unavailable/);
assert.equal(quotes,3);deal.allocationId='6-100';trace();await tick();assert.match(body.textContent,/allocation changed/);
let finish;services.objectRecords=()=>new Promise(r=>{finish=r;});trace();alive=false;finish({records});await tick();
assert.equal(body.textContent,'Reading agreement and allocation…');

// Six simultaneous contracts, two stations, one unconnected allocation and one stale contract.
alive=true;const grouped=Array.from({length:6},(_,i)=>({id:'11-'+(i+20),allocation_id:'6-'+(i+40),capacity:10000,end_block:100,active:true}));
const routes=['4-1','4-2','4-1','','4-1','4-2'];
const fresh=grouped.flatMap((a,i)=>[
 {id:a.id,height:90,record:{Agreement:{id:a.id,allocationId:a.allocation_id,startBlock:80+i,endBlock:i===5?105:100}}},
 {id:a.allocation_id,height:91,record:{Allocation:{id:a.allocation_id,destinationId:routes[i]},gridAttributes:{power:String(100*(i+1))}}}
]);
const batches=[],impacts=[];
let finishFirst;
const groupServices={energyMarket:async()=>({providers:[]}),energyAgreements:async player=>({player,height:89,bought:grouped,sold:[],purchases_complete:false}),
 objectRecords:async ids=>{batches.push([...ids]);return {records:fresh.filter(row=>ids.includes(row.id))};},
 contributionEstimate:async(id,delta)=>{
   impacts.push([id,delta]);if(id==='4-1'&&impacts.length===1)await new Promise(r=>{finishFirst=r;});
   return {station:id,current_mw:1000,projected_mw:500,connections:2,height:92};
 },
 stations:async station=>({scope:'armada',height:93,cells:[{substation:station,id:'1-33',capacity_mw:10,draw_mw:800,share_mw:1000,headroom_mw:210}]})
};
w.ConsoleEnergyMarket({host,services:groupServices,node,button,inspect,player:'1-8',current:()=>true,marketSection:'agreements'});await tick();
host.querySelector('[aria-label="Trace rented supply expiring at block 100"]').click();await tick();
assert.deepEqual(batches.map(a=>a.length),[8,4]);
assert.deepEqual(impacts,[['4-1',-900]]);
assert.match(body.textContent,/5 of 6 agreement routes verified/);
assert.match(body.textContent,/portfolio reading is incomplete/);
assert.match(body.textContent,/11-25 · Terms or allocation changed/);
const choice=name=>[...body.querySelectorAll('.expiry-choices button')].find(el=>el.textContent.startsWith(name));
choice('Station 4-2').click();await tick();finishFirst();await tick();
assert.deepEqual(impacts,[['4-1',-900],['4-2',-200]]);
assert.match(body.textContent,/1 of 1 observed player would be short/);
assert.equal(body.querySelectorAll('.contribution-players').length,1);
assert.equal(body.querySelector('a[href="#energy/station/4-2"]').getAttribute('aria-label'),'Open station 4-2');
choice('Unconnected').click();await tick();assert.match(body.textContent,/No destination is connected/);
assert.equal(body.querySelector('.supply-expiry'),null);
grouped[1].allocation_id=grouped[0].allocation_id;
host.querySelector('[aria-label="Trace rented supply expiring at block 100"]').click();await tick();
assert.match(body.textContent,/3 of 6 agreement routes verified/);
assert.deepEqual(impacts.at(-1),['4-1',-800]);
console.log('Agreement supply trace checked matched records, routed power, affected players, unconnected and changed allocations, observation periods and navigation.');
const players=Array.from({length:24},(_,i)=>({id:'1-'+(100+i),name:i===23?'North Scout':'Pilot '+i,
  substation:'4-7',capacity_mw:30,draw_mw:200,share_mw:1000,headroom_mw:830}));
body.replaceChildren();
await w.ConsoleContributionPlayers({host:body,services:{stations:async()=>({scope:'armada',height:84,cells:players})},
  node,button,station:'4-7',before:1000n,after:100n,format:n=>n+' mW',current:()=>true});
body.querySelector('details').open=true;await tick();
const find=body.querySelector('input[type=search]');
for(const query of ['NORTH','1-123']){
  find.value=query;find.dispatchEvent(new w.Event('input'));
  assert.equal(body.querySelectorAll('tbody tr').length,1);
  assert.equal(body.querySelector('tbody a').hash,'#lab/lookup/object/1-123');
}
find.value='absent';find.dispatchEvent(new w.Event('input'));
assert.match(body.textContent,/No matching players in this group/);
dom.window.close();
