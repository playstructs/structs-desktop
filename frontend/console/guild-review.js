(function(){
 'use strict';
 window.ConsoleMembershipHistory=({host,node,data,player,guild})=>{
  if(data.history_error||!Array.isArray(data.history)){
   host.append(node('p','Membership history unavailable.'+(data.history_error?' '+data.history_error:''),'muted'));
   return;
  }
  const rows=data.history.filter(row=>row&&(guild?row.guild_id===guild:row.player_id===player));
  const details=node('details'),summary=node('summary','Recent membership decisions · '+rows.length);
  details.append(summary);host.append(details);
  if(!rows.length){details.append(node('p','No recent decisions returned.'));return;}
  const list=node('ol',null,'activity');
  for(const row of rows){
   const id=guild?row.player_id:row.guild_id;
   const kind=row.join_type==='invite'?'Invitation':row.join_type==='request'?'Application':'Membership';
   const entry=node('li'),identity=node('strong',id||'Unknown');
   if((guild?/^1-\d{1,9}$/:/^0-\d{1,9}$/).test(id||'')){
    const link=node('a',id);link.href=(guild?'#lab/lookup/object/':'#guild/')+id;
    link.onclick=()=>host.closest('dialog')?.close();identity.replaceChildren(link);
   }
   entry.append(identity,node('p',kind+' · '+(row.status||'Outcome unavailable')));
   const date=typeof row.updated_at==='string'?new Date(row.updated_at):null;
   if(date&&Number.isFinite(date.getTime())){
    const time=node('time',date.toLocaleString());time.dateTime=date.toISOString();entry.append(time);
   }
   list.append(entry);
  }
  details.append(list);
 };
 window.ConsoleGuildReview=async({body,current,guild,services,node,button,facts,action,args,back,before,returnLabel})=>{
  const settings={pfp:'picture reference change',primary_reactor:'primary reactor change',owner:'ownership transfer',rank_permission:'rank permission change',rank_permission_revoke:'rank permission removal',convert_in_fee:'token conversion in fee change',convert_out_fee:'token conversion out fee change',entry_rank:'entry rank change',entry_substation:'entry station change',join_minimum:'minimum infusion change',bypass_request:'request waiver change',bypass_invite:'invitation waiver change',name:'guild name change',endpoint:'endpoint change',rank_sale:'rank sale change'};const ownActions=['request','request_revoke','accept_invite','decline_invite','join'];const labels={...settings,request:'membership request',request_revoke:'request withdrawal',accept_invite:'invitation acceptance',decline_invite:'invitation decline',join:'guild membership',approve:'admission',deny:'denial',invite:'invitation',invite_revoke:'withdrawal',set_rank:'rank change',kick:'member removal',grant_admin:'administrator grant',revoke_admin:'administrator removal'};
  body.replaceChildren();const status=node('p','Reading action preview…');status.setAttribute('role','status');body.append(status);
  try{const captured=JSON.parse(JSON.stringify(args)),preview=await services.guildPreview(guild.guild_id,action,captured);if(!current())return;if(!labels[action]||preview?.guild_id!==guild.guild_id||preview.action!==action||(ownActions.includes(action)?preview.payload?.playerId!==guild.me?.player_id||preview.payload?.guildId!==guild.guild_id:settings[action]?preview.payload?.guildId!==guild.guild_id||(action==='owner'?preview.target!==captured.player||preview.payload?.owner!==captured.player:preview.target!=null):preview.target!==captured.player))throw Error('Preview does not match this action.');if(action==='pfp'&&preview.payload?.pfp!==captured.pfp)throw Error('Preview does not match the picture reference.');if(action==='primary_reactor'&&preview.payload?.reactorId!==captured.reactor)throw Error('Preview does not match the selected reactor.');if(['rank_permission','rank_permission_revoke'].includes(action)&&preview.payload?.objectId!==captured.object)throw Error('Preview does not match the selected object.');status.textContent='';body.append(node('h3',preview.summary||labels[action]));facts(body,[['Guild',guild.guild_id],[settings[action]?'Operator':'Player',ownActions.includes(action)||settings[action]?guild.me?.player_id:captured.player],['Change',labels[action]]]);
   if(['convert_in_fee','convert_out_fee'].includes(action))facts(body,[['New fee',(window.ConsoleGuildFeePercent(captured.fee)??'Unavailable')+'%']]);
   if(settings[action]){const proposed=node('details');proposed.append(node('summary','Submitted values'),node('pre',JSON.stringify(captured,null,2)));body.append(proposed);}
   if(action==='owner'){facts(body,[['Current owner',guild.owner],['New owner',captured.player]]);body.append(node('p','The new owner controls this guild, its vault and everything it owns. You retain only the permissions they grant back.','energy-warning'));}
   if(action==='pfp')facts(body,[['Current picture reference',guild.pfp==null?'Unavailable':guild.pfp||'None recorded'],['New picture reference',captured.pfp]]);
   if(action==='primary_reactor')facts(body,[['Current reactor',guild.primary_reactor_id],['New reactor',captured.reactor]]);
   if(action==='set_rank')facts(body,[['Recorded rank',before?.rank??'Unknown'],['New rank',captured.rank]]);
   if(action==='kick')body.append(node('p','This removes the player’s guild membership. It does not ban them from Matrix rooms.'));
   if(action==='grant_admin'||action==='revoke_admin')body.append(node('p','This changes the player’s direct administrator permission on the guild. Rank-based permissions and Comms roles are separate.'));
   if(preview.impact?.substation)facts(body,[['Destination',preview.impact.substation],['Connections now',preview.impact.connections],['Member share now',window.ConsolePower(preview.impact.share_now_mw)],['Member share after admission',window.ConsolePower(preview.impact.share_after_mw)]]);
   if(ownActions.includes(action)&&preview.impact)facts(body,[['Destination',preview.impact.substation_after],['Your power share now',window.ConsolePower(preview.impact.share_now_mw)],['Your power share after',window.ConsolePower(preview.impact.share_after_mw)]]);
   const station=preview.impact?.substation||preview.impact?.substation_after;
   if(/^4-\d{1,9}$/.test(station)){
    const details=node('details'),reading=node('section'),summary=node('summary','Inspect substation '+station);
    const lookup=node('a','Open substation in Lab');lookup.href='#lab/lookup/object/'+station;
    lookup.onclick=()=>body.closest('dialog')?.close();details.append(summary,reading,lookup);body.append(details);
    let loaded=false;
    details.ontoggle=async()=>{
     if(!details.open||loaded||!current())return;
     loaded=true;reading.replaceChildren(node('p','Reading substation…'));
     try{
      const result=await services.objectSummaries([station]);
      if(!current()||!body.contains(details))return;
      const record=result?.refs?.find(ref=>ref.id===station&&!ref.error);
      if(!record)throw Error('No current record returned.');
      reading.replaceChildren(node('strong',record.title||station));
      if(record.subtitle)reading.append(node('p',record.subtitle));
      if(Array.isArray(record.rows))facts(reading,record.rows.filter(row=>row?.label).map(row=>[row.label,row.value]));
     }catch(error){
      if(!current()||!body.contains(details))return;
      loaded=false;reading.replaceChildren(node('p','Substation reading unavailable. '+String(error.message||error)+' Close and reopen to retry.'));
     }
    };
   }
   for(const text of [...(preview.problems||[]),...(preview.warnings||[])])body.append(node('p',text,'energy-warning'));
   function returnToList(){
    if(!returnLabel)return;
    const open=button(returnLabel,()=>{if(current()){open.disabled=true;back();}});
    controls.replaceChildren(open);open.focus();
   }
   const controls=node('div',null,'actions'),cancel=button('Back',back),apply=button('Confirm '+labels[action],async()=>{if(apply.disabled||!current())return;apply.disabled=true;cancel.disabled=true;status.textContent='Submitting guild change…';try{const result=await services.guildApply({guildId:guild.guild_id,operator:guild.me?.player_id,action,args:captured,preview,before},current);if(current()){
      status.textContent='Submitted. '+(result.tx&&result.tx!=='(pending)'?'Transaction '+result.tx:'Transaction confirmation pending.')+(returnLabel?'':' Refresh Guild to read the outcome.');
      returnToList();
     }}catch(error){
     if(!current())return;
     if(error.beforeSubmission){
      status.textContent='Not submitted. '+(error.message||error);
      cancel.disabled=false;controls.replaceChildren(cancel);
      if(error.previewChanged){
       const refresh=button('Read updated preview',()=>{
        if(current())window.ConsoleGuildReview({body,current,guild,services,node,button,facts,action,args:captured,back,before,returnLabel});
       });
       controls.append(refresh);refresh.focus();
      }
     }else{
      status.textContent='Outcome needs checking. '+(error.message||error)+' Refresh Guild before another submission.';
      returnToList();
     }
    }});apply.disabled=preview.ok!==true;controls.append(cancel,apply);body.append(controls);
  }catch(error){if(current()){status.textContent=error.message||String(error);body.append(button('Back',back));}}
 };
})();
