(function(){
 'use strict';
 window.ConsoleMembers=({node,button,services,host,network,room,current})=>{
  host.append(node('h3','Room members'));const tools=node('div',null,'actions'),search=node('input'),mode=node('select'),status=node('p'),list=node('div'),review=node('section',null,'member-review');search.type='search';search.placeholder='Name, guild tag, player or Matrix ID';search.setAttribute('aria-label','Find member');[['join','Members'],['ban','Banned members']].forEach(([id,label])=>{const o=node('option',label);o.value=id;mode.append(o);});mode.setAttribute('aria-label','Membership list');status.setAttribute('role','status');const invite=button('Invite member',()=>manage(null,'invite')),permissions=node('p');
  permissions.setAttribute('role','status');invite.className='room-member-invite';invite.hidden=true;
  tools.append(search,mode,button('Refresh members',()=>{review.roleMarker=null;review.replaceChildren();load();}),invite);
  let serial=0,rows=null,page=0,authority=null;
  const size=25,pager=node('nav',null,'pagination');
  pager.setAttribute('aria-label','Member list pages');
  function move(delta,control){
    page+=delta;draw();
    if(control.disabled)(delta>0?previous:next).focus();
  }
  const previous=button('Previous',()=>move(-1,previous)),next=button('Next',()=>move(1,next));
  pager.append(previous,next);pager.hidden=true;
  host.append(tools,status,permissions,pager,review,list);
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
      const power=authority?.power(m.user_id);
      const roleName=power===Infinity?(m.user_id===authority.creator?'Room creator':'Additional creator'):'Room role';
      actions.append(button(roleName,()=>window.ConsoleRoles({node,button,services,host:review,network,room,member:m,current,onChanged:load})));
      const allowed=authority?.actions(m.user_id,mode.value)||[];
      if(m.user_id&&allowed.length)actions.append(button(allowed.length>1?'Manage':{kick:'Remove',ban:'Ban',unban:'Unban'}[allowed[0]],()=>manage(m,allowed[0])));
      row.append(who,actions);
      list.append(row);
    }
    if(!matches.length)list.append(node('p',rows.length?'No members match.':'No members returned.'));
  }
  async function load(){
    const request=++serial,banned=mode.value==='ban';
    rows=null;authority=null;invite.hidden=true;pager.hidden=true;
    permissions.hidden=true;permissions.textContent='';
    readPermissions(request);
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
  async function readPermissions(request){
    try{
      const snapshot=await services.commsRoles(network.guild_id,room.room_id);
      if(!current()||request!==serial)return;
      authority=window.ChatRoomAuthority(snapshot,network.user_id,room.room_id);
      invite.hidden=!authority.invite;
      if(rows)draw();
    }catch{
      if(!current()||request!==serial)return;
      permissions.textContent='Room permissions unavailable. Refresh members to try again.';permissions.hidden=false;
    }
  }
  function manage(member,action){
    const allowed=member?authority?.actions(member.user_id,mode.value):authority?.invite?['invite']:[];
    if(!allowed?.includes(action))return;
    review.roleMarker=null;
    const labels={kick:'Remove from room',ban:'Ban member',unban:'Unban member',invite:'Invite member'};
    const effects={kick:'They may rejoin if the room allows it.',ban:'They cannot rejoin until the ban is lifted.',
      unban:'Lifting the ban does not join them to this room.',invite:'They will receive an invitation to this room.'};
    const form=node('form'),target=node('input'),choice=node('select'),reason=node('input');
    target.value=member?.user_id||'';target.required=true;target.pattern='@[^\\s:]+:[^\\s]+';target.readOnly=!!member;
    target.oninput=()=>target.setCustomValidity('');
    function field(name,input){
      const label=node('label',name);label.append(input);form.append(label);
    }
    field('Matrix member ID',target);
    for(const id of allowed){const option=node('option',labels[id]);option.value=id;choice.append(option);}
    choice.value=action;
    if(allowed.length>1)field('Action',choice);
    field(action==='unban'?'Reason for lifting ban (optional)':'Reason (optional)',reason);
    const next=button('Review action',()=>{});next.type='submit';
    const dismiss=button('Cancel',()=>{review.replaceChildren();search.focus();});dismiss.type='button';
    const controls=node('div',null,'actions');controls.append(next,dismiss);form.append(controls);
    function edit(){
      review.replaceChildren(node('h3',allowed.length===1?labels[action]:'Manage membership'));
      if(action==='unban')review.append(banRecord(member,true));
      review.append(form);(member?(allowed.length>1?choice:reason):target).focus();
    }
    edit();
    form.onsubmit=e=>{
      e.preventDefault();
      if(choice.value==='invite'){
        const id=target.value.trim(),known=rows?.some(m=>m.user_id===id);
        target.setCustomValidity(id===network.user_id?'You are already in this room.':known?(mode.value==='ban'?'Lift this member’s ban before inviting them.':'This member is already in the room.'):'');
      }
      if(!current()||!review.contains(form)||!allowed.includes(choice.value)||!form.reportValidity())return;
      const plan={guildId:network.guild_id,roomId:room.room_id,actor:network.user_id,userId:target.value.trim(),action:choice.value,reason:reason.value.trim()};
      const heading=node('h3',labels[plan.action]),identity=node('div',null,'moderation-identity'),details=node('div');
      heading.tabIndex=-1;
      if(member?.pfp_attrs&&window.ConsolePortrait)identity.append(window.ConsolePortrait(node,member.pfp_attrs));
      if(member?.name)details.append(node('strong',member.name));
      details.append(node('span',plan.userId+' · '+(room.name||room.room_id)));identity.append(details);
      review.replaceChildren(heading,identity,node('p',effects[plan.action]));
      if(plan.action==='unban')review.append(banRecord(member,true));
      if(plan.reason)review.append(node('p',(plan.action==='unban'?'Reason for lifting ban: ':'Reason: ')+plan.reason));
      review.append(node('p','Acting as '+plan.actor));
      const feedback=node('p');feedback.setAttribute('role','status');
      let attempted=false;
      const cancel=button('Cancel',()=>{review.replaceChildren();search.focus();}),back=button('Edit',edit);
      const apply=button(labels[plan.action],async()=>{
        if(attempted||!current()||!review.contains(apply))return;
        attempted=true;apply.disabled=cancel.disabled=back.disabled=true;
        feedback.textContent='Applying membership change…';
        try{
          await services.commsMembership(plan,()=>current()&&review.contains(apply));
          if(!current()||!review.contains(apply))return;
          feedback.textContent='Membership change acknowledged.';
          await load();
        }catch(error){
          if(current()&&review.contains(apply))feedback.textContent='Action not confirmed. Refresh members before another attempt. '+String(error.message||error);
        }finally{cancel.disabled=false;cancel.textContent='Done';}
      });
      apply.className=['kick','ban'].includes(plan.action)?'moderation-remove':'primary';
      review.append(cancel,back,apply,feedback);heading.focus();
    };
  }
  mode.onchange=()=>{page=0;review.roleMarker=null;review.replaceChildren();load();};search.oninput=()=>{page=0;draw();};load();
 };
})();
