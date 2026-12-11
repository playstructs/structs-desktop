import {JSDOM} from 'jsdom';import fs from 'node:fs';import assert from 'node:assert/strict';
function open(hash='',saved){const dom=new JSDOM('<header class="shell-header"></header>',{url:'https://console.test/console/index.html?console=1'+hash,runScripts:'outside-only'}),w=dom.window;if(saved)w.localStorage.setItem('structs.console.last-workspace',saved);for(const file of ['destinations','workspace-session'])w.eval(fs.readFileSync('frontend/console/'+file+'.js','utf8'));return dom;}
let dom=open('','#guild/treasury');assert.equal(dom.window.location.hash,'#guild/treasury');assert.equal(dom.window.location.search,'?console=1');dom.window.close();
dom=open('#armada/orders','#guild/treasury');assert.equal(dom.window.location.hash,'#armada/orders');assert.equal(dom.window.localStorage.getItem('structs.console.last-workspace'),'#armada/orders');dom.window.close();
dom=open('','javascript:alert(1)');assert.equal(dom.window.location.hash,'#armada');dom.window.close();
dom=open('#lab/lookup/find/Vesk');assert.equal(dom.window.location.hash,'#lab/lookup/find/Vesk');assert.equal(dom.window.localStorage.getItem('structs.console.last-workspace'),'#lab');dom.window.location.hash='#energy/production';dom.window.dispatchEvent(new dom.window.Event('hashchange'));assert.equal(dom.window.localStorage.getItem('structs.console.last-workspace'),'#energy/production');dom.window.close();
dom=open();let w=dom.window;w.ConsoleWindowRecovery('adjusted');assert.match(w.document.querySelector('[role=status]').textContent,/available displays/);w.ConsoleWindowRecovery('failed');assert.equal(w.document.querySelectorAll('.window-recovery').length,1);assert.match(w.document.querySelector('[role=status]').textContent,/could not be checked/);w.document.querySelector('.window-recovery button').click();assert.equal(w.document.querySelector('.window-recovery'),null);w.ConsoleWindowRecovery('<unsafe>');assert.equal(w.document.querySelector('.window-recovery'),null);dom.window.close();
dom=open('','#guild/0-5/treasury');assert.equal(dom.window.location.hash,'#guild/0-5/treasury');dom.window.close();dom=open('','#guild/0-bad');assert.equal(dom.window.location.hash,'#armada');dom.window.close();
dom=open('#guild/0-17/defence/rally/%24raid%2Fa');assert.equal(dom.window.localStorage.getItem('structs.console.last-workspace'),'#guild/0-17/defence');dom.window.close();
dom=open('','#guild/0-17/members/raid-unread');assert.equal(dom.window.location.hash,'#guild/0-17/members/raid-unread');dom.window.close();
dom=open('','#guild/0-17/members/station/4-7');assert.equal(dom.window.location.hash,'#guild/0-17/members/station/4-7');dom.window.close();
dom=open('','#guild/0-17/members/station/4-7/extra');assert.equal(dom.window.location.hash,'#armada');dom.window.close();
for(const suffix of ['', '/guild/0-17']){
  const reading='#energy/station/4-7'+suffix;
  dom=open('#energy/distribution/4-7'+suffix);
  const saved=dom.window.localStorage.getItem('structs.console.last-workspace');
  assert.equal(saved,reading);dom.window.close();
  dom=open('',saved);assert.equal(dom.window.location.hash,reading);dom.window.close();
}
dom=open('','#energy/station/4-7/guild/1-4');assert.equal(dom.window.location.hash,'#energy');dom.window.close();
console.log('Workspace restoration: last workspace, explicit-link priority, invalid-state fallback and transient object/search exclusion passed.');
