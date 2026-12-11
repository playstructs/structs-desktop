import {JSDOM} from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';

const guild='0-5#1-271',actor='@relay:fixture',room={room_id:'!ops:fixture',joined:true,name:'Defence'};
const event='$power/original',station='4-7';
const path=['comms',guild,room.room_id,'event',event,'power',station,actor].map(encodeURIComponent).join('/');
async function open({statusActor=actor,contextActor=actor,subject=station,refs,redacted=false}={}){
  const dom=new JSDOM('<main></main>',{url:'https://console.test/#'+path,runScripts:'outside-only'});
  const w=dom.window,d=w.document,host=d.querySelector('main'),calls=[];
  const msg={event_id:event,sender:'@pilot:fixture',body:'Station needs power',ts:1,
    ping:{kind:'need_power',subject:{kind:'substation',id:subject},refs}};
  w.__TAURI__={core:{invoke:async(cmd,args)=>{
    calls.push({cmd,args});
    switch(cmd){
      case 'matrix_status':
        assert.equal(args.asPlayer,'1-271');
        return {selected:guild,networks:[{guild_id:guild,user_id:statusActor,as_player:'1-271',logged_in:true}]};
      case 'matrix_rooms':return {rooms:[room]};
      case 'matrix_timeline':return {room,messages:[{...msg}]};
      case 'matrix_message_context':
        assert.deepEqual([args.guildId,args.roomId,args.eventId,args.expectedActor],[guild,room.room_id,event,actor]);
        return {event_id:event,room_id:room.room_id,actor:contextActor,messages:[{...msg,redacted}]};
      case 'desktop_account_context':return {player_id:'1-12'};
      case 'matrix_send':return {event_id:'$ack'};
      default:throw Error('Unexpected command '+cmd);
    }
  }}};
  for(const file of ['services','comms','composer','message','object-summary'])
    w.eval(fs.readFileSync('frontend/console/'+file+'.js','utf8'));
  const services=Object.fromEntries(['commsStatus','commsRooms','commsTimeline','commsContext','accountContext','commsSend']
    .map(key=>[key,w.ConsoleServices[key]]));
  const node=(tag,text,cls)=>Object.assign(d.createElement(tag),{textContent:text??'',className:cls||''});
  const button=(text,fn,cls)=>Object.assign(node('button',text,cls),{type:'button',onclick:fn});
  let review;
  w.ConsoleDistribution=context=>{review=context;};
  await w.ConsoleComms({host,services,node,button,inspect:()=>{},current:()=>true});
  return {review,host,calls,close:()=>{host.consoleCleanup();w.close();}};
}
const ok=await open();
assert.ok(ok.review,ok.host.textContent);
assert.deepEqual([ok.review.operator,ok.review.player,ok.review.destination,ok.review.scopedSource],['1-12','1-271',station,true]);
ok.review.requestReply('Contribution confirmed');
assert.equal(ok.host.querySelector('textarea').value,'Contribution confirmed');
assert.equal(ok.calls.some(c=>c.cmd==='matrix_send'),false);
ok.host.querySelector('.comms-entry-bar button').click();
await new Promise(r=>setTimeout(r,0));
const send=ok.calls.find(c=>c.cmd==='matrix_send')?.args;
assert.deepEqual([send.guildId,send.roomId,send.replyTo.eventId,send.body],[guild,room.room_id,event,'Contribution confirmed']);
ok.close();
for(const [refs,expected] of [
  [[{kind:'guild',id:'0-92'}],'0-92'],
  [[{kind:'guild',id:'0-92'},{kind:'guild',id:'0-1'}],undefined]
]){
  const request=await open({refs});assert.equal(request.review.guild,expected);request.close();
}
for(const args of [{statusActor:'@other:fixture'},{contextActor:'@other:fixture'},{redacted:true},{subject:'4-8'}]){
  const result=await open(args);
  assert.equal(result.review,undefined);
  if(args.statusActor)assert.deepEqual(result.calls.map(c=>c.cmd),['matrix_status']);
  assert.ok(!result.calls.some(c=>c.cmd==='desktop_account_context'||c.cmd==='matrix_send'));
  result.close();
}
console.log('Secondary power requests retain their sender, station and reply target. Changed identity, changed station and redaction block handoff.');
