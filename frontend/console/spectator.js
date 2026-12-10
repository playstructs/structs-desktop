(function(){
 'use strict';
 window.ConsoleSpectator=({host,services,node,button,inspect,facts,current,routeHash=location.hash,detailOnly=false,activityFirst=false,deckSection=null})=>{
  let generation=0,query='',scope=deckSection?.scope??'active';const terminal=new Set(['attackerDefeated','attackerRetreated','raidSuccessful','demilitarized']);const words=s=>String(s || 'Unavailable').replace(/([a-z])([A-Z])/g,'$1 $2').replaceAll('_',' ');
  function coordination(body,id,visible){
    const actions=node('div',null,'actions'),lookup=node('a','Inspect object');
    const kind=id.startsWith('2-')?'planet':'fleet';
    lookup.href='#lab/lookup/object/'+encodeURIComponent(id);
    window.ConsoleMapAction?.({host:actions,id,node,button,services});
    actions.append(lookup);
    if(window.ConsoleObjectConversation)actions.append(button('Discuss '+kind,()=>{
      if(visible())window.ConsoleObjectConversation({id,services,node,button,inspect});
    }));
    if(window.ConsoleShareReference)actions.append(button('Share in Comms',()=>{
      if(visible())window.ConsoleShareReference({id,name:kind==='fleet'?'Fleet':'Planet',services,node,button,inspect});
    }));
    body.append(actions);
  }
  function fleet(id){inspect('Fleet · '+id,(body,visible)=>{coordination(body,id,visible);window.ConsoleSpectatorFleet({body,fleet:id,services,node,button,facts,current:visible});});}
  async function detail(raid){inspect((activityFirst?'Planet activity · ':'Raid · ')+raid.planet_id,async(body,visible)=>{body.append(node('p','Reading planet state and activity…'));const [state,log]=await Promise.allSettled([services.raidState(raid.planet_id),services.raidLog(raid.planet_id)]);if(!visible())return;body.replaceChildren();coordination(body,raid.planet_id,visible);let activity;const queued=[];if(state.status==='fulfilled'&&state.value?.snapshot?.planet_id===raid.planet_id){const snapshotHost=node('section',null,'spectator-snapshot');body.append(snapshotHost);const view={};const paint=s=>{snapshotHost.replaceChildren();facts(snapshotHost,[['Planet',s.planet_id],['Defender',s.owner_name || s.owner],['Attacker',s.raider_name || s.raider_id],['Status',words(s.raid_status)],['Shield',s.planetary_shield],['Stored ore',s.stored_ore],['Observed block',s.height],['Defender charge',s.owner_charge],['Attacker charge',s.raider_charge],['Defender energy',s.owner_energy]]);window.ConsoleSpectatorRoster({host:snapshotHost,snapshot:s,node,button,facts,view});};paint(state.value.snapshot);window.ConsoleSpectatorLive?.({body,planet:raid.planet_id,services,node,button,current:visible,onSnapshot:paint,generation:state.value.generation,onLog:payload=>{if(activity)activity.receive(payload);else queued.push(payload);}});}else body.append(node('p','Current planet state unavailable. '+String(state.reason?.message || state.value?.reason || 'No verified snapshot returned.')));
    body.append(node('h3','Recorded planet activity'),node('p','Up to 200 recent entries, including activity outside this raid. The indexer may return a partial history.','muted'));
    if(log.status==='fulfilled'&&log.value?.planet_id===raid.planet_id&&Array.isArray(log.value.rows)){activity=window.ConsoleSpectatorActivity({host:body,node,button,rows:log.value.rows,players:log.value.players || {}});queued.forEach(payload=>activity.receive(payload));}else body.append(node('p','Activity unavailable. '+String(log.reason?.message || 'Response did not match this planet.')));
   if(activityFirst){const snapshot=body.querySelector('.spectator-snapshot');if(snapshot){const heading=node('h3','Current planet state');heading.tabIndex=-1;body.append(heading,snapshot);const jump=button('Jump to current planet state',()=>{heading.focus();heading.scrollIntoView({block:'start'});});body.insertBefore(jump,body.querySelector('h3'));}}
   });}
  const title=deckSection?.title||'Spectator',heading=deckSection?'h3':'h1';
  let timer;
  if(deckSection)host.consoleCleanup=()=>{clearTimeout(timer);++generation;};
  async function load(){clearTimeout(timer);const request=++generation;host.replaceChildren(node(heading,title),node('p','Reading raid observations…'));try{let data=await services.raids();if(!current()||request!==generation)return;if(!Array.isArray(data?.raids))throw Error('Raid observations were not returned.');const header=node('header',null,'workspace-header'),intro=node('div');intro.append(node(heading,title));if(!deckSection)intro.append(node('p','Observed raids and planet activity','muted'));header.append(intro,button('Refresh',load));host.replaceChildren(header);
    const filters=node('div',null,'actions'),search=node('input'),select=node('select');search.type='search';search.placeholder='Planet, fleet or player ID';search.setAttribute('aria-label','Find raids');search.value=query;for(const [value,label] of [['active','Active observations'],...(deckSection?[['live','Live raids']]:[]),['ours','Our accounts'],['all','All observations'],['stale','Stale observations'],['finished','Finished raids']]){const o=node('option',label);o.value=value;select.append(o);}select.value=scope;select.setAttribute('aria-label','Raid scope');filters.append(search,select);const content=node('section');host.append(filters,content);search.oninput=()=>{query=search.value;draw();};select.onchange=()=>{scope=select.value;draw();};
    function draw(){content.replaceChildren();
     const target=query.trim();
     if(/^(2|9)-[0-9]{1,9}$/.test(target)){
       const direct=node('div',null,'actions');
       direct.append(node('strong',target));
       window.ConsoleMapAction?.({host:direct,id:target,node,button,services});
       content.append(direct);
     }
     const rows=data.raids.filter(r=>(scope==='all'||scope==='live'&&r.live||scope==='active'&&r.live&&!r.stale||scope==='stale'&&r.stale||scope==='finished'&&terminal.has(r.status)||scope==='ours'&&['attacker','defender','both'].includes(r.our_side))&&[r.planet_id,r.fleet_id,r.attacker,r.defender].join(' ').toLowerCase().includes(query.toLowerCase()));content.append(node('p',rows.length+' matching observations'),node('p',scope==='live'?'Raids last reported live. Stale rows may have changed since observation.':'Status comes from recorded activity. Stale observations are kept separate from active ones.','muted'));const scroll=node('div',null,'table-scroll'),table=node('table'),head=node('thead'),hr=node('tr'),tbody=node('tbody');scroll.tabIndex=0;scroll.setAttribute('role','region');scroll.setAttribute('aria-label','Raid observations');for(const label of ['Planet','Attacker','Defender','Our side','Status','Last change','']){const th=node('th',label);th.scope='col';hr.append(th);}head.append(hr);for(const r of rows){const tr=node('tr');for(const text of [r.planet_id,r.attacker || 'Unavailable',r.defender || 'Unavailable',words(r.our_side),words(r.status)+(r.stale?' · Stale':''),r.updated_ms?new Date(r.updated_ms).toLocaleString():'Unavailable'])tr.append(node('td',text));const action=node('td');action.append(button('Inspect raid',()=>detail(r)));if(deckSection)window.ConsoleMapAction?.({host:action,id:r.planet_id,node,button,services});if(r.fleet_id)action.append(button('Follow fleet',()=>fleet(r.fleet_id)));if(window.ConsoleRaidReturn&&r.live&&!terminal.has(r.status)&&['attacker','both'].includes(r.our_side)&&/^9-\d{1,9}$/.test(r.fleet_id||''))action.append(button('Review return',()=>window.ConsoleRaidReturn({fleet:r.fleet_id,planet:r.planet_id,services,node,button,inspect,facts})));tr.dataset.planet=r.planet_id;tr.append(action);tbody.append(tr);}table.append(head,tbody);scroll.append(table);content.append(scroll);if(!rows.length)content.append(node('p','No raids match these filters.'));}draw();
    if(deckSection){
      const update=node('p',null,'muted');update.setAttribute('role','status');host.append(update);
      async function poll(){
        if(!current()||request!==generation)return;
        try{
          const fresh=await services.raids();if(!current()||request!==generation)return;
          if(!Array.isArray(fresh?.raids))throw Error('Raid observations were not returned.');
          if(JSON.stringify(fresh.raids)!==JSON.stringify(data.raids)){
            const focused=document.activeElement,row=focused?.closest('tr'),planet=row?.dataset.planet;
            const restore=planet&&content.contains(row);data=fresh;draw();
            if(restore){
              const replacement=[...content.querySelectorAll('tbody tr')].find(tr=>tr.dataset.planet===planet);
              ([...(replacement?.querySelectorAll('button,a')||[])].find(el=>el.textContent===focused.textContent)||search).focus({preventScroll:true});
            }
          }
          update.textContent='';
        }catch(error){if(current()&&request===generation)update.textContent='Refresh failed. Showing the previous observations. '+String(error.message||error);}
        if(current()&&request===generation)timer=setTimeout(poll,10000);
      }
      timer=setTimeout(poll,10000);
    }
   }catch(error){if(current()&&request===generation)host.replaceChildren(node(heading,title),node('p',String(error.message || error)),button('Retry',load));}}
  if(!detailOnly)load();const target=/^#spectator\/(planet|fleet)\/((?:2|9)-\d{1,9})$/.exec(routeHash);if(target&&((target[1]==='planet'&&target[2].startsWith('2-'))||(target[1]==='fleet'&&target[2].startsWith('9-')))){if(target[1]==='planet')detail({planet_id:target[2]});else fleet(target[2]);}
 };
})();
