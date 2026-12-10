import {JSDOM} from 'jsdom';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const dom=new JSDOM('<main></main><dialog></dialog>',{runScripts:'outside-only',url:'https://console.test/#energy/market/agreements'});
const w=dom.window,d=w.document;
for(const f of ['energy','transfers','services','energy-market','agreement-extension'])w.eval(fs.readFileSync('frontend/console/'+f+'.js','utf8'));
const node=(tag,text,cls)=>{const el=d.createElement(tag);if(text!=null)el.textContent=text;if(cls)el.className=cls;return el;};
const button=(text,fn)=>{const el=node('button',text);el.type='button';el.onclick=fn;return el;};
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
const dialog=d.querySelector('dialog'),byName=name=>[...dialog.querySelectorAll('button')].find(b=>b.textContent===name);
const q={owner:'1-9',agreement:'11-4',provider:'10-5',capacity:'2000000',rate:'9007199254740993',denom:'ualpha',end_block:'4050100'};
let calls=0,mode='submitted',finish;
const service={
  ...w.ConsoleServices,energyMarket:async()=>({providers:[]}),
  energyAgreements:async()=>({player:q.owner,height:4050000,bought:[{id:q.agreement,active:true,end_block:4050100}],sold:[{id:'11-7',active:true,end_block:4050100}]}),
  agreementTerms:async()=>({...q}),
  extendAgreement:async(review,end)=>{
    calls++;assert.equal(review.owner,q.owner);assert.equal(end,'4050103');
    if(mode==='refused')throw Object.assign(Error('Price changed'),{refused:true});
    if(mode==='unconfirmed')return {state:'unconfirmed',reason:'No receipt'};
    await new Promise(resolve=>finish=resolve);return {state:'submitted',tx:'abc123'};
  }
};
w.ConsoleEnergyMarket({host:d.querySelector('main'),node,button,player:'1-9',services:service,current:()=>true,
  inspect:(_,paint)=>{dialog.replaceChildren();paint(dialog,()=>true);}});
await tick();
w.eval(fs.readFileSync('frontend/console/command-syntax.js','utf8'));
assert.equal(w.ConsoleCommandSyntax.parse('Extend agreement 11-4').hash,'#energy/market/extend/11-4');
assert.equal(w.ConsoleCommandSyntax.parse('Extend agreement 10-4'),null);
assert.equal(w.ConsoleCommandSyntax.suggestions('11-4')[1].label,'Extend agreement 11-4');
const extend=d.querySelector('[aria-label="Extend agreement 11-4"]');
assert.ok(extend);assert.equal(d.querySelector('[aria-label="Extend agreement 11-7"]'),null);
async function review(){
  extend.click();await tick();
  const form=dialog.querySelector('form'),input=form.querySelector('input');
  input.value='0';form.dispatchEvent(new w.Event('submit',{cancelable:true}));
  assert.match(dialog.textContent,/positive whole number/);
  input.value='3';form.dispatchEvent(new w.Event('submit',{cancelable:true}));
  assert.match(dialog.textContent,/4,050,103/);
  assert.match(dialog.textContent,/54,043,195,528,445,958,000,000 ualpha/);
}
await review();byName('Extend by 3 blocks').click();byName('Extend by 3 blocks').click();assert.equal(calls,1);
finish();await tick();assert.match(dialog.textContent,/abc123/);
extend.click();await tick();assert.equal(dialog.querySelector('form'),null);
byName('Check recorded end block').click();await tick();assert.match(dialog.textContent,/Recorded end block 4,050,100/);
byName('I checked the transaction · Review again').click();await tick();
mode='refused';await review();byName('Extend by 3 blocks').click();await tick();assert.match(dialog.textContent,/Price changed/);
mode='unconfirmed';await review();byName('Extend by 3 blocks').click();await tick();assert.match(dialog.textContent,/unconfirmed/);
q.end_block='4050103';byName('Check recorded end block').click();await tick();assert.match(dialog.textContent,/Recorded end block 4,050,103/);
assert.equal(w.localStorage.length,0);assert.equal(calls,3);
const writes=[];
w.ConsoleServices.accountContext=async()=>({player_id:'1-1'});
await assert.rejects(w.ConsoleServices.extendAgreement(q,'4050104',()=>true),e=>e.beforeSigning);
w.ConsoleServices.accountContext=async()=>({player_id:q.owner});
w.__TAURI__={core:{invoke:async(cmd,args)=>{writes.push({cmd,args});return {state:'refused',reason:'Fresh terms required'};}}};
await assert.rejects(w.ConsoleServices.extendAgreement(q,'4050104',()=>true),e=>e.refused);
assert.equal(writes[0].cmd,'terminal_extend_agreement');assert.equal(writes[0].args.reviewed.rate,q.rate);
console.log('Agreement extension passed portfolio routing, exact collateral, double-click, changed terms, recovery and recorded end block checks.');
dom.window.close();
