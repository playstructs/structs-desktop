import {JSDOM} from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const shim=fs.readFileSync('frontend/board-shim.js','utf8');
for(const path of ['/board/','/board/console/index.html']){
 const dom=new JSDOM('<main></main>',{url:'http://localhost:9000'+path,runScripts:'outside-only'}),w=dom.window;
 const calls=[],streams=[];let response={ok:true,status:200,text:async()=>'{"player_id":"1-1"}'};
 w.fetch=async(url,args)=>{calls.push({url,args});return response;};
 w.EventSource=class{constructor(url){this.url=url;streams.push(this);}addEventListener(name,cb){this[name]=cb;}close(){}};
 w.eval(shim);assert.equal(w.__BOARD_WEB__,true);assert.equal(streams[0].url,'/board/events');
 assert.equal((await w.__TAURI__.core.invoke('desktop_account_context')).player_id,'1-1');
 assert.equal(calls[0].url,'/board/invoke/desktop_account_context');assert.equal(calls[0].args.credentials,'same-origin');
 let payload;const unlisten=await w.__TAURI__.event.listen('state',e=>payload=e.payload);
 streams[0].board({data:JSON.stringify({event:'state',payload:42})});assert.equal(payload,42);unlisten();streams[0].board({data:'{"event":"state","payload":43}'});assert.equal(payload,42);
 response={ok:true,arrayBuffer:async()=>new Uint8Array([82,73,70,70]).buffer};
 assert.deepEqual([...new Uint8Array(await w.__TAURI__.core.invoke('sound_bytes',{id:'cue',index:0}))],[82,73,70,70]);
 response={ok:false,status:403,text:async()=>'{"error":"Session expired"}'};
 await assert.rejects(w.__TAURI__.core.invoke('read'),e=>e==='Session expired');
 await assert.rejects(w.__TAURI__.core.invoke('sound_bytes'),e=>e==='Session expired');
 const native=w.__TAURI__;w.eval(shim);assert.equal(w.__TAURI__,native);assert.equal(streams.length,1);
 dom.window.close();
}
for(const path of ['/console/index.html','/boardwalk/']){
 const dom=new JSDOM('',{url:'http://localhost'+path,runScripts:'outside-only'});dom.window.eval(shim);assert.equal(dom.window.__TAURI__,undefined);dom.window.close();
}
const html=fs.readFileSync('frontend/console/index.html','utf8');assert.ok(html.indexOf('../board-shim.js')<html.indexOf('services.js'));
console.log('Browser transport: nested Console endpoints, same-origin session, SSE delivery/unsubscribe, HTTP failure and native/preview isolation passed.');

const dom=new JSDOM('<main></main>',{url:'http://localhost/board/console/index.html',runScripts:'outside-only'}),w=dom.window,d=w.document;
w.__BOARD_WEB__=true;
for(const name of ['player-challenge','access-settings'])w.eval(fs.readFileSync('frontend/console/'+name+'.js','utf8'));
const node=(tag,text)=>{const e=d.createElement(tag);if(text!=null)e.textContent=text;return e;},button=(text,fn)=>{const e=node('button',text);e.onclick=fn;return e;};
let launched=0;
const services={challengePlayer:()=>launched++,openAccount:()=>launched++,webAccess:async()=>({enabled:false}),networkHealth:async()=>({}),accountContext:async()=>({player_id:'1-1'})};
const host=d.querySelector('main');host.append(w.ConsolePlayerChallenge({player:'1-2',services,node,button,current:()=>true}));
const challenge=host.querySelector('button');assert.equal(challenge.disabled,true);challenge.click();
w.ConsoleAccessSettings({host,services,node,button,current:()=>true});await new Promise(r=>setTimeout(r,0));
const account=[...host.querySelectorAll('button')].find(b=>b.textContent==='Account settings · desktop only');assert.ok(account);assert.equal(account.disabled,true);account.click();assert.equal(launched,0);dom.window.close();
console.log('Browser controls: player challenge and account launch visibly desktop-only, no native launch attempted.');

// Exercise the real services through the browser bridge, keeping writes in a fixture.
const client=new JSDOM('',{url:'http://localhost/board/console/index.html',runScripts:'outside-only'}),cw=client.window,requests=[];
cw.EventSource=class{addEventListener(){}close(){}};
cw.fetch=async(url,options)=>{requests.push({url,args:JSON.parse(options.body)});return {ok:true,text:async()=>'{"ok":true}'};};
cw.eval(shim);cw.eval(fs.readFileSync('frontend/console/services.js','utf8'));
await cw.ConsoleServices.simulation('0-1','!room:fixture','$root');
await cw.ConsoleServices.workStatus({object:'5-7',task:'MINE',block_start:42});
await cw.ConsoleServices.acceptWork('0-1','!room:fixture','$offer',{object:'5-7',task:'RAID',block_start:42,difficulty:8,target:'2-9'});
await cw.ConsoleServices.clusterSigning();
assert.deepEqual(requests,[
 {url:'/board/invoke/matrix_sim_thread',args:{guildId:'0-1',roomId:'!room:fixture',eventId:'$root'}},
 {url:'/board/invoke/matrix_work_status',args:{objectId:'5-7',task:'MINE',blockStart:42}},
 {url:'/board/invoke/matrix_work_accept',args:{guildId:'0-1',roomId:'!room:fixture',offerEvent:'$offer',objectId:'5-7',task:'RAID',blockStart:42,difficulty:8,targetId:'2-9'}},
 {url:'/board/invoke/crew_submit_config',args:{}}
]);client.window.close();
console.log('Browser services: challenge thread, work status/acceptance and signing reads preserve native argument contracts.');
