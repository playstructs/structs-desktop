import {JSDOM} from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const dom=new JSDOM('<main></main>',{runScripts:'outside-only'}),w=dom.window,d=w.document;
for(const file of ['map-action','comms','deck-attention'])w.eval(fs.readFileSync('frontend/console/'+file+'.js','utf8'));
const node=(tag,text)=>Object.assign(d.createElement(tag),{textContent:text??''});
const button=(text,onclick)=>Object.assign(node('button',text),{onclick});
const tick=()=>new Promise(r=>setTimeout(r,0));
let finish,active=true;
const services={powerMargins:()=>new Promise(r=>finish=r),raids:async()=>({raids:[{planet_id:'2-17',live:true,our_side:'both'},{live:true,our_side:'defender',stale:true}]}),
  needsYou:async()=>({rows:[{kind:'war_plan',title:'Plan 4',reason:'2 settings apply',plan:{act:'war_plan_adopt',args:{guild:'0-6',event_id:'$plan/a:b+9'}}}]}),
  networkHealth:async()=>({loops_wedged:['sweep']}),transactionSnapshot:async()=>({history:[]}),infusions:async()=>{throw Error('Unavailable');},
  operations:async()=>({hash_config:{enabled:false}}),combatRelationships:async()=>({raid:{enabled:false},targets:[]})};
w.ConsoleDeckAttention({host:d.querySelector('main'),card:{},node,button,services,current:()=>active});
await tick();assert.equal(d.querySelector('li a').hash,'#spectator/planet/2-17');assert.match(d.body.textContent,/Reading 1 more/);
finish({players:[{state:'limit'},{state:'idle'},{state:'clear'}]});await tick();
assert.match(d.querySelector('li').textContent,/1 player at or above/);assert.ok(d.querySelector('a[href="#energy/margins"]'));assert.equal(d.querySelector('a[href*="defence/plan"]').hash,'#guild/0-6/defence/plan/%24plan%2Fa%3Ab%2B9');assert.match(d.body.textContent,/2 settings apply/);assert.match(d.body.textContent,/5 items.*unavailable for Reactor fuel/);
const lead={kind:'rally',title:'Defend North Ring',subject:{id:'2-37'},plan:{act:'rally_answer',args:{guild:'0-6',room:'!guild:review',event_id:'$original/a',planet:'2-37'}}};
const own={kind:'raid_on_us',subject:{id:'2-38'},title:'Raid on our planet',plan:{act:'map',args:{rally:{guild:'0-6',room:'!guild:review',event_id:'$other'}}}};
const oldWatch={kind:'rally',title:'Watch outer ring',plan:{act:'map',args:{planet_id:'2-39'}}};
services.needsYou=async()=>({rows:[lead,lead,own,oldWatch,{kind:'rally',plan:{}}]});
let maps=[];services.openMap=async planet=>maps.push(planet);
d.querySelector('button').click();finish({players:[]});await tick();
assert.equal(d.querySelectorAll('[data-notice=rally]').length,3);
const [first,second,third]=d.querySelectorAll('[data-notice=rally]');
assert.equal(first.querySelector('a').hash,'#guild/0-6/defence/rally/%24original%2Fa');
assert.equal(first.querySelector('a[href^="#comms/"]').hash,'#comms/0-6/!guild%3Areview/event/%24original%2Fa');
assert.equal(second.querySelector('a').hash,'#guild/0-6/defence/rally/%24other');
assert.equal(third.querySelector('a'),null);
for(const row of [first,second,third])row.querySelector('button').click();
await tick();assert.deepEqual(maps,['2-37','2-38','2-39']);
assert.match(d.body.textContent,/unavailable for .*Guild notices/);
w.__BOARD_WEB__=true;d.querySelector('button').click();finish({players:[]});await tick();
assert.equal(d.querySelector('[data-notice=rally] a[href*="spectator"]').hash,'#spectator/planet/2-37');
services.needsYou=async()=>({rows:[]});services.raids=async()=>({raids:[]});services.networkHealth=async()=>({loops_wedged:[]});services.infusions=async()=>({totals:{dead_fuel_ualpha:0}});
services.operations=async()=>({hash_config:{enabled:true,max_concurrent:1},counts:{waiting:0}});
d.querySelector('button').click();finish({players:[]});await tick();assert.equal(d.querySelectorAll('li').length,0);assert.match(d.body.textContent,/No items need attention/);
d.querySelector('button').click();active=false;finish({players:[{margin_pct:-1,load_mw:5}]});await tick();assert.equal(d.querySelectorAll('li').length,0);
dom.window.close();console.log('Deck attention: partial reads, ranked results, exact planet, quiet and stale views passed.');
