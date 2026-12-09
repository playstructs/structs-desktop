/* New Comms workspace. Native Matrix services; no legacy chat renderer. */
(function(){
  'use strict';
  window.ConsoleComms=async({host,services,node,button,current})=>{
    host.replaceChildren();const header=node('header',null,'workspace-header'),intro=node('div');intro.append(node('h1','Comms'),node('p','Guild channels and direct conversations','muted'));const reload=button('Refresh',()=>{++networkSerial;++roomSerial;window.ConsoleComms({host,services,node,button,current});});header.append(intro,reload);host.append(header);
    const status=node('p');status.setAttribute('role','status');host.append(status);
    const layout=node('div',null,'comms-layout'),rooms=node('aside'),conversation=node('section',null,'conversation');rooms.setAttribute('aria-label','Channels');layout.append(rooms,conversation);host.append(layout);
    let networkSerial=0,roomSerial=0;
    status.textContent='Reading Comms…';
    try{const state=await services.commsStatus();if(!current() || !host.contains(layout))return;if(!Array.isArray(state?.networks))throw Error('Comms accounts were not returned.');
      if(!state.networks.length){status.textContent=state.error || 'No Comms network is available for this account.';return;}
      const network=node('select');network.setAttribute('aria-label','Comms network');state.networks.forEach(n=>{const option=node('option',n.guild_name || n.guild_id);option.value=n.guild_id;network.append(option);});network.value=state.networks.some(n=>n.guild_id===state.selected)?state.selected:state.networks[0].guild_id;rooms.append(network);
      const find=node('input');find.type='search';find.placeholder='Find channel';find.setAttribute('aria-label','Find channel');const list=node('div',null,'channel-list');rooms.append(find,list);
      async function loadRooms(){const serial=++networkSerial;++roomSerial;list.replaceChildren();conversation.replaceChildren();find.value='';const net=state.networks.find(n=>n.guild_id===network.value);
        if(!net.logged_in){status.textContent=(net.reason || 'Comms is not connected.')+' Refresh after connecting.';return;}
        status.textContent='Reading channels…';
        try{const result=await services.commsRooms(net.guild_id);if(!current() || serial!==networkSerial)return;if(!Array.isArray(result?.rooms))throw Error('Channels were not returned.');const joined=result.rooms.filter(r=>r.joined && !r.superseded);status.textContent='';
          let selected=null;
          function draw(){list.replaceChildren();const q=find.value.toLowerCase();joined.filter(r=>[r.name,r.room_id].join(' ').toLowerCase().includes(q)).forEach(r=>{const b=button('',()=>open(r));b.append(node('strong',r.name || r.room_id));if(r.unread)b.append(node('span',String(r.unread),'unread-count'));b.setAttribute('aria-pressed',String(selected===r.room_id));list.append(b);});if(!list.children.length)list.append(node('p',joined.length?'No channels match.':'No joined channels returned.'));}
          async function open(room){const turn=++roomSerial;selected=room.room_id;draw();conversation.replaceChildren(node('h2',room.name || room.room_id));if(room.topic)conversation.append(node('p',room.topic,'muted'));if(room.encrypted)conversation.append(node('p','Encrypted messages cannot be read by this client.'));if(room.replaced_by)conversation.append(node('p','This room has moved to '+room.replaced_by));
            const threadHost=node('aside',null,'thread-pane');threadHost.hidden=true;
            const progress=node('p','Reading messages…');progress.setAttribute('role','status');conversation.append(progress);
            try{const timeline=await services.commsTimeline(net.guild_id,room.room_id);if(!current() || serial!==networkSerial || turn!==roomSerial)return;if(!Array.isArray(timeline?.messages))throw Error('Messages were not returned.');progress.textContent='Recent conversation · Refresh to check for new messages.';
              const composerHost=node('section'),composer=window.ConsoleComposer?.({node,button,services,host:composerHost,network:net,room:timeline.room || room,current:()=>current() && serial===networkSerial && turn===roomSerial});
              const messages=node('ol',null,'comms-messages');timeline.messages.slice().sort((a,b)=>a.ts-b.ts).forEach(m=>{const row=node('li'),identity=node('div',null,'message-identity');identity.append(node('strong',m.sender_name || m.sender),node('time',Number.isFinite(m.ts)?new Date(m.ts).toLocaleString():'Time not recorded'));row.append(identity);if(m.reply_to)row.append(node('blockquote',[m.reply_sender,m.reply_excerpt || 'Reply to '+m.reply_to].filter(Boolean).join(' · ')));row.append(node('p',m.body,'message-body'));if(m.edited)row.append(node('small','Edited'));if(m.thread_root)row.append(node('small','Thread reply'));
                const objects=['ping','work','sim'].filter(k=>m[k]);if(objects.length){const details=node('details');details.append(node('summary','Shared object · '+objects.join(', ')),node('pre',JSON.stringify(Object.fromEntries(objects.map(k=>[k,m[k]])),null,2)));row.append(details);}
                if(window.ConsoleReactions)row.append(window.ConsoleReactions({node,button,services,message:m,network:net,room:timeline.room || room,current:()=>current() && serial===networkSerial && turn===roomSerial}));
                if(composer && m.event_id && m.sender)row.append(button('Reply',()=>composer.reply(m)));
                if(m.event_id)row.append(button('Thread',()=>window.ConsoleThread({node,button,services,host:threadHost,network:net,room:timeline.room || room,message:m,current:()=>current() && serial===networkSerial && turn===roomSerial})));
                if(window.ConsoleMessageActions)row.append(window.ConsoleMessageActions({node,button,services,message:m,network:net,room:timeline.room || room,current:()=>current() && serial===networkSerial && turn===roomSerial,onRemoved:()=>{row.replaceChildren(node('strong',m.sender_name || m.sender),node('p','Message removed.'));}}));
                messages.append(row);
              });const split=node('div',null,'conversation-split'),channel=node('div');channel.append(messages,composerHost);split.append(channel,threadHost);conversation.append(split);if(!timeline.messages.length)conversation.append(node('p','No messages returned.'));
            }catch(e){if(current() && serial===networkSerial && turn===roomSerial)progress.textContent=String(e.message || e);}
          }
          find.oninput=draw;draw();if(joined.length)await open(joined[0]);
        }catch(e){if(current() && serial===networkSerial)status.textContent=String(e.message || e);}
      }
      network.onchange=loadRooms;await loadRooms();
    }catch(e){if(current() && host.contains(layout))status.textContent=String(e.message || e);}
  };
})();
