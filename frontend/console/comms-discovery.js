(function(){
  'use strict';
  window.ConsoleCommsDiscovery=({network,profile,services,node,button,inspect,current,initialServer='',directoryName})=>
    inspect(directoryName?'Conversations · '+directoryName:'Find conversations',(body,visible)=>{
      const active=()=>visible()&&current();
      let mode=initialServer?'browse':'invites',server=initialServer,query='',serial=0,next=null;
      const seen=new Set(),cursors=new Set();
      const directory=node('div',null,'conversation-directory'),tabs=node('div',null,'actions');
      const form=node('form',null,'discovery-search'),search=node('input'),address=node('input'),servers=node('datalist');
      search.type='search';search.placeholder='Search channel names';search.setAttribute('aria-label','Search public channels');
      address.placeholder='Home directory or server name';address.setAttribute('aria-label','Directory server');address.value=server;
      servers.id='comms-directory-servers';address.setAttribute('list',servers.id);
      const submit=button('Search',()=>{});submit.type='submit';
      if(directoryName)form.append(node('small',initialServer),search,submit);
      else form.append(search,address,servers,submit);
      form.onsubmit=event=>{
        event.preventDefault();query=search.value.trim();server=directoryName?initialServer:address.value.trim();load();
      };
      if(!directoryName){
        for(const [key,label] of [['invites','Invitations'],['browse','Public channels']]){
          const tab=button(label,()=>{if(mode!==key){mode=key;load();}});
          tab.dataset.mode=key;tabs.append(tab);
        }
        services.commsServers().then(result=>{
          if(!active()||!Array.isArray(result?.servers))return;
          for(const entry of result.servers){
            const option=node('option');option.value=entry.server;option.label=entry.name||entry.guild_id;servers.append(option);
          }
        }).catch(()=>{});
      }
      function accountIdentity(){
        const identity=node('div',null,'directory-identity'),text=node('div');
        const owner=profile?.user_id&&profile.user_id===network.user_id?profile:null;
        if(owner?.pfp_attrs&&window.ConsolePortrait)identity.append(window.ConsolePortrait(node,owner.pfp_attrs));
        text.append(node('strong',owner?.display_name||network.guild_name||network.guild_id));
        if(network.user_id)text.append(node('small',network.user_id));
        identity.append(text);return identity;
      }
      const status=node('p'),notice=node('p',null,'muted'),list=node('div');
      status.tabIndex=-1;
      status.setAttribute('role','status');
      const more=button('Load more channels',()=>load(true)),retry=button('Retry',()=>load(next!==null));
      directory.append(accountIdentity(),tabs,form,status,notice,list,more,retry);
      body.replaceChildren(directory);

      function openRoom(room){
        const link=node('a','Open conversation');
        link.href='#comms/'+encodeURIComponent(network.guild_id)+'/'+encodeURIComponent(room.room_id);
        link.onclick=()=>body.closest('dialog')?.close();return link;
      }

      function addRoom(room){
        const row=node('section',null,'discovery-room'),info=node('div'),name=node('h3',room.name||room.room_id);
        name.tabIndex=-1;
        info.append(name,node('small',room.canonical_alias||room.room_id));
        if(room.topic)info.append(node('p',room.topic));
        if(mode==='invites'&&room.invited_by)info.append(node('p','Invited by '+room.invited_by));
        if(Number.isFinite(room.members))info.append(node('small',room.members===1?'1 member':room.members+' members'));
        if(room.encrypted)info.append(node('p','This client cannot read encrypted messages.'));
        const actions=node('div',null,'actions');
        if(room.joined)actions.append(openRoom(room));
        else{
          const join=button(room.invited?'Review invitation':'Join…',()=>review(room,'join',join));
          actions.append(join);
          if(room.invited){
            const decline=button('Decline invitation',()=>review(room,'decline',decline));
            actions.append(decline);
          }
        }
        row.append(info,actions);list.append(row);return name;
      }

      async function load(append=false){
        if(!active()||(append&&(more.disabled||!next)))return;
        const token=++serial,cursor=append?next:null;
        if(!append){
          list.replaceChildren();seen.clear();cursors.clear();next=null;notice.hidden=true;
        }
        for(const tab of tabs.children)tab.setAttribute('aria-pressed',String(tab.dataset.mode===mode));
        form.hidden=mode!=='browse';
        retry.hidden=true;more.disabled=true;more.hidden=!append;
        status.textContent=append?'Reading more channels…':mode==='invites'?'Reading invitations…':'Searching channels…';
        try{
          const result=mode==='invites'?await services.commsRooms(network.guild_id):
            await services.commsBrowse(network.guild_id,query,server,cursor);
          if(!active()||token!==serial)return;
          if(result?.guild_id!==network.guild_id||!Array.isArray(result.rooms)||
            (mode==='browse'&&result.server!==undefined&&(result.server||'')!==server))
            throw Error('Conversation list could not be verified.');
          let first;
          for(const room of result.rooms){
            if(!room.room_id||seen.has(room.room_id)||room.superseded||room.sim_match||room.system||
              (mode==='invites'&&(!room.invited||room.joined)))continue;
            seen.add(room.room_id);const name=addRoom(room);first??=name;
          }
          if(cursor)cursors.add(cursor);
          const offered=mode==='browse'&&typeof result.next_batch==='string'?result.next_batch:null;
          next=offered&&!cursors.has(offered)?offered:null;
          more.hidden=!next;more.disabled=false;
          const noun=mode==='invites'?'invitation':'channel';
          status.textContent=seen.size?seen.size+' '+noun+(seen.size===1?'':'s')+' shown':
            mode==='invites'?'No pending invitations.':next?'No matching channels on this page.':'No channels found.';
          if(result.directory_available===false){
            notice.textContent='Directory access was declined. Results cover known public guild channels.';notice.hidden=false;
          }else if(offered&&!next){
            notice.textContent='The directory returned a page already read.';notice.hidden=false;
          }
          if(append&&body.contains(directory)&&(!document.activeElement||document.activeElement===more||document.activeElement===document.body))
            (first||(!more.hidden?more:status)).focus({preventScroll:!first});
        }catch(error){
          if(!active()||token!==serial)return;
          status.textContent=String(error.message||error);
          more.hidden=true;more.disabled=false;retry.hidden=false;
        }
      }
      function review(room,action,opener){
        const joining=action==='join';
        const title=node('h3',(joining?'Join ':'Decline invitation to ')+(room.name||room.room_id));
        title.tabIndex=-1;
        body.replaceChildren(title,node('p',room.canonical_alias||room.room_id),accountIdentity());
        if(room.canonical_alias)body.append(node('small',room.room_id));
        if(room.encrypted)body.append(node('p','This room uses encryption, which this client cannot read.'));
        body.append(node('p',joining?'Room members can see that you joined.':'You will need another invitation if the room is private.'));
        const result=node('p');result.setAttribute('role','status');
        const back=button('Back',()=>{body.replaceChildren(directory);opener.focus();});
        const reread=button('Read conversations',()=>{body.replaceChildren(directory);load();});
        const apply=button(joining?'Join conversation':'Decline invitation',async()=>{
          if(!active()||apply.disabled)return;
          apply.disabled=true;back.disabled=true;result.textContent=joining?'Joining…':'Declining…';
          try{
            await services.commsRoomMembership({network,room,action,server:mode==='browse'?server:null});
            if(!active())return;
            result.textContent=joining?'Joined. Room synchronization may take a moment.':'Invitation declined.';
            if(joining)body.append(openRoom(room));
          }catch(error){
            if(!active())return;
            result.textContent=String(error.message||error);
          }
          back.hidden=true;apply.hidden=true;body.append(reread);reread.focus();
        },'primary');
        body.append(back,apply,result);title.focus();
      }
      load();
    });
})();
