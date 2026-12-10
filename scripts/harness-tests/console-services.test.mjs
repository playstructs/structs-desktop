import {JSDOM} from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
const dom=new JSDOM('',{url:'https://console.test',runScripts:'outside-only'}),w=dom.window;
Object.defineProperty(w.crypto,'randomUUID',{value:randomUUID});
let actor='1-1',writes=[];
const rows=Array.from({length:30},(_,i)=>({player_id:'1-'+(i+100),role:'raider',profile:'raider'}));
w.__TAURI__={core:{invoke:async(cmd,args)=>{
 if(cmd==='mcp_roster')return {rows:[{player_id:actor,role:'primary'},...rows],read_at_ms:1000,refreshed_at_ms:900,native_stream_current:true,perception:{age_s:2800,refresh_every_s:3600}};
 if(cmd==='mcp_profiles_get')return {profiles:[{id:'industry'}]};
 if(cmd==='mcp_config_set'){
  const saved=JSON.parse(w.localStorage.getItem('structs.console.assignment.1-1'));
  assert.equal(saved.rows.find(r=>r.id===args.payload.player).state,'Unconfirmed');
  writes.push(args);if(args.payload.player==='1-103')throw Error('No acknowledgement');return {ok:true};
 }
 throw Error(cmd);
}}};
w.eval(fs.readFileSync('frontend/console/services.js','utf8'));
const freshness=(await w.ConsoleServices.armada()).freshness;assert.equal(freshness.readAt,1000);assert.equal(freshness.streamCurrent,true);assert.equal(freshness.perception.age_s,2800);
const plan={operator:'1-1',target:'industry',rows:rows.map(r=>({id:r.player_id,before:'raider',name:r.player_id}))};
actor='1-2';await assert.rejects(()=>w.ConsoleServices.assign(plan,()=>{}),/Account changed/);assert.equal(writes.length,0);
actor='1-1';rows[0].profile='changed';await assert.rejects(()=>w.ConsoleServices.assign(plan,()=>{}),/assignments changed/);assert.equal(writes.length,0);rows[0].profile='raider';
rows.push({player_id:'1-9999',role:'founder'});await assert.rejects(()=>w.ConsoleServices.assign({...plan,rows:[{id:'1-9999',before:'founder'}]},()=>{}),/Selected assignments changed/);assert.equal(writes.length,0);
const report=await w.ConsoleServices.assign(plan,()=>{});
assert.equal(writes.length,24);assert.equal(new Set(writes.map(r=>r.payload.request_id)).size,24);
assert.equal(report.rows[3].state,'Unconfirmed');assert.equal(report.rows[24].state,'Not attempted');assert.equal(report.rows[0].state,'Confirmed');
assert.equal(JSON.parse(w.localStorage.getItem('structs.console.assignment.1-1')).rows[24].state,'Not attempted');
assert.equal(report.finished,true);
const resume={operator:plan.operator,target:plan.target,previousReport:report.id,rows:plan.rows.slice(24)};
await assert.rejects(()=>w.ConsoleServices.assign({...resume,rows:[plan.rows[3],...resume.rows]},()=>{}),/Remaining assignments changed/);
const completed=await w.ConsoleServices.assign(resume,()=>{});
assert.deepEqual(writes.slice(24).map(call=>call.payload.player),resume.rows.map(row=>row.id));
assert.equal(completed.rows.length,30);assert.equal(completed.rows[3].requestId,report.rows[3].requestId);
assert.equal(completed.rows[3].state,'Unconfirmed');assert.equal(completed.rows[29].state,'Confirmed');
await assert.rejects(()=>w.ConsoleServices.assign(resume,()=>{}),/report changed/);assert.equal(writes.length,30);
assert.equal(w.ConsoleServices.assignmentHistory(plan.operator).length,0);
const nextPlan={...plan,rows:plan.rows.slice(0,1)};
await w.ConsoleServices.assign(nextPlan,()=>{});
let history=w.ConsoleServices.assignmentHistory(plan.operator);
assert.equal(history.length,1);assert.equal(history[0].id,completed.id);
assert.equal(history[0].rows[3].requestId,report.rows[3].requestId);
assert.equal(w.ConsoleServices.assignmentHistory('1-2').length,0);
for(let i=0;i<10;i++)await w.ConsoleServices.assign(nextPlan,()=>{});
history=w.ConsoleServices.assignmentHistory(plan.operator);
assert.equal(history.length,9);assert.equal(new Set(history.map(r=>r.id)).size,9);
// Without Web Locks, overlapping submits within one window still share a guard.
let release,entered;
const gate=new Promise(resolve=>{release=resolve;});
const started=new Promise(resolve=>{entered=resolve;});
const invoke=w.__TAURI__.core.invoke;
w.__TAURI__.core.invoke=async(cmd,args)=>{
 if(cmd==='mcp_config_set'){entered();await gate;}
 return invoke(cmd,args);
};
const pending=w.ConsoleServices.assign(nextPlan,()=>{});
await started;
const beforeOverlap=w.localStorage.getItem('structs.console.assignment.1-1');
await assert.rejects(w.ConsoleServices.assign(nextPlan,()=>{}),/batch is running/);
assert.equal(w.localStorage.getItem('structs.console.assignment.1-1'),beforeOverlap);
release();assert.equal((await pending).rows[0].state,'Confirmed');
assert.equal((await w.ConsoleServices.assign(nextPlan,()=>{})).rows[0].state,'Confirmed');
console.log('Assignment adapter: account/changed-plan checks, write-ahead records and stop on unknown response passed.');dom.window.close();
