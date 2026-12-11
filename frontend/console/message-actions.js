(function(){
  'use strict';
  const pending=new Set();
  window.ConsoleMessageActions=({node,button,services,message,network,room,current,onRemoved,inline=false})=>{
    const host=node(inline?'div':'details',null,'message-actions');
    const canRemove=message.kind!=='notice' && !message.redacted && (message.sender===network.user_id || room.can_redact_others===true),canPin=room.can_pin_messages===true;
    if(!network.user_id || !message.event_id || !room.joined || (!canRemove && !canPin))return node('span');
    if(!inline)host.append(node('summary','Message actions'));
    const controls=node('div',null,'actions'),review=node('section'),status=node('p');status.setAttribute('role','status');host.append(controls,review,status);
    let pinned=Array.isArray(room.pinned) && room.pinned.includes(message.event_id),attempted=false;
    const key=JSON.stringify([network.guild_id,network.user_id,room.room_id,message.event_id]);
    const pin=button(pinned?'Unpin message':'Pin message',()=>submit(pinned?'unpin':'pin'));if(canPin)controls.append(pin);
    const canEdit=message.sender===network.user_id&&message.event_id.startsWith('$')&&['text','emote'].includes(message.kind)
      &&!room.encrypted&&!room.replaced_by&&!message.redacted&&!message.work&&!message.sim&&!message.ping;
    if(canEdit)controls.append(button('Edit message',()=>{
      if(attempted)return;
      const original=message.body,field=node('label','Message text'),input=node('textarea');
      input.value=original;input.rows=3;field.append(input);
      const cancel=button('Cancel',()=>review.replaceChildren());
      const save=button('Save edit',async()=>{
        const body=input.value.trim();
        if(attempted||pending.has(key)||!current()||!body||body===original)return;
        const valid=()=>current()&&host.isConnected&&!message.redacted&&message.body===original;
        if(!valid()){status.textContent='This message changed. Reopen the editor to use its latest text.';return;}
        attempted=true;pending.add(key);disable();input.disabled=true;status.textContent='Saving edit…';
        try{
          await services.commsModerate({guildId:network.guild_id,userId:network.user_id,roomId:room.room_id,eventId:message.event_id,sender:message.sender,action:'edit',body,kind:message.kind,current:valid});
          if(current()&&host.isConnected){
            review.replaceChildren();status.textContent='Edit sent.';
            attempted=false;host.querySelectorAll('button').forEach(b=>b.disabled=false);
          }
        }catch(error){if(current())status.textContent='Edit not confirmed. '+String(error.message||error)+' Check the conversation before trying again.';}
        finally{pending.delete(key);}
      });
      save.disabled=true;
      input.oninput=()=>{save.disabled=!input.value.trim()||input.value.trim()===original;};
      review.replaceChildren(field,cancel,save);status.textContent='';input.focus();
    }));
    if(canRemove){
      const remove=button('Remove message',()=>{
        if(attempted)return;
        const original=message.body;
        const author=message.sender_name||message.sender;
        const field=node('label','Reason shared with the room (optional)'),reason=node('input');
        field.append(reason);
        const cancel=button('Cancel',()=>{review.replaceChildren();remove.focus();});
        const confirm=button('Remove for everyone',()=>{
          if(message.body!==original||message.redacted){
            review.replaceChildren();status.textContent='This message changed. Review the latest text before removing it.';
            remove.focus();return;
          }
          submit('remove',original,reason.value.trim());
        });
        review.replaceChildren(node('h4','Remove message from '+(room.name||room.room_id)+'?'),
          node('p',author+(author!==message.sender?' · '+message.sender:'')),node('blockquote',original),
          node('p','Removing for everyone as '+network.user_id+'.'),field,cancel,confirm);
        reason.focus();
      });controls.append(remove);
    }
    function disable(){host.querySelectorAll('button').forEach(b=>b.disabled=true);}
    async function submit(action,original,reason){
      const valid=()=>current()&&host.isConnected&&!message.redacted&&(action!=='remove'||message.body===original);
      if(attempted||pending.has(key)||!valid())return;attempted=true;pending.add(key);disable();status.textContent=action==='remove'?'Removing message…':'Updating pin…';
      try{const result=await services.commsModerate({guildId:network.guild_id,userId:network.user_id,roomId:room.room_id,eventId:message.event_id,sender:message.sender,action,reason,current:valid});if(!current())return;
        if(action==='remove'){message.redacted=true;message.body='Message removed.';message.reactions=[];onRemoved();return;}
        if(!Array.isArray(result.pinned))throw Error('Updated pin list was not returned.');pinned=result.pinned.includes(message.event_id);room.pinned=result.pinned;pin.textContent=pinned?'Unpin message':'Pin message';status.textContent=pinned?'Message pinned.':'Message unpinned.';attempted=false;host.querySelectorAll('button').forEach(b=>b.disabled=false);
      }catch(e){
        if(current()&&host.isConnected){
          if(e.beforeSubmit){attempted=false;review.replaceChildren();host.querySelectorAll('button').forEach(b=>b.disabled=false);status.textContent=e.message;}
          else status.textContent='Action not confirmed. Refresh the conversation before another attempt. '+String(e.message||e);
        }
      }
      finally{pending.delete(key);}
    }
    return host;
  };
})();
