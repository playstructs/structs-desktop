import {JSDOM} from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const dom=new JSDOM('<main></main>',{runScripts:'outside-only'}),w=dom.window,d=w.document;
w.eval(fs.readFileSync('frontend/console/deck-attention.js','utf8'));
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
finish({players:[{load_mw:100,margin_pct:0},{load_mw:0,margin_pct:0},{load_mw:100,margin_pct:null}]});await tick();
assert.match(d.querySelector('li').textContent,/1 player at or above/);assert.equal(d.querySelector('a[href*="defence/plan"]').hash,'#guild/0-6/defence/plan/%24plan%2Fa%3Ab%2B9');assert.match(d.body.textContent,/2 settings apply/);assert.match(d.body.textContent,/5 items.*unavailable for Reactor fuel/);
services.needsYou=async()=>({rows:[]});services.raids=async()=>({raids:[]});services.networkHealth=async()=>({loops_wedged:[]});services.infusions=async()=>({totals:{dead_fuel_ualpha:0}});
services.operations=async()=>({hash_config:{enabled:true,max_concurrent:1},counts:{waiting:0}});
d.querySelector('button').click();finish({players:[]});await tick();assert.equal(d.querySelectorAll('li').length,0);assert.match(d.body.textContent,/No items need attention/);
d.querySelector('button').click();active=false;finish({players:[{margin_pct:-1,load_mw:5}]});await tick();assert.equal(d.querySelectorAll('li').length,0);
dom.window.close();console.log('Deck attention: partial reads, ranked results, exact planet, quiet and stale views passed.');
