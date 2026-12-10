import {JSDOM} from 'jsdom';import fs from 'node:fs';import assert from 'node:assert/strict';
const dom=new JSDOM('<main></main>',{runScripts:'outside-only'}),w=dom.window,d=w.document;let account='1-1',writes=[],changed=false,open=true;
const pv=plan=>({ok:true,provider_id:plan.providerId,action:plan.action,signed_as:{player_id:'1-1'},payload:{providerId:plan.providerId,...plan.args},warnings:changed?['Contract count changed']:[],open_agreements:2,summary:'Native action summary'});
w.__TAURI__={core:{invoke:async(command,args)=>{if(command==='desktop_account_context')return {player_id:account};if(command==='terminal_providers')return {owner:account,providers:[{id:'10-2',owner:account,substation_id:'4-8',capacity_min:1000,capacity_max:10000,duration_min:60,duration_max:3600,earnings:[{amount:'250',denom:'ualpha'}],collateral:[],access:'openMarket'}]};if(command==='terminal_provider_preview')return pv(args);if(command==='terminal_provider_action'){writes.push(args);return {ok:true,tx:'fixture-tx'};}throw Error(command);}}};
for(const file of ['services','energy-providers'])w.eval(fs.readFileSync('frontend/console/'+file+'.js','utf8'));
const node=(tag,text)=>{const n=d.createElement(tag);if(text!=null)n.textContent=text;return n;},button=(text,fn)=>{const n=node('button',text);n.onclick=fn;return n;},main=d.querySelector('main'),tick=()=>new Promise(r=>setTimeout(r,0));
await w.ConsoleEnergyProviders({services:w.ConsoleServices,player:account,node,button,facts:(p,rows)=>p.append(node('p',rows.flat().join(' '))),inspect:(_,render)=>render(main,()=>open)});
assert.match(main.textContent,/250 ualpha/);const action=main.querySelector('[aria-label="Provider action"]');assert.equal(action.options.length,7);action.value='capacity_max';action.dispatchEvent(new w.Event('change'));main.querySelector('input').value='20000';main.querySelector('form').dispatchEvent(new w.Event('submit',{cancelable:true}));await tick();assert.equal(writes.length,0);
const apply=[...main.querySelectorAll('button')].find(b=>b.textContent==='Maximum capacity');assert.ok(apply);apply.click();apply.click();await tick();assert.equal(writes.length,1);assert.deepEqual(JSON.parse(JSON.stringify(writes[0])),{providerId:'10-2',action:'capacity_max',args:{value:'20000'}});assert.match(main.textContent,/fixture-tx/);
const plan={player:'1-1',provider:'10-2',action:'withdraw',args:{}};plan.preview=pv({providerId:plan.provider,action:plan.action,args:{}});
account='1-2';await assert.rejects(w.ConsoleServices.changeProvider(plan,()=>true),/Account changed/);account='1-1';changed=true;await assert.rejects(w.ConsoleServices.changeProvider(plan,()=>true),/preview changed/);changed=false;await assert.rejects(w.ConsoleServices.changeProvider(plan,()=>false),/review closed/);assert.equal(writes.length,1);
main.replaceChildren();open=true;await w.ConsoleEnergyProviders({services:w.ConsoleServices,player:account,selectedProvider:'10-99',node,button,facts:()=>{},inspect:(_,render)=>render(main,()=>open)});assert.match(main.textContent,/10-99 was not returned/);assert.equal(main.querySelector('form'),null);assert.equal(writes.length,1);
const scoped={services:{energyProviders:async()=>({owner:account,height:19990,providers:[
  {id:'10-8',substation_id:'4-8',agreements:[{id:'11-4',end_block:19980,owner:'1-7'},{id:'11-6',end_block:20100,owner:'1-8'},{id:'11-5',capacity_mw:5000,end_block:20000,owner:'1-5'}]},
  {id:'10-9',substation_id:'4-9',agreements:[]}
]})},player:account,station:'4-8',node,button,facts:()=>{},inspect:(title,render)=>{main.replaceChildren();return render(main,()=>true);}};
await w.ConsoleEnergyProviders(scoped);
assert.equal(main.querySelector('[aria-label="Provider"]').options.length,1);
assert.equal(main.querySelector('details').open,true);
assert.equal(main.querySelector('details a').hash,'#lab/lookup/object/11-5');
const records=main.querySelector('details');
assert.deepEqual([...records.querySelectorAll('tbody tr')].map(row=>row.cells[0].textContent),['11-5','11-6','11-4']);
assert.match(records.querySelector('tbody tr').textContent,/10 blocks left/);
const find=records.querySelector('input');find.value='1-7';find.dispatchEvent(new w.Event('input'));
assert.equal(records.querySelectorAll('tbody tr').length,1);
assert.match(records.querySelector('tbody').textContent,/Ended/);
assert.equal(records.querySelector('tbody tr').cells[1].firstChild.hash,'#lab/lookup/object/1-7');
main.querySelector('button').click();await tick();
assert.equal(main.querySelector('[aria-label="Provider"]').options.length,1);
await w.ConsoleEnergyProviders({...scoped,station:'4-7'});
assert.match(main.textContent,/No owned or guild providers returned for this substation/);
await w.ConsoleEnergyProviders({...scoped,services:{energyProviders:async()=>({owner:account,providers:[
  {id:'10-8',substation_id:'4-8',agreements:null,agreements_error:'Page unavailable'}
]})}});
assert.equal(main.querySelector('details summary').textContent,'Agreements unavailable');
assert.equal(main.querySelector('details table'),null);
assert.ok(main.querySelector('[aria-label="Provider action"]'));
console.log('Provider controls: native balances, seven actions, explicit preview, duplicate suppression, exact limit payload, changed account/preview and closed-review refusal passed.');dom.window.close();
