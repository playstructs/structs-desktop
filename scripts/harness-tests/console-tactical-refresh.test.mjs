import {JSDOM} from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const dom=new JSDOM('<main></main>',{runScripts:'outside-only'});
const w=dom.window,d=w.document,host=d.querySelector('main');
for(const file of ['spectator','spectator-map','spectator-roster'])
  w.eval(fs.readFileSync('frontend/console/'+file+'.js','utf8'));
const node=(tag,label,cls)=>Object.assign(d.createElement(tag),{textContent:label??'',className:cls||''});
const button=(label,fn)=>Object.assign(node('button',label),{onclick:fn});
const facts=(parent,rows)=>rows.forEach(row=>parent.append(node('p',row.join(' '))));
const tank={id:'5-2',type_name:'Tank',side:'defender',ambit:'land',health:10,max_health:10};
const snapshot={planet_id:'2-8',structs:[tank]};
let refresh;
w.ConsoleSpectatorLive=({onSnapshot})=>{refresh=onSnapshot;};
w.ConsoleSpectatorActivity=()=>({receive(){}});
w.ConsoleSpectator({host,node,button,facts,current:()=>true,inspect:(_,render)=>render(host,()=>true),
  services:{raidState:async()=>({snapshot}),raidLog:async()=>({planet_id:'2-8',rows:[]})},
  detailOnly:true,routeHash:'#spectator/planet/2-8'});
await new Promise(resolve=>setTimeout(resolve,0));
const filter=(label,value,event)=>{const field=d.querySelector('[aria-label="'+label+'"]');field.value=value;field.dispatchEvent(new w.Event(event));};
filter('Find structures','tank','input');filter('Structure side','defender','change');filter('Structure ambit','land','change');
[...host.querySelectorAll('button')].find(b=>b.textContent==='Show tactical view').click();
d.querySelector('.tactical-unit').click();
refresh({...snapshot,structs:[{...tank,health:3}]});
assert.equal(d.querySelector('[aria-label="Find structures"]').value,'tank');
assert.equal(d.querySelector('[aria-label="Structure side"]').value,'defender');
assert.equal(d.querySelector('.tactical-unit').getAttribute('aria-pressed'),'true');
assert.match(d.querySelector('.tactical-selection').textContent,/Health 3 \/ 10/);
refresh({...snapshot,structs:[]});
assert.equal(d.querySelector('[aria-label="Structure ambit"]').value,'land');
assert.equal(d.querySelector('.tactical-selection').textContent,'');
dom.window.close();
