(function(){
 'use strict';
 const codes={guild:0,player:1,replicant:1,planet:2,raid:2,reactor:3,substation:4,struct:5,allocation:6,fleet:9,provider:10,agreement:11};
 const valid=ref=>ref && Object.hasOwn(codes,ref.kind) && new RegExp('^'+codes[ref.kind]+'-[0-9]{1,9}$').test(ref.id);
 const stationRequest=window.ConsoleIsStationPowerRequest=ping=>ping?.kind==='need_power'&&ping.subject?.kind==='substation'&&valid(ping.subject);
 const planetWarning=ping=>ping?.kind==='raid_warning'&&['planet','raid'].includes(ping.subject?.kind)&&valid(ping.subject);
 function hasFallback(message,label,applies){
   const ping=message.ping;
   if(!applies(ping)||!Array.isArray(ping.refs)||!ping.refs.every(valid))return false;
   const ids=[...new Set([ping.subject.id,...ping.refs.map(r=>r.id)])];
   return message.body===[label,ids.join(', '),ping.note].filter(Boolean).join(' · ');
 }
 window.ConsoleHasStatusFallback=message=>{
   const p=message.ping;
   if(p?.kind!=='status'||p.subject||!Array.isArray(p.refs)||!p.refs.length||!p.refs.every(valid))return false;
   const ids=p.refs.map(r=>r.id);
   if(p.comparison&&!window.StructsAttemptComparison?.valid(p.comparison,ids))return false;
   return message.body===['Status',ids.join(', '),p.note].filter(Boolean).join(' · ');
 };
 window.ConsoleHasPowerRequestFallback=message=>hasFallback(message,'Need power',stationRequest);
 window.ConsoleHasRaidWarningFallback=message=>hasFallback(message,'Raid warning',planetWarning);
 window.ConsoleObjectSummary=({node,button,services,ping,message,network,current,inspect,facts,room,requestReply,inThread=false,inline=false})=>{
  const host=node('section',null,'shared-object'),labels={raid_warning:'Raid warning',need_power:'Need power',cluster_call:'Cluster call',target:'Target',status:'Status',rally:'Rally'};
  const warningRoute=planetWarning(ping)&&window.StructsRaidWarningRoute?.(network?.guild_id,room?.room_id,message?.event_id,network?.user_id,inThread);
  const request=stationRequest(ping);
  const refs=[ping.subject,...(Array.isArray(ping.refs)?ping.refs:[])].filter(valid);
  const unique=[...new Map(refs.map(r=>[r.kind+':'+r.id,r])).values()].slice(0,8);
  const guilds=unique.filter(ref=>ref.kind==='guild');
  const structStatus=!inline&&ping.kind==='status'&&!ping.subject&&!ping.comparison&&unique[0]?.kind==='struct'&&
    (unique.length===1||(unique.length===2&&codes[unique[1].kind]===1));
  const heading=node('h4',request?'Power request':labels[ping.kind] || 'Shared objects');
  let details=host;
  if(!inline)host.append(heading);
  if(ping.kind==='status'&&!ping.subject&&ping.comparison&&window.StructsAttemptComparison?.valid(ping.comparison,unique.map(ref=>ref.id))){
    heading.textContent='Transaction attempts';
    const pair=window.StructsAttemptComparison.disclosure(ping.comparison);
    host.append(pair);
    details=node('details');details.append(node('summary','Current object readings'));host.append(details);
  }
  if(structStatus){
    const unit=node('a',unique[0].id);unit.href='#lab/lookup/object/'+unique[0].id;
    heading.replaceChildren(document.createTextNode('Struct status · '),unit);
  }
  const stationStatus=!inline&&ping.kind==='status'&&!ping.subject&&!ping.comparison&&unique[0]?.kind==='substation'&&
    unique.slice(1).every(ref=>ref.kind==='agreement');
  if(stationStatus){
    const station=node('a','Substation '+unique[0].id);
    station.href='#energy/station/'+unique[0].id;
    heading.replaceChildren(station);
  }
  if(request){
    host.classList.add('station-power-request');
    const station=node('a','Substation '+ping.subject.id);
    station.href='#energy/station/'+ping.subject.id+(guilds.length===1?'/guild/'+guilds[0].id:'');heading.append(station);
  }
  if(ping.note)host.append(node('p',ping.note));
  if(stationStatus){
    if(unique.length>1){
      const links=node('div',null,'request-references');
      links.append(node('span',unique.length===2?'Linked agreement':'Linked agreements'));
      for(const agreement of unique.slice(1)){
        const link=node('a',agreement.id);link.href='#lab/lookup/object/'+agreement.id;
        link.setAttribute('aria-label','Inspect agreement '+agreement.id);links.append(link);
      }
      host.append(links);
    }
    details=node('details');details.append(node('summary','Object details and activity'));host.append(details);
  }
  if(structStatus){
    const actions=node('div',null,'actions');
    window.ConsoleMapAction?.({host:actions,id:unique[0].id,label:'Show on map',node,button,services});
    if(unique[1]){
      const player=node('a','Player '+unique[1].id);player.href='#lab/lookup/object/'+unique[1].id;actions.append(player);
    }
    host.append(actions);details=node('details');details.append(node('summary','Object details and activity'));host.append(details);
  }
  if(!unique.length){host.append(node('p','Object references unavailable.'));return host;}
  if(request){
    const related=unique.filter(ref=>ref.id!==ping.subject.id);
    const actions=node('div',null,'actions');
    if(inspect&&window.ConsoleDistribution){
      const feedback=node('span');feedback.setAttribute('role','status');
      const reviewPower=async()=>{
        if(direct.disabled||!current())return;
        direct.disabled=true;feedback.textContent='';
        try{
          const account=await services.accountContext();
          if(!current()||!host.isConnected)return;
          if(!/^1-\d{1,9}$/.test(account?.player_id||''))throw Error('Active player unavailable.');
          const player=network?.as_player||account.player_id;
          window.ConsoleDistribution({services,node,button,inspect,player,operator:account.player_id,
            guild:guilds.length===1?guilds[0].id:undefined,scopedSource:player!==account.player_id,destination:ping.subject.id,requestReply});
        }catch(error){if(current()&&host.isConnected)feedback.textContent=String(error.message||error);}
        finally{direct.disabled=false;}
      };
      const direct=button('Review power contribution',reviewPower,'primary');
      if(requestReply)host.reviewPowerContribution=reviewPower;
      actions.append(direct,feedback);
    }
    for(const guild of guilds){
      const members=node('a','Guild members at this station · '+guild.id);
      members.href='#guild/'+guild.id+'/members/station/'+ping.subject.id;actions.append(members);
    }
    const roster=node('a','Affected Replicants in your Armada');
    roster.href='#armada/station/'+ping.subject.id+'/affected';actions.append(roster);host.append(actions);
    const objects=related.filter(ref=>ref.kind!=='guild');
    if(objects.length){
      const players=objects.every(ref=>codes[ref.kind]===1);
      const links=node('div',null,'request-references');
      links.append(node('span',players?(objects.length===1?'Linked player':'Linked players'):'Linked objects'));
      for(const ref of objects){
        const label=players?ref.id:ref.kind[0].toUpperCase()+ref.kind.slice(1)+' '+ref.id;
        const link=node('a',label);link.href='#lab/lookup/object/'+ref.id;
        link.setAttribute('aria-label','Inspect '+ref.kind+' '+ref.id);links.append(link);
      }
      host.append(links);
    }
    details=node('details');details.append(node('summary','Object details and activity'));host.append(details);
  }
  if(planetWarning(ping)){
    host.classList.add('raid-warning-message');
    const planet=ping.subject.id,watch=node('a','Planet '+planet);
    watch.href='#spectator/planet/'+planet;heading.append(watch);
    const actions=node('div',null,'actions');
    const guards=node('a','Inspect planet defences');guards.href='#spectator/planet/'+planet+'/guards';actions.append(guards);
    if(!window.__BOARD_WEB__)window.ConsoleMapAction?.({host:actions,id:planet,node,button,services,warningRoute});
    for(const ref of unique.filter(ref=>ref.id!==planet)){
      const fleet=ref.kind==='fleet';
      const label=fleet?'Follow fleet':ref.kind[0].toUpperCase()+ref.kind.slice(1);
      const link=node('a',label+' '+ref.id);
      link.href=fleet?'#spectator/fleet/'+ref.id:'#lab/lookup/object/'+ref.id;actions.append(link);
      if(fleet&&!window.__BOARD_WEB__)window.ConsoleMapAction?.({host:actions,id:ref.id,label:'Open fleet map '+ref.id,node,button,services,warningRoute});
    }
    host.append(actions);
    details=node('details');details.append(node('summary','Object details and activity'));host.append(details);
  }
  const status=node('p');status.setAttribute('role','status');const entries=node('div');details.append(entries);const refresh=button('Read current state',load);details.append(refresh,status);let serial=0;
  function paint(summaries){const wasOpen=entries.querySelector('.reference-options')?.open;entries.replaceChildren();unique.forEach(ref=>{const summary=summaries?.find(s=>s.id===ref.id),entry=node('section',null,'object-entry');const title=summary?.title||ref.kind+' '+ref.id;
    const isPlayer=codes[ref.kind]===1;
    if(isPlayer && inline && summary){
      const identity=node('div',null,'reference-player'),name=node('div');
      if(window.ConsolePortrait && summary.pfp_attrs)identity.append(window.ConsolePortrait(node,summary.pfp_attrs));
      name.append(node('strong',title),node('small',summary.subtitle||ref.id));identity.append(name);entry.append(identity);
    }else{
      entry.append(node('strong',title));
      if(!inline || !title.split(/\s+/).includes(ref.id))entry.append(node('small',ref.id));
      if(summary?.subtitle)entry.append(node('p',summary.subtitle));
    }
    if(inline)entry.dataset.kind=ref.kind;
    if(summaries && !summary)entry.append(node('p','Current summary unavailable.'));
    if(Array.isArray(summary?.rows)){const facts=node('dl',null,'object-facts');summary.rows.forEach(r=>{if(r?.label)facts.append(node('dt',r.label),node('dd',r.value==null?'Not recorded':String(r.value)));});entry.append(facts);}
    const actions=node('div',null,'actions'),lookup=node('a','Inspect');lookup.href='#lab/lookup/object/'+encodeURIComponent(ref.id);actions.append(lookup);if(/^(?:2|9)-/.test(ref.id)){const watch=node('a',ref.id.startsWith('2-')?'Watch planet':'Follow fleet');watch.href='#spectator/'+(ref.id.startsWith('2-')?'planet/':'fleet/')+encodeURIComponent(ref.id);actions.append(watch);if(!window.__BOARD_WEB__)window.ConsoleMapAction?.({host:actions,id:ref.id,node,button,services,warningRoute});}
    if(ref.kind==='struct'&&!structStatus)window.ConsoleMapAction?.({host:actions,id:ref.id,label:'Show on map',node,button,services});
    if(ref.kind==='guild'){
      const guild=node('a','Open guild');guild.href='#guild/'+ref.id;actions.append(guild);
    }
    const liveEntry=()=>current()&&entry.isConnected;
    const owner=summary?.owner_ref||summary?.owner;
    const ownerId=typeof owner==='string'?owner:owner?.id;
    const contact=isPlayer?ref.id:ownerId;
    if(inspect&&window.ConsoleDirectMessage&&/^1-\d{1,9}$/.test(contact||'')&&contact!==network?.as_player){
      const message=button(isPlayer?'Message player':'Message owner',()=>{
        if(!liveEntry())return;
        window.ConsoleDirectMessage({player:contact,name:isPlayer?title:owner?.name,services,node,button,inspect,network});
      });
      if(isPlayer)message.classList.add('reference-message');
      else message.setAttribute('aria-label','Message owner '+contact);
      actions.append(message);
    }
    if(isPlayer){
      if(inspect&&facts&&window.ConsolePlayerTransferAction){
        actions.append(window.ConsolePlayerTransferAction({node,button,services,inspect,facts,network,player:ref.id,current:liveEntry}));
      }
      for(const [id,pattern,kind,label] of [[summary?.planet_id,/^2-\d{1,9}$/,'planet','Watch planet'],[summary?.fleet_id,/^9-\d{1,9}$/,'fleet','Follow fleet']]){
        if(pattern.test(id||'')){
          const link=node('a',label+' '+id);link.href='#spectator/'+kind+'/'+id;actions.append(link);
        }
      }
    }
    if(inspect && ref.kind==='provider' && window.ConsoleEnergyOfferTerms){
      const feedback=node('span');feedback.setAttribute('role','status');
      const terms=button('View offer',async()=>{
        if(terms.disabled||!current())return;
        terms.disabled=true;feedback.textContent='Reading published terms…';
        try{
          const [market,account]=await Promise.allSettled([services.energyMarket(),services.accountContext()]);
          if(!current()||!entry.isConnected)return;
          if(!Array.isArray(market.value?.providers))throw Error('Published offers unavailable. Try again.');
          const offer=market.value.providers.find(row=>row.id===ref.id);
          if(!offer)throw Error('This provider has no published offer.');
          const owner=account.value?.player_id;
          const player=/^1-\d{1,9}$/.test(owner||'')&&(!network?.as_player||network.as_player===owner)?owner:null;
          feedback.textContent='';
          const rentalNote=network?.as_player && owner && owner!==network.as_player
            ?'Speaking as '+network.as_player+'. Rentals use the connected account '+owner+'.'
            :'Connect a game account to arrange a rental.';
          window.ConsoleEnergyOfferTerms({offer,node,button,services,inspect,player,rentalNote});
        }catch(error){if(current()&&entry.isConnected)feedback.textContent=String(error.message||error);}
        finally{terms.disabled=false;}
      });
      terms.classList.add('offer-terms');actions.prepend(terms,feedback);
    }
    if(inspect && facts && ['substation','provider'].includes(ref.kind)){
      const provider=ref.kind==='provider';
      const component=provider ? window.ConsoleEnergyProviders : window.ConsoleSubstations;
      if(component){
        const feedback=node('span');feedback.setAttribute('role','status');
        const manage=button(provider?'Provider controls':'Substation controls',async()=>{
          if(manage.disabled || !current())return;
          manage.disabled=true;
          try{
            const account=await services.accountContext();
            if(!current() || !entries.contains(entry))return;
            if(!/^1-\d{1,9}$/.test(account?.player_id||''))throw Error('Active player unavailable.');
            component({services,node,button,inspect,facts,player:account.player_id,...(provider?{selectedProvider:ref.id}:{selectedStation:ref.id})});
          }catch(error){if(current() && entries.contains(entry))feedback.textContent=String(error.message||error);}
          finally{manage.disabled=false;}
        });
        actions.append(manage,feedback);
      }
    }
    if(network?.user_id && room?.room_id && window.ConsoleCommsLink){
      if(/^(2|9)-/.test(ref.id)){
        const channel=node('a',ref.id.startsWith('2-')?'Planet conversation':'Fleet conversation');
        const identity=new URLSearchParams({account:network.guild_id,actor:network.user_id});
        channel.href='#comms/object/'+ref.id+'?'+identity;actions.append(channel);
      }
      const mentions=node('a','Find mentions');
      mentions.href=window.ConsoleCommsLink(network.guild_id,room.room_id)+'/mentions/'+ref.id;
      mentions.setAttribute('aria-label','Find mentions of '+ref.id);
      actions.append(mentions);
    }
    entry.append(actions);
    const activity=node('details');activity.append(node('summary','Recorded activity'));const content=node('div');activity.append(content);let requested=false;
    activity.ontoggle=async()=>{if(!activity.open || requested)return;requested=true;content.replaceChildren(node('p','Reading activity…'));
      try{const result=await services.objectActivity({kind:ref.kind,id:ref.id});if(!current() || !entries.contains(entry))return;if(!Array.isArray(result?.lines) || result.error)throw Error(result?.error || 'Activity unavailable.');content.replaceChildren(node('p','Up to 100 feed entries for '+ref.id+'.'));window.ConsoleExecutionList({node,body:content,lines:result.lines});}
      catch(e){if(current() && entries.contains(entry)){requested=false;content.replaceChildren(node('p',String(e.message || e)+' Close and reopen to retry.'));}}
    };
    if(inline){
      const primary=actions.querySelector('.reference-message, .offer-terms, a[href^="#spectator/"], a[href^="#guild/"]')||lookup;
      const feedback=primary.nextElementSibling;
      const options=node('details',null,'reference-options');options.open=!!wasOpen;
      options.append(node('summary','More actions'),actions,activity,refresh);
      const line=node('div',null,'reference-controls');line.append(primary);
      const transfer=actions.querySelector('.player-transfer'),transferStatus=transfer?.nextElementSibling;
      if(transfer)line.append(transfer);
      line.append(options);
      if(transferStatus)line.append(transferStatus);
      if(feedback?.getAttribute('role')==='status')line.append(feedback);
      entry.append(line);
      if(summary)options.append(status);else host.append(status);
    }else entry.append(activity);
    entries.append(entry);
  });}
  async function load(){const request=++serial;refresh.disabled=true;status.textContent='Reading object summaries…';try{const ids=[...new Set(unique.map(ref=>ref.id))];
    const recordIds=ids.filter(id=>/^(3|6|11)-/.test(id));
    const summaryIds=ids.filter(id=>!recordIds.includes(id));
    const [summaryRead,recordRead]=await Promise.allSettled([
      summaryIds.length?services.objectSummaries(summaryIds):{refs:[]},
      recordIds.length?services.objectRecords(recordIds):{records:[]}
    ]);
    if(!current() || request!==serial)return;
    const summaries=(Array.isArray(summaryRead.value?.refs)?summaryRead.value.refs:[]).filter(row=>row&&!row.error&&summaryIds.includes(row.id));
    for(const record of Array.isArray(recordRead.value?.records)?recordRead.value.records:[]){
      if(!recordIds.includes(record?.id)||record.error)continue;
      const kind=({'3':'Reactor','6':'Allocation','11':'Agreement'})[record.id.split('-')[0]];
      const entity=record.record?.[kind]||record.record?.[kind.toLowerCase()];
      if(entity?.id!==record.id)continue;
      const fields={
        Reactor:[['owner','Owner'],['power','Power (mW)']],
        Allocation:[['sourceObjectId','Source'],['destinationId','Destination'],['controller','Controller']],
        Agreement:[['providerId','Provider'],['capacity','Capacity (mW)'],['endBlock','End block']]
      }[kind];
      const rows=fields.filter(([key])=>entity[key]!=null).map(([key,label])=>({label,value:entity[key]}));
      const power=record.record?.gridAttributes?.power;
      if(kind==='Allocation' && power!=null)rows.push({label:'Power (mW)',value:power});
      summaries.push({id:record.id,title:kind,subtitle:record.height?'Block '+record.height:null,rows});
    }
    paint(summaries);
    const missing=ids.filter(id=>!summaries.some(row=>row.id===id)).length;
    status.textContent=missing===ids.length?'Current state unavailable. Refresh to retry.':
      'Read at '+new Date().toLocaleTimeString()+'. '+(missing?missing+' unavailable. ':'')+'Cached readings may lag current state.';
    refresh.textContent='Refresh object state';}catch(e){if(current() && request===serial)status.textContent=String(e.message || e);}finally{if(current() && request===serial)refresh.disabled=false;}}
  if(inline)host.ready=load();else paint(null);return host;
 };
})();
