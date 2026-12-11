import {JSDOM} from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const dom=new JSDOM('<main></main>',{runScripts:'outside-only'});
const w=dom.window,d=w.document,host=d.querySelector('main');
for(const file of ['spectator','spectator-unit','spectator-map','spectator-roster'])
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
const commander={...tank,id:'5-1',type_name:'Command Ship',is_command:true};
const guard={...tank,protects:commander.id};
const defended={...snapshot,structs:[commander,guard,{...commander,id:'5-3',side:'attacker'}]};
host.replaceChildren();
w.ConsoleSpectator({host,node,button,facts,current:()=>true,inspect:(_,render)=>render(host,()=>true),
  services:{raidState:async()=>({snapshot:defended}),raidLog:async()=>({planet_id:'2-8',rows:[]})},
  detailOnly:true,routeHash:'#spectator/planet/2-8/guards'});
await new Promise(resolve=>setTimeout(resolve,0));
const selected=()=>d.querySelector('.tactical-selection h4')?.textContent;
assert.equal(selected(),'Command Ship');
assert.equal(d.querySelectorAll('[data-inspect-unit]').length,1);
d.querySelector('.unit-guards button').click();
assert.equal(selected(),'Tank');
refresh({...defended,structs:[commander,{...guard,health:2}]});
assert.equal(selected(),'Tank');
assert.match(d.querySelector('.tactical-selection').textContent,/Health 2 \/ 10/);
refresh({...defended,structs:[commander,{...guard,protects:null}]});
assert.equal(selected(),'Command Ship');
refresh(snapshot);
assert.match(host.textContent,/No defending command ship observed/);
[...host.querySelectorAll('button')].find(b=>b.textContent==='Show all defence roles').click();
assert.equal(d.querySelector('[data-inspect-unit]').dataset.inspectUnit,tank.id);
dom.window.close();
console.log('Tactical snapshot refresh and guard inspection passed');
