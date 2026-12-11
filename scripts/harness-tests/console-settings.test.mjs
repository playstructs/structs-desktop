import {JSDOM} from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';

const dom=new JSDOM('<main></main>',{runScripts:'outside-only',url:'https://console.test/#settings'});
const w=dom.window,d=w.document,host=d.querySelector('main');
const power={row:'power_used',label:'Power used ≥ 90%',group:'Power and guild',opens:'Power appliance',
  dests:{os:{on:true,allowed:true,locked:false},feed:{on:true,allowed:true,locked:true},hud:{on:false,allowed:false,locked:false}},
  cue:'alert.low',mute_until_ms:null};
const raid={...structuredClone(power),row:'raid_on_us',label:'Raid on us',group:'Raids',cue:'alert.alarm'};
const data={rows:[raid,power],cues:[{id:'alert.low',label:'Low'},{id:'alert.alarm',label:'Alarm'}],permission:false};
const writes=[];let fail=false;
w.__TAURI__={core:{invoke:async(cmd,args)=>{
  if(cmd==='mcp_notify_routes')return structuredClone(data);
  if(cmd==='sound_config_get')return {master_volume:1,sfx_volume:1,music_volume:1,mounts:{}};
  if(cmd==='mcp_notify_route_edit'){
    writes.push(JSON.parse(JSON.stringify(args)));
    if(fail)throw Error('Rule changed elsewhere. Refresh and review this rule.');
    const r=data.rows.find(r=>r.row===args.row);
    for(const [key,{after}] of Object.entries(args.edits)){
      if(key==='sound')r.cue=after;
      else if(key==='mute')r.mute_until_ms=after?Date.now()+after*60000:null;
      else r.dests[key].on=after;
    }
    return structuredClone(data);
  }
  throw Error(cmd);
}}};
for(const file of ['sound-catalogue','console/services','console/lab-sound','console/settings'])w.eval(fs.readFileSync('frontend/'+file+'.js','utf8'));
w.ConsoleServices.desktopAlerts=async()=>({enabled:false});
const node=(tag,t,cls)=>Object.assign(d.createElement(tag),{textContent:t??'',className:cls||''});
const button=(t,onclick,cls)=>Object.assign(node('button',t,cls),{onclick});
const tick=()=>new Promise(r=>setTimeout(r,12));
const setting=key=>host.querySelector('[data-setting="'+key+'"]');
const action=t=>[...host.querySelectorAll('button')].find(b=>b.textContent===t);
const search=()=>host.querySelector('input[type=search]');
const change=(field,value)=>{field.value=value;field.dispatchEvent(new w.Event('change'));};
function mount(){
  host.consoleCleanup?.();host.consoleCleanup=null;
  const hash=w.location.hash;
  const ctx={host,node,button,services:w.ConsoleServices,current:()=>w.location.hash===hash};
  if(hash.startsWith('#lab/sound'))w.ConsoleLabSound(ctx);else w.ConsoleSettings(ctx);
}
w.addEventListener('hashchange',mount);mount();await tick();
assert.match(host.textContent,/blocked by the operating system/);assert.match(host.textContent,/master switch is off/);
assert.equal(setting('feed').disabled,true);assert.equal(setting('hud'),null);
search().value='Power';search().dispatchEvent(new w.Event('input'));assert.equal(setting('title').textContent,power.label);
change(host.querySelector('[aria-label="Notification group"]'),'Power and guild');
setting('os').click();change(setting('sound'),'alert.alarm');change(setting('mute'),'15');
assert.match(host.textContent,/Also used by Raid on us/);assert.equal(writes.length,0);
host.querySelector('.table-scroll').scrollTop=120;
setting('configure').click();await tick();
assert.equal(w.location.hash,'#lab/sound/cue/alert.alarm');
assert.equal(host.querySelector('.sound-cue-detail code').textContent,'alert.alarm');
action('Back to '+power.label).click();await tick();await tick();
assert.equal(w.location.hash,'#settings');assert.equal(setting('configure'),d.activeElement);
assert.equal(search().value,'Power');assert.equal(host.querySelector('.table-scroll').scrollTop,120);
assert.equal(setting('mute').value,'15');assert.equal(setting('os').checked,false);
assert.equal(setting('sound').value,'alert.alarm');assert.equal(writes.length,0);
action('Keep changes').click();action('Keep changes').click();await tick();
assert.equal(writes.length,1);
assert.deepEqual(writes[0],{row:power.row,edits:{os:{before:true,after:false},sound:{before:'alert.low',after:'alert.alarm'},mute:{before:null,after:15}}});
assert.equal(setting('title'),d.activeElement);assert.equal(action('Keep changes'),undefined);
change(setting('sound'),'');change(setting('mute'),'0');assert.equal(setting('configure'),null);
action('Discard').click();assert.equal(setting('sound').value,'alert.alarm');assert.equal(writes.length,1);
change(setting('sound'),'');fail=true;action('Keep changes').click();await tick();assert.ok(action('Discard'));assert.match(host.textContent,/changed elsewhere/);
power.cue='alert.low';action('Refresh').click();await tick();assert.equal(action('Keep changes').disabled,true);
action('Discard').click();assert.equal(setting('sound').value,'alert.low');fail=false;
change(setting('sound'),'');action('Keep changes').click();await tick();assert.equal(power.cue,null);
assert.ok(!setting('configure'));assert.equal(raid.cue,'alert.alarm');
host.consoleCleanup();dom.window.close();
console.log('Verified staged event rules, exact cue navigation and focus return, atomic save, discard and stale rule recovery.');
