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
const select=text=>[...d.querySelectorAll('.deck-sections button')].find(b=>b.textContent===text).click();
const seen=[];
w.ConsolePlayerOverview=({player,shared})=>seen.push([player,shared]);
w.ConsoleServiceRecord=({player,mode})=>seen.push([player,mode]);
sharedEnergy.cards=[
  {id:'o',type:'page',params:{page:'config:loops'}},
  {id:'p',type:'player',title:'Owner',params:{id:'primary'}},
  {id:'t',type:'tally',title:'Named pilot',params:{id:'1-88'}},
  {id:'e',type:'energy'}
];
reads=0;fail=false;
w.ConsoleDecks({host:d.querySelector('main'),services:{decks:async()=>({names:['Watch']}),
  deck:async()=>sharedEnergy,deckSeat:async()=>{reads++;return {status:{owner:'1-99',orders:{holding:4}}};}},
  node,button,facts:()=>{},current:()=>true});
await tick();await tick();
const root=d.querySelector('.deck-content .deck-seat');assert.ok(root);assert.match(root.textContent,/Holding4/);
select('Owner');assert.equal(d.querySelector('.deck-content .deck-seat'),null);
select('Named pilot');select('Energy');select('Orders');
assert.deepEqual(seen,[['1-99',true],['1-88','tally']]);
assert.equal(d.querySelector('.deck-content .deck-seat'),root);assert.equal(reads,1);
for(const file of ['energy-market','rental-history'])w.eval(fs.readFileSync('frontend/console/'+file+'.js','utf8'));
let portfolioReads=[],historyReads=[],marketReads=0,accountReads=0,trace,wrongOwner=false;
const portfolioCards=[
  {id:'relative',type:'book',title:'Owner agreements',params:{}},
  {id:'named',type:'book',title:'Named agreements',params:{id:'1-88'}},
  {id:'invalid',type:'book',title:'Invalid target',params:{id:'2-10'}}
];
let activeSeat={owner:'1-99'};
const agreementServices={decks:async()=>({names:['Energy desk']}),deck:async()=>({seat:activeSeat,cards:portfolioCards}),
  accountContext:async()=>{accountReads++;return {player_id:'1-35'};},
  energyMarket:async()=>{marketReads++;return {providers:[]};},
  rentalHistory:async player=>{historyReads.push(player);return {player,height:'400',rentals:[]};},
  energyAgreements:async player=>{portfolioReads.push(player);return {player:wrongOwner?'1-55':player,height:400,
    bought:[{id:'11-21',allocation_id:'6-21',capacity:20000,active:true,end_block:420}],sold:[]};}};
w.ConsoleAgreementExtension=()=>{};
w.ConsoleAgreementSupply=args=>{trace=args;};
const renderBook=async()=>{w.ConsoleDecks({host:d.querySelector('main'),services:agreementServices,node,button,current:()=>true});await tick();await tick();};
const content=()=>d.querySelector('.deck-content');
const action=text=>Array.from(content().querySelectorAll('button')).find(b=>b.textContent===text);
await renderBook();
assert.match(content().textContent,/Agreements · 1-99/);assert.match(content().textContent,/Rented capacity20 W/);
assert.equal(marketReads,0);assert.equal(accountReads,0);assert.equal(action('Extend'),undefined);
select('Named agreements');await tick();assert.deepEqual(portfolioReads,['1-99','1-88']);
action('Trace supply').click();assert.equal(trace.compareArmada,false);
content().querySelector('.rental-history').open=true;await tick();await tick();assert.deepEqual(historyReads,['1-88']);
action('Compare replacement supply').click();await tick();await tick();
assert.equal(content().querySelector('.deck-market-offers').open,true);assert.equal(marketReads,1);
assert.equal(content().querySelector('.deck-market-offers form input').value,'20000');
assert.equal(action('Sell power'),undefined);assert.equal(accountReads,0);
wrongOwner=true;action('Refresh agreements').click();await tick();
assert.match(content().textContent,/Agreements · 1-88.*could not be verified/);wrongOwner=false;
select('Invalid target');await tick();assert.match(content().textContent,/Set an exact player ID/);assert.equal(accountReads,0);
activeSeat=null;await renderBook();assert.ok(action('Extend'));assert.equal(portfolioReads.at(-1),'1-35');
action('Trace supply').click();assert.equal(trace.compareArmada,true);
select('Named agreements');await tick();assert.equal(action('Extend'),undefined);assert.equal(portfolioReads.at(-1),'1-88');
const filterCard={id:'market',type:'market',title:'Market watch',params:{policy:'guild'}};
portfolioCards.push(filterCard);
agreementServices.energyMarket=async()=>({providers:['openMarket','guildMarket','closedMarket','unknown'].map((policy,i)=>({
  id:'10-'+i,title:'Offer '+i,policy,provider:{rate_amount:1,rate_denom:'ualpha'}
}))});
activeSeat={owner:'1-99'};await renderBook();const before=accountReads;
select('Market watch');await tick();
const access=()=>content().querySelector('[aria-label="Market access"]');
assert.equal(access().value,'nonOpen');assert.doesNotMatch(content().textContent,/Offer 0/);
for(const name of ['Offer 1','Offer 2','Offer 3'])assert.ok(content().textContent.includes(name));
access().value='closedMarket';access().dispatchEvent(new w.Event('change'));action('Refresh offers').click();await tick();
assert.equal(access().value,'closedMarket');assert.equal(accountReads,before);assert.equal(action('Sell power'),undefined);
select('Owner agreements');await tick();select('Market watch');await tick();assert.equal(access().value,'nonOpen');
filterCard.params.policy='open';activeSeat=null;agreementServices.accountContext=async()=>{throw Error('Offline');};
await renderBook();select('Market watch');await tick();
assert.equal(access().value,'openMarket');assert.match(content().textContent,/Offer 0/);assert.doesNotMatch(content().textContent,/Offer 1/);
assert.equal(action('Sell power'),undefined);assert.match(content().textContent,/Select an account to read agreements/);
console.log('Shared and local Decks preserve the saved player across orders, energy, agreement traces, history and replacement comparisons.');w.close();
