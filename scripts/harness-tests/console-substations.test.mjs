import {JSDOM} from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';

const dom=new JSDOM('<main></main>',{runScripts:'outside-only'}),w=dom.window,d=w.document;
for(const file of ['units','console/services','console/energy','console/energy-station','console/energy-substations'])
  w.eval(fs.readFileSync('frontend/'+file+'.js','utf8'));
const main=d.querySelector('main'),tick=()=>new Promise(r=>setTimeout(r,0));
const node=(tag,text)=>{const n=d.createElement(tag);if(text!=null)n.textContent=text;return n;};
const button=(text,fn)=>{const b=node('button',text);b.type='button';b.onclick=fn;return b;};
const facts=(h,rows)=>rows.forEach(([k,v])=>h.append(node('p',k+': '+v)));
const pick=text=>Array.from(d.querySelectorAll('button')).find(b=>b.textContent===text);
const key='a'.repeat(64),station='4-2',player='1-9';
let writes=[],reads=0,modern=true,changed=false,recorded='1000000',readFails=false,uncertain=false,editable=true;
const preview=value=>({
  ok:true,substation_id:station,action:'connection_max',signed_as:{player_id:player},payload:{substationId:station,connectionCapacityMaximum:value},
  share_mw:1000000,share_after_mw:changed?1400000:1500000,connection_count:40,offline_checked:false,warnings:[],knocked_offline:[],
  ...(modern?{review_key:key,power_impact:{assessed:34,regaining:Array.from({length:30},(_,i)=>'1-'+(100+i)),losing:[],still_short:['1-199']}}:{})
});
w.__TAURI__={core:{invoke:async(cmd,args)=>{
  if(cmd==='desktop_account_context')return {player_id:player};
  if(cmd==='terminal_substations')return {owner:player,substations:[{id:station,owner:player,can_update:editable,connection_count:40,share_mw:1000000,connection_max_mw:1000000}]};
  if(cmd==='terminal_substation_preview'){reads++;return preview(args.args.value);}
  if(cmd==='terminal_substation_action'){writes.push(args.args);if(uncertain)throw Error('Disconnected');return {ok:true,tx:'fixture-tx'};}
  if(cmd==='mcp_object_records'){
    assert.deepEqual(Array.from(args.ids),[station]);if(readFails)throw Error('Read failed');
    return {records:[{id:station,height:42,record:{Substation:{id:station},gridAttributes:{connectionCapacityMaximum:recorded,connectionCapacity:'1500000'}}}]};
  }
  throw Error(cmd);
}}};
let open=true,shared;w.ConsoleShareReference=ctx=>{shared=ctx;};
const mount=()=>w.ConsoleSubstations({services:w.ConsoleServices,node,button,facts,player,selectedStation:station,inspect:(_,render)=>render(main,()=>open)});
const submit=async value=>{d.querySelector('input').value=value;d.querySelector('form').dispatchEvent(new w.Event('submit',{cancelable:true}));await tick();};
mount();await tick();pick('Share in Comms').click();assert.equal(shared.id,station);
for(const value of ['18446744073709551616','0.0001 W']){await submit(value);assert.equal(reads,0);}
await submit('18446744073709551615');assert.equal(reads,1);pick('Back').click();await tick();
await submit('1.5 kW');assert.equal(main.querySelector('tbody tr td:last-child').textContent,'1.5 kW');
assert.match(main.textContent,/34 players assessed · 40 station connections/);
const group=Array.from(main.querySelectorAll('details')).find(el=>el.querySelector('summary').textContent==='Regain power · 30');
group.open=true;group.dispatchEvent(new w.Event('toggle'));assert.equal(group.querySelectorAll('li').length,25);
group.querySelector('button').click();assert.equal(group.querySelectorAll('li').length,30);assert.equal(group.querySelector('li a').hash,'#lab/lookup/object/1-100');
pick('Back').click();await tick();assert.equal(d.querySelector('input').value,'1.5 kW');
await submit('1.5 kW');const before=reads,apply=pick('Confirm cap change');apply.click();apply.click();await tick();
assert.equal(reads,before);assert.equal(writes.length,1);assert.equal(writes[0].value,'1500000');assert.equal(writes[0].review_key,key);
assert.match(main.textContent,/fixture-tx/);assert.match(main.textContent,/recorded cap differs/);
readFails=true;pick('Check recorded cap').click();await tick();assert.match(main.textContent,/Read failed/);assert.doesNotMatch(main.textContent,/Block: 42/);
readFails=false;recorded='1500000';pick('Check recorded cap').click();await tick();assert.match(main.textContent,/recorded cap matches/);
assert.ok(main.querySelector('a[href="#energy/station/4-2"]'));assert.ok(main.querySelector('a[href="#armada/station/4-2/affected"]'));assert.equal(writes.length,1);
pick('Refresh substations').click();await tick();modern=false;await submit('0');changed=true;pick('Confirm cap change').click();await tick();
assert.match(main.textContent,/impact changed/);assert.equal(writes.length,1);assert.equal(pick('Back').disabled,false);
const plan={player,station,value:'0',preview:preview('0')};await assert.rejects(w.ConsoleServices.changeSubstation(plan,()=>false),/closed/);
changed=false;modern=true;uncertain=true;mount();await tick();await submit('0');pick('Confirm cap change').click();await tick();
assert.match(main.textContent,/Cap change unconfirmed/);assert.equal(pick('Confirm cap change'),undefined);pick('Check recorded cap').click();await tick();assert.equal(writes.length,2);
editable=false;mount();await tick();assert.match(main.textContent,/read-only access/);assert.equal(main.querySelector('form'),null);
dom.window.close();console.log('Station cap units, impact groups, stale review, exact single submission, readback and read-only access passed.');
