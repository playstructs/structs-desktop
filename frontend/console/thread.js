(function(){
  'use strict';
  window.ConsoleThread=({node,button,services,host,network,room,message,current,inspect,facts,messageChanges,resumeDraft=false,returnFocus=null})=>{
    const token={};host.threadToken=token;host.hidden=false;host.replaceChildren();
    const active=()=>current() && host.threadToken===token && !host.hidden;
    const root=message.thread_root || message.event_id;
    const opener=returnFocus||document.activeElement;
    const header=node('header'),close=button('Close thread',()=>{
      host.hidden=true;host.threadToken=null;
      if(opener?.isConnected)opener.focus({preventScroll:true});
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
    host.append(parent);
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
      const rally=original?.ping?.kind==='rally'&&window.ConsoleRallyObject&&/^2-\d{1,9}$/.test(original.ping.raid?.planet||'');
      const power=window.ConsoleIsStationPowerRequest?.(original?.ping);
      if(rally||power){
        const expanded=parent.querySelector('details')?.open||false;
        const subject=rally?'Defend planet '+original.ping.raid.planet:'Power request · '+original.ping.subject.id;
        const details=node('details'),summary=node('summary',(sender?sender+' · ':'')+subject);
        const message={...original,body:text};
        details.open=expanded;
        details.append(summary);
        if(text&&!(rally?window.ConsoleHasRallyFallback(message):window.ConsoleHasPowerRequestFallback(message))){
          details.append(window.ConsoleMessageText?window.ConsoleMessageText({node,services,text,current:active}):node('p',text));
        }
        const context={node,button,services,inspect,facts,current:()=>active()&&parent.contains(details)};
        details.append(rally?window.ConsoleRallyObject({...context,message,network,room}):window.ConsoleObjectSummary({...context,ping:original.ping,requestReply:powerReply(original)}));
        const href=window.ConsoleMessageLink?.(network.guild_id,room.room_id,root);
        if(power&&href){const link=node('a','View original message');link.href=href;details.append(link);}
        parent.replaceChildren(details);
        return;
      }
      const label=text?(sender?sender+': ':'')+text:'Thread '+root;
      const href=window.ConsoleMessageLink?.(network.guild_id,room.room_id,root);
      if(href){
        const link=node('a',label);link.href=href;link.title='View original message';parent.replaceChildren(link);
      }else parent.textContent=label;
    }
    paintParent();
    if(!original&&services.commsContext){
      services.commsContext(network.guild_id,room.room_id,root).then(result=>{
        if(!active()||result?.room_id!==room.room_id||result.event_id!==root)return;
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
    let next=null,loaded=false,busy=false;const records=new Map(),cursors=new Set();
    list.tabIndex=0;list.setAttribute('aria-label','Thread replies');
    const atLatest=()=>list.scrollHeight-list.scrollTop-list.clientHeight<=24;
    let newReplies=0;
    const latest=button('Latest reply',()=>{list.scrollTop=list.scrollHeight;updateLatest(true);list.focus({preventScroll:true});});
    function updateLatest(following){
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
    if(resumeDraft)composer.querySelector('textarea:not(:disabled)')?.focus({preventScroll:true});
    function rowFor(m){const row=node('li');row.dataset.eventId=m.event_id || '';row.messageState=m;if(m.redacted){row.append(node('p','Message removed.'));return row;}const identity=node('div',null,'message-identity');if(window.ConsolePortrait)identity.append(window.ConsolePortrait(node,m.pfp_attrs));identity.append(node('strong',m.sender_name||m.sender),node('time',Number.isFinite(m.ts)?new Date(m.ts).toLocaleString():'Time not recorded'));if(m.mentions_me)identity.append(node('small','Mentioned you','mention-label'));row.append(identity);if(m.reply_to)row.append(window.ConsoleReplyQuote({node,message:m,network,room,messageChanges:messageChanges||changes}));if(!window.ConsoleHasRallyFallback?.(m)&&!window.ConsoleHasPowerRequestFallback?.(m))row.append(window.ConsoleMessageText?window.ConsoleMessageText({node,services,text:m.body,current:active}):node('p',m.body,'message-body'));if(m.kind==='image'&&window.ConsoleMessageMedia)row.append(window.ConsoleMessageMedia({node,button,services,inspect,message:m,network,current:active}));if(m.edited)row.append(node('small','Edited','message-edited'));if(m.ping?.kind==='rally'&&window.ConsoleRallyObject)row.append(window.ConsoleRallyObject({node,button,services,inspect,facts,message:m,network,room,current:active}));else if(m.ping && window.ConsoleObjectSummary)row.append(window.ConsoleObjectSummary({node,button,services,inspect,facts,ping:m.ping,current:active,requestReply:powerReply(m)}));if((m.work||m.sim)&&window.ConsoleSharedResults)row.append(window.ConsoleSharedResults({node,button,services,inspect,message:m,network,room,current:active}));const actions=node('div',null,'message-tools');
      if(entry&&m.event_id&&m.sender){
        const reply=button('Reply',()=>entry.reply(m));
        reply.setAttribute('aria-label','Reply to '+(m.sender_name||m.sender));
        actions.append(reply);
      }
      if(window.ConsoleReactions)actions.append(window.ConsoleReactions({node,button,services,message:m,network,room,current:active}));if(window.ConsoleMessageActions)actions.append(window.ConsoleMessageActions({node,button,services,message:m,network,room,current:active,onRemoved:()=>{row.replaceChildren(node('strong',m.sender_name || m.sender),node('p','Message removed.'));}}));row.append(actions);return row;}
    const rendered=new Map();
    function insertReply(message,refreshing=false){
      const key=message.event_id,previous=rendered.get(key);
      message={...message,...messageChanges?.get(key),...changes.get(key)};
      if(previous?.messageState.redacted)message.redacted=true;
      entry?.updateReply(key,message);
      if(message.redacted)Object.assign(message,{body:'Message removed.',reactions:[]});
      if(previous&&!refreshing&&JSON.stringify(previous.messageState)===JSON.stringify(message))return;
      const row=rowFor(message);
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
      try{const page=await services.commsThread(network.guild_id,room.room_id,root,refreshing?null:next);if(!active())return;if(!Array.isArray(page?.messages))throw Error('Thread messages were not returned.');if(!refreshing && page.next_batch && (page.next_batch===next || cursors.has(page.next_batch)))throw Error('Thread history did not advance. Refresh the thread.');const follow=!loaded||(refreshing&&atLatest());
        const anchor=follow?null:captureAnchor();
        if(refreshing)cursors.clear();
        for(const message of page.messages){
          if(!message?.event_id)continue;
          if(pendingReactions.has(message.event_id))message.reactions=pendingReactions.get(message.event_id);
          insertReply(message,refreshing);
        }
        next=page.next_batch||null;if(next)cursors.add(next);loaded=true;
        if(follow)list.scrollTop=list.scrollHeight;
        else restoreAnchor(anchor);
        updateLatest(atLatest());
        status.textContent=records.size+(records.size===1?' reply loaded':' replies loaded')+(next?' · Older replies available.':'.');more.textContent='Load older replies';}
      catch(e){if(active())status.textContent=String(e.message || e);}
      finally{busy=false;pendingReactions=null;if(active()){more.disabled=loaded && !next;refresh.disabled=false;}}
    }
    load();
    return entry;
  };
})();
