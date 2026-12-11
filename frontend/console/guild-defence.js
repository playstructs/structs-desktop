(function(){
 'use strict';
 window.ConsoleGuildDefence=({host,guild,rallyId,planId,planReader,services,node,button,inspect,facts,current})=>{
  const root=node('section',null,'guild-defence');host.replaceChildren(root);let generation=0,query='',scope='open';const visible=()=>current()&&host.contains(root);
  async function load(){const token=++generation;root.replaceChildren(node('h2','Defence coordination'),node('p','Reading rallies and plans…'));try{const data=await services.guildCommand(guild.guild_id,rallyId);if(!visible()||token!==generation)return;if(data?.guild!==guild.guild_id||data.me?.player!==guild.me?.player_id||!Array.isArray(data.rallies)||!Array.isArray(data.plans))throw Error('Guild command response could not be verified.');root.replaceChildren(node('h2',rallyId?'Shared rally':'Defence coordination'));
   const list=node('div'),tools=node('div',null,'actions');
   const records=new Map();
   for(const entry of Array.isArray(data.log)?data.log:[]){
     const record=entry?.payoff;
     if(entry?.kind==='payoff'&&/^\$[!-~]{1,254}$/.test(record?.event_id)&&/^2-\d{1,9}$/.test(record?.planet)&&!records.has(record.event_id))
       records.set(record.event_id,record);
   }
   if(rallyId&&data.rally_outcome?.event_id===rallyId)records.set(rallyId,data.rally_outcome);
   function showPlan(plan,standalone){
     const detail=node(standalone?'section':'details',null,'guild-plan');
     const header=node(standalone?'header':'summary');
     const publisher=plan.by_name||plan.by||'Unknown publisher';
     if(standalone){
       header.append(node('h2','Plan '+plan.version));
       const date=Number.isFinite(plan.at_ms)&&plan.at_ms>0?new Date(plan.at_ms):null;
       header.append(node('p','Published by '+publisher+(date&&Number.isFinite(date.getTime())?' · '+date.toLocaleString():''),'muted'));
     }else header.append(node('strong','Plan '+plan.version+' · '+publisher));
     const reach=plan.reach,known=n=>Number.isSafeInteger(n)&&n>=0;
     const counts=reach&&known(reach.adopted)&&known(reach.declined)&&data.rally_room_id;
     detail.append(header);
     if(standalone&&counts){
       detail.append(node('h3','Recorded Comms responses'));
       const replies=node('dl',null,'plan-reach');
       for(const [label,total] of [['Adopted',reach.adopted],['Declined',reach.declined]]){
         const metric=node('div');metric.append(node('dt',label),node('dd',total.toLocaleString()));replies.append(metric);
       }
       detail.append(replies);
     }else header.append(node('span',counts?'Reported in Comms · '+reach.adopted+' adopted · '+reach.declined+' declined':'Comms responses unavailable','plan-responses'));
     if(standalone)detail.append(node('h3','Proposed settings'));
     const list=node('ol',null,standalone?'plan-settings':'');
     for(const line of plan.lines||[]){
       const row=node('li');
       if(standalone&&line.loop)row.append(node('small',line.loop));
       row.append(node('span',line.words||'Description unavailable'));list.append(row);
     }
     const actions=node('div',null,'actions');
     const decision=node('span',null,'muted');
     function showDecision(answer){
       decision.hidden=!['adopted','declined'].includes(answer);
       decision.textContent=decision.hidden?'':'Your decision · '+(answer==='adopted'?'Adopted':'Declined');
     }
     if(!planReader||planReader===guild.me.player_id){
       showDecision(plan.my_response);
       actions.append(decision,button('Review plan',()=>window.ConsoleGuildPlan({guild,plan,services,node,button,inspect,facts,onDecision:showDecision})));
     }else actions.append(node('p','Reading as '+planReader+'. Local Order settings belong to '+guild.me.player_id+'.','muted'));
     if(!standalone&&/^\$[!-~]{1,254}$/.test(plan.event_id)){
       const open=node('a','Open plan');open.href='#guild/'+guild.guild_id+'/defence/plan/'+encodeURIComponent(plan.event_id);actions.append(open);
     }
     if(plan.room_id===data.rally_room_id&&/^![!-~]{1,254}$/.test(plan.room_id)&&/^\$[!-~]{1,254}$/.test(plan.event_id)){
       const source=node('a','Open plan in Comms');
       source.href=window.ConsoleCommsLink(guild.guild_id+(planReader?'#'+planReader:''),plan.room_id,plan.event_id);actions.append(source);
     }
     detail.append(list,actions);root.append(detail);
   }
   if(planId){
     root.replaceChildren();
     const back=node('a','Guild defence');back.href='#guild/'+guild.guild_id+'/defence';
     const actions=node('div',null,'actions');actions.append(back,button('Refresh plan',load));root.append(actions);
     const plan=data.plans.find(item=>item.event_id===planId);
     if(plan)showPlan(plan,true);
     else root.append(node('p','This plan is unavailable in the guild’s recorded history.'));
     return;
   }
   if(rallyId){
     const back=node('a','Browse guild rallies');
     back.href='#guild/'+guild.guild_id+'/defence';tools.append(back);
   }else{
     root.append(node('p','Block '+(Number.isSafeInteger(data.tip)?data.tip.toLocaleString():data.tip??'unavailable')+' · '+(data.rally_room_id===null?'Guild room unavailable':data.rallies.length.toLocaleString()+(data.rallies.length===1?' rally':' rallies')+' in the last 6 hours'),'muted'));
     const links=node('div',null,'actions');
     links.append(button('Refresh coordination',load));
     if(data.rally_room_id&&data.me?.rights?.rally)links.append(button('Create rally',()=>window.ConsoleGuildRally({guild,data,services,node,button,inspect,facts}),'primary'));
     const comms=node('a',data.rally_room_id?'Open rally room':'Open Comms');
     comms.href=data.rally_room_id?window.ConsoleCommsLink(guild.guild_id,data.rally_room_id):'#comms/'+encodeURIComponent(guild.guild_id);
     links.append(comms,button('Coordination permissions',()=>window.ConsoleGuildPermissions({guild,services,node,button,inspect})));
     const raids=node('section',null,'guild-member-raids');
     root.append(links,raids,node('h3','Rallies'));
     readMemberRaids(raids,data,()=>visible()&&token===generation);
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
    if(rallyId&&!matches.length&&records.has(rallyId)){
      const outcome=window.ConsoleRallyOutcome?.({record:records.get(rallyId),event:rallyId,guildId:data.guild,node});
      if(outcome){root.querySelector('h2').textContent='Rally · Planet '+records.get(rallyId).planet;list.append(outcome);return;}
    }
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
      const actions=node('div',null,'actions');
      if(rally.room_id){
        const conversation=node('a',rally.event_id?'Open rally message':'Open rally conversation');
        conversation.href=window.ConsoleCommsLink(guild.guild_id,rally.room_id,rally.event_id);
        actions.append(conversation);
      }
      if(!rally.closed)actions.append(button('Respond or manage claim',()=>window.ConsoleRallyResponse({guild,rally,services,node,button,inspect,facts})));
      if(/^2-\d{1,9}$/.test(raid.planet)){
        const guards=node('a','Inspect planet defences');guards.href='#spectator/planet/'+raid.planet+'/guards';actions.append(guards);
      }
      window.ConsoleMapAction?.({host:actions,id:raid.planet,label:'Watch defended planet',node,button,services});
      const responseScope=data.rally_user_id&&data.rally_room_id===rally.room_id&&rally.room_id
        ?{guildId:data.guild,roomId:rally.room_id,userId:data.rally_user_id}:null;
      const responses=window.ConsoleRallyResponses({node,button,services,scope:responseScope,eventId:rally.event_id,observed:rally,current:visible,claimable:frame.home&&frame.asks?.includes('raid'),
        readObserved:async()=>{
          const fresh=await services.guildCommand(guild.guild_id);
          if(fresh?.guild!==guild.guild_id||fresh.me?.player!==guild.me.player_id)throw Error('Guild or account changed.');
          const match=fresh.rallies?.find(r=>r.event_id===rally.event_id&&r.room_id===rally.room_id);
          if(!match)throw Error('The rally is no longer in recent guild history.');
          return match;
        }
      });
      const more=node('div',null,'actions');
      if(!rally.closed&&/^2-\d{1,9}$/.test(raid.planet)&&window.ConsoleShareReference){
        more.append(button('Share raid warning',()=>window.ConsoleShareReference({
          id:raid.planet,name:'Planet',kind:'raid_warning',
          relatedIds:[...(/^9-\d{1,9}$/.test(raid.fleet)?[raid.fleet]:[]),...[raid.member,raid.attacker].filter(id=>/^1-\d{1,9}$/.test(id))],
          preferredGuild:guild.guild_id,services,node,button,inspect
        })));
      }
      if(raid.planet)more.append(button('Inspect raid objects',()=>inspect('Rally · '+raid.planet,(body,shown)=>{
        body.append(window.ConsoleObjectSummary({node,button,services,ping:{kind:'raid_warning',
          refs:[{kind:'planet',id:raid.planet},{kind:'player',id:raid.member},{kind:'fleet',id:raid.fleet},
            {kind:'player',id:raid.attacker},{kind:'planet',id:frame.home}].filter(ref=>ref.id)},current:shown}));
      })));
      context.append(more);
      section.append(actions,responses,context);
      if(rally.closed&&records.has(rally.event_id)){
        const outcome=window.ConsoleRallyOutcome?.({record:records.get(rally.event_id),event:rally.event_id,planet:raid.planet,guildId:data.guild,room:rally.room_id,node});
        if(outcome)section.append(outcome);
      }
      list.append(section);
    }
   }
   draw();
   if(rallyId)return;
   window.ConsoleRallyHistory?.({host:root,records,guildId:data.guild,node,button});
   root.append(node('h3','Published plans'));
   if(data.me?.rights?.publish)root.append(button('Publish guild plan',()=>window.ConsoleGuildPublish({guild,services,node,button,inspect,facts})));
   if(!data.plans.length)root.append(node('p','No published plans.'));
   for(const plan of [...data.plans].sort((a,b)=>b.version-a.version))showPlan(plan,false);
   root.append(node('h3','Work priorities'));if(data.me?.rights?.direct)root.append(button('Manage work priorities',()=>window.ConsoleGuildPriority({guild,services,node,button,inspect,facts,onPublished:()=>{if(visible())load();}})));const priorities=data.priority?.items;if(!Array.isArray(priorities)||!priorities.length)root.append(node('p','No work priorities returned.'));else {const list=node('ol');priorities.forEach(item=>list.append(node('li',(item.task==='mine'?'Extract':item.task==='refine'?'Refine':item.task)+' · '+item.player+(item.object?' · '+item.object:''))));root.append(list);}root.append(node('p','Coordination uses the guild’s observed Comms events and network state. Refresh after room updates.','muted'));
  }catch(error){if(visible()&&token===generation)root.replaceChildren(node('h2','Defence coordination'),node('p','Coordination unavailable. '+(error.message||error)),button('Retry coordination',load));}}
  async function readMemberRaids(host,data,isCurrent){
   const heading=node('h3','Members under attack'),status=node('p','Reading guild roster…','muted');
   status.setAttribute('role','status');host.replaceChildren(heading,status);
   try{
     const roster=await services.guildMembers(guild.guild_id);
     if(!isCurrent())return;
     if(roster?.guild_id!==guild.guild_id||!Array.isArray(roster.members))throw Error('Guild roster could not be verified.');
     const raids=roster.members.filter(member=>member?.under_attack).map(member=>({
       member,rally:data.rally_room_id&&window.ConsoleOpenRaidRally(data.rallies,member.player_id,member.planet_id,member.under_attack)
     })).sort((a,b)=>Number(Boolean(a.rally))-Number(Boolean(b.rally)));
     const at=Number.isSafeInteger(roster.height)&&roster.height>0?' at block '+roster.height.toLocaleString():'';
     if(!raids.length){status.textContent='No raids observed on the guild roster'+at+'.';return;}
     heading.textContent='Members under attack · '+raids.length.toLocaleString();
     status.textContent='Roster observations'+at+'.';
     function draw(rows){
       const list=node('ul',null,'member-raid-list');
       for(const {member,rally} of rows){
         const row=node('li'),person=node('div',null,'member-raid-person'),identity=node('div');
         if(window.ConsolePortrait)person.append(window.ConsolePortrait(node,member.pfp));
         identity.append(node('strong',member.name||member.player_id));
         const raid=member.under_attack,attacker=raid.by_name||raid.by;
         identity.append(node('small',[member.planet_id||'Planet unknown',attacker?'Attacker '+attacker:'Attacker unknown'].join(' · ')));
         person.append(identity);
         const actions=node('div',null,'actions');
         if(rally&&/^\$[!-~]{1,254}$/.test(rally.event_id)){
           const link=node('a','Open rally');link.href='#guild/'+guild.guild_id+'/defence/rally/'+encodeURIComponent(rally.event_id);actions.append(link);
         }else if(!data.rally_room_id){
           actions.append(node('span','Rally history unavailable','muted'));
         }else if(!rally&&data.me?.rights?.rally&&/^2-\d{1,9}$/.test(member.planet_id)){
           actions.append(button('Prepare rally',()=>window.ConsoleGuildRally({guild,target:member,services,node,button,inspect,facts})));
         }else actions.append(node('span',rally?'Open rally recorded':'No matching rally recorded','muted'));
         if(/^2-\d{1,9}$/.test(member.planet_id)){
           const guards=node('a','Inspect planet defences');guards.href='#spectator/planet/'+member.planet_id+'/guards';actions.append(guards);
         }
         window.ConsoleMapAction?.({host:actions,id:member.planet_id,label:'Watch planet',node,button,services});
         row.append(person,actions);list.append(row);
       }
       return list;
     }
     host.append(draw(raids.slice(0,5)));
     if(raids.length>5){
       const more=node('details');more.append(node('summary','Show '+(raids.length-5).toLocaleString()+' more'),draw(raids.slice(5)));host.append(more);
     }
   }catch(error){
     if(!isCurrent())return;
     status.textContent='Raid observations unavailable. '+String(error.message||error);
     host.append(button('Retry roster',()=>readMemberRaids(host,data,isCurrent)));
   }
  }
  load();return {refresh:load};
 };
})();
