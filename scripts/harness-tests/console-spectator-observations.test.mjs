import {JSDOM} from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';

const dom=new JSDOM('<main></main>',{runScripts:'outside-only',url:'https://console.test/'});
const w=dom.window,d=w.document,host=d.querySelector('main');
for(const file of ['shield-readout','console/destinations','console/command-syntax','console/map-action','console/spectator'])
  w.eval(fs.readFileSync('frontend/'+file+'.js','utf8'));
const node=(tag,text,cls)=>Object.assign(d.createElement(tag),{textContent:text??'',className:cls||''});
const button=(text,fn,cls)=>Object.assign(node('button',text,cls),{onclick:fn});
const byText=(root,text)=>[...root.querySelectorAll('button')].find(b=>b.textContent===text);
const input=(field,value,event)=>{field.value=value;field.dispatchEvent(new w.Event(event));};
const tick=()=>new Promise(r=>setTimeout(r,0));
let resolve,reject,reads=0,opened,timer;
const services={raids:()=>{reads++;return new Promise((yes,no)=>{resolve=yes;reject=no;});},openMap:async id=>{opened=id;}};
w.setTimeout=(fn,ms)=>{assert.equal(ms,10000);timer=fn;return 1;};
w.clearTimeout=()=>{timer=null;};
w.history.replaceState(null,'',w.ConsoleCommandSyntax.parse('Incoming raids').hash);
w.ConsoleSpectator({host,services,node,button,current:()=>true});
const search=d.querySelector('input[type=search]'),auto=d.querySelector('input[type=checkbox]');
assert.equal(host.querySelector('select').value,'incoming');
input(search,' 2-144 ','input');byText(host,'Open planet map').click();assert.equal(opened,'2-144');
reject(Error('Indexer offline'));await tick();assert.match(host.textContent,/Indexer offline/);
input(search,'9-27','input');byText(host,'Open fleet map').click();assert.equal(opened,'9-27');
input(search,'5-8','input');assert.ok(byText(host,'Show on game map'));
input(search,'5-8x','input');assert.equal(byText(host,'Show on game map'),undefined);
byText(host,'Retry').click();
const row={planet_id:'2-144',attacker:'1-91',defender:'1-38',fleet_id:'9-27',live:true,status:'ongoing',our_side:'defender',
  shield:{defenses_secure:false,planetary_shield:1200,block_start_raid:100}};
const snapshot={raids:[row,...[
  ['2-145','attacker',false,'ongoing'],['2-146','both',false,'ongoing'],
  ['2-147','defender',true,'ongoing'],['2-148','defender',false,'attackerRetreated']
].map(([planet_id,our_side,stale,status])=>({...row,planet_id,our_side,stale,status}))],height:102,unidentified:2};
input(search,'1-38','input');resolve(snapshot);await tick();assert.equal(timer,null);
assert.match(host.querySelector('tbody').textContent,/1-38Our account/);
assert.match(host.querySelector('.shield-warning').textContent,/Breached.*estimate/);
assert.match(host.querySelector('tbody img').src,/shield_breached_raid_enemy.png$/);
const scope=host.querySelector('select'),planets=()=>[...host.querySelectorAll('tbody tr')].map(tr=>tr.dataset.planet);
input(scope,'active','change');input(search,'2-148','input');
assert.deepEqual(planets(),[]);
byText(host,'Show 1 observation across all scopes').click();
assert.equal(scope.value,'all');assert.equal(d.activeElement,scope);
assert.equal(search.value,'2-148');assert.deepEqual(planets(),['2-148']);
input(search,'1-38','input');
input(scope,'incoming','change');assert.deepEqual(planets(),['2-144','2-146']);
assert.match(host.textContent,/2 observations were outside/);
input(scope,'outgoing','change');assert.deepEqual(planets(),['2-145','2-146']);assert.equal(w.location.hash,w.ConsoleCommandSyntax.parse('Outgoing raids').hash);
input(scope,'ours','change');assert.match(host.textContent,/2 observations were outside/);
auto.click();const cycle=timer();assert.equal(reads,3);reject(Error('Connection lost'));await cycle;
assert.match(host.textContent,/Showing the previous observations/);assert.ok(host.querySelector('tbody tr'));
const inspect=byText(host,'Inspect raid');inspect.focus();
const update=timer();resolve({...snapshot,height:108,raids:[{...row,shield:{...row.shield,defenses_secure:true}}]});await update;
assert.equal(d.activeElement.textContent,'Inspect raid');assert.equal(search.value,'1-38');
assert.match(host.textContent,/Block 108/);assert.match(host.querySelector('tbody img').src,/shield_secure_raid_enemy/);
auto.click();assert.equal(timer,null);
byText(host,'Refresh').click();host.consoleCleanup();resolve({height:999,raids:[]});await tick();
assert.doesNotMatch(host.textContent,/Block 999/);assert.equal(timer,null);
console.log('Spectator keeps exact maps available during outages, carries shield readings and preserves the watched row through refresh and cleanup.');
w.close();
