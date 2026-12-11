/* One reaction control for channel and thread messages. */
(function(){
  'use strict';
  const pending=new Set();
  window.ConsoleReactions=({node,button,services,message,network,room,current,feedback})=>{
    const host=node('div',null,'message-reactions'),chips=node('div',null,'reaction-chips'),picker=node('details'),status=node('p');status.setAttribute('role','status');(feedback||host).append(chips);host.append(picker);(feedback||host).append(status);
    let reactions=Array.isArray(message.reactions)?message.reactions:[],busy=false,uncertain=false,revision=0,pendingChange=null;
    const id=JSON.stringify([network.guild_id,network.user_id,room.room_id,message.event_id]);
    const writable=room.joined && !room.encrypted && !room.replaced_by && network.user_id && message.event_id && services.commsReact;
    picker.append(node('summary','Add reaction'));const form=node('form'),input=node('input'),add=button('Add',()=>{});input.setAttribute('aria-label','Reaction emoji or text');input.placeholder='Emoji or short text';input.required=true;add.type='submit';form.append(input,add);picker.append(form);
    const rallyAnswer=key=>message.ping?.kind==='rally'&&window.ConsoleIsRallyAnswer?.(key);
    const buttons=new Map(),who=node('details'),names=node('div');
    who.append(node('summary','Who reacted'),names);
    function draw(){
      const visible=reactions.filter(r=>r.count>0 && !rallyAnswer(r.key));
      const keys=new Set(visible.map(r=>r.key));
      for(const [key,chip] of buttons){
        if(!keys.has(key)){chip.remove();buttons.delete(key);}
      }
      for(const r of visible){
        let chip=buttons.get(r.key);
        if(!chip){
          chip=button('',()=>react(r.key,chip.getAttribute('aria-pressed')!=='true'));
          buttons.set(r.key,chip);
          chips.insertBefore(chip,who.parentNode===chips?who:null);
        }
        chip.textContent=r.key+' '+r.count;
        chip.setAttribute('aria-pressed',String(!!r.mine));
        chip.setAttribute('aria-label',(r.mine?'Remove your ':'Add your ')+r.key+' reaction · '+r.count);
        chip.disabled=!writable || busy || uncertain;
        chip.title=(r.who || []).join(', ');
      }
      const people=visible.filter(r=>r.who?.length);
      if(people.length){
        names.replaceChildren(...people.map(r=>node('p',r.key+': '+r.who.join(', '))));
        if(!who.parentNode)chips.append(who);
      }else{
        who.open=false;who.remove();
      }
      picker.hidden=!writable;input.disabled=busy || uncertain;add.disabled=busy || uncertain;
    }
    async function react(key,on){key=key.trim();if(rallyAnswer(key)){status.textContent='Use the rally controls for this response.';return;}if(!current() || !key || !writable || busy || uncertain || pending.has(id))return;busy=true;pendingChange={key,on,revision};pending.add(id);draw();status.textContent=on?'Adding reaction…':'Removing reaction…';
      try{const result=await services.commsReact({guildId:network.guild_id,userId:network.user_id,roomId:room.room_id,eventId:message.event_id,key,on,current});if(!current())return;reactions=result.reactions;message.reactions=reactions;input.value='';picker.open=false;status.textContent='';}
      catch(e){
        if(current()){
          if(e?.beforeSubmission)status.textContent='Reaction was not sent. '+String(e.message || e);
          else{uncertain=true;status.textContent='Reaction not confirmed. Waiting for sync. Refresh this conversation if needed.';confirmFromSync();}
        }
      }
      finally{busy=false;if(!uncertain)pendingChange=null;pending.delete(id);if(current())draw();}
    }
    function confirmFromSync(){
      if(!uncertain || revision<=pendingChange.revision)return;
      const mine=reactions.some(r=>r.key===pendingChange.key && r.mine===true);
      if(mine!==pendingChange.on)return;
      status.textContent=mine?'Reaction added.':'Reaction removed.';
      input.value='';picker.open=false;uncertain=false;pendingChange=null;
    }
    host.applyReactions=value=>{
      if(!current() || !Array.isArray(value))return;
      revision++;reactions=value;message.reactions=value;confirmFromSync();draw();
    };
    form.onsubmit=e=>{e.preventDefault();if(form.reportValidity())react(input.value,true);};draw();return host;
  };
})();
