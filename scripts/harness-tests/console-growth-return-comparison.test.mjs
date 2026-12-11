import {JSDOM} from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';

const dom=new JSDOM('<main></main>',{url:'https://structs.test/',runScripts:'outside-only'});
const w=dom.window,d=w.document,host=d.querySelector('main');
for(const file of ['command-syntax','retention-players','growth-return-comparison','lab']){
  w.eval(fs.readFileSync('frontend/console/'+file+'.js','utf8'));
}
const node=(tag,text,cls)=>Object.assign(d.createElement(tag),{textContent:text??'',className:cls||''});
const button=(text,fn,cls)=>Object.assign(node('button',text,cls),{onclick:fn});
const tick=()=>new Promise(r=>setTimeout(r,0));
const week='2026-11-16',latest='2026-11-23',base='#lab/growth/view/all/tutorial/players/30/0/source/finished';
const weeks=(joined,returned)=>[{week:latest,joined,retained_w2:null},{week,joined,retained_w2:returned,retained_w1:joined,ledger_unread:0,activity_unread:1}];
const segments=['finished','skipped','none','quit'].map((key,i)=>({key,pirate_cohorts:{weeks:weeks([2,8,0,1][i],[1,2,0,2][i]),windows:[]}}));
segments[0].pirate_cohorts.weeks[1].players=['1-5','1-6'].map((player_id,i)=>({player_id,name:player_id,joined:week,first_play:i?{}:{2:'2026-11-23'}}));
segments[1].pirate_cohorts.weeks[1].exact=false;
let reads=0,command;
const services={growthTelemetry:async()=>{reads++;return {segments};}};
Object.defineProperty(w.navigator,'clipboard',{value:{writeText:async text=>{command=text;}}});
async function mount(hash){w.location.hash=hash;w.ConsoleGrowth({host,node,button,services,current:()=>true});await tick();await tick();}
await mount(base);
const panel=host.querySelector('.return-comparison');
panel.open=true;await tick();
const [date,period]=panel.querySelectorAll('.filters select');
assert.equal(date.value,week);assert.equal(period.value,'2');
const rows=panel.querySelector('table').tBodies[0].rows;
assert.match(rows[0].cells[2].textContent,/50%1 \/ 2/);assert.match(rows[1].cells[2].textContent,/25%2 \/ 8/);
assert.match(rows[1].textContent,/Approximate join week/);
assert.equal(rows[2].cells[2].textContent,'No joiners');assert.equal(rows[3].cells[2].textContent,'Unavailable');
const inspect=rows[0].querySelector('button');inspect.click();
assert.match(panel.querySelector('.retention-players').textContent,/1 of 2 with recorded play/);
assert.equal(panel.querySelector('.retention-players tbody a').hash,'#lab/lookup/object/1-6');
panel.querySelector('.retention-players button').click();assert.equal(d.activeElement,inspect);
const change=(input,value)=>{input.value=value;input.dispatchEvent(new w.Event('change'));};
change(date,latest);assert.match(rows[0].textContent,/Window still open/);
change(date,week);change(period,'1');assert.match(rows[1].cells[2].textContent,/100%8 \/ 8/);assert.equal(reads,1);
await [...host.querySelectorAll('button')].find(b=>b.textContent==='Copy view for ⌘K').onclick();
const route=w.ConsoleCommandSyntax.parse(command);assert.ok(route.hash.endsWith('/retention/'+week+'/1'));
await mount(route.hash);assert.ok(host.querySelector('.return-comparison').open);
assert.equal(host.querySelector('.return-comparison .filters select:last-of-type').value,week);
const missing=base+'/retention/2026-10-05/4';
await mount(missing);assert.equal(host.querySelector('.return-comparison select').value,'2026-10-05');
assert.match(host.querySelector('.return-comparison tbody').textContent,/Unavailable/);
for(const path of [base+'/retention/2026-02-30/2',base+'/retention/2026-11-17/2',base+'/retention/'+week+'/9',base.replace('tutorial','combined')+'/retention/'+week+'/2'])assert.equal(w.ConsoleCommandSyntax.growthRoute(path),null);
await mount(base);assert.equal(host.querySelector('.return-comparison').open,false);
dom.window.close();console.log('Matched return cohorts preserve join week, denominator, coverage, individual records and shareable views.');
