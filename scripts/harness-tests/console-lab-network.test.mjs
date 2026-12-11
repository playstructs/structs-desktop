import {JSDOM} from 'jsdom';import fs from 'node:fs';import assert from 'node:assert/strict';const dom=new JSDOM('<main></main>',{runScripts:'outside-only'}),w=dom.window,d=w.document;for(const name of ['attempt-comparison','lab-operations','interval-attempts','health-history','lab-network'])w.eval(fs.readFileSync('frontend/console/'+name+'.js','utf8'));const node=(t,text,cls)=>{const n=d.createElement(t);if(cls)n.className=cls;if(text!=null)n.textContent=text;return n;},button=(text,fn)=>{const n=node('button',text);n.onclick=fn;return n;},tick=()=>new Promise(r=>setTimeout(r,0));let fail=false;const services={networkHealth:async()=>{if(fail)throw Error('Disconnected');return {verdict:{line:'System degraded',parts:[{group:'relays',name:'Relay',word:'Stalled',words:['No recent blocks']}]},sync_age_ms:12000,sync_interval_ms:5000,telemetry_dropped:0,guild_api_requests:{total:0,this_minute:0,last_minute:0},agent:{last_call_ms:null}};}};w.ConsoleLabNetwork({host:d.querySelector('main'),services,node,button,current:()=>true});await tick();assert.match(d.body.textContent,/System degraded/);assert.match(d.body.textContent,/12 s/);assert.match(d.body.textContent,/still in progress/);assert.equal(d.querySelectorAll('tbody tr')[0].textContent,'Guild API000');assert.match(d.querySelectorAll('tbody tr')[1].textContent,/Unavailable/);let historyReads=0;services.networkHealthHistory=async()=>{historyReads++;return {verdict_changes:[{t_ms:100,verdict:'degraded'},{t_ms:200,verdict:'ok'}]};};
const history=d.querySelector('details');history.open=true;await tick();assert.equal(historyReads,1);
const changes=history.querySelectorAll('li');assert.match(changes[0].textContent,/OK$/);assert.match(changes[1].textContent,/Degraded \(first reading\)/);
let finishSlow;
const bins=[0,60000,120000,180000,240000];
const measured={bins,from_ms:500,now_ms:245000,bin_ms:60000,verdict:['degraded','ok',null,'stopped','stopped'],verdict_changes:[],loops:[{loop:'defend',runs:[0,0,2,3,4],with_errors:[0,0,0,0,1]}],signatures:[{who:'Defend',outcomes:{signed:[0,0,51,0,3],refused:[0,0,0,0,1]}}],faults:[{t_ms:240050,severity:'warn',words:'Signing delayed'}]};
services.networkHealthHistory=async period=>period==='7d'?new Promise(resolve=>finishSlow=resolve):measured;
const period=history.querySelector('select');period.value='7d';period.onchange();period.value='1h';period.onchange();await tick();finishSlow({verdict_changes:[]});await tick();
const range=history.querySelector('[type=range]');assert.equal(range.value,'4');assert.match(range.getAttribute('aria-valuetext'),/Stopped/);assert.match(history.textContent,/Signing delayed/);assert.match(history.textContent,/1 run with errors/);assert.match(history.textContent,/3 signed/);
history.querySelector('.health-intervals .actions button').click();assert.equal(range.value,'0');range.value='2';range.oninput();assert.match(range.getAttribute('aria-valuetext'),/No reading/);assert.match(history.textContent,/defend · 2 runs/);assert.doesNotMatch(history.textContent,/Signing delayed/);
const interval=history.querySelector('.interval-attempts'), calls=[];
const oldResult=(start,end,includeEnd,issues,id)=>({start_ms:start,end_ms:end,include_end:includeEnd,issues_only:issues,
  history:Array.from({length:id?1:50},(_,i)=>({record_id:String(id?1:51-i),ts_ms:start+100,context:'auto_raid',action:'MsgFleetMove',outcome:issues?'chain_error':'success',player_id:'1-17'})),
  next:id?null:'2'});
let rejectPage=true,late;
services.intervalAttempts=async(start,end,includeEnd,issues,id)=>{
  calls.push([start,end,includeEnd,issues,id]);
  if(id&&rejectPage){rejectPage=false;throw Error('Interrupted');}
  if(issues)return new Promise(resolve=>late=()=>resolve(oldResult(start,end,includeEnd,issues,null)));
  return oldResult(start,end,includeEnd,issues,id);
};
interval.open=true;await tick();assert.deepEqual(calls[0],[120000,180000,false,false,null]);
const press=(root,text)=>[...root.querySelectorAll('button')].find(b=>b.textContent===text).click();
press(interval,'Older');await tick();assert.match(interval.textContent,/Interrupted/);press(interval,'Retry');await tick();
assert.equal(calls.at(-1)[4],'2');assert.match(interval.textContent,/Attempt 51/);
press(interval,'Newer');await tick();assert.equal(calls.at(-1)[4],null);
const outcome=interval.querySelector('select');outcome.value='issues';outcome.onchange();await tick();range.value='4';range.oninput();
late();await tick();assert.equal(history.querySelectorAll('.interval-records tbody tr').length,0);
const finalInterval=history.querySelector('.interval-attempts');finalInterval.open=true;await tick();assert.equal(finalInterval.querySelector('select').value,'issues');assert.deepEqual(calls.at(-1),[240000,245000,true,true,null]);
fail=true;d.querySelector('header button').click();await tick();assert.match(d.body.textContent,/Disconnected/);assert.match(d.body.textContent,/Showing readings from/);assert.match(d.body.textContent,/System degraded/);
let callsToHealth=0,completeRead;
services.networkHealth=()=>{callsToHealth++;return new Promise(resolve=>completeRead=resolve);};
const timers=new Map();let nextTimer=0,hidden=false;
w.setTimeout=(fn,ms)=>{timers.set(++nextTimer,{fn,ms});return nextTimer;};
w.clearTimeout=id=>timers.delete(id);
Object.defineProperty(d,'hidden',{get:()=>hidden});
const cadence=d.querySelector('header select');cadence.value='15000';cadence.onchange();
const timer=[...timers.values()][0];assert.equal(timer.ms,15000);timer.fn();
d.querySelector('header button').click();assert.equal(callsToHealth,1);
const reply={verdict:{line:'System OK',parts:[]},verify:{source:'lcd',snapshot_hits:0,failovers_to_lcd:2},
  lcd_requests:{top_paths_at_ms:60000,top_paths:[{path:'/structs/<safe>',count:17}]},guild_api_requests:{top_paths:[]}};
completeRead(reply);await tick();
assert.equal(d.querySelector('header button').textContent,'Refresh');assert.equal(d.querySelector('.network-paths code').textContent,'/structs/<safe>');
assert.match(d.querySelector('.network-paths').textContent,/Minute starting/);assert.equal(d.querySelectorAll('safe').length,0);
assert.match(d.querySelector('.network-verification').textContent,/Chain LCD.*Snapshot hits0.*Fallbacks to LCD2/);
assert.equal(d.querySelector('.health-history'),history);assert.equal(range.value,'4');
press(d,'Guild API');assert.match(d.querySelector('.network-paths').textContent,/No paths recorded/);
hidden=true;d.dispatchEvent(new w.Event('visibilitychange'));assert.equal(timers.size,0);
hidden=false;d.dispatchEvent(new w.Event('visibilitychange'));assert.equal(timers.size,1);
[...timers.values()][0].fn();assert.equal(callsToHealth,2);
d.querySelector('main').consoleCleanup();completeRead({verdict:{line:'Detached',parts:[]}});await tick();
assert.doesNotMatch(d.body.textContent,/Detached/);assert.equal(timers.size,0);
console.log('Network diagnostics: health history, path minutes, verification counters, stale reads, polling and teardown passed.');dom.window.close();
