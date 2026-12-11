(function(){
 'use strict';
 window.ConsoleGuildPlan=({guild,plan,services,node,button,inspect,facts,onDecision})=>inspect('Review plan '+plan.version,async(body,current)=>{
  const status=node('p','Reading changes for your account…');
  status.setAttribute('role','status');body.append(status);
  try{
   const preview=await services.guildPlanPreview(plan.version);
   if(!current())return;
   if(preview?.plan?.version!==plan.version||preview.plan.event_id!==plan.event_id||!Array.isArray(preview.adopt?.lines))throw Error('Published plan changed. Refresh Defence.');
   const expectation=preview.review;
   if(expectation&&(expectation.guild!==guild.guild_id||expectation.player!==guild.me?.player_id||expectation.event_id!==plan.event_id))throw Error('The responding account changed. Reopen the plan.');
   status.textContent='';
   const offline=expectation&&expectation.user_id==null;
   const response={guildId:guild.guild_id,operator:guild.me?.player_id,version:plan.version,preview};
   facts(body,[['Guild',guild.name?guild.name+' · '+guild.guild_id:guild.guild_id],['Respond as',expectation?.user_id||guild.me?.player_id],['Published by',preview.by_name||preview.plan.by||'Unknown publisher']]);
   const form=node('form'),list=node('div'),review=button('Review selected changes',()=>{});
   const lines=preview.adopt.lines,choices=new Map();
   for(const line of lines){
    const row=node('label',null,'plan-choice'),input=node('input'),words=node('span');
    input.type='checkbox';input.disabled=line.applies?.state!=='change';input.checked=!input.disabled;
    choices.set(line.index,input);
    input.onchange=()=>{review.disabled=!lines.some(l=>choices.get(l.index).checked);};
    words.append(node('strong',line.words),node('small',line.applies?.words||(line.applies?.state==='not_yours'?'Does not apply to your current Orders.':'No change described.')));
    row.append(input,words);list.append(row);
   }
   review.type='submit';review.disabled=!lines.some(l=>choices.get(l.index).checked);
   if(offline)body.append(node('p','Guild Comms is unavailable for this player. Your response can be recorded on this device.','muted'));
   if(expectation?.answer)form.prepend(node('p','Your recorded response · '+(expectation.answer==='adopted'?'Adopted':'Declined'),'muted'));
   const choicesBar=node('div',null,'actions');choicesBar.append(review);
   const decline=button('Review decline',()=>{
    if(form.hidden)return;
    form.hidden=true;
    const summary=node('section'),actions=node('div',null,'actions');
    const back=button('Back to settings',()=>{summary.remove();form.hidden=false;decline.focus();});
    const send=button(offline?'Record decline locally':'Decline plan',async()=>{
     if(send.disabled||!current())return;
     send.disabled=true;back.disabled=true;status.textContent='Recording response…';
     try{
      const result=await services.guildPlanDecline(response,current);
      if(!current())return;
      const room=expectation?.user_id&&expectation.room_id&&window.ConsoleCommsLink;
      const comms=node('a',room?'Open guild room':'Open guild Comms');
      comms.href=room?window.ConsoleCommsLink(guild.guild_id,expectation.room_id):'#comms/'+encodeURIComponent(guild.guild_id);
      onDecision?.('declined');
      status.textContent='Plan '+plan.version+' declined.';
      form.remove();
      summary.replaceChildren(node('p',result.response_confirmed===true?'Decline confirmed in guild Comms.':'Comms delivery is unconfirmed.'),comms);
      comms.focus();
     }catch(error){
      if(!current())return;
      status.textContent=(error.beforeSubmission?'Decline was not submitted. ':'Decline outcome needs checking. ')+String(error.message||error);
      actions.replaceChildren(button('Read current plan',()=>window.ConsoleGuildPlan({guild,plan,services,node,button,inspect,facts,onDecision})));
     }
    });
    summary.append(node('h3','Decline plan '+plan.version+'?'),node('p',offline?'Keep your current Order settings and record your decision on this device.':'Keep your current Order settings and tell the guild you decline this plan.'),actions);
    actions.append(back,send);body.append(summary);back.focus();
   });
   decline.type='button';choicesBar.append(decline);form.append(list,choicesBar);body.append(form);
   form.onsubmit=e=>{
    e.preventDefault();
    const selected=lines.filter(line=>choices.get(line.index).checked&&!choices.get(line.index).disabled);
    if(!selected.length||form.hidden)return;
    form.hidden=true;
    const summary=node('section'),changes=node('ul'),actions=node('div',null,'actions');
    for(const line of selected)changes.append(node('li',line.applies.words||line.words));
    summary.append(node('h3',selected.length===1?'1 setting selected':selected.length+' settings selected'),changes,node('p',offline?'Apply these settings to your Orders and record your decision on this device.':'Adopt these settings for your Orders and send your response to the guild.'));
    const edit=button('Edit selection',()=>{summary.remove();form.hidden=false;review.focus();});
    const apply=button('Adopt selected settings',async()=>{
     if(apply.disabled)return;
     apply.disabled=true;edit.disabled=true;status.textContent='Applying selected settings…';
     try{
      const result=await services.guildPlanAdopt({...response,lines:selected.map(line=>line.index)},current);
      if(!current())return;
      onDecision?.('adopted');
      const revision=result.doctrine_version?.v??result.doctrine_version;
      status.textContent=result.changed+(result.changed===1?' setting changed':' settings changed')+(Number.isSafeInteger(revision)?' · Doctrine revision '+revision:'');
      const done=node('ul');
      for(const text of result.lines||[])done.append(node('li',text));
      form.remove();
      summary.replaceChildren(node('h3','Plan '+plan.version+' adoption'),done,node('p',result.response_confirmed===true?'Adoption confirmed in guild Comms.':'Comms delivery is unconfirmed.','muted'),actions);
     }catch(error){
      if(!current())return;
      status.textContent='Check your current settings before trying again. '+(error.message||error);
     }
     const orders=new Map();
     for(const item of selected){
      const line=item.line;
      if(line?.kind==='guild_standing'){
       if(line.standing!=='rival')orders.set('raid','Raid');
       orders.set('patrol','Patrol');
      }else if(['player_rival','raid_floor'].includes(line?.kind))orders.set('raid','Raid');
      else if(line?.kind==='cluster_cap')orders.set('cluster_work','Cluster work');
     }
     actions.replaceChildren();
     for(const [id,label] of orders.size?orders:[['','Orders']]){
      const link=node('a',id?'Inspect '+label+' Order':'Inspect Orders');
      link.href='#armada/orders'+(id?'/'+id:'');actions.append(link);
     }
    });
    actions.append(edit,apply);summary.append(actions);body.append(summary);edit.focus();
   };
  }catch(error){if(current())status.textContent=error.message||String(error);}
 });
})();
