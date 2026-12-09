import {JSDOM} from 'jsdom';import fs from 'node:fs';import assert from 'node:assert/strict';
const dom=new JSDOM('<body></body>',{runScripts:'outside-only'}),w=dom.window,d=w.document,tick=()=>new Promise(r=>setTimeout(r,0));
w.eval(fs.readFileSync('frontend/console/behaviour-editor.js','utf8'));
const source={id:'night',label:'Night',capabilities:{raids:true,refines:false},replication_weight:7,avatar:{body:3},loadout:[{target:'fleet',ambit:'space',type_name:'Starfighter',want:2}],limits:{temperature_max:4},defence:{protected:[]}};
let builtin=false,submitted=[];
const ctx={profileId:'night',operator:'1-1',node:(tag,text,cls)=>{const n=d.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;},inspect:(title,render)=>{d.body.replaceChildren();render(d.body,()=>true);},facts:()=>{},services:{profiles:async()=>({profiles:[{id:'night',label:'Night',builtin,document:source}],assigned:{night:12}}),saveProfile:async(original,proposed,actor)=>{submitted.push({original,proposed,actor});}}};
ctx.button=(text,click,cls)=>{const n=ctx.node('button',text,cls);n.type='button';n.onclick=click;return n;};
w.ConsoleBehaviourEditor(ctx);await tick();
const check=d.querySelector('fieldset input');check.checked=false;check.dispatchEvent(new w.Event('change'));
d.querySelector('form').dispatchEvent(new w.Event('submit',{cancelable:true}));
assert.match(d.body.textContent,/Raid other playersOnOff/);const save=[...d.querySelectorAll('button')].find(n=>n.textContent==='Save Behaviour');save.click();save.click();await tick();
assert.equal(submitted.length,1);assert.equal(submitted[0].proposed.capabilities.raids,false);assert.deepEqual(JSON.parse(JSON.stringify(submitted[0].proposed.avatar)),source.avatar);assert.deepEqual(JSON.parse(JSON.stringify(submitted[0].proposed.loadout)),source.loadout);assert.equal(source.capabilities.raids,true);
builtin=true;w.ConsoleBehaviourEditor(ctx);await tick();const inputs=d.querySelectorAll('.behaviour-form>label input');assert.equal(inputs[1].value,'');assert.equal(inputs[1].disabled,false);assert.match(d.body.textContent,/editable copy/);
console.log('New Behaviour editor: captured changes, duplicate save, hidden-field preservation and built-in copy checks passed.');dom.window.close();
// The save adapter checks the freshly read document and sends the whole preserved profile.
const apiDom=new JSDOM('',{url:'https://console.test',runScripts:'outside-only'}),api=apiDom.window;
let actual=JSON.parse(JSON.stringify(source)),actor='1-1',saves=[];
Object.defineProperty(api.crypto,'randomUUID',{value:()=> 'review-request'});
api.__TAURI__={core:{invoke:async(cmd,args)=>{
 if(cmd==='mcp_roster')return {rows:[{player_id:actor,role:'primary'}]};
 if(cmd==='mcp_profiles_get')return {profiles:[{id:'night',builtin:false,document:actual}]};
 if(cmd==='mcp_config_set'){saves.push(args);return {ok:true};}throw Error(cmd);
}}};api.eval(fs.readFileSync('frontend/console/services.js','utf8'));
const original={id:'night',document:source},proposed={...source,label:'Renamed'};
actor='1-2';await assert.rejects(()=>api.ConsoleServices.saveProfile(original,proposed,'1-1'),/Account changed/);
actor='1-1';actual.label='Changed elsewhere';await assert.rejects(()=>api.ConsoleServices.saveProfile(original,proposed,'1-1'),/Behaviour changed/);assert.equal(saves.length,0);
actual=JSON.parse(JSON.stringify(source));await api.ConsoleServices.saveProfile(original,proposed,'1-1');assert.equal(saves[0].payload.profile.avatar.body,3);assert.equal(saves[0].payload.profile.label,'Renamed');
console.log('Behaviour service: fresh actor/document comparison and complete-document save passed.');apiDom.window.close();
