import {JSDOM} from 'jsdom';import fs from 'node:fs';import assert from 'node:assert/strict';
const dom=new JSDOM('<main></main>',{runScripts:'outside-only'}),w=dom.window,d=w.document;
for(const f of ['chart-definition','decks'])w.eval(fs.readFileSync('frontend/console/'+f+'.js','utf8'));
const explicit=series=>w.ConsoleChartDefinition.isExplicit({series:JSON.stringify(series)});
assert.equal(explicit([{source:'stat',metric:'ore',subject:'2-12'}]),true);assert.equal(explicit([{source:'market',metric:'best'}]),true);
for(const s of [{source:'stat',subject:'primary'},{source:'stat',subject:'{player}'},{source:'ledger'},{source:'ledger',subject:'armada'},{source:'telemetry'},{source:'stat',subject:'1-7 trailing'}])assert.equal(explicit([{metric:'ore',...s}]),false);
assert.equal(w.ConsoleChartDefinition.isExplicit({template:'RESERVES'}),false);
const node=(t,text,c)=>{const n=d.createElement(t);if(text!=null)n.textContent=text;if(c)n.className=c;return n;},button=(text,fn)=>{const n=node('button',text);n.onclick=fn;return n;},tick=()=>new Promise(r=>setTimeout(r,0));
const cards=[{id:'a',type:'inspector',title:'Named planet',params:{id:'2-12'}},{id:'b',type:'watchlist',title:'Named objects',params:{ids:'1-8, 2-12'}},{id:'c',type:'chart',title:'Named chart',params:{series:JSON.stringify([{source:'stat',metric:'ore',subject:'2-12'}])}},{id:'d',type:'chart',title:'Relative chart',params:{template:'RESERVES'}},{id:'e',type:'inspector',title:'Relative object',params:{id:'primary'}}];
let objects=0,charts=0;w.ConsoleDeckObjects=({host,card})=>{objects++;host.textContent=card.params.id||card.params.ids;};w.ConsoleDeckChart=({host,shared})=>{assert.equal(shared,true);charts++;host.textContent='Named series';};
w.ConsoleDecks({host:d.querySelector('main'),services:{decks:async()=>({names:['Shared']}),deck:async()=>({seat:{owner:'1-99'},cards})},node,button,current:()=>true});await tick();await tick();assert.equal(objects,1);
for(const label of ['Named objects','Named chart','Relative chart','Relative object']){[...d.querySelectorAll('button')].find(b=>b.textContent===label).click();await tick();}
assert.equal(objects,2);assert.equal(charts,1);assert.match(d.body.textContent,/shared owner/);
for(const file of ['energy','energy-balance','deck-seat'])w.eval(fs.readFileSync('frontend/console/'+file+'.js','utf8'));
let reads=0,localReads=0,fail=false;
const sharedEnergy={seat:{owner:'1-99',name:'Scout'},cards:[{id:'p',type:'energy'}]};
w.ConsoleDecks({host:d.querySelector('main'),services:{decks:async()=>({names:['Power']}),deck:async()=>sharedEnergy,
  deckSeat:async()=>{reads++;if(fail)throw Error('Disconnected');return {status:{owner:'1-99',power:{load:"3000",capacity:1000}}};},
  energy:async()=>{localReads++;}},node,button,facts:()=>{},current:()=>true});
await tick();await tick();
assert.equal(reads,1);assert.match(d.querySelector('.deck-content').textContent,/2 W shortfall/);
assert.equal(d.querySelector('.deck-content .balance-sources'),null);
fail=true;[...d.querySelectorAll('button')].find(b=>b.textContent==='Refresh owner status').click();await tick();
assert.match(d.querySelector('.deck-content').textContent,/Owner power unavailable/);
assert.doesNotMatch(d.querySelector('.deck-content').textContent,/2 W shortfall/);assert.equal(localReads,0);
console.log('Shared Deck content: explicit objects and series render; relative subjects, templates, local ledger/telemetry and unknown scopes do not substitute the viewer.');w.close();
