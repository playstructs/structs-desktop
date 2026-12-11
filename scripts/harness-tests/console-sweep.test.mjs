import assert from 'node:assert/strict';
import fs from 'node:fs';
import {JSDOM} from 'jsdom';

const dom=new JSDOM('<main></main>',{runScripts:'outside-only'});
const w=dom.window,d=w.document,body=d.querySelector('main');
for(const name of ['services','transfers','sweep'])w.eval(fs.readFileSync('frontend/console/'+name+'.js','utf8'));
const operator='1-20',players=Array.from({length:31},(_,i)=>'1-'+(100+i));
const entries=players.slice(0,29).map((id,i)=>({player_id:id,index:i+1,name:'Pilot '+i,amount_ualpha:'1000001',alpha_before:2}));
let ackBehaviour=true,actualOwner=operator,requests=[],active=true,handler,unsub=0,closeDuringListen=false;
w.__TAURI__={core:{invoke:async(cmd,{request})=>{
  assert.equal(cmd,'mcp_mass_action');requests.push(request);
  if(request.mode==='dry_run'){
    return {respect_behaviour:ackBehaviour&&request.args.respect_behaviour,entries,skipped:[{player_id:players[29],reason:'low charge'}],to_owner_id:actualOwner};
  }
  handler('board-mass-done',{job_id:'different',action:'sweep_alpha',ok:999});
  handler('board-mass-done',{job_id:'sweep-22',action:'sweep_alpha',ok:26,failed:2,failed_players:players.slice(0,2).map((player_id,i)=>({player_id,stage:i?'preflight':'submit',reason:'Low charge'}))});
  return {job_id:'sweep-22',accepted:28,skipped_stale:1,skipped_players:[players[2]]};
}}};
const node=(tag,text,cls)=>{const el=d.createElement(tag);if(text!=null)el.textContent=text;if(cls)el.className=cls;return el;};
const button=(text,fn,cls)=>{const el=node('button',text,cls);el.type='button';el.onclick=fn;return el;};
const services={...w.ConsoleServices,
  orderSettings:async()=>({min_charge:8,min_send_alpha:1,keep_reserve_alpha:0.5,include_bait:false}),
  sweepEvents:async fn=>{handler=fn;if(closeDuringListen)active=false;return ()=>{unsub++;};}
};
const facts=(parent,rows)=>rows.forEach(r=>parent.append(node('p',r.join(' · '))));
const mount=(scope=players,options={})=>{body.consoleCleanup?.();body.replaceChildren();active=true;return w.ConsoleSweep({services,node,button,facts,players:scope,operator,...options,inspect:(_,fn)=>fn(body,()=>active)});};
const tick=()=>new Promise(r=>setTimeout(r,0));
await mount();
const submit=()=>body.querySelector('button.primary');
assert.match(body.textContent,/31 selected/);assert.match(body.textContent,/29\.000029 g/);
assert.equal(requests[0].players.length,31);assert.equal(requests[0].args.to_owner_id,operator);
const sourceSearch=body.querySelector('input[type=search]');sourceSearch.value=players[30];sourceSearch.dispatchEvent(new w.Event('input'));
assert.match(body.querySelector('li').textContent,/Unavailable in this roster/);
const input=body.querySelector('input[type=number]');input.value='2';input.dispatchEvent(new w.Event('input',{bubbles:true}));assert.equal(submit(),null);
body.querySelector('form').requestSubmit();await tick();assert.equal(requests.at(-1).args.keep_reserve,2);
const apply=submit();apply.click();apply.click();await tick();
assert.equal(requests.filter(r=>r.mode==='execute').length,1);
assert.equal(requests.at(-1).plan,entries);assert.equal(requests.at(-1).players,players);
assert.match(body.textContent,/28 transfers · 1 skipped/);assert.match(body.textContent,/26 submitted · 2 failed/);
assert.match(body.textContent,/Failed transfers · 1/);assert.match(body.textContent,/Skipped after review · 1/);
assert.ok(body.querySelector('a[href="#lab/operations/order/sweep/subject/1-100/issues"]'));
assert.equal(body.querySelector('a').hash,'#lab/operations/order/sweep');assert.ok(unsub);
actualOwner='1-777';await mount(null);assert.equal(submit(),null);assert.match(body.textContent,/destination or roster changed/);
actualOwner=operator;await mount();closeDuringListen=true;submit().click();await tick();assert.equal(requests.filter(r=>r.mode==='execute').length,1);
closeDuringListen=false;
await mount(players,{outsideIds:[players[0]]});
const outside=[...body.querySelectorAll('details')].find(el=>el.querySelector('summary').textContent.startsWith('Selected outside'));
assert.equal(outside.querySelector('li').textContent,players[0]);
const before=requests.length;await mount([],{filtered:true});assert.equal(requests.length,before);assert.equal(submit(),null);
ackBehaviour=false;await mount(players,{filtered:true});assert.equal(submit(),null);assert.match(body.textContent,/could not verify Behaviour/);
ackBehaviour=true;await mount(players,{filtered:true});assert.ok(body.querySelector('input[type=checkbox]'));
assert.equal(requests.at(-1).args.respect_behaviour,true);submit().click();await tick();
assert.equal(requests.at(-1).mode,'execute');assert.equal(requests.at(-1).args.respect_behaviour,true);
assert.equal(requests.at(-1).players,players);assert.equal(requests.at(-1).plan,entries);
const failures=[{player_id:players[0],name:'Ember',stage:'submit',reason:'Balance changed'},
  {player_id:players[1],stage:'preflight',reason:'No longer held'}];
const run={job_id:'sweep-22',scope:'selected',started_ms:10000,to_owner_id:operator,total:28,ok:26,
  failed_players:failures,skipped_players:[players[2]],finished:true};
let snapshot=run,scheduled;
const executeCount=requests.filter(r=>r.mode==='execute').length;
w.setTimeout=fn=>{scheduled=fn;return 1;};w.clearTimeout=()=>{scheduled=null;};
const resultServices={latestSweep:async id=>{assert.equal(id,operator);return snapshot;}};
const reopen=()=>{body.consoleCleanup?.();body.replaceChildren();return w.ConsoleSweepResult({services:resultServices,node,button,facts,operator,
  inspect:(_,fn)=>fn(body,()=>true)});};
await reopen();
assert.match(body.textContent,/26 submitted · 2 failed/);
assert.match(body.textContent,/Selected Replicants/);assert.match(body.textContent,/Reviewed · 29/);
assert.match(body.textContent,/Stopped before signing · 1/);assert.match(body.textContent,/Skipped after review · 1/);
assert.equal(body.querySelector('li a').hash,'#lab/operations/order/sweep/subject/1-100/issues');
assert.ok(!body.querySelector('a[href*="1-101"]'));
snapshot={...run,ok:4,failed_players:[],finished:false};await reopen();
assert.match(body.textContent,/4 of 28 processed/);assert.ok(scheduled);
snapshot=run;await scheduled();assert.match(body.textContent,/Finished · 26 submitted/);
snapshot=null;await reopen();assert.match(body.textContent,/No sweep/);
snapshot={...run,to_owner_id:'1-21'};await reopen();assert.doesNotMatch(body.textContent,/Ember/);
assert.equal(requests.filter(r=>r.mode==='execute').length,executeCount);
dom.window.close();console.log('Sweep review: scoped preview, exact amounts, paging, plan echo, stale recipient, early completion and dismissed review passed.');
