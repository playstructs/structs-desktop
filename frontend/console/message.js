/* Shared message presentation for conversation and pinned posts. */
(function(){'use strict';
  function ordinary(message) {
    return message?.sender && (!message.kind || message.kind==='text') &&
      !message.ping && !message.work && !message.sim && !message.reply_to &&
      !message.thread_root && !message.mentions_me && !message.redacted && !message.edited && Number.isFinite(message.ts);
  }

  window.ConsoleGroupConversation = function (list) {
    let previous;
    for (const row of list.children) {
      const message=row.messageState;
      const follows=ordinary(previous) && ordinary(message) &&
        previous.sender===message.sender && message.ts>=previous.ts &&
        message.ts-previous.ts<=5*60000 &&
        new Date(message.ts).toDateString()===new Date(previous.ts).toDateString();
      row.classList.toggle('message-continuation',Boolean(follows));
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
window.ConsoleMessageContent=({node,button,services,inspect,facts,message,network,room,current,requestReply,compact=false,showThreadLabel=false})=>{
  const fragment=document.createDocumentFragment();
  const context={node,button,services,inspect,facts,message,network,room,current};
  const guildPlan=message.guild_plan&&window.StructsGuildPlanPost?.({message,network:network?.guild_id});
  if(guildPlan)fragment.append(guildPlan);
  else if(!window.ConsoleHasRallyFallback?.(message)&&!window.ConsoleHasPowerRequestFallback?.(message)&&!window.ConsoleHasRaidWarningFallback?.(message)){
    fragment.append(window.ConsoleMessageText?window.ConsoleMessageText({node,services,text:message.body,current}):node('p',message.body,'message-body'));
  }
  if(message.kind==='image'&&window.ConsoleMessageMedia)fragment.append(window.ConsoleMessageMedia(context));
  if(message.edited)fragment.append(node('small','Edited','message-edited'));
  if(showThreadLabel&&message.thread_root)fragment.append(node('small','Thread reply'));
  if(message.ping?.kind==='rally'&&window.ConsoleRallyObject)fragment.append(window.ConsoleRallyObject(context));
  else if(message.ping&&window.ConsoleObjectSummary)fragment.append(window.ConsoleObjectSummary({...context,ping:message.ping,requestReply}));
  if((message.work||message.sim)&&window.ConsoleSharedResults)fragment.append(window.ConsoleSharedResults({...context,compact}));
  return fragment;
};
window.ConsoleMessage=({node,button,services,inspect,facts,message:m,network,room,current,composer,threadHost,messageChanges})=>{
  const change=messageChanges?.get(m.event_id);
  if(change)Object.assign(m,change);
  const row=node('li'),identity=node('div',null,'message-identity');row.dataset.eventId=m.event_id || '';row.messageState=m;if(m.redacted){row.append(node('p','Message removed.'));return row;} if(window.ConsolePortrait)identity.append(window.ConsolePortrait(node,m.pfp_attrs));identity.append(node('strong',m.sender_name || m.sender),node('time',Number.isFinite(m.ts)?new Date(m.ts).toLocaleString():'Time not recorded'));if(m.mentions_me)identity.append(node('small','Mentioned you','mention-label'));row.append(identity);if(m.reply_to)row.append(window.ConsoleReplyQuote({node,message:m,network,room,messageChanges}));
  const editor=opener=>m.thread_root&&m.thread_root!==m.event_id
    ? window.ConsoleThread({node,button,services,host:threadHost,network,room,message:m,current,inspect,facts,messageChanges,returnFocus:opener||document.activeElement})
    : composer;
  const requestReply=composer&&window.ConsolePowerReply(m,editor,()=>messageChanges?.get(m.event_id),current);
  row.append(window.ConsoleMessageContent({node,button,services,inspect,facts,message:m,network,room,current,requestReply,showThreadLabel:true}));
  const actions=node('div',null,'message-tools');
  if(composer&&m.event_id&&m.sender){
    const threaded=m.thread_root&&m.thread_root!==m.event_id;
    const reply=button(threaded?'Reply in thread':'Reply',()=>editor(reply)?.reply(m));
    actions.append(reply);
  }
  if(m.event_id)actions.append(button('Thread',()=>window.ConsoleThread({node,button,services,host:threadHost,network,room,message:m,current,inspect,facts,messageChanges})));
  if(window.ConsoleReactions)actions.append(window.ConsoleReactions({node,button,services,inspect,facts,message:m,network,room,current}));
  if(window.ConsoleMessageActions)actions.append(window.ConsoleMessageActions({node,button,services,inspect,facts,message:m,network,room,current,onRemoved:()=>{row.replaceChildren(node('strong',m.sender_name||m.sender),node('p','Message removed.'));}}));
  row.append(actions);
return row;
};})();
