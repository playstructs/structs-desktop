import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync(new URL('../../frontend/account-navigation.js',import.meta.url),'utf8');
const calls=[];
const window={gameState:{keyPlayers:{player:{id:'1-1'}},persistenceEnabled:true},menuPage:{router:{currentController:'Fleet',goto:(...args)=>calls.push(args)},open:()=>calls.push('open')}};
vm.runInNewContext(source,{window});
window.StructsAccountNavigation.open();
assert.deepEqual(calls,[['Account','index'],'open']);
for(const mode of ['signed-out','auth','training']) {
 calls.length=0;window.gameState={keyPlayers:{player:mode==='signed-out'?{}:{id:'1-1'}},persistenceEnabled:mode!=='training'};window.menuPage.router.currentController=mode==='auth'?'Auth':'Fleet';
 window.StructsAccountNavigation.open();assert.deepEqual(calls,['open'],mode+' retains current flow');
}
window.menuPage=null;assert.throws(()=>window.StructsAccountNavigation.open(),/unavailable/);
console.log('Account navigation checks passed');
