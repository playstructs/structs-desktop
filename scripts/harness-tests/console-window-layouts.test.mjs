import {JSDOM} from 'jsdom';import fs from 'node:fs';import assert from 'node:assert/strict';
const dom=new JSDOM('<main></main>',{runScripts:'outside-only',url:'https://console.test/#settings/layouts'}),w=dom.window,d=w.document,host=d.querySelector('main');w.eval(fs.readFileSync('frontend/console/window-layouts.js','utf8'));
const windows=['energy','comms'].map((name,i)=>({label:'console-'+name,route:name,x:i*900,y:30,width:900,height:700,maximized:false}));let data={revision:4,displays:[{key:'right',name:'Right display'}],current_label:'console',windows,layouts:[{name:'Guild command',windows}]},writes=[],restores=[],startupWrites=[],startupFailure=false,fail=true;
const services={previewDesktopWindow:async(name,rev,label,display)=>({display,geometry:{...windows.find(p=>p.label===label),...(display==='right'?{x:2000}: {})},displays:'display snapshot'}),setStartupLayout:async(name,revision)=>{startupWrites.push({name,revision});if(startupFailure)throw Error('Layouts changed. Refresh before changing startup.');data.startup_layout=name;return ++data.revision;},desktopLayouts:async()=>structuredClone(data),saveDesktopLayout:async(layout,rev,remove)=>{writes.push({layout,rev,remove});data.revision++;data.layouts=data.layouts.filter(l=>l.name!==layout.name);if(!remove)data.layouts.push(layout);return data.revision;},restoreDesktopWindow:async(name,rev,label,preview)=>{restores.push({name,rev,label,preview});if(label==='console-energy'&&fail)throw Error('Display unavailable');return {label,status:'restored',adjusted:label==='console-comms'};}};
const node=(tag,text,cls)=>{const el=d.createElement(tag);if(text!=null)el.textContent=text;if(cls)el.className=cls;return el;},button=(text,fn)=>{const el=node('button',text);el.type='button';el.onclick=fn;return el;},tick=()=>new Promise(r=>setTimeout(r,0));
function click(text){const b=[...host.querySelectorAll('button')].find(b=>b.textContent===text);assert.ok(b,text);b.click();}
async function mount(){host.replaceChildren();w.ConsoleWindowLayouts({host,services,node,button,current:()=>true});await tick();}
await mount();click('Guild command');await tick();const display=host.querySelector('[aria-label="Display for Energy"]');display.value='right';display.dispatchEvent(new w.Event('change'));await tick();assert.match(host.textContent,/2000, 30/);const check=host.querySelector('[aria-label="Restore Comms"]');check.checked=false;check.dispatchEvent(new w.Event('change'));click('Restore selected windows');await tick();assert.deepEqual(restores.map(r=>r.label),['console-energy']);assert.match(host.textContent,/FailedDisplay unavailable/);assert.equal(restores[0].rev,4);assert.equal(restores[0].preview.display,'right');assert.match(host.textContent,/CommsParked/);
await mount();fail=false;click('Retry Energy');await tick();assert.equal(restores.at(-1).rev,4,'Retry holds the originally reviewed revision');assert.equal(restores.at(-1).label,'console-energy');assert.match(host.textContent,/Restored/);
data.revision=5;await mount();click('Guild command');await tick();click('Restore selected windows');await tick();assert.equal(restores.at(-1).label,'console-comms');assert.match(host.textContent,/placement adjusted/);
const input=host.querySelector('[aria-label="Layout name"]');input.value='Defence';input.closest('form').dispatchEvent(new w.Event('submit',{cancelable:true}));await tick();assert.equal(writes[0].rev,5);assert.equal(writes[0].layout.windows.length,2);assert.equal(writes[0].layout.name,'Defence');assert.match(host.textContent,/Layout saved/);
click('Defence');click('Delete saved layout');assert.equal(writes.length,1);click('Confirm delete Defence');await tick();assert.equal(writes[1].remove,true);
const openCount=restores.length;let choice=host.querySelector('[aria-label="Console startup"]');choice.value='Guild command';choice.dispatchEvent(new w.Event('change'));assert.match(host.textContent,/Later edits to that saved layout/);click('Save startup choice');await tick();assert.equal(startupWrites[0].name,'Guild command');assert.equal(restores.length,openCount);assert.equal(host.querySelector('[aria-label="Console startup"]').value,'Guild command');
choice=host.querySelector('[aria-label="Console startup"]');choice.value='';choice.dispatchEvent(new w.Event('change'));startupFailure=true;click('Save startup choice');await tick();assert.match(host.textContent,/Layouts changed/);assert.equal(data.startup_layout,'Guild command');
startupFailure=false;choice=host.querySelector('[aria-label="Console startup"]');choice.value='';choice.dispatchEvent(new w.Event('change'));click('Save startup choice');await tick();assert.equal(startupWrites.at(-1).name,null);assert.equal(data.startup_layout,null);
data.startup_report={name:'Guild command',revision:3,source:'startup',rows:[{window:windows[0],state:'Failed',error:'Window did not open'}]};await mount();click('View original startup report');assert.match(host.textContent,/Window did not open/);click('Review placement for Energy');await tick();click('Restore this window');await tick();assert.equal(restores.at(-1).rev,data.revision,'Explicit placement review uses the current saved window');
await mount();click('Guild command');await tick();const originalPreview=services.previewDesktopWindow;let late;services.previewDesktopWindow=(name,rev,label,display)=>display==='right'?new Promise(resolve=>late=()=>originalPreview(name,rev,label,display).then(resolve)):originalPreview(name,rev,label,display);const picker=host.querySelector('[aria-label="Display for Energy"]');picker.value='right';picker.dispatchEvent(new w.Event('change'));picker.value='saved';picker.dispatchEvent(new w.Event('change'));await tick();late();await tick();assert.match(picker.closest('tr').lastElementChild.textContent,/^0, 30/);services.previewDesktopWindow=originalPreview;
data.layouts.push({name:'Industry',windows:[windows[0]]});
data.windows=[{...windows[0],route:'armada'}];await mount();
const search=host.querySelector('[aria-label="Find a layout or window"]');
search.value='comms';search.dispatchEvent(new w.Event('input'));
assert.deepEqual([...host.querySelectorAll('.layout-library li:not([hidden]) button')].map(b=>b.textContent),['Guild command']);
click('Guild command');await tick();
const changes=[...host.querySelectorAll('.layout-destinations tbody tr')].map(tr=>tr.cells[1].textContent);
assert.deepEqual(changes,['Will switch fromEnergy · Armada','Will open']);
assert.match(host.querySelector('.layout-library').nextElementSibling.className,/restore-layout-review/);
assert.equal(restores.length,openCount+1);
const saved={name:'Guild command',revision:data.revision,rows:windows.map((win,i)=>({window:win,preview:{display:'saved',geometry:win,displays:'snapshot'},state:i?'Waiting':'Restoring'}))};
w.localStorage.setItem('structs.console.layout-report.main',JSON.stringify(saved));
await mount();assert.match(host.textContent,/EnergyOutcome unknown/);assert.match(host.textContent,/CommsNot attempted/);
click('Restore Comms');await tick();assert.equal(restores.at(-1).label,'console-comms');
// Removing a monitor invalidates a previous placement. Re-review reads the
// current layout and changes only the failed window, even after reopening.
data.displays=[{key:'laptop',name:'Built-in display',x:0,y:0,width:1440,height:900}];
data.layouts.find(l=>l.name==='Guild command').windows=[{...windows[0],route:'decks/saved/night/section/station'},windows[1]];
data.revision=22;
const failed={name:'Guild command',revision:7,rows:[
  {window:windows[0],state:'Failed',error:'Display changed',preview:{display:'removed',geometry:windows[0],displays:JSON.stringify([{key:'removed',name:'Studio Display'}])}},
  {window:windows[1],state:'Restored'}
]};
w.localStorage.setItem('structs.console.layout-report.main',JSON.stringify(failed));await mount();
const beforeRecovery=restores.length;
assert.equal([...host.querySelectorAll('button')].some(b=>b.textContent==='Retry Energy'),false);
services.previewDesktopWindow=async(name,rev,label,display)=>({
  display,geometry:{...data.layouts.find(l=>l.name===name).windows.find(p=>p.label===label),x:180},displays:JSON.stringify(data.displays)
});
click('Review placement for Energy');await tick();
assert.match(host.textContent,/previous placement on Studio Display is unavailable/);
assert.match(host.textContent,/Planned placement · 180, 30 · 900 × 700 · Built-in display/);
assert.match(host.textContent,/saved view changed/);
const dest=host.querySelector('[aria-label^="Recovery display"]');
dest.value='laptop';dest.dispatchEvent(new w.Event('change'));await tick();
assert.equal(restores.length,beforeRecovery);
click('Restore this window');await tick();
assert.equal(restores.length,beforeRecovery+1);assert.equal(restores.at(-1).rev,22);
assert.equal(restores.at(-1).preview.display,'laptop');
assert.equal(restores.at(-1).preview.geometry.route,'decks/saved/night/section/station');
const revised=JSON.parse(w.localStorage.getItem('structs.console.layout-report.main'));
assert.equal(revised.revision,7);assert.equal(revised.rows[0].revision,22);
assert.equal(revised.rows[1].state,'Restored');
w.__BOARD_WEB__=true;await mount();assert.match(host.textContent,/Structs desktop app/);assert.equal(host.querySelector('form'),null);
w.__BOARD_WEB__=false;
data.layouts.push({name:'Supply watch',windows:[{...windows[0],route:'energy/station/4-7/guild/0-17'}]});
await mount();click('Supply watch');await tick();
assert.ok(host.querySelector('[aria-label="Restore Energy · Substation 4-7 · Guild 0-17"]'));
dom.window.close();console.log('Named layouts: selected-only restore, isolated retry with captured revision, persisted report, exact save and confirmed deletion, browser boundary passed.');
