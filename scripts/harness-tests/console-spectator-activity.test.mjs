import {JSDOM} from 'jsdom';import fs from 'node:fs';import assert from 'node:assert/strict';const dom=new JSDOM('<main></main>',{runScripts:'outside-only'}),w=dom.window,d=w.document;w.eval(fs.readFileSync('frontend/console/spectator-activity.js','utf8'));const node=(t,text,c)=>{const n=d.createElement(t);if(text!=null)n.textContent=text;if(c)n.className=c;return n;},button=(text,fn)=>{const b=node('button',text);b.onclick=fn;return b;};const row={date:'2026-12-09',time:'10:00:00',category:'attack',actor:'1-1',detail:'Shot'};const activity=w.ConsoleSpectatorActivity({host:d.querySelector('main'),node,button,rows:[row]});activity.receive({rows:[row,{...row,time:'11:00:00',detail:'<img src=x>'}],players:{'1-1':{name:'Leader'}}});assert.equal(d.querySelectorAll('li').length,1);assert.match(d.querySelector('button').textContent,/1 new/);d.querySelector('button').click();assert.equal(d.querySelectorAll('li').length,2);assert.equal(d.querySelector('img'),null);assert.match(d.querySelector('li').textContent,/11:00:00/);const input=d.querySelector('input');input.value='Leader';input.dispatchEvent(new w.Event('input'));assert.equal(d.querySelectorAll('li').length,2);activity.receive({rows:Array.from({length:250},(_,i)=>({...row,detail:'Event '+i,block:i}))});d.querySelector('button').click();assert.match(d.body.textContent,/200 recent entries/);assert.equal(d.querySelectorAll('li').length,20);[...d.querySelectorAll('button')].find(b=>b.textContent==='Next activity').click();assert.match(d.body.textContent,/Page 2 of 10/);input.value='Event 249';input.dispatchEvent(new w.Event('input'));assert.equal(d.querySelectorAll('li').length,1);assert.ok(![...d.querySelectorAll('button')].some(b=>b.textContent==='Next activity'));console.log('Spectator activity: staged updates, duplicate suppression, safe text, identity search and bounded history passed.');dom.window.close();

const review=new JSDOM('<main></main><aside></aside>',{runScripts:'outside-only',url:'https://console.test'});
const browser=review.window,doc=browser.document;
for(const file of ['spectator-activity','share-reference'])browser.eval(fs.readFileSync('frontend/console/'+file+'.js','utf8'));
const make=(tag,text,cls)=>Object.assign(doc.createElement(tag),{textContent:text??'',className:cls??''});
const control=(text,fn,cls)=>Object.assign(make('button',text,cls),{onclick:fn});
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
const event={date:'2026-12-10',time:'09:45:01',kind:'combat',category:'struct_attack',detail:'Tank fired',actor:'1-12',target:'1-81',block:701};
const arrival={...event,time:'09:44:30',kind:'movement',category:'fleet_arrive',detail:'Fleet arrived',block:690};
const net={guild_id:'0-4',user_id:'@pilot:test',logged_in:true},room={room_id:'!ops:test',name:'Ops',joined:true};
let attempt=0;
const services={
  raidLog:async()=>{
    if(!attempt++)throw Error('Indexer offline');
    return {planet_id:'2-32',rows:attempt===2?[event]:[event,arrival],partial:attempt===2};
  },
  commsStatus:async()=>({networks:[net]}),commsRooms:async()=>({rooms:[room]})
};
const inspect=(_,draw)=>draw(doc.querySelector('aside'),()=>true);
const log=browser.ConsolePlanetHistory({host:doc.querySelector('main'),node:make,button:control,services,current:()=>true,planet:'2-32',inspect});
const click=label=>[...doc.querySelectorAll('button')].find(b=>b.textContent===label).click();
await tick();assert.match(doc.body.textContent,/Indexer offline/);
log.receive({rows:[arrival]});click('Show 1 new entry');
click('Retry history');await tick();assert.match(doc.body.textContent,/part of the history/);
click('Retry history');await tick();assert.doesNotMatch(doc.body.textContent,/Retry history/);
assert.equal(doc.querySelectorAll('li').length,2);
const type=doc.querySelector('select');type.value='combat';type.onchange();
const search=doc.querySelector('input');search.value='701';search.oninput();
assert.equal(doc.querySelectorAll('li').length,1);
assert.equal(doc.querySelector('li a').hash,'#lab/lookup/object/1-12');
click('Share event');await tick();click('Prepare draft');await tick();
const [draft]=browser.ConsoleReferenceDraft.entries(net,room);
assert.equal(draft.id,'2-32');assert.deepEqual([...draft.relatedIds],['1-12','1-81']);
assert.equal(draft.note,'2026-12-10 09:45:01 · Block 701 · Tank fired');
assert.equal(browser.location.hash,'#comms/0-4/!ops%3Atest');
review.window.close();console.log('Planet history: partial read retry, live overlap, type and block filters, player links and scoped event draft passed.');
