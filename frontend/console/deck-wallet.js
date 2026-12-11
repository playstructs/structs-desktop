(function(){
 'use strict';
 window.ConsoleDeckWallet=({host,card,services,node,button,inspect,facts,current})=>{
  let serial=0;
  async function load(){const turn=++serial;host.replaceChildren(node('h3',card.title||'Player wallet'),node('p','Reading balances…'));try{
    const requested=String(card.params?.id||'primary');if(requested!=='primary'&&!/^1-\d{1,9}$/.test(requested))throw Error('Use a player ID such as 1-271 or primary.');
    const account=await services.accountContext().catch(()=>null);if(!current()||turn!==serial)return;const player=requested==='primary'?account?.player_id:requested;if(!player)throw Error('Primary account unavailable.');
    const inventory=await services.transferInventory(player);if(!current()||turn!==serial)return;if(inventory?.player?.player_id!==player||!Array.isArray(inventory.assets))throw Error('Inventory did not match the requested player.');
    host.replaceChildren(node('h3',card.title||'Player wallet'));facts(host,[['Player',(inventory.player.name||player)+' · '+player],['Vault',inventory.player.vault_address||'Not recorded']]);host.append(button('Refresh balances',load));if(inventory.bank_error)host.append(node('p','Vault balances unavailable. '+inventory.bank_error));
    window.ConsoleWalletBalances({host,assets:inventory.assets,node,button,services,inspect,facts,source:player,operator:account?.player_id,
      current:()=>current()&&turn===serial});
    if(!inventory.assets.length&&!inventory.bank_error)host.append(node('p','No assets returned.'));
    if(account?.player_id&&inventory.assets.some(a=>a.retained)){
      host.append(button('Move retained coins to vault',()=>{if(current()&&turn===serial)window.ConsoleRetained({services,node,button,inspect,facts,operator:account.player_id,player});}));
    }
  }catch(error){if(current()&&turn===serial)host.replaceChildren(node('h3',card.title||'Player wallet'),node('p',String(error.message||error)),button('Retry balances',load));}}
  load();
 };
})();
