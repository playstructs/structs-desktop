(function(){
  'use strict';
  const pending=new Set();
  window.ConsoleMessageActions=({node,button,services,message,network,room,current,onRemoved})=>{
    const host=node('details',null,'message-actions');
    const canRemove=message.kind!=='notice' && !message.redacted && (message.sender===network.user_id || room.can_redact_others===true),canPin=room.can_pin_messages===true;
    if(!network.user_id || !message.event_id || !room.joined || (!canRemove && !canPin))return node('span');
    host.append(node('summary','Message actions'));const controls=node('div',null,'actions'),review=node('section'),status=node('p');status.setAttribute('role','status');host.append(controls,review,status);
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
    if(canRemove)controls.append(button('Remove message',()=>{if(attempted)return;review.replaceChildren(node('h4','Remove this message?'),node('blockquote',(message.sender_name || message.sender)+': '+message.body),node('p','This removes the message content for everyone in the room.'));
      const cancel=button('Cancel',()=>review.replaceChildren()),confirm=button('Remove for everyone',()=>submit('remove'));review.append(cancel,confirm);confirm.focus();}));
    function disable(){host.querySelectorAll('button').forEach(b=>b.disabled=true);}
    async function submit(action){if(attempted || pending.has(key))return;attempted=true;pending.add(key);disable();status.textContent=action==='remove'?'Removing message…':'Updating pin…';
      try{const result=await services.commsModerate({guildId:network.guild_id,userId:network.user_id,roomId:room.room_id,eventId:message.event_id,sender:message.sender,action});if(!current())return;
        if(action==='remove'){message.redacted=true;message.body='Message removed.';message.reactions=[];onRemoved();return;}
        if(!Array.isArray(result.pinned))throw Error('Updated pin list was not returned.');pinned=result.pinned.includes(message.event_id);room.pinned=result.pinned;pin.textContent=pinned?'Unpin message':'Pin message';status.textContent=pinned?'Message pinned.':'Message unpinned.';attempted=false;host.querySelectorAll('button').forEach(b=>b.disabled=false);
      }catch(e){if(current())status.textContent='Action not confirmed. Refresh the conversation before another attempt. '+String(e.message || e);}
      finally{pending.delete(key);}
    }
    return host;
  };
})();
