import {JSDOM} from 'jsdom';import fs from 'node:fs';import assert from 'node:assert/strict';
const dom=new JSDOM('<main></main>',{runScripts:'outside-only'}),w=dom.window,d=w.document;
let cfg={enabled:true,dry_run:false,interval_secs:900,max_grants_per_scan:100,extra:'preserved'},writes=[],hold=false;
w.__TAURI__={core:{invoke:async(cmd,args)=>{if(cmd==='mcp_config_bundle')return {loops:{delegation:{...cfg}}};if(cmd==='mcp_roster')return {rows:[{role:'primary',player_id:'1-1'}]};if(cmd==='mcp_profiles_get')return {profiles:[]};if(cmd==='mcp_orders_status')return {orders:[{id:'delegation',hold:hold?{}:null}]};if(cmd==='mcp_config_set'){writes.push(args);cfg={...args.payload.config};return {ok:true};}throw Error(cmd);}}};
for(const f of ['services','order-settings'])w.eval(fs.readFileSync('frontend/console/'+f+'.js','utf8'));
const node=(tag,text)=>{const e=d.createElement(tag);if(text!=null)e.textContent=text;return e;},button=(text,fn)=>{const e=node('button',text);e.onclick=fn;return e;},tick=()=>new Promise(r=>setTimeout(r,0)),host=d.querySelector('main');
w.ConsoleOrderSettings({host,order:{id:'delegation'},operator:'1-1',services:w.ConsoleServices,node,button,current:()=>true});await tick();
assert.equal(w.ConsoleOrderSettings.supports('delegation'),true);assert.equal(host.querySelectorAll('input').length,4);assert.match(host.textContent,/does not revoke grants/);assert.match(host.textContent,/separate grant/);
for(const [key,value] of [['dry_run',true],['interval_secs',0],['max_grants_per_scan',0]]){const input=host.querySelector('[name='+key+']');if(input.type==='checkbox')input.checked=value;else input.value=value;input.dispatchEvent(new w.Event('input'));}
assert.match(host.textContent,/Zero grants per scan/);assert.match(host.textContent,/without signing them/);host.querySelector('[type=submit]').click();await tick();assert.equal(writes.length,1);assert.equal(writes[0].payload.loop,'delegation');assert.equal(cfg.max_grants_per_scan,0);assert.equal(cfg.interval_secs,0);assert.equal(cfg.dry_run,true);assert.equal(cfg.extra,'preserved');
const save=(before,draft,current=()=>true)=>w.ConsoleServices.saveOrderSettings('delegation','1-1',before,draft,current);
await assert.rejects(save(cfg,{...cfg,max_grants_per_scan:1.5}),/whole-number/);
await assert.rejects(save(cfg,{...cfg,max_grants_per_scan:10},()=>false),/closed/);
const before={...cfg};cfg.max_grants_per_scan=7;await assert.rejects(save(before,{...before,max_grants_per_scan:8}),/changed/);
hold=true;await assert.rejects(save(cfg,{...cfg,enabled:false}),/held/);assert.equal(writes.length,1);
dom.window.close();console.log('Delegation: backfill scope and persistence copy, plan-only/zero limits, exact native payload, stale-view/config and held-enable guards passed.');
