(function(){
 'use strict';
 window.ConsoleGuildEntry=({guild,services,node,button,inspect,facts})=>inspect('Your guild membership',(body,current)=>{
  let serial=0;const status=node('p'),content=node('section');status.setAttribute('role','status');body.append(button('Refresh membership options',load),status,content);
  const labels={request:'Review membership request',request_revoke:'Review request withdrawal',accept_invite:'Review invitation acceptance',decline_invite:'Review invitation decline',join:'Review guild membership'},allowed=new Set(Object.keys(labels));
  function review(action){const turn=++serial;window.ConsoleGuildReview({body:content,current:()=>current()&&turn===serial,guild,services,node,button,facts,action,args:{},back:load});}
  async function load(){const turn=++serial;content.replaceChildren();status.textContent='Reading membership options…';try{const data=await services.guildEntry(guild.guild_id);if(!current()||turn!==serial)return;if(data?.guild_id!==guild.guild_id||!guild.me?.player_id||data.me?.player_id!==guild.me.player_id||!Array.isArray(data.doors))throw Error('Membership options did not match this guild and account.');status.textContent='';facts(content,[['Guild',guild.name||guild.guild_id],['Guild ID',guild.guild_id],['Player',data.me.player_id],['Membership',data.me.member===true?'Member':data.me.member===false?'Not a member':'Unavailable'],['Entry policy',data.policy?.label??'Unavailable']]);if(data.impact)facts(content,[['Power share now',window.ConsolePower(data.impact.share_now_mw)],['Power share after joining',window.ConsolePower(data.impact.share_after_mw)],['Destination station',data.impact.substation_after||'Unavailable']]);
    if(!data.doors.length)content.append(node('p','No membership actions offered for this account.'));
    for(const door of data.doors){const supported=allowed.has(door.action)||(door.action==='rank'&&!!window.ConsoleGuildRank),row=node('div',null,'member-row'),action=button(labels[door.action]||String(door.label||door.action),()=>{if(current()&&turn===serial&&door.enabled===true&&supported){if(door.action==='rank')window.ConsoleGuildRank({guild,services,node,button,inspect,facts});else review(door.action);}});action.disabled=door.enabled!==true||!supported;row.append(action);if(door.why)row.append(node('p',String(door.why)));if(!supported)row.append(node('p','This action’s new Console controls are not available yet.'));content.append(row);}
    if(data.pending_elsewhere>0)content.append(node('p',data.pending_elsewhere+' pending membership applications in other guilds.'));
   }catch(error){if(current()&&turn===serial)status.textContent='Membership options unavailable. '+String(error.message||error);}}
  load();
 });
})();
