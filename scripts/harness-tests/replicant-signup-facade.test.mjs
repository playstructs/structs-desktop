import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// Run the actual wallet and signup façade injected by the desktop packaging script.
const patch=fs.readFileSync('scripts/apply-patches.sh','utf8');
const code=patch.split("<<'VP_EOF'\n")[1].split('\nVP_EOF')[0];
let posted=[],derived=[],switchBeforePost=false;
const gameState={mnemonic:'fixture A',thisGuild:{id:'0-7'},keyPlayers:{player:{id:'1-2'}}};
const walletManager={
  createWalletForIndex:async(account,index)=>{derived.push([account,index]);return {getAccountsWithPrivkeys:async()=>[{address:account+' '+index,pubkey:[],privkey:[]}]};},
  bytesToHex:()=>'', createSignatureForProxyMessage:async()=>{if(switchBeforePost)gameState.keyPlayers.player.id='1-3';return '';}
};
const guildAPI={buildGuildMembershipJoinProxyMessage:()=>({}),signup:async request=>{posted.push(request);return {success:true};}};
const context={gameState,walletManager,guildAPI,window:{},console:{info(){},log(){},warn(){}},fetch:async()=>({json:async()=>({playerId:'1-271'})})};
vm.runInNewContext(code,context);
const vp=context.window.__STRUCTS_VPLAYERS__;
await assert.rejects(vp.signup(3,'Pioneer','0-7','1-3'),/Active account changed/);
const result=await vp.signup(3,'Pioneer','0-7','1-2');assert.equal(result.address,'fixture A 3');assert.equal(posted.length,1);
gameState.mnemonic='fixture B';gameState.keyPlayers.player.id='1-3';assert.equal(vp.list().length,0);
assert.equal((await vp.deriveAccount(3)).address,'fixture B 3');
gameState.keyPlayers.player.id='1-2';switchBeforePost=true;await assert.rejects(vp.signup(3,'Pioneer','0-7','1-2'),/Active account changed/);
assert.equal(posted.length,1);assert.equal(derived.length,2);
console.log('Packaged signup façade uses the selected wallet and checks the acting account before guild signup.');
