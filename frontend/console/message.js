/* Shared message presentation for conversation and pinned posts. */
(function(){'use strict';window.ConsoleMessage=({node,button,services,inspect,facts,message:m,network,room,current,composer,threadHost})=>{
const row=node('li'),identity=node('div',null,'message-identity');row.dataset.eventId=m.event_id || '';row.messageState=m;if(m.redacted){row.append(node('p','Message removed.'));return row;} identity.append(node('strong',m.sender_name || m.sender),node('time',Number.isFinite(m.ts)?new Date(m.ts).toLocaleString():'Time not recorded'));row.append(identity);if(m.reply_to)row.append(node('blockquote',[m.reply_sender,m.reply_excerpt || 'Reply to '+m.reply_to].filter(Boolean).join(' · ')));row.append(node('p',m.body,'message-body'));if(m.edited)row.append(node('small','Edited'));if(m.thread_root)row.append(node('small','Thread reply'));
                if(m.ping?.kind==='rally'&&window.ConsoleRallyObject)row.append(window.ConsoleRallyObject({node,button,services,inspect,facts,message:m,network,current}));
                else if(m.ping && window.ConsoleObjectSummary)row.append(window.ConsoleObjectSummary({node,button,services,ping:m.ping,current}));
                const objects=['work','sim'].filter(k=>m[k]);if(objects.length){const details=node('details');details.append(node('summary','Shared object · '+objects.join(', ')),node('pre',JSON.stringify(Object.fromEntries(objects.map(k=>[k,m[k]])),null,2)));row.append(details);}
                if(window.ConsoleReactions)row.append(window.ConsoleReactions({node,button,services,inspect,facts,message:m,network,room,current}));
                if(composer && m.event_id && m.sender)row.append(button('Reply',()=>composer.reply(m)));
                if(m.event_id)row.append(button('Thread',()=>window.ConsoleThread({node,button,services,host:threadHost,network,room,message:m,current,inspect,facts})));
                if(window.ConsoleMessageActions)row.append(window.ConsoleMessageActions({node,button,services,inspect,facts,message:m,network,room,current,onRemoved:()=>{row.replaceChildren(node('strong',m.sender_name || m.sender),node('p','Message removed.'));}}));
return row;
};})();
