(function(){
 'use strict';
 window.ConsoleRoles=async({node,button,services,host,network,room,member,current})=>{
  const marker={};host.roleMarker=marker;const active=()=>current() && host.roleMarker===marker;
  const heading=node('h3','Room role · '+(member.name || member.user_id));
  heading.tabIndex=-1;
  const status=node('p','Reading room authority…');
  status.setAttribute('role','status');
  host.replaceChildren(heading,status);
  heading.focus();
  function refreshButton(){
    return button('Read current role',()=>{
      if(active())window.ConsoleRoles({node,button,services,host,network,room,member,current});
    });
  }
  try{const snapshot=await services.commsRoles(network.guild_id,room.room_id);if(!active())return;if(!snapshot?.create || !Object.hasOwn(snapshot,'levels') || snapshot.actor!==network.user_id || snapshot.room_id!==room.room_id)throw Error('Room authority is unavailable for this account.');
   const content=snapshot.create.content||{},modern=Number(content.room_version||1)>=12;
   const creator=modern?snapshot.create.sender:(content.creator||snapshot.create.sender);
   const creators=new Set([creator,...(Array.isArray(content.additional_creators)?content.additional_creators:[])]);
   const levels=snapshot.levels,explicit=Object.hasOwn(levels?.users||{},member.user_id);
   const defaultLevel=Number(levels?.users_default??0);
   function powerOf(id){
     if(modern&&creators.has(id))return Infinity;
     if(!levels&&creator===id)return 100;
     return Number(levels?.users?.[id]??defaultLevel);
   }
   const existing=powerOf(member.user_id),actor=powerOf(snapshot.actor);
   if(existing===Infinity){status.textContent=(member.user_id===creator?'Room creator':'Additional room creator')+' · Creator authority cannot be changed in this room version.';return;}
   status.textContent='Current authority: '+existing+(explicit?' · Explicit assignment':' · Default');
   const required=Number(levels?.events?.['m.room.power_levels']??levels?.state_default??50);
   if(actor<required){
     host.append(node('p','Editing room roles requires power level '+required+'. Your level is '+actor+'.'));return;
   }
   if(explicit&&member.user_id!==snapshot.actor&&actor<=existing){
     host.append(node('p','Changing this member’s assigned level requires a level above '+existing+'.'));return;
   }
   const maximum=levels&&Number.isFinite(actor)?actor:Number.MAX_SAFE_INTEGER;
   const form=node('form'),mode=node('select'),input=node('input');[['custom','Set power level'],['default','Use room default']].forEach(([id,text])=>{const o=node('option',text);o.value=id;mode.append(o);});input.type='number';input.step='1';input.min=String(Number.MIN_SAFE_INTEGER);input.max=String(maximum);input.required=true;input.value=String(existing);
   [['Assignment',mode],['Power level',input]].forEach(([title,control])=>{const label=node('label',title);label.append(control);form.append(label);});mode.onchange=()=>input.disabled=mode.value==='default';const review=button('Review role change',()=>{});review.type='submit';form.append(node('p','Room default: '+defaultLevel),review);host.append(form);if(document.activeElement===heading)input.focus();
   form.onsubmit=e=>{e.preventDefault();if(!form.reportValidity())return;const level=mode.value==='default'?null:input.valueAsNumber;if(level!==null && !Number.isSafeInteger(level))return;
    const plan={guildId:network.guild_id,roomId:room.room_id,userId:member.user_id,level,snapshot:structuredClone(snapshot)};form.hidden=true;const result=node('section');result.append(node('h4','Review room authority'),node('p',member.user_id+' · '+(room.name || room.room_id)),node('p',existing+' → '+(level===null?defaultLevel+' (room default)':level)),node('p','Applying as '+snapshot.actor+'. The homeserver checks whether this change is allowed.'));const feedback=node('p');feedback.setAttribute('role','status');let attempted=false;const back=button('Back',()=>{result.remove();form.hidden=false;mode.focus();});
    const apply=button('Apply role change',async()=>{
      if(attempted || !active() || !host.contains(result))return;
      attempted=true;
      apply.disabled=true;
      back.disabled=true;
      feedback.textContent='Applying role…';
      try{
        const response=await services.commsRoleSet(plan);
        if(!active())return;
        feedback.textContent='Role change acknowledged'+(response.event_id?' · Event '+response.event_id:'')+'.';
      }catch(error){
        if(!active())return;
        feedback.textContent='Change not confirmed. '+String(error.message || error);
      }
      result.append(refreshButton());
    });apply.className='primary';result.append(back,apply,feedback);host.append(result);apply.focus();};
  }catch(e){
    if(active()){
      status.textContent=String(e.message || e);
      host.append(refreshButton());
    }
  }
 };
})();
