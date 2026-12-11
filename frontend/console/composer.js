(function(){
  'use strict';
  let speakerSerial=0;
  const inFlight=new Map(),sentByConversation=new Map();
  const draftKey=(network,room,threadRoot)=>'structs.console.draft.'+JSON.stringify([network.guild_id,network.user_id,room.room_id,...(threadRoot?[threadRoot]:[])]);
  function addressedPlayers(body,messages){
    if(!body.includes('@'))return [];
    const names=new Map(),found=new Map();
    for(const m of messages){
      if(!m?.sender_name||m.redacted||!/^@[^\s:]+:[^\s]+$/.test(m.sender))continue;
      const aliases=[m.sender_name,m.sender.slice(1)];
      const player=/^@(1-\d{1,9}):/.exec(m.sender)?.[1];
      if(player)aliases.push(player);
      for(const alias of aliases){
        const name=alias.toLowerCase();
        if(!names.has(name))names.set(name,m.sender);
        else if(names.get(name)!==m.sender)names.set(name,null);
      }
    }
    const candidates=[...names.keys()].sort((a,b)=>b.length-a.length);
    for(const marker of body.matchAll(/@/g)){
      const i=marker.index;
      if(i>0&&/[\p{L}\p{N}_.@-]/u.test(body[i-1]))continue;
      const tail=body.slice(i+1);
      const match=candidates.find(name=>tail.slice(0,name.length).toLowerCase()===name &&
        !/^[\p{L}\p{N}_-]/u.test(tail.slice(name.length)) && !/^[.:][\p{L}\p{N}_-]/u.test(tail.slice(name.length)));
      const id=names.get(match);
      if(id)found.set(id,{name:tail.slice(0,match.length),user_id:id});
    }
    return [...found.values()];
  }
  function directoryLabel(draft){
    if(!draft || draft.state==='sent')return '';
    if(draft.state==='unconfirmed')return 'Check send';
    if(draft.state==='pending')return 'Sending…';
    return draft.reply || draft.body?.trim()?'Draft':'';
  }
  window.ConsoleRoomDraft={
    key:draftKey,
    threadIndex(network,room){
      const prefix='structs.console.draft.'+JSON.stringify([network.guild_id,network.user_id,...(room?[room.room_id]:[])]).slice(0,-1)+',';
      const entries=new Map();
      try{
        for(let i=0;i<localStorage.length;i++){
          const key=localStorage.key(i);
          if(!key?.startsWith(prefix))continue;
          try{
            const parts=JSON.parse(key.slice('structs.console.draft.'.length));
            const root=parts[3];
            if(parts.length!==4 || typeof root!=='string' || !root)continue;
            const draft=JSON.parse(localStorage.getItem(key));
            let label=directoryLabel(draft);
            if(!label || typeof draft.body!=='string')continue;
            if(draft.state==='pending' && !inFlight.has(key))label='Check send';
            if(!entries.has(parts[2]))entries.set(parts[2],[]);
            entries.get(parts[2]).push({root,label,excerpt:draft.body.trim().slice(0,100)});
          }catch{continue;}
        }
      }catch{return new Map();}
      return entries;
    },
    threads(network,room){return this.threadIndex(network,room).get(room.room_id)||[];},
    label(network,room){
      const key=draftKey(network,room);
      try{
        const draft=JSON.parse(localStorage.getItem(key));
        if(draft?.state==='pending' && !inFlight.has(key))return 'Check send';
        return directoryLabel(draft);
      }catch{return '';}
    }
  };
  window.ConsoleComposer=({node,button,services,host,network,room,current,inspect,threadRoot=null,completionMessages=()=>[]})=>{
    host.className='comms-composer';
    if(room.encrypted || room.replaced_by || room.superseded || !room.joined || !network.user_id){host.append(node('p','Sending is unavailable in this conversation.'));return null;}
    const key=draftKey(network,room,threadRoot);let draft={body:'',reply:null,state:'draft'},storageError=false;
    const recallState={sent:sentByConversation.get(key)||[],sentAt:-1};
    const keyboard=window.ChatComplete?.({
      S:recallState, commands:()=>[], byId:()=>null,
      refIdsIn:text=>String(text||'').match(/\b\d{1,2}-\d{1,9}\b/g)||[]
    });
    recallState.people=[];
    try{const saved=JSON.parse(localStorage.getItem(key) || 'null');if(saved && typeof saved.body==='string')draft=saved;}catch(e){storageError=true;}
    const quote=node('div',null,'comms-reply-preview'),bar=node('div',null,'comms-entry-bar'),input=node('textarea'),status=node('p');
    const target=(threadRoot?'Reply in thread · ':'Message ')+(room.name || room.room_id);
    input.rows=2;
    const lengthHint=threadRoot ? node('p') : null;
    if(lengthHint){
      lengthHint.setAttribute('role','status');
      lengthHint.hidden=true;
    }
    input.value=draft.body;input.placeholder=target;input.setAttribute('aria-label',target);input.title='Enter to send · Shift+Enter for a new line · ↑/↓ to recall sent messages · Tab to complete a name or object ID · Esc to finish cycling';
    status.setAttribute('role','status');
    const profile=network.profile?.user_id===network.user_id ? network.profile : null;
    const playerId=/^@(1-\d+):/.exec(network.user_id)?.[1] || network.user_id;
    const name=profile?.display_name;
    const caption=node('div','Speaking as '+(name && name!==playerId ? name+' · ' : '')+playerId,'comms-entry-identity');
    caption.id='comms-entry-identity-'+(++speakerSerial);
    caption.title=network.user_id;
    if(lengthHint)lengthHint.id=caption.id+'-limit';
    input.setAttribute('aria-describedby',lengthHint ? caption.id+' '+lengthHint.id : caption.id);
    if(window.ConsolePortrait){
      const speaker=node('span',null,'comms-entry-speaker');
      speaker.setAttribute('aria-hidden','true');
      speaker.append(window.ConsolePortrait(node,profile?.pfp_attrs));
      bar.append(speaker);
    }
    bar.append(input);host.append(quote,caption,bar);
    const memberPicker=services.commsMembers&&window.ConsoleMemberCompletion?.({
      node,input,host,network,room,services,current,listId:caption.id+'-members',knownSpeakers:completionMessages,
      onPick:(name,user_id)=>{
        const bindings=Array.isArray(draft.mentions)?draft.mentions:[];
        draft.mentions=[...bindings.filter(m=>m.name!==name),{name,user_id}];
      }
    });
    if(lengthHint)host.append(lengthHint);
    host.append(status);
    const measureDraft=window.CSS&&!CSS.supports('field-sizing','content');
    function fitDraft(){
      if(!measureDraft||!input.clientWidth)return;
      const scroll=input.scrollTop,minimum=bar.style.minHeight;
      // Keep the transcript viewport stable while the textarea is collapsed for measurement.
      bar.style.minHeight=bar.getBoundingClientRect().height+'px';
      input.style.height='0px';
      const border=input.offsetHeight-input.clientHeight;
      input.style.height=(input.scrollHeight+border)+'px';
      bar.style.minHeight=minimum;
      input.scrollTop=scroll;
    }
    if(measureDraft&&window.ResizeObserver){
      let width=0,frame=0;
      const resize=new ResizeObserver(entries=>{
        const next=entries[0].contentRect.width;
        if(next===width)return;
        width=next;
        // Height changes resize the observed bar too. Measure after this delivery.
        if(!frame)frame=requestAnimationFrame(()=>{frame=0;fitDraft();});
      });
      resize.observe(bar);
    }
    let lastLabel=directoryLabel(draft);
    function persist(){try{
      localStorage.setItem(key,JSON.stringify(draft));
      const label=directoryLabel(draft);
      if(label!==lastLabel){
        lastLabel=label;
        window.dispatchEvent(new CustomEvent('console-room-draft',{detail:key}));
      }
      return true;}catch(e){status.textContent='Draft could not be saved on this device. Copy your text before leaving.';return false;}}
    function cancelReply(){
      if(draft.state!=='draft'||!draft.reply)return;
      draft.reply=null;persist();paint();input.focus();
    }
    function paint(){
      quote.replaceChildren();quote.hidden=!draft.reply;
      if(draft.reply){
        const excerpt=node('blockquote');
        const sender=draft.reply.sender_name||draft.reply.sender;
        const heading=node('strong'),href=window.ConsoleMessageLink?.(network.guild_id,room.room_id,draft.reply.event_id);
        if(href){
          const original=node('a','Reply to '+sender);original.href=href;
          original.setAttribute('aria-label','View original message from '+sender);
          original.onclick=event=>{
            if(!persist()){event.preventDefault();return;}
            const scope=threadRoot?host.closest('.thread-pane'):host.closest('.conversation');
            if(threadRoot||original.hash===location.hash){
              const target=[...(scope?.querySelectorAll('[data-event-id]')||[])].find(row=>row.dataset.eventId===draft.reply.event_id);
              if(target){event.preventDefault();target.tabIndex=-1;target.focus();target.scrollIntoView?.({block:'center'});}
            }
          };
          heading.append(original);
        }else heading.textContent='Reply to '+sender;
        excerpt.append(heading,node('span',draft.reply.body));
        quote.append(excerpt,button('Cancel reply',cancelReply,'text-button'));
      }
      paintControls();
    }
    function threadExcess(){
      if(!threadRoot || input.value.length<=2000)return 0;
      // matrix_sim_reply trims Unicode whitespace and counts Unicode scalar values.
      const body=input.value.replace(/^\p{White_Space}+|\p{White_Space}+$/gu,'');
      return Math.max(0,Array.from(body).length-2000);
    }
    function paintControls(){
      fitDraft();
      quote.querySelector('button')?.toggleAttribute('disabled',draft.state!=='draft');
      const excess=threadExcess();
      if(lengthHint){
        const hint=excess?'Shorten this reply by '+excess.toLocaleString()+(excess===1?' character.':' characters.'):'';
        if(lengthHint.textContent!==hint)lengthHint.textContent=hint;
        lengthHint.hidden=!excess;
        if(excess)input.setAttribute('aria-invalid','true');
        else input.removeAttribute('aria-invalid');
      }
      input.disabled=draft.state!=='draft';send.disabled=draft.state!=='draft' || !input.value.trim() || excess>0;recover.hidden=!['pending','unconfirmed'].includes(draft.state);recover.disabled=inFlight.has(key);
    }
    const send=button('Send message',async()=>{
      if(!current() || inFlight.has(key) || draft.state!=='draft' || !input.value.trim() || threadExcess())return;
      const returnToEntry=document.activeElement===input||document.activeElement===send;
      draft.body=input.value;draft.state='pending';const request={settle:showOutcome};inFlight.set(key,request);if(!persist()){inFlight.delete(key);draft.state='draft';paint();return;}paint();status.textContent='Sending…';
      try{
        const chosen=(draft.mentions||[]).map(m=>({sender:m.user_id,sender_name:m.name}));
        memberPicker?.hide();
        const joined=memberPicker?await memberPicker.forSend(draft.body):null;
        const memberIds=joined&&new Set(joined.map(m=>m.sender));
        const mentions=addressedPlayers(draft.body,[...completionMessages(),...(joined||[]),...chosen])
          .filter(m=>!memberIds||memberIds.has(m.user_id));
        const result=await services.commsSend({guildId:network.guild_id,userId:network.user_id,roomId:room.room_id,
          body:draft.body,mentions,roomMentionsOnly:!!memberIds,reply:draft.reply,threadRoot});
        draft.state='sent';draft.eventId=result.event_id;
        if(keyboard){
          recallState.sent=sentByConversation.get(key)||recallState.sent;
          keyboard.rememberSent(draft.body);
          sentByConversation.set(key,recallState.sent);
        }
      }catch(e){draft.state=e.beforeSubmission?'draft':'unconfirmed';draft.error=String(e.message || e);}
      persist();inFlight.delete(key);request.settle(draft);
      if(returnToEntry&&current()&&input.isConnected&&!input.disabled&&
         (document.activeElement===document.body||document.activeElement===send))input.focus({preventScroll:true});
    });
    send.className='primary';send.title='Send message';send.setAttribute('aria-label','Send message');
    const arrow=node('span','\ue904');arrow.setAttribute('aria-hidden','true');
    const sendWell=node('div',null,'comms-send-well');
    send.replaceChildren(arrow);sendWell.append(send);bar.append(sendWell);
    const recover=button('I checked the conversation — keep editing',()=>{if(inFlight.has(key))return;draft.state='draft';persist();status.textContent='Draft retained. Sending again may duplicate a message that already arrived.';paint();input.focus({preventScroll:true});});
    host.append(recover);
    let cycling=false;
    function stopCompletion(){cycling=false;keyboard?.resetCompletion();}
    input.onblur=()=>{stopCompletion();memberPicker?.hide();};
    input.onfocus=()=>memberPicker?.update();
    input.onclick=()=>memberPicker?.update();
    input.oninput=()=>{stopCompletion();recallState.sentAt=-1;draft.body=input.value;
      if(draft.mentions)draft.mentions=draft.mentions.filter(m=>draft.body.toLowerCase().includes('@'+m.name.toLowerCase()));
      persist();paintControls();memberPicker?.update();};input.onkeydown=e=>{
      if(e.isComposing || e.keyCode===229)return;
      if(memberPicker?.keydown(e)){e.preventDefault();e.stopPropagation();return;}
      if(['ArrowLeft','ArrowRight','Home','End','Tab'].includes(e.key))memberPicker?.hide();
      if(e.key==='Tab' && keyboard && !e.ctrlKey && !e.metaKey && !e.altKey && input.selectionStart===input.selectionEnd){
        recallState.messages=completionMessages().filter(m=>m&&!m.redacted).sort((a,b)=>(a.ts||0)-(b.ts||0));
        recallState.people=(memberPicker?.speakers()||[]).filter(m=>m.sender!==network.user_id).map(m=>({username:m.sender_name}));
        const matches=keyboard.complete(input,e.shiftKey);
        if(matches){
          e.preventDefault();
          cycling=matches>1;
          if(!cycling)keyboard.resetCompletion();
          recallState.sentAt=-1;draft.body=input.value;persist();paintControls();
        }
        return;
      }
      if(e.key==='Escape' && cycling){e.preventDefault();e.stopPropagation();stopCompletion();return;}
      if(recallState.sentAt===-1)recallState.sent=sentByConversation.get(key)||recallState.sent;
      if(keyboard && draft.state==='draft' && recallState.sent.length && input.selectionStart===input.selectionEnd &&
         !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey){
        const older=e.key==='ArrowUp' && (input.selectionStart===0 || (recallState.sentAt>=0 && input.selectionStart===input.value.length));
        const newer=e.key==='ArrowDown' && recallState.sentAt>=0 && input.selectionStart===input.value.length;
        if(older||newer){
          e.preventDefault();keyboard.recall(input,older?-1:1);
          draft.body=input.value;persist();paintControls();return;
        }
      }
      if(e.key==='Escape' && draft.reply && draft.state==='draft'){e.preventDefault();e.stopPropagation();cancelReply();return;}
      if(e.key!=='Enter' || e.shiftKey)return;
      e.preventDefault();send.click();
    };
    function showOutcome(outcome){
      if(!current())return;
      draft=outcome;
      if(draft.state==='sent'){
        draft={body:'',reply:null,state:'draft'};input.value='';
        status.textContent='Sent.';persist();
      }else if(draft.state==='draft'){status.textContent='Message was not sent. '+draft.error;}
      else{status.textContent='Send not confirmed. '+draft.error+' Check the conversation before another attempt.';}
      paint();
    }
    const request=inFlight.get(key);
    if(request){request.settle=showOutcome;status.textContent='Sending…';}
    else if(draft.state==='sent'){draft={body:'',reply:null,state:'draft'};input.value='';persist();status.textContent='Previous message was acknowledged.';}
    else if(draft.state!=='draft')status.textContent='Previous send is unconfirmed. Check the conversation before another attempt.';
    else if(storageError)status.textContent='Saved draft could not be read.';
    if(!threadRoot && window.ConsoleReferenceDraft){
      const pending=node('details',null,'comms-staged-objects'),summary=node('summary'),objects=node('div');
      pending.append(summary,objects);host.prepend(pending);
      function references(){
        objects.replaceChildren();
        try{
          const staged=window.ConsoleReferenceDraft.entries(network,room);
          pending.hidden=!staged.length;
          summary.textContent=staged.length===1?(staged[0].comparison?'Staged comparison · ':'Staged object · ')+staged[0].id:staged.length+' staged objects';
          for(const entry of staged){
            const {id,kind,relatedIds,note,comparison}=entry;
            const row=node('div',null,'actions');
            const refs=[id,...(relatedIds||[])].join(' ');
            const caption=comparison?refs+' · '+comparison.map(r=>window.StructsAttemptComparison.outcomeLabel(r.outcome)).join(' → '):refs;
            row.append(node('span',caption));
            if(note&&!comparison)row.append(node('p',note,'staged-message-note'));
            function clear(){
              window.ConsoleReferenceDraft.remove(network,room,entry);
              if(current()){references();(pending.hidden?input:summary).focus();}
            }
            if(inspect && window.ConsoleObjectMessage){
              row.append(button(comparison?'Review comparison':kind==='need_power'?'Review power request':kind==='raid_warning'?'Review raid warning':'Prepare object message',()=>{
                if(current())window.ConsoleObjectMessage({node,button,services,inspect,network,room,current,initialId:id,initialKind:kind,initialNote:note,comparison,relatedIds,onPosted:clear});
              }));
            }
            if(!comparison)row.append(button(relatedIds?.length?'Add references to draft':'Add reference to draft',()=>{
              if(draft.state!=='draft'||!current()){status.textContent='Check the previous send before editing this draft.';return;}
              const previous=draft.body;
              draft.body=input.value+(input.value.trim()?'\n':'')+refs;
              if(!persist()){draft.body=previous;return;}
              input.value=draft.body;
              try{clear();}catch{status.textContent='Reference added, but its reminder could not be cleared.';}
              paint();input.focus();
            }));row.append(button(comparison?'Dismiss comparison':'Dismiss reference',()=>{
              try{clear();}catch(error){status.textContent=String(error.message||error);}
            }));
            objects.append(row);
          }
        }catch(error){
          pending.hidden=false;summary.textContent='Staged objects unavailable';
          objects.append(node('p',String(error.message||error)));
        }
      }
      references();
    }
    function updateReply(id,change){
      const reply=draft.reply;
      if(!current()||!reply||reply.event_id!==id||reply.redacted)return;
      if(change.redacted){reply.redacted=true;reply.body='Message removed.';}
      else if(change.edited&&typeof change.body==='string')reply.body=change.body;
      else return;
      persist();paint();
    }
    function draftRequestReply(message,text){
      if(!current()||!host.isConnected)throw Error('Reopen the request in its conversation.');
      if(draft.state!=='draft'||input.value.trim()||(draft.reply&&draft.reply.event_id!==message.event_id))
        throw Error('Finish the existing draft first, or copy the update below.');
      // Another window can be writing to the same room or thread.
      const raw=localStorage.getItem(key);
      const stored=raw?JSON.parse(raw):null;
      if(stored&&stored.state!=='sent'&&(stored.state!=='draft'||stored.body?.trim()||
          (stored.reply&&stored.reply.event_id!==message.event_id)))
        throw Error('This conversation already has a draft. You can copy the update below.');
      const previous=draft;
      draft={body:text,state:'draft',reply:{event_id:message.event_id,sender:message.sender,
        sender_name:message.sender_name,body:message.body||''}};
      if(!persist()){draft=previous;throw Error('Could not save the reply. You can copy the update below.');}
      input.value=text;paint();
      return input;
    }
    paint();return {updateReply,draftRequestReply,reply:m=>{if(draft.state!=='draft')return;draft.reply={event_id:m.event_id,sender:m.sender,sender_name:m.sender_name,body:m.body||''};persist();paint();input.focus();}};
  };
})();
