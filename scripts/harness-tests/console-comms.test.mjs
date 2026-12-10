import {JSDOM} from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const dom=new JSDOM('<main></main>',{runScripts:'outside-only',url:'https://console.test/#comms'}),w=dom.window,d=w.document;
const node=(tag,text,cls)=>{const n=d.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};const button=(text,fn)=>{const b=node('button',text);b.onclick=fn;return b;};
w.eval(fs.readFileSync('frontend/console/message.js','utf8'));
w.eval(fs.readFileSync('frontend/console/comms.js','utf8'));let resolveFirst;const calls=[];
const task=w.ConsoleComms({node,button,host:d.querySelector('main'),current:()=>true,services:{commsStatus:async()=>({selected:'guild',networks:[{guild_id:'guild',guild_name:'Guild',logged_in:true}]}),commsRooms:async id=>{assert.equal(id,'guild');return {rooms:[{room_id:'one',name:'North Ring',joined:true,unread:3,mention:true,section:'direct'},{room_id:'two',name:'Ashfall',joined:true},{room_id:'private',name:'Not joined',joined:false}]};},commsTimeline:async(g,r)=>{calls.push([g,r]);if(r==='one')return new Promise(resolve=>resolveFirst=resolve);return {messages:[{event_id:'2',sender_name:'Vesk',body:'<img src=x> Defend Ashfall',ts:2}]};}}});
await new Promise(r=>setTimeout(r,0));assert.doesNotMatch(d.querySelector('.channel-list').textContent,/Not joined/);[...d.querySelectorAll('.channel-list button')].find(b=>b.textContent==='Ashfall').click();await new Promise(r=>setTimeout(r,0));resolveFirst({messages:[{body:'Stale North Ring'}]});await task;assert.match(d.querySelector('.conversation').textContent,/Defend Ashfall/);assert.doesNotMatch(d.querySelector('.conversation').textContent,/Stale North Ring/);assert.equal(d.querySelector('img'),null);assert.deepEqual(calls,[['guild','one'],['guild','two']]);const find=d.querySelector('input');find.value='north';find.dispatchEvent(new w.Event('input'));assert.equal(d.querySelectorAll('.channel-list button').length,1);
const scope=d.querySelector('[aria-label="Conversation filter"]');
find.value='';for(const value of ['mentions','direct','unread']){scope.value=value;scope.dispatchEvent(new w.Event('change'));assert.equal(d.querySelectorAll('.channel-list button').length,1);assert.match(d.querySelector('.channel-list button').getAttribute('aria-label'),/North Ring, Direct message, You were mentioned, 3 unread/);}
assert.match(d.querySelector('.conversation').textContent,/Defend Ashfall/);
console.log('New Comms: network/room scope, joined-room filtering, stale-response isolation, search and safe message text passed.');dom.window.close();
