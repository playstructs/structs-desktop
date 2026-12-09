/* Native Comms builds the challenge event from codes; this view selects its destination. */
(function(){
 'use strict';
 let active=null;
 window.ConsoleSimulatorShare=({node,button,config,result=null,addressed=null,onLive=null})=>{
  if(active?.isConnected){active.focus();return;}
  const recipient=addressed&&/^1-[0-9]{1,9}$/.test(addressed.player_id)?{player_id:addressed.player_id,name:String(addressed.name||addressed.player_id)}:null;
  const codec=window.StructsSimCode,battle=codec.encode(config),outcome=result?codec.encodeResult(result):null;
  const invoke=(cmd,args={})=>{const core=window.__TAURI__?.core;if(!core)return Promise.reject(Error('Comms is available in the desktop app.'));return core.invoke(cmd,args);};
  const origin=document.activeElement,dialog=node('dialog'),title=node('h2',onLive?'Play live':result?'Share battle result':'Share battle'),search=node('input'),list=node('div'),status=node('p'),actions=node('div',null,'actions');
  active=dialog;title.id='simulator-share-title';dialog.setAttribute('aria-labelledby',title.id);search.type='search';search.placeholder='Find a room or player';search.setAttribute('aria-label','Find a Comms destination');status.setAttribute('role','status');
  let rooms=[],guild=null,picked=null,busy=false,attempted=false;
  const post=button('Post battle',send),close=button('Cancel',()=>{if(!(onLive&&busy&&attempted))dialog.close();});post.disabled=true;
  dialog.append(title,node('p',config.seed+' · '+config.difficulty+' · '+config.units.filter(u=>u.side==='player').length+' vs '+config.units.filter(u=>u.side==='computer').length+' Structs'));
  if(onLive)dialog.append(node('p','Invite a player or open a match in a room. A room match accepts the first player to join. Both players must be ready before it starts.'));
  if(result)dialog.append(node('p','Shares this reported outcome with the battle setup. It is not a verified replay.','muted'));
  actions.append(post,close);dialog.append(search,list,status,actions);document.body.append(dialog);
  dialog.addEventListener('cancel',e=>{if(onLive&&busy&&attempted)e.preventDefault();});
  dialog.addEventListener('close',()=>{dialog.remove();if(active===dialog)active=null;if(origin?.isConnected)origin.focus();});dialog.showModal();search.focus();
  function visible(){const q=search.value.trim().toLowerCase();return rooms.filter(r=>!q||String(r.name||'').toLowerCase().includes(q)||r.player_id===q);}
  function draw(){list.replaceChildren();const rows=visible();if(!rows.some(r=>r.room_id===picked))picked=null;
   for(const room of rows){const label=node('label',null,'simulator-share-room'),radio=node('input');radio.type='radio';radio.name='simulator-destination';radio.value=room.room_id;radio.checked=picked===room.room_id;radio.disabled=busy||attempted;radio.onchange=()=>{picked=room.room_id;draw();list.querySelector('input:checked')?.focus();};label.append(radio,node('span',room.name||room.room_id),node('small',room.player_id||room.section||'Room'));list.append(label);}
   if(!rows.length)list.append(node('p',rooms.length?'No matching destinations.':'No available Comms destinations.'));
   const room=rooms.find(r=>r.room_id===picked);post.textContent=room?(onLive?(room.player_id?'Invite ':'Open in '):room.addressed?'Send to ':'Post to ')+(room.name||room.room_id):'Post battle';post.disabled=!room||busy||attempted;
  }
  async function load(){status.textContent='Reading Comms destinations…';try{const response=await invoke('matrix_sim_rooms');if(!dialog.isConnected)return;guild=response.guild_id;rooms=response.rooms||[];if(recipient){rooms=[{room_id:'player:'+recipient.player_id,name:recipient.name,player_id:recipient.player_id,addressed:true},...rooms.filter(r=>r.player_id!==recipient.player_id)];picked='player:'+recipient.player_id;}status.textContent='Choose where to post this battle.';draw();}catch(error){if(dialog.isConnected)status.textContent=String(error.message||error);}}
  async function send(){const room=visible().find(r=>r.room_id===picked);if(!room||!guild||busy||attempted||!dialog.isConnected)return;busy=true;search.disabled=true;draw();status.textContent='Checking destination…';
   try{const fresh=await invoke('matrix_sim_rooms');if(!dialog.isConnected)return;if(fresh.guild_id!==guild||(!room.addressed&&!fresh.rooms?.some(r=>r.room_id===room.room_id&&r.name===room.name)))throw Error('Comms destinations changed. Close this dialog and choose again.');
    attempted=true;status.textContent=onLive?'Opening live battle…':'Posting…';if(onLive){close.disabled=true;const response=await invoke('matrix_sim_live_open',{guildId:guild,roomId:room.addressed?null:room.room_id,toPlayer:room.addressed?room.player_id:null,battle,blockMs:4000});const context={kind:'live',role:'host',guild_id:response.guild_id,room_id:response.room_id,match_room:response.match_room,invite_event:response.invite_event,battle,block_ms:response.block_ms,host:response.me,me:response.me,host_name:'You',expect:response.guest||null};dialog.close();onLive(context);return;}const response=await invoke('matrix_sim_post',{guildId:guild,roomId:room.addressed?null:room.room_id,toPlayer:room.addressed?room.player_id:null,battle,result:outcome,thread:null});
    if(!dialog.isConnected)return;if(response?.posted!==true)throw Error('Posting was not confirmed.');status.textContent='Posted to '+(room.name||room.room_id)+'.';close.textContent='Close';
   }catch(error){if(dialog.isConnected)status.textContent=String(error.message||error)+(attempted?' Check the conversation before posting again.':'');}
   finally{busy=false;if(dialog.isConnected){search.disabled=attempted;close.disabled=false;draw();}}
  }
  search.oninput=draw;load();
 };
})();
