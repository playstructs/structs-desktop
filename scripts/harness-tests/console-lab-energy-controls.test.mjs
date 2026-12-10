import {JSDOM} from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const dom=new JSDOM('<main></main>',{runScripts:'outside-only'}),w=dom.window,d=w.document;
w.eval(fs.readFileSync('frontend/console/lab-lookup.js','utf8'));
const node=(tag,text)=>{const n=d.createElement(tag);if(text!=null)n.textContent=text;return n;};
const button=(text,fn)=>{const n=node('button',text);n.onclick=fn;return n;};
const tick=()=>new Promise(r=>setTimeout(r,0));
const facts=()=>{},inspect=()=>{},opened=[];
let account=async()=>({player_id:'1-271'});
const services={objectSummaries:async ids=>({refs:[{id:ids[0],title:ids[0],rows:[]}]}),accountContext:()=>account()};
w.ConsoleEnergyProviders=ctx=>opened.push(ctx);
w.ConsoleSubstations=ctx=>opened.push(ctx);
w.ConsoleLabLookup({host:d.querySelector('main'),services,node,button,facts,inspect,current:()=>true});
async function lookup(id){d.querySelector('input').value=id;d.querySelector('form').dispatchEvent(new w.Event('submit',{cancelable:true}));await tick();}
const control=label=>[...d.querySelectorAll('button')].find(b=>b.textContent===label);
let shared;w.ConsoleShareReference=context=>{shared=context;};
for(const [id,label,key] of [['10-7','Provider controls','selectedProvider'],['4-12','Substation controls','selectedStation']]){
 await lookup(id);control('Share in Comms').click();assert.equal(shared.id,id);control(label).click();await tick();const ctx=opened.at(-1);
 assert.equal(ctx[key],id);assert.equal(ctx.player,'1-271');assert.equal(ctx.facts,facts);assert.equal(ctx.inspect,inspect);
}
account=async()=>({player_id:'bad'});await lookup('10-8');control('Provider controls').click();await tick();
assert.equal(opened.length,2);assert.match(d.body.textContent,/Account unavailable/);assert.equal(control('Provider controls').disabled,false);
let resolve;account=()=>new Promise(r=>resolve=r);await lookup('4-13');control('Substation controls').click();
await lookup('10-9');resolve({player_id:'1-271'});await tick();assert.equal(opened.length,2);
console.log('Lab energy controls: exact targets, shared facts helper, account validation and stale lookup isolation passed.');
dom.window.close();
