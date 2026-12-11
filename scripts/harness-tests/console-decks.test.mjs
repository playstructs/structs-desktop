import {JSDOM} from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const dom=new JSDOM('<main></main>',{runScripts:'outside-only'}),w=dom.window,d=w.document;
for(const file of ['deck-behaviours','decks'])w.eval(fs.readFileSync('frontend/console/'+file+'.js','utf8'));
const node=(t,text,c)=>{const n=d.createElement(t);if(text!=null)n.textContent=text;if(c)n.className=c;return n;},button=(text,fn)=>{const n=node('button',text);n.onclick=fn;return n;},tick=()=>new Promise(r=>setTimeout(r,0));
const layouts={Operator:{cards:[{id:'b',type:'page',params:{page:'config:profiles'}},{id:'a',type:'page',params:{page:'config:appearance'}}]},Player:{cards:[{id:'p',type:'player',params:{id:'1-271'}}]},PlayerSeat:{seat:{owner:'1-99'},cards:[{id:'p',type:'player',params:{id:'1-271'}}]},Delivery:{cards:[{id:'d',type:'deliver',params:{to:'1-271',name:'Beverly'}}]},WrongRecipient:{cards:[{id:'d',type:'deliver',params:{to:'primary'}}]},DeliverySeat:{seat:{owner:'1-99'},cards:[{id:'d',type:'deliver',params:{to:'1-271'}}]},Records:{cards:[{id:'r',type:'record',params:{id:'1-271',family:'war'}},{id:'t',type:'tally',params:{id:'1-272',columns:'built,lost'}}]},RecordsSeat:{seat:{owner:'1-99'},cards:[{id:'r',type:'record',params:{id:'1-271'}}]},Extras:{cards:[{id:'crew',type:'crew'},{id:'health',type:'health'},{id:'sounds',type:'sounds'},{id:'providers',type:'providers'}]},Wallet:{cards:[{id:'w',type:'wallet',params:{id:'1-271'}}]},Trade:{title:'Power trader',tabs:[{key:'power',label:'Power'},{key:'other',label:'Other'}],cards:[{id:'e',type:'energy'},{id:'q',type:'queue',tab:'other'},{id:'x',type:'unknown',tab:'other',title:'<img src=x>',params:{}}]},Seat:{seat:{owner:'1-99'},cards:[{id:'e',type:'energy'}]},Scoped:{cards:[{id:'e',type:'energy',params:{player:'1-88'}}]}};
for(const [type,key] of [['Cluster','ConsoleCluster'],['Network','ConsoleLabNetwork'],['Sound','ConsoleLabSound']])w[key]=ctx=>ctx.host.append(ctx.node('h1',type+' section'));w.ConsoleEnergyProviders=ctx=>{ctx.host.textContent='Providers for '+ctx.player;};let inspectedPlayer;w.ConsolePlayerOverview=ctx=>{inspectedPlayer=ctx.player;ctx.host.textContent='Player overview section';};let transfer;w.ConsoleTransfers=ctx=>transfer=ctx;let record;w.ConsoleServiceRecord=ctx=>{record=ctx;ctx.host.textContent="Service record section";};let wallet;w.ConsoleDeckWallet=ctx=>{wallet=ctx.card.params.id;ctx.host.textContent='Scoped wallet';};let cleaned=0,energy=0;w.ConsoleEnergy=({host})=>{energy++;host.textContent='Energy workspace';host.consoleCleanup=()=>{cleaned++;host.consoleCleanup=null;};};w.ConsoleLabOperations=({host})=>{host.textContent='Transactions workspace';};
let layoutRoute;w.ConsoleDecks({host:d.querySelector('main'),services:{openWorkspaceWindow:async route=>{layoutRoute=route;},decks:async()=>({names:Object.keys(layouts),active:'Trade'}),deck:async n=>layouts[n],profiles:async()=>({profiles:[{id:'raider',label:'Raider',replication_weight:0},{id:'founder'}],assigned:{raider:7}}),accountContext:async()=>({player_id:'1-194'}),armada:async()=>({primary:{player_id:'1-1'}})},node,button,current:()=>true});await tick();await tick();
const deckRoute=w.location.hash;
const toggle=d.querySelector('button[aria-controls="deck-library-actions"]');assert.equal(toggle.getAttribute('aria-expanded'),'false');
toggle.click();assert.equal(toggle.getAttribute('aria-expanded'),'true');assert.ok(d.getElementById(toggle.getAttribute('aria-controls')).contains([...d.querySelectorAll('button')].find(b=>b.textContent==='Open code')));
await [...d.querySelectorAll('button')].find(b=>b.textContent==='Window layouts').onclick();
assert.equal(layoutRoute,'settings/layouts');assert.equal(w.location.hash,deckRoute);

assert.match(d.body.textContent,/Energy workspace/);const click=t=>[...d.querySelectorAll('button')].find(b=>b.textContent===t).click();click('Other');assert.equal(cleaned,1);assert.match(d.body.textContent,/Transactions workspace/);click('<img src=x>');assert.equal(d.querySelector('img'),null);assert.match(d.body.textContent,/not available yet/);
click('Wallet');await tick();assert.equal(wallet,'1-271');assert.match(d.body.textContent,/Scoped wallet/);click('Seat');await tick();assert.equal(energy,1);assert.match(d.body.textContent,/shared owner/);click('Scoped');await tick();assert.equal(energy,1);assert.match(d.body.textContent,/1-88/);
click('Extras');await tick();assert.equal(d.querySelector('.deck-workspace section h3').textContent,'Cluster section');click('Network health');assert.match(d.body.textContent,/Network section/);click('Sound');assert.match(d.body.textContent,/Sound section/);click('Energy providers');click('Open controls');await tick();assert.match(d.body.textContent,/Providers for 1-1/);
click('Records');await tick();assert.equal(record.player,'1-271');assert.equal(record.family,'war');click('Hull tally');assert.equal(record.player,'1-272');assert.equal(record.columns,'built,lost');assert.equal(record.mode,'tally');click('RecordsSeat');await tick();assert.equal(record.player,'1-271');assert.match(d.body.textContent,/Service record section/);
click('Delivery');await tick();assert.match(d.body.textContent,/Beverly · 1-271/);assert.equal(transfer,undefined);click('Open transfer review');await tick();assert.equal(transfer.operator,'1-194');assert.equal(transfer.recipientId,'1-271');click('WrongRecipient');await tick();assert.match(d.body.textContent,/not a supported player ID/);assert.ok(![...d.querySelectorAll('button')].some(b=>b.textContent==='Open transfer review'));click('DeliverySeat');await tick();assert.match(d.body.textContent,/shared owner/);
click('Player');await tick();assert.equal(inspectedPlayer,'1-271');assert.match(d.body.textContent,/Player overview section/);click('PlayerSeat');await tick();assert.equal(inspectedPlayer,'1-271');assert.match(d.body.textContent,/Player overview section/);
click('Power trader');await tick();assert.equal(d.querySelector('.deck-tabs [aria-pressed=true]').textContent,'Other');
assert.equal(d.querySelector('.deck-sections [aria-pressed=true]').textContent,'<img src=x>');
click('Power');click('Other');assert.match(d.querySelector('.deck-content').textContent,/not available yet/);
click('Refresh');await tick();await tick();assert.equal(d.querySelector('.deck-sections [aria-pressed=true]').textContent,'<img src=x>');
click('Operator');await tick();assert.deepEqual([...d.querySelectorAll('.deck-content tbody td')].map(td=>td.textContent),['7','0','Unknown']);
let inspected;w.ConsoleBehaviourInspection=ctx=>inspected=ctx;click('Raider');assert.equal(inspected.profileId,'raider');assert.equal(inspected.operator,'1-194');
click('Replicant appearance');assert.equal(d.querySelector('.deck-content a').hash,'#armada/appearance');
const search=d.querySelector('input');search.value='RecordsSeat';search.dispatchEvent(new w.Event('input'));assert.equal(d.querySelectorAll('.deck-list button:not([hidden])').length,1);
console.log('Decks: tabs, focused content, cleanup, search, safe titles and no primary-account substitution for seat/scoped content passed.');dom.window.close();

// Reopen an exact saved section after it moves between tabs, then remove it.
{
 const isolated=new JSDOM('<main></main>',{url:'https://console.test/#decks',runScripts:'outside-only'});
 const win=isolated.window,doc=win.document;
 win.ConsoleDestinations=[{hash:'#decks'},{hash:'#armada'}];
 for(const file of ['workspace-session','decks'])win.eval(fs.readFileSync('frontend/console/'+file+'.js','utf8'));
 const deck={title:'Night watch',tabs:[{key:'ops',label:'Ops'},{key:'reserve',label:'Reserve'},{key:'spare',label:'Spare'}],
   cards:[{id:'one',type:'custom',title:'First',params:{},tab:'ops'},{id:'station',type:'custom',title:'Power watch',params:{},tab:'reserve'}]};
 const node=(tag,text)=>Object.assign(doc.createElement(tag),{textContent:text??''});
 const button=(text,fn)=>Object.assign(node('button',text),{onclick:fn});
 const click=text=>[...doc.querySelectorAll('button')].find(b=>b.textContent===text).click();
 const mount=async()=>{win.ConsoleDecks({host:doc.querySelector('main'),services:{decks:async()=>({active:'night',names:['night'],titles:{night:'Night watch'}}),deck:async()=>deck},node,button,current:()=>true});await tick();};
 await mount();click('Reserve');
 assert.equal(win.location.hash,'#decks/saved/night/section/station');
 assert.equal(win.localStorage.getItem('structs.console.last-workspace'),win.location.hash);
 deck.cards[1].tab='ops';await mount();
 assert.equal(doc.querySelector('[data-key="ops"]').getAttribute('aria-pressed'),'true');
 assert.equal(doc.querySelector('[data-id="station"]').getAttribute('aria-pressed'),'true');
 deck.cards.pop();await mount();assert.match(doc.body.textContent,/saved section is unavailable/);
 assert.equal(win.location.hash,'#decks/saved/night/section/station');
 click('Browse deck');click('Spare');assert.equal(win.location.hash,'#decks/saved/night/tab/spare');
 await mount();assert.match(doc.body.textContent,/No sections in this tab/);
 isolated.window.close();
}
