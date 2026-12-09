(function(){
 'use strict';
 window.ConsoleAccountContext=({host,services,node,button,inspect,facts,onChange})=>{
  let account=null,known=false,disposed=false,serial=0;
  const control=button('Reading account…',open,'account-control');host.replaceChildren(control);
  function paint(){control.replaceChildren(node('strong',account?.player_id?(account.name||account.player_id):'No active player'));if(account?.player_id)control.append(node('small',account.player_id));control.setAttribute('aria-label','Account · '+control.textContent);}
  async function refresh(){const request=++serial;try{const next=await services.accountContext();if(disposed||request!==serial)return;if(!next||typeof next!=='object'||!Object.hasOwn(next,'player_id'))throw Error('Account context unavailable.');const changed=known&&(account?.player_id!==next.player_id||account?.guild_id!==next.guild_id);account=next;known=true;paint();if(changed)onChange();}catch(error){if(!disposed&&request===serial){control.textContent='Account unavailable';control.setAttribute('aria-label','Account unavailable · Retry');}}}
  function open(){inspect('Account',async(body,current)=>{
   body.append(node('p','Reading the game account…'));
   try{const data=await services.accountContext();if(!current())return;body.replaceChildren();if(data?.player_id)facts(body,[['Player',data.name||data.player_id],['Player ID',data.player_id],['Guild',data.guild_id]]);else body.append(node('p','No active player reported by the game.'));
    const status=node('p');status.setAttribute('role','status');const launch=button('Open game account settings',async()=>{launch.disabled=true;try{const result=await services.openAccount();if(result?.requested!==true)throw Error('Account window did not acknowledge the request.');if(current())status.textContent='Account settings opened in the game window.';}catch(error){if(current())status.textContent=String(error.message||error);}finally{if(current())launch.disabled=false;}});if(window.__BOARD_WEB__){launch.disabled=true;launch.textContent='Account settings · desktop only';}body.append(launch,node('p','Manage sign-in and account settings in the game window.','muted'),status);
   }catch(error){if(current())body.replaceChildren(node('p',String(error.message||error)),button('Retry',open));}
  });}
  const visibleRefresh=()=>{if(document.visibilityState!=='hidden')refresh();};
  window.addEventListener('focus',visibleRefresh);window.addEventListener('hashchange',visibleRefresh);document.addEventListener('visibilitychange',visibleRefresh);
  const timer=setInterval(visibleRefresh,15000);refresh();
  return {refresh,dispose(){disposed=true;++serial;clearInterval(timer);window.removeEventListener('focus',visibleRefresh);window.removeEventListener('hashchange',visibleRefresh);document.removeEventListener('visibilitychange',visibleRefresh);}};
 };
})();
