(function(){
 'use strict';
 window.ConsoleGuildInbox=({host,services,node,button,inspect,facts,current})=>{
  let generation=0;
  async function load(){const turn=++generation;host.replaceChildren(node('h3','Your guild invitations and requests'),node('p','Reading membership inbox…'));try{
   const data=await services.guildInbox();if(!current()||turn!==generation)return;
   if(!/^1-\d{1,9}$/.test(data?.player_id)||!Array.isArray(data.invites)||!Array.isArray(data.requests))throw Error('Membership inbox could not be verified.');
   host.replaceChildren(node('h3','Your guild invitations and requests'),button('Refresh inbox',load));const covered=data.application_coverage?.complete===true;if(!covered)host.append(node('p','Application list may be incomplete. '+(data.application_coverage?.error||'Coverage was not reported.'),'energy-warning'));facts(host,[['Player',data.player_id],['Current guild',data.guild_id||'None recorded']]);
   for(const [key,title] of [['invites','Invitations to you'],['requests','Your requests']]){
    host.append(node('h4',title));if(!data[key].length)host.append(node('p',covered?(key==='invites'?'No pending invitations.':'No pending requests.'):'No entries returned.'));
    for(const row of data[key]){const item=node('section',null,'guild-inbox-row'),valid=/^0-\d{1,9}$/.test(row.guild_id),name=node(valid?'a':'strong',row.guild_name||row.guild_id||'Unknown guild');if(valid){name.href='#guild/'+row.guild_id;name.onclick=()=>host.closest('dialog')?.close();}
     const identity=node('small',row.guild_id||'Guild ID unavailable','muted');
     if(key==='invites'&&row.proposer){
      identity.append(' · Invited by ');
      if(/^1-\d{1,9}$/.test(row.proposer)){
       const proposer=node('a',row.proposer);proposer.href='#lab/lookup/object/'+row.proposer;
       proposer.onclick=()=>host.closest('dialog')?.close();identity.append(proposer);
      }else identity.append(String(row.proposer));
     }
     const impact=row.impact||{},power=node('p','Power share '+window.ConsolePower(impact.share_now_mw)+' → '+window.ConsolePower(impact.share_after_mw)+' after joining.','guild-inbox-power');
     const station=impact.substation_after??row.substation_id;
     if(/^4-\d{1,9}$/.test(station||'')){
      const destination=node('a','Substation '+station);
      destination.href='#lab/lookup/object/'+station;destination.onclick=()=>host.closest('dialog')?.close();
      power.append(' ',destination);
     }else if(impact.substation_after==='')power.append(' No entry substation.');
     item.append(name,identity,power);
     if(impact.online_after===false){
      const gap=[impact.draw_mw,impact.capacity_mw,impact.share_after_mw].every(Number.isFinite)
       ?impact.draw_mw-impact.capacity_mw-impact.share_after_mw:null;
      item.append(node('p',gap>0?'Projected shortfall after joining · '+window.ConsolePower(gap):'Insufficient power after joining.','energy-warning'));
     }
     const actions=node('div',null,'actions');for(const [action,label] of key==='invites'?[['accept_invite','Review acceptance'],['decline_invite','Review decline']]:[['request_revoke','Review withdrawal']]){const open=button(label,()=>{
      if(!current()||turn!==generation)return;
      const reviewTurn=++generation;window.ConsoleGuildReview({body:host,current:()=>current()&&reviewTurn===generation,guild:{guild_id:row.guild_id,me:{player_id:data.player_id}},services,node,button,facts,action,args:{},back:load,returnLabel:'Return to membership inbox'});
     });open.disabled=!valid;actions.append(open);}item.append(actions);host.append(item);}
   }
   window.ConsoleMembershipHistory({host:host,node,data,player:data.player_id});
  }catch(error){if(current()&&turn===generation)host.replaceChildren(node('h3','Your guild invitations and requests'),node('p','Inbox unavailable. '+String(error.message||error)),button('Retry inbox',load));}}
  load();
 };
})();
