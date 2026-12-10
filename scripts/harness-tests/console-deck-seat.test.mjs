import {JSDOM} from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';

const dom=new JSDOM('<main></main><aside></aside>',{url:'https://local.test',runScripts:'outside-only'});
const w=dom.window,d=w.document;
for(const file of ['services','deck-seat'])w.eval(fs.readFileSync('frontend/console/'+file+'.js','utf8'));
w.ConsolePower=n=>n==null?'Unavailable':n+' mW';
const seat={code:'2345-6789-ABCD',owner:'1-42',name:'Leader'};
const status={owner:seat.owner,can_hold:true,orders:{running:4,holding:3,blocked:2},
  blocked_by:['Low charge'],held_by_seat:['raid','response','replicate'],stand_down_n:6,all_n:12};
let visible=true,afterRead,requests=[];
w.__TAURI__={core:{invoke:async(cmd,args)=>{
  if(cmd==='mcp_deck_import')return {code:seat.code,cards:[],seat:{kind:'owner',owner:seat.owner}};
  if(cmd==='mcp_seat_status'){afterRead?.();return {ok:true,status:{...status}};}
  assert.equal(cmd,'mcp_seat_hold');assert.equal(args.owner,seat.owner);requests.push(args);
  status.held_by_seat=['replicate'];
  const result=args.scope==='resume'?{resumed:['raid']}:{held:['raid','response'],newly:['raid'],dropped_writes:2};
  return {ok:true,status:{...status},result};
}}};
const node=(t,text,c)=>{const n=d.createElement(t);if(text!=null)n.textContent=text;if(c)n.className=c;return n;};
const button=(text,fn)=>{const b=node('button',text);b.onclick=fn;return b;};
const tick=()=>new Promise(r=>setTimeout(r,0));
const find=text=>[...d.querySelectorAll('main button')].find(b=>b.textContent===text);
const aside=d.querySelector('aside');
w.ConsoleDeckSeat({host:d.querySelector('main'),seat,services:w.ConsoleServices,node,button,
  facts:(p,rows)=>rows.forEach(r=>p.append(node('p',r.join(': ')))),
  inspect:(_,render)=>{visible=true;aside.replaceChildren();render(aside,()=>visible);},current:()=>true});
await tick();
assert.match(d.querySelector('main').textContent,/Leader · Orders/);
assert.match(d.body.textContent,/Blocked by Low charge/);
find('Resume held Orders').click();
const boxes=[...aside.querySelectorAll('input')],apply=aside.querySelector('button');
assert.equal(boxes.length,3);
boxes.forEach(b=>b.click());assert.equal(apply.disabled,true);
boxes[0].click();boxes[1].click();assert.equal(apply.textContent,'Resume 2 Orders');
apply.click();apply.click();await tick();
assert.equal(requests.length,1);assert.deepEqual(Array.from(requests[0].ids),['raid','response']);
assert.match(aside.textContent,/Resumed 1 Order · Raid/);assert.match(aside.textContent,/Not resumed · Response/);
find('Stand down').click();assert.match(aside.textContent,/Charge-spending Orders/);
aside.querySelector('button').click();await tick();
assert.match(aside.textContent,/1 newly held · 1 already held/);assert.match(aside.textContent,/2 queued writes were dropped/);
find('Hold all Orders').click();afterRead=()=>{visible=false;};aside.querySelector('button').click();await tick();
assert.equal(requests.length,2);afterRead=null;
status.can_hold=false;find('Refresh owner status').click();await tick();
assert.match(d.querySelector('main').textContent,/Read-only access/);assert.equal(find('Stand down'),undefined);
await assert.rejects(()=>w.ConsoleServices.deckSeatAction(seat,'all'),/no longer grants/);
assert.equal(requests.length,2);dom.window.close();
console.log('Shared seat selection, partial receipts, hold effects, closed review and read-only access passed.');
