import {JSDOM} from 'jsdom';import fs from 'node:fs';import assert from 'node:assert/strict';
const dom=new JSDOM('<main></main>',{runScripts:'outside-only'}),w=dom.window,d=w.document;w.eval(fs.readFileSync('frontend/console/comms.js','utf8'));
w.eval(fs.readFileSync('frontend/console/map-action.js','utf8'));
w.eval(fs.readFileSync('frontend/console/rally-link.js','utf8'));
w.eval(fs.readFileSync('frontend/console/rally-object.js','utf8'));
const node=(tag,text,cls)=>{const e=d.createElement(tag);if(text!=null)e.textContent=text;if(cls)e.className=cls;return e;},button=(text,fn,cls)=>{const e=node('button',text,cls);e.onclick=fn;return e;},tick=()=>new Promise(r=>setTimeout(r,0));
let opened=0,exists=true,resolve;w.ConsoleRallyResponse=ctx=>{assert.equal(ctx.rally.event_id,'$rally');opened++;};
const services={guildOverview:async()=>({guild_id:'0-1',me:{player_id:'1-1'}}),guildCommand:async()=>({guild:'0-1',me:{player:'1-1'},rallies:exists?[{event_id:'$rally'}]:[]})};
const mount=(guild='0-1',planet='2-1')=>{const root=w.ConsoleRallyObject({node,button,services,inspect:()=>{},facts:()=>{},current:()=>true,message:{event_id:'$rally',ping:{kind:'rally',raid:{planet,member:'1-2'},asks:['watch'],note:'<script>'}},network:{guild_id:guild}});d.querySelector('main').replaceChildren(root);return root;};
let root=mount();assert.match(root.textContent,/Watch the raid/);assert.equal(root.querySelector('a').hash,'#lab/lookup/object/2-1');root.querySelector('button').click();await tick();assert.equal(opened,1);
w.eval(fs.readFileSync('frontend/console/message.js','utf8'));
const ping={kind:'rally',raid:{planet:'2-7',member:'1-9'},home:'2-31',asks:['watch'],note:'Hold the east approach.'};
const render=body=>w.ConsoleMessage({node,button,services,network:{guild_id:'0-1'},room:{},current:()=>true,message:{event_id:'$note',sender:'Vesk',ping,body}});
const canonical=render('Rally · 2-7, 2-31 · Hold the east approach.');
assert.equal(canonical.querySelector('h4').textContent,'Defend planet 2-7');
assert.equal(canonical.textContent.split(ping.note).length,2);
assert.doesNotMatch(canonical.textContent,/Rally · 2-7/);
assert.equal(canonical.querySelector('details').open,false);
assert.equal(canonical.querySelector('details a').hash,'#lab/lookup/object/2-7');
const openedMaps=[];
services.openMap=async id=>openedMaps.push(id);
canonical.querySelector('details button').click();
[...canonical.querySelectorAll('button')].find(b=>b.textContent==='Watch defended planet').click();
assert.deepEqual(openedMaps,['2-31','2-7']);
const custom=render('Second shift arrives in five blocks.');
assert.match(custom.textContent,/Second shift arrives/);assert.match(custom.textContent,/Hold the east approach/);
assert.equal(render('From Vesk: '+ping.note).textContent.split(ping.note).length,2);
exists=false;root=mount();root.querySelector('button').click();await tick();assert.equal(opened,1);assert.match(root.textContent,/not an active guild-room rally/);
root=mount('0-other');root.querySelector('button').click();await tick();assert.equal(opened,1);assert.match(root.textContent,/current guild account/);
root=mount('0-1','2-1/../../');assert.equal(root.querySelector('button'),null);
services.guildOverview=()=>new Promise(r=>resolve=r);root=mount();root.querySelector('button').click();root.remove();resolve({guild_id:'0-1',me:{player_id:'1-1'}});await tick();assert.equal(opened,1);
// Reading an expanded rally uses the current Comms session, even for a secondary player.
w.eval(fs.readFileSync('frontend/console/reactions.js','utf8'));
let reads=0;
const scoped={guildId:'0-1#1-27',userId:'@secondary:test',roomId:'!guild:test'};
const results={guild_id:scoped.guildId,room_id:scoped.roomId,event_id:'$inline',
  claim:{name:'Vesk'},tally:{keys:[{key:':defending:',count:2,names:['Aria','Pike']},{key:':cant:',count:1,names:['private']}] }};
services.rallyTally=async(event,scope)=>{
  reads++;assert.equal(event,results.event_id);assert.deepEqual({...scope},scoped);return results;
};
let writes=0;services.commsReact=()=>{writes++;};
const post=w.ConsoleMessage({node,button,services,inspect:()=>{},facts:()=>{},current:()=>true,
  network:{guild_id:scoped.guildId,user_id:scoped.userId},room:{room_id:scoped.roomId,joined:true},
  message:{event_id:results.event_id,ping,reactions:[{key:':cant:',count:1,who:['private']},{key:'o7',count:1,who:['Vesk']}]}
});
d.querySelector('main').replaceChildren(post);
assert.equal(reads,0);assert.doesNotMatch(post.textContent,/private|Respond or manage claim/);
assert.equal([...post.querySelectorAll('a')].find(a=>a.textContent==='Open rally in Guild defence').hash,'#guild/0-1/defence/rally/%24inline');
const panel=post.querySelector('.rally-responses');panel.open=true;await tick();await tick();
assert.equal(reads,1);assert.match(panel.textContent,/Defending · 2Aria, Pike/);assert.match(panel.textContent,/Can’t help · 1/);
assert.match(panel.textContent,/Target claimed by Vesk/);assert.doesNotMatch(post.textContent,/private/);
assert.match(post.querySelector('.reaction-chips').textContent,/o7/);
post.querySelector('.message-reactions input').value=':raiding:';
post.querySelector('.message-reactions form').dispatchEvent(new w.Event('submit',{cancelable:true}));
assert.equal(writes,0);assert.match(post.textContent,/Use the rally controls/);
results.room_id='!other:test';panel.querySelector('button').click();await tick();
assert.match(panel.textContent,/Showing the last read/);assert.match(panel.textContent,/Aria, Pike/);
results.room_id=scoped.roomId;results.tally.keys=[];results.claim=null;panel.refreshIfOpen();await tick();
assert.match(panel.textContent,/No guild responses recorded/);assert.doesNotMatch(panel.textContent,/Aria|Vesk/);
w.eval(fs.readFileSync('frontend/console/rally-outcome.js','utf8'));
results.payoff={event_id:results.event_id,room_id:scoped.roomId,planet:ping.raid.planet,outcome:{word:'attacker left',taken_ore:null},
 answers:{cant:1,raiding:0},named:[{key:':cant:',names:['private']}]};
panel.refreshIfOpen();await tick();
assert.match(panel.querySelector('.rally-outcome').textContent,/Attacker withdrew/);
assert.doesNotMatch(panel.querySelector('.rally-outcome').textContent,/private|Ore taken/);
assert.equal(panel.querySelector('.rally-outcome a:last-child').hash,w.ConsoleCommsLink(scoped.guildId,scoped.roomId,results.event_id));
w.eval(fs.readFileSync('frontend/console/spectator-activity.js','utf8'));
results.payoff.from_ms=1000;results.payoff.to_ms=2000;
let archiveReads=0;services.rallyActivity=async(planet,from,to)=>{
 archiveReads++;return {planet_id:planet,from_ms:from,to_ms:to,page:1,next_page:null,rows:[]};
};
panel.refreshIfOpen();await tick();
const archive=panel.querySelector('.rally-activity');archive.open=true;await tick();
const filter=archive.querySelector('input');filter.value='shield';filter.focus();
panel.refreshIfOpen();await tick();
assert.equal(panel.querySelector('.rally-activity'),archive);assert.equal(d.activeElement,filter);assert.equal(archiveReads,1);
results.payoff.event_id='$other';panel.refreshIfOpen();await tick();
assert.equal(panel.querySelector('.rally-outcome'),null);
panel.open=false;await tick();const closedReads=reads;panel.refreshIfOpen();assert.equal(reads,closedReads);
for(const original of ['$original',undefined]){
 const copy=w.ConsoleRallyObject({node,button,services,inspect:()=>{},facts:()=>{},current:()=>true,
  network:{guild_id:'0-1',user_id:'@member:test'},room:{room_id:'!dm:test',section:'direct'},
  message:{event_id:'$dm',ping:{...ping,direct:true,guild_event_id:original}}});
 assert.equal(copy.querySelector('.actions a').hash,'#guild/0-1/defence'+(original?'/rally/%24original':''));
 assert.equal(copy.querySelector('.rally-responses'),null);assert.doesNotMatch(copy.textContent,/Respond or manage claim/);
}
// New copies retain the room at posting. Older copies can use their own session's guild room.
for(const [recordedRoom,lobby,expected] of [
 ['!old:guild','!new:guild','!old:guild'],[undefined,'!current:guild','!current:guild']
]){
 const key='0-1#1-271';
 const row=w.ConsoleRallyObject({node,button,services,current:()=>true,network:{guild_id:key,user_id:'@secondary:test',rally_room_id:lobby},
   room:{room_id:'!dm:test',section:'direct'},message:{event_id:'$dm',ping:{...ping,direct:true,guild_event_id:'$old/rally',guild_room_id:recordedRoom}}});
 const original=row.querySelector('.actions a');
 assert.equal(original.textContent,'Open original rally');
 assert.equal(original.hash,w.ConsoleCommsLink(key,expected,'$old/rally'));
 assert.equal(row.querySelector('.rally-responses'),null);
}
assert.equal(w.StructsRallyOrigin({guild_event_id:'$same',guild_room_id:'!dm:test'},'0-1','!dm:test').route,'guild/0-1/defence/rally/%24same');
// Follow the actual Comms link into Guild, including an archived rally on the same planet.
for (const file of ['guild.js','guild-defence.js']) w.eval(fs.readFileSync('frontend/console/'+file,'utf8'));
const guildId='0-17',eventId='$raid/a:b+9',roomId='!defence:guild';
services.guildOverview=async id=>{assert.equal(id,guildId);return {ok:true,guild_id:id,me:{player_id:'1-1'}};};
let rallies=[
  {event_id:eventId,room_id:roomId,closed:true,rally:{raid:{planet:'2-1'},note:'Archived response'}},
  {event_id:'$another',rally:{raid:{planet:'2-1'},note:'New response'}}
];
services.guildCommand=async id=>({guild:id,me:{player:'1-1'},rallies,plans:[]});
const shared=w.ConsoleRallyObject({node,button,services,current:()=>true,network:{guild_id:guildId},
  message:{event_id:eventId,ping:{raid:{planet:'2-1'}}}});
const link=[...shared.querySelectorAll('a')].find(a=>a.textContent==='Open rally in Guild defence');
assert.equal(link.hash,'#guild/0-17/defence/rally/%24raid%2Fa%3Ab%2B9');
const visit=async routeHash=>{w.ConsoleGuild({host:d.querySelector('main'),services,node,button,inspect:()=>{},facts:()=>{},current:()=>true,routeHash});await tick();};
await visit(link.hash);
assert.match(d.body.textContent,/Archived response/);assert.match(d.body.textContent,/Closed/);
assert.doesNotMatch(d.body.textContent,/New response|Respond or manage claim/);
assert.equal([...d.querySelectorAll('a')].find(a=>a.textContent==='Open rally message').hash,'#comms/0-17/'+encodeURIComponent(roomId)+'/event/'+encodeURIComponent(eventId));
rallies=rallies.slice(1);await visit(link.hash);
assert.match(d.body.textContent,/This rally is unavailable/);assert.doesNotMatch(d.body.textContent,/New response/);
assert.equal([...d.querySelectorAll('a')].find(a=>a.textContent==='Browse guild rallies').hash,'#guild/0-17/defence');
await visit('#guild/0-17/defence/rally/%24bad%00');assert.match(d.body.textContent,/Invalid guild workspace link/);
console.log('Comms rallies: typed links, verified event/account handoff, forwarded/missing records and detached message isolation passed.');dom.window.close();
