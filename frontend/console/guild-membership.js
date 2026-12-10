(function(){
 'use strict';
 window.ConsoleGuildMembership=({guild,services,node,button,inspect,facts})=>inspect('Invitations and applications',(body,current)=>{
  let serial=0;const status=node('p'),content=node('section');status.setAttribute('role','status');body.append(button('Refresh membership',load),status,content);
  function review(action,player,substation){const token=++serial;status.textContent='';window.ConsoleGuildReview({body:content,current:()=>current()&&token===serial,guild,services,node,button,facts,action,args:{player,...(substation?{substation}:{})},back:load});}
  async function load(){const token=++serial;content.replaceChildren();status.textContent='Reading membership…';try{const data=await services.guildMembership(guild.guild_id);if(!current()||token!==serial)return;if(data?.guild_id!==guild.guild_id||!Array.isArray(data.requests)||!Array.isArray(data.invites))throw Error('Membership response could not be verified.');status.textContent='';
   const form=node('form',null,'rental-form'),who=node('label','Player ID'),input=node('input'),station=node('label','Destination substation (optional)'),sub=node('input');input.required=true;input.placeholder='1-42';sub.placeholder= guild.entry_substation_id||'Guild entry station';who.append(input);station.append(sub);const invite=button('Review invitation',()=>{});invite.type='submit';form.append(node('h3','Invite a player'),who,station,invite);form.onsubmit=e=>{e.preventDefault();review('invite',input.value.trim(),sub.value.trim());};content.append(form);
   const complete=data.application_coverage?.complete===true;
   if(!complete)content.append(node('p','Membership list may be incomplete. '+(data.application_coverage?.error||'Coverage was not reported.'),'energy-warning'));
   for(const [key,title] of [['requests','Applications'],['invites','Invitations']]){content.append(node('h3',title));if(!data[key].length)content.append(node('p',complete?'No pending '+title.toLowerCase()+'.':'No entries returned.'));for(const row of data[key]){const item=node('div',null,'member-row'),identity=node('div'),actions=node('div',null,'actions');const player=node(/^1-\d{1,9}$/.test(row.player_id)?'a':'strong',row.name||row.player_id);
     if(player.tagName==='A'){player.href='#lab/lookup/object/'+row.player_id;player.onclick=()=>body.closest('dialog')?.close();}
     identity.append(player,node('small',row.player_id+' · Draw '+window.ConsolePower(row.draw_mw)));if(key==='requests')actions.append(button('Review admission',()=>review('approve',row.player_id,row.substation_id)),button('Review denial',()=>review('deny',row.player_id)));else actions.append(button('Review withdrawal',()=>review('invite_revoke',row.player_id)));item.append(identity,actions);content.append(item);}}
   if(data.history_error)content.append(node('p','Membership history unavailable. '+data.history_error));
  }catch(error){if(current()&&token===serial)status.textContent='Membership unavailable. '+(error.message||error);}}
  load();
 });
})();
