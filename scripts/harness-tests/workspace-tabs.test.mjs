// Keyboard navigation of the real Command workspace tabs, without native writes.
import {JSDOM} from 'jsdom';
import {fileURLToPath, pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const file=fileURLToPath(new URL('../../frontend/_harness_command.html',import.meta.url));
const dom=await JSDOM.fromFile(file,{
  url:pathToFileURL(file).href+'?fixture=armada#/war/replicants',
  runScripts:'dangerously',resources:'usable',pretendToBeVisual:true,
  beforeParse(w){w.focus=()=>{};const memory=new Map();Object.defineProperty(w,'localStorage',{value:{getItem:k=>memory.get(k)||null,setItem:(k,v)=>memory.set(k,String(v)),removeItem:k=>memory.delete(k)}});}
});
const w=dom.window,d=w.document;
const wait=async fn=>{for(let i=0;i<400;i++){if(fn())return;await new Promise(r=>setTimeout(r,25));}throw Error('workspace did not become ready');};
const tabs=()=>[...d.querySelectorAll('#cmd-tabs [role=tab]')];
const active=()=>d.activeElement.dataset.tab;
const press=key=>d.activeElement.dispatchEvent(new w.KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));
try {
  await wait(()=>w.Armada?.state.rows.length && tabs().length===9);
  assert.equal(tabs().filter(t=>t.tabIndex===0).length,1);
  assert.equal(tabs().find(t=>t.tabIndex===0).dataset.tab,'replicants');
  tabs()[0].focus();press('ArrowRight');
  assert.equal(active(),'behaviours');
  assert.equal(w.location.hash,'#/war/replicants','arrows move focus without loading a workspace');
  assert.equal(tabs().filter(t=>t.tabIndex===0).length,1);
  press('End');assert.equal(active(),'doctrine');
  press('ArrowRight');assert.equal(active(),'replicants');
  press('ArrowLeft');assert.equal(active(),'doctrine');
  press('Home');assert.equal(active(),'replicants');
  tabs()[0].parentNode.style.direction='rtl';
  press('ArrowRight');assert.equal(active(),'doctrine');
  press('ArrowLeft');assert.equal(active(),'replicants');
  tabs()[0].parentNode.style.direction='ltr';
  press('ArrowRight');press('Enter');
  await wait(()=>w.location.hash==='#/war/behaviours' && w.Armada.state.tab==='behaviours');
  assert.equal(tabs().find(t=>t.getAttribute('aria-selected')==='true').dataset.tab,'behaviours');
  assert.equal(tabs().filter(t=>t.tabIndex===0).length,1);
  tabs().find(t=>t.dataset.tab==='structs').focus();press(' ');
  await wait(()=>w.location.hash==='#/war/structs' && w.Armada.state.tab==='structs');
  console.log('workspace tab keyboard checks passed');
} finally {dom.window.close();}
