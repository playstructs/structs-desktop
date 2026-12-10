import {JSDOM} from 'jsdom';import fs from 'node:fs';import assert from 'node:assert/strict';const dom=new JSDOM('<main></main>',{runScripts:'outside-only',url:'https://local.test/#energy/substations'}),w=dom.window,d=w.document;w.eval(fs.readFileSync('frontend/console/energy.js','utf8'));const node=(t,text,c)=>{const n=d.createElement(t);if(text!=null)n.textContent=text;if(c)n.className=c;return n;},button=(t,fn)=>{const n=node('button',t);n.onclick=fn;return n;},tick=()=>new Promise(r=>setTimeout(r,0));let opened,active=true,resolve;w.ConsoleSubstations=ctx=>opened=ctx.player;const services={energy:async()=>{throw Error('Energy unavailable');},stations:async()=>({substations:[]}),accountContext:async()=>({player_id:'1-9'})};const mount=()=>w.ConsoleEnergy({host:d.querySelector('main'),services,node,button,inspect:()=>{},facts:()=>{},current:()=>active});mount();await tick();assert.equal(opened,'1-9');opened=null;services.accountContext=()=>new Promise(r=>resolve=r);mount();active=false;resolve({player_id:'1-7'});await tick();assert.equal(opened,null);active=true;
w.location.hash='#energy/distribution/4-12';
services.accountContext=async()=>({player_id:'1-9'});
w.ConsoleDistribution=ctx=>{opened=[ctx.player,ctx.destination];};
mount();await tick();assert.deepEqual(opened,['1-9','4-12']);
opened=null;services.accountContext=()=>new Promise(r=>resolve=r);mount();
w.location.hash='#energy/production';resolve({player_id:'1-9'});await tick();assert.equal(opened,null);
services.accountContext=async()=>({player_id:'1-9'});
w.ConsoleSubstations=ctx=>{opened=[ctx.player,ctx.selectedStation];};
w.ConsoleEnergyProviders=ctx=>{opened=[ctx.player,ctx.station];};
for(const path of ['substations','providers']){
 opened=null;w.location.hash='#energy/'+path+'/4-37';mount();await tick();assert.deepEqual(opened,['1-9','4-37']);
}
dom.window.close();console.log('Substation route: independent account resolution and stale navigation suppression passed.');
