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

  window.ConsoleReplyQuote=({node,message,network,room})=>{
    const quote=node('blockquote');
    const excerpt=[message.reply_sender,message.reply_excerpt].filter(Boolean).join(' · ');
    const href=window.ConsoleCommsLink?.(network.guild_id,room.room_id,message.reply_to);
    if(href && href!==window.ConsoleCommsLink(network.guild_id,room.room_id)){
      const link=node('a',excerpt||'View original message');
      link.href=href;link.title='View original message';
      link.setAttribute('aria-label',excerpt?'View original message · '+excerpt:'View original message');
      quote.append(link);
    }else quote.textContent=excerpt||'Reply';
    return quote;
  };

window.ConsoleMessage=({node,button,services,inspect,facts,message:m,network,room,current,composer,threadHost})=>{
const row=node('li'),identity=node('div',null,'message-identity');row.dataset.eventId=m.event_id || '';row.messageState=m;if(m.redacted){row.append(node('p','Message removed.'));return row;} if(window.ConsolePortrait)identity.append(window.ConsolePortrait(node,m.pfp_attrs));identity.append(node('strong',m.sender_name || m.sender),node('time',Number.isFinite(m.ts)?new Date(m.ts).toLocaleString():'Time not recorded'));if(m.mentions_me)identity.append(node('small','Mentioned you','mention-label'));row.append(identity);if(m.reply_to)row.append(window.ConsoleReplyQuote({node,message:m,network,room}));row.append(window.ConsoleMessageText?window.ConsoleMessageText({node,services,text:m.body,current}):node('p',m.body,'message-body'));if(m.kind==='image'&&window.ConsoleMessageMedia)row.append(window.ConsoleMessageMedia({node,button,services,inspect,message:m,network,current}));if(m.edited)row.append(node('small','Edited','message-edited'));if(m.thread_root)row.append(node('small','Thread reply'));
                if(m.ping?.kind==='rally'&&window.ConsoleRallyObject)row.append(window.ConsoleRallyObject({node,button,services,inspect,facts,message:m,network,current}));
                else if(m.ping && window.ConsoleObjectSummary)row.append(window.ConsoleObjectSummary({node,button,services,inspect,facts,ping:m.ping,current}));
                if((m.work||m.sim)&&window.ConsoleSharedResults)row.append(window.ConsoleSharedResults({node,button,services,inspect,message:m,network,room,current}));
                if(window.ConsoleReactions)row.append(window.ConsoleReactions({node,button,services,inspect,facts,message:m,network,room,current}));
                if(composer && m.event_id && m.sender)row.append(button('Reply',()=>composer.reply(m)));
                if(m.event_id)row.append(button('Thread',()=>window.ConsoleThread({node,button,services,host:threadHost,network,room,message:m,current,inspect,facts})));
                if(window.ConsoleMessageActions)row.append(window.ConsoleMessageActions({node,button,services,inspect,facts,message:m,network,room,current,onRemoved:()=>{row.replaceChildren(node('strong',m.sender_name || m.sender),node('p','Message removed.'));}}));
return row;
};})();
