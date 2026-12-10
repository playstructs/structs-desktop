import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';

const dom=new JSDOM(fs.readFileSync('frontend/console/index.html','utf8'),{
  runScripts:'outside-only',url:'https://console.test/#spectator/fleet/9-271'
});
const w=dom.window, dialog=w.document.querySelector('dialog');
const pendingCloses=[],views=[],disposed=[];
dialog.close=function(){this.open=false;pendingCloses.push(()=>this.dispatchEvent(new w.Event('close')));};
dialog.showModal=function(){this.open=true;};
w.ConsoleServices={};
w.ConsoleSpectator=({inspect})=>inspect(w.location.hash,(body,visible)=>{
  const id=w.location.hash;
  views.push(visible);
  body.consoleCleanup=()=>disposed.push(id);
});
w.eval(fs.readFileSync('frontend/console/armada.js','utf8'));
w.history.replaceState(null,'','#spectator/planet/2-105578');
w.dispatchEvent(new w.HashChangeEvent('hashchange'));
pendingCloses.shift()();
assert.equal(views[0](),false);
assert.equal(views[1](),true);
assert.deepEqual(disposed,['#spectator/fleet/9-271']);
dialog.close();pendingCloses.shift()();
assert.equal(views[1](),false);
assert.deepEqual(disposed,['#spectator/fleet/9-271','#spectator/planet/2-105578']);
dom.window.close();
console.log('Inspector handoff preserves the new view and disposes both views exactly once.');
