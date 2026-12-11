/* Dedicated Energy workspace, using native observations in their source units. */
(function(){
 'use strict';
 function power(raw){if(raw==null || raw==='' || !Number.isFinite(Number(raw)))return 'Unavailable';const n=Number(raw),abs=Math.abs(n),unit=abs>=1e9?['MW',1e9]:abs>=1e6?['kW',1e6]:abs>=1000?['W',1000]:['mW',1];return (n/unit[1]).toLocaleString(undefined,{maximumFractionDigits:3})+' '+unit[0];}
 window.ConsolePower=power;
 function shortfall(account){
   if(!account?.player_id)return null;
   const supply=account.supply_mw,draw=account.draw_mw,headroom=account.headroom_mw;
   const balance=Number.isSafeInteger(supply)&&supply>=0&&Number.isSafeInteger(draw)&&draw>=0?supply-draw:null;
   if(balance!==null && headroom!=null && headroom!==balance)return null;
   const reading=balance??headroom;
   return Number.isSafeInteger(reading)?Math.max(0,-reading):null;
 }
 window.ConsoleRentalBounds=function(provider){
   const fields=['capacity_min','capacity_max','duration_min','duration_max'];
   const limits={};
   for(const field of fields){
     const raw=provider?.[field];
     if(typeof raw!=='number'&&!(typeof raw==='string'&&/^\d+$/.test(raw)))return null;
     const n=Number(raw);
     if(!Number.isSafeInteger(n)||n<0)return null;
     limits[field]=n;
   }
   return limits.capacity_min<=limits.capacity_max&&limits.duration_min<=limits.duration_max?limits:null;
 };
 window.ConsoleEnergyQuotedRate=function(provider){
     const raw=provider.rate_amount,rate=Number(raw);
     if(typeof provider.rate_denom!=='string'||!provider.rate_denom.trim())return null;
     if(typeof raw!=='number' && !(typeof raw==='string' && /^\d+$/.test(raw)))return null;
     return Number.isSafeInteger(rate)&&rate>=0?rate:null;
   };
 window.ConsoleEnergy=({host,services,node,button,inspect,facts,current,embedded=false})=>{
  const stationRoute=location.hash;
  const memberRoute=!embedded&&/^#energy\/station\/(4-\d{1,9})\/members\/(flagged|incomplete|all|short)$/.exec(stationRoute);
  const guildReview=!embedded&&/^#energy\/(distribution|station)\/(4-\d{1,9})\/guild\/(0-\d{1,9})$/.exec(stationRoute);
  const scoped=guildReview?guildReview:memberRoute?['','station',memberRoute[1]]:!embedded&&/^#energy\/(station|substations|distribution|providers)\/(4-\d{1,9})$/.exec(stationRoute);
  let stationPage=null,opening=false;
  async function openStationControls(){
    if(opening||!current()||location.hash!==stationRoute)return;
    opening=true;
    try{
      const account=await services.accountContext();
      if(!current()||location.hash!==stationRoute)return;
      if(!/^1-\d{1,9}$/.test(account?.player_id||''))throw Error('Account unavailable.');
      const controls={services,node,button,inspect,facts,player:account.player_id};
      if(scoped?.[1]==='distribution')window.ConsoleDistribution({...controls,destination:scoped[2],guild:guildReview?.[3]});
      else if(scoped?.[1]==='providers')window.ConsoleEnergyProviders({...controls,station:scoped[2]});
      else window.ConsoleSubstations({...controls,selectedStation:scoped?.[2],onRecorded:stationPage?.refresh,nameOfPlayer:stationPage?.nameOfPlayer});
    }catch(error){
      if(current()&&location.hash===stationRoute)inspect('Station power',body=>body.append(node('p','Could not open station controls. '+String(error.message||error))));
    }finally{opening=false;}
  }
  if(scoped){
    stationPage=window.ConsoleEnergyStation({host,id:scoped[2],services,node,button,inspect,current,reopen:openStationControls,memberFilter:memberRoute?.[2],guild:guildReview?.[3]});
    if(scoped[1]!=='station')openStationControls();
    return;
  }
  let refreshSubview=null;
  host.replaceChildren();const header=node('header',null,'workspace-header'),intro=node('div');intro.append(node(embedded?'h3':'h1','Energy'),node('p','Supply, demand and distribution','muted'));header.append(intro,button('Refresh',()=>refreshSubview?refreshSubview():show(view)));host.append(header);let view='overview',player=null;const navigation=node('nav',null,'energy-navigation');navigation.setAttribute('aria-label','Energy views');if(!embedded)host.append(navigation);const views=new Map();[['overview','Overview'],['production','Production'],['infusions','Infusions'],['margins','Power margins'],['guild','Guild distribution'],['market','Market & agreements']].forEach(([id,label])=>{const control=node('a',label);control.href=id==='overview'?'#energy':'#energy/'+id;views.set(id,control);navigation.append(control);});
  if(!embedded&&['#energy/margins','#energy/margins/roster'].includes(stationRoute)){
    views.get('margins').setAttribute('aria-current','page');
    intro.querySelector('p').remove();
    const fromRoster=stationRoute.endsWith('/roster');
    const group=fromRoster?history.state?.armadaPowerGroup:null;
    if(fromRoster){
      if(!group?.operator||!Array.isArray(group.ids)||!group.ids.length){
        const back=node('a','Open Armada');back.href='#armada';
        host.append(node('p','Open power margins from the Armada roster to review a group.'),back);
        header.querySelector('button').hidden=true;
        return;
      }
      intro.append(button('Back to Armada roster',()=>history.back(),'text-button'));
    }
    refreshSubview=window.ConsolePowerMargins({host,services,node,button,current,inspect,group});
    return;
  }
  if(!embedded && stationRoute.split('/')[1]==='guild'){
    const match=/^#energy\/guild(?:\/(0-\d{1,9}))?$/.exec(stationRoute);
    if(!match){header.lastElementChild.hidden=true;host.append(node('p','Invalid guild distribution link.'));return;}
    views.get('guild').setAttribute('aria-current','page');
    refreshSubview=window.ConsoleGuildDistribution({host,services,node,button,inspect,current,guildId:match[1],intro});
    return;
  }
  const layout=node('div',null,'armada-layout'),main=node('section'),rail=node('aside',null,'control-rail');layout.append(main,rail);host.append(layout);let generation=0;
  const stationAlerts=node('section',null,'station-alerts');stationAlerts.hidden=true;rail.append(stationAlerts);
  rail.append(node('h2','Replication'),button('Limits and Behaviour mix',()=>window.ConsoleReplication({services,inspect,node,button,facts,operator:player})));
  rail.append(node('h2','Distribution'),button('Direct power',()=>window.ConsoleDistribution({services,node,button,inspect,player})));
  rail.append(button('Manage substations',()=>window.ConsoleSubstations({services,node,button,inspect,facts,player})));
  rail.append(node('h2','Transfers'),button('Send Alpha or tokens',()=>window.ConsoleTransfers({services,node,button,inspect,facts,operator:player})));
  let activeView=null,stationQuery='',stationFilter='all';
  async function show(next){
   rail.hidden=next==='market'&&!player;
   stationAlerts.hidden=true;const same=next===view;view=next;views.forEach((control,id)=>control.setAttribute('aria-current',id===view?'page':'false'));
   if(view==='overview'){activeView=null;return load();}
   if(same&&activeView&&(view!=='market'||player)){activeView.refresh();return;}
   activeView=null;const request=++generation;main.replaceChildren(node('p','Reading account…'));
   try{
    let account;
    try{account=await services.energy();}catch(error){if(next!=='market')throw error;}
    if(!current()||request!==generation)return;
    player=account?.player_id||null;
    rail.hidden=next==='market'&&!player;
    if(!player&&next!=='market')throw Error('Account unavailable.');
    intro.querySelector('p').textContent=player?'Account '+player:'Public market';
    const component=view==='production'?window.ConsoleProduction:view==='infusions'?window.ConsoleInfusions:window.ConsoleEnergyMarket;
    const extension=!embedded&&view==='market'&&/^#energy\/market\/extend\/(11-\d{1,9})$/.exec(location.hash);
    activeView=component({host:main,services,node,button,inspect,facts,current:()=>current()&&request===generation,player,shortfallMw:shortfall(account),marketSection:extension?'agreements':!embedded&&view==='market'?location.hash.split('/')[2]:null,initialFilter:!embedded&&location.hash==='#energy/production/extraction'?'mine':!embedded&&location.hash==='#energy/production/refining'?'refine':'all'});
    if(extension){
      if(player)window.ConsoleAgreementExtension({agreement:extension[1],player,services,node,button,inspect,
        onRecorded:()=>{if(current()&&request===generation)activeView?.refresh();}});
      else main.prepend(node('p','Select an account to extend this agreement.'));
    }
    if(player&&!embedded&&view==='market'){const action=location.hash.split('/')[2];if(action==='sell')window.ConsoleEnergySell({services,node,button,inspect,facts,player});else if(action==='providers')window.ConsoleEnergyProviders({services,node,button,inspect,facts,player});}
   }catch(error){if(current()&&request===generation){activeView=null;main.replaceChildren(node('p','Could not open this view. '+(error.message||error)),button('Retry',()=>show(view)));}}
  }
  function inspectStation(station){inspect(station.name || station.id,(body,visible)=>{body.append(window.ConsoleObjectSummary({node,button,services,ping:{kind:'status',refs:[{kind:'substation',id:station.id}]},current:visible}));});}
  async function load(){const request=++generation;main.replaceChildren(node('p','Reading energy…'));const [energy,stations]=await Promise.allSettled([services.energy(),services.stations()]);if(!current() || request!==generation)return;main.replaceChildren();
   if(energy.status==='fulfilled' && energy.value && typeof energy.value==='object'){
    const d=energy.value;player=d.player_id;intro.querySelector('p').textContent='Account '+(d.player_id || 'unavailable')+' · Read '+new Date().toLocaleTimeString();
    if(Number.isFinite(d.headroom_mw) && d.headroom_mw<0 && !(window.ConsoleEnergyBalance && Number.isFinite(d.supply_mw) && d.supply_mw>=0 && Number.isFinite(d.draw_mw) && d.draw_mw>=0 && d.supply_mw-d.draw_mw===d.headroom_mw)){const alert=node('section',null,'energy-warning');alert.append(node('h2','Demand exceeds supply'),node('p','Current shortfall: '+power(-d.headroom_mw)+'. Review distribution before adding Replicants.'));main.append(alert);}
    window.ConsoleEnergyBalance?.({host:main,data:d,node,power});
    if(shortfall(d)>0){
      const compare=node('a','Compare supply for this shortfall');
      compare.href='#energy/market/shortfall';main.append(compare);
    }
    main.append(node('h2','Energy lifecycle'));
    const stages=node('ol',null,'energy-stages');
    const wallet=d.wallet_g==null || !Number.isFinite(Number(d.wallet_g))?'Balance unavailable':Number(d.wallet_g).toLocaleString()+' g Alpha in wallet';
    for(const [title,href,art,reading] of [
      ['Extract ore','#energy/production/extraction','alpha-ore','Extraction cycles'],
      ['Refine Alpha','#energy/production/refining','alpha-matter',wallet],
      ['Infuse Alpha','#energy/infusions','energy',power(d.own_mw)+' generated'],
      ['Distribute power','#energy/substations','players',power(d.load_mw)+' allocated out']
    ]){
      const stage=node('li'),link=node('a'),icon=node('img');
      icon.src='../img/sui/icon/icon-'+art+'.png';icon.alt='';
      link.href=href;link.append(icon,node('strong',title),node('span',reading));stage.append(link);stages.append(stage);
    }
    main.append(stages);
    if(!embedded&&player&&services.production){
      services.production(false).then(snapshot=>{
        if(!current()||request!==generation||!main.contains(stages))return;
        const rows=snapshot?.rows;
        if(!Array.isArray(rows)||rows.find(r=>r.role==='primary')?.player_id!==d.player_id)return;
        for(const [stage,key] of [['extraction','mine_eta_s'],['refining','refine_eta_s']]){
          const observed=rows.filter(r=>!r.err&&Number.isFinite(r[key]));
          if(!observed.length)continue;
          const ready=observed.filter(r=>r[key]<=0).length;
          const link=stages.querySelector('a[href="#energy/production/'+stage+'"]');
          const count=node('span',ready+' ready / '+observed.length+' observed');
          if(stage==='extraction')link.querySelector('span').replaceWith(count);
          else link.append(count);
        }
      }).catch(()=>{}); // The stage links remain usable without a roster reading.
    }
    const observations=node('dl',null,'energy-readings');[['Own generation',d.own_mw],['Received share',d.shared_mw],['Rented',d.rented_mw],['Total supply',d.supply_mw],['Total draw',d.draw_mw],['Headroom',d.headroom_mw]].forEach(([title,value])=>{const group=node('div');group.append(node('dt',title),node('dd',power(value)));observations.append(group);});if(!Number.isFinite(d.supply_mw)||!Number.isFinite(d.draw_mw)||d.supply_mw<0||d.draw_mw<0)main.append(observations);
   }else{player=null;main.append(node('p','Account energy unavailable. '+(energy.reason?.message || energy.reason || 'No observation returned.')));}
   main.append(node('h2','Station distribution'));
   if(stations.status==='fulfilled' && Array.isArray(stations.value?.substations)){
    const affected=new Map(), incomplete=new Map(), confirmed=new Map();
    const hasReading=member=>Number.isFinite(member.share_mw)&&Number.isFinite(member.headroom_mw);
    for(const member of stations.value.cells||[]){
      if(!member.substation)continue;
      if(!hasReading(member)){
        if(!incomplete.has(member.substation))incomplete.set(member.substation,[]);
        incomplete.get(member.substation).push(member);
      }
      if(member.dark!==true&&!(hasReading(member)&&member.headroom_mw<0))continue;
      if(hasReading(member)&&member.headroom_mw<0)
        confirmed.set(member.substation,(confirmed.get(member.substation)||0)+1);
      if(!affected.has(member.substation))affected.set(member.substation,[]);
      affected.get(member.substation).push(member);
    }
    const destinations=new Set((energy.value?.destinations||[]).map(dest=>dest.id));
    function stationImpact(cell,station){
      const members=affected.get(station.id)||[];
      const missing=incomplete.get(station.id)||[];
      const unread=missing.filter(member=>member.dark!==true);
      function memberItem(member,reading){
        const item=node('li'),link=node('a',member.name||member.id);
        if(/^1-\d{1,9}$/.test(member.id))link.href='#lab/lookup/object/'+member.id;
        item.append(link,node('span',' · '+reading));return item;
      }
      if(members.length){
        const detail=node('details'),list=node('ul');
        detail.append(node('summary',members.length+' flagged'));
        const deficit=m=>hasReading(m)?Math.max(0,-m.headroom_mw):0;
        members.sort((a,b)=>deficit(b)-deficit(a));
        for(const member of members.slice(0,5))list.append(memberItem(member,hasReading(member)?(deficit(member)?power(deficit(member))+' short':power(member.headroom_mw)+' headroom'):'Reading incomplete'));
        detail.append(list);
        if(/^4-\d{1,9}$/.test(station.id)){
          if(members.length>5){
            const full=node('a','Review all '+members.length.toLocaleString()+' flagged readings');
            full.href='#energy/station/'+station.id+'/members/flagged';detail.append(full);
          }
          const roster=node('a','View affected Replicants in Armada');
          roster.href='#armada/station/'+station.id+'/affected';detail.append(roster);
        }
        cell.append(detail);
      }else if(!missing.length||station.dark>0){
        cell.textContent=Number.isInteger(station.dark)?String(station.dark):'Unavailable';
      }
      if(unread.length){
        const details=node('details'),list=node('ul');
        details.append(node('summary',unread.length+' incomplete'));
        for(const member of unread.slice(0,5))list.append(memberItem(member,'Reading incomplete'));
        details.append(list);
        if(/^4-\d{1,9}$/.test(station.id)){
          const full=node('a','Review incomplete readings');
          full.href='#energy/station/'+station.id+'/members/incomplete';details.append(full);
        }
        cell.append(details);
      }
    }
    const controls=node('div',null,'actions'),search=node('input'),filter=node('select'),label=node('label','Station readings ');
    search.type='search';search.placeholder='Station name or ID';search.setAttribute('aria-label','Find station by name or ID');search.value=stationQuery;
    for(const [key,title] of [['all','All stations'],['flagged','Flagged members'],['short','Confirmed shortfalls'],['incomplete','Incomplete readings']]){
      const option=node('option',title);option.value=key;filter.append(option);
    }
    filter.value=stationFilter;label.append(filter);
    controls.append(search,label);main.append(controls);
    const stationCount=s=>Math.max(Number.isInteger(s.dark)?s.dark:0,affected.get(s.id)?.length||0);
    const ordered=stations.value.substations.slice().sort((a,b)=>stationCount(b)-stationCount(a));
    stationAlerts.replaceChildren();
    const flagged=ordered.filter(s=>confirmed.has(s.id) && /^4-\d{1,9}$/.test(s.id)).sort((a,b)=>confirmed.get(b.id)-confirmed.get(a.id));
    if(flagged.length){
      stationAlerts.hidden=false;
      stationAlerts.append(node('h2','Stations needing power'));
      const list=node('ul');
      for(const station of flagged.slice(0,3)){
        const item=node('li'),link=node('a',station.name||station.id);
        link.href='#armada/station/'+station.id+'/affected';
        item.append(link,node('span',confirmed.get(station.id)+' short on power'));list.append(item);
      }
      stationAlerts.append(list);
      if(flagged.length>3)stationAlerts.append(button('Show all stations short on power',()=>{
        search.value='';filter.value='short';filterRows();search.focus();
      }));
    }
    const stationRows=[];
    const scroll=node('div',null,'table-scroll');scroll.tabIndex=0;scroll.setAttribute('role','region');scroll.setAttribute('aria-label','Station distribution');const table=node('table'),head=node('thead'),tr=node('tr');['Station','Supply','Connections','Member share','Affected in Armada',''].forEach(t=>{const th=node('th',t);th.scope='col';tr.append(th);});head.append(tr);const body=node('tbody');table.append(head,body);ordered.forEach(s=>{const row=node('tr'),who=node('td');const stationName=node(/^4-\d{1,9}$/.test(s.id)?'a':'strong',s.name || s.id);if(stationName.tagName==='A')stationName.href='#energy/station/'+s.id;who.append(stationName);if(s.name && s.name!==s.id)who.append(node('small',s.id));row.append(who,node('td',power(s.capacity_mw)),node('td',s.connections??'Unavailable'),node('td',power(s.share_mw)));const impact=node('td');stationImpact(impact,s);row.append(impact);const action=node('td',null,'station-row-actions');
    if(player&&confirmed.has(s.id)&&/^4-\d{1,9}$/.test(s.id)&&window.ConsoleEnergyProviders){
      action.append(button('Provider agreements',()=>window.ConsoleEnergyProviders({services,node,button,inspect,facts,player,station:s.id})));
    }
    if(confirmed.has(s.id)&&window.ConsoleShareReference)action.append(button('Request power in Comms',()=>{
      const short=affected.get(s.id).filter(m=>hasReading(m)&&m.headroom_mw<0);
      window.ConsoleShareReference({id:s.id,name:s.name,kind:'need_power',relatedIds:short.map(m=>m.id),
        powerObservation:{scope:'armada',height:stations.value.height,members:short},services,node,button,inspect});
    }));
    if(player&&destinations.has(s.id))action.append(button('Direct power',()=>window.ConsoleDistribution({services,node,button,inspect,player,destination:s.id})));
    if(s.id)action.append(button('Inspect',()=>inspectStation(s)));row.append(action);body.append(row);stationRows.push({row,station:s});});
    const empty=node('tr'),message=node('td');message.colSpan=6;empty.append(message);body.append(empty);
    function filterRows(){
      stationQuery=search.value;stationFilter=filter.value;
      const term=stationQuery.trim().toLowerCase();
      let matches=0;
      for(const {row,station} of stationRows){
        const included=stationFilter==='all'||(stationFilter==='flagged'&&stationCount(station)>0)||
          (stationFilter==='short'&&confirmed.has(station.id))||(stationFilter==='incomplete'&&incomplete.has(station.id));
        row.hidden=!included || ![station.name,station.id].join(' ').toLowerCase().includes(term);
        if(!row.hidden)matches++;
      }
      empty.hidden=matches>0;
      message.textContent=stationRows.length?'No stations match these filters.':'No stations returned for this scope.';
    }
    search.oninput=filter.onchange=filterRows;filterRows();scroll.append(table);main.append(scroll);
   }else main.append(node('p','Station observations unavailable. Refresh to retry.'));
  }
  if(!embedded&&stationRoute==='#energy/substations')openStationControls();
  if(!embedded&&location.hash==='#energy/transfers')services.energy().then(d=>{if(current())window.ConsoleTransfers({services,node,button,inspect,facts,operator:d.player_id});}).catch(error=>main.append(node('p',String(error.message||error))));
  show(!embedded && ['production','infusions','market'].includes(location.hash.split('/')[1])?location.hash.split('/')[1]:'overview');
 };
})();
