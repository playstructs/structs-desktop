(function(){
 'use strict';
 window.ConsoleRallyObject=({node,button,services,inspect,facts,message,network,current})=>{
  const frame=message.ping,host=node('section',null,'shared-object rally-object'),raid=frame?.raid||{};
  host.append(node('h4','Defence rally'));
  if(!/^2-\d+$/.test(raid.planet||'')){host.append(node('p','Rally details unavailable.'));return host;}
  const details=node('dl',null,'object-facts');for(const [label,value] of [['Defend planet',raid.planet],['Member',raid.member],['Attacker',raid.attacker],['Attacker’s home',frame.home]])if(value)details.append(node('dt',label),node('dd',value));host.append(details);
  const asks={raid:'Raid the attacker’s home',contribute:'Contribute work',watch:'Watch the raid'};host.append(node('p',(Array.isArray(frame.asks)?frame.asks:[]).map(key=>asks[key]||'Unknown request').join(' · ')||'No requested help recorded.'));
  const inspectPlanet=node('a','Inspect planet');inspectPlanet.href='#lab/lookup/object/'+raid.planet;const actions=node('div',null,'actions');const guildId=network?.guild_id;
  const hasGuild=/^0-\d{1,9}$/.test(guildId||'');
  const exact=hasGuild && typeof message.event_id==='string' && /^\$[!-~]{1,254}$/.test(message.event_id);
  const coordination=node('a',exact?'Open rally in Guild defence':'Guild defence');
  coordination.href=hasGuild?'#guild/'+guildId+'/defence':'#guild/defence';
  if(exact)coordination.href+='/rally/'+encodeURIComponent(message.event_id);
  actions.append(inspectPlanet,coordination);window.ConsoleMapAction?.({host:actions,id:raid.planet,node,button,services});host.append(actions);
  const status=node('p');status.setAttribute('role','status');host.append(status);
  if(!inspect||!facts||!message.event_id)return host;
  const open=button('Respond or manage claim',async()=>{if(open.disabled)return;open.disabled=true;status.textContent='Checking rally…';try{
   const guild=await services.guildOverview();if(!current()||!host.isConnected)return;if(!guild?.guild_id||!guild.me?.player_id||network.guild_id!==guild.guild_id)throw Error('Rally controls are available for your current guild account.');
   const data=await services.guildCommand(guild.guild_id);if(!current()||!host.isConnected)return;const rally=data?.rallies?.find(row=>row.event_id===message.event_id);if(data?.guild!==guild.guild_id||data.me?.player!==guild.me.player_id||!rally)throw Error('This message is not an active guild-room rally. Open Guild defence to find its current coordination record.');
   status.textContent='';window.ConsoleRallyResponse({guild,rally,services,node,button,inspect,facts});
  }catch(error){if(current()&&host.isConnected)status.textContent=String(error.message||error);}finally{if(current()&&host.isConnected)open.disabled=false;}});actions.prepend(open);
  return host;
 };
})();
