import {JSDOM} from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const dom=new JSDOM('<main></main>',{url:'https://console.test',runScripts:'outside-only'}),w=dom.window,d=w.document;
const node=(t,text,c)=>{const n=d.createElement(t);if(text!=null)n.textContent=text;if(c)n.className=c;return n;};const button=(text,fn)=>{const n=node('button',text);n.onclick=fn;return n;};w.eval(fs.readFileSync('frontend/chat-complete.js','utf8'));w.eval(fs.readFileSync('frontend/console/composer.js','utf8'));
w.eval(fs.readFileSync('frontend/console/comms.js','utf8'));
let calls=[],fail=true;const context={node,button,network:{guild_id:'g',user_id:'@me:test'},room:{room_id:'r',name:'Defence',joined:true},current:()=>true,services:{commsSend:async plan=>{calls.push(plan);if(fail)throw Error('Disconnected');return {event_id:'sent'};}}};
const mount=()=>{d.querySelector('main').replaceChildren();return w.ConsoleComposer({...context,host:d.querySelector('main')});};let composer=mount();const input=d.querySelector('textarea');input.value='Hold the line';input.dispatchEvent(new w.Event('input'));composer.reply({event_id:'$original',sender:'@vesk:test',body:'Defend Ashfall'});
const original=d.querySelector('.comms-reply-preview a');
assert.equal(original.hash,'#comms/g/r/event/%24original');
assert.equal(original.getAttribute('aria-label'),'View original message from @vesk:test');
original.click();assert.equal(calls.length,0);
input.dispatchEvent(new w.Event('input'));assert.equal(d.querySelector('.comms-reply-preview a'),original);
composer.updateReply('$other',{redacted:true});
assert.match(d.querySelector('blockquote').textContent,/Defend Ashfall/);
composer.updateReply('$original',{edited:true,body:'Hold Ashfall'});
assert.match(d.querySelector('blockquote').textContent,/Hold Ashfall/);
composer.updateReply('$original',{redacted:true});
composer.updateReply('$original',{edited:true,body:'Delayed edit'});
assert.match(d.querySelector('blockquote').textContent,/Message removed/);
assert.doesNotMatch(d.querySelector('blockquote').textContent,/Delayed edit|Hold Ashfall/);
const saved=JSON.parse(w.localStorage.getItem(w.ConsoleRoomDraft.key(context.network,context.room)));
assert.equal(saved.reply.body,'Message removed.');assert.equal(saved.body,'Hold the line');
assert.equal(JSON.parse(w.localStorage.getItem(w.ConsoleRoomDraft.key(context.network,context.room))).body,'Hold the line');
const escape=new w.KeyboardEvent('keydown',{key:'Escape',cancelable:true,bubbles:true});
input.dispatchEvent(escape);assert.equal(escape.defaultPrevented,true);assert.equal(input.value,'Hold the line');
assert.equal(d.querySelector('.comms-reply-preview').hidden,true);assert.equal(d.activeElement,input);
assert.equal(JSON.parse(w.localStorage.getItem(w.ConsoleRoomDraft.key(context.network,context.room))).reply,null);
composer.reply({event_id:'original',sender:'@vesk:test',body:'Defend Ashfall'});
for(const modifiers of [{shiftKey:true},{isComposing:true},{keyCode:229}]){
  const event=new w.KeyboardEvent('keydown',{key:'Enter',cancelable:true,...modifiers});
  input.dispatchEvent(event);assert.equal(event.defaultPrevented,false);assert.equal(calls.length,0);
}
input.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Enter'}));d.querySelector('.primary').click();d.querySelector('.primary').click();await new Promise(r=>setTimeout(r,0));assert.equal(calls.length,1);assert.equal(calls[0].reply.event_id,'original');assert.equal(d.querySelector('.primary').disabled,true);mount();assert.match(d.body.textContent,/Previous send is unconfirmed/);assert.equal(d.querySelector('textarea').value,'Hold the line');assert.equal(d.querySelector('.primary').disabled,true);
[...d.querySelectorAll('button')].find(b=>b.textContent.startsWith('I checked')).click();fail=false;d.querySelector('.primary').click();await new Promise(r=>setTimeout(r,0));assert.equal(d.querySelector('textarea').value,'');assert.match(d.body.textContent,/Sent/);context.room={room_id:'other',joined:true};mount();assert.equal(d.querySelector('textarea').value,'');
for(const confirmed of [true,false]){
  let settle;
  context.services.commsSend=()=>new Promise((resolve,reject)=>{settle=()=>confirmed?resolve({event_id:'ok'}):reject(Error('Offline'));});
  mount();
  const text=d.querySelector('textarea');
  text.value='Relay';text.dispatchEvent(new w.Event('input'));
  d.querySelector('.primary').click();mount();
  assert.match(d.body.textContent,/Sending…/);
  assert.equal(d.querySelector('textarea').disabled,true);
  settle();await new Promise(r=>setTimeout(r,0));
  assert.equal(d.querySelector('textarea').value,confirmed?'':'Relay');
  assert.equal(d.querySelector('textarea').disabled,!confirmed);
  if(!confirmed){
    const recover=[...d.querySelectorAll('button')].find(b=>b.textContent.startsWith('I checked'));
    assert.equal(recover.disabled,false);recover.click();
    assert.equal(d.querySelector('textarea').disabled,false);
  }
}
w.eval(fs.readFileSync('frontend/console/services.js','utf8'));let sent=0;w.__TAURI__={core:{invoke:async(cmd)=>{if(cmd==='matrix_status')return {networks:[{guild_id:'g',user_id:'@other:test',logged_in:true}]};sent++;}}};await assert.rejects(()=>w.ConsoleServices.commsSend({guildId:'g',userId:'@me:test',roomId:'r',body:'text'}),/account changed/);assert.equal(sent,0);
context.services=w.ConsoleServices;context.room={room_id:'another',name:'Defence',joined:true};
composer=mount();composer.reply({event_id:'$target',sender:'@vesk:test',body:'Need defenders'});
const retained=d.querySelector('textarea');retained.value='On my way';retained.dispatchEvent(new w.Event('input'));
await d.querySelector('.primary').onclick();
assert.equal(sent,0);assert.match(d.body.textContent,/Message was not sent.*account changed/);
assert.equal(retained.disabled,false);
mount();assert.equal(d.querySelector('textarea').value,'On my way');
assert.match(d.querySelector('blockquote').textContent,/Need defenders/);
assert.equal(d.querySelector('textarea').disabled,false);
context.services={commsSend:async()=>({event_id:'$ok'})};mount();
const type=text=>{const field=d.querySelector('textarea');field.value=text;field.dispatchEvent(new w.Event('input'));return field;};
for(const line of ['First order','Second order']){type(line);await d.querySelector('.primary').onclick();}
mount();const field=type('Unfinished draft');
const arrow=key=>field.dispatchEvent(new w.KeyboardEvent('keydown',{key,cancelable:true}));
field.setSelectionRange(0,0);arrow('ArrowUp');assert.equal(field.value,'Second order');
arrow('ArrowUp');assert.equal(field.value,'First order');arrow('ArrowDown');arrow('ArrowDown');assert.equal(field.value,'Unfinished draft');
context.room={...context.room,room_id:'different'};mount();d.querySelector('textarea').dispatchEvent(new w.KeyboardEvent('keydown',{key:'ArrowUp'}));assert.equal(d.querySelector('textarea').value,'');
context.completionMessages=()=>[{sender_name:'Vesk',body:'Hold 2-14'},{sender_name:'Vera',body:'Hold 2-18'},{redacted:true,body:'2-19'}];
mount();const entry=type('Orders\n@Ve');
const tab=back=>entry.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Tab',shiftKey:back,cancelable:true}));
assert.equal(tab(false),false);assert.equal(entry.value,'Orders\n@Vera ');
tab(false);assert.equal(entry.value,'Orders\n@Vesk ');tab(true);assert.equal(entry.value,'Orders\n@Vera ');
type('Planet 2-1');tab(false);assert.equal(entry.value,'Planet 2-18 ');tab(false);assert.equal(entry.value,'Planet 2-14 ');
type('No match');assert.equal(tab(false),true);assert.equal(entry.value,'No match');
context.completionMessages=()=>[{sender_name:'Vera',sender:'@vera:room.test'},{sender_name:'Ve',sender:'@ve:room.test'}];
let addressed;context.services={commsSend:async plan=>{addressed=JSON.parse(JSON.stringify(plan.mentions));return {event_id:'$ok'};}};
mount();type('a@Ve.test @VeraX @VERA.');await d.querySelector('.primary').onclick();
assert.deepEqual(addressed,[{name:'VERA',user_id:'@vera:room.test'}]);
const receiptMessage={event_id:'$need',sender:'@vesk:test',body:'Station needs power'};
const receiptText='1-271 added 100 W to station 4-7.';
composer=mount();
const savedKey=w.ConsoleRoomDraft.key(context.network,context.room);
const secondDraft=JSON.stringify({state:'draft',body:'Written in another window',reply:null});
w.localStorage.setItem(savedKey,secondDraft);
assert.throws(()=>composer.draftRequestReply(receiptMessage,receiptText),/already has a draft/);
assert.equal(w.localStorage.getItem(savedKey),secondDraft);
w.localStorage.removeItem(savedKey);
const receiptEditor=composer.draftRequestReply(receiptMessage,receiptText);
assert.equal(receiptEditor.value,receiptText);
assert.equal(JSON.parse(w.localStorage.getItem(savedKey)).reply.event_id,'$need');
assert.throws(()=>composer.draftRequestReply(receiptMessage,'Duplicate'),/existing draft/);
for(const moveFocus of [false,true]){
  let acknowledge;
  context.services={commsSend:()=>new Promise(resolve=>{acknowledge=resolve;})};
  mount();
  const field=type('Relay ready');
  field.focus();
  field.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Enter'}));
  field.blur(); // Browsers release focus when the pending send disables the textarea.
  const elsewhere=button('Read history',()=>{});
  d.body.append(elsewhere);
  if(moveFocus)elsewhere.focus();
  acknowledge({event_id:'$ack'});
  await new Promise(resolve=>setTimeout(resolve,0));
  assert.equal(d.activeElement,moveFocus?elsewhere:field);
  elsewhere.remove();
}

context.room.superseded=true;mount();assert.equal(d.querySelector('textarea'),null);
console.log('Composer: exact reply, duplicate submit guard, persisted ambiguous outcome, draft recovery, room isolation and changed-account refusal passed.');dom.window.close();
