(function(){
  'use strict';
  // The member list belongs to this composer, including its room and speaking account.
  window.ConsoleMemberCompletion=({node,input,host,network,room,services,current,listId,onPick,knownSpeakers})=>{
    const list=node('div',null,'comms-member-options');
    list.id=listId;list.hidden=true;list.setAttribute('role','listbox');
    list.setAttribute('aria-label','Mention a room member');
    host.insertBefore(list,host.querySelector('.comms-entry-bar'));
    input.title+=' · Type @ to find room members · ↓ then Enter to insert';
    input.setAttribute('aria-autocomplete','list');input.setAttribute('aria-controls',listId);
    let members=null,request=null,options=[],active=-1,version=0;

    function stem(){
      if(document.activeElement!==input||input.disabled||input.selectionStart!==input.selectionEnd)return null;
      const head=input.value.slice(0,input.selectionStart);
      const match=/(?:^|[^\p{L}\p{N}_.@-])@([^\s@]*)$/u.exec(head);
      // Offer replacements only at the end of a token; keep the rest of the line intact.
      if(!match||/^[\p{L}\p{N}_-]/u.test(input.value.slice(head.length)))return null;
      return {query:match[1].toLowerCase(),start:head.length-match[1].length-1,end:head.length};
    }
    function hide(){
      version++;list.hidden=true;list.replaceChildren();options=[];active=-1;
      input.removeAttribute('aria-activedescendant');
    }
    async function read(){
      if(!request)request=services.commsMembers(network.guild_id,room.room_id).then(result=>{
        if(!current()||!Array.isArray(result?.members))return;
        members=result.members.filter(m=>typeof m.name==='string'&&/^@[^\s:]+:[^\s]+$/.test(m.user_id));
      }).finally(()=>{request=null;});
      return request;
    }
    function choose(member){
      const at=stem();
      if(!at||!current()||!options.includes(member))return;
      const sameName=name=>name?.toLowerCase()===member.name.toLowerCase();
      const ambiguous=members.some(m=>m.user_id!==member.user_id&&sameName(m.name))||
        knownSpeakers().some(m=>m.sender!==member.user_id&&sameName(m.sender_name));
      const token=ambiguous||!member.name.trim()||member.name.startsWith('@')?member.user_id.slice(1):member.name;
      const tail=input.value.slice(at.end);
      const extra=tail.startsWith(' ')?1:0;
      input.setRangeText('@'+token+' ',at.start,at.end+extra,'end');
      onPick(token,member.user_id);hide();
      input.dispatchEvent(new Event('input',{bubbles:true}));
    }
    async function update(){
      hide();
      const at=stem();
      if(!at||!current())return;
      const turn=version;
      if(!members){
        try{await read();}catch{return;}
        if(!members||turn!==version||!current()||stem()?.query!==at.query)return;
      }
      const exact=[],prefix=[],partial=[];
      for(const member of members){
        if(member.is_self||member.user_id===network.user_id)continue;
        const words=[member.name,member.user_id.slice(1),member.player_id].filter(Boolean).map(v=>v.toLowerCase());
        if(words.includes(at.query))exact.push(member);
        else if(words.some(v=>v.startsWith(at.query)))prefix.push(member);
        else if(words.some(v=>v.includes(at.query)))partial.push(member);
      }
      options=exact.concat(prefix,partial).slice(0,8);
      for(const [index,m] of options.entries()){
        const option=node('div',null,'comms-member-option');
        option.id=listId+'-'+index;option.setAttribute('role','option');option.setAttribute('aria-selected','false');
        if(window.ConsolePortrait&&m.pfp_attrs)option.append(window.ConsolePortrait(node,m.pfp_attrs));
        const label=node('span');label.append(node('strong',m.name),node('small',m.user_id));option.append(label);
        option.onmousedown=e=>e.preventDefault();
        option.onclick=()=>choose(m);list.append(option);
      }
      list.hidden=!options.length;
    }
    function keydown(event){
      if(event.ctrlKey||event.metaKey||event.altKey)return false;
      if(list.hidden){
        if(event.key==='Escape'&&request&&stem()){hide();return true;}
        return false;
      }
      if(event.key==='Escape'){hide();return true;}
      if(event.key==='Enter'&&!event.shiftKey&&active>=0){choose(options[active]);return true;}
      if(event.key==='Tab'&&!event.shiftKey&&active>=0){choose(options[active]);return true;}
      if(event.shiftKey||!['ArrowDown','ArrowUp'].includes(event.key))return false;
      const step=event.key==='ArrowDown'?1:-1;
      active=active<0?(step>0?0:options.length-1):(active+step+options.length)%options.length;
      [...list.children].forEach((el,i)=>el.setAttribute('aria-selected',String(i===active)));
      const item=list.children[active];input.setAttribute('aria-activedescendant',item.id);
      // Scroll only the choices. The transcript and the draft stay in place.
      if(item.offsetLeft<list.scrollLeft)list.scrollLeft=item.offsetLeft;
      else if(item.offsetLeft+item.offsetWidth>list.scrollLeft+list.clientWidth)list.scrollLeft=item.offsetLeft+item.offsetWidth-list.clientWidth;
      return true;
    }
    const speakers=()=>members?.map(m=>({sender:m.user_id,sender_name:m.name}))||[];
    return {update,hide,keydown,speakers,async forSend(body){
      if(!body.includes('@'))return null;
      if(!members){try{await read();}catch{/* Previously chosen recipients remain in the draft. */}}
      return members?speakers():null;
    }};
  };
})();
