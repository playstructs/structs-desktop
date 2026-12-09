(function(){
 'use strict';
 window.ConsoleSimulatorResultPost=({host,node,button,context,initial,result})=>{
  const codec=window.StructsSimCode,ctx=Object.freeze({...context});
  if(codec.encode(initial)!==ctx.battle)return;
  const box=node('section'),status=node('p'),post=button('Post result to challenge',send);let busy=false,attempted=false;
  status.setAttribute('role','status');box.append(node('p','Post this attempt to the original challenge. Only a personal best is added to its standings.'),post,status);host.append(box);
  async function send(){if(busy||attempted||!box.isConnected)return;busy=true;post.disabled=true;status.textContent='Checking challenge…';try{const invoke=(cmd,args)=>window.__TAURI__.core.invoke(cmd,args);const view=await invoke('matrix_sim_thread',{guildId:ctx.guild_id,roomId:ctx.room_id,eventId:ctx.event_id});if(!box.isConnected)return;if(view.guild_id!==ctx.guild_id||view.room_id!==ctx.room_id||view.event_id!==ctx.event_id||view.frame?.battle!==ctx.battle)throw Error('The challenge no longer matches this battle.');
   attempted=true;status.textContent='Posting result…';const response=await invoke('matrix_sim_post',{guildId:ctx.guild_id,roomId:ctx.room_id,toPlayer:null,battle:ctx.battle,result:codec.encodeResult(result),thread:ctx.event_id});if(!box.isConnected)return;
   if(response?.posted===true)status.textContent=response.top?'Posted. Your attempt leads the challenge.':'Personal best posted to the challenge.';else if(response?.posted===false&&response.best===false)status.textContent='Kept here. This attempt did not improve your personal best.';else throw Error('Posting was not confirmed.');
  }catch(error){if(box.isConnected)status.textContent=String(error.message||error)+(attempted?' Refresh the challenge to check whether it arrived.':'');}finally{busy=false;if(box.isConnected)post.disabled=attempted;}}
 };
})();
