(function(){
 'use strict';
 window.ConsoleSpectator=({host,services,node,button,inspect,facts,current,routeHash=location.hash,detailOnly=false,activityFirst=false,deckSection=null})=>{
  let generation=0,query='',scope=deckSection?.scope??'active';const terminal=new Set(['attackerDefeated','attackerRetreated','raidSuccessful','demilitarized']);const words=s=>String(s || 'Unavailable').replace(/([a-z])([A-Z])/g,'$1 $2').replaceAll('_',' ');
  function coordination(body,id,visible){
    const actions=node('div',null,'actions'),lookup=node('a','Inspect object');
    const kind=id.startsWith('2-')?'planet':'fleet';
    lookup.textContent='Inspect '+kind+' '+id;
    lookup.href='#lab/lookup/object/'+encodeURIComponent(id);
    if(!window.__BOARD_WEB__||!routeHash.startsWith('#spectator/struct/'))window.ConsoleMapAction?.({host:actions,id,node,button,services});
    actions.append(lookup);
    if(window.ConsoleObjectConversation)actions.append(button('Discuss '+kind,()=>{
      if(visible())window.ConsoleObjectConversation({id,services,node,button,inspect});
    }));
    if(window.ConsoleShareReference)actions.append(button('Share in Comms',()=>{
      if(visible())window.ConsoleShareReference({id,name:kind==='fleet'?'Fleet':'Planet',services,node,button,inspect});
    }));
    body.append(actions);
  }
  function fleet(id,structId){inspect((structId?'Struct '+structId+' · Fleet ':'Fleet · ')+id,(body,visible)=>{coordination(body,id,visible);window.ConsoleSpectatorFleet({body,fleet:id,structId,services,node,button,facts,current:visible});});}
  function detail(raid,autoWatch=false,structId){
    const planet=raid.planet_id;
    inspect((structId?'Struct '+structId+' · Planet ':activityFirst?'Planet activity · ':'Raid · ')+planet,async(body,visible)=>{
      coordination(body,planet,visible);
      const snapshotHost=node('section',null,'spectator-snapshot'),history=node('section');
      snapshotHost.append(node('p','Reading planet state…'));
      const historyStatus=node('p','Reading activity…');
      history.append(node('h3','Recorded planet activity'),node('p','Up to 200 recent entries, including activity outside this raid. The indexer may return a partial history.','muted'),historyStatus);
      if(activityFirst){
        const heading=node('h3','Current planet state');heading.tabIndex=-1;
        const jump=button('Jump to current planet state',()=>{heading.focus();heading.scrollIntoView({block:'start'});});
        body.append(jump,history,heading,snapshotHost);
      }else body.append(snapshotHost,history);
      let activity;
      const queued=[];
      const view=structId?{mode:'map',selected:structId,focusStruct:structId}:{};let painted=false;
      function paint(s){
        painted=true;snapshotHost.replaceChildren();
        facts(snapshotHost,[['Planet',s.planet_id],['Defender',s.owner_name || s.owner],['Attacker',s.raider_name || s.raider_id],['Status',words(s.raid_status)],['Shield',s.planetary_shield],['Stored ore',s.stored_ore],['Observed block',s.height],['Defender charge',s.owner_charge],['Attacker charge',s.raider_charge],['Defender energy',s.owner_energy]]);
        window.ConsoleSpectatorRoster({host:snapshotHost,snapshot:s,mapId:planet,services,node,button,facts,view});
      }
      const live=window.ConsoleSpectatorLive?.({body,planet,services,node,button,current:visible,onSnapshot:paint,autoWatch,needsInitial:true,onLog:payload=>{
        if(activity)activity.receive(payload);
        else queued.push(payload);
      }});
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
      async function readHistory(){
        let rows=[],players={};
        try{
          const log=await services.raidLog(planet);
          if(!visible())return;
          if(log?.planet_id!==planet || !Array.isArray(log.rows))throw Error('Response did not match this planet.');
          rows=log.rows;players=log.players || {};historyStatus.remove();
        }catch(error){if(!visible())return;historyStatus.textContent='Activity unavailable. '+String(error.message || error);}
        activity=window.ConsoleSpectatorActivity({host:history,node,button,rows,players});
        queued.splice(0).forEach(payload=>activity.receive(payload));
      }
      await Promise.all([readState(),readHistory()]);
    });
  }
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
  if(!detailOnly)load();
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
  const target=/^#spectator\/(planet|fleet)\/((?:2|9)-\d{1,9})$/.exec(routeHash);if(target&&((target[1]==='planet'&&target[2].startsWith('2-'))||(target[1]==='fleet'&&target[2].startsWith('9-')))){if(target[1]==='planet')detail({planet_id:target[2]},!detailOnly&&!activityFirst);else fleet(target[2]);}
 };
})();
