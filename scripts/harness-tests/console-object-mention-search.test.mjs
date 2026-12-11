import assert from 'node:assert/strict';
import fs from 'node:fs';
import {JSDOM} from 'jsdom';

const network={guild_id:'0-2#1-27',user_id:'@1-27:test',logged_in:true,as_player:'1-27'};
const room={room_id:'!watch:test',name:'Officer relay',joined:true};
const wing={room_id:'!wing:test',name:'Relief wing',joined:true};
const origin='#comms/0-2%231-27/!watch%3Atest';
const dom=new JSDOM('<header class="shell-header"></header><main></main>',{url:'https://console.test/'+origin,runScripts:'outside-only'});
const w=dom.window,d=w.document,host=d.querySelector('main');
for(const name of ['message-return','message-text','object-summary','conversation-search','composer','message','comms'])
  w.eval(fs.readFileSync('frontend/console/'+name+'.js','utf8'));
const node=(tag,text,cls)=>Object.assign(d.createElement(tag),{textContent:text??'',className:cls||''});
const button=(text,onclick)=>Object.assign(node('button',text),{type:'button',onclick});
const tick=()=>new Promise(r=>setTimeout(r,15));
const action=(root,label)=>[...root.querySelectorAll('button')].find(b=>b.textContent===label);
const post=(id,body)=>({event_id:'$'+id,body,sender:'@mica:test',ts:102});
const current=post('origin','Cover 2-19.'),earlier=post('order','The defence of 2-19 is ready.');
const reads=[];
const services={
  commsStatus:async()=>({networks:[network]}),commsRooms:async()=>({rooms:[room,wing]}),
  commsTimeline:async(_,id)=>({room_id:id,messages:[id===room.room_id?current:earlier]}),
  objectSummaries:async()=>({refs:[{id:'2-19',title:'Planet 2-19'}]}),
  commsSearch:async(key,scope,query,cursor,actor)=>{
    assert.deepEqual([key,scope,query,actor],[network.guild_id,null,'2-19',network.user_id]);
    reads.push(cursor);
    const rows=cursor?[earlier]:[post('long','2-190'),post('path','https://example.test/?q=2-19'),post('joined','Earlier reports. '.repeat(65)+'Hold 2-19!')];
    return {query,actor,next_batch:cursor?null:'older',hits:rows.map(message=>({room_id:wing.room_id,message}))};
  }
};
function mount(){
  host.consoleCleanup?.();host.consoleCleanup=null;
  w.ConsoleMessageReturn.updateBack();
  return w.ConsoleComms({host,services,node,button,current:()=>true});
}
w.addEventListener('hashchange',mount);await mount();await tick();
const draft=()=>host.querySelector('.conversation-channel textarea');
draft().value='Ready to relieve them.';draft().dispatchEvent(new w.Event('input'));
host.querySelector('.message-prose a').click();await tick();
const mentions=()=>host.querySelector('a[aria-label="Find mentions of 2-19"]');
mentions().closest('details').open=true;mentions().click();await tick();
assert.equal(w.location.hash,origin+'/mentions/2-19');
assert.equal(d.querySelector('.message-return').textContent,'Back to message');
assert.deepEqual(reads,[null]);
const results=()=>[...host.querySelectorAll('[data-search-result]')];
assert.deepEqual(results().map(a=>a.dataset.searchResult),['$joined']);
const excerpt=results()[0].parentElement.querySelector('.message-body');
assert.ok(excerpt.textContent.startsWith('…')&&excerpt.textContent.length<280);assert.equal(excerpt.querySelector('mark').textContent,'2-19');
action(host,'Load more results').click();await tick();
assert.equal(results().length,2);
results()[1].click();await tick();assert.equal(host.querySelector('.linked-message').dataset.eventId,'$order');
action(host,'Back to search results').click();await tick();await tick();
assert.deepEqual(reads,[null,'older',null,'older']);assert.equal(w.location.hash,origin+'/mentions/2-19');
assert.equal(d.activeElement.dataset.searchResult,'$order');
d.querySelector('.message-return').click();await tick();await tick();
assert.equal(w.location.hash,origin);assert.equal(d.activeElement,mentions());assert.ok(mentions().closest('details').open);
assert.equal(draft().value,'Ready to relieve them.');
host.consoleCleanup();dom.window.close();
console.log('Verified exact object mentions across rooms, pagination, original-event navigation, expanded reference focus and draft restoration.');
