(function(){
 'use strict';
 const answers=new Map([
  [':defending:',['Defending','sui/icon/icon-defending.png']],
  [':raiding:',['Raiding','journal/fleet.png']],
  [':contributing:',['Contributing','journal/extractor-icon.png']],
  [':cant:',['Can’t help','sui/icon/icon-energy-deactivated.png']]
 ]);
 window.ConsoleIsRallyAnswer=key=>answers.has(key);
 function responses({node,button,services,scope,eventId,current,observed,readObserved,claimable,planet}){
  const panel=node('details',null,'rally-responses'),summary=node('summary','Who answered');
  const rollup=node('span',null,'rally-answer-counts'),claim=node('span',null,'rally-claim');
  const list=node('dl'),note=node('small','A member can give more than one response.','muted'),status=node('p');
  status.setAttribute('role','status');
  const outcome=node('div');
  const refresh=button('Refresh responses',load);
  summary.append(' ',rollup,' ',claim);panel.append(summary,list,note,status,refresh,outcome);
  let busy=false,again=false,loaded=false,outcomeKey=null;
  note.hidden=true;
  const visible=()=>panel.open&&panel.isConnected&&current();
  function render(result){
   list.replaceChildren();
   const counts=[];
   for(const entry of result.tally.keys){
    const answer=answers.get(entry?.key);
    if(!answer||!Number.isSafeInteger(entry.count)||entry.count<1)continue;
    const [label,art]=answer,term=node('dt'),icon=node('img');
    icon.src='../img/'+art;icon.alt='';
    term.append(icon,label+' · '+entry.count);
    counts.push(label+' '+entry.count);
    const names=entry.key!==':cant:'&&Array.isArray(entry.names)?entry.names.join(', '):'';
    list.append(term,node('dd',names));
   }
   rollup.textContent=counts.length?counts.join(' · '):'No responses';
   const holder=result.claim?.name||result.claim?.player;
   const recorded=result.payoff?.event_id===eventId&&(!planet||result.payoff.planet===planet);
   const closed=result.closed||observed?.closed||recorded;
   claim.textContent=[recorded?'Rally closed':'',holder?'Target claimed by '+holder:claimable&&!closed?'Target unclaimed':''].filter(Boolean).join(' · ');
   note.hidden=counts.length<2;
   status.textContent=counts.length?'':'No guild responses recorded.';
   const nextKey=scope&&planet&&recorded?JSON.stringify(result.payoff):null;
   if(nextKey!==outcomeKey){
    const record=nextKey&&window.ConsoleRallyOutcome?.({record:result.payoff,event:eventId,planet,guildId:scope.guildId,room:scope.roomId,node,button,services});
    outcome.replaceChildren(...(record?[record]:[]));
    outcomeKey=nextKey;
   }
   loaded=true;
  }
  async function load(){
   if(!visible())return;
   if(busy){again=true;return;}
   busy=true;refresh.disabled=true;status.textContent='Reading responses…';
   try{
    const result=scope?await services.rallyTally(eventId,scope):await readObserved();
    if(!visible())return;
    if(result?.event_id!==eventId||!Array.isArray(result.tally?.keys)||
      (scope&&(result.guild_id!==scope.guildId||result.room_id!==scope.roomId)))throw Error('Could not verify this rally.');
    render(result);
   }catch(error){
    if(visible())status.textContent=(loaded?'Showing the last read. ':'')+String(error.message||error);
   }finally{
    busy=false;refresh.disabled=false;
    if(again){again=false;if(visible())load();}
   }
  }
  if(Array.isArray(observed?.tally?.keys))render(observed);
  panel.ontoggle=()=>{if(panel.open&&(!observed||!loaded))load();};
  panel.refreshIfOpen=load;
  return panel;
 }
 window.ConsoleRallyResponses=responses;
 window.ConsoleRallyDetails=(node,frame,{button,services})=>{
  const raid=frame.raid||{},details=node('dl',null,'object-facts');
  const references=[
   ['Defend planet',raid.planet,/^2-\d{1,9}$/,'#lab/lookup/object/'],
   ['Member',raid.member,/^1-\d{1,9}$/,'#lab/lookup/object/'],
   ['Attacker',raid.attacker,/^1-\d{1,9}$/,'#lab/lookup/object/'],
   ['Raiding fleet',raid.fleet,/^9-\d{1,9}$/],
   ['Attacker’s home',frame.home,/^2-\d{1,9}$/]
  ];
  for(const [label,id,pattern,route] of references){
   if(!id)continue;
   const value=node('dd');
   if(!pattern.test(id))value.textContent=id;
   else if(!route){
    window.ConsoleMapAction({host:value,id,label:(id.startsWith('9-')?'Follow fleet ':'View planet ')+id,node,button,services});
   }else{
    const link=node('a',id);link.href=route+id;
    link.setAttribute('aria-label',label+' '+id);
    value.append(link);
   }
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
 window.ConsoleRallyObject=({node,button,services,inspect,facts,message,network,room,current})=>{
  const frame=message.ping,host=node('section',null,'shared-object rally-object'),raid=frame?.raid||{};
  if(!/^2-\d{1,9}$/.test(raid.planet||'')){host.append(node('h4','Defence rally'),node('p','Rally details unavailable.'));return host;}
  host.append(node('h4','Defend planet '+raid.planet));
  const asks={raid:'Raid the attacker’s home',contribute:'Contribute work',watch:'Watch the raid',defend:'Defend planet'};host.append(node('p',(Array.isArray(frame.asks)?frame.asks:[]).map(key=>asks[key]||'Unknown request').join(' · ')||'No requested help recorded.'));
  if(typeof frame.note==='string'&&frame.note&&(window.ConsoleHasRallyFallback(message)||!message.body?.includes(frame.note))){
   host.append(window.ConsoleMessageText?window.ConsoleMessageText({node,button,services,inspect,facts,network,room,text:frame.note,current}):node('p',frame.note));
  }
  const details=node('details');details.append(node('summary','Rally details'),window.ConsoleRallyDetails(node,frame,{button,services}));host.append(details);
  const actions=node('div',null,'actions');const key=network?.guild_id||'';
  const guildId=/^(0-\d{1,9})(?:#1-\d{1,9})?$/.exec(key)?.[1];
  const hasGuild=/^0-\d{1,9}$/.test(guildId||'');
  const directCopy=room?.section==='direct'||Boolean(frame.guild_event_id&&frame.guild_event_id!==message.event_id);
  const guildEvent=directCopy?frame.guild_event_id:message.event_id;
  const exact=hasGuild && typeof guildEvent==='string' && /^\$[!-~]{1,254}$/.test(guildEvent);
  // Each disclosure reads only its own Matrix session and event.
  if(exact&&!directCopy&&room?.room_id&&network.user_id&&services.rallyTally){
   host.append(responses({node,button,services,current,eventId:message.event_id,claimable:frame.home&&frame.asks?.includes('raid'),
     planet:raid.planet,scope:{guildId:network.guild_id,roomId:room.room_id,userId:network.user_id}}));
  }
  const coordination=node('a',exact?'Open rally in Guild defence':'Guild defence');
  coordination.href=hasGuild?'#guild/'+guildId+'/defence':'#guild/defence';
  if(exact)coordination.href+='/rally/'+encodeURIComponent(guildEvent);
  if(directCopy){
   const origin=window.StructsRallyOrigin?.(frame,key,room?.room_id,network?.rally_room_id);
   if(origin){coordination.href='#'+origin.route;coordination.textContent=origin.label;}
  }
  actions.append(coordination);window.ConsoleMapAction?.({host:actions,id:raid.planet,label:'Watch defended planet',node,button,services});host.append(actions);
  const status=node('p');status.setAttribute('role','status');host.append(status);
  if(directCopy||!inspect||!facts||!message.event_id||(hasGuild&&key!==guildId))return host;
  const open=button('Respond or manage claim',async()=>{if(open.disabled)return;open.disabled=true;status.textContent='Checking rally…';try{
   const guild=await services.guildOverview();if(!current()||!host.isConnected)return;if(!guild?.guild_id||!guild.me?.player_id||network.guild_id!==guild.guild_id)throw Error('Rally controls are available for your current guild account.');
   const data=await services.guildCommand(guild.guild_id);if(!current()||!host.isConnected)return;const rally=data?.rallies?.find(row=>row.event_id===message.event_id);if(data?.guild!==guild.guild_id||data.me?.player!==guild.me.player_id||!rally||(room?.room_id&&rally.room_id!==room.room_id))throw Error('This message is not an active guild-room rally. Open Guild defence to find its current coordination record.');
   status.textContent='';window.ConsoleRallyResponse({guild,rally,services,node,button,inspect,facts});
  }catch(error){if(current()&&host.isConnected)status.textContent=String(error.message||error);}finally{if(current()&&host.isConnected)open.disabled=false;}});actions.prepend(open);
  return host;
 };
})();
