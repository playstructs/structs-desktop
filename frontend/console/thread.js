(function(){
  'use strict';
  window.ConsoleThread=({node,button,services,host,network,room,message,current,inspect,facts,messageChanges,resumeDraft=false,returnFocus=null,restoreSource=null,linkedWarning=false,onClose=null})=>{
    const token={};host.threadToken=token;host.hidden=false;host.replaceChildren();
    const active=()=>current() && host.threadToken===token && !host.hidden;
    const root=message.thread_root || message.event_id;
    const linkedRoot=linkedWarning&&message.event_id===root;
    host.classList.toggle('from-raid-map',linkedWarning);
    host.threadRoot=root;
    const opener=returnFocus||document.activeElement;
    host.threadOriginEvent=(typeof opener==='function'?null:opener)?.closest?.('[data-event-id]')?.dataset.eventId||message.event_id||root;
    const header=node('header'),close=button(linkedWarning?'View in room':'Close thread',()=>{
      if(!active())return;
      host.hidden=true;host.threadToken=null;onClose?.();
      const target=typeof opener==='function'?opener():opener;
      if(target?.isConnected)target.focus({preventScroll:true});
    });
    const history=node('details',null,'thread-history'),summary=node('summary','History'),paging=node('div');
    summary.setAttribute('aria-label','Thread history');history.append(summary,paging);
    history.onkeydown=event=>{
      if(event.key==='Escape'&&history.open){event.preventDefault();event.stopPropagation();history.open=false;summary.focus();}
    };
    history.onfocusout=event=>{
      if(event.relatedTarget&&!history.contains(event.relatedTarget))history.open=false;
    };
    header.append(node('h3','Thread'),history,close);host.append(header);
    header.tabIndex=-1;header.focus({preventScroll:true});header.scrollIntoView?.({block:'nearest'});
    const parent=node('div',null,'thread-root');
    parent.dataset.eventId=root;host.append(parent);
    const changes=new Map();
    let original=message.event_id===root?message:null;
    function powerReply(m){
      if(room.encrypted||room.replaced_by||room.superseded||!room.joined||!network.user_id)return null;
      return window.ConsolePowerReply?.(m,()=>entry,()=>messageChanges?.get(m.event_id)?.redacted?messageChanges.get(m.event_id):changes.get(m.event_id)||messageChanges?.get(m.event_id),active);
    }
    function paintParent(){
      const recent=changes.get(root),known=messageChanges?.get(root);
      if(original?.redacted||recent?.redacted||known?.redacted){parent.textContent='Message removed.';return;}
      const sender=original?.sender_name||original?.sender;
      const text=recent?.body??known?.body??original?.body;
      const href=window.ConsoleMessageLink?.(network.guild_id,room.room_id,root);
      if(original&&(original.ping||original.work||original.sim||original.guild_plan||original.kind==='image')){
        const previous=parent.querySelector('details');
        const details=node('details'),message={...original,body:text};
        const content=window.ConsoleMessageContent({node,button,services,inspect,facts,message,network,room,
          inThread:true,compact:true,current:()=>active()&&parent.contains(details),requestReply:powerReply(message)});
        const label=window.ConsoleIsStationPowerRequest?.(message.ping)?'Power request · '+message.ping.subject.id:
          content.querySelector('.guild-plan-post>strong,h4')?.textContent||(message.kind==='image'?text||'Shared image':'Shared objects');
        const firstTitle=content.querySelector('h4');
        if(firstTitle?.closest('.shared-result')&&firstTitle.textContent===label)firstTitle.remove();
        const object=message.work?.object||message.sim?.name;
        const summary=node('summary',[sender,label,object].filter(Boolean).join(' · '));
        const hadFocus=previous?.contains(document.activeElement);
        details.open=previous?.open??linkedRoot;
        details.append(summary,content);
        if(href){const link=node('a','View original message');link.href=href;details.append(link);}
        parent.replaceChildren(details);
        if(hadFocus)summary.focus({preventScroll:true});
        return;
      }
      const label=text?(sender?sender+': ':'')+text:'Thread '+root;
      if(href){
        const link=node('a',label);link.href=href;link.title='View original message';parent.replaceChildren(link);
      }else parent.textContent=label;
    }
    paintParent();
    if(restoreSource?.id===root&&original){window.ConsoleMessageReturn.focus(parent,restoreSource,null);restoreSource=null;}
    if(!original&&services.commsContext){
      services.commsContext(network.guild_id,room.room_id,root,network.user_id).then(result=>{
        if(!active()||(result?.actor!=null&&result.actor!==network.user_id)||result?.room_id!==room.room_id||result.event_id!==root)return;
        original=result.messages?.find(m=>m.event_id===root);
        paintParent();
      }).catch(()=>{}); // Replies and the saved draft remain usable without the parent.
    }
    let pendingReactions=null;
    host.receiveChange=(kind,payload)=>{
      if(!active()||!payload.event_id)return;
      const id=payload.event_id;
      if(changes.get(id)?.redacted)return;
      if(kind==='matrix::reactions'){
        if(id===root)parent.querySelector('.rally-responses')?.refreshIfOpen();
        if(pendingReactions&&Array.isArray(payload.reactions))pendingReactions.set(id,payload.reactions);
        return;
      }
      if(kind==='matrix::edited'&&typeof payload.body!=='string')return;
      const change=kind==='matrix::redacted'?{body:'Message removed.',redacted:true}:{body:payload.body,edited:true};
      changes.set(id,change);
      entry?.updateReply(id,change);
      if(id===root)paintParent();
      if(records.has(id))Object.assign(records.get(id),change);
    };
    const list=node('ol',null,'comms-messages'),status=node('p'),reading=node('div',null,'thread-reading-status'),composer=node('section');status.setAttribute('role','status');reading.append(status);host.append(list,reading,composer);
    let next=restoreSource?.cursor||null,olderPage=!!next,loaded=false,busy=false;const records=new Map(),cursors=new Set();
    list.tabIndex=0;list.setAttribute('aria-label','Thread replies');
    const atLatest=()=>list.scrollHeight-list.scrollTop-list.clientHeight<=24;
    let newReplies=0;
    const latest=button('Latest reply',()=>{if(olderPage){load(true);return;}list.scrollTop=list.scrollHeight;updateLatest(true);list.focus({preventScroll:true});});
    function updateLatest(following){
      if(olderPage){latest.hidden=false;latest.textContent='Read latest replies';return;}
      if(following)newReplies=0;
      latest.hidden=following;
      latest.textContent=newReplies?newReplies+(newReplies===1?' new reply':' new replies')+' · Jump to latest':'Latest reply';
    }
    latest.hidden=true;
    list.onscroll=()=>updateLatest(atLatest());
    window.ConsoleFollowTranscriptResize?.(list,active);
    function readHistory(refreshing){
      history.open=false;summary.focus({preventScroll:true});load(refreshing);
    }
    const more=button('Load thread',()=>readHistory(false)),refresh=button('Refresh thread',()=>readHistory(true));
    paging.append(more,refresh);reading.append(latest);
    const entry=window.ConsoleComposer({node,button,services,host:composer,network,room,current:active,threadRoot:root,completionMessages:()=>[original,...records.values()].filter(Boolean).map(m=>({...m,...messageChanges?.get(m.event_id),...changes.get(m.event_id)}))});
    for(const [id,change] of messageChanges||[])entry?.updateReply(id,change);
    if(entry&&inspect&&window.ConsoleObjectMessage){
      summary.textContent='Thread options';summary.setAttribute('aria-label','Thread options');
      paging.prepend(button('Share game objects',()=>{
        if(!active())return;
        history.open=false;summary.focus({preventScroll:true});
        const update=changes.get(root)||messageChanges?.get(root);
        const excerpt=original?.redacted||update?.redacted?'':(update?.body??original?.body??'').trim().slice(0,120);
        window.ConsoleObjectMessage({node,button,services,inspect,network,room,current:active,threadRoot:root,threadExcerpt:excerpt});
      }));
    }
    if(resumeDraft)composer.querySelector('textarea:not(:disabled)')?.focus({preventScroll:true});
    function rowFor(m){const row=node('li');row.dataset.eventId=m.event_id || '';row.messageState=m;if(m.redacted){row.append(node('p','Message removed.'));return row;}row.append(window.ConsoleMessageIdentity({node,message:m}));if(m.reply_to)row.append(window.ConsoleReplyQuote({node,message:m,network,room,messageChanges:messageChanges||changes}));row.append(window.ConsoleMessageContent({node,button,services,inspect,facts,message:m,network,room,inThread:true,current:()=>active()&&row.isConnected,requestReply:powerReply(m)}));
      const actions=node('div',null,'message-tools');
      if(entry&&m.event_id&&m.sender){
        const reply=button('Reply',()=>entry.reply(m));
        reply.setAttribute('aria-label','Reply to '+(m.sender_name||m.sender));
        reply.dataset.shortcut='r';actions.append(reply);
      }
      window.ConsoleMessageTools({row,actions,node,button,services,inspect,facts,message:m,network,room,current:active});
      return row;}
    const rendered=new Map();
    function insertReply(message,refreshing=false,cursor=null){
      const key=message.event_id,previous=rendered.get(key);
      message={...message,...messageChanges?.get(key),...changes.get(key)};
      if(previous?.messageState.redacted)message.redacted=true;
      entry?.updateReply(key,message);
      if(message.redacted)Object.assign(message,{body:'Message removed.',reactions:[]});
      if(previous&&!refreshing&&JSON.stringify(previous.messageState)===JSON.stringify(message))return;
      const row=rowFor(message);row.threadPageCursor=previous?previous.threadPageCursor:cursor;
      if(previous&&previous.messageState.ts===message.ts)previous.replaceWith(row);
      else{
        previous?.remove();
        const after=[...list.children].find(item=>(item.messageState?.ts||0)>(message.ts||0));
        list.insertBefore(row,after||null);
      }
      records.set(key,message);
      rendered.set(key,row);
    }
    function captureAnchor(){
      const edge=list.getBoundingClientRect().top;
      const row=[...list.children].find(item=>item.getBoundingClientRect().bottom>edge);
      return row?{id:row.dataset.eventId,top:row.getBoundingClientRect().top}:null;
    }
    function restoreAnchor(anchor){
      const row=anchor&&[...list.children].find(item=>item.dataset.eventId===anchor.id);
      if(row)list.scrollTop+=row.getBoundingClientRect().top-anchor.top;
    }
    host.receiveMessages=incoming=>{
      if(!active())return;
      const replies=incoming.filter(m=>m?.event_id&&m.thread_root===root&&!records.has(m.event_id));
      if(!replies.length)return;
      if(olderPage){latest.hidden=false;latest.textContent='Read latest replies';return;}
      const following=atLatest(),anchor=following?null:captureAnchor();
      let added=0;
      for(const m of replies){
        if(records.has(m.event_id))continue;
        insertReply(m);
        added++;
      }
      if(following)list.scrollTop=list.scrollHeight;
      else{newReplies+=added;restoreAnchor(anchor);}
      updateLatest(following);status.textContent=added+(added===1?' new thread reply.':' new thread replies.');
    };
    async function load(refreshing=false){if(busy || (!refreshing && loaded && !next))return;busy=true;pendingReactions=new Map();more.disabled=true;refresh.disabled=true;status.textContent='Reading thread…';
      try{const cursor=refreshing?null:next;const page=await services.commsThread(network.guild_id,room.room_id,root,cursor,network.user_id);if(!active())return;if(!Array.isArray(page?.messages))throw Error('Thread messages were not returned.');if(!refreshing && page.next_batch && (page.next_batch===next || cursors.has(page.next_batch)))throw Error('Thread history did not advance. Refresh the thread.');const follow=!loaded||(refreshing&&atLatest());
        const anchor=follow?null:captureAnchor();
        if(refreshing)cursors.clear();
        const resetPage=refreshing&&olderPage;
        if(resetPage){olderPage=false;list.replaceChildren();records.clear();rendered.clear();restoreSource=null;}
        for(const message of page.messages){
          if(!message?.event_id)continue;
          if(pendingReactions.has(message.event_id))message.reactions=pendingReactions.get(message.event_id);
          insertReply(message,refreshing,cursor);
        }
        next=page.next_batch||null;if(next)cursors.add(next);loaded=true;
        if(follow||resetPage)list.scrollTop=list.scrollHeight;
        else restoreAnchor(anchor);
        const readingLatest=resetPage&&document.activeElement===latest;
        updateLatest(atLatest());
        if(readingLatest)list.focus({preventScroll:true});
        status.textContent=records.size+(records.size===1?' reply loaded':' replies loaded')+(next?' · Older replies available.':'.');more.textContent='Load older replies';
        if(restoreSource){
          const row=restoreSource.id===root?parent:rendered.get(restoreSource.id);
          if(row)window.ConsoleMessageReturn.focus(row,restoreSource,row===parent?null:list);
          else status.textContent='The linked reply is no longer on this page.';
          restoreSource=null;
        }
      }
      catch(e){if(active()){status.textContent=String(e.message||e);if(olderPage)updateLatest(false);}}
      finally{busy=false;pendingReactions=null;if(active()){more.disabled=loaded && !next;refresh.disabled=false;}}
    }
    if(linkedWarning&&message.event_id!==root){
      // Room context confirms this reply, but supplies no thread pagination cursor.
      // Keep it readable until the player explicitly opens the latest thread page.
      insertReply(message);
      loaded=true;olderPage=true;more.disabled=true;
      status.textContent='Showing the linked raid warning.';
      updateLatest(false);
      const row=rendered.get(message.event_id);
      row.classList.add('linked-message');row.tabIndex=-1;row.focus({preventScroll:true});
    }else{
      if(linkedWarning){parent.tabIndex=-1;parent.focus({preventScroll:true});}
      load();
    }
    return entry;
  };
})();
