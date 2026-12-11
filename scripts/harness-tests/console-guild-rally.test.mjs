import {JSDOM} from 'jsdom';import fs from 'node:fs';import assert from 'node:assert/strict';
const dom=new JSDOM('<main></main>',{runScripts:'outside-only'}),w=dom.window,d=w.document;w.eval(fs.readFileSync('frontend/console/comms.js','utf8'));
for(const file of ['services','guild-rally'])w.eval(fs.readFileSync('frontend/console/'+file+'.js','utf8'));
const node=(tag,text,cls)=>{const e=d.createElement(tag);if(text!=null)e.textContent=text;if(cls)e.className=cls;return e;},button=(text,fn,cls)=>{const e=node('button',text,cls);e.onclick=fn;return e;},tick=()=>new Promise(r=>setTimeout(r,0));
const member={player_id:'1-2',name:'Vesk',planet_id:'2-1',under_attack:{by:'1-3',fleet:'9-1'}};let permission=true,changed=false,writes=[];
w.__TAURI__={core:{invoke:async(cmd,args)=>{if(cmd==='terminal_guild_members')return {guild_id:'0-1',members:[{...member,planet_id:changed?'2-other':'2-1'}]};if(cmd==='mcp_guild_command')return {guild:'0-1',me:{player:'1-1',rights:{rally:permission}}};if(cmd==='matrix_rally_post'){writes.push(args);return {guild_id:'0-1',posted:[{event_id:'$guild',room_id:'!guild'},{event_id:'$direct',room_id:'!direct'}]};}throw Error(cmd);}}};
const mount=()=>{d.querySelector('main').replaceChildren();w.ConsoleGuildRally({guild:{guild_id:'0-1',name:'North Ring',me:{player_id:'1-1'}},data:{me:{player:'1-1'}},services:w.ConsoleServices,node,button,inspect:(title,fn)=>fn(d.querySelector('main'),()=>true),facts:(host,rows)=>host.append(node('p',rows.flat().join(' ')))});};
mount();await tick();assert.equal(d.querySelector('fieldset input').disabled,true);d.querySelector('textarea').value='<script>Meet at Ashfall</script>';d.querySelector('.check-label input').checked=true;d.querySelector('form').dispatchEvent(new w.Event('submit',{cancelable:true}));assert.match(d.body.textContent,/Guild room and a direct message to Vesk/);assert.equal(d.querySelector('script'),null);const post=d.querySelector('.primary');post.click();post.click();await tick();assert.equal(writes.length,1);assert.equal(writes[0].guild_id,'0-1');assert.equal(writes[0].direct,true);assert.deepEqual(Array.from(writes[0].asks),['watch']);assert.match(d.body.textContent,/Rally posted/);assert.equal(d.querySelector('li a').hash,'#comms/0-1/!guild/event/%24guild');
assert.deepEqual([...d.querySelectorAll('li a')].map(link=>[link.textContent,link.hash]),[
 ['Open guild rally','#comms/0-1/!guild/event/%24guild'],
 ['Open direct message to Vesk','#comms/0-1/!direct/event/%24direct']
]);
permission=false;await assert.rejects(w.ConsoleServices.postRally({guildId:'0-1',operator:'1-1',member:'1-2',planet:'2-1',observedRaid:member.under_attack}),e=>e.beforeSubmission);permission=true;changed=true;await assert.rejects(w.ConsoleServices.postRally({guildId:'0-1',operator:'1-1',member:'1-2',planet:'2-1',observedRaid:member.under_attack}),e=>e.beforeSubmission&&/observation changed/.test(e.message));assert.equal(writes.length,1);
const openTarget=async(target,rallies=[])=>{
 const host=d.querySelector('main');host.replaceChildren();
 w.ConsoleGuildRally({guild:{guild_id:'0-1',me:{player_id:'1-1'}},target,
 services:{guildCommand:async()=>({guild:'0-1',me:{player:'1-1',rights:{rally:true}},rallies}),guildMembers:async()=>({guild_id:'0-1',members:[{...member,player_id:'1-7',planet_id:'2-7'},member]})},
 node,button,inspect:(_,fn)=>fn(host,()=>true),facts:()=>{}});await tick();
};
await openTarget(member);assert.equal(d.querySelector('select').value,member.player_id);
await openTarget({...member,planet_id:'2-8'});assert.equal(d.querySelector('form'),null);
let rally;w.ConsoleRallyResponse=ctx=>{rally=ctx.rally;};await openTarget(member,[{event_id:'$active',rally:{raid:{planet:'2-1',member:'1-2',attacker:'1-3'}}}]);
d.querySelector('button').click();assert.equal(rally.event_id,'$active');assert.equal(writes.length,1);
changed=false;
await assert.rejects(w.ConsoleServices.postRally({
 guildId:'0-1',operator:'1-1',member:'1-2',planet:'2-1',observedRaid:member.under_attack
},()=>false),e=>e.beforeSubmission&&/closed/.test(e.message));
const main=d.querySelector('main');
w.ConsoleGuildRally({guild:{guild_id:'0-1',me:{player_id:'1-1'}},target:member,services:w.ConsoleServices,node,button,
 inspect:(_,render)=>{main.replaceChildren();render(main,()=>true);},facts:(host,rows)=>host.append(node('p',rows.flat().join(' ')))});
await tick();
d.querySelector('textarea').value='Please watch the landing';
d.querySelector('.check-label input').checked=true;
d.querySelector('form').dispatchEvent(new w.Event('submit',{cancelable:true}));
member.under_attack={by:'1-99',fleet:'9-99'};
d.querySelector('.primary').click();await tick();
assert.match(main.textContent,/Raid observation changed/);
[...main.querySelectorAll('button')].find(b=>b.textContent==='Refresh rally review').click();await tick();
assert.equal(main.querySelector('textarea').value,'Please watch the landing');
assert.equal(main.querySelector('.check-label input').checked,true);
assert.match(main.textContent,/Attacker 1-99/);
assert.equal(main.querySelector('.primary'),null);
assert.equal(writes.length,1);
const invoke=w.__TAURI__.core.invoke;
let submitted=0;
let outcome;
w.__TAURI__.core.invoke=async(cmd,args)=>{
 if(cmd!=='matrix_rally_post')return invoke(cmd,args);
 submitted++;return outcome;
};
const checkDelivery=async result=>{
 outcome=result;mount();await tick();
 d.querySelector('.check-label input').checked=true;
 d.querySelector('form').dispatchEvent(new w.Event('submit',{cancelable:true}));
 const post=d.querySelector('.primary');post.click();post.click();await tick();
};
const confirmed={room_id:'!guild:test',event_id:'$original/raid'},unconfirmed_direct={room_id:'!dm:test',error:'missing receipt'};
await checkDelivery({guild_id:'0-1',posted:[confirmed],unconfirmed_direct});
assert.equal(submitted,1);assert.match(main.textContent,/Guild rally posted.*delivery to Vesk is unconfirmed/);
assert.equal(d.activeElement.textContent,'Defend planet 2-1');
assert.equal(main.querySelector('.primary'),null);assert.doesNotMatch(main.textContent,/Review rally|Post rally/);
assert.deepEqual([...main.querySelectorAll('li a')].map(a=>[a.textContent,a.hash]),[
 ['Open guild rally','#comms/0-1/!guild%3Atest/event/%24original%2Fraid'],
 ['Check direct conversation with Vesk','#comms/0-1/!dm%3Atest']
]);
for(const invalid of [
 {guild_id:'0-other',posted:[confirmed],unconfirmed_direct},
 {guild_id:'0-1',posted:[confirmed],unconfirmed_direct:{room_id:confirmed.room_id}},
 {guild_id:'0-1',posted:[{...confirmed,event_id:'invalid'}],unconfirmed_direct},
 {guild_id:'0-1',posted:[confirmed,confirmed]}
]){
 await checkDelivery(invalid);
 assert.match(main.textContent,/Posting acknowledgement incomplete/);
 assert.equal(main.querySelector('.rally-delivery'),null);
}
// A second leader can post while this review is open.
const previousInvoke=w.__TAURI__.core.invoke;
const other={event_id:'$another',rally:{raid:{member:member.player_id,planet:member.planet_id,attacker:member.under_attack.by,fleet:member.under_attack.fleet}}};
w.__TAURI__.core.invoke=async(cmd,args)=>cmd==='mcp_guild_command'?{...(await previousInvoke(cmd,args)),rallies:[other]}:previousInvoke(cmd,args);
const previousWrites=submitted;
mount();await tick();
d.querySelector('form').dispatchEvent(new w.Event('submit',{cancelable:true}));
d.querySelector('.primary').click();await tick();
assert.match(main.textContent,/Not posted.*open rally already covers/);assert.equal(submitted,previousWrites);
[...main.querySelectorAll('button')].find(b=>b.textContent==='Refresh rally review').click();await tick();
[...main.querySelectorAll('button')].find(b=>b.textContent==='Open rally').click();assert.equal(rally.event_id,'$another');
console.log('Guild rally: explicit recipients, unknown-home exclusion, safe note, exact native post, duplicate-click guard and changed permission/raid refusal passed.');dom.window.close();
