import {JSDOM} from 'jsdom';import fs from 'node:fs';import assert from 'node:assert/strict';const dom=new JSDOM('<main></main>',{runScripts:'outside-only',url:'https://local.test/#energy/substations'}),w=dom.window,d=w.document;w.eval(fs.readFileSync('frontend/console/energy.js','utf8'));const node=(t,text,c)=>{const n=d.createElement(t);if(text!=null)n.textContent=text;if(c)n.className=c;return n;},button=(t,fn)=>{const n=node('button',t);n.onclick=fn;return n;},tick=()=>new Promise(r=>setTimeout(r,0));let opened,active=true,resolve;w.ConsoleSubstations=ctx=>opened=ctx.player;const services={energy:async()=>{throw Error('Energy unavailable');},stations:async()=>({substations:[]}),accountContext:async()=>({player_id:'1-9'})};const mount=()=>w.ConsoleEnergy({host:d.querySelector('main'),services,node,button,inspect:()=>{},facts:()=>{},current:()=>active});mount();await tick();assert.equal(opened,'1-9');opened=null;services.accountContext=()=>new Promise(r=>resolve=r);mount();active=false;resolve({player_id:'1-7'});await tick();assert.equal(opened,null);active=true;
let backdrop;w.ConsoleEnergyStation=({id})=>{backdrop=id;};
w.location.hash='#energy/distribution/4-12';
services.accountContext=async()=>({player_id:'1-9'});
w.ConsoleDistribution=ctx=>{opened=[ctx.player,ctx.destination];};
mount();await tick();assert.deepEqual(opened,['1-9','4-12']);assert.equal(backdrop,'4-12');
opened=null;services.accountContext=()=>new Promise(r=>resolve=r);mount();
w.location.hash='#energy/production';resolve({player_id:'1-9'});await tick();assert.equal(opened,null);
services.accountContext=async()=>({player_id:'1-9'});
w.ConsoleSubstations=ctx=>{opened=[ctx.player,ctx.selectedStation];};
w.ConsoleEnergyProviders=ctx=>{opened=[ctx.player,ctx.station];};
for(const path of ['substations','providers']){
 opened=null;w.location.hash='#energy/'+path+'/4-37';mount();await tick();assert.deepEqual(opened,['1-9','4-37']);
}
opened=null;
w.ConsoleEnergyStation=ctx=>{backdrop=[ctx.id,ctx.guild];};
w.location.hash='#energy/station/4-12/guild/0-5';mount();await tick();
assert.deepEqual(backdrop,['4-12','0-5']);assert.equal(opened,null);
w.location.hash='#energy/distribution/4-12/guild/0-5';
w.ConsoleDistribution=ctx=>{opened=[ctx.destination,ctx.guild];};mount();await tick();
assert.deepEqual(opened,['4-12','0-5']);
dom.window.close();console.log('Substation route: independent account resolution and stale navigation suppression passed.');

const page=new JSDOM('<main></main>',{runScripts:'outside-only',url:'https://local.test/#energy/station/4-37'});
const {window:browser}=page,doc=browser.document;
for(const name of ['energy-station','energy'])browser.eval(fs.readFileSync('frontend/console/'+name+'.js','utf8'));
const element=(tag,text,cls)=>{const el=doc.createElement(tag);if(text!=null)el.textContent=text;if(cls)el.className=cls;return el;};
let mismatch=false,offline=false,observation=true,linkPlan;
const lookups=[],rosterReads=[];
browser.ConsoleShareReference=plan=>{linkPlan=plan;};
browser.ConsoleEnergy({host:doc.querySelector('main'),node:element,button:(text,fn)=>{const b=element('button',text);b.onclick=fn;return b;},
  services:{objectRecords:async ids=>{lookups.push(...ids);if(offline)throw Error('Chain offline');return {records:[{id:'4-37',height:124,record:{
    Substation:{id:mismatch?'4-38':'4-37',name:'Relay'},gridAttributes:{capacity:'9007199254740993',connectionCount:'10',connectionCapacity:'8000',connectionCapacityMaximum:'8000'}
  }}]};},stations:async id=>{rosterReads.push(id);if(!observation)throw Error('No snapshot');return {scope:'armada',height:123,cells:[
    {substation:id,name:'Scout',id:'1-5',share_mw:8000,headroom_mw:-2000},{substation:id,id:'1-9',share_mw:null,headroom_mw:-900000},
    {substation:'4-38',name:'Other station',headroom_mw:-8000,share_mw:0}
  ]};}},current:()=>true});
await tick();
assert.deepEqual(lookups,['4-37']);assert.deepEqual(rosterReads,['4-37']);
assert.match(doc.body.textContent,/9,007,199,254,740,993 mW/);
assert.match(doc.body.textContent,/Unavailable station load/);assert.match(doc.body.textContent,/Per-player cap reached/);
assert.match(doc.body.textContent,/1 confirmed short on power · 2 observed · 1 incomplete/);assert.doesNotMatch(doc.body.textContent,/Other station/);
assert.equal(doc.querySelector('.station-member-readings a').hash,'#lab/lookup/object/1-5');
const press=text=>[...doc.querySelectorAll('button')].find(b=>b.textContent===text).click();
const commands=()=>doc.querySelector('[data-workspace-commands]').workspaceCommands()?.items||[];
const request=commands().find(c=>c.label==='Request power in Comms for 4-37');
commands().find(c=>c.label==='Find a member at 4-37').run()();
assert.equal(doc.activeElement.getAttribute('aria-label'),'Find station member');
request.run()();assert.equal(linkPlan.id,'4-37');assert.deepEqual(Array.from(linkPlan.relatedIds),['1-5']);
mismatch=true;press('Refresh readings');await tick();assert.match(doc.body.textContent,/No matching station record/);assert.doesNotMatch(doc.body.textContent,/Relay|Per-player cap reached/);
mismatch=false;observation=false;press('Refresh readings');await tick();assert.match(doc.body.textContent,/Armada observation unavailable/);assert.match(doc.body.textContent,/Block 124/);
assert.throws(()=>request.run(),/readings changed/);assert.ok(!commands().some(c=>c.label.startsWith('Request power')));
assert.match(doc.body.textContent,/Showing the previous member readings/);
assert.equal(doc.querySelector('.station-member-readings a').hash,'#lab/lookup/object/1-5');
assert.ok(doc.querySelector('button[data-station-command]').disabled);
offline=true;observation=true;press('Refresh readings');await tick();assert.match(doc.body.textContent,/Chain offline/);assert.ok(doc.querySelector('a[href="#armada/station/4-37/affected"]'));
// Drill into an incomplete reading and page through the same station's confirmed shortages.
browser.history.replaceState(null,'','#energy/station/4-37/members/incomplete');
const memberRows=Array.from({length:52},(_,i)=>({substation:'4-37',id:'1-'+(700+i),name:'Scout '+i,
  share_mw:i<45?4000:null,headroom_mw:i<45?-i-1:-999999,dark:i<49}));
memberRows.push({substation:'4-37',id:'1-900',name:'Reserve',share_mw:0,headroom_mw:0});
browser.ConsoleEnergy({host:doc.querySelector('main'),node:element,button:(t,fn)=>{const b=element('button',t);b.onclick=fn;return b;},inspect:()=>{},current:()=>true,
  services:{objectRecords:async()=>({records:[]}),stations:async()=>({scope:'armada',cells:memberRows})}});
await tick();
const scope=doc.querySelector('[aria-label="Station member readings"]'),find=doc.querySelector('[aria-label="Find station member"]');
const body=doc.querySelector('.station-member-readings tbody');
assert.equal(scope.value,'incomplete');assert.equal(doc.activeElement,scope);assert.equal(body.rows.length,7);
assert.doesNotMatch(body.textContent,/999|short/);
scope.value='short';scope.dispatchEvent(new browser.Event('change'));assert.equal(body.rows.length,20);
assert.match(body.rows[0].textContent,/Scout 44.*45 mW short/);
press('Next');press('Next');assert.equal(body.rows.length,5);assert.equal(doc.activeElement.textContent,'Previous');
find.value='1-700';find.dispatchEvent(new browser.Event('input'));assert.equal(body.rows.length,1);
assert.equal(body.querySelector('a').hash,'#lab/lookup/object/1-700');
find.focus();find.setSelectionRange(2,4);
press('Refresh readings');assert.equal(doc.activeElement,find);
await tick();assert.equal(doc.activeElement.value,'1-700');
assert.deepEqual([doc.activeElement.selectionStart,doc.activeElement.selectionEnd],[2,4]);
assert.equal(doc.querySelector('.station-member-readings tbody').rows.length,1);
page.window.close();console.log('Station power separates chain and Armada readings, exact scope, cap limits, missing values and independent failures.');
