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
assert.equal(calls.length,4);dom.window.close();
