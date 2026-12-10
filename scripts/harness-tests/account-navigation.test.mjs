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
const exports=[];window.__TAURI__={core:{invoke:async(cmd,args)=>{exports.push({cmd,args});return {path:'/fixture/account-key.txt'};}}};
window.gameState={persistenceEnabled:true,mnemonic:'fixture-key',keyPlayers:{player:{id:'1-9',player:{username:'Vesk',guild_id:'0-1'}}}};
await assert.rejects(window.StructsAccountNavigation.exportKey('1-8'),/changed/);assert.equal(exports.length,0);
assert.equal(await window.StructsAccountNavigation.exportKey('1-9'),undefined);assert.equal(exports[0].cmd,'save_identity_backup');assert.equal(exports[0].args.dest,'download');assert.equal(exports[0].args.playerId,'1-9');
window.gameState.persistenceEnabled=false;await assert.rejects(window.StructsAccountNavigation.exportKey('1-9'),/changed/);assert.equal(exports.length,1);
window.gameState.persistenceEnabled=true;delete window.gameState.mnemonic;await assert.rejects(window.StructsAccountNavigation.exportKey('1-9'),/unavailable/);
window.menuPage={router:{currentController:'Fleet',goto:(...args)=>calls.push(args)},open:()=>calls.push('open')};calls.length=0;window.StructsAccountNavigation.open('devices');assert.deepEqual(calls,[['Account','devices'],'open']);assert.throws(()=>window.StructsAccountNavigation.open('unsafe'),/Unknown/);
console.log('Account export: expected-player and training guards, existing writer payload, acknowledgement-only return and device routing passed.');
