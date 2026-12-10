(function(){
 'use strict';
 window.ConsoleGuildDefence=({host,guild,rallyId,services,node,button,inspect,facts,current})=>{
  const root=node('section',null,'guild-defence');host.replaceChildren(root);let generation=0,query='',scope='open';const visible=()=>current()&&host.contains(root);
  async function load(){const token=++generation;root.replaceChildren(node('h2','Defence coordination'),node('p','Reading rallies and plans…'));try{const data=await services.guildCommand(guild.guild_id);if(!visible()||token!==generation)return;if(data?.guild!==guild.guild_id||data.me?.player!==guild.me?.player_id||!Array.isArray(data.rallies)||!Array.isArray(data.plans))throw Error('Guild command response could not be verified.');root.replaceChildren(node('h2',rallyId?'Shared rally':'Defence coordination'));
   const list=node('div'),tools=node('div',null,'actions');
   if(rallyId){
     const back=node('a','Browse guild rallies');
     back.href='#guild/'+guild.guild_id+'/defence';tools.append(back);
   }else{
     root.append(node('p','Block '+(data.tip??'unavailable')+' · '+(data.rally_room_id===null?'Guild room unavailable':data.rallies.length+' rallies in the last 6 hours'),'muted'));
     const links=node('div',null,'actions');
     links.append(button('Read coordination',load));
     if(data.me?.rights?.rally)links.append(button('Create rally',()=>window.ConsoleGuildRally({guild,data,services,node,button,inspect,facts}),'primary'));
     const comms=node('a',data.rally_room_id?'Open rally room':'Open Comms');
     comms.href=data.rally_room_id?window.ConsoleCommsLink(guild.guild_id,data.rally_room_id):'#comms/'+encodeURIComponent(guild.guild_id);
     links.append(comms,button('Coordination permissions',()=>window.ConsoleGuildPermissions({guild,services,node,button,inspect})));
     root.append(links,node('h3','Rallies'));
     const search=node('input'),filter=node('select');
     search.type='search';search.placeholder='Planet, player or rally note';search.value=query;search.setAttribute('aria-label','Find rallies');
     filter.setAttribute('aria-label','Rally status');
     for(const [value,label] of [['open','Open rallies'],['closed','Closed rallies'],['all','All rallies']]){
       const total=data.rallies.filter(r=>value==='all'||(value==='closed')===!!r.closed).length;
       const option=node('option',label+' · '+total);option.value=value;filter.append(option);
     }
     filter.value=scope;if(data.rally_room_id!==null)tools.append(search,filter);
     search.oninput=()=>{query=search.value;draw();};filter.onchange=()=>{scope=filter.value;draw();};
   }
   root.append(tools,list);
   function draw(){
    list.replaceChildren();const term=query.trim().toLowerCase();
    const matches=data.rallies.filter(r=>{
      if(rallyId)return r.event_id===rallyId;
      const f=r.rally||{},raid=f.raid||{};
      return (scope==='all'||(scope==='closed')===!!r.closed) &&
        [raid.planet,raid.fleet,raid.member,raid.attacker,f.home,f.note,r.poster_name,r.poster,r.claim?.name,r.claim?.player].some(v=>String(v??'').toLowerCase().includes(term));
    });
    if(!matches.length)list.append(node('p',data.rally_room_id===null?'Open guild Comms to check the room connection before reading rally history.':rallyId?'This rally is unavailable in this guild’s recent coordination history.':data.rallies.length?'No rallies match this view.':'No rallies found in the last 6 hours of cached guild messages.'));
    for(const rally of matches){
      const section=node('section',null,'guild-rally'),frame=rally.rally||{},raid=frame.raid||{},heading=node('header');
      heading.append(node('h4','Defend '+(raid.planet||'unknown planet')));
      if(rallyId||scope==='all')heading.append(node('span',rally.closed?'Closed':'Open'));
      section.append(heading);
      const asks=(frame.asks||[]).map(key=>({raid:'Raid attacker’s home',contribute:'Contribute work',watch:'Watch raid',defend:'Defend planet'})[key]||key);
      if(asks.length)section.append(node('strong',asks.join(' · ')));
      if(frame.note)section.append(node('p',frame.note));
      const context=node('details');context.append(node('summary','Rally details'));
      context.append(window.ConsoleRallyDetails(node,frame,{button,services}));
      if(rally.poster_name||rally.poster)context.append(node('p','Posted by '+(rally.poster_name||rally.poster)));
      section.append(node('p',rally.claim?'Target claimed by '+(rally.claim.name||rally.claim.player):'No claim recorded','muted'),context);
    const counts=node('div',null,'actions');for(const count of rally.tally?.keys||[]){const detail=node('details');detail.append(node('summary',(({':defending:':'Defending',':raiding:':'Raiding',':contributing:':'Contributing',':cant:':'Can’t help'})[count.key]||count.key)+' · '+count.count));if(count.names?.length)detail.append(node('p',count.names.join(', ')));counts.append(detail);}section.append(counts);
    const actions=node('div',null,'actions');window.ConsoleMapAction?.({host:actions,id:raid.planet,label:'Watch defended planet',node,button,services});
    if(!rally.closed&&/^2-\d{1,9}$/.test(raid.planet)&&window.ConsoleShareReference){
      actions.append(button('Share raid warning',()=>window.ConsoleShareReference({
        id:raid.planet,name:'Planet',kind:'raid_warning',
        relatedIds:[...(/^9-\d{1,9}$/.test(raid.fleet)?[raid.fleet]:[]),...[raid.member,raid.attacker].filter(id=>/^1-\d{1,9}$/.test(id))],
        preferredGuild:guild.guild_id,services,node,button,inspect
      })));
    }
    if(raid.planet)actions.append(button('Inspect raid objects',()=>inspect('Rally · '+raid.planet,(body,shown)=>{body.append(window.ConsoleObjectSummary({node,button,services,ping:{kind:'raid_warning',refs:[{kind:'planet',id:raid.planet},...(raid.member?[{kind:'player',id:raid.member}]:[]),...(raid.fleet?[{kind:'fleet',id:raid.fleet}]:[]),{kind:'player',id:raid.attacker},{kind:'planet',id:frame.home}]},current:shown}));})));actions.append(button('Read rally responses',()=>inspect('Rally responses',async(body,shown)=>{body.append(node('p','Reading responses…'));try{const result=await services.rallyTally(rally.event_id);if(!shown())return;if(result?.event_id!==rally.event_id)throw Error('Rally response mismatch.');body.replaceChildren();for(const count of result.tally?.keys||[]){body.append(node('h3',(({':defending:':'Defending',':raiding:':'Raiding',':contributing:':'Contributing',':cant:':'Can’t help'})[count.key]||count.key)+' · '+count.count));if(count.names?.length)body.append(node('p',count.names.join(', ')));}if(!result.tally?.keys?.length)body.append(node('p','No responses returned.'));facts(body,[['Claim',result.claim?.name||result.claim?.player||'No claim recorded']]);}catch(error){if(shown())body.replaceChildren(node('p','Responses unavailable. '+(error.message||error)));}})));if(!rally.closed)actions.append(button('Respond or manage claim',()=>window.ConsoleRallyResponse({guild,rally,services,node,button,inspect,facts})));if(rally.room_id){const conversation=node('a',rally.event_id?'Open rally message':'Open rally conversation');conversation.href=window.ConsoleCommsLink(guild.guild_id,rally.room_id,rally.event_id);actions.append(conversation);}section.append(actions);list.append(section);
   }
    if(matches.some(r=>r.tally?.keys?.length))list.append(node('p','Reaction counts can overlap; they are not a count of unique defenders.','muted'));
   }
   draw();
   if(rallyId)return;
   root.append(node('h3','Published plans'));if(data.me?.rights?.publish)root.append(button('Publish guild plan',()=>window.ConsoleGuildPublish({guild,services,node,button,inspect,facts})));if(!data.plans.length)root.append(node('p','No plans returned.'));for(const plan of data.plans){const detail=node('details',null,'guild-plan');detail.append(node('summary','Plan '+plan.version+' · '+(plan.by_name||plan.by||'Unknown publisher')));const list=node('ol');for(const line of plan.lines||[])list.append(node('li',line.words||'Description unavailable'));detail.append(list,button('Review adoption',()=>window.ConsoleGuildPlan({guild,plan,services,node,button,inspect,facts})));root.append(detail);}
   root.append(node('h3','Work priorities'));if(data.me?.rights?.direct)root.append(button('Manage work priorities',()=>window.ConsoleGuildPriority({guild,services,node,button,inspect,facts})));const priorities=data.priority?.items;if(!Array.isArray(priorities)||!priorities.length)root.append(node('p','No work priorities returned.'));else {const list=node('ol');priorities.forEach(item=>list.append(node('li',(item.task==='mine'?'Extract':item.task==='refine'?'Refine':item.task)+' · '+item.player+(item.object?' · '+item.object:''))));root.append(list);}root.append(node('p','Coordination uses the guild’s observed Comms events and network state. Refresh after room updates.','muted'));
  }catch(error){if(visible()&&token===generation)root.replaceChildren(node('h2','Defence coordination'),node('p','Coordination unavailable. '+(error.message||error)),button('Retry coordination',load));}}
  load();return {refresh:load};
 };
})();
