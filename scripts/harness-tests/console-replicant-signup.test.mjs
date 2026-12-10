import {JSDOM} from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';

const dom=new JSDOM('<main></main>',{runScripts:'outside-only',url:'http://localhost/console/'});
const w=dom.window,d=w.document,body=d.querySelector('main');
for(const file of ['services','replicant-signup'])w.eval(fs.readFileSync('frontend/console/'+file+'.js','utf8'));
const operator='1-20',guild='0-11',calls=[];
let active=true,record=null,loseReceipt=false,deferred=null;
w.__TAURI__={core:{invoke:async(command,args)=>{
  if(command==='desktop_account_context')return {player_id:operator,guild_id:guild};
  assert.equal(command,'console_replicant_signup');
  const r=args.request;assert.equal(r.owner,operator);assert.equal(r.guild_id,guild);calls.push({...r});
  if(r.mode==='lookup')return {owner:operator,index:r.index,player:record};
  if(r.mode==='preview'){
    if(deferred)await new Promise(resolve=>deferred=resolve);
    if(r.index===5)throw Error('HD index 5 is already in use.');
    return {...r,index:r.index??3,name:r.name||'Sable'};
  }
  assert.equal(r.mode,'create');record={name:r.reviewed_name,index:r.index,player_id:null,address:'structs1example'};
  if(loseReceipt)throw Error('Receipt unavailable');
  return {owner:operator,index:r.index,player:record};
}}};
const node=(tag,text,cls)=>{const el=d.createElement(tag);if(text!=null)el.textContent=text;if(cls)el.className=cls;return el;};
const button=(text,fn,cls)=>{const b=node('button',text,cls);b.type='button';b.onclick=fn;return b;};
const facts=(host,items)=>items.forEach(row=>host.append(node('p',row.join(' · '))));
const tick=()=>new Promise(r=>setTimeout(r,0));
async function mount(){active=true;body.replaceChildren();await w.ConsoleReplicantSignup({operator,services:w.ConsoleServices,node,button,facts,inspect:(_,render)=>render(body,()=>active)});}
const index=()=>body.querySelector('[type=number]');
const press=text=>[...body.querySelectorAll('button')].find(b=>b.textContent===text).click();
async function review(){body.querySelector('form').requestSubmit();await tick();}
await mount();assert.deepEqual([...body.querySelectorAll('option')].map(o=>o.value),['productive','raider','bait']);
index().value='0';await review();assert.equal(calls.length,0);
index().value='5';await review();assert.match(body.textContent,/already in use/);
index().value='';await review();assert.match(body.textContent,/Replicant · Sable/);assert.match(body.textContent,/Wallet index · 3/);
press('Edit');index().value='12';body.querySelector('input:not([type=number])').value='Pioneer';body.querySelector('select').value='raider';await review();
const submit=body.querySelector('button.primary');submit.click();submit.click();await tick();
const creates=()=>calls.filter(r=>r.mode==='create');assert.equal(creates().length,1);
assert.deepEqual(creates()[0],{owner:operator,guild_id:guild,index:12,name:'Pioneer',role:'raider',reviewed_name:'Pioneer',mode:'create'});
assert.match(body.textContent,/waiting for the player ID/);
await mount();record.player_id='1-271';press('Check wallet index 12');await tick();
assert.equal(body.querySelector('a').hash,'#lab/lookup/object/1-271');assert.equal(creates().length,1);
await mount();loseReceipt=true;await review();press('Create Replicant');await tick();assert.match(body.textContent,/Receipt unavailable/);
await mount();assert.match(body.textContent,/Previous signup · Sable/);press('Check wallet index 3');await tick();
assert.match(body.textContent,/Player ID · Pending/);assert.equal(creates().length,2);
press('Back to form');deferred=true;body.querySelector('form').requestSubmit();await tick();active=false;body.replaceChildren(node('p','Other player'));deferred();await tick();assert.equal(body.textContent,'Other player');
dom.window.close();
console.log('Replicant signup passed explicit and automatic index selection, review, pending ID lookup, lost receipts and navigation.');
