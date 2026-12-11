import {JSDOM} from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';

const dom=new JSDOM('<main></main><aside></aside>',{runScripts:'outside-only'});
const w=dom.window,d=w.document,host=d.querySelector('main'),panel=d.querySelector('aside');
for(const path of ['sound-catalogue','console/sound-cue','console/lab-sound','console/sound-trace']){
  w.eval(fs.readFileSync('frontend/'+path+'.js','utf8'));
}
const node=(tag,text,cls)=>Object.assign(d.createElement(tag),{textContent:text??'',className:cls||''});
const button=(label,onclick)=>Object.assign(node('button',label),{onclick});
const byText=(area,label)=>[...area.querySelectorAll('button')].find(b=>b.textContent===label);
const tick=()=>new Promise(r=>setTimeout(r,0));
const custom='ui.press.plot_course';
const config={master_volume:1,sfx_volume:1,music_volume:1,mounts:{[custom]:{enabled:false,volume:0,delay_ms:null,files:[{name:'helm.wav',ok:false,reason:'File moved'}]}}};
const picked=[];let listener;
const services={soundConfig:async()=>structuredClone(config),watchSoundTrace:async cb=>{listener=cb;return ()=>{};},
  soundPick:async id=>{picked.push(id);config.mounts[id]={files:[{name:'nav.wav',ok:true}]};return {ok:true,id};}};
const ctx={host,node,button,services,current:()=>true,inspect:(_,render)=>{panel.replaceChildren();return render(panel,()=>true);}};
w.ConsoleLabSound(ctx);await tick();
const select=(label,value)=>{const el=d.querySelector('[aria-label="'+label+'"]');el.value=value;el.dispatchEvent(new w.Event('change'));};
const rows=()=>[...host.querySelector('.sound-library-list').children],seen=new Set();
for(;;){
  for(const b of rows()){b.click();seen.add(host.querySelector('.sound-cue-detail code').textContent);}
  const next=byText(host,'Next');if(next.disabled)break;next.click();
}
assert.equal(seen.size,Object.keys(w.StructsSoundCatalogue.byId).length+1);assert.ok(seen.has(custom));
const onlyOverrides=host.querySelector('.sound-filters input[type=checkbox]');
onlyOverrides.click();assert.deepEqual(rows().map(b=>b.textContent),['Button · plot course']);
select('Cue group','UI');select('File assignment','missing');
assert.deepEqual(rows().map(b=>b.textContent),['Button · plot course']);
assert.ok(host.querySelector('.sound-cue-detail').textContent.includes('File moved'));
const overrides=host.querySelector('.sound-cue-detail dl');
assert.deepEqual([...overrides.querySelectorAll('dt')].map(el=>el.textContent),['Playback','Volume']);
assert.deepEqual([...overrides.querySelectorAll('dd')].map(el=>el.textContent),['Disabled · default Enabled','0% · default 100%']);
const master=host.querySelector('input[type=number]');master.value='73';
byText(host,'Add audio file').click();await tick();assert.deepEqual(picked,[custom]);
assert.equal(rows().length,0);assert.equal(master.value,'73');
select('File assignment','assigned');
assert.equal(rows().length,0,'file-only mounts have no playback overrides');
onlyOverrides.click();
assert.ok(byText(host,'Button · plot course'));assert.match(host.querySelector('.sound-cue-detail').textContent,/nav.wav/);
const search=host.querySelector('input[type=search]');search.value='nav.wav';search.dispatchEvent(new w.Event('input'));
assert.equal(rows().length,1);
byText(host,'Settings').click();await tick();assert.equal(panel.querySelector('input').placeholder,'Default: 100');
assert.equal(panel.querySelector('select option').textContent,'Catalogue default: Enabled');
w.ConsoleSoundTrace(ctx);await tick();
listener({window:'game',cues:[{resolved:'ui.press',candidates:[custom,'ui.press'],reason:'muted',file:'button.wav'}]});
const detail=host.querySelector('details');detail.open=true;
assert.match(host.textContent,/Muted · button.wav/);
const candidate=detail.querySelector('li');assert.equal(candidate.querySelector('code').textContent,custom);
const assign=byText(candidate,'Add audio file');assign.focus();
listener({window:'map',cues:[{candidates:['fire.primary'],reason:'no-file',silent:true}]});
assert.equal(d.activeElement,assign);assert.ok(detail.open);assign.click();await tick();
assert.deepEqual(picked,[custom,custom]);
byText(candidate,'Cue settings').click();await tick();assert.equal(panel.querySelector('h3').textContent,'Button · plot course');
host.consoleCleanup();
w.eval(fs.readFileSync('frontend/console/services.js','utf8'));
let result={cancelled:true};
w.__TAURI__={core:{invoke:async(cmd,args)=>{
  assert.equal(cmd,'sound_pick_file');assert.equal(args.id,custom);return result;
}}};
assert.ok((await w.ConsoleServices.soundPick(custom)).cancelled);
result={ok:true,id:'ui.press'};await assert.rejects(w.ConsoleServices.soundPick(custom),/could not be confirmed/);
result={ok:true,id:custom};assert.equal((await w.ConsoleServices.soundPick(custom)).id,custom);
dom.window.close();
console.log('Verified every catalogue and imported cue is reachable, missing-file repair retains the mix, and live traces preserve the exact fallback assignment and focus.');
