import {JSDOM} from 'jsdom';import fs from 'node:fs';import assert from 'node:assert/strict';
const dom=new JSDOM('<main></main>',{runScripts:'outside-only',url:'https://console.test'}),w=dom.window,d=w.document;
w.eval(fs.readFileSync('frontend/console/connection-manager.js','utf8'));
const node=(t,text,cls)=>{const n=d.createElement(t);n.textContent=text||'';if(cls)n.className=cls;return n;},button=(t,f)=>{const n=node('button',t);n.type='button';n.onclick=f;return n;};
const base={guild_id:'0-1',name:'North Ring',guild_tag:'NR',guild_api:'https://guild.test/api',reactor_api:'https://chain.test',client_ws:'wss://chain.test',grass_nats_ws:'wss://guild.test',matrix_url:null,is_active:true};let rows=[base],writes=[];
const services={guildConnections:async()=>structuredClone(rows),changeGuildConnection:async(before,after)=>{writes.push({before,after});const found=rows.find(c=>c.guild_id===(before||after).guild_id);assert.deepEqual(found||null,before);rows=rows.filter(c=>c!==found);if(after)rows.push(structuredClone(after));}};
const host=d.querySelector('main'),tick=()=>new Promise(r=>setTimeout(r,0)),click=text=>{const b=[...host.querySelectorAll('button')].find(b=>b.textContent===text);assert.ok(b,text);b.click();};
w.ConsoleConnectionManager({services,node,button,operator:'1-195',facts:(h,v)=>v.forEach(([k,t])=>h.append(node('p',k+': '+t))),inspect:(_,fn)=>fn(host,()=>true)});await tick();
assert.equal([...host.querySelectorAll('button')].find(b=>b.textContent==='Remove').disabled,true);
click('Add connection');const values={'Guild ID':'0-99','Name':'Ashfall','Tag':'ASH','Guild API':'https://ash.test/api/','Chain LCD':'https://chain.test','Chain websocket':'wss://chain.test','GRASS websocket':'wss://ash.test'};
for(const [label,value]of Object.entries(values)){const input=host.querySelector('[aria-label="'+label+'"]');input.value=value;input.dispatchEvent(new w.Event('input'));}
host.querySelector('form').dispatchEvent(new w.Event('submit',{cancelable:true}));click('Save connection');await tick();assert.equal(writes.length,1);assert.equal(writes[0].before,null);assert.equal(writes[0].after.is_active,false);assert.equal(writes[0].after.guild_api,'https://ash.test/api');
const li=[...host.querySelectorAll('li')].find(n=>n.textContent.includes('Ashfall'));[...li.querySelectorAll('button')].find(b=>b.textContent==='Remove').click();click('Remove saved connection');await tick();assert.equal(rows.length,1);assert.ok(w.localStorage.getItem('structs.console.removed-connection.1-195'));
click('Restore removed connection · 0-99');click('Restore connection');await tick();assert.equal(rows.length,2);assert.equal(writes.at(-1).before,null);assert.equal(writes.at(-1).after.is_active,false);assert.equal(w.localStorage.length,0);
dom.window.close();console.log('Connection manager: inactive creation, reviewed removal, durable recovery and inactive restore passed.');
