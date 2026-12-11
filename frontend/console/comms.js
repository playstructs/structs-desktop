/* New Comms workspace. Native Matrix services; no legacy chat renderer. */
(function(){
  'use strict';
  const roomHash=(guild,room,event)=>'#comms/'+encodeURIComponent(guild)+(room?'/'+encodeURIComponent(room):'')+((room && /^\$[!-~]{1,254}$/.test(event))?'/event/'+encodeURIComponent(event):'');
  window.ConsoleCommsLink=roomHash;
  window.ConsoleMessageLink=(guild,room,event)=>{
    const href=roomHash(guild,room,event);
    return href!==roomHash(guild,room)?href:null;
  };
  // Browser history holds only a key. Queries stay in this window, and messages are read fresh on return.
  const recentSearches=new Map();
  function rememberSearch(search){
    if(recentSearches.size>=20)recentSearches.delete(recentSearches.keys().next().value);
    const key=Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
    recentSearches.set(key,search);
    return key;
  }
  function requestedRoom(){
    if(!location.hash.startsWith('#comms/'))return {};
    const parts=location.hash.slice(7).split('/');
    const thread=parts.length===5&&parts[2]==='event'&&parts[4]==='thread';
    const mentions=parts.length===4&&parts[2]==='mentions';
    const power=parts.length===7&&parts[2]==='event'&&parts[4]==='power';
    const warning=parts.length===6&&parts[2]==='event'&&['warning','thread-warning'].includes(parts[4]);
    if(parts.some(p=>!p)||(parts.length>2&&!(parts.length===4&&parts[2]==='event')&&!mentions&&!power&&!warning&&!thread))
      throw Error('Invalid conversation link.');
    let values;
    try{values=parts.map(decodeURIComponent);}catch{throw Error('Invalid conversation link.');}
    if(values.some(v=>v.length>1024||/[\x00-\x1f\x7f]/.test(v)))throw Error('Invalid conversation link.');
    const [guild,room,,event,,station,actor]=values;
    if(mentions){
      if(!/^(?:0|1|2|3|4|5|6|9|10|11)-\d{1,9}$/.test(event))throw Error('Invalid object mention link.');
      return {guild,room,mentions:event};
    }
    if(event&&!/^\$[!-~]{1,254}$/.test(event))throw Error('Invalid message link.');
    if(power&&(!/^4-\d{1,9}$/.test(station)||!/^@[^\s:]+:[^\s]+$/.test(actor)||actor.length>255))
      throw Error('Invalid power request link.');
    if(warning&&(!/^@[^\s:]+:[^\s]+$/.test(station)||station.length>255))throw Error('Invalid raid warning account.');
    return {guild,room,event,thread,warningActor:warning?station:null,warningInThread:warning&&parts[4]==='thread-warning',power:power?{station,actor}:null};
  }

  window.ConsoleComms=async({host,services,node,button,inspect,facts,current,onSpeaker})=>{
    host.consoleCleanup?.();let disposed=false,stopUpdates=null,activeGuild=null,activeUser=null,activeRoom=null,messageChanges=new Map(),reloadRoom=null,activeComposer=null,refreshMentions=null,receiveTimeline=null,receiveRooms=null,receiveRoom=null,refreshDrafts=null;host.classList.add('comms-workspace');host.consoleCleanup=()=>{disposed=true;onSpeaker?.(null);window.StructsViewedRoom?.(null);window.removeEventListener('console-room-draft',draftChanged);window.removeEventListener('storage',draftChanged);stopUpdates?.();host.classList.remove('comms-workspace');};
    function draftChanged(event){refreshDrafts?.(event.type==='storage'?event.key:event.detail);}
    window.addEventListener('console-room-draft',draftChanged);
    window.addEventListener('storage',draftChanged);
    const isCurrent=current;current=()=>!disposed && isCurrent();
    let networkSerial=0,roomSerial=0,awaitingSession=false,stateSequence=-1;
    let clearDirectory=null,sessionSnapshot=null,returnPending=true;
    host.replaceChildren();const header=node('header',null,'workspace-header'),intro=node('div');const title=node('h1'),compactRoom=node('span',null,'compact-room-name');title.append(node('span','Comms','comms-title'),compactRoom);intro.append(title);const reload=button('Refresh',()=>{++networkSerial;++roomSerial;window.ConsoleComms({host,services,node,button,inspect,facts,onSpeaker,current:isCurrent});});reload.className='comms-refresh';header.append(intro,reload);host.append(header);
    const status=node('p');status.setAttribute('role','status');host.append(status);
    const discussion=/^#comms\/object\/((?:2|9)-\d{1,9})(?:\?([^#]*))?$/.exec(location.hash);
    const direct=/^#comms\/player\/(1-\d{1,9})$/.exec(location.hash);
    if(discussion||direct){
      const back=node('a','All conversations');back.href='#comms';header.append(back);
      const panel=node('section',null,'object-conversation-lookup');host.append(panel);
      const context={services,node,button,inspect:(_,render)=>render(panel,()=>current()&&host.contains(panel))};
      if(direct)return window.ConsoleDirectMessage({...context,player:direct[1],name:'Direct conversation'});
      const id=discussion[1],kind=id.startsWith('2-')?'Planet':'Fleet';
      const query=new URLSearchParams(discussion[2]),account=query.get('account'),actor=query.get('actor');
      if(discussion[2]&&(!/^0-\d{1,9}(?:#1-\d{1,9})?$/.test(account||'')||!/^@[^\s:]+:[^\s]+$/.test(actor||''))){
        panel.append(node('p','Invalid object conversation identity.'));return;
      }
      return window.ConsoleObjectConversation({...context,id,name:kind+' conversation',
        origin:account?{guild_id:account,user_id:actor}:null});
    }
    const layout=node('div',null,'comms-layout'),rooms=node('aside'),conversation=node('section',null,'conversation');rooms.setAttribute('aria-label','Channels');layout.append(rooms,conversation);host.append(layout);
    rooms.id='comms-channel-directory';
    const channels=button('Channels',()=>setDirectory(!layout.classList.contains('show-channels')));
    channels.className='channel-switch';
    channels.setAttribute('aria-controls',rooms.id);
    channels.setAttribute('aria-expanded','false');
    header.insertBefore(channels,reload);
    function setDirectory(show){
      layout.classList.toggle('show-channels',show);
      channels.setAttribute('aria-expanded',String(show));
      channels.textContent=show?'Back to conversation':'Channels';
      if(show)rooms.querySelector('input[type=search]')?.focus();
      else if(channels.getClientRects().length)channels.focus();
    }
    rooms.addEventListener('keydown',event=>{
      if(event.key==='Escape' && layout.classList.contains('show-channels')){
        event.preventDefault();
        setDirectory(false);
      }
    });
    const updates=node('div',null,'comms-updates'),updateText=node('span'),updateButton=button('Read updates',()=>{updates.hidden=true;reloadRoom?.();});updates.hidden=true;updates.setAttribute('role','status');updates.append(updateText,updateButton);host.insertBefore(updates,layout);
    const syncNotice=node('p',null,'comms-sync-notice');
    syncNotice.setAttribute('role','status');host.insertBefore(syncNotice,updates);
    function syncHealth(stalled,reason){
      syncNotice.textContent=stalled?'Message updates interrupted. '+(reason||'Waiting for Matrix to reconnect.'):'';
    }
    function applySession(identity){
      if(!identity)return false;
      const different=activeUser&&identity.user_id&&identity.user_id!==activeUser;
      if(identity.capabilities?.read===false || identity.capabilities?.send===false || different){
        onSpeaker?.(null);awaitingSession=true;++networkSerial;++roomSerial;
        receiveTimeline=reloadRoom=receiveRoom=receiveRooms=refreshDrafts=refreshMentions=activeComposer=null;
        activeRoom=null;messageChanges.clear();clearDirectory?.();updates.hidden=true;syncHealth(false);
        conversation.replaceChildren(node('p','Comms connection unavailable. Open Connection to review recovery.'));
        return true;
      }
      if(awaitingSession && identity.capabilities?.read===true && identity.user_id){
        awaitingSession=false;reload.click();return true;
      }
      if(identity.phase==='stalled'||identity.phase==='live')syncHealth(identity.phase==='stalled',identity.reason);
      return false;
    }
    function applyEdit(eventId,change){
      const removed=change.redacted;
      conversation.querySelector('.room-threads')?.updateRoot(eventId);
      if(removed)refreshMentions?.();
      activeComposer?.updateReply?.(eventId,change);
      for(const quote of conversation.querySelectorAll('[data-reply-event-id]')){
        if(quote.dataset.replyEventId===eventId)quote.updateExcerpt?.(change);
      }
      host.querySelectorAll('.thread-pane').forEach(pane=>pane.receiveChange?.(removed?'matrix::redacted':'matrix::edited',{event_id:eventId,body:change.body}));
      host.querySelectorAll('[data-event-id]').forEach(row=>{
        if(row.dataset.eventId!==eventId)return;
        const message=row.messageState;
        if(removed){
          if(message)Object.assign(message,{redacted:true,body:'Message removed.',reactions:[]});
          row.replaceChildren(node('p','Message removed.'));
        }else if(message&&!message.redacted){
          Object.assign(message,{body:change.body,edited:true});
          const old=row.querySelector(':scope > .message-body');
          if(old){
            const text=old.withEditedText?.(change.body) ?? (window.ConsoleMessageText?window.ConsoleMessageText({node,services,text:change.body,current}):node('p',change.body,'message-body'));
            old.replaceWith(text);
            if(!row.querySelector('.message-edited'))text.after(node('small','Edited','message-edited'));
          }
        }
        if(row.parentElement?.classList.contains('comms-messages'))window.ConsoleGroupConversation?.(row.parentElement);
      });
    }
    if(services.watchComms)services.watchComms((name,payload)=>{
      if(!current() || !payload)return;
      if(name==='matrix::state'){
        if(Number.isSafeInteger(payload.seq)){
          if(payload.seq<stateSequence)return;
          stateSequence=payload.seq;
        }
        sessionSnapshot=payload.identities;
        if(activeGuild)applySession(sessionSnapshot?.[activeGuild]);
        return;
      }
      if(payload.guild_id!==activeGuild||awaitingSession)return;
      if(name==='matrix::rooms' && receiveRooms && Array.isArray(payload.rooms)){receiveRooms(payload.rooms);return;}
      if(name==='matrix::rooms'){updateText.textContent='Channel information changed. Refresh Comms to read it.';updateButton.hidden=true;updates.hidden=false;return;}
      if(name==='matrix::sync_health'){if(typeof payload.ok==='boolean')syncHealth(!payload.ok,payload.reason);return;}
      conversation.querySelector('.conversation-search')?.receiveSearchChange?.(name,payload);
      if(payload.room_id!==activeRoom)return;
      if(name==='matrix::timeline' && Array.isArray(payload.messages)){conversation.querySelectorAll('.thread-pane').forEach(pane=>pane.receiveMessages?.(payload.messages));if(receiveTimeline?.(payload.messages))return;}
      if(typeof payload.event_id==='string'){
        const changes=messageChanges.get(payload.event_id) || {};
        if(name==='matrix::redacted')Object.assign(changes,{redacted:true,body:'Message removed.',reactions:[]});
        else if(!changes.redacted && name==='matrix::edited' && typeof payload.body==='string')Object.assign(changes,{body:payload.body,edited:true});
        else if(!changes.redacted && name==='matrix::reactions' && Array.isArray(payload.reactions))changes.reactions=payload.reactions;
        if(Object.keys(changes).length)messageChanges.set(payload.event_id,changes);
      }
      if(name==='matrix::reactions' && Array.isArray(payload.reactions)){host.querySelectorAll('.thread-pane').forEach(pane=>pane.receiveChange?.(name,payload));host.querySelectorAll('[data-event-id]').forEach(row=>{if(row.dataset.eventId===payload.event_id){row.querySelector('.message-reactions')?.applyReactions?.(payload.reactions);row.querySelector('.rally-responses')?.refreshIfOpen();}});return;}
      if(name==='matrix::redacted'||name==='matrix::edited'){
        const change=messageChanges.get(payload.event_id);
        if(change&&(change.redacted||typeof change.body==='string'))applyEdit(payload.event_id,change);
        return;
      }
      updateText.textContent='This conversation has updates.';updateButton.hidden=false;updates.hidden=false;
    }).then(stop=>{if(disposed)stop();else stopUpdates=stop;}).catch(e=>{if(current()){updateText.textContent=String(e.message || e)+' Refresh to check messages.';updateButton.hidden=true;updates.hidden=false;}});

    status.textContent='Reading Comms…';
    try{const requested=requestedRoom();const state=await services.commsStatus(requested.guild);if(!current() || !host.contains(layout))return;if(!Array.isArray(state?.networks))throw Error('Comms accounts were not returned.');
      if(!state.networks.length){status.textContent=state.error || 'No Comms network is available for this account.';return;}
      if(requested.guild&&!state.networks.some(n=>n.guild_id===requested.guild)){status.textContent='The Comms account in this link is unavailable.';return;}const network=node('select');network.setAttribute('aria-label','Comms network');state.networks.forEach(n=>{const option=node('option',n.guild_name || n.guild_id);option.value=n.guild_id;network.append(option);});network.value=requested.guild||(state.networks.some(n=>n.guild_id===state.selected)?state.selected:state.networks[0].guild_id);rooms.append(network);rooms.append(button('Connection',()=>window.ConsoleCommsConnection({key:network.value,services,node,button,inspect,onChanged:()=>{document.querySelector('#inspector')?.close();reload.click();}})));rooms.append(button('Find conversations',()=>{const net=state.networks.find(n=>n.guild_id===network.value);window.ConsoleCommsDiscovery({network:net,profile:state.selected===net.guild_id?state.profile:null,services,node,button,inspect,current});}));
      const find=node('input');find.type='search';find.placeholder='Find channel';find.setAttribute('aria-label','Find channel');const list=node('div',null,'channel-list');const scope=node('select');scope.setAttribute('aria-label','Conversation filter');
      for(const [value,label] of [['all','All conversations'],['unread','Unread'],['mentions','Mentions'],['direct','Direct messages'],['drafts','Drafts']]){
        const option=node('option',label);option.value=value;scope.append(option);
      }
      rooms.append(find,scope,list);
      async function loadRooms(){const serial=++networkSerial;++roomSerial;list.replaceChildren();conversation.replaceChildren();find.value='';scope.value='all';const selectedNetwork=state.networks.find(n=>n.guild_id===network.value);
        onSpeaker?.(null);
        if(requested.warningActor&&selectedNetwork.guild_id===requested.guild&&selectedNetwork.user_id!==requested.warningActor){
          status.textContent='The reading account for this raid warning has changed. Select the original account to reopen it.';
          return;
        }
        if(requested.power&&selectedNetwork.user_id!==requested.power.actor){
          status.textContent='The Comms identity for this power request has changed. Reopen the message in Comms.';
          return;
        }
        const receipt=history.state?.objectRoomReceipt;
        const reviewedRoom=receipt&&receipt.account===selectedNetwork.guild_id&&receipt.room===requested.room;
        if(reviewedRoom&&receipt.actor!==selectedNetwork.user_id){
          status.textContent='The speaking account has changed. Reopen the object conversation from the message.';
          return;
        }
        const profile=state.selected===selectedNetwork.guild_id && state.profile?.user_id===selectedNetwork.user_id ? state.profile : null;
        const net={...selectedNetwork,profile};activeGuild=net.guild_id;activeUser=net.user_id;activeRoom=null;reloadRoom=null;receiveTimeline=null;receiveRooms=null;refreshDrafts=null;updates.hidden=true;
        clearDirectory=()=>{list.replaceChildren();find.oninput=scope.onchange=null;status.textContent='';};
        awaitingSession=!net.logged_in;syncHealth(net.logged_in&&net.state==='stalled',net.reason);
        if(applySession(sessionSnapshot?.[net.guild_id]))return;
        if(!net.logged_in){if(channels.getClientRects().length)setDirectory(true);status.textContent=(net.reason || 'Comms is not connected.')+' Open Connection to sign in or review recovery.';return;}
        onSpeaker?.(net);
        status.textContent='Reading channels…';
        try{const result=await services.commsRooms(net.guild_id);if(!current() || serial!==networkSerial)return;if(!Array.isArray(result?.rooms))throw Error('Channels were not returned.');let joined=result.rooms.filter(r=>r.joined && !r.superseded);status.textContent='';
          if(result.guild_id===net.guild_id)net.rally_room_id=result.rally_room_id;
          let selected=null;
          const labels=new Map();
          let threadIndex=window.ConsoleRoomDraft?.threadIndex(net)||new Map();
          function readDraft(room){
            const roomLabel=window.ConsoleRoomDraft?.label(net,room);
            const threads=threadIndex.get(room.room_id)||[];
            const count=threads.length;
            const threadLabel=count?count+' thread '+(count===1?'reply':'replies')+(threads.some(t=>t.label==='Check send')?' · Check send':''):'';
            const label=[roomLabel,threadLabel].filter(Boolean).join(' · ');
            if(label)labels.set(room.room_id,label);
            else labels.delete(room.room_id);
          }
          joined.forEach(readDraft);
          refreshDrafts=key=>{
            if(key!==null&&!key?.startsWith('structs.console.draft.'))return;
            const changed=key===null?joined:joined.filter(r=>{
              const base=window.ConsoleRoomDraft?.key(net,r);
              return base && (key===base || key.startsWith(base.slice(0,-1)+','));
            });
            if(!changed.length)return;
            if(key===null||key!==window.ConsoleRoomDraft?.key(net,changed[0]))threadIndex=window.ConsoleRoomDraft?.threadIndex(net)||new Map();
            changed.forEach(readDraft);draw();
          };
          const duplicates=new Set();
          function indexRoomNames(){
            duplicates.clear();
            const seen=new Set();
            for(const room of joined){
              const name=room.name?.trim().toLowerCase();
              if(!name)continue;
              if(seen.has(name))duplicates.add(name);
              seen.add(name);
            }
          }
          indexRoomNames();
          function updateHeading(room){
            const name=room.name||room.canonical_alias||room.room_id,address=room.canonical_alias||room.room_id;
            const label=name!==address&&duplicates.has(name.trim().toLowerCase())?name+' · '+address:name;
            compactRoom.textContent=label;
            compactRoom.title=label;
            const heading=conversation.querySelector('.conversation-title');
            if(heading)heading.textContent=label;
          }
          function draw(){
            list.replaceChildren();
            const q=find.value.trim().toLowerCase(),filter=scope.value;
            const matches=joined.filter(r=>{
              if(filter==='drafts'&&!labels.has(r.room_id))return false;
              if(filter==='mentions'&&!r.mention||filter==='unread'&&!(r.unread>0||r.mention)||filter==='direct'&&r.section!=='direct')return false;
              return [r.name,r.canonical_alias,r.room_id].some(value=>value?.toLowerCase().includes(q));
            });
            matches.sort((a,b)=>(a.home_rank??Infinity)-(b.home_rank??Infinity));
            for(const r of matches){
              const b=button('',()=>{
                const hash=roomHash(net.guild_id,r.room_id);requested.mentions=null;
                if(location.hash!==hash)history.pushState(null,'',hash);
                else if(history.state?.commsSearch)history.replaceState(null,'',hash);
                if(layout.classList.contains('show-channels'))setDirectory(false);
                open(r,null,scope.value==='drafts'&&threadIndex.has(r.room_id));
              });
              if(r.section==='direct'){
                b.className='direct-conversation';
                if(window.ConsolePortrait)b.append(window.ConsolePortrait(node,r.pfp_attrs));
              }
              const title=r.name||r.canonical_alias||r.room_id;
              const address=r.canonical_alias||r.room_id;
              const showAddress=title!==address&&(duplicates.has(title.trim().toLowerCase())||
                (q&&address.toLowerCase().includes(q)&&!title.toLowerCase().includes(q)));
              const identity=node('span',null,'channel-identity');
              identity.append(node('strong',title));
              if(showAddress)identity.append(node('small',address));
              b.append(identity);
              if(Number.isInteger(r.home_rank))b.append(node('small','Pinned'));
              if(labels.has(r.room_id))b.append(node('small',labels.get(r.room_id),'room-draft'));
              if(r.muted)b.append(node('small','Muted'));
              if(r.mention){const mention=node('span','@','room-mention');mention.title='You were mentioned';b.append(mention);}
              if(r.unread>0)b.append(node('span',String(r.unread),'unread-count'));
              b.setAttribute('aria-label',[title,showAddress?address:'',labels.get(r.room_id),r.section==='direct'?'Direct message':'',Number.isInteger(r.home_rank)?'Pinned':'',r.muted?'Muted':'',r.mention?'You were mentioned':'',r.unread>0?r.unread+' unread':''].filter(Boolean).join(', '));
              b.setAttribute('aria-pressed',String(selected===r.room_id));list.append(b);
            }
            if(!matches.length)list.append(node('p',joined.length?'No conversations match.':'No joined channels returned.'));
          }
          function savedSearch(){
            const saved=recentSearches.get(history.state?.commsSearch);
            return saved&&saved.account===net.guild_id&&saved.actor===net.user_id?saved:null;
          }
          function backToResults(room,event){
            const saved=savedSearch();
            if(history.state?.commsResult&&saved&&saved.destination===room&&saved.event===event)
              return button('Back to search results',()=>history.back());
            return null;
          }
          function unavailable(room,event){
            conversation.replaceChildren(node('p','This conversation is unavailable or this account is no longer joined. Choose another channel.'));
            const back=backToResults(room,event);
            if(back)conversation.append(back);
          }
          receiveRooms=next=>{
            if(!current()||serial!==networkSerial)return;
            joined=next.filter(r=>r.joined&&!r.superseded);indexRoomNames();joined.forEach(readDraft);draw();
            conversation.querySelector('.conversation-search')?.refreshSearchRooms?.();
            const active=joined.find(r=>r.room_id===selected);
            if(active)updateHeading(active);
            receiveRoom?.(active);
            if(selected&&!active){++roomSerial;receiveTimeline=null;reloadRoom=null;activeRoom=null;unavailable(selected,requestedRoom().event);}
            if(!selected&&requested.guild===net.guild_id){
              const arrived=joined.find(r=>r.room_id===requested.room);
              if(arrived){setDirectory(false);open(arrived,requested.event);}
            }
          };
          async function open(room,eventId=null,showThreads=false,initialPage=null,restoring=null){if(!current()||serial!==networkSerial)return;messageChanges.clear();activeComposer=null;refreshMentions=null;receiveRoom=null;const turn=++roomSerial;receiveTimeline=null;activeRoom=room.room_id;reloadRoom=()=>{history.replaceState(null,'',roomHash(net.guild_id,room.room_id));return open(room);};updates.hidden=true;selected=room.room_id;draw();conversation.replaceChildren(node('h2',null,'conversation-title'));updateHeading(room);if(room.topic)conversation.append(node('p',room.topic,'muted'));if(room.encrypted)conversation.append(node('p','Encrypted messages cannot be read by this client.'));if(room.replaced_by)conversation.append(node('p','This room has moved to '+room.replaced_by));
            if(reviewedRoom&&receipt.room===room.room_id&&history.state?.objectRoomReceipt){
              const state={...history.state};
              delete state.objectRoomReceipt;
              history.replaceState(state,'',location.href);
            }
            const openingWarning=requested.warningActor&&requested.room===room.room_id&&requested.event===eventId;
            let source=restoring||(returnPending&&!openingWarning&&window.ConsoleMessageReturn?.source(net,room));returnPending=false;
            const saved=savedSearch();
            let restoreSearch=!source&&saved&&!history.state?.commsResult&&!eventId&&saved.origin===room.room_id?saved:null;
            let initialObject=!source&&!restoreSearch&&!eventId&&requested.room===room.room_id?requested.mentions:null;
            const backToSearch=backToResults(room.room_id,eventId);
            if(source)eventId=source.pinId||source.id;
            if(backToSearch)conversation.append(backToSearch);
            function clearSearchHistory(){
              if(history.state?.commsSearch&&!history.state.commsResult){
                const {commsSearch,commsResult,...rest}=history.state;
                history.replaceState(rest,'',location.href);
              }
            }
            function openSearchResult(destination,event,search){
              if(!net.user_id||!current()||serial!==networkSerial||turn!==roomSerial||!joined.some(r=>r.room_id===destination))return false;
              const key=rememberSearch({...search,origin:room.room_id,account:net.guild_id,actor:net.user_id,destination,event});
              history.replaceState({...history.state,commsSearch:key,commsResult:false},'',requested.mentions?location.href:roomHash(net.guild_id,room.room_id));
              history.pushState({commsSearch:key,commsResult:true},'',roomHash(net.guild_id,destination,event));
              window.dispatchEvent(new Event('hashchange'));
              return true;
            }
            const threadHost=node('aside',null,'thread-pane');threadHost.hidden=true;
            const progress=node('p',null,'conversation-progress');progress.setAttribute('role','status');conversation.append(progress);
            const roomCurrent=()=>current()&&serial===networkSerial&&turn===roomSerial;
            const timeline={room,messages:[]};
            const composerHost=node('section'),composer=window.ConsoleComposer?.({node,button,services,inspect,host:composerHost,
              completionMessages:()=>timeline.messages.map(m=>({...m,...messageChanges.get(m.event_id)})),network:net,room,current:roomCurrent});
            try{
              activeComposer=composer;
              const messages=node('ol',null,'comms-messages'),views=node('div',null,'actions'),scroll=node('div',null,'conversation-scroll');scroll.tabIndex=0;scroll.setAttribute('role','region');scroll.setAttribute('aria-label','Conversation history');let viewSerial=0;
              const atLatest=()=>scroll.scrollHeight-scroll.clientHeight-scroll.scrollTop<48;
              let newMessages=0;
              const latest=button('Jump to latest',()=>{showLatest();(composerHost.querySelector('textarea:not(:disabled)')||scroll).focus({preventScroll:true});});
              latest.className='conversation-latest';latest.hidden=true;
              function updateLatest(following){
                if(following)newMessages=0;
                latest.hidden=following||recent.getAttribute('aria-pressed')!=='true';
                latest.textContent=newMessages?newMessages+(newMessages===1?' new message':' new messages')+' · Jump to latest':'Jump to latest';
              }
              scroll.onscroll=()=>{if(recent.getAttribute('aria-pressed')==='true')updateLatest(atLatest());};
              function showLatest(){scroll.scrollTop=scroll.scrollHeight;updateLatest(true);}
              const context={node,button,services,inspect,facts,messageChanges,network:net,room:timeline.room || room,current:()=>current() && serial===networkSerial && turn===roomSerial,composer,threadHost};
              function renderMessage(message){
                return window.ConsoleMessage({...context,message});
              }
              function paint(items,group=false){messages.replaceChildren();items.slice().sort((a,b)=>a.ts-b.ts).forEach(m=>messages.append(renderMessage(m)));if(group)window.ConsoleGroupConversation?.(messages);if(!items.length)messages.append(node('li','No messages returned.'));}
              let readingPosition=null;
              function capturePosition(){
                if(atLatest())return null;
                const edge=scroll.getBoundingClientRect().top;
                const first=[...messages.children].find(row=>row.dataset.eventId&&row.getBoundingClientRect().bottom>edge);
                return {scrollTop:scroll.scrollTop,event:first?.dataset.eventId,offset:first?first.getBoundingClientRect().top-edge:0};
              }
              function restorePosition(position){
                scroll.scrollTop=position.scrollTop;
                const first=position.event&&[...messages.children].find(row=>row.dataset.eventId===position.event);
                if(first)scroll.scrollTop+=first.getBoundingClientRect().top-scroll.getBoundingClientRect().top-position.offset;
              }
              function leaveConversation(){
                if(!restoreSearch)clearSearchHistory();
                if(recent.getAttribute('aria-pressed')==='true')readingPosition=capturePosition();
              }
              function leaveMentionSearch(){
                if(!requested.mentions)return;
                requested.mentions=null;
                history.replaceState(null,'',roomHash(net.guild_id,room.room_id));
                window.ConsoleMessageReturn?.updateBack();
              }
              function showConversation(){
                leaveMentionSearch();
                clearSearchHistory();backToSearch?.remove();
                threadHost.hidden=true;
                if(eventId){eventId=null;history.replaceState(null,'',roomHash(net.guild_id,room.room_id));}
                historyHost.hidden=!historyReady;
                ++viewSerial;
                for(const view of [searchView,members,pins])view.setAttribute('aria-pressed','false');
                composerHost.hidden=false;
                recent.setAttribute('aria-pressed','true');
                recent.textContent='Conversation';
                progress.textContent='';
                paint(timeline.messages,true);
                const position=readingPosition;
                readingPosition=null;
                if(!position){showLatest();return;}
                restorePosition(position);
                updateLatest(atLatest());
              }
              const recent=button('Conversation',showConversation);
              const pins=button('Pinned messages',async()=>{leaveMentionSearch();leaveConversation();threadHost.hidden=true;historyHost.hidden=true;latest.hidden=true;const request=++viewSerial;searchView.setAttribute('aria-pressed','false');members.setAttribute('aria-pressed','false');composerHost.hidden=false;recent.setAttribute('aria-pressed','false');pins.setAttribute('aria-pressed','true');progress.textContent='Reading pinned messages…';messages.replaceChildren();
                try{const result=await services.commsPinned(net.guild_id,room.room_id);if(!context.current() || request!==viewSerial)return;if(!Array.isArray(result?.messages) || result.room_id!==room.room_id)throw Error('Pinned messages were not returned for this room.');paint(result.messages);progress.textContent=result.messages.length+(result.messages.length===1?' pinned message returned.':' pinned messages returned.');}
                catch(e){if(context.current() && request===viewSerial)progress.textContent=String(e.message || e)+' Select Pinned messages to retry.';}
              });recent.setAttribute('aria-pressed','true');pins.setAttribute('aria-pressed','false');const members=button('Members',()=>{leaveMentionSearch();leaveConversation();historyHost.hidden=true;latest.hidden=true;const request=++viewSerial;searchView.setAttribute('aria-pressed','false');recent.setAttribute('aria-pressed','false');pins.setAttribute('aria-pressed','false');members.setAttribute('aria-pressed','true');threadHost.hidden=true;composerHost.hidden=true;progress.textContent='';messages.replaceChildren();const holder=node('li');messages.append(holder);window.ConsoleMembers({node,button,services,host:holder,network:net,room,current:()=>context.current() && request===viewSerial});});const searchView=button('Search messages',()=>{leaveConversation();historyHost.hidden=true;latest.hidden=true;const request=++viewSerial;[recent,pins,members].forEach(b=>b.setAttribute('aria-pressed','false'));searchView.setAttribute('aria-pressed','true');composerHost.hidden=false;threadHost.hidden=true;progress.textContent='';messages.replaceChildren();const holder=node('li');messages.append(holder);window.ConsoleConversationSearch({...context,host:holder,joinedRoom:id=>joined.find(r=>r.room_id===id),
                initialObject,restoreSearch,openSearchResult,onNewSearch:clearSearchHistory,setAccountScope:all=>{composerHost.hidden=all;},reopenEvent:id=>open(room,id),current:()=>context.current() && request===viewSerial});restoreSearch=null;initialObject=null;});let lastMention=null;
              const mentions=button('Jump to mention',()=>{
                const switching=recent.getAttribute('aria-pressed')!=='true';
                if(switching)showConversation();
                const rows=[...messages.children].filter(row=>row.messageState?.mentions_me&&!row.messageState.redacted);
                if(!rows.length){progress.textContent='No mentions in the loaded messages. Load older messages to look further back.';return;}
                threadHost.hidden=true;
                const previous=rows.findIndex(row=>row.dataset.eventId===lastMention);
                const index=previous<=0?rows.length-1:previous-1;
                const target=rows[index];lastMention=target.dataset.eventId;
                target.tabIndex=-1;target.focus({preventScroll:true});target.scrollIntoView?.({block:'center'});
                progress.textContent='Mention '+(index+1)+' of '+rows.length+' in loaded messages.';
              });
              mentions.className='jump-mention';
              let roomMention=!!room.mention;
              function updateMentions(){
                if(!context.current())return;
                mentions.hidden=!roomMention&&!timeline.messages.some(m=>m.mentions_me&&!m.redacted&&!messageChanges.get(m.event_id)?.redacted);
              }
              refreshMentions=updateMentions;
              updateMentions();
              views.dataset.workspaceCommands='';
              views.workspaceCommands=()=>{
                if(!context.current())return null;
                const roomName=room.name||room.room_id;
                const choices=[[searchView,'Search messages'],[pins,'Open pinned messages'],[threads,'Browse room threads'],[members,'Open channel members'],[mentions,'Jump to mention'],[recent,'Open conversation'],[latest,'Jump to latest message'],[historyHost.querySelector('button'),'Load older messages']];
                const available=control=>context.current()&&control?.isConnected&&!control.disabled&&
                  !control.closest('[hidden]')&&control.getAttribute('aria-pressed')!=='true';
                return {title:roomName,items:choices.filter(([control])=>available(control))
                  .map(([control,label])=>({label,description:'Comms · '+roomName,contextAction:true,run:()=>{
                    if(!available(control))throw Error('The channel changed. Reopen Commands.');
                    return ()=>{if(available(control)){control.focus();control.click();}};
                  }}))};
              };
              for(const [control,short] of [[pins,'Pins'],[searchView,'Search']]){
                const label=control.textContent;
                control.replaceChildren(node('span',label,'room-view-label'));
                control.setAttribute('aria-label',label);control.dataset.shortLabel=short;
              }
              views.append(recent,pins,searchView,members,mentions);conversation.insertBefore(views,progress);
              let historyReady=false;
              receiveTimeline=incoming=>{
                if(!context.current())return false;const known=new Map(timeline.messages.filter(m=>m.event_id).map(m=>[m.event_id,m])),added=[];
                incoming.forEach(m=>{if(!m?.event_id)return;if(known.has(m.event_id))return;known.set(m.event_id,m);timeline.messages.push(m);added.push(m);});
                if(added.length){
                  updateMentions();
                  conversation.querySelector('.room-threads')?.receiveReplies?.(added);
                }
                if(recent.getAttribute('aria-pressed')!=='true'){
                  if(added.length){
                    newMessages+=added.length;
                    recent.textContent='Conversation · '+newMessages+' new';
                  }
                  return true;
                }
                if(added.length){
                  const position=capturePosition();
                  messages.querySelectorAll(':scope>li:not([data-event-id])').forEach(n=>n.remove());
                  for(const message of added.sort((a,b)=>a.ts-b.ts)){
                    const after=[...messages.children].find(row=>(row.messageState?.ts||0)>(message.ts||0));
                    messages.insertBefore(renderMessage(message),after||null);
                  }
                  window.ConsoleGroupConversation?.(messages);
                  if(historyReady)progress.textContent=added.length+(added.length===1?' new message received.':' new messages received.');
                  if(position){newMessages+=added.length;updateLatest(false);restorePosition(position);}
                  else showLatest();
                }
                return true;
              };
              const roomActions=node('div',null,'room-controls');const roomControls=window.ConsoleRoomControls?.({host:roomActions,services,node,button,network:net,room:timeline.room||room,current:context.current,latestEvent:()=>timeline.messages.filter(m=>typeof m.event_id==='string'&&m.event_id.startsWith('$')&&!m.pending).sort((a,b)=>(b.ts||0)-(a.ts||0))[0]?.event_id,onRooms:rooms=>receiveRooms?.(rooms),onMuted:muted=>{const entry=joined.find(r=>r.room_id===room.room_id);if(entry)entry.muted=muted;draw();}});
              const writable=r=>Boolean(r?.joined&&!r.encrypted&&!r.replaced_by&&!r.superseded);
              let directoryUpdated=false;
              receiveRoom=next=>{if(next&&context.current()){
                directoryUpdated=true;
                if(writable(next)!==writable(room)){open(next,eventId,showThreads);return;}
                roomControls?.update(next);syncMap(next);roomMention=!!next?.mention;updateMentions();}};const roomOptions=node('details',null,'room-options');
              const optionsTitle=node('summary');
              optionsTitle.setAttribute('aria-label','Room options');
              optionsTitle.append(node('span','Room ','room-options-prefix'),document.createTextNode('options'));
              const refreshRoom=button('Refresh Comms',()=>{if(context.current())reload.click();},'compact-room-refresh');
              roomOptions.append(optionsTitle,roomActions,refreshRoom);
              const threads=button('Browse room threads',()=>{
                if(!context.current())return;
                leaveConversation();
                roomOptions.open=false;
                threadHost.hidden=true;historyHost.hidden=true;latest.hidden=true;composerHost.hidden=true;
                for(const tab of [recent,pins,members,searchView])tab.setAttribute('aria-pressed','false');
                const request=++viewSerial;
                progress.textContent='';
                const holder=node('li',null,'room-threads');
                messages.replaceChildren(holder);scroll.scrollTop=0;
                const visible=()=>context.current()&&request===viewSerial;
                window.ConsoleRoomThreads({...context,host:holder,current:visible,openThread:(message,opener)=>{
                  if(visible())window.ConsoleThread({...context,current:visible,host:threadHost,message,returnFocus:opener});
                }});
              });
              threads.hidden=room.encrypted||!net.user_id;
              roomOptions.insertBefore(threads,roomActions);
              const mapControls=node('span');let mappedId;
              function syncMap(roomState){
                const id=window.StructsRoomMapId?.(roomState);
                if(mappedId===id)return;
                mappedId=id;mapControls.replaceChildren();
                if(id)window.ConsoleMapAction({host:mapControls,id,node,button,services});
                if(id)roomActions.prepend(mapControls);else mapControls.remove();
              }
              syncMap(timeline.room||room);
              if(composer && inspect && window.ConsoleObjectMessage){
                roomActions.prepend(button('Share game objects',()=>window.ConsoleObjectMessage({...context,current:context.current})));
              }
              const threadDrafts=node('section',null,'thread-drafts');
              roomOptions.append(threadDrafts);
              roomOptions.ontoggle=()=>{
                threadDrafts.replaceChildren();
                if(!roomOptions.open || !context.current())return;
                const drafts=window.ConsoleRoomDraft?.threads(net,room) || [];
                if(drafts.length)threadDrafts.append(node('h3','Unfinished thread replies'));
                for(const {root,label,excerpt} of drafts){
                  const resume=button((label==='Draft'?'Resume reply':label)+' · '+(excerpt||root),()=>{
                    if(!context.current())return;
                    roomOptions.open=false;
                    roomOptions.querySelector('summary').focus();
                    window.ConsoleThread({...context,host:threadHost,message:{thread_root:root},resumeDraft:true,returnFocus:roomOptions.querySelector('summary')});
                  });
                  threadDrafts.append(resume);
                }
              };
              if(showThreads)roomOptions.open=true;
              views.append(roomOptions);const split=node('div',null,'conversation-split'),channel=node('div',null,'conversation-channel');const historyHost=node('div',null,'conversation-history');window.ConsoleConversationHistory?.({host:historyHost,onLoaded:updateMentions,messages,timeline,services,network:net,room,node,button,render:renderMessage,current:context.current,isRecent:()=>recent.getAttribute('aria-pressed')==='true'});scroll.append(historyHost,messages);channel.append(scroll,latest,composerHost);split.append(channel,threadHost);conversation.append(split);
              split.addEventListener('click',event=>{
                if(context.current())window.ConsoleMessageReturn?.follow(event,{network:net,room,thread:threadHost,scroll,pinned:pins.getAttribute('aria-pressed')==='true'});
              });
              window.StructsViewedRoom?.(net.guild_id,room.room_id,scroll,recent);
              window.ConsoleFollowTranscriptResize?.(scroll,()=>context.current()&&recent.getAttribute('aria-pressed')==='true'&&!eventId);
              const wantedEvent=eventId,openingView=viewSerial;
              let loading=false,refreshQueued=false;
              const initialStatus=node('div',null,'conversation-loading');
              initialStatus.setAttribute('role','status');conversation.insertBefore(initialStatus,split);
              const loadPage=async()=>{
                if(loading||!roomCurrent())return;
                const refreshing=historyReady;
                loading=true;initialStatus.textContent='Reading messages…';
                try{
                  const page=initialPage||await services.commsTimeline(net.guild_id,room.room_id);
                  initialPage=null;
                  if(!roomCurrent())return;
                  if(!Array.isArray(page?.messages)||(page.room&&page.room.room_id!==room.room_id))
                    throw Error('Messages were not returned for this room.');
                  timeline.firstEvent??=page.messages.find(m=>m?.event_id?.startsWith('$'))?.event_id || null;
                  if(page.room&&!directoryUpdated&&!writable(page.room)&&writable(room)){
                    return open(page.room,eventId,showThreads,page,source);
                  }
                  if(page.room&&!directoryUpdated){roomControls?.update(page.room);syncMap(page.room);context.room=page.room;}
                  // The opening page can arrive after live events or a history page.
                  const position=recent.getAttribute('aria-pressed')==='true'?capturePosition():null;
                  const rows=new Map([...messages.children].map(row=>[row.dataset.eventId,row]));
                  const known=new Map(timeline.messages.map(m=>[m.event_id,m])),added=[];
                  for(const message of page.messages){
                    if(!message)continue;
                    const id=message.event_id,existing=id&&known.get(id);
                    const change={...messageChanges.get(id)};
                    if(existing?.edited&&!change.edited)Object.assign(change,{edited:true,body:existing.body});
                    if(message.edited&&!change.edited)Object.assign(change,{edited:true,body:message.body});
                    if(message.redacted||existing?.redacted||change.redacted)Object.assign(change,{redacted:true,body:'Message removed.',reactions:[]});
                    if(id&&(change.edited||change.redacted)){messageChanges.set(id,change);applyEdit(id,change);}
                    if(existing){
                      const merged={...existing,...message,...change};
                      if(JSON.stringify(existing)!==JSON.stringify(merged)){
                        Object.assign(existing,merged);
                        if(recent.getAttribute('aria-pressed')==='true')rows.get(id)?.replaceWith(renderMessage(existing));
                      }
                    }else{
                      Object.assign(message,change);added.push(message);
                      if(id)known.set(id,message);
                    }
                  }
                  timeline.messages.push(...added);
                  if(refreshing&&added.length){
                    threadHost.receiveMessages?.(added);
                    conversation.querySelector('.room-threads')?.receiveReplies?.(added);
                    if(position||recent.getAttribute('aria-pressed')!=='true')newMessages+=added.length;
                    if(recent.getAttribute('aria-pressed')!=='true')recent.textContent='Conversation · '+newMessages+' new';
                  }
                  historyReady=true;initialStatus.remove();updateMentions();
                  if(recent.getAttribute('aria-pressed')==='true'){
                    messages.querySelectorAll(':scope>li:not([data-event-id])').forEach(row=>row.remove());
                    for(const m of added){
                      const after=[...messages.children].find(row=>(row.messageState?.ts||0)>(m.ts||0));
                      messages.insertBefore(renderMessage(m),after||null);
                    }
                    if(!messages.children.length)messages.append(node('li','No messages returned.'));
                    window.ConsoleGroupConversation?.(messages);
                    historyHost.hidden=false;
                    if(position){restorePosition(position);updateLatest(atLatest());}else showLatest();
                  }
                  if(!refreshing&&wantedEvent&&eventId===wantedEvent&&openingView===viewSerial)await showLinkedEvent();
                }catch(error){
                  if(roomCurrent()){
                    conversation.insertBefore(initialStatus,split);
                    initialStatus.replaceChildren(node('span','Message history unavailable. '+String(error.message||error)),button('Retry conversation',loadPage));
                  }
                }finally{
                  loading=false;
                  if(refreshQueued&&roomCurrent()){refreshQueued=false;await loadPage();}
                }
              };
              reloadRoom=()=>{
                if(loading){refreshQueued=true;return;}
                return loadPage();
              };
              historyHost.hidden=true;
              if(restoreSearch||initialObject)searchView.click();
              await loadPage();
              async function showLinkedEvent(){
                const requestedEvent=eventId,request=++viewSerial;
                const power=!source&&requested.guild===net.guild_id&&requested.room===room.room_id&&requested.event===eventId?requested.power:null;
                const fromWarning=requested.warningActor===net.user_id&&requested.guild===net.guild_id&&requested.room===room.room_id&&requested.event===requestedEvent;
                let match=[...messages.children].find(row=>row.dataset.eventId===requestedEvent);
                if(source?.pinned){
                  try{
                    const result=await services.commsPinned(net.guild_id,room.room_id);
                    if(!context.current()||viewSerial!==request)return;
                    if(result.room_id===room.room_id&&result.messages?.some(m=>m.event_id===requestedEvent)){
                      historyHost.hidden=latest.hidden=true;recent.setAttribute('aria-pressed','false');pins.setAttribute('aria-pressed','true');
                      paint(result.messages);match=[...messages.children].find(row=>row.dataset.eventId===requestedEvent);
                    }
                  }catch{if(!context.current()||viewSerial!==request)return;}
                }
                if(!match||power||fromWarning){
                  historyHost.hidden=true;recent.setAttribute('aria-pressed','false');messages.replaceChildren();
                  progress.textContent='Finding the linked message…';
                  try{
                    const data=await services.commsContext(net.guild_id,room.room_id,requestedEvent,net.user_id);
                    if(!context.current()||viewSerial!==request)return;
                    if(((power||fromWarning||data?.actor!=null)&&data?.actor!==net.user_id)||data?.room_id!==room.room_id||data.event_id!==requestedEvent||!Array.isArray(data.messages)||!data.messages.some(m=>m.event_id===requestedEvent))
                      throw Error('The room did not return the linked message.');
                    const historical={...context,current:()=>context.current()&&viewSerial===request};
                    const render=message=>window.ConsoleMessage({...historical,message});
                    messages.replaceChildren(...data.messages.map(render));
                    window.ConsoleContextHistory?.({...historical,list:messages,data,render});
                    match=[...messages.children].find(row=>row.dataset.eventId===requestedEvent);
                  }catch(error){
                    if(context.current()&&viewSerial===request)progress.textContent='Linked message unavailable. '+String(error.message||error)+' Select Conversation for recent messages.';
                    return;
                  }
                }
                if(match){
                  if(source){
                    const origin=source;source=null;
                    progress.textContent=match.messageState?.redacted?'Message removed.':recent.getAttribute('aria-pressed')!=='true'&&pins.getAttribute('aria-pressed')!=='true'?'Showing earlier messages.':'';
                    const message=match.messageState;
                    if(origin.root&&message&&(message.event_id===origin.root||message.thread_root===origin.root)){
                      match.tabIndex=-1;window.ConsoleThread({...context,host:threadHost,message,restoreSource:origin,returnFocus:match});
                    }else window.ConsoleMessageReturn.focus(match,origin,scroll);
                    return;
                  }
                  match.classList.add('linked-message');match.tabIndex=-1;if(!composerHost.contains(document.activeElement))match.focus({preventScroll:true});match.scrollIntoView?.({block:'center'});
                  progress.textContent=match.messageState?.redacted?'Linked message was removed.':'Linked message';
                  const warningThread=fromWarning&&requested.warningInThread;
                  const rallyThread=requested.thread&&requested.guild===net.guild_id&&requested.room===room.room_id&&requested.event===requestedEvent;
                  if((warningThread||rallyThread)&&match.messageState&&!match.messageState.redacted){
                    const messageRoute=roomHash(net.guild_id,room.room_id,requestedEvent);
                    const actorPath=warningThread?'/'+encodeURIComponent(net.user_id):'';
                    const threadRoute=messageRoute+(warningThread?'/thread-warning':'/thread')+actorPath;
                    window.ConsoleThread({...context,host:threadHost,message:match.messageState,linkedWarning:warningThread,returnFocus:match,
                      onClose:()=>{
                        if(location.hash!==threadRoute)return;
                        requested.thread=false;requested.warningInThread=false;
                        history.replaceState(history.state,'',messageRoute+(warningThread?'/warning'+actorPath:''));
                      }
                    });
                  }
                  if(power){
                    const card=match.querySelector('.station-power-request');
                    const message=match.messageState;
                    if(message?.redacted)return;
                    if(message?.ping?.subject?.id!==power.station||!card?.reviewPowerContribution||!writable(room)){
                      progress.textContent='The linked message is unavailable for this station contribution.';
                      return;
                    }
                    requested.power=null;
                    await card.reviewPowerContribution();
                  }
                }
              }
            }catch(e){
              if(current() && serial===networkSerial && turn===roomSerial){
                receiveTimeline=null;
                progress.textContent=String(e.message || e);
                progress.append(button('Retry conversation',()=>open(room,eventId,showThreads)));
              }
            }
          }
          find.oninput=scope.onchange=draw;
          draw();
          const target=requested.guild===net.guild_id&&requested.room?joined.find(r=>r.room_id===requested.room):joined[0];
          if(!target){
            const missing=requested.guild===net.guild_id&&requested.room;
            if(missing&&reviewedRoom&&receipt.awaitingMembership){
              conversation.replaceChildren(node('p','Joined. Waiting for the channel list to update.'),button('Check channel list',loadRooms));
            }else if(missing)unavailable(requested.room,requested.event);
            if(channels.getClientRects().length&&!conversation.querySelector('button'))setDirectory(true);
            return;
          }
          const event=requested.guild===net.guild_id&&requested.room===target.room_id?requested.event:null;
          const warning=event&&requested.warningActor?(requested.warningInThread?'/thread-warning/':'/warning/')+encodeURIComponent(requested.warningActor):'';
          const hash=roomHash(net.guild_id,target.room_id,event)+(event&&requested.thread?'/thread':'')+warning+(requested.mentions?'/mentions/'+requested.mentions:'');
          if(location.hash!==hash)history.replaceState(null,'',hash);
          await open(target,event);
        }catch(e){if(current() && serial===networkSerial)status.textContent=String(e.message || e);}
      }
      network.onchange=()=>{requested.guild=network.value;requested.room=null;requested.warningActor=null;requested.power=null;requested.mentions=null;history.pushState(null,'',roomHash(network.value));loadRooms();};await loadRooms();
    }catch(e){if(current() && host.contains(layout))status.textContent=String(e.message || e);}
  };
})();
