import {JSDOM} from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const dom=new JSDOM('<main></main>',{url:'https://local.test/#energy/margins',runScripts:'outside-only'});
const w=dom.window,d=w.document,host=d.querySelector('main');
for(const file of ['services','energy','power-margins','decks'])w.eval(fs.readFileSync('frontend/console/'+file+'.js','utf8'));
const node=(tag,text,cls)=>Object.assign(d.createElement(tag),{textContent:text??'',className:cls??''});
const button=(label,fn,cls)=>Object.assign(node('button',label,cls),{type:'button',onclick:fn});
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
const cell=(index,station,capacity,share,draw)=>({id:'1-'+index,name:'Pilot '+index,substation:station,capacity_mw:capacity,share_mw:share,draw_mw:draw});
const snapshot={scope:'armada',operator:'1-50',height:801,age_ms:120000,cells:[
  cell(1,'4-2',20,80,105),cell(2,'4-3',20,null,105),cell(3,null,20,null,20),
  cell(4,null,0,null,0),cell(5,null,0,null,5),cell(6,'4-4',20,80,85),
  ...Array.from({length:46},(_,i)=>cell(i+7,null,100,null,80))
],unread_players:[{id:'1-100'}]};
let fail=false,reads=0;
w.__TAURI__={core:{invoke:async(command,args)=>{
  assert.equal(command,'viz_wall');assert.deepEqual({...args},{scope:'armada',group_by:'substation',power_only:true});
  reads++;if(fail)throw Error('Test read unavailable');return structuredClone(snapshot);
}}};
const read=await w.ConsoleServices.powerMargins();
assert.deepEqual(Array.from(read.players.slice(0,7),p=>p.state),['short','unread','limit','idle','short','thin','clear']);
assert.equal(read.players.at(-1).state,'unread');
assert.equal(read.players[1].balance_mw,null);
let draft;w.ConsoleShareReference=v=>draft=v;
const ctx={host,node,button,inspect:()=>{},services:w.ConsoleServices,current:()=>true};
w.ConsoleEnergy(ctx);await tick();
assert.equal(d.querySelector('.energy-navigation [aria-current=page]').textContent,'Power margins');
const pageButton=text=>[...d.querySelectorAll('button')].find(b=>b.textContent===text);
assert.equal(d.querySelectorAll('.power-margins tbody tr').length,25);
pageButton('Next players').click();assert.match(d.querySelector('.pagination').textContent,/26–50 of 53/);
pageButton('Shortfall · 2').click();assert.equal(d.querySelectorAll('.power-margins tbody tr').length,2);
pageButton('Pilot 1').click();assert.ok(d.querySelector('a[href="#energy/distribution/4-2"]'));
pageButton('Request power in Comms').click();assert.equal(draft.id,'4-2');assert.equal(draft.kind,'need_power');
assert.deepEqual([...draft.relatedIds],['1-1']);assert.equal(draft.powerObservation.height,801);assert.equal(draft.powerObservation.members[0].headroom_mw,-5);
pageButton('Incomplete · 2').click();assert.ok(pageButton('Pilot 2'));assert.ok(pageButton('1-100'));
pageButton('All players · 53').click();const query=d.querySelector('[type=search]');query.value='4-4';query.dispatchEvent(new w.Event('input'));
assert.equal(d.querySelectorAll('.power-margins tbody tr').length,1);assert.match(d.querySelector('.power-margins tbody').textContent,/15% spare/);
fail=true;pageButton('Refresh').click();await tick();assert.match(host.textContent,/previous reading/);
assert.ok(pageButton('Pilot 6'));host.consoleCleanup();fail=false;
w.history.pushState({armadaPowerGroup:{operator:'1-50',kind:'selected',ids:['1-2','1-1','1-199']}},'','#energy/margins/roster');
w.ConsoleEnergy(ctx);await tick();
assert.ok(pageButton('All players · 3'));assert.ok(pageButton('Shortfall · 1'));
pageButton('Incomplete · 2').click();assert.ok(pageButton('1-199'));
snapshot.operator='1-51';pageButton('Refresh').click();await tick();
assert.match(host.textContent,/Account changed/);assert.equal(host.querySelectorAll('tbody tr').length,0);
host.consoleCleanup();
w.history.replaceState(null,'',w.location.href);
const previousReads=reads;w.ConsoleEnergy(ctx);await tick();assert.equal(reads,previousReads);
assert.match(host.textContent,/Open power margins from the Armada roster/);
w.location.hash='#decks/saved/watch/section/margins';host.replaceChildren();
const services={...w.ConsoleServices,decks:async()=>({names:['watch'],titles:{watch:'Watch'}}),deck:async()=>({title:'Watch',cards:[{type:'halt',id:'margins',params:{}}]})};
w.ConsoleDecks({...ctx,services});await tick();assert.ok(host.querySelector('.deck-content .power-margins'));
host.consoleCleanup();dom.window.close();console.log('Power margins: station-specific supply, incomplete coverage, boundaries, large roster, linked triage and saved Deck passed.');
