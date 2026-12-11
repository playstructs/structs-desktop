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
assert.equal(requests,0);trace();await tick();
assert.match(body.textContent,/Contracted capacity 20 W/);assert.match(body.textContent,/Allocated power10 W/);
assert.match(body.textContent,/1 of 1 observed player would be short/);assert.match(body.textContent,/Without this allocation100 mW/);
assert.equal(body.querySelector('a[href="#energy/station/4-7"]').textContent,'Station 4-7');
body.querySelector('details').open=true;await tick();
assert.equal(body.querySelector('tbody a').hash,'#lab/lookup/object/1-8');
assert.equal(body.querySelector('tbody tr').lastChild.textContent,'−70 mW');
snapshotHeight=91;trace();await tick();assert.match(body.textContent,/No Armada reading within/);
stationHeight='91';trace();await tick();assert.match(body.textContent,/comparable station reading is unavailable/);
stationHeight='84';alloc.destinationId='';trace();await tick();assert.match(body.textContent,/Unconnected/);assert.equal(body.querySelector('section'),null);
alloc.destinationId='1-43';trace();await tick();assert.equal(body.querySelector('a[href="#lab/lookup/object/1-43"]').textContent,'1-43');
alloc.destinationId='4-7';records[1].height=92;trace();await tick();assert.match(body.textContent,/do not establish/);
records[1].height=83;records[1].record.gridAttributes={};trace();await tick();assert.match(body.textContent,/Allocated power is unavailable/);
assert.equal(quotes,3);deal.allocationId='6-100';trace();await tick();assert.match(body.textContent,/allocation changed/);
let finish;services.objectRecords=()=>new Promise(r=>{finish=r;});trace();alive=false;finish({records});await tick();
assert.equal(body.textContent,'Reading agreement and allocation…');
console.log('Agreement supply trace checked matched records, routed power, affected players, unconnected and changed allocations, observation periods and navigation.');
dom.window.close();
