(function(){
 'use strict';
 window.ConsoleObjectConversation=({id,name,services,node,button,inspect,origin})=>inspect('Object conversation',async(body,current)=>{
  const status=node('p','Reading Comms accounts…');
  status.setAttribute('role','status');
  const heading=node('header',null,'object-room-heading'),title=node('div');
  const art=node('img');art.alt='';art.src=id.startsWith('2-')?'../img/briefing/planet-scan.png':'../img/journal/fleet.png';
  title.append(node('h3',name||id),node('p',id,'muted'));heading.append(art,title);body.append(heading,status);
  try{
    if(!/^(?:2|9)-\d{1,9}$/.test(id))throw Error('Object conversations are available for planets and fleets.');
    const data=await services.commsStatus(origin?.guild_id);
    if(!current())return;
    const networks=data?.networks?.filter(n=>n.logged_in&&n.user_id)||[];
    const source=origin&&networks.find(n=>n.guild_id===origin.guild_id&&n.user_id===origin.user_id);
    if(origin&&!source)throw Error('The speaking account is no longer connected.');
    if(!networks.length){
      status.textContent='Connect a Comms account to open this conversation.';
      const link=node('a','Open Comms');link.href='#comms';body.append(link);return;
    }
    const choice=node('select'),content=node('section');
    if(source){
      body.append(node('p','Speaking as '+source.user_id+' · '+(source.guild_name||source.guild_id)));
    }else{
      const label=node('label','Comms account','direct-message-account');
      choice.setAttribute('aria-label','Object conversation account');
      networks.forEach(n=>{const o=node('option',(n.guild_name||n.guild_id)+' · '+n.user_id);o.value=n.guild_id;choice.append(o);});
      if(networks.some(n=>n.guild_id===data.selected))choice.value=data.selected;
      label.append(choice);body.append(label);
    }
    body.append(content);
    let serial=0,busy=false;
    async function lookup(){
      const token=++serial,network=source||networks.find(n=>n.guild_id===choice.value);
      const active=()=>current()&&token===serial;
      content.replaceChildren();status.textContent='Looking for the object conversation…';
      try{
        const room=await services.commsObjectRoom(network.guild_id,id,network.user_id);
        if(!active())return;
        if(room?.connected!==true||room.guild_id!==network.guild_id)throw Error('Comms connection changed.');
        status.textContent='';
        if(!room.room_id&&!room.can_create){content.append(node('p','The owner’s guild has not made an object conversation available.'));return;}
        if(room.alias||room.server_name){
          const address=node('dl',null,'object-room-address');
          if(room.alias)address.append(node('dt','Channel'),node('dd',room.alias));
          else address.append(node('dt','Host'),node('dd',room.server_name));
          content.append(address);
        }
        if(!room.room_id)content.append(node('p','Ask the owner’s guild to create the channel using your player identity.'));
        async function enter(){
          if(busy||!active())return;
          busy=true;open.disabled=true;choice.disabled=true;status.textContent='Opening object conversation…';
          try{
            const result=await services.openObjectConversation({network,id,room},active);
            if(!active())return;
            const route='#comms/'+encodeURIComponent(network.guild_id)+'/'+encodeURIComponent(result.room_id);
            const receipt={account:network.guild_id,actor:network.user_id,room:result.room_id,awaitingMembership:!room.joined};
            if(window.ConsoleMessageReturn?.enterObjectRoom(route,network,receipt))return;
            history.pushState({objectRoomReceipt:receipt},'',route);
            window.dispatchEvent(new Event('hashchange'));
          }catch(error){if(active()){
            status.textContent=String(error.message||error)+' Check the room again before retrying.';
            content.append(button('Check conversation',()=>{busy=false;choice.disabled=false;lookup();}));
          }}
        }
        const open=button(room.joined?'Open conversation':room.room_id?'Join conversation':'Create and join conversation',enter,'primary');
        content.append(open);
        if(source&&room.joined)await enter();
      }catch(error){if(active()){
        status.textContent='Conversation unavailable. '+String(error.message||error);content.append(button('Retry lookup',lookup));
      }}
    }
    choice.onchange=lookup;await lookup();
  }catch(error){if(current())status.textContent='Conversation unavailable. '+String(error.message||error);}
 });
})();
