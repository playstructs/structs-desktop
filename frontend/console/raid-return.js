(function(){
 'use strict';
 window.ConsoleRaidReturn=({fleet,planet,services,node,button,inspect,facts})=>inspect('Return raid fleet',async(body,current)=>{
  const status=node('p','Reading active raid…');status.setAttribute('role','status');body.append(status);
  try{
   if(!/^9-\d{1,9}$/.test(fleet)||!/^2-\d{1,9}$/.test(planet))throw Error('An exact fleet and planet are required.');
   const [account,preview]=await Promise.all([services.accountContext(),services.previewRaidReturn(fleet)]);if(!current())return;
   if(!/^1-\d{1,9}$/.test(account?.player_id||''))throw Error('Account context unavailable.');
   if(preview?.act!=='raid_call_off')throw Error('Return preview unavailable.');
   if(preview.refusal){status.textContent=preview.refusal.words||'No active raid can return from this selection.';return;}
   if(preview.fleet!==fleet||preview.planet!==planet||!Array.isArray(preview.effect)||!Array.isArray(preview.signs))throw Error('Active raid no longer matches the selected observation. Refresh Spectator.');
   status.textContent='';facts(body,[['Fleet',fleet],['Raid planet',planet],['Account',account.player_id],['Signing plan',preview.signs_words],['Read at block',preview.built_at_block]]);
   for(const effect of preview.effect)body.append(node('p',effect.label+': '+effect.value,effect.warn?'energy-warning':null));
   body.append(node('p','Return this fleet home and leave its current raid. This does not pause the Raid or Patrol Orders.'));
   const apply=button('Return fleet home',async()=>{if(apply.disabled||!current())return;apply.disabled=true;status.textContent='Rechecking raid and submitting return…';try{
     const result=await services.returnRaidFleet({fleet,planet,operator:account.player_id,preview},current);if(!current())return;
     status.textContent=result?.ok===true?(result.result?.words||'Fleet return acknowledged.'):(result?.refusal?.words||'Return outcome unavailable. Check fleet location before trying again.');if(result?.key)body.append(node('p','Operation '+result.key));
    }catch(error){if(current())status.textContent=(error.beforeSubmission?'Not submitted. ':'Return outcome unknown. Check fleet location before trying again. ')+String(error.message||error);}finally{if(current()){const links=node('nav',null,'guild-diplomacy-links');for(const [label,href] of [['Follow fleet','#spectator/fleet/'+fleet],['Transaction attempts','#lab/operations'],['Review Orders','#armada/orders']]){const link=node('a',label);link.href=href;link.onclick=()=>body.closest('dialog')?.close();links.append(link);}body.append(links);}}},'primary');body.append(apply);
  }catch(error){if(current())status.textContent='Return unavailable. '+String(error.message||error);}
 });
})();
