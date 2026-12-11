import {JSDOM} from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const dom=new JSDOM('<main></main>',{url:'http://localhost/#comms',runScripts:'outside-only'});
const w=dom.window,host=w.document.querySelector('main'),calls=[];
for(const file of ['services','map-action'])w.eval(fs.readFileSync('frontend/console/'+file+'.js','utf8'));
w.__TAURI__={core:{invoke:async(...args)=>calls.push(args)}};
const node=(tag,label)=>Object.assign(w.document.createElement(tag),{textContent:label??''});
const button=(label,fn)=>Object.assign(node('button',label),{onclick:fn});
function show(id,structId){host.replaceChildren();w.ConsoleMapAction({host,id,structId,node,button,services:w.ConsoleServices});}
for(const [id,arg] of [['2-8','planetId'],['9-8','fleetId']]){
  show(id);await host.querySelector('button').onclick();
  assert.deepEqual(JSON.parse(JSON.stringify(calls.at(-1))),['mcp_raid_view_open',{[arg]:id}]);
}
for(const [id,arg] of [['2-8','planetId'],['9-2','fleetId']]){
  show(id,'5-16');
  const open=host.querySelector('[aria-label="Show 5-16 on game map"]');
  await open.onclick();
  assert.deepEqual(JSON.parse(JSON.stringify(calls.at(-1))),['mcp_raid_view_open',{[arg]:id,structId:'5-16'}]);
}
show('2-8','1-16');assert.equal(host.childElementCount,0);
for(const room of [{name:'#planet-2-8:test'}, {canonical_alias:'#fleet-2-8:test'}, {canonical_alias:'#planet-2-8:test',superseded:true}, {canonical_alias:'#planet-2-8:server/extra'}]){
  assert.equal(w.StructsRoomMapId(room),null);
}
show('2-8/9');assert.equal(host.childElementCount,0);
w.__BOARD_WEB__=true;show('2-8');assert.equal(host.querySelector('a').hash,'#spectator/planet/2-8');
show('2-8','5-16');assert.equal(host.childElementCount,0);
assert.equal(calls.length,4);
w.__BOARD_WEB__=false;
const origin=w.StructsRaidWarningRoute('0-1#1-8','!ops:test','$raid/a','@scout:test');
assert.equal(origin,'comms/0-1%231-8/!ops%3Atest/event/%24raid%2Fa/warning/%40scout%3Atest');
host.replaceChildren();w.ConsoleMapAction({host,id:'2-8',node,button,services:w.ConsoleServices,warningRoute:origin});
await host.querySelector('button').onclick();
assert.deepEqual(JSON.parse(JSON.stringify(calls.at(-1))),['mcp_raid_view_open',{planetId:'2-8',warningRoute:origin}]);
host.innerHTML='<button id="rv-warning-origin"></button><span id="rv-warning-status"></span>';
const map=new URL('http://localhost/raidview.html?planet=2-8#struct=5-7');map.searchParams.set('warning',origin);w.history.replaceState(null,'',map);
w.eval(fs.readFileSync('frontend/raidview-origin.js','utf8'));const back=host.querySelector('button');
assert.ok(!back.classList.contains('hidden'));await back.onclick();assert.equal(calls.at(-1)[1].route,origin);
const next=w.StructsRaidWarningRoute('0-1#1-8','!ops:test','$new','@scout:test',true);
assert.match(next,/\/thread-warning\//);
w.setRaidWarningOrigin(next);await back.onclick();assert.equal(calls.at(-1)[1].route,next);
assert.equal(new URL(w.location).searchParams.get('warning'),next);assert.equal(w.location.hash,'#struct=5-7');
w.setRaidWarningOrigin(null);assert.ok(back.classList.contains('hidden'));assert.equal(new URL(w.location).searchParams.get('warning'),null);
w.setRaidWarningOrigin('lab/lookup/object/1-8');assert.ok(back.classList.contains('hidden'));
const standalone=fs.readFileSync('frontend/chat.html','utf8');
assert.ok(standalone.includes('<script src="console/command-syntax.js"></script>'));
for(const file of ['console/command-syntax','chat-ping'])w.eval(fs.readFileSync('frontend/'+file+'.js','utf8'));
let locationId='9-102',mapOpens=[];
w.__TAURI__.core.invoke=async(cmd,args)=>{
  if(cmd==='mcp_object_records')return {records:args.ids.map(id=>({id,record:{Struct:{id,locationId}}}))};
  if(cmd==='mcp_raid_view_open')mapOpens.push({...args});
};
const received=w.StructsPing.card({event_id:'$hull',ts:1,ping:{kind:'status',subject:null,refs:[{kind:'struct',id:'5-17'},{kind:'player',id:'1-8'}],note:'Hull reading'}},{});
host.replaceChildren(received);const showHull=[...received.querySelectorAll('button')].find(b=>b.textContent==='Show 5-17 on map');
await showHull.onclick();assert.deepEqual(mapOpens,[{fleetId:'9-102',structId:'5-17'}]);
locationId='2-410';await showHull.onclick();assert.deepEqual(mapOpens.at(-1),{planetId:'2-410',structId:'5-17'});
locationId='';await showHull.onclick();assert.equal(mapOpens.length,2);assert.match(received.textContent,/Map unavailable/);
dom.window.close();
