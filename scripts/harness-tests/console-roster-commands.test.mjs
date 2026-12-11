import {JSDOM} from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';

const dom=new JSDOM(fs.readFileSync('frontend/console/index.html','utf8'),{
  url:'https://console.test/#armada',runScripts:'outside-only'
});
const w=dom.window,d=w.document,tick=()=>new Promise(resolve=>setTimeout(resolve,0));
w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event('close'));};
const rows=Array.from({length:412},(_,i)=>({
  player_id:'1-'+(2000+i),name:(i<35?'Wing ':'Reserve ')+i,role:'productive',profile:'productive'
}));
const primary={player_id:'1-1',name:'Operator'};
let sweep;
w.ConsoleServices={
  armada:async()=>({primary,rows,profiles:[{id:'raider',label:'Raider'},{id:'productive',label:'Industry'}]}),
  accountContext:async()=>primary,savedCharts:async()=>[],decks:async()=>({names:[]}),
  preview:async ids=>({effect:[],players:ids.length,to:{id:'raider'},window_h:24,gaps:[]})
};
w.ConsoleSweep=scope=>{sweep=scope;};
for(const file of ['units','console/deck-armada','console/roster-ranges','console/assignment-rules',
  'console/destinations','console/command-syntax','console/command-menu','console/armada']){
  w.eval(fs.readFileSync('frontend/'+file+'.js','utf8'));
}
await tick();
const dialog=d.querySelector('.command-menu'),query=dialog.querySelector('input');
const field=d.querySelector('[aria-label="Find Replicants"]');
function type(input,value){input.value=value;input.dispatchEvent(new w.Event('input'));}
async function commands(){
  d.dispatchEvent(new w.KeyboardEvent('keydown',{key:'k',metaKey:true,bubbles:true}));
  await tick();assert.ok(dialog.open);
}
function labels(){return [...dialog.querySelectorAll('[role=option] strong')].map(el=>el.textContent);}
async function choose(label){
  type(query,label);
  const option=[...dialog.querySelectorAll('[role=option]')].find(el=>el.querySelector('strong').textContent===label);
  assert.ok(option,label);option.click();await tick();
}
await commands();
assert.equal(labels()[0],'Find Replicants');
await choose('Find Replicants');
assert.equal(d.activeElement,field);
type(field,'1-2370');
d.querySelector('tbody input[type=checkbox]').click();
type(field,'Wing');
await commands();
assert.deepEqual(labels().slice(0,4),['Review Behaviour assignment · 1 selected','Inspect 1 selected outside filters',
  'Select 35 more matching Replicants','Review Alpha sweep · 1 selected']);
await choose('Select 35 more matching Replicants');
assert.match(d.querySelector('.selection-summary').textContent,/35 matching · 36 selected/);
await commands();
await choose('Review Alpha sweep · 36 selected');
assert.deepEqual([...sweep.players].sort(),[...rows.slice(0,35),rows[370]].map(r=>r.player_id).sort());
assert.deepEqual([...sweep.outsideIds],[rows[370].player_id]);
await commands();
await choose('Review Behaviour assignment · 36 selected');
assert.equal(d.querySelector('#inspector-title').textContent,'Assign Raider');
assert.match(d.querySelector('.assignment-scope').textContent,/Selected Replicants36/);
await commands();
assert.ok(!dialog.querySelector('[role=group][aria-label="Armada roster"]'));
dialog.close();d.querySelector('#close-inspector').click();

type(field,'1-2400');await commands();
type(field,'1-2401');
await choose('Select 1 more matching Replicant');
assert.ok(dialog.open);
assert.match(dialog.querySelector('[role=status]').textContent,/roster changed/i);
assert.match(d.querySelector('.selection-summary').textContent,/1 matching · 36 selected/);
dialog.close();await commands();await choose('Select 1 more matching Replicant');
assert.match(d.querySelector('.selection-summary').textContent,/1 matching · 37 selected/);
await commands();type(query,'Replication controls');assert.ok(labels().some(s=>s.includes('Replication controls')));
assert.equal(w.localStorage.getItem('structs.console.commands.1-1'),null);
dom.window.close();
console.log('Armada commands preserve filtered selection across pages, preview scope, focus and stale-selection protection.');
