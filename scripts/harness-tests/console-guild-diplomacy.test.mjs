import {JSDOM} from 'jsdom';import fs from 'node:fs';import assert from 'node:assert/strict';
const dom=new JSDOM('<main></main>',{runScripts:'outside-only',url:'https://console.test'}),w=dom.window,d=w.document;
for(const file of ['services','guild-diplomacy'])w.eval(fs.readFileSync('frontend/console/'+file+'.js','utf8'));
const node=(tag,text)=>{const n=d.createElement(tag);if(text!=null)n.textContent=text;return n;},button=(text,fn)=>{const n=node('button',text);n.onclick=fn;return n;},tick=()=>new Promise(r=>setTimeout(r,0));
let standing='none',yours=false,writes=[],current=true;
const lists=()=>({yours:yours?['0-12']:[],allied:['ally','partner'].includes(standing)?[{guild_id:'0-12',kind:standing}]:[],rival_guilds:standing==='rival'?[{guild_id:'0-12'}]:[]});
w.__TAURI__={core:{invoke:async(cmd,args)=>{if(cmd==='mcp_diplomacy')return {window:args.window,lists:lists(),guilds:[{guild_id:args.guild,totals:{raids_by:{total:0},raids_on:{total:2},ore_taken_g:3,hulls_killed:4}}]};if(cmd==='mcp_config_set'){writes.push(args);standing=args.payload.standing;return {ok:true,lists:lists()};}throw Error(cmd);}}};
const services=w.ConsoleServices,host=d.querySelector('main');
function mount(){host.replaceChildren();w.ConsoleGuildDiplomacy({guild:{guild_id:'0-12',name:'Example guild'},services,node,button,inspect:(_,fn)=>fn(host,()=>current),facts:(body,rows)=>body.append(node('p',rows.flat().join(' ')))});}
const find=text=>[...d.querySelectorAll('button')].find(b=>b.textContent===text);
mount();await tick();assert.match(host.textContent,/Unavailable/);assert.equal(host.querySelector('tbody td').textContent,'0');
d.querySelector('[aria-label="Guild standing"]').value='ally';d.querySelector('form').dispatchEvent(new w.Event('submit',{cancelable:true}));assert.match(host.textContent,/Excluded from automatic raid targeting/);assert.equal(writes.length,0);
find('Save standing').click();find('Save standing').click();await tick();assert.equal(writes.length,1);assert.equal(writes[0].payload.id,'0-12');assert.equal(standing,'ally');
find('Undo standing change').click();await tick();assert.equal(standing,'none');assert.equal(writes.length,2);
standing='partner';await assert.rejects(()=>services.changeGuildStanding({guild:'0-12',before:'none',next:'rival'},()=>true),/Standing changed/);assert.equal(writes.length,2);
yours=true;await assert.rejects(()=>services.changeGuildStanding({guild:'0-12',before:'partner',next:'rival'},()=>true),/one of your guilds/);mount();await tick();assert.equal(d.querySelector('form'),null);
yours=false;await assert.rejects(()=>services.changeGuildStanding({guild:'0-12',before:'partner',next:'rival'},()=>false),/closed/);assert.equal(writes.length,2);
console.log('Guild diplomacy: missing vs zero history, explicit review, exact guild save, duplicate suppression, undo, changed standing, own guild and closed-view guards passed.');dom.window.close();
