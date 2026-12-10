(function(){
 'use strict';
 window.ConsolePlayerPresence=({host,player,services,node,button,current})=>{
  let serial=0,networks=[];const label=node('label','Comms account'),select=node('select'),status=node('p'),reading=node('div');label.append(select);status.setAttribute('role','status');const controls=node('div',null,'record-filters');controls.append(label,button('Refresh presence',load));host.replaceChildren(controls,status,reading);
  async function load(){const turn=++serial;reading.replaceChildren();status.textContent='Reading reported presence…';try{
    if(!/^1-\d{1,9}$/.test(player))throw Error('An exact player ID is required.');const before=await services.commsStatus();if(!current()||turn!==serial)return;const previous=select.value;networks=before?.networks?.filter(n=>n.logged_in&&n.user_id)||[];select.replaceChildren();for(const network of networks){const option=node('option',(network.guild_name||network.guild_id)+' · '+network.user_id);option.value=network.guild_id;select.append(option);}if(!networks.length)throw Error('No connected Comms account.');if(previous){if(!networks.some(n=>n.guild_id===previous))throw Error('Selected Comms account is no longer connected.');select.value=previous;}else if(networks.some(n=>n.guild_id===before.selected))select.value=before.selected;
    const network=networks.find(n=>n.guild_id===select.value),result=await services.commsPresence(network.guild_id),after=await services.commsStatus();if(!current()||turn!==serial)return;const fresh=after?.networks?.find(n=>n.guild_id===network.guild_id);if(!fresh?.logged_in||fresh.user_id!==network.user_id||fresh.homeserver!==network.homeserver)throw Error('Comms account changed. Refresh presence.');
    const presence=result?.known===true?result.presence?.[player]:null,states={online:'Reported online',unavailable:'Reported idle',offline:'Reported offline'};status.textContent=presence&&Object.hasOwn(states,presence.state)?states[presence.state]:'Presence unknown';
    if(presence?.status_msg)reading.append(node('p',String(presence.status_msg)));reading.append(node('p','Cached Comms report · Read '+new Date().toLocaleTimeString()+'.','muted'));
   }catch(error){if(current()&&turn===serial)status.textContent='Presence unavailable. '+String(error.message||error);}
  }
  select.onchange=load;load();
 };
})();
