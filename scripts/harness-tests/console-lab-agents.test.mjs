import {JSDOM} from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';

const dom=new JSDOM('<main></main>',{runScripts:'outside-only',url:'https://console.test/#lab/operations/agents'});
const w=dom.window,d=w.document,host=d.querySelector('main');
for(const name of ['destinations','command-syntax','services','execution','lab-agents','attempt-comparison','lab-operations'])
  w.eval(fs.readFileSync('frontend/console/'+name+'.js','utf8'));
const node=(tag,text,cls)=>{const el=d.createElement(tag);if(text!=null)el.textContent=text;if(cls)el.className=cls;return el;};
const button=(label,fn)=>{const b=node('button',label);b.onclick=fn;return b;};
const find=text=>[...host.querySelectorAll('button')].find(b=>b.textContent===text);
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
const task={id:'proof',summary:'mine 5-17',status:'working',progress:'Mining · 41%',tool:'structs_action',objects:['5-17'],created_at:'2026-12-01T12:00:00Z',updated_at:'2026-12-01T12:05:00Z'};
const sequence={...task,id:'seq-A',tool:'structs_sequence',summary:'3-step sequence',status:'completed',has_sequence_report:true,sequence_outcome:'paused',sequence_reason:'at step 2 — charge wait budget exhausted.',objects:[]};
let reportId=sequence.id,reportShown=true;
const reportBody=node('div');
const inspect=(_title,render)=>{reportBody.replaceChildren();render(reportBody,()=>reportShown);};
Object.defineProperty(d,'hidden',{value:false,configurable:true});
let poll=null;
w.setTimeout=(fn,ms)=>{assert.equal(ms,15000);poll=fn;return 1;};
w.clearTimeout=()=>{poll=null;};
let fail=false,resolveEarlier=null,hold=false,calls=[];
w.__TAURI__={core:{invoke:async(cmd,args)=>{
  calls.push({cmd,args});
  if(cmd==='mcp_agent_tasks'){
    if(hold)return new Promise(resolve=>resolveEarlier=resolve);
    if(fail)throw Error('Archive offline');
    return {total:3,tasks:[task,sequence,{...task,id:'guard',summary:'guard 5-77',status:'completed',progress:'Starting',tool_error:true,reason:'Charge < 5',objects:['5-77','5-77/invalid']}]};
  }
  if(cmd==='mcp_sequence_report'){
    assert.equal(args.taskId,sequence.id);
    return {task_id:reportId,report:'Sequence: 3 step(s)\nStep 1: defend → assigned\nStep 2: defend → charge < 5\n⏸ PAUSED at step 2 — charge wait budget exhausted.'};
  }
  if(cmd==='mcp_feed_lines')return {lines:[{id:'action',actor:'AGENT',words:'Assigned guards',lines:[{actor:'ORDER',words:'Another worker'}],subject:{kind:'player',id:'1-39'}}]};
  throw Error('Unexpected native command '+cmd);
}}};
w.ConsoleLabOperations({node,button,inspect,host,services:w.ConsoleServices,current:()=>true});
await tick();
assert.equal(calls.length,1);
assert.equal(typeof poll,'function');
assert.match(host.querySelector('summary').textContent,/mine 5-17Working.*Mining · 41%/);
const filter=host.querySelector('select');filter.value='tool_error';filter.onchange();
let row=host.querySelector('.agent-task-list details');
assert.equal(host.querySelectorAll('.agent-task-list details').length,1);
assert.match(row.textContent,/Tool error.*Charge < 5/);
assert.equal(row.querySelectorAll('a').length,1);
row.open=true;find('Refresh').click();await tick();
assert.ok(host.querySelector('.agent-task-list details[open]'));
fail=true;find('Refresh').click();await tick();assert.match(host.textContent,/Showing the last reading.*Archive offline/);
assert.ok(host.querySelector('.agent-task-list details[open]'));
find('Recorded actions').click();await tick();assert.equal(calls.at(-1).args.actor,'AGENT');
assert.equal(poll,null);
assert.match(host.querySelector('.execution-list').textContent,/Assigned guards/);
assert.doesNotMatch(host.querySelector('.execution-list').textContent,/Another worker/);
assert.equal(host.querySelector('.execution-list a').hash,'#lab/lookup/object/1-39');
find('Agent tasks').click();fail=false;hold=true;find('Refresh').click();hold=false;find('Refresh').click();await tick();
resolveEarlier({total:0,tasks:[]});await tick();assert.match(host.textContent,/guard 5-77/);
task.progress='Mining · 52%';
poll();await tick();filter.value='';filter.onchange();
assert.match(host.textContent,/Mining · 52%/);
filter.value='paused';filter.onchange();
row=host.querySelector('.agent-task-list details');row.open=true;
assert.equal(host.querySelectorAll('.agent-task-list details').length,1);
assert.match(row.querySelector('summary').textContent,/Sequence paused.*at step 2/);
assert.ok(!calls.some(call=>call.cmd==='mcp_sequence_report'));
reportId='seq-B';find('Read sequence report').click();await tick();assert.match(reportBody.textContent,/report unavailable/);
reportId=sequence.id;reportBody.querySelector('button').click();await tick();
assert.deepEqual([...reportBody.querySelectorAll('.agent-sequence-report strong')].map(el=>el.textContent),['Step 1: defend','Step 2: defend']);
assert.match(reportBody.textContent,/charge < 5/);
reportShown=false;find('Read sequence report').click();await tick();assert.equal(reportBody.querySelector('.agent-sequence-report'),null);
host.consoleCleanup();assert.equal(poll,null);
assert.equal(w.ConsoleCommandSyntax.parse('agent').hash,'#lab/operations/agents');
console.log('Agent tasks, tool errors, scoped activity, stale refresh and command navigation passed.');
dom.window.close();
