(function(){
 'use strict';
 const rosterViews=new Map();
 window.ConsoleGuild=({host,services,node,button,inspect,facts,current,routeHash=location.hash,embedded=false})=>{
  if(routeHash==='#guild/inbox'){host.replaceChildren();const back=node('a','Guild members');back.href='#guild';const content=node('section');host.append(back,content);window.ConsoleGuildInbox({host:content,services,node,button,inspect,facts,current});return;}
  host.replaceChildren();const route=routeHash.split('/'),scoped=route[1]&&/^0-\d{1,9}$/.test(route[1]),guildId=scoped?route[1]:null,requested=route[scoped?2:1]||'members',control=['administrators','permissions','settings','diplomacy','targets','conversations'].includes(requested)?{administrators:'ConsoleGuildAdministrators',permissions:'ConsoleGuildChainPermissions',settings:'ConsoleGuildSettings',diplomacy:'ConsoleGuildDiplomacy',targets:'ConsoleGuildTargets',conversations:'ConsoleGuildComms'}[requested]:null,requestedView=control?'members':requested;
  const stationScope=scoped&&requested==='members'&&route.length===5&&route[3]==='station'&&/^4-\d{1,9}$/.test(route[4])?route[4]:null;
  const memberId=scoped&&requested==='members'&&route.length===5&&route[3]==='player'&&/^1-\d{1,9}$/.test(route[4])?route[4]:null;
  let memberOpened=false;
  const unreadScope=scoped&&requested==='members'&&route.length===4&&route[3]==='raid-unread';
  const planReader=route.length===7&&route[3]==='plan'&&route[5]==='reader'&&/^1-\d{1,9}$/.test(route[6])?route[6]:null;
  let rallyId=null,planId=null;
  if(scoped && requested==='defence' && (route.length===5||planReader) && ['rally','plan'].includes(route[3])){
    try{
      const id=decodeURIComponent(route[4]);
      if(/^\$[!-~]{1,254}$/.test(id) && encodeURIComponent(id)===route[4]){if(route[3]==='plan')planId=id;else rallyId=id;}
    }catch{ /* Invalid route is reported below. */ }
  }
  if((route[0]==='#guild'&&((route[1]&&!scoped&&!['members','defence','treasury','services','administrators','permissions','settings','diplomacy','targets','conversations'].includes(route[1]))||(route.length>(scoped?3:2)&&!rallyId&&!planId&&!stationScope&&!memberId&&!unreadScope)))||!['members','defence','treasury','services'].includes(requestedView)){host.append(node('h1','Guild'),node('p','Invalid guild workspace link.'));return;}
  const base=guildId?'#guild/'+guildId:'#guild';let generation=0,query=memberId||'',filter=stationScope?'power':'all',stationFilter='',attackedOnly=false,page=0,view=requestedView,selectedGuild=null,defence=null,controlOpened=false;
  const header=node('header',null,'workspace-header guild-header'),title=node('div'),heading=node('h1','Guild');title.append(heading,node('p','Membership, power and defence','muted'));const headerActions=node('div',null,'actions');header.append(title,headerActions);headerActions.append(button('Your invitations',()=>inspect('Guild inbox',(body,visible)=>window.ConsoleGuildInbox({host:body,services,node,button,inspect,facts,current:()=>current()&&visible()}))),button('Refresh',()=>view==='defence'&&defence?defence.refresh():load()));const layout=node('div',null,'armada-layout'),main=node('section'),rail=node('aside',null,'control-rail guild-control-rail');let controlsToggle;if(embedded){layout.className='guild-embedded';const controls=node('details',null,'guild-embedded-controls');controls.append(node('summary','Guild controls'),rail);layout.append(controls,main);}else{
    layout.classList.add('guild-layout');
    rail.id='guild-workspace-controls';
    const toggle=button('Guild controls',()=>{
      const open=toggle.getAttribute('aria-expanded')!=='true';
      toggle.setAttribute('aria-expanded',String(open));layout.classList.toggle('show-guild-controls',open);
    },'guild-controls-toggle');
    toggle.setAttribute('aria-expanded','false');toggle.setAttribute('aria-controls',rail.id);
    controlsToggle=toggle;layout.append(rail,main);
  }const navigation=node('nav',null,'energy-navigation');navigation.setAttribute('aria-label','Guild views');const tabs={};for(const [id,label] of [['members','Members'],['defence','Defence'],['treasury','Treasury'],['services','Services']]){tabs[id]=node('a',label);tabs[id].href=id==='members'?base:base+'/'+id;navigation.append(tabs[id]);}if(controlsToggle)navigation.append(controlsToggle);host.append(header,navigation,layout);
  const marketSource=window.history.state?.marketOfferReturn;
  if(!embedded && requested==='treasury' && marketSource?.destination===routeHash && /^10-\d+$/.test(marketSource.provider)){
    headerActions.prepend(button('Back to offer '+marketSource.provider,()=>window.history.back(),'text-button'));
  }
  function selected(){Object.entries(tabs).forEach(([id,b])=>b.setAttribute('aria-current',id===view?'page':'false'));}
  function showDefence(){selected();const token=++generation;defence=window.ConsoleGuildDefence({host:main,guild:selectedGuild,rallyId,planId,planReader,services,node,button,inspect,facts,current:()=>current()&&token===generation});}
  function object(kind,id){inspect(id,(body,visible)=>body.append(window.ConsoleObjectSummary({node,button,services,ping:{kind:'status',refs:[{kind,id}]},current:visible})));}
  async function load(){const expanded=new Set([...rail.querySelectorAll('.guild-control-group[open]')].map(group=>group.querySelector('summary').textContent));selected();defence=null;const request=++generation;main.replaceChildren(node('p','Reading guild…'));rail.replaceChildren();try{
   const guild=await services.guildOverview(guildId);if(!current()||request!==generation)return;if(!guild?.guild_id||guild.ok!==true||(guildId&&guild.guild_id!==guildId))throw Error('Guild details were not returned.');selectedGuild=guild;heading.textContent=guild.name||'Guild';title.querySelector('p').textContent=guild.guild_id+' · Account '+(guild.me?.player_id||'unavailable');main.replaceChildren();
   if(services.guildMark){
     title.querySelector('.guild-workspace-mark')?.remove();
     services.guildMark(guild.guild_id).then(mark=>{
       if(!current()||selectedGuild!==guild||mark?.guild_id!==guild.guild_id||!mark.image?.startsWith('data:image/'))return;
       const image=node('img',null,'guild-workspace-mark');image.alt='';
       image.onload=()=>{if(current()&&selectedGuild===guild&&host.contains(title))title.prepend(image);};
       image.src=mark.image;
     }).catch(()=>{}); // The guild name and exact ID remain available.
   }
   rail.append(node('h2','Coordination'));
   const jumps=node('div',null,'guild-workspace-links');
   for(const [label,href] of [[guildId?'Your energy':'Review energy','#energy'],[guildId?'Your Armada':'Open Armada','#armada'],[guildId?'Your Comms':'Open Comms','#comms']]){
     const link=node('a',label);link.href=href;jumps.append(link);
   }
   const distribution=node('a','Guild distribution');distribution.href='#energy/guild/'+guild.guild_id;jumps.append(distribution);
   rail.append(jumps);
   if(window.ConsoleGuildComms)rail.append(button('Find guild conversations',()=>window.ConsoleGuildComms({guild,services,node,button,inspect})));
   if(guild.entry_substation_id){
     const station=node('section',null,'guild-entry-station');
     station.append(node('h2','Entry station'),button(guild.entry_substation_id,()=>object('substation',guild.entry_substation_id)));
     rail.append(station);
   }
   rail.append(node('h2','Membership'));
   facts(rail,[['Your role',guild.me?.owner?'Owner':guild.me?.admin?'Administrator':guild.me?.member?'Member':guild.me?.member===false?'Visitor':'Unavailable'],['Your rank',guild.me?.rank??'Not recorded']]);
   rail.append(button('Invitations and applications',()=>window.ConsoleGuildMembership({guild,services,node,button,inspect,facts})));
   const groups=[
     ['Your membership',[['Your membership options',window.ConsoleGuildEntry],['Buy guild rank',window.ConsoleGuildRank]]],
     ['Guild administration',[['Edit guild settings',window.ConsoleGuildSettings],['Administrators and grants',window.ConsoleGuildAdministrators],['Chain rank permissions',window.ConsoleGuildChainPermissions]]],
     ['Guild activity and diplomacy',[['Guild record',window.ConsoleGuildRecord],['Diplomacy',window.ConsoleGuildDiplomacy]]]
   ];
   for(const [label,actions] of groups){
     const group=node('details',null,'guild-control-group');group.append(node('summary',label));group.open=expanded.has(label);
     for(const [title,open] of actions){
       if(open)group.append(button(title,()=>open({guild,services,node,button,inspect,facts})));
     }
     if(label==='Guild administration')group.append(button('Permissions and entry policy',()=>inspect('Guild policy',body=>{facts(body,[['Owner',guild.owner],['Entry rank',guild.entry_rank],['Entry substation',guild.entry_substation_id],['Primary reactor',guild.primary_reactor_id],['Minimum infusion (raw Alpha)',guild.join_minimum],['Direct permissions',guild.permission_coverage?.direct===true?(guild.me?.direct_bits?.join(', ')||'None recorded'):'Unavailable'],['Rank permissions',guild.permission_coverage?.rank===true?(guild.me?.rank_bits?.join(', ')||'None recorded'):'Unavailable'],['Signing key permissions',guild.me?.key_bits?.join(', ')||'Unavailable']]);body.append(node('p','Permissions and applications may be incomplete if their native reads failed.'));})));
     if(label==='Guild activity and diplomacy'){
       const history=node('a','Recorded guild activity');history.href='#lab/lookup/object/'+encodeURIComponent(guild.guild_id);group.append(history);
     }
     if(group.childElementCount>1)rail.append(group);
   }
   if(control&&!controlOpened){controlOpened=true;window[control]({guild,services,node,button,inspect,facts});}
   if(view==='services'){window.ConsoleGuildServices({host:main,guild,services,node,button,inspect,facts,current:()=>current()&&request===generation});return;}
   if(view==='treasury'){window.ConsoleGuildTreasury({host:main,guild,services,node,button,inspect,facts,current:()=>current()&&request===generation});return;}
   if(view==='defence'){showDefence();return;}
   const status=node('p','Reading members…');main.append(node('h2',stationScope?'Members at substation '+stationScope:unreadScope?'Members without a raid reading':'Members'),status);
   if(stationScope){
     const destinations=node('div',null,'actions guild-station-links');
     const station=node('a','Station readings');station.href='#energy/station/'+stationScope+'/guild/'+guild.guild_id;
     const full=node('a','Full guild roster');full.href=base;destinations.append(station,full);main.append(destinations);
   }
   if(unreadScope){
     const defence=node('a','Guild defence');defence.href=base+'/defence';
     const all=node('a','Full guild roster');all.href=base;
     const links=node('div',null,'actions');links.append(defence,all);main.append(links);
   }
   let roster;
   try{roster=await services.guildMembers(guild.guild_id);if(!current()||request!==generation)return;if(roster?.guild_id!==guild.guild_id||!Array.isArray(roster.members))throw Error('Guild roster could not be verified.');}catch(error){if(current()&&request===generation){status.textContent='Members unavailable. '+(error.message||error);status.append(' ',button('Retry roster',load));}return;}
   const members=stationScope?roster.members.filter(m=>m.substation_id===stationScope):unreadScope?roster.members.filter(m=>!Object.hasOwn(m,'under_attack')):roster.members;status.remove();
   if(stationScope){
     const unknown=roster.members.filter(m=>!/^4-\d{1,9}$/.test(m.substation_id)).length;
     if(unknown)main.append(node('p',unknown+(unknown===1?' guild member has':' guild members have')+' no recorded station.','muted'));
   }
   const viewKey=!embedded&&!stationScope&&!memberId&&guild.me?.player_id
     ? guild.me.player_id+'/'+guild.guild_id+(unreadScope?'/raid-unread':'') : null;
   if(viewKey){
     const saved=rosterViews.get(viewKey);
     query=saved?.query??'';filter=saved?.filter??'all';stationFilter=saved?.stationFilter??'';
     attackedOnly=saved?.attackedOnly??false;page=saved?.page??0;
   }
   const conditions=[
     ['all','All members',()=>true],
     ['power','Insufficient power',m=>m.online===false],
     ...(!unreadScope?[['attack','Under attack',m=>!!m.under_attack]]:[]),
     ['unknown','Power unknown',m=>typeof m.online!=='boolean']
   ];
   const strip=node('div',null,'guild-conditions');strip.setAttribute('role','group');strip.setAttribute('aria-label','Member condition');
   const conditionButtons=new Map();
   for(const [key,label] of conditions){
     const control=button('',()=>{filter=key;page=0;draw();});
     control.append(node('b'),node('span',label));control.dataset.condition=key;
     conditionButtons.set(key,control);strip.append(control);
   }
   const controls=node('div',null,'actions'),search=node('input');search.type='search';search.value=query;search.placeholder=stationScope?'Find member, planet or fleet':'Find member, planet, fleet or station';search.setAttribute('aria-label','Find guild member');const stationList=node('select');stationList.setAttribute('aria-label','Member station');
   const recordedStation=m=>/^4-\d{1,9}$/.test(m.substation_id)?m.substation_id:'unknown';
   const stationIds=new Set(members.map(recordedStation));
   if(stationFilter)stationIds.add(stationFilter);
   for(const id of ['',...Array.from(stationIds).sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}))]){
     const option=node('option',!id?'All stations':id==='unknown'?'Station not recorded':id);
     option.value=id;stationList.append(option);
   }
   stationList.value=stationFilter;
   stationList.onchange=()=>{stationFilter=stationList.value;page=0;draw();};
   const defenceFilter=node('label'),attacked=node('input'),defenceLabel=node('span');
   attacked.type='checkbox';attacked.checked=attackedOnly;
   attacked.onchange=()=>{attackedOnly=attacked.checked;page=0;draw();};
   defenceFilter.append(attacked,defenceLabel);
   const reset=button('Clear filters',()=>{
     query=search.value='';filter='all';stationFilter=stationList.value='';attackedOnly=attacked.checked=false;
     page=0;draw();search.focus();
   },'text-button');
   controls.append(search);if(!stationScope)controls.append(stationList);controls.append(defenceFilter,reset);const results=node('section');main.append(strip,controls,results);
   const checking=new Set(),raidResult=node('p');
   if(unreadScope){raidResult.hidden=true;raidResult.setAttribute('role','status');results.before(raidResult);}
   async function checkRaid(member,control){
     if(checking.has(member.player_id))return;
     checking.add(member.player_id);control.disabled=true;
     const label=member.name||member.player_id;
     raidResult.hidden=false;raidResult.textContent='Checking '+label+' · '+member.planet_id+'…';
     const visible=()=>current()&&request===generation&&main.contains(raidResult);
     try{
       const reading=await services.raidState(member.planet_id);
       if(!visible())return;
       if(reading?.snapshot?.planet_id!==member.planet_id)throw Error('Planet reading unavailable.');
       const fresh=await services.guildMembers(guild.guild_id);
       if(!visible())return;
       const observed=fresh?.guild_id===guild.guild_id&&fresh.members?.find(m=>m.player_id===member.player_id&&m.planet_id===member.planet_id);
       if(!observed||!Object.hasOwn(observed,'under_attack'))throw Error('No verified raid reading returned.');
       raidResult.textContent=label+' · '+member.planet_id+(observed.under_attack?' · Under attack.':' · No active raid observed.');
       if(observed.under_attack){
         const link=node('a','Inspect planet defences');link.href='#spectator/planet/'+member.planet_id+'/guards';raidResult.append(' ',link);
       }
       members.splice(members.indexOf(member),1);
       const restoreFocus=document.activeElement===control||document.activeElement===document.body;
       draw();
       if(restoreFocus)search.focus({preventScroll:true});
     }catch(error){if(visible())raidResult.textContent=label+' · '+String(error.message||error);}
     finally{
       checking.delete(member.player_id);
       for(const check of results.querySelectorAll('[data-check-raid]'))check.disabled=checking.has(check.dataset.checkRaid);
     }
   }
   function powerRequests(rows){
     const stations=new Map();
     for(const member of rows){
       if(!/^4-\d{1,9}$/.test(member.substation_id))continue;
       if(!stations.has(member.substation_id))stations.set(member.substation_id,[]);
       stations.get(member.substation_id).push(member);
     }
     if(!stations.size)return;
     const section=node('section',null,'guild-power-stations');
     if(!stationScope)section.append(node('h3','Affected stations'));
     const list=node('ul');
     for(const [id,affected] of [...stations].sort((a,b)=>b[1].length-a[1].length)){
       const count=affected.length;
       const item=node('li'),station=node('a',id);
       station.href='#energy/station/'+id+'/guild/'+guild.guild_id;
       const label=count+' matching '+(count===1?'member':'members');
       if(stationScope)item.append(node('span',label));
       else if(stationFilter===id)item.append(station,node('span',label));
       else{
         const show=button(label,()=>{
           stationFilter=id;stationList.value=id;page=0;draw();stationList.focus();
         },'text-button');
         show.setAttribute('aria-label','Show '+label+' at '+id);item.append(station,show);
       }
       const contribution=node('a','Review contribution');contribution.href='#energy/distribution/'+id+'/guild/'+guild.guild_id;
       contribution.setAttribute('aria-label','Review power contribution to '+id);item.append(contribution);
       if(window.ConsoleShareReference)item.append(button('Request power',()=>{
         const players=[...new Set(affected.map(member=>member.player_id))];
         // Keep the guild and station together even when the room belongs to another guild.
         const relatedIds=[guild.guild_id];
         if(players.length<=3&&players.every(player=>/^1-\d{1,9}$/.test(player)))relatedIds.push(...players);
         const [member]=affected;
         if(count===1&&member.under_attack&&/^2-\d{1,9}$/.test(member.planet_id))relatedIds.push(member.planet_id);
         const height=affected.every(row=>row.power_height===member.power_height)?member.power_height:null;
         window.ConsoleShareReference({id,name:'Substation',kind:'need_power',relatedIds,preferredGuild:guild.guild_id,
           powerObservation:{scope:'guild',height,members:affected},services,node,button,inspect});
       }));
       list.append(item);
     }
     section.append(list);results.append(section);
   }
   function memberPower(member) {
     if(member.online===true)return 'Powered';
     if(member.online===false)return 'Insufficient power';
     return 'Power unknown';
   }
   function openMember(member) {
     inspect(member.name||member.player_id,(detail,visible)=>{
       const identity=node('div',null,'actions');
       if(window.ConsolePortrait)identity.append(window.ConsolePortrait(node,member.pfp));
       identity.append(node('strong',member.player_id),node('span',memberPower(member)));
       if(member.under_attack)identity.append(node('strong','Under attack','guild-alert'));
       detail.append(identity);
       const destinations=node('div',null,'actions member-destinations');
       if(/^2-\d{1,9}$/.test(member.planet_id))window.ConsoleMapAction?.({host:destinations,id:member.planet_id,label:'Home planet '+member.planet_id,node,button,services});
       if(/^9-\d{1,9}$/.test(member.fleet_id))window.ConsoleMapAction?.({host:destinations,id:member.fleet_id,label:'Member fleet '+member.fleet_id,node,button,services});
       if(/^4-\d{1,9}$/.test(member.substation_id)){
         const station=node('a','Substation '+member.substation_id);
         station.href='#energy/station/'+member.substation_id+'/guild/'+guild.guild_id;
         destinations.append(station);
       }
       if(destinations.childElementCount)detail.append(destinations);
       facts(detail,[['Rank',member.rank],['Last action block',member.last_action_block],['Blocks since action',member.quiet_blocks]]);
       const actions=node('div',null,'actions');
       if(/^1-\d{1,9}$/.test(member.player_id)){
         if(window.ConsoleDirectMessage)actions.append(button('Message player',()=>window.ConsoleDirectMessage({player:member.player_id,name:member.name,services,node,button,inspect})));
         const record=node('a','Player record');
         record.href='#lab/lookup/object/'+member.player_id;
         actions.append(record);
       }
       if(window.ConsoleGuildMemberControls)actions.append(button('Manage member',()=>window.ConsoleGuildMemberControls({guild,member,services,node,button,inspect,facts})));
       detail.append(actions);
       if(window.ConsolePlayerChallenge)detail.append(window.ConsolePlayerChallenge({player:member.player_id,services,node,button,current:visible}));
       const refs=[{kind:'player',id:member.player_id}];
       const planet=/^2-\d{1,9}$/.test(member.planet_id)?{kind:'planet',id:member.planet_id}:null;
       const warning=member.under_attack&&planet;
       if(warning){
         if(/^9-\d{1,9}$/.test(member.under_attack.fleet))refs.push({kind:'fleet',id:member.under_attack.fleet});
         if(/^1-\d{1,9}$/.test(member.under_attack.by))refs.push({kind:'player',id:member.under_attack.by});
       }else if(planet)refs.push(planet);
       const activity=node('details',null,'guild-member-activity');
       activity.append(node('summary','Player and planet activity'));
       activity.ontoggle=()=>{
         if(!activity.open||!visible()||activity.childElementCount>1)return;
         activity.append(window.ConsoleObjectSummary({node,button,services,ping:{kind:warning?'raid_warning':'status',subject:warning?planet:null,refs},current:visible}));
       };
       detail.append(activity);
     });
   }
   function draw(){
     const term=query.trim().toLowerCase();
     const scope=members.filter(m=>(!stationFilter||recordedStation(m)===stationFilter)&&[m.name,m.player_id,m.planet_id,m.fleet_id,m.substation_id].join(' ').toLowerCase().includes(term));
     let rows=scope;
     for(const [key,label,matches] of conditions){
       const subset=key==='all'?scope:scope.filter(matches),control=conditionButtons.get(key);
       control.firstChild.textContent=subset.length.toLocaleString();
       control.setAttribute('aria-label',label+' · '+subset.length);
       control.setAttribute('aria-pressed',String(key===filter));
       if(key===filter)rows=subset;
     }
     defenceFilter.hidden=filter!=='power';
     if(filter==='power'){
       const attackedRows=rows.filter(m=>!!m.under_attack);
       defenceLabel.textContent='Under attack ('+attackedRows.length.toLocaleString()+')';
       if(attackedOnly)rows=attackedRows;
     }
     page=Math.min(page,Math.max(0,Math.ceil(rows.length/25)-1));
     reset.hidden=!query&&filter==='all'&&!stationFilter&&!attackedOnly;
     if(viewKey)rosterViews.set(viewKey,{query,filter,stationFilter,attackedOnly,page});
     results.replaceChildren();if(filter==='power')powerRequests(rows);const table=node('table'),head=node('thead'),tr=node('tr'),body=node('tbody'),scroll=node('div',null,'table-scroll guild-roster-scroll');scroll.tabIndex=0;scroll.setAttribute('role','region');scroll.setAttribute('aria-label','Guild members');['Member','Power / defence',...(stationScope?[]:['Station']),'Rank',''].forEach(label=>{const th=node('th',label);th.scope='col';tr.append(th);});head.append(tr);table.append(head,body);scroll.append(table);results.append(scroll);
    rows.slice(page*25,page*25+25).forEach(m=>{const row=node('tr'),name=node('td',null,'guild-member-identity'),condition=node('td');if(window.ConsolePortrait)name.append(window.ConsolePortrait(node,m.pfp));const profile=button(m.name||m.player_id,()=>openMember(m),'text-button');profile.setAttribute('aria-label','View member '+(m.name||m.player_id));name.append(profile);if(m.name&&m.name!==m.player_id)name.append(node('small',m.player_id));condition.append(node('span',memberPower(m)));if(m.under_attack){
        condition.append(node('strong','Under attack','guild-alert'));
        const attacker=m.under_attack.by;
        if(/^1-\d{1,9}$/.test(attacker)){
          const link=node('a',m.under_attack.by_name||attacker);
          link.href='#lab/lookup/object/'+attacker;link.title=attacker;
          const by=node('small','Attacker · ');by.append(link);condition.append(by);
        }
      }const station=node('td');
      if(/^4-\d{1,9}$/.test(m.substation_id)){
        const link=node('a',m.substation_id);link.href='#energy/station/'+m.substation_id+'/guild/'+guild.guild_id;station.append(link);
      }else station.textContent='Not recorded';
      row.append(name,condition);if(!stationScope)row.append(station);row.append(node('td',m.rank??'Unknown'));const action=node('td');
      if(unreadScope&&/^2-\d{1,9}$/.test(m.planet_id)){
        const check=button('Check raid',()=>checkRaid(m,check));
        check.dataset.checkRaid=m.player_id;check.disabled=checking.has(m.player_id);
        check.setAttribute('aria-label','Check raid for '+(m.name||m.player_id));action.append(check);
        window.ConsoleMapAction?.({host:action,id:m.planet_id,label:'Inspect planet',node,button,services});
      }
      if(m.under_attack&&/^2-\d{1,9}$/.test(m.planet_id)){
        window.ConsoleMapAction?.({host:action,id:m.planet_id,label:'Watch raid',node,button,services});
      }
      if(m.under_attack&&guild.me?.member&&/^2-\d{1,9}$/.test(m.planet_id)&&window.ConsoleGuildRally)
        action.append(button('Coordinate defence',()=>window.ConsoleGuildRally({guild,target:m,services,node,button,inspect,facts})));
      if(filter==='power'&&window.ConsoleDirectMessage&&/^1-\d{1,9}$/.test(m.player_id)){
        const message=button('Message',()=>window.ConsoleDirectMessage({player:m.player_id,name:m.name,services,node,button,inspect}),'text-button');
        message.setAttribute('aria-label','Message '+(m.name||m.player_id));action.append(message);
      }
      row.append(action);body.append(row);});if(!rows.length){const tr=node('tr'),td=node('td',unreadScope&&!members.length?(roster.members.length?'Every member has a recorded raid reading.':'No guild members returned.'):stationScope&&filter==='power'&&!term&&!attackedOnly?'No guild members at this station are recorded as short on power.':'No members match.');td.colSpan=stationScope?4:5;tr.append(td);body.append(tr);}
    const nav=node('div',null,'pagination'),previous=button('Previous',()=>{page--;draw();}),next=button('Next',()=>{page++;draw();});previous.disabled=page===0;next.disabled=(page+1)*25>=rows.length;nav.append(previous,node('span',rows.length+' matching · Page '+(page+1)+' of '+Math.max(1,Math.ceil(rows.length/25))),next);results.append(nav);
   }
   if(memberId&&!memberOpened){
     const member=members.find(row=>row.player_id===memberId);
     if(member){memberOpened=true;openMember(member);}
     else main.append(node('p','Player '+memberId+' is absent from the current guild roster.'));
   }
   search.oninput=()=>{query=search.value;page=0;draw();};draw();main.append(node('p','Power and defence use the available network snapshot. “Powered” describes energy supply, not whether a player is connected to the app.','muted'));
  }catch(error){if(current()&&request===generation){
    selectedGuild=null;title.querySelector('.guild-workspace-mark')?.remove();heading.textContent='Guild';
    title.querySelector('p').textContent=guildId||'';
    main.replaceChildren(node('p','Guild unavailable. '+(error.message||error)),button('Retry',load));
  }}}
  load();
 };
})();
