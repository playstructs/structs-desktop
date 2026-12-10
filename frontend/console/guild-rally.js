(function(){
 'use strict';
 window.ConsoleGuildRally=({guild,data,target,draft,services,node,button,inspect,facts})=>inspect('Create defence rally',async(body,current)=>{
  body.append(node('p','Reading members under attack…'));
  try{
   if(!data){
     data=await services.guildCommand(guild.guild_id);
     if(!current())return;
     if(data?.guild!==guild.guild_id||!guild.me?.player_id||data.me?.player!==guild.me.player_id||!data.me?.rights?.rally)
       throw Error('Rally permission is unavailable for this account in this guild.');
   }
   const roster=await services.guildMembers(guild.guild_id);if(!current())return;if(roster?.guild_id!==guild.guild_id||!Array.isArray(roster.members))throw Error('Guild roster could not be verified.');const members=roster.members.filter(m=>m.under_attack&&/^2-\d+$/.test(m.planet_id));body.replaceChildren();
   if(target){
     const observed=members.find(m=>m.player_id===target.player_id&&m.planet_id===target.planet_id);
     if(!observed){body.append(node('p','This member’s raid is no longer observed on that planet. Refresh the guild roster.'));return;}
     const existing=data.rallies?.find(r=>!r.closed&&r.rally?.raid?.planet===target.planet_id&&r.rally?.raid?.member===target.player_id&&r.rally?.raid?.attacker===observed.under_attack.by);
     if(existing&&window.ConsoleRallyResponse){
       body.append(node('p','An open rally already covers this raid.'),button('Open rally',()=>window.ConsoleRallyResponse({guild,rally:existing,services,node,button,inspect,facts})));
       return;
     }
   }
   if(!members.length){body.append(node('p','No members with an observed raid and known planet were returned. Refresh Guild to read current observations.'));return;}
   const form=node('form',null,'rental-form'),select=node('select'),memberLabel=node('label','Member to defend'),context=node('section'),requests=node('fieldset'),note=node('textarea'),noteLabel=node('label','Coordination note'),direct=node('input'),directLabel=node('label',null,'check-label'),status=node('p'),reviewHost=node('section');status.setAttribute('role','status');
   for(const member of members){const option=node('option',(member.name||member.player_id)+' · '+member.planet_id);option.value=member.player_id;select.append(option);}if(target)select.value=target.player_id;memberLabel.append(select);requests.append(node('legend','Ask guild members to'));const asks={};for(const [key,label] of [['raid','Raid the attacker’s home'],['contribute','Contribute work'],['watch','Watch the raid']]){const input=node('input');input.type='checkbox';input.checked=key==='watch';const wrap=node('label',label);wrap.prepend(input);requests.append(wrap);asks[key]=input;}
   note.maxLength=280;note.rows=3;noteLabel.append(note);direct.type='checkbox';directLabel.append(direct,document.createTextNode('Also send directly to the member'));const review=button('Review rally',()=>{});review.type='submit';form.append(memberLabel,context,requests,noteLabel,directLabel,review);body.append(form,status,reviewHost);
   function selected(){return members.find(m=>m.player_id===select.value);}
   function describe(){const member=selected(),raid=member.under_attack||{};context.replaceChildren();facts(context,[['Planet',member.planet_id],['Attacker',raid.by],['Attacker’s home',raid.home]]);asks.raid.disabled=!raid.home;if(asks.raid.disabled)asks.raid.checked=false;}
   if(draft&&target){
     note.value=draft.note;direct.checked=draft.direct;
     for(const [key,input] of Object.entries(asks))input.checked=draft.asks.includes(key);
   }
   select.onchange=describe;describe();
   form.onsubmit=event=>{event.preventDefault();const member=selected(),raid=member.under_attack||{},plan={guildId:guild.guild_id,operator:data.me.player,member:member.player_id,planet:member.planet_id,attacker:raid.by,fleet:raid.fleet,home:raid.home,observedRaid:raid,asks:Object.keys(asks).filter(key=>asks[key].checked&&!asks[key].disabled),note:note.value.trim(),direct:direct.checked};if(!plan.asks.length){status.textContent='Choose at least one request for the guild.';return;}form.hidden=true;status.textContent='';reviewHost.replaceChildren(node('h3','Review rally'));
    facts(reviewHost,[['Post as',plan.operator],['Guild',guild.name||guild.guild_id],['Member',member.name||member.player_id],['Defend planet',plan.planet],['Attacker',plan.attacker||'Unknown'],['Raiding fleet',plan.fleet||'Unknown'],...(plan.asks.includes('raid')?[['Attacker’s home',plan.home]]:[]),['Request',plan.asks.map(key=>({raid:'Raid the attacker’s home',contribute:'Contribute work',watch:'Watch the raid'})[key]).join(', ')],['Recipients','Guild room'+(plan.direct?' and a direct message to '+(member.name||member.player_id):'')]]);if(plan.note)reviewHost.append(node('blockquote',plan.note));reviewHost.append(node('p','This posts a coordination request. It does not launch a fleet or assign a Behaviour.'));
    const actions=node('div',null,'actions'),back=button('Edit rally',()=>{reviewHost.replaceChildren();form.hidden=false;status.textContent='';}),post=button('Post rally',async()=>{if(post.disabled)return;post.disabled=true;back.disabled=true;status.textContent='Posting rally…';try{const result=await services.postRally(plan,current);if(!current())return;if(result?.guild_id!==plan.guildId||!Array.isArray(result.posted)||result.posted.length!==(plan.direct?2:1)||result.posted.some(p=>!p.event_id||!p.room_id))throw Error('Posting acknowledgement incomplete.');status.textContent='Rally posted.';actions.replaceChildren();const list=node('ul');for(const [index,receipt] of result.posted.entries()){
      const item=node('li'),link=node('a',index===0?'Open guild rally':'Open direct message to '+(member.name||member.player_id));
      link.href=window.ConsoleCommsLink(plan.guildId,receipt.room_id,receipt.event_id);
      link.onclick=()=>body.closest('dialog')?.close();item.append(link);list.append(item);
    }reviewHost.append(list);return;}catch(error){if(current()){status.textContent=(error.beforeSubmission?'Not posted. ':'Posting may be partial. Check Comms before trying again. ')+String(error.message||error);if(error.beforeSubmission){
       actions.replaceChildren(button('Refresh rally review',()=>window.ConsoleGuildRally({
         guild,target:member,draft:plan,services,node,button,inspect,facts
       })));
     }}}if(current()){const link=node('a','Open Comms');link.href='#comms/'+encodeURIComponent(plan.guildId);link.onclick=()=>body.closest('dialog')?.close();reviewHost.append(link);}},'primary');actions.append(back,post);reviewHost.append(actions);
   };
  }catch(error){if(current())body.replaceChildren(node('p',String(error.message||error)));}
 });
})();
