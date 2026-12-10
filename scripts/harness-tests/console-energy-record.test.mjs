import {JSDOM} from 'jsdom';import fs from 'node:fs';import assert from 'node:assert/strict';
const dom=new JSDOM('<main></main>',{runScripts:'outside-only',url:'https://console.test'}),w=dom.window,d=w.document;for(const name of ['command-syntax','energy-record','lab-lookup'])w.eval(fs.readFileSync('frontend/console/'+name+'.js','utf8'));
for(const [kind,id] of [['reactor','3-4'],['allocation','6-8'],['agreement','11-9']]){assert.equal(w.ConsoleCommandSyntax.parse('Inspect '+kind+' '+id).hash,'#lab/lookup/object/'+id);assert.equal(w.ConsoleCommandSyntax.parse('Inspect player '+id),null);}
let request,resolve,current=true;const services={objectRecords:ids=>{request=ids;return new Promise(r=>resolve=r);}};const node=(tag,text)=>{const n=d.createElement(tag);if(text!=null)n.textContent=text;return n;},button=(text,fn)=>{const n=node('button',text);n.onclick=fn;return n;},tick=()=>new Promise(r=>setTimeout(r,0)),host=d.querySelector('main');
w.location.hash='#lab/lookup/object/11-9';w.ConsoleLabLookup({host,services,node,button,current:()=>current});assert.equal(request[0],'11-9');resolve({records:[{id:'11-9',height:80100,record:{Agreement:{id:'11-9',providerId:'10-2',owner:'1-3',capacity:'9007199254740993',endBlock:'90100'}}}]});await tick();assert.match(host.textContent,/9007199254740993/);assert.match(host.textContent,/Read at block 80100/);assert.equal(host.querySelector('a').getAttribute('href'),'#lab/lookup/object/10-2');
w.ConsoleEnergyRecord({host,services,node,button,id:'6-8',kind:'allocation',current:()=>current});resolve({records:[{id:'6-8',record:{Allocation:{id:'6-99'}}}]});await tick();assert.match(host.textContent,/does not match/);
let shared;w.ConsoleShareReference=context=>{shared=context;};
w.ConsoleEnergyRecord({host,services,node,button,id:'6-21',kind:'allocation',inspect(){},current:()=>true});
resolve({records:[{id:'6-21',record:{Allocation:{id:'6-21'}}}]});await tick();
[...host.querySelectorAll('button')].find(b=>b.textContent==='Share in Comms').click();
assert.equal(shared.id,'6-21');assert.equal(shared.name,'Allocation');
w.ConsoleEnergyRecord({host,services,node,button,id:'3-4',kind:'reactor',current:()=>current});current=false;host.textContent='Next workspace';resolve({records:[{id:'3-4',record:{Reactor:{id:'3-4'}}}]});await tick();assert.equal(host.textContent,'Next workspace');
w.eval(fs.readFileSync('frontend/console/services.js','utf8'));
const allocation={id:'6-8',controller:'1-3',destinationId:''};
const energy={player_id:'1-3',substation:{id:'4-2'}};
const connections=[];
w.__TAURI__={core:{invoke:async(cmd,args)=>{
  if(cmd==='mcp_object_records')return {records:[{id:'6-8',record:{Allocation:{...allocation}}}]};
  if(cmd==='terminal_energy')return energy;
  if(cmd==='mcp_allocation_connect'){connections.push(args);return {ok:true};}
  throw Error(cmd);
}}};
const control=label=>[...host.querySelectorAll('button')].find(b=>b.textContent===label);
w.ConsoleEnergyRecord({host,services:w.ConsoleServices,node,button,id:'6-8',kind:'allocation',current:()=>true});
await tick();control('Connect to my substation').click();
assert.match(host.textContent,/6-8 to substation 4-2 for player 1-3/);
control('Cancel').click();assert.equal(connections.length,0);
control('Connect to my substation').click();allocation.destinationId='4-7';
control('Confirm connection').click();await tick();
assert.match(host.textContent,/Allocation changed/);assert.equal(connections.length,0);
control('Refresh object').click();await tick();assert.equal(control('Connect to my substation'),undefined);
allocation.destinationId='';control('Refresh object').click();await tick();
control('Connect to my substation').click();control('Confirm connection').click();await tick();
assert.deepEqual(JSON.parse(JSON.stringify(connections)),[{allocationId:'6-8',destinationId:'4-2'}]);
assert.match(host.textContent,/Connection submitted/);
for(const [account,available] of [['1-3',true],['1-4',false]]){
  w.ConsoleEnergyRecord({id:'11-8',kind:'agreement',host,node,button,current:()=>true,
    services:{accountContext:async()=>({player_id:account}),objectRecords:async()=>({records:[
      {id:'11-8',record:{Agreement:{id:'11-8',owner:'1-3'}}}
    ]})}});
  await tick();
  assert.equal(!!host.querySelector('a[href="#energy/market/extend/11-8"]'),available);
}
console.log('Energy inspection: typed syntax, Lab route handoff, exact records, lossless numeric strings, related-object links, mismatch refusal and detached-view isolation passed.');dom.window.close();
