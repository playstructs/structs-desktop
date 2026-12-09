import {JSDOM} from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const dom=new JSDOM('<main></main>',{runScripts:'outside-only'}),w=dom.window,d=w.document;w.structuredClone=structuredClone;
let actor='1-1',order={id:'replicate',name:'Replicate',state:'blocked',on:true},writes=[],pending;
w.__TAURI__={core:{invoke:async(cmd,args)=>{
 if(cmd==='mcp_roster')return {rows:[{player_id:actor,role:'primary'}]};
 if(cmd==='mcp_orders_status')return {orders:[order]};
 if(cmd==='mcp_orders_hold'){writes.push(args);await new Promise(r=>pending=r);order={...order,on:false,state:'holding',hold:{was_on:true}};return {held:['replicate'],dropped_writes:2};}
 if(cmd==='mcp_orders_resume'){writes.push(args);return {resumed:[]};}throw Error(cmd);
}}};
w.eval(fs.readFileSync('frontend/console/services.js','utf8'));
const plan={operator:'1-1',order:structuredClone(order),action:'hold'};
actor='1-2';await assert.rejects(()=>w.ConsoleServices.changeOrder(plan),/Account changed/);actor='1-1';order.on=false;await assert.rejects(()=>w.ConsoleServices.changeOrder(plan),/Order changed/);order.on=true;assert.equal(writes.length,0);
const first=w.ConsoleServices.changeOrder(plan);await new Promise(r=>setTimeout(r,0));await assert.rejects(()=>w.ConsoleServices.changeOrder(plan),/pending/);pending();assert.equal((await first).dropped_writes,2);assert.deepEqual(JSON.parse(JSON.stringify(writes[0])),{scope:{ids:['replicate']}});
await assert.rejects(()=>w.ConsoleServices.changeOrder({operator:actor,order:structuredClone(order),action:'resume'}),/acknowledgement unavailable/);assert.deepEqual(JSON.parse(JSON.stringify(writes[1])),{ids:['replicate']});
const node=(tag,text,cls)=>{const n=d.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};const button=(text,fn)=>{const b=node('button',text);b.onclick=fn;return b;};
w.eval(fs.readFileSync('frontend/console/revision-history.js','utf8'));
w.eval(fs.readFileSync('frontend/console/execution.js','utf8'));let attempts=0,reads=0;
await w.ConsoleOrders({node,button,facts:()=>{},operator:actor,inspect:(_,fn)=>fn(d.querySelector('main'),()=>true),services:{orders:async()=>{reads++;return {orders:[{id:'raid',name:'Raid',state:attempts?'holding':'running',on:!attempts}]};},orderActivity:async()=>({lines:[]}),orderHistory:async()=>({revisions:[]}),changeOrder:async p=>{attempts++;assert.equal(p.action,'hold');assert.equal(p.order.id,'raid');return {held:['raid'],dropped_writes:3};}}});
const find=t=>[...d.querySelectorAll('button')].find(b=>b.textContent===t);find('Hold Raid').click();assert.match(d.body.textContent,/queued for signing/);find('Hold Order').click();find('Hold Order').click();await new Promise(r=>setTimeout(r,0));assert.equal(attempts,1);assert.equal(reads,2);assert.match(d.body.textContent,/3 queued writes dropped. Current state: holding/);find('View updated Order').click();assert.ok(find('Resume Raid'));
console.log('Orders controls: account/stale checks, exact scope, concurrent guard, missing acknowledgement, single apply and state reconciliation passed.');dom.window.close();
