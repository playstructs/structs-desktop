(function(){
 'use strict';
 window.ConsoleClusterStop=({operator,link,services,node,button,inspect,facts,onSaved})=>inspect('Stop contribution',async(body,current)=>{
  body.append(node('p','Reading contribution and permissions…'));
  try{const snapshot=await services.clusterCrews();if(!current())return;if(snapshot?.player_id!==operator)throw Error('Account changed. Reopen Cluster.');const before=snapshot.crews?.find(c=>c.room_id===link.crew_id);if(!before)throw Error('This contribution no longer exists. Refresh Cluster.');body.replaceChildren();facts(body,[['Account',operator],['Contribution',before.name||before.room_id],['Link',before.room_id]]);
   body.append(node('p','Stop helping through this link and remove it from your contributions. The native action also closes the permissions listed below.'));
   const changes=node('ul');if(before.guild_rank_open!=null&&before.guild_id)changes.append(node('li','Close proof-completion access for guild '+before.guild_id+'.'));for(const player of before.granted||[])changes.append(node('li','Revoke proof-completion permission for player '+player+'.'));if(!changes.children.length)changes.append(node('li','No permission revocations are recorded for this link.'));body.append(changes);
   const status=node('p');status.setAttribute('role','status');let attempted=false;const stop=button('Stop contribution and close permissions',async()=>{if(attempted)return;attempted=true;stop.disabled=true;status.textContent='Stopping contribution…';try{await services.stopClusterContribution(operator,before,current);if(!current())return;status.textContent='Contribution removed. Permission changes acknowledged.';onSaved?.();}catch(error){if(current())status.textContent='Could not confirm completion. '+String(error.message||error)+' Some permission changes may already have completed. Refresh contributions and permissions before trying again.';}});body.append(stop,status);
  }catch(error){if(current())body.replaceChildren(node('p',String(error.message||error)));}
 });
})();
