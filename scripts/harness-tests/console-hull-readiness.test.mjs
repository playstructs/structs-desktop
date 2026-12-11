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
  hullReadiness:(ids,condition,page,columns,sort)=>new Promise(resolve=>requests.push({ids,condition,page,columns,sort,resolve}))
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
const form=body.querySelector('.hull-options form'),[ambit,operating,sort]=form.querySelectorAll('select');
const search=form.querySelector('input');
search.value='  submersible ';ambit.value='water';operating.value='offline';sort.value='-per_shot';
form.requestSubmit();
const filters={q:'submersible',ambit:'water',state:'offline'};
assert.deepEqual({...requests[6].columns},filters);assert.equal(requests[6].sort,'-per_shot');assert.equal(requests[6].page,0);
requests[6].resolve(reply);await tick();assert.match(body.textContent,/did not apply/);assert.equal(body.querySelector('tbody'),null);
find('Refresh readings').click();
const filtered={...reply,conditions:{...reply.conditions,damaged:0,full:1,destroyed:0},columns:filters,sort:'-per_shot',total:0,pages:1,rows:[]};
requests[7].resolve(filtered);await tick();find('Show all 1 matching hull').click();assert.equal(requests[8].condition,'all');
requests[8].resolve({...filtered,total:1,rows:[{...reply.rows[0],type:'Submersible',ambit:'water',per_shot:3}]});await tick();
assert.match(body.querySelector('tbody').textContent,/water3 charge \/ shot/);assert.ok(find('Map 5-7'));
assert.equal(body.querySelector('tbody td:nth-child(2) a').hash,'#lab/lookup/object/1-2');
find('Reset filters').click();assert.deepEqual({...requests[9].columns},{});assert.equal(requests[9].sort,'hp_share');
w.eval(fs.readFileSync('frontend/console/command-ship-readiness.js','utf8'));
body.replaceChildren();
const fleets=[],attempts=[],service={
  commandShips:(ids,filter,page)=>new Promise(resolve=>fleets.push({ids,filter,page,resolve})),
  transactionHistory:(n,id,order,issues)=>new Promise(resolve=>attempts.push({id,order,issues,resolve}))
};
w.ConsoleAttempts={outcomeLabel:word=>word};
w.ConsoleCommandShipReadiness({host:body,current:()=>true,node,button,services:service,owners:[{player_id:'1-2',name:'Echo'}]});
const fleet={conditions:{missing:1,destroyed:0,building:0,offline:0,unknown:0,online:0},total:1,page:0,pages:1,at_block:42,
  rows:[{owner:'1-2',fleet:'9-2',state:'missing'}]};
fleets[0].resolve(fleet);await tick();assert.match(body.textContent,/No ship registered/);
const details=body.querySelector('details');details.open=true;await tick();
assert.equal(attempts[0].id,'1-2');assert.equal(attempts[0].order,'rebuild_losses');
const scope={id:'rebuild_losses',issues_only:false};
attempts[0].resolve({order_scope:scope,history:[{player_id:'1-3',raw_error:'Unrelated reason'}]});await tick();
assert.match(details.textContent,/Trace unavailable/);assert.doesNotMatch(details.textContent,/Unrelated reason/);
find('Retry trace').click();attempts[1].resolve({order_scope:scope,history:[{player_id:'1-2',outcome:'chain_error',translated:'Insufficient charge'}]});
await tick();assert.match(details.textContent,/Insufficient charge/);
assert.equal(details.querySelector('a').hash,'#lab/operations/order/rebuild_losses/subject/1-2');
const select=body.querySelector('select');select.value='online';select.dispatchEvent(new w.Event('change'));
fleets[1].resolve({...fleet,rows:[],total:0});await tick();assert.match(body.textContent,/No fleets in this condition/);
dom.window.close();console.log('Scoped hull health, paging, stale responses and missing readings passed.');
