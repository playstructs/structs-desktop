import {JSDOM} from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';

const dom=new JSDOM(fs.readFileSync('frontend/console/index.html','utf8'),{
  url:'https://console.test/#armada/behaviour/Night-Guard_2',runScripts:'outside-only'
});
const w=dom.window;
const opens=[];
let resolveAccount;
w.ConsoleServices={accountContext:()=>new Promise(resolve=>{resolveAccount=resolve;})};
w.ConsoleBehaviourInspection=context=>opens.push(context);
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
const route=hash=>{
  w.history.replaceState(null,'',hash);
  w.dispatchEvent(new w.HashChangeEvent('hashchange'));
};
for(const script of ['command-syntax','armada'])w.eval(fs.readFileSync('frontend/console/'+script+'.js','utf8'));
assert.equal(w.ConsoleCommandSyntax.parse('Inspect Behaviour Night-Guard_2').hash,w.location.hash);
resolveAccount({player_id:'1-271'});
await tick();
assert.equal(opens[0].profileId,'Night-Guard_2');
assert.equal(opens[0].operator,'1-271');
route('#armada/behaviour/worker');
const stale=resolveAccount;
route('#armada/behaviour/raider');
stale({player_id:'1-271'});
resolveAccount(null);
await tick();
assert.deepEqual(opens.map(context=>context.profileId),['Night-Guard_2','raider']);
assert.equal(opens.at(-1).operator,null);
route('#armada/behaviour/worker/other');
assert.match(w.document.querySelector('#workspace').textContent,/Invalid Behaviour link/);
assert.equal(w.ConsoleCommandSyntax.parse('Inspect Behaviour worker/other'),null);
// A cohort handoff reads the current roster and filters by the exact profile ID.
let reads=0;
w.ConsoleServices.armada=async fresh=>{
  assert.equal(fresh,true);
  reads++;
  return {primary:{player_id:'1-271'},profiles:[{id:'Night-Guard_2'},{id:'worker'}],
    rows:[{player_id:'1-272',name:'Sentry',profile:'Night-Guard_2'},{player_id:'1-273',name:'Miner',profile:'worker'}]};
};
route('#armada/behaviour/Night-Guard_2');
resolveAccount({player_id:'1-271'});await tick();
await opens.at(-1).showCohort();
assert.equal(reads,1);
assert.equal(w.location.hash,'#armada');
assert.match(w.document.querySelector('.roster tbody').textContent,/Sentry/);
assert.doesNotMatch(w.document.querySelector('.roster tbody').textContent,/Miner/);
assert.equal(w.document.querySelectorAll('.roster tbody input:checked').length,0);
dom.window.close();
console.log('Behaviour routes preserve identity and reject invalid and superseded launches.');
