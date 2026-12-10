(function(){
 'use strict';
 window.ConsoleGuildMembership=({guild,services,node,button,inspect,facts})=>inspect('Invitations and applications',(body,current)=>{
  let serial=0,query='',draftPlayer='',draftStation='',inviteOpen=false;const status=node('p'),content=node('section');status.setAttribute('role','status');body.append(button('Refresh membership',load),status,content);
  function review(action,player,substation){const token=++serial;status.textContent='';window.ConsoleGuildReview({body:content,current:()=>current()&&token===serial,guild,services,node,button,facts,action,args:{player,...(substation?{substation}:{})},back:()=>load(true),returnLabel:'Return to membership queue'});}
  async function load(restoreFocus=false){const token=++serial;content.replaceChildren();status.textContent='Reading membership…';try{const data=await services.guildMembership(guild.guild_id);if(!current()||token!==serial)return;if(data?.guild_id!==guild.guild_id||!Array.isArray(data.requests)||!Array.isArray(data.invites))throw Error('Membership response could not be verified.');status.textContent='';
   const form=node('form',null,'rental-form'),who=node('label','Player ID'),input=node('input'),station=node('label','Destination substation (optional)'),sub=node('input');input.required=true;input.placeholder='1-42';sub.placeholder= guild.entry_substation_id||'Guild entry station';who.append(input);station.append(sub);const invite=button('Review invitation',()=>{});invite.type='submit';input.value=draftPlayer;sub.value=draftStation;
   input.oninput=()=>{draftPlayer=input.value;};sub.oninput=()=>{draftStation=sub.value;};
   form.append(who,station,invite);form.onsubmit=e=>{e.preventDefault();review('invite',input.value.trim(),sub.value.trim());};const compose=node('details'),summary=node('summary','Invite a player');
   compose.open=inviteOpen;compose.ontoggle=()=>{if(content.contains(compose))inviteOpen=compose.open;};compose.append(summary,form);content.append(compose);
   const complete=data.application_coverage?.complete===true;
   if(!complete)content.append(node('p','Membership list may be incomplete. '+(data.application_coverage?.error||'Coverage was not reported.'),'energy-warning'));
   const search=node('input'),queues=[];
   search.type='search';search.value=query;search.placeholder='Find player by name or ID';search.setAttribute('aria-label','Find pending membership');
   if(query||data.requests.length+data.invites.length>1)content.append(search);
   for(const [key,title] of [['requests','Applications'],['invites','Invitations']]){
    const heading=node('h3'),empty=node('p'),rows=[];content.append(heading,empty);
    for(const row of data[key]){
     const item=node('div',null,'member-row'),identity=node('div'),actions=node('div',null,'actions');
     const player=node(/^1-\d{1,9}$/.test(row.player_id)?'a':'strong',row.name||row.player_id);
     if(player.tagName==='A'){player.href='#lab/lookup/object/'+row.player_id;player.onclick=()=>body.closest('dialog')?.close();}
     identity.append(player,node('small',row.player_id+' · Draw '+window.ConsolePower(row.draw_mw)));
     if(key==='requests')actions.append(button('Review admission',()=>review('approve',row.player_id,row.substation_id)),button('Review denial',()=>review('deny',row.player_id)));
     else actions.append(button('Review withdrawal',()=>review('invite_revoke',row.player_id)));
     item.append(identity,actions);content.append(item);rows.push({row,item});
    }
    queues.push({heading,title,empty,rows});
   }
   function filter(){
    query=search.value;const term=query.trim().toLowerCase();
    for(const {heading,title,empty,rows} of queues){
     let count=0;
     for(const {row,item} of rows){
      const match=/^1-\d+$/.test(term)?row.player_id===term:[row.name,row.player_id].join(' ').toLowerCase().includes(term);
      item.hidden=!match;if(match)count++;
     }
     heading.textContent=title+' · '+(term?count+' of ':'')+rows.length;
     empty.hidden=count>0;
     empty.textContent=term?'No matching '+title.toLowerCase()+'.':complete?'No pending '+title.toLowerCase()+'.':'No entries returned.';
    }
   }
   search.oninput=filter;filter();
   if(restoreFocus===true)(search.isConnected?search:summary).focus();
   window.ConsoleMembershipHistory({host:content,node,data,guild:guild.guild_id});
  }catch(error){if(current()&&token===serial)status.textContent='Membership unavailable. '+(error.message||error);}}
  load();
 });
})();
