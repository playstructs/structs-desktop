(function(){
 'use strict';
 window.ConsoleAccountContext=({host,services,node,button,inspect,facts,onChange})=>{
  let account=null,known=false,disposed=false,serial=0;
  const control=button('Reading account…',open,'account-control');host.replaceChildren(control);
  const mark=document.querySelector('#active-guild-mark');
  let markGuild=null, markVersion=0, nextMarkRead=0;
  function clearMark(){
    mark.hidden=true;
    mark.replaceChildren();
    for(const attribute of ['href','title','aria-label'])mark.removeAttribute(attribute);
  }
  function updateMark(guildId){
    if(!mark)return;
    guildId=/^0-\d{1,9}$/.test(guildId)?guildId:null;
    function label(title){
      mark.href='#guild/'+guildId;mark.title=title;
      mark.setAttribute('aria-label','Open '+title);
    }
    function showName(title='Guild '+guildId){
      mark.replaceChildren(node('span',title));label(title);mark.hidden=false;
    }
    if(markGuild!==guildId){
      markVersion++;
      markGuild=guildId;
      nextMarkRead=0;
      clearMark();
      if(guildId)showName();
    }
    if(!guildId || !services.guildMark || Date.now()<nextMarkRead)return;
    nextMarkRead=Date.now()+60000;
    const version=++markVersion;
    services.guildMark(guildId).then(result=>{
      if(disposed || version!==markVersion)return;
      if(result?.guild_id!==guildId){
        showName();
        return;
      }
      const title=result.name || 'Guild '+guildId;
      if(!result.image?.startsWith('data:image/')){showName(title);return;}
      if(!mark.querySelector('img'))showName(title);
      if(mark.firstElementChild?.getAttribute('src')===result.image && !mark.hidden){label(title);return;}
      const image=node('img');
      image.alt='';
      image.onload=()=>{
        if(disposed || version!==markVersion)return;
        mark.replaceChildren(image);label(title);mark.hidden=false;
      };
      image.src=result.image;
    }).catch(()=>{}); // A failed refresh can keep the last loaded mark for this guild.
  }
  function paint(){control.replaceChildren(node('strong',account?.player_id?(account.name||account.player_id):'No active player'));if(account?.player_id)control.append(node('small',account.player_id));control.setAttribute('aria-label','Account · '+control.textContent);}
  async function refresh(){const request=++serial;try{const next=await services.accountContext();if(disposed||request!==serial)return;if(!next||typeof next!=='object'||!Object.hasOwn(next,'player_id'))throw Error('Account context unavailable.');const changed=known&&(account?.player_id!==next.player_id||account?.guild_id!==next.guild_id);account=next;known=true;updateMark(account.player_id ? account.guild_id : null);paint();if(changed)onChange();}catch(error){if(!disposed&&request===serial){updateMark(null);control.textContent='Account unavailable';control.setAttribute('aria-label','Account unavailable · Retry');}}}
  function open(){inspect('Account',async(body,current)=>{
   body.append(node('p','Reading the game account…'));
   try{const data=await services.accountContext();if(!current())return;body.replaceChildren();if(data?.player_id)facts(body,[['Player',data.name||data.player_id],['Player ID',data.player_id],['Guild',data.guild_id],['Wallet address',data.wallet_address||'Not reported']]);else body.append(node('p','No active player reported by the game.'));
    const status=node('p');status.setAttribute('role','status');const launch=button('Open game account settings',async()=>{launch.disabled=true;try{const result=await services.openAccount();if(result?.requested!==true)throw Error('Account window did not acknowledge the request.');if(current())status.textContent='Account settings requested in the game window.';}catch(error){if(current())status.textContent=String(error.message||error);}finally{if(current())launch.disabled=false;}});if(window.__BOARD_WEB__){launch.disabled=true;launch.textContent='Account settings · desktop only';}const actions=node('div',null,'actions');actions.append(launch);
    if(data?.wallet_address){const copy=button('Copy wallet address',async()=>{copy.disabled=true;try{if(!navigator.clipboard?.writeText)throw Error('Clipboard unavailable. Select the address above to copy it.');await navigator.clipboard.writeText(data.wallet_address);if(current())status.textContent='Wallet address copied.';}catch(error){if(current())status.textContent=String(error.message||error);}finally{if(current())copy.disabled=false;}});actions.append(copy);}
    const devices=button('Manage devices',async()=>{if(!current()||devices.disabled)return;devices.disabled=true;try{const result=await services.openAccount('devices');if(result?.requested!==true)throw Error('Device controls did not acknowledge the request.');if(current())status.textContent='Device management requested in the game window.';}catch(error){if(current())status.textContent=String(error.message||error);}finally{if(current())devices.disabled=!!window.__BOARD_WEB__;}});devices.disabled=!!window.__BOARD_WEB__;actions.append(devices);body.append(actions,node('p','Sign-in, recovery and device approvals use the game’s account controls.','muted'));
    const recovery=node('section',null,'account-recovery'),review=node('section');recovery.append(node('h3','Recovery key'));let exporting=false;
    const exportKey=button('Download account key',()=>{if(exporting||!current())return;review.replaceChildren(node('p','Save a recovery key file for '+(data.name||data.player_id)+' · '+data.player_id+' to Downloads. Anyone with this file can recover the account.'));const cancel=button('Cancel',()=>review.replaceChildren()),confirm=button('Save key file',async()=>{if(exporting||!current())return;exporting=true;confirm.disabled=true;cancel.disabled=true;exportKey.disabled=true;status.textContent='Saving account key…';try{const result=await services.exportAccountKey(data.player_id);if(result?.saved!==true)throw Error('Export confirmation unavailable. Check Downloads before trying again.');if(current()){review.replaceChildren();status.textContent='Account key saved to Downloads.';}}catch(error){if(current())status.textContent=String(error.message||error);}finally{exporting=false;if(current()){exportKey.disabled=false;confirm.disabled=false;cancel.disabled=false;}}},'primary');const controls=node('div',null,'actions');controls.append(confirm,cancel);review.append(controls);});exportKey.disabled=!data?.player_id||!!window.__BOARD_WEB__;recovery.append(exportKey,review);if(window.__BOARD_WEB__)recovery.append(node('p','Export account keys in the Structs desktop app.'));body.append(recovery,status);
   }catch(error){if(current())body.replaceChildren(node('p',String(error.message||error)),button('Retry',open));}
  });}
  const visibleRefresh=()=>{if(document.visibilityState!=='hidden')refresh();};
  window.addEventListener('focus',visibleRefresh);window.addEventListener('hashchange',visibleRefresh);document.addEventListener('visibilitychange',visibleRefresh);
  const timer=setInterval(visibleRefresh,15000);refresh();
  return {refresh,dispose(){disposed=true;++serial;clearInterval(timer);window.removeEventListener('focus',visibleRefresh);window.removeEventListener('hashchange',visibleRefresh);document.removeEventListener('visibilitychange',visibleRefresh);}};
 };
})();
