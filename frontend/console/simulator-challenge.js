(function(){
 'use strict';
 window.ConsoleSimulatorChallenge=({node,button,context,before,onPractice})=>{
  const ctx=Object.freeze({...context}),root=node('section',null,'battle-setup simulator-challenge'),title=node('h2','Challenge'),status=node('p'),content=node('div'),actions=node('div',null,'actions');
  let disposed=false,reading=false;
  const invoke=(cmd,args)=>window.__TAURI__.core.invoke(cmd,args),args={guildId:ctx.guild_id,roomId:ctx.room_id,eventId:ctx.event_id};
  const refresh=button('Refresh challenge',load),practice=button('Make practice copy',()=>{if(!before.hidden)onPractice();});
  status.setAttribute('role','status');actions.append(refresh,practice);const header=node('header',null,'workspace-header');header.append(title,actions);root.append(header,node('p','Fleets and settings are fixed for comparable attempts. Standings are reported results.'),status,content);before.before(root);
  async function load(){if(disposed||reading)return;reading=true;refresh.disabled=true;status.textContent='Reading challenge…';try{const view=await invoke('matrix_sim_thread',args);if(disposed)return;if(view.guild_id!==ctx.guild_id||view.room_id!==ctx.room_id||view.event_id!==ctx.event_id||view.frame?.battle!==ctx.battle)throw Error('The challenge no longer matches this battle.');
   title.textContent='Challenge · '+(view.room_name||ctx.room_id);content.replaceChildren();
   const grid=node('div',null,'simulator-challenge-columns'),standings=node('section'),conversation=node('section');standings.append(node('h3','Standings'));
   if(!view.ladder?.length)standings.append(node('p','No reported attempts yet.'));
   else {const scroll=node('div',null,'table-scroll'),table=node('table'),head=node('tr');scroll.tabIndex=0;scroll.setAttribute('aria-label','Challenge standings');for(const text of ['Rank','Player','Outcome','Time','Lost'])head.append(node('th',text));table.append(head);for(const row of view.ladder){const tr=node('tr'),o=row.outcome||{};for(const text of [row.rank,row.name||row.sender,(o.verdict||'Unknown')+(o.current===false?' · Previous rules':''),o.time??'—',o.lost??'—'])tr.append(node('td',text));table.append(tr);}scroll.append(table);standings.append(scroll);}
   conversation.append(node('h3','Conversation'));const replies=view.replies||[];conversation.append(node('p',replies.length+' of '+(view.reply_count??replies.length)+' replies shown','muted'));
   for(const reply of replies){const message=node('article');message.append(node('strong',reply.name||reply.sender),node('p',reply.body));conversation.append(message);}if(!replies.length)conversation.append(node('p','No replies yet.'));
   grid.append(standings,conversation);content.append(grid);status.textContent='';
  }catch(error){if(!disposed)status.textContent=String(error.message||error);}finally{reading=false;if(!disposed)refresh.disabled=false;}}
  load();return {dispose(){disposed=true;root.remove();},setBattle(active){practice.disabled=active;}};
 };
})();
