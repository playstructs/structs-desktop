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
