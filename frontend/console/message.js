/* Shared message presentation for conversation and pinned posts. */
(function(){'use strict';
  function ordinary(message) {
    return message?.sender && (!message.kind || message.kind==='text') &&
      !message.guild_plan && !message.ping && !message.work && !message.sim && !message.reply_to &&
      !message.thread_root && !message.mentions_me && !message.redacted && !message.edited && Number.isFinite(message.ts);
  }

  window.ConsoleGroupConversation = function (list) {
    let previous,groupStart;
    for (const row of list.children) {
      const message=row.messageState;
      const follows=ordinary(previous) && ordinary(message) &&
        previous.sender===message.sender && previous.sender_tag===message.sender_tag && previous.sender_name===message.sender_name &&
        message.ts>=previous.ts &&
        message.ts-groupStart<=5*60000 &&
        new Date(message.ts).toDateString()===new Date(previous.ts).toDateString();
      row.classList.toggle('message-continuation',Boolean(follows));
      if(!follows)groupStart=message?.ts;
      const time=row.querySelector(':scope > .message-identity > time');
      if(time?.dateTime){
        const sameDay=previous&&new Date(previous.ts).toDateString()===new Date(message.ts).toDateString();
        const label=sameDay?time.dataset.clock:time.dataset.dated;
        if(label&&time.textContent!==label)time.textContent=label;
      }
      previous=message;
    }
  };

  window.ConsoleReplyQuote=({node,message,network,room,messageChanges})=>{
    const quote=node('blockquote');
    quote.dataset.replyEventId=message.reply_to;
    const href=window.ConsoleMessageLink?.(network.guild_id,room.room_id,message.reply_to);
    const content=node(href?'a':'span');
    if(href){content.href=href;content.title='View original message';}
    quote.append(content);
    quote.updateExcerpt=change=>{
      let excerpt=message.reply_excerpt;
      if(change?.redacted)excerpt='Message removed.';
      else if(change?.edited&&typeof change.body==='string')excerpt=change.body.length>180?change.body.slice(0,180)+'…':change.body;
      const label=[message.reply_sender,excerpt].filter(Boolean).join(' · ');
      content.textContent=label||(href?'View original message':'Reply');
      if(href)content.setAttribute('aria-label',label?'View original message · '+label:'View original message');
    };
    quote.updateExcerpt(messageChanges?.get(message.reply_to));
    return quote;
  };

// Resolve the original event again when the player finishes reviewing power.
window.ConsolePowerReply=(message,editor,latest,current)=>{
  if(!window.ConsoleIsStationPowerRequest?.(message?.ping)||!message.event_id||!message.sender)return null;
  return text=>{
    const change=latest?.();
    if(!current()||message.redacted||change?.redacted)throw Error('The original request is no longer available.');
    const composer=editor();
    if(!composer?.draftRequestReply)throw Error('Replies are unavailable in this conversation.');
    return composer.draftRequestReply({...message,...change},text);
  };
};
// Use the same embedded actions in the timeline, pinned posts and threads.
window.ConsoleMessageContent=({node,button,services,inspect,facts,message,network,room,current,requestReply,inThread=false,compact=false,showThreadLabel=false})=>{
  const fragment=document.createDocumentFragment();
  const context={node,button,services,inspect,facts,message,network,room,current};
  const guildPlan=message.guild_plan&&window.StructsGuildPlanPost?.({message,network:network?.guild_id});
  if(guildPlan)fragment.append(guildPlan);
  else if(!window.ConsoleHasStatusFallback?.(message)&&!window.ConsoleHasRallyFallback?.(message)&&!window.ConsoleHasPowerRequestFallback?.(message)&&!window.ConsoleHasRaidWarningFallback?.(message)){
    fragment.append(window.ConsoleMessageText?window.ConsoleMessageText({...context,text:message.body}):node('p',message.body,'message-body'));
  }
  if(message.kind==='image'&&window.ConsoleMessageMedia)fragment.append(window.ConsoleMessageMedia(context));
  if(message.edited)fragment.append(node('small','Edited','message-edited'));
  if(showThreadLabel&&message.thread_root)fragment.append(node('small','Thread reply'));
  if(message.ping?.kind==='rally'&&window.ConsoleRallyObject)fragment.append(window.ConsoleRallyObject(context));
  else if(message.ping&&window.ConsoleObjectSummary)fragment.append(window.ConsoleObjectSummary({...context,ping:message.ping,requestReply,inThread}));
  if((message.work||message.sim)&&window.ConsoleSharedResults)fragment.append(window.ConsoleSharedResults({...context,compact}));
  return fragment;
};
const clock=new Intl.DateTimeFormat(undefined,{hour:'numeric',minute:'2-digit'});
const dated=new Intl.DateTimeFormat(undefined,{day:'numeric',month:'short',year:'numeric',hour:'numeric',minute:'2-digit'});
window.ConsoleMessageIdentity=({node,message})=>{
  const identity=node('div',null,'message-identity'),time=node('time','Time not recorded');
  if(Number.isFinite(message.ts)&&Number.isFinite(new Date(message.ts).getTime())){
    const date=new Date(message.ts);time.dateTime=date.toISOString();
    time.textContent=time.dataset.dated=dated.format(date);time.dataset.clock=clock.format(date);time.title=date.toLocaleString();
  }
  if(message.kind!=='event'&&window.ConsolePortrait)identity.append(window.ConsolePortrait(node,message.pfp_attrs));
  identity.append(node('strong',message.sender_name||message.sender));
  if(message.sender_tag)identity.append(node('span','['+message.sender_tag+']','message-guild-tag'));
  identity.append(time);
  if(message.mentions_me)identity.append(node('small','Mentioned you','mention-label'));
  return identity;
};
window.ConsoleMessageTools=({row,actions,node,button,services,inspect,facts,message,network,room,current})=>{
  const feedback=node('div',null,'message-feedback');
  if(window.ConsoleReactions){
    actions.append(window.ConsoleReactions({node,button,services,message,network,room,current,feedback}));
  }
  const player=message.player_id,authorName=message.sender_name||message.sender;
  if(inspect&&window.ConsolePlayerOverview&&/^1-\d{1,9}$/.test(player)){
    actions.append(button('Inspect player',()=>{
      if(!current()||!row.isConnected)return;
      inspect(authorName||player,(body,visible)=>window.ConsolePlayerOverview({
        host:body,player,services,node,button,inspect,facts,network,current:()=>current()&&visible()
      }));
    }));
  }
  if(window.ConsoleMessageActions)actions.append(window.ConsoleMessageActions({node,button,services,message,network,room,current,inline:true,onRemoved:()=>{
    row.replaceChildren(node('strong',message.sender_name||message.sender),node('p','Message removed.'));
    if(row.parentElement?.classList.contains('comms-messages'))window.ConsoleGroupConversation(row.parentElement);
  }}));
  row.append(feedback);
  if(!actions.querySelector(':scope > button,.message-actions button,.message-reactions > details:not([hidden])'))return;
  const disclosure=node('details',null,'message-command'),toggle=node('summary','•••');
  const author=message.sender_name||message.sender||'unknown sender',when=row.querySelector('.message-identity time')?.title;
  toggle.setAttribute('aria-label','Actions for message from '+author+(when?' · '+when:''));
  const shortcuts=new Map();
  for(const action of actions.querySelectorAll(':scope > button[data-shortcut]')){
    const key=action.dataset.shortcut;shortcuts.set(key,action);
    action.setAttribute('aria-keyshortcuts',key.toUpperCase());action.title=action.textContent+' ('+key.toUpperCase()+')';
  }
  toggle.title=['Message actions',...[...shortcuts].map(([key,action])=>key.toUpperCase()+' · '+action.textContent)].join('  ');
  disclosure.append(toggle,actions);row.append(disclosure);
  disclosure.onkeydown=event=>{
    if(event.target===toggle&&!event.altKey&&!event.ctrlKey&&!event.metaKey&&!event.shiftKey&&!event.isComposing){
      const action=shortcuts.get(event.key);
      if(action&&!event.repeat){event.preventDefault();event.stopPropagation();action.click();return;}
    }
    if(event.key==='Escape'&&disclosure.open){
      event.stopPropagation();event.preventDefault();disclosure.open=false;toggle.focus({preventScroll:true});
    }
  };
};
window.ConsoleMessage=({node,button,services,inspect,facts,message:m,network,room,current,composer,threadHost,messageChanges})=>{
  const change=messageChanges?.get(m.event_id);
  if(change)Object.assign(m,change);
  const row=node('li');row.dataset.eventId=m.event_id||'';row.messageState=m;
  if(m.redacted){row.append(node('p','Message removed.'));return row;}
  const identity=window.ConsoleMessageIdentity({node,message:m});
  row.append(identity);
  if(m.reply_to)row.append(window.ConsoleReplyQuote({node,message:m,network,room,messageChanges}));
  const editor=source=>m.thread_root&&m.thread_root!==m.event_id
    ? window.ConsoleThread({node,button,services,host:threadHost,network,room,message:m,current,inspect,facts,messageChanges,returnFocus:source||document.activeElement})
    : composer;
  const opener=control=>{
    const menu=control.closest('.message-command');
    return menu?.open?control:menu?.querySelector('summary');
  };
  const requestReply=composer&&window.ConsolePowerReply(m,editor,()=>messageChanges?.get(m.event_id),current);
  const content=window.ConsoleMessageContent({node,button,services,inspect,facts,message:m,network,room,current,requestReply,showThreadLabel:true});
  if(m.kind==='event'&&!m.reply_to&&content.childElementCount===1&&content.firstElementChild.matches('.message-body')){
    row.classList.add('room-event');
    identity.insertBefore(content,identity.querySelector('time'));
  }else row.append(content);
  const actions=node('div',null,'message-tools');
  if(composer&&m.event_id&&m.sender){
    const threaded=m.thread_root&&m.thread_root!==m.event_id;
    const reply=button(threaded?'Reply in thread':'Reply',()=>editor(opener(reply))?.reply(m));
    reply.dataset.shortcut='r';actions.append(reply);
  }
  if(m.event_id){
    const thread=button('Thread',()=>window.ConsoleThread({node,button,services,host:threadHost,network,room,message:m,current,inspect,facts,messageChanges,returnFocus:opener(thread)}));
    thread.dataset.shortcut='t';actions.append(thread);
  }
  window.ConsoleMessageTools({row,actions,node,button,services,inspect,facts,message:m,network,room,current});
return row;
};})();
