(function(){
  'use strict';
  const kinds=new Map([['all','All activity'],['combat','Combat'],['defense','Defence'],['movement','Movement'],['economy','Economy'],['state','State changes']]);
  const events=new Map([
    ['struct_attack',['Attack','attacker']],['raid_status',['Raid status']],
    ['shield_change',['Shield change','shield-health']],['block_raid_start',['Planet open to raids']],
    ['struct_defense_add',['Defence assigned','defending']],['struct_defense_remove',['Defence removed']],
    ['fleet_arrive',['Fleet arrival']],['fleet_depart',['Fleet departure']],['struct_move',['Struct movement']],
    ['struct_block_build_start',['Construction started']],['struct_block_ore_mine_start',['Mining started','alpha-ore']],
    ['struct_block_ore_refine_start',['Refining started','alpha-matter']],['struct_status',['Struct status']],['struct_health',['Struct health']]
  ]);
  const playerId=id=>typeof id==='string'&&/^1-\d{1,9}$/.test(id);
  const pageSize=20;
  function key(row){
    return row.event_key||JSON.stringify([row.date,row.time,row.category,row.detail,row.actor,row.target,row.block]);
  }
  function merge(rows,limit=200){
    const seen=new Set();
    return rows.filter(row=>{
      const id=key(row);
      if(seen.has(id))return false;
      seen.add(id);return true;
    }).sort((a,b)=>Number.isFinite(a.at_ms)&&Number.isFinite(b.at_ms)?b.at_ms-a.at_ms:[b.date,b.time].join(' ').localeCompare([a.date,a.time].join(' '))).slice(0,limit);
  }
  window.ConsoleSpectatorActivity=({host,node,button,rows=[],players={},onShare,archived=false})=>{
    const limit=archived?Infinity:200;
    let records=merge(rows,limit),pending=[],page=0;
    const root=node('section',null,'planet-activity'),filters=node('div',null,'actions');
    const search=node('input'),kind=node('select'),list=node('ol',null,'execution-list');
    const count=node('p'),pager=node('div',null,'pagination');
    search.type='search';search.placeholder='Player, event, object or block';search.setAttribute('aria-label','Find planet activity');
    kind.setAttribute('aria-label','Activity type');
    for(const [value,label] of kinds){const option=node('option',label);option.value=value;kind.append(option);}
    const apply=button('Show new activity',()=>{
      records=merge([...pending,...records]);pending=[];page=0;updatePending();draw();search.focus();
    });
    function updatePending(){
      apply.hidden=!pending.length;
      apply.textContent='Show '+pending.length+(pending.length===1?' new entry':' new entries');
    }
    function draw(newKeys){
      list.replaceChildren();
      const query=search.value.trim().toLowerCase();
      const matches=records.filter(row=>(kind.value==='all'||row.kind===kind.value)&&
        [row.detail,row.category,row.kind,row.actor,row.target,row.block,players[row.actor]?.name,players[row.target]?.name,events.get(row.category)?.[0]]
          .join(' ').toLowerCase().includes(query));
      count.textContent=matches.length+' matching · '+records.length+(archived?' loaded entries':' recent entries');
      const firstNew=newKeys instanceof Set?matches.findIndex(row=>newKeys.has(key(row))):-1;
      if(firstNew>=0)page=Math.floor(firstNew/pageSize);
      page=Math.min(page,Math.max(0,Math.ceil(matches.length/pageSize)-1));
      for(const row of matches.slice(page*pageSize,(page+1)*pageSize)){
        const item=node('li'),[category,icon]=events.get(row.category)||[String(row.category||'Event').replaceAll('_',' ')];
        const when=archived&&Number.isFinite(row.at_ms)?new Date(row.at_ms).toLocaleString():[row.date,row.time].filter(Boolean).join(' ');
        const block=/^\d+$/.test(String(row.block))?'Block '+row.block:'';
        const metadata=[when,block].filter(Boolean).join(' · ');
        const stamp=node('small',null,'activity-stamp');
        if(icon){
          const img=node('img');img.src='../img/sui/icon/icon-'+icon+'.png';img.alt='';stamp.append(img);
        }
        stamp.append(node('strong',category),document.createTextNode(metadata?' · '+metadata:''));
        item.append(stamp,node('p',row.detail||'No description'));
        const participants=node('div',null,'activity-participants');
        for(const [role,id] of [[row.category==='struct_attack'?'Attacker':'Player',row.actor],['Target',row.target]]){
          if(!playerId(id))continue;
          const link=node('a',players[id]?.name||id);link.href='#lab/lookup/object/'+id;
          link.title=role+' · '+id;
          if(players[id]?.pfp&&window.ConsolePortrait)link.prepend(window.ConsolePortrait(node,players[id].pfp));
          const party=node('span',role+' ');party.append(link);participants.append(party);
        }
        if(participants.children.length)item.append(participants);
        if(onShare){
          const share=button('Share event',()=>onShare({note:[metadata,row.detail||category].filter(Boolean).join(' · '),
            relatedIds:[...new Set([row.actor,row.target].filter(playerId))]}),'text-button');
          share.setAttribute('aria-label','Share '+category+(metadata?' · '+metadata:''));item.append(share);
        }
        list.append(item);
        if(firstNew>=0&&row===matches[firstNew]){item.tabIndex=-1;item.focus();}
      }
      if(!matches.length)list.append(node('li','No matching activity.'));
      pager.replaceChildren();
      if(matches.length>pageSize){
        const previous=button('Previous activity',()=>{page--;draw();focusPage();});
        const next=button('Next activity',()=>{page++;draw();focusPage();});
        previous.disabled=page===0;next.disabled=(page+1)*pageSize>=matches.length;
        pager.append(previous,node('span','Page '+(page+1)+' of '+Math.ceil(matches.length/pageSize)),next);
      }
    }
    function focusPage(){list.tabIndex=-1;list.focus();}
    search.oninput=kind.onchange=()=>{page=0;draw();};
    count.setAttribute('role','status');filters.append(search,kind,apply);root.append(filters,count,list,pager);host.append(root);
    updatePending();draw();
    return {
      receive(payload){
        Object.assign(players,payload.players||{});
        const known=new Set(records.map(key));
        pending=merge([...(payload.rows||[]).filter(r=>!known.has(key(r))),...pending]);updatePending();
      },
      loadHistory(rows,identities,reveal=false){
        const previous=reveal?new Set(records.map(key)):null;
        const newKeys=previous?new Set(rows.map(key).filter(id=>!previous.has(id))):null;
        Object.assign(players,identities);
        records=merge([...records,...rows],limit);
        const known=new Set(records.map(key));
        pending=pending.filter(row=>!known.has(key(row)));updatePending();draw(newKeys);
      }
    };
  };
  window.ConsolePlanetHistory=({host,planet,services,node,button,current,inspect})=>{
    const status=node('p'),holder=node('div');
    status.setAttribute('role','status');holder.hidden=true;
    host.append(node('h3','Recorded planet activity'),node('p','Up to 200 recent entries, including activity outside this raid.','muted'),status,holder);
    const onShare=inspect&&window.ConsoleShareReference&&(event=>{
      if(current())window.ConsoleShareReference({id:planet,name:'Planet activity',...event,services,node,button,inspect});
    });
    const activity=window.ConsoleSpectatorActivity({host:holder,node,button,onShare});
    async function read(){
      status.textContent='Reading activity…';
      try{
        const log=await services.raidLog(planet);
        if(!current())return;
        if(log?.planet_id!==planet||!Array.isArray(log.rows))throw Error('Response did not match this planet.');
        activity.loadHistory(log.rows,log.players||{});holder.hidden=false;
        status.textContent=log.partial?'The indexer returned part of the history.':'';
        if(!log.partial)return;
      }catch(error){
        if(!current())return;
        status.textContent='Activity unavailable. '+String(error.message||error);
      }
      status.append(' ',button('Retry history',read));
    }
    read();
    return {receive(payload){if(current()&&payload.rows?.length){holder.hidden=false;activity.receive(payload);}}};
  };
})();
