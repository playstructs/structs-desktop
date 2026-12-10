import {JSDOM} from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';

const dom=new JSDOM('<main></main>',{runScripts:'outside-only',url:'https://console.test/#decks'});
const w=dom.window,d=w.document,host=d.querySelector('main');
for(const file of ['services','deck-rivals','decks'])w.eval(fs.readFileSync('frontend/console/'+file+'.js','utf8'));
const node=(tag,text,cls)=>Object.assign(d.createElement(tag),{textContent:text??'',className:cls||''});
const button=(text,onclick)=>Object.assign(node('button',text),{type:'button',onclick});
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
const click=text=>[...host.querySelectorAll('button')].find(b=>b.textContent===text).click();
let seat=false,reads=0,refresh;
w.setInterval=(fn,ms)=>{assert.equal(ms,30000);refresh=fn;return 9;};
Object.defineProperty(d,'hidden',{value:false});
const rows=[{player_id:'1-27',label:'Ember',guild_id:'0-2',muted:false,expired:false,weight:2,attacks:5,structs_lost:3,damage_taken:8},
 {player_id:'1-23',muted:true,expired:true,label:'Drift'}];
const writes=[];
w.__TAURI__={core:{invoke:async(cmd,args)=>{
 if(cmd==='mcp_war_bundle'){reads++;return {lists:{grudges:structuredClone(rows)}};}
 assert.equal(cmd,'mcp_config_set');assert.equal(args.domain,'combat_lists');assert.equal(args.payload.kind,'grudge');
 const {action,id}=args.payload;writes.push([action,id]);
 const i=rows.findIndex(r=>r.player_id===id);if(action==='remove')rows.splice(i,1);else rows[i].muted=action==='mute';
 return {ok:true,lists:{grudges:structuredClone(rows)}};
}}};
const services={...w.ConsoleServices,decks:async()=>({names:['war'],titles:{war:'War'}}),
 deck:async()=>({cards:[{id:'old',type:'grudges'}],...(seat?{seat:{owner:'1-7'}}:{})})};
const mount=async()=>{w.ConsoleDecks({host,node,button,services,current:()=>true});await tick();};
await mount();assert.equal(host.querySelector('.deck-rivals h3').textContent,'Rivals');
assert.equal(host.querySelector('.rival-roster h4 a').hash,'#lab/lookup/object/1-27');
assert.match(host.textContent,/Attacks on us5Structs lost3Damage taken8/);
rows[0].attacks=7;await refresh();assert.match(host.textContent,/Attacks on us7/);
click('Mute');const beforeReview=reads;await refresh();assert.equal(reads,beforeReview);assert.equal(writes.length,0);click('Mute 1-27');await tick();assert.deepEqual(writes,[['mute','1-27']]);
click('Forget rival');rows[0].attacks++;click('Forget rival 1-27');await tick();
assert.match(host.textContent,/rivalry changed/);assert.equal(writes.length,1);
click('Refresh rivals');await tick();click('Forget rival');click('Cancel');assert.equal(writes.length,1);
click('Unmute');click('Unmute 1-27');await tick();
const find=host.querySelector('[type=search][aria-label="Find a rival"]');find.value='drift';find.dispatchEvent(new w.Event('input'));
assert.match(host.querySelector('.rival-roster h4').textContent,/1-23/);
click('Forget rival');click('Forget rival 1-23');await tick();assert.equal(rows.length,1);assert.match(host.textContent,/No rivals match/);
const count=reads;seat=true;await mount();assert.equal(host.querySelector('.deck-rivals'),null);assert.equal(reads,count);
assert.throws(()=>w.ConsoleRivalRows({}),/unavailable/);
dom.window.close();console.log('Rivals: saved Deck route, player and guild context, stale review, confirmed mutations, filters and shared-seat isolation passed.');
