(function(){
 'use strict';
 window.ConsoleMembers=({node,button,services,host,network,room,current})=>{
  host.append(node('h3','Room members'));const tools=node('div',null,'actions'),search=node('input'),mode=node('select'),status=node('p'),list=node('div'),review=node('section',null,'member-review');search.type='search';search.placeholder='Name, guild tag, player or Matrix ID';search.setAttribute('aria-label','Find member');[['join','Members'],['ban','Banned members']].forEach(([id,label])=>{const o=node('option',label);o.value=id;mode.append(o);});mode.setAttribute('aria-label','Membership list');status.setAttribute('role','status');tools.append(search,mode,button('Refresh members',load),button('Invite member',()=>manage(null,'invite')));let serial=0,rows=null,page=0;
  const size=25,pager=node('nav',null,'pagination');
  pager.setAttribute('aria-label','Member list pages');
  function move(delta,control){
    page+=delta;draw();
    if(control.disabled)(delta>0?previous:next).focus();
  }
  const previous=button('Previous',()=>move(-1,previous)),next=button('Next',()=>move(1,next));
  pager.append(previous,next);pager.hidden=true;
  host.append(tools,status,pager,review,list);
  function banRecord(member,open=false){
    const record=node('details',null,'room-ban-record');
    record.open=open;
    record.append(node('summary','Ban record'),node('p',member.banned_by?'Banned by '+member.banned_by:'Moderator unavailable.'),
      node('blockquote',member.reason?.trim()||'No ban reason recorded.'));
    return record;
  }
  function draw(){
    list.replaceChildren();
    if(!rows)return;
    const q=search.value.trim().toLowerCase();
    const matches=rows.filter(m=>[m.name,m.user_id,m.player_id,m.tag&&'['+m.tag+']'].some(value=>value?.toLowerCase().includes(q)));
    page=Math.min(page,Math.max(0,Math.ceil(matches.length/size)-1));
    const start=page*size,end=Math.min(start+size,matches.length);
    pager.hidden=matches.length<=size;
    previous.disabled=page===0;next.disabled=end===matches.length;
    const noun=mode.value==='ban'?'banned member':'member';
    status.textContent=matches.length?(start+1)+'–'+end+' of '+matches.length+' '+noun+(matches.length===1?'':'s')+(q?' matching':'')+'.':'';
    for(const m of matches.slice(start,end)){
      const row=node('div',null,'member-row'),who=node('div',null,'room-member-identity'),text=node('div');
      const player=/^1-\d{1,9}$/.test(m.player_id);
      if(player&&m.pfp_attrs&&window.ConsolePortrait)who.append(window.ConsolePortrait(node,m.pfp_attrs));
      if(m.tag)text.append(node('span','['+m.tag+'] ','room-member-tag'));
      text.append(node('strong',m.name||m.user_id));
      if(m.name&&m.name!==m.user_id)text.append(node('small',m.user_id));
      if(player){
        const profile=node('a',m.player_id);profile.href='#lab/lookup/object/'+m.player_id;
        profile.setAttribute('aria-label','Inspect player '+m.player_id);text.append(profile);
      }
      if(mode.value==='ban')text.append(banRecord(m));
      who.append(text);
      const actions=node('div',null,'room-member-actions');
      if(mode.value==='join'&&m.user_id!==network.user_id&&player&&window.ConsolePlayerChallenge)
        actions.append(window.ConsolePlayerChallenge({player:m.player_id,services,node,button,current}));
      actions.append(button('Room role',()=>window.ConsoleRoles({node,button,services,host:review,network,room,member:m,current})));
      if(m.user_id!==network.user_id)actions.append(button(mode.value==='ban'?'Unban':'Manage',()=>manage(m,mode.value==='ban'?'unban':'kick')));
      row.append(who,actions);
      list.append(row);
    }
    if(!matches.length)list.append(node('p',rows.length?'No members match.':'No members returned.'));
  }
  async function load(){
    const request=++serial,banned=mode.value==='ban';
    rows=null;pager.hidden=true;
    list.replaceChildren();
    status.textContent=banned?'Reading banned members…':'Reading members…';
    try{
      const result=await services.commsMembers(network.guild_id,room.room_id,banned);
      if(!current()||request!==serial)return;
      if(!Array.isArray(result?.members))throw Error('Member list unavailable.');
      rows=result.members;
      draw();
    }catch(error){
      if(current()&&request===serial)status.textContent=String(error.message||error);
    }
  }
  function manage(member,action){review.roleMarker=null;review.replaceChildren(node('h3','Manage membership'));const form=node('form'),target=node('input'),choice=node('select'),reason=node('input');target.value=member?.user_id || '';target.required=true;target.pattern='@[^\\s:]+:[^\\s]+';target.readOnly=!!member;const labels={kick:'Remove from room',ban:'Ban member',unban:'Unban member',invite:'Invite member'};Object.entries(labels).filter(([key])=>member?(action==='unban'?key==='unban':['kick','ban'].includes(key)):key==='invite').forEach(([id,label])=>{const o=node('option',label);o.value=id;choice.append(o);});choice.value=action;
   if(action==='unban')review.append(banRecord(member,true));
   [['Matrix member ID',target],['Action',choice],[action==='unban'?'Reason for lifting ban (optional)':'Reason (optional)',reason]].forEach(([text,input])=>{const label=node('label',text);label.append(input);form.append(label);});const next=button('Review action',()=>{});next.type='submit';form.append(next);review.append(form);target.focus();
   form.onsubmit=e=>{e.preventDefault();if(!form.reportValidity())return;const plan={guildId:network.guild_id,roomId:room.room_id,actor:network.user_id,userId:target.value.trim(),action:choice.value,reason:reason.value.trim()};review.replaceChildren(node('h3',labels[plan.action]),node('p',plan.userId+' · '+(room.name || room.room_id)),node('p',({kick:'They may rejoin if the room allows it.',ban:'They cannot rejoin until the ban is lifted.',unban:'Lifting the ban does not join them to this room.',invite:'They will receive an invitation to this room.'})[plan.action]));if(plan.action==='unban')review.append(banRecord(member,true));if(plan.reason)review.append(node('p',(plan.action==='unban'?'Reason for lifting ban: ':'Reason: ')+plan.reason));review.append(node('p','The homeserver checks your permission to perform this action.'));const feedback=node('p');feedback.setAttribute('role','status');let attempted=false;const cancel=button('Cancel',()=>review.replaceChildren()),apply=button(labels[plan.action],async()=>{if(attempted)return;attempted=true;apply.disabled=true;cancel.disabled=true;feedback.textContent='Applying membership change…';try{await services.commsMembership(plan,()=>current()&&review.contains(apply));if(!current()||!review.contains(apply))return;feedback.textContent='Membership change acknowledged.';await load();}catch(error){if(current())feedback.textContent='Action not confirmed. Refresh members before another attempt. '+String(error.message || error);}});apply.className='primary';review.append(cancel,apply,feedback);apply.focus();};
  }
  mode.onchange=()=>{page=0;review.roleMarker=null;review.replaceChildren();load();};search.oninput=()=>{page=0;draw();};load();
 };
})();
