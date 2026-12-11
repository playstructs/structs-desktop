import assert from 'node:assert/strict';
import fs from 'node:fs';
import {JSDOM} from 'jsdom';

const dom=new JSDOM('<main></main>',{runScripts:'outside-only'}),w=dom.window,d=w.document;
w.eval(fs.readFileSync('frontend/console/hull-readiness.js','utf8'));
const body=d.querySelector('main'),requests=[];
const node=(tag,text,cls)=>Object.assign(d.createElement(tag),{textContent:text??'',className:cls||''});
const button=(text,fn)=>Object.assign(node('button',text),{onclick:fn});
const find=prefix=>[...body.querySelectorAll('button')].find(b=>b.textContent.startsWith(prefix));
w.ConsoleMapAction=({host,id})=>host.append(node('button','Map '+id));
w.ConsoleHullReadiness({body,current:()=>true,node,button,owners:[{player_id:'1-2',name:'Echo'}],scope:'selected',services:{
  hullReadiness:(ids,condition,page)=>new Promise(resolve=>requests.push({ids,condition,page,resolve}))
}});
const reply={conditions:{damaged:26,full:0,destroyed:1,building:0,unknown:0},at_block:42,total:26,page:0,pages:2,
  rows:[{id:'5-7',owner:'1-2',type:'Tank',hp_observed:true,hp:2,hp_max:3,state:'offline'}]};
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
assert.deepEqual(Array.from(requests[0].ids),['1-2']);
requests[0].resolve(reply);await tick();
assert.ok(find('Map 5-7'));
find('Next page').click();assert.equal(requests[1].page,1);
find('Destroyed').click();assert.equal(requests[2].page,0);
requests[2].resolve({...reply,total:1,pages:1,rows:[{...reply.rows[0],id:'5-8',state:'destroyed'}]});await tick();
requests[1].resolve(reply);await tick();
assert.ok(find('Map 5-8'));assert.equal(find('Map 5-7'),undefined);
find('Full HP').click();
requests[3].resolve({...reply,total:0,pages:1,rows:[]});await tick();
assert.match(body.textContent,/No hulls in this condition/);
find('Damaged').click();
requests[4].resolve({...reply,rows:[{...reply.rows[0],owner:'1-3'}]});await tick();
assert.match(body.textContent,/Incomplete hull readings/);assert.equal(body.querySelector('tbody'),null);
find('Refresh readings').click();requests[5].resolve({rows:[],total:0});await tick();
assert.match(body.textContent,/does not supply scoped hull readings/);
dom.window.close();console.log('Scoped hull health, paging, stale responses and missing readings passed.');
