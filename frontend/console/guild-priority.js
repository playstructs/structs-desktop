(function(){
 'use strict';
 window.ConsoleGuildPriority=({guild,services,node,button,inspect,facts,onPublished})=>inspect('Guild work priorities',(body,current)=>{
  const taskName=t=>t==='mine'?'Extraction':'Refining';
  async function load(){body.replaceChildren(node('p','Reading work priorities and members…'));try{const [data,roster]=await Promise.all([services.guildCommand(guild.guild_id),services.guildMembers(guild.guild_id)]);if(!current())return;if(data?.guild!==guild.guild_id||data.me?.player!==guild.me.player_id||!data.me?.rights?.direct||roster?.guild_id!==guild.guild_id||!Array.isArray(roster.members))throw Error('Work priorities are unavailable for this account.');edit(data,roster.members);}catch(error){if(current())body.replaceChildren(node('p',String(error.message||error)),button('Retry',load));}}
  function describe(item,members){
    const member=members.find(m=>m.player_id===item.player);
    return taskName(item.task)+' · '+(member?.name||item.player);
  }
  function itemDetail(item){
    const expiry=item.until_ms?(item.until_ms<=Date.now()?'Expired · ':'Until ')+new Date(item.until_ms).toLocaleString():'No expiry';
    return [item.player,item.object?'Struct '+item.object:'',expiry,item.from_epoch!=null?'From round '+item.from_epoch:''].filter(Boolean).join(' · ');
  }
  function edit(data,members){
    body.replaceChildren(node('p','Set which guild work the Cluster takes first. Each worker’s own work still comes first.'));
    const rows=data.priority?.items||[];
    body.append(node('h3','Current priority order'));
    if(!rows.length)body.append(node('p','No guild priorities returned.'));
    if(rows.length>1)body.append(button('Reorder priorities',()=>order(data,members,rows.map((_,i)=>i))));
    rows.forEach((item,index)=>{
      const row=node('div',null,'priority-row');
      row.append(node('strong',(index+1)+'. '+describe(item,members)),node('small',itemDetail(item)),
        button('Remove priority',()=>review(data,members,{action:'remove',index,item})));
      body.append(row);
    });
   body.append(node('h3','Prioritize work'));const form=node('form',null,'auto-infusion-form'),search=node('input'),member=node('select'),task=node('select'),duration=node('select');search.type='search';search.placeholder='Find member';search.setAttribute('aria-label','Find member for priority');member.setAttribute('aria-label','Member');task.setAttribute('aria-label','Work type');duration.setAttribute('aria-label','Priority duration');function choices(){const held=member.value;member.replaceChildren();for(const m of members.filter(m=>[m.name,m.player_id].join(' ').toLowerCase().includes(search.value.toLowerCase()))){const o=node('option',(m.name||m.player_id)+' · '+m.player_id);o.value=m.player_id;member.append(o);}if([...member.options].some(o=>o.value===held))member.value=held;}search.oninput=choices;choices();for(const [value,label] of [['mine','Extraction'],['refine','Refining']]){const o=node('option',label);o.value=value;task.append(o);}for(const [value,label] of [['120','2 hours'],['30','30 minutes'],['1440','24 hours'],['0','Until removed']]){const o=node('option',label);o.value=value;duration.append(o);}const submit=button('Review priority',()=>{});submit.type='submit';form.append(search);for(const [text,input] of [['Member',member],['Work type',task],['Priority duration',duration]]){const label=node('label',text);label.append(input);form.append(label);}form.append(submit);form.onsubmit=e=>{e.preventDefault();if(!member.value)return;review(data,members,{action:'promote',item:{player:member.value,task:task.value},until:duration.value==='0'?null:Date.now()+Number(duration.value)*60000});};body.append(form);}
  function order(data,members,positions,reviewing=false){
    const items=data.priority.items,heading=node('h3',reviewing?'Review priority order':'Reorder priorities');
    const list=node('ol',null,'priority-sequence'),status=node('p');
    const roster=new Map(members.map(member=>[member.player_id,member]));
    status.setAttribute('role','status');
    body.replaceChildren(heading,list);
    const back=button(reviewing?'Back to ordering':'Cancel',()=>reviewing?order(data,members,positions):edit(data,members));
    const next=button(reviewing?'Publish order':'Review order',async()=>{
      if(!reviewing){order(data,members,positions,true);return;}
      await publish(data,{action:'reorder',positions:[...positions]},status,back,next);
    },'primary');
    function draw(focusIndex,direction){
      list.replaceChildren();
      positions.forEach((original,rank)=>{
        const item=items[original],member=roster.get(item.player),name=taskName(item.task)+' · '+(member?.name||item.player);
        const row=node('li'),identity=node('div',null,'priority-identity'),info=node('div');
        info.append(node('strong',name),node('small',itemDetail(item)));
        if(member?.pfp&&window.ConsolePortrait)identity.append(window.ConsolePortrait(node,member.pfp));
        identity.append(info);row.append(identity);list.append(row);
        if(reviewing){
          if(original!==rank)info.append(node('span','Was #'+(original+1),'muted priority-before'));
        }else{
          const controls=node('div',null,'actions');
          for(const [label,delta] of [['Up',-1],['Down',1]]){
            const target=rank+delta;
            const move=button(label,()=>{
              [positions[rank],positions[target]]=[positions[target],positions[rank]];
              draw(original,delta);
              status.textContent=name+' moved to position '+(target+1)+' of '+positions.length+'.';
            });
            move.disabled=target<0||target>=positions.length;
            move.setAttribute('aria-label','Move '+name+' '+label.toLowerCase());
            controls.append(move);
          }
          row.append(controls);
          if(original===focusIndex){
            const preferred=controls.children[direction===-1?0:1];
            (preferred.disabled?controls.querySelector('button:enabled'):preferred)?.focus();
          }
        }
      });
      next.disabled=positions.every((original,rank)=>original===rank);
    }
    const actions=node('div',null,'actions');actions.append(back,next);
    draw();body.append(actions,status);
    heading.tabIndex=-1;heading.focus();
  }
  async function publish(data,change,status,back,apply){
    if(apply.disabled||!current())return;
    apply.disabled=true;back.disabled=true;status.textContent='Publishing priority update…';
    try{
      await services.guildPriorityUpdate({guildId:guild.guild_id,operator:guild.me.player_id,before:data.priority||null,...change});
      if(!current())return;
      status.textContent='Guild priority updated.';
      onPublished?.();
    }catch(error){
      if(!current())return;
      status.textContent=(error.beforeSubmission?'Not published. ':'Check Guild coordination before retrying. ')+String(error.message||error);
    }
    body.append(button('Read updated priorities',load));
  }
  function review(data,members,change){
    const removing=change.action==='remove';
    body.replaceChildren(node('h3',removing?'Remove priority':'Put work first'));
    facts(body,[['Guild',guild.name||guild.guild_id],['Member',change.item.player],['Work',taskName(change.item.task)],
      ['Scope',change.item.object||'Member’s own work'],...(removing?[]:[['Expires',change.until?new Date(change.until).toLocaleString():'Until removed']])]);
    body.append(node('p',removing?'Removing the priority leaves the underlying work running.':'The Cluster applies this priority from its next round.'));
    const status=node('p');status.setAttribute('role','status');
    const back=button('Back',()=>edit(data,members)),apply=button(removing?'Remove priority':'Publish priority',()=>publish(data,change,status,back,apply),'primary');
    body.append(back,apply,status);
  }
  load();
 });
})();
