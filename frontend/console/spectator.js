(function(){
 'use strict';
 window.ConsoleSpectator=({host,services,node,button,inspect,facts,current,routeHash=location.hash,detailOnly=false,activityFirst=false,deckSection=null})=>{
  const watch=/^#spectator\/raids\/(incoming|outgoing)$/.exec(routeHash);
  let generation=0,query='',scope=deckSection?.scope??watch?.[1]??'active';const terminal=new Set(['attackerDefeated','attackerRetreated','raidSuccessful','demilitarized']);const words=s=>String(s || 'Unavailable').replace(/([a-z])([A-Z])/g,'$1 $2').replaceAll('_',' ');
  const activeRaid=new Set(['initiated','ongoing','shieldsVulnerable']);
  function raidWarning(host,{planet,fleet,attacker,defender,status,secure,height},currentReading){
    if(!window.ConsoleShareReference||!activeRaid.has(status)||!/^2-\d{1,9}$/.test(planet))return;
    const participants=[['Defender',defender],['Attacker',attacker]].filter(([,id])=>/^1-\d{1,9}$/.test(id));
    const relatedIds=participants.map(([,id])=>id);
    if(/^9-\d{1,9}$/.test(fleet))relatedIds.unshift(fleet);
    const observation=typeof secure==='boolean'?(secure?'Shield secure':'Shield breached'):'Raid '+words(status);
    const atBlock=Number.isSafeInteger(height)&&height>0?' at block '+height.toLocaleString():'';
    const notes=[observation+atBlock];
    for(const [role,id] of participants)notes.push(role+' '+id);
    const warn=button('Share raid warning',()=>{
      if(currentReading()&&host.contains(warn))window.ConsoleShareReference({
        id:planet,name:'Planet',kind:'raid_warning',relatedIds,note:notes.join(' · '),services,node,button,inspect
      });
    },'text-button');
    host.append(warn);
  }
  function coordination(body,id,visible){
    const actions=node('div',null,'actions'),lookup=node('a','Inspect object');
    const kind=id.startsWith('2-')?'planet':'fleet';
    lookup.textContent='Inspect '+kind+' '+id;
    lookup.href='#lab/lookup/object/'+encodeURIComponent(id);
    if(!window.__BOARD_WEB__||!routeHash.startsWith('#spectator/struct/'))window.ConsoleMapAction?.({host:actions,id,node,button,services});
    actions.append(lookup);
    if(kind==='planet'&&window.ConsolePlanetConstruction)actions.append(button('Construction slots',()=>{
      if(visible())inspect('Planet construction',(host,current)=>window.ConsolePlanetConstruction({host,planet:id,services,node,button,current}));
    }));
    if(window.ConsoleObjectConversation)actions.append(button('Discuss '+kind,()=>{
      if(visible())window.ConsoleObjectConversation({id,services,node,button,inspect});
    }));
    if(window.ConsoleShareReference)actions.append(button('Share in Comms',()=>{
      if(visible())window.ConsoleShareReference({id,name:kind==='fleet'?'Fleet':'Planet',services,node,button,inspect});
    }));
    body.append(actions);
  }
  function fleet(id,structId){inspect((structId?'Struct '+structId+' · Fleet ':'Fleet · ')+id,(body,visible)=>{coordination(body,id,visible);window.ConsoleSpectatorFleet({body,fleet:id,structId,services,node,button,facts,inspect,current:visible});});}
  function detail(raid,autoWatch=false,structId,guards=false){
    const planet=raid.planet_id;
    inspect((structId?'Struct '+structId+' · Planet ':guards?'Planet defences · ':activityFirst?'Planet activity · ':'Raid · ')+planet,async(body,visible)=>{
      coordination(body,planet,visible);
      const snapshotHost=node('section',null,'spectator-snapshot'),history=node('section');
      snapshotHost.append(node('p','Reading planet state…'));
      if(activityFirst){
        const heading=node('h3','Current planet state');heading.tabIndex=-1;
        const jump=button('Jump to current planet state',()=>{heading.focus();heading.scrollIntoView({block:'start'});});
        body.append(jump,history,heading,snapshotHost);
      }else body.append(snapshotHost,history);
      const returnButton=document.querySelector('.shell-header .message-return');
      if(returnButton&&guards)body.prepend(button(returnButton.textContent,()=>returnButton.click(),'text-button'));
      const activity=window.ConsolePlanetHistory({host:history,planet,services,node,button,current:visible,inspect});
      const view=structId?{mode:'map',selected:structId,focusStruct:structId}:guards?{side:'defender',guardRole:'command'}:{};let painted=false;
      function paint(s){
        if(guards&&!painted)view.selected=s.structs?.find(unit=>unit.side==='defender'&&unit.is_command)?.id;
        painted=true;snapshotHost.replaceChildren();
        const readings=guards?node('details'):snapshotHost;
        if(guards)readings.append(node('summary','Planet and raid readings'));
        facts(readings,[['Planet',s.planet_id],['Defender',s.owner_name || s.owner],['Attacker',s.raider_name || s.raider_id],['Status',words(s.raid_status)],['Shield',s.planetary_shield],['Stored ore',s.stored_ore],['Observed block',s.height],['Defender charge',s.owner_charge],['Attacker charge',s.raider_charge],['Defender energy',s.owner_energy]]);
        raidWarning(readings,{planet:s.planet_id,fleet:s.raiding_fleet,attacker:s.raider_id,defender:s.owner,
          status:s.raid_status,secure:s.owner_defenses_secure,height:s.height},visible);
        if(activeRaid.has(s.raid_status)&&/^9-\d{1,9}$/.test(s.raiding_fleet||'')){
          const follow=node('a','Watch raiding fleet '+s.raiding_fleet);
          follow.href='#spectator/fleet/'+s.raiding_fleet;
          snapshotHost.append(follow);
        }
        window.ConsoleSpectatorRoster({host:snapshotHost,snapshot:s,mapId:planet,services,node,button,facts,view});
        if(guards)snapshotHost.append(readings);
      }
      const live=window.ConsoleSpectatorLive?.({body,planet,services,node,button,current:visible,onSnapshot:paint,autoWatch,needsInitial:true,onLog:activity.receive});
      async function readState(){
        try{
          const result=await services.raidState(planet);
          if(!visible()||painted)return;
          if(result?.snapshot?.planet_id!==planet)throw Error(result?.reason || 'No verified snapshot returned.');
          if(live)live.initialRead(result);else paint(result.snapshot);
        }catch(error){if(visible()&&!painted)snapshotHost.replaceChildren(node('p','Current planet state unavailable. '+String(error.message || error)),button('Retry planet reading',()=>{
          snapshotHost.replaceChildren(node('p','Reading planet state…'));readState();
        }));}
      }
      await readState();
    });
  }
  function observations(){
    const title=deckSection?.title||'Spectator';
    const heading=node(deckSection?'h3':'h1',title),header=node('header',null,'workspace-header');
    const refresh=button('Refresh',()=>read()),filters=node('div',null,'actions');
    const search=node('input'),select=node('select'),direct=node('div',null,'actions');
    const automatic=node('input'),autoLabel=node('label'),status=node('p',null,'muted'),content=node('section',null,'raid-observations');
    let data=null,busy=false,timer;
    const visible=()=>current()&&host.contains(header);
    header.append(heading,refresh);
    search.type='search';search.placeholder='Find by object or player ID';search.className='raid-search';search.setAttribute('aria-label','Find raids');
    const scopes=[['active','Active observations'],...(deckSection?[['live','Live raids']]:[]),['ours','Our accounts'],['incoming','Active raids against our accounts'],['outgoing','Active raids by our accounts'],['all','All observations'],['stale','Stale observations'],['finished','Finished raids']];
    for(const [value,label] of scopes){const option=node('option',label);option.value=value;select.append(option);}
    select.value=scope;select.setAttribute('aria-label','Raid scope');
    automatic.type='checkbox';automatic.checked=Boolean(deckSection);
    autoLabel.className='raid-auto-refresh';autoLabel.append(automatic,document.createTextNode('Auto-refresh'));
    filters.append(search,select,autoLabel);
    status.setAttribute('role','status');host.replaceChildren(header,filters,direct,status,content);

    search.oninput=()=>{
      query=search.value.trim();
      direct.replaceChildren();
      if(/^(2|5|9)-\d{1,9}$/.test(query))window.ConsoleMapAction?.({host:direct,id:query,node,button,services});
      draw();
    };
    select.onchange=()=>{
      scope=select.value;
      if(!deckSection&&(location.hash==='#spectator'||/^#spectator\/raids\/(incoming|outgoing)$/.test(location.hash))){
        const hash=['incoming','outgoing'].includes(scope)?'#spectator/raids/'+scope:'#spectator';
        if(location.hash!==hash)history.replaceState(history.state,'',hash);
      }
      draw();
    };
    automatic.onchange=schedule;
    host.consoleCleanup=()=>{clearTimeout(timer);++generation;};

    function schedule(){
      clearTimeout(timer);
      if(automatic.checked&&!busy&&visible())timer=setTimeout(read,10000);
    }
    function inScope(r){
      switch(scope){
        case 'active':return r.live&&!r.stale&&!terminal.has(r.status);
        case 'live':return r.live;
        case 'stale':return r.stale;
        case 'finished':return terminal.has(r.status);
        case 'incoming':
        case 'outgoing':
          return r.live&&!r.stale&&!terminal.has(r.status)&&
            (r.our_side==='both'||r.our_side===(scope==='incoming'?'defender':'attacker'));
        case 'ours':return ['attacker','defender','both'].includes(r.our_side);
        default:return true;
      }
    }
    function shields(raid){
      const cell=node('td'),shield=raid.shield;
      if(!raid.live||raid.stale||!shield||typeof shield.defenses_secure!=='boolean'||!window.ShieldReadout){
        cell.textContent=terminal.has(raid.status)?'—':'Unknown';return cell;
      }
      const reading=window.ShieldReadout.readout(shield.defenses_secure,raid.status,shield.planetary_shield,shield.block_start_raid,data.height);
      cell.textContent={secure:'Secure',breached:'Breached',vulnerable:'Vulnerable'}[reading.state]||'Unknown';
      if(reading.state){
        const icon=node('img');icon.alt='';
        icon.src='../img/non_standard_icons/shield_'+reading.state+'_raid_enemy.png';
        cell.prepend(icon);
      }
      if(reading.warning)cell.className='shield-warning';
      if(reading.state==='breached'&&data.height>0&&shield.block_start_raid>0&&shield.planetary_shield>0){
        cell.append(node('small',reading.text+' estimate'));
      }
      return cell;
    }
    function draw(){
      if(!data)return;
      const focused=document.activeElement,row=focused?.closest('tr');
      const restore=row&&content.contains(row)?{planet:row.dataset.planet,label:focused.textContent}:null;
      const term=query.toLowerCase();
      const matching=data.raids.filter(r=>[r.planet_id,r.fleet_id,r.attacker,r.defender].some(id=>id&&id.toLowerCase().includes(term)));
      const rows=matching.filter(inScope);
      const count=node('p',rows.length.toLocaleString()+(rows.length===1?' matching observation':' matching observations'));
      if(data.height>0)count.append(document.createTextNode(' · Block '+data.height.toLocaleString()));
      content.replaceChildren(count);
      if(data.unidentified>0&&['ours','incoming','outgoing'].includes(scope))content.append(node('p','Account scope may omit raids. '+data.unidentified.toLocaleString()+' observations were outside the identity lookup limit.','muted'));
      if(rows.length){
        const scroll=node('div',null,'table-scroll'),table=node('table'),head=node('thead'),labels=node('tr'),body=node('tbody');
        scroll.tabIndex=0;scroll.setAttribute('role','region');scroll.setAttribute('aria-label','Raid observations');
        for(const label of ['Planet','Shield','Raid status','Attacker','Defender']){
          const th=node('th',label);th.scope='col';labels.append(th);
        }
        for(const raid of rows){
          const tr=node('tr'),planet=node('td',raid.planet_id),attacker=node('td',raid.attacker||'Unknown'),defender=node('td',raid.defender||'Unknown');
          tr.dataset.planet=raid.planet_id;
          const raidStatus=node('td',words(raid.status)+(raid.stale?' · Stale':''));
          if(raid.updated_ms){
            const time=node('small',new Date(raid.updated_ms).toLocaleString());time.title='Last status change';raidStatus.append(time);
          }
          raidStatus.append(button('Inspect raid',()=>detail(raid),'text-button'));
          if(['attacker','both'].includes(raid.our_side))attacker.append(node('small','Our account','raid-ours'));
          if(['defender','both'].includes(raid.our_side))defender.append(node('small','Our account','raid-ours'));
          if(raid.fleet_id)attacker.append(button('Fleet '+raid.fleet_id,()=>fleet(raid.fleet_id),'text-button'));
          window.ConsoleMapAction?.({host:planet,id:raid.planet_id,node,button,services});
          if(window.ConsoleRaidReturn&&raid.live&&!terminal.has(raid.status)&&['attacker','both'].includes(raid.our_side)&&/^9-\d{1,9}$/.test(raid.fleet_id||'')){
            attacker.append(button('Review return',()=>window.ConsoleRaidReturn({fleet:raid.fleet_id,planet:raid.planet_id,services,node,button,inspect,facts}),'text-button'));
          }
          if(raid.live&&!raid.stale)raidWarning(raidStatus,{planet:raid.planet_id,fleet:raid.fleet_id,attacker:raid.attacker,defender:raid.defender,
            status:raid.status,secure:raid.shield?.defenses_secure,height:data.height},()=>visible()&&content.contains(tr));
          tr.append(planet,shields(raid),raidStatus,attacker,defender);
          body.append(tr);
        }
        head.append(labels);table.append(head,body);scroll.append(table);content.append(scroll);
      }else{
        content.append(node('p',scope==='active'&&!query?'No active raids observed.':'No raids match these filters.'));
        if(scope!=='all'&&matching.length){
          const browse=button('Show '+matching.length.toLocaleString()+(matching.length===1?' observation':' observations')+' across all scopes',()=>{
            select.value='all';select.onchange();select.focus();
          },'text-button');
          content.append(browse);
        }
      }
      if(restore){
        const next=[...content.querySelectorAll('tbody tr')].find(tr=>tr.dataset.planet===restore.planet);
        ([...(next?.querySelectorAll('button,a')||[])].find(el=>el.textContent===restore.label)||search).focus({preventScroll:true});
      }
    }
    async function read(){
      if(busy||!visible())return;
      const request=++generation;busy=true;clearTimeout(timer);refresh.disabled=true;
      if(!data)status.textContent='Reading raid observations…';
      try{
        const fresh=await services.raids();
        if(!visible()||request!==generation)return;
        if(!Array.isArray(fresh?.raids))throw Error('Raid observations were not returned.');
        const changed=!data||data.height!==fresh.height||data.unidentified!==fresh.unidentified||JSON.stringify(data.raids)!==JSON.stringify(fresh.raids);
        data=fresh;
        if(changed)draw();
        status.textContent='';refresh.textContent='Refresh';
      }catch(error){
        if(!visible()||request!==generation)return;
        status.textContent=(data?'Refresh failed. Showing the previous observations. ':'Raid observations unavailable. ')+String(error.message||error);
        refresh.textContent='Retry';
      }finally{
        if(visible()&&request===generation){busy=false;refresh.disabled=false;schedule();}
      }
    }
    read();
  }
  if(!detailOnly)observations();
  const unit=/^#spectator\/struct\/(5-\d{1,9})$/.exec(routeHash);
  if(unit){
    const id=unit[1];
    inspect('Locate Struct '+id,(body,visible)=>{
      async function locate(){
        body.replaceChildren(node('p','Reading the location of Struct '+id+'…'));
        try{
          const target=await window.ConsoleCommandSyntax.locateStruct(id,ids=>services.objectRecords(ids));
          if(!current()||!visible())return;
          if(target.startsWith('2-'))detail({planet_id:target},!detailOnly,id);
          else fleet(target,id);
        }catch(error){
          if(!current()||!visible())return;
          const record=node('a','Inspect Struct '+id);record.href='#lab/lookup/object/'+id;
          body.replaceChildren(node('p',error.message||String(error)),button('Retry location',locate),record);
        }
      }
      locate();
    });
    return;
  }
  const guards=/^#spectator\/planet\/(2-\d{1,9})\/guards$/.exec(routeHash);
  if(guards){detail({planet_id:guards[1]},!detailOnly,null,true);return;}
  const target=/^#spectator\/(planet|fleet)\/((?:2|9)-\d{1,9})$/.exec(routeHash);if(target&&((target[1]==='planet'&&target[2].startsWith('2-'))||(target[1]==='fleet'&&target[2].startsWith('9-')))){if(target[1]==='planet')detail({planet_id:target[2]},!detailOnly&&!activityFirst);else fleet(target[2]);}
 };
})();
