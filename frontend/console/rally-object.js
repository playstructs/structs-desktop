(function(){
 'use strict';
 window.ConsoleRallyDetails=(node,frame)=>{
  const raid=frame.raid||{},details=node('dl',null,'object-facts');
  const references=[
   ['Defend planet',raid.planet,/^2-\d{1,9}$/,'#lab/lookup/object/'],
   ['Member',raid.member,/^1-\d{1,9}$/,'#lab/lookup/object/'],
   ['Attacker',raid.attacker,/^1-\d{1,9}$/,'#lab/lookup/object/'],
   ['Fleet',raid.fleet,/^9-\d{1,9}$/,'#spectator/fleet/'],
   ['Attacker’s home',frame.home,/^2-\d{1,9}$/,'#spectator/planet/']
  ];
  for(const [label,id,pattern,route] of references){
   if(!id)continue;
   const value=node('dd');
   if(pattern.test(id)){
    const link=node('a',id);link.href=route+id;
    link.setAttribute('aria-label',label+' '+id);
    value.append(link);
   }else value.textContent=id;
   details.append(node('dt',label),value);
  }
  return details;
 };
 // Matrix includes a plain-text fallback for clients that cannot render a rally.
 window.ConsoleHasRallyFallback=message=>{
  const frame=message.ping;
  if(frame?.kind!=='rally'||!/^2-\d{1,9}$/.test(frame.raid?.planet||''))return false;
  const planets=[frame.raid.planet,frame.home].filter(Boolean).join(', ');
  return message.body===['Rally',planets,frame.note].filter(Boolean).join(' · ');
 };
 window.ConsoleRallyObject=({node,button,services,inspect,facts,message,network,current})=>{
  const frame=message.ping,host=node('section',null,'shared-object rally-object'),raid=frame?.raid||{};
  if(!/^2-\d{1,9}$/.test(raid.planet||'')){host.append(node('h4','Defence rally'),node('p','Rally details unavailable.'));return host;}
  host.append(node('h4','Defend planet '+raid.planet));
  const asks={raid:'Raid the attacker’s home',contribute:'Contribute work',watch:'Watch the raid',defend:'Defend planet'};host.append(node('p',(Array.isArray(frame.asks)?frame.asks:[]).map(key=>asks[key]||'Unknown request').join(' · ')||'No requested help recorded.'));
  if(typeof frame.note==='string'&&frame.note&&(window.ConsoleHasRallyFallback(message)||!message.body?.includes(frame.note))){
   host.append(window.ConsoleMessageText?window.ConsoleMessageText({node,services,text:frame.note,current}):node('p',frame.note));
  }
  const details=node('details');details.append(node('summary','Rally details'),window.ConsoleRallyDetails(node,frame));host.append(details);
  const actions=node('div',null,'actions');const guildId=network?.guild_id;
  const hasGuild=/^0-\d{1,9}$/.test(guildId||'');
  const exact=hasGuild && typeof message.event_id==='string' && /^\$[!-~]{1,254}$/.test(message.event_id);
  const coordination=node('a',exact?'Open rally in Guild defence':'Guild defence');
  coordination.href=hasGuild?'#guild/'+guildId+'/defence':'#guild/defence';
  if(exact)coordination.href+='/rally/'+encodeURIComponent(message.event_id);
  actions.append(coordination);window.ConsoleMapAction?.({host:actions,id:raid.planet,node,button,services});host.append(actions);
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
