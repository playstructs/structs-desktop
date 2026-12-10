(function(){
 'use strict';
 window.ConsoleDeckWallet=({host,card,services,node,button,inspect,facts,current})=>{
  let serial=0;
  async function load(){const turn=++serial;host.replaceChildren(node('h3',card.title||'Player wallet'),node('p','Reading balances…'));try{
    const requested=String(card.params?.id||'primary');if(requested!=='primary'&&!/^1-\d{1,9}$/.test(requested))throw Error('Use a player ID such as 1-271 or primary.');
    const account=await services.accountContext().catch(()=>null);if(!current()||turn!==serial)return;const player=requested==='primary'?account?.player_id:requested;if(!player)throw Error('Primary account unavailable.');
    const inventory=await services.transferInventory(player);if(!current()||turn!==serial)return;if(inventory?.player?.player_id!==player||!Array.isArray(inventory.assets))throw Error('Inventory did not match the requested player.');
    host.replaceChildren(node('h3',card.title||'Player wallet'));facts(host,[['Player',(inventory.player.name||player)+' · '+player],['Vault',inventory.player.vault_address||'Not recorded']]);host.append(button('Refresh balances',load));if(inventory.bank_error)host.append(node('p','Vault balances unavailable. '+inventory.bank_error));
    const table=node('table'),head=node('thead'),hr=node('tr'),body=node('tbody'),scroll=node('div',null,'table-scroll');scroll.tabIndex=0;scroll.setAttribute('role','region');scroll.setAttribute('aria-label','Wallet balances');for(const label of ['Asset','Location','Amount']){const th=node('th',label);th.scope='col';hr.append(th);}head.append(hr);table.append(head,body);scroll.append(table);host.append(scroll);
    for(const asset of inventory.assets){const tr=node('tr'),name=node('td',asset.display_name||asset.denom);name.append(node('small',asset.denom));const exponent=asset.denom==='ualpha'?6:asset.denom==='ore'?0:asset.exponent;const amount=window.ConsoleTransferDisplayUnits(asset.amount,exponent);tr.append(name,node('td',asset.retained?'Signing address':asset.denom==='ore'?'Planet':'Vault'),node('td',amount===null?'Exact balance unavailable':amount));body.append(tr);}if(!inventory.assets.length)host.append(node('p','No assets returned.'));
    if(account?.player_id){const actions=node('div',null,'actions');actions.append(button('Send from this player',()=>window.ConsoleTransfers({services,node,button,inspect,facts,operator:account.player_id,sourceId:player})));if(inventory.assets.some(a=>a.retained))actions.append(button('Move retained coins to vault',()=>window.ConsoleRetained({services,node,button,inspect,facts,operator:account.player_id,player})));host.append(actions);}else host.append(node('p','Sign in to access transfer controls.'));
  }catch(error){if(current()&&turn===serial)host.replaceChildren(node('h3',card.title||'Player wallet'),node('p',String(error.message||error)),button('Retry balances',load));}}
  load();
 };
})();
