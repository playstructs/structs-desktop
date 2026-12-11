import {JSDOM} from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const dom=new JSDOM('<main></main><dialog><section></section></dialog>',{url:'https://local.test/console/#decks',runScripts:'outside-only'});
const w=dom.window,d=w.document,host=d.querySelector('main'),detail=d.querySelector('dialog section');
for(const file of ['services','deck-proofs','attempt-comparison','lab-operations','decks'])w.eval(fs.readFileSync('frontend/console/'+file+'.js','utf8'));
const node=(tag,text,cls)=>Object.assign(d.createElement(tag),{textContent:text??'',className:cls||''});
const button=(text,onclick)=>Object.assign(node('button',text),{type:'button',onclick});
const facts=(body,pairs)=>{for(const [k,v] of pairs)body.append(node('p',k+' '+v));};
const inspect=(_,paint)=>{detail.replaceChildren();paint(detail,()=>true);};
const tick=()=>new Promise(r=>setTimeout(r,0)),click=(root,text)=>[...root.querySelectorAll('button')].find(b=>b.textContent===text).click();
let proofReads=0,stopped=[],historyReads=[],seat,wrongSigner=false;
const tasks=[
 {task_id:'9-22',target_id:'2-16',task_type:'RAID',run_id:'run-a',status:'waiting',block_start:16700,target_source:'live planetary shield',retunes:2},
 {task_id:'5-20',task_type:'BUILD',run_id:'run-b',status:'running',percent_complete:'30.5%'},
 {task_id:'5-21',task_type:'BUILD',run_id:'run-c',status:'completed',result_exists:true}
];
w.__TAURI__={core:{invoke:async(cmd,args)=>{
 if(cmd==='mcp_work'){assert.equal(args.proofTasksOnly,true);proofReads++;return {tasks,counts:{waiting:1,running:1,completed:1}};}
 if(cmd==='stop_hash_task'){stopped.push({...args});return null;}
 throw Error(cmd);
}}};
const services={...w.ConsoleServices,decks:async()=>({names:['Night-shift']}),deck:async()=>({seat,cards:[
 {id:'t',type:'tasks',params:{type:'RAID',status:'waiting'}},
 {id:'r',type:'results',params:{outcome:'failed',signer:'1-33'}}
]}),transactionHistory:async(limit,player)=>{
 historyReads.push([limit,player]);
 return {history:['success','timeout','settle_failed','skipped'].map((outcome,i)=>({player_id:wrongSigner?'1-55':player,outcome,record_id:String(i+1),ts_ms:1300+i,action:'/structs.structs.MsgStructBuildComplete',translated:outcome==='timeout'?'Event timed out':null}))};
}};
const ctx={host,services,node,button,facts,inspect,current:()=>true};
w.ConsoleDecks(ctx);await tick();assert.equal(proofReads,1);
assert.deepEqual([...host.querySelectorAll('tbody tr')].map(r=>r.cells[0].textContent),['9-22']);
click(host,'9-22');assert.deepEqual([...detail.querySelectorAll('a')].map(a=>a.hash),['#lab/lookup/object/9-22','#lab/lookup/object/2-16','#lab/operations/subject/9-22']);
assert.match(detail.textContent,/Started at block 16700/);click(detail,'Stop proof…');click(detail,'Keep hashing');assert.deepEqual(stopped,[]);
click(detail,'Stop proof…');click(detail,'Stop this proof');await tick();
assert.deepEqual(stopped,[{pid:'9-22',expectedRun:'run-a'}]);assert.equal(proofReads,2);
click(host,'Transaction results');await tick();assert.deepEqual(historyReads,[[200,'1-33']]);
assert.equal(host.querySelectorAll('tbody tr').length,2);assert.match(host.textContent,/Event timed out/);assert.match(host.textContent,/Settlement failed/);
assert.equal(host.querySelectorAll('option[value="failures"]').length,1);click(host,'Inspect');assert.match(detail.textContent,/Subject 1-33/);
wrongSigner=true;click(host.querySelector('.deck-content'),'Refresh');await tick();assert.match(host.textContent,/different subject/);
seat={owner:'1-90'};w.ConsoleDecks(ctx);await tick();assert.equal(proofReads,2);click(host,'Transaction results');await tick();assert.equal(historyReads.length,2);assert.match(host.textContent,/shared owner/);
w.ConsoleLabOperations({...ctx,routeHash:'#lab/operations/proofs'});await tick();assert.equal(proofReads,3);assert.equal(host.querySelectorAll('tbody tr').length,2);
const filter=host.querySelector('[aria-label="Proof state"]');filter.value='completed';filter.dispatchEvent(new w.Event('change'));click(host,'5-21');assert.equal([...detail.querySelectorAll('button')].some(b=>b.textContent==='Stop proof…'),false);
host.consoleCleanup();wrongSigner=false;
w.ConsoleLabOperations({...ctx,routeHash:'#lab/operations/subject/9-22'});await tick();assert.deepEqual(historyReads.at(-1),[200,'9-22']);
assert.match(host.textContent,/Attempts for 9-22/);dom.window.close();console.log('Proof and result tracing: saved filters, per-signer history, read-only seats, target lookup and exact run cancellation passed.');
