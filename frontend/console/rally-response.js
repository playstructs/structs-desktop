(function(){
 'use strict';
 window.ConsoleRallyResponse=({guild,rally,services,node,button,inspect,facts})=>inspect('Respond to rally',async(body,current)=>{
  body.append(node('p','Reading rally…'));
  try{const data=await services.guildCommand(guild.guild_id);if(!current())return;if(data?.guild!==guild.guild_id||data.me?.player!==guild.me?.player_id)throw Error('Guild or account changed.');const fresh=data.rallies?.find(row=>row.event_id===rally.event_id&&(!rally.room_id||row.room_id===rally.room_id));if(!fresh)throw Error('Rally is no longer available.');body.replaceChildren();if(fresh.closed){body.append(node('p','This rally is closed.'));return;}
   const frame=fresh.rally||{},operator=data.me.player,choices=node('section'),reviewHost=node('section'),status=node('p');status.setAttribute('role','status');
   facts(choices,[['Defend planet',frame.raid?.planet],['Member',frame.raid?.member],['Requested help',(frame.asks||[]).map(key=>({raid:'Raid attacker’s home',contribute:'Contribute work',watch:'Watch raid'})[key]||key).join(', ')],['Claim',fresh.claim?.name||fresh.claim?.player||'Unclaimed']]);if(frame.note)choices.append(node('blockquote',frame.note));choices.append(node('h3','Your response'));const answers=node('div',null,'actions');
   for(const [answer,label] of [[':contributing:','Contributing'],[':cant:','Can’t help']]){const on=!(Array.isArray(fresh.my_answers)?fresh.my_answers.includes(answer):fresh.mine===answer);answers.append(button(on?label:'Remove “'+label+'” response',()=>review({action:'answer',answer,on},on?'Mark “'+label+'”':'Remove “'+label+'” response',on?'Adds your response to the rally in Comms. Other reactions remain.':'Removes this response from the rally in Comms.')));}choices.append(answers);
   if(frame.asks?.includes('watch')&&/^2-\d{1,9}$/.test(frame.raid?.planet)){
     window.ConsoleMapAction({host:answers,id:frame.raid.planet,label:'Watch raid on '+frame.raid.planet,node,button,services});
   }
   function raidReview(target){
     if(!/^2-\d{1,9}$/.test(frame.home))return;
     target.append(button('Review raid on '+frame.home,()=>window.ConsoleRaidReview({
       planet:frame.home,expectedOperator:operator,services,node,button,inspect
     })));
   }
   if(frame.asks?.includes('raid')&&frame.home){
     choices.append(node('h3','Attacker’s home · '+frame.home));
     if(fresh.claim?.player===operator){
       const controls=node('div',null,'actions');
       raidReview(controls);
       controls.append(button('Release my claim',()=>review({action:'claim',release:true},'Release my claim','Removes your coordination claim so another member can take it.')));
       choices.append(controls);
     }else if(fresh.claim)choices.append(node('p','Claim held by '+(fresh.claim.name||fresh.claim.player)+'.'));
     else choices.append(button('Claim target',()=>review({action:'claim',release:false},'Claim target','Records your claim in Comms. Members following the rally may begin contributing work. Launch your fleet separately.')));
   }
   body.append(choices,reviewHost,status);
   function review(action,label,description){const plan={...action,guildId:guild.guild_id,operator,eventId:fresh.event_id,frame,roomId:fresh.room_id};choices.hidden=true;reviewHost.replaceChildren(node('h3',label),node('p',description));facts(reviewHost,[['Acting player',operator],['Guild',guild.name||guild.guild_id],['Defend planet',frame.raid?.planet],...(action.action==='claim'?[['Claim target',frame.home]]:[])]);const controls=node('div',null,'actions'),back=button('Back',()=>{reviewHost.replaceChildren();choices.hidden=false;status.textContent='';}),submit=button(label,async()=>{if(submit.disabled)return;submit.disabled=true;back.disabled=true;status.textContent='Updating rally…';try{const result=await services.updateRally(plan,current);if(!current())return;if(result?.ok!==true||(action.action==='answer'&&(result.event_id!==plan.eventId||result.guild!==plan.guildId))||(action.action==='claim'&&(action.release?result.released!==true:result.claim?.player!==operator)))throw Error('Rally acknowledgement unavailable.');status.textContent=action.action==='claim'?(action.release?'Claim released.':'Target claimed · '+frame.home):'Response updated.';
     controls.replaceChildren();
     if(action.action==='claim'&&!action.release)raidReview(controls);}catch(error){if(current())status.textContent=(error.beforeSubmission?'Not sent. Reopen the rally. ':'Outcome uncertain. Check Comms before trying again. ')+String(error.message||error);}if(current()){const link=node('a',fresh.room_id?'Open rally message':'Open guild Comms');link.href=window.ConsoleCommsLink(guild.guild_id,fresh.room_id,fresh.event_id);link.onclick=()=>body.closest('dialog')?.close();reviewHost.append(link);}},'primary');controls.append(back,submit);reviewHost.append(controls);}
  }catch(error){if(current())body.replaceChildren(node('p',String(error.message||error)));}
 });
})();
