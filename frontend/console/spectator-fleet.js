(function(){
 'use strict';
 window.ConsoleSpectatorFleet=({body,fleet,structId,services,node,button,facts,current})=>{
  const status=node('p','Reading fleet location…'),location=node('section',null,'spectator-snapshot'),activityHost=node('section'),actions=node('div',null,'actions');
  status.setAttribute('role','status');
  let disposed=false,stop=null,epoch=0,revision=0,request=0,planet=null,generation=null,activity=null,pending=null;
  let view=structId?{mode:'map',selected:structId,focusStruct:structId}:{};
  const alive=()=>!disposed&&current();
  const apply=button('Apply latest observation',()=>{if(!pending)return;paint(pending);pending=null;apply.hidden=true;});apply.hidden=true;
  const connection=node('span');connection.setAttribute('role','status');
  const toggle=button('Follow fleet',toggleFollowing);
  async function toggleFollowing(){
   if(toggle.disabled||!alive())return;
   connection.textContent='';
   if(stop){const dispose=stop;stop=null;++epoch;toggle.disabled=true;try{await dispose();if(alive())status.textContent='Following stopped. Showing the last observation.';}catch(error){if(alive())status.textContent='Could not confirm watch cleanup. '+String(error.message||error);}finally{if(alive()){toggle.disabled=false;toggle.textContent='Follow fleet';}}return;}
   const token=++epoch;let observed=false;toggle.disabled=true;status.textContent='Connecting to fleet observations…';
   try{const dispose=await services.watchFleet(fleet,(kind,value)=>{
    if(!alive()||token!==epoch)return;
    if(kind==='raid-detached'&&value?.ended){
      ++epoch;stop=null;
      toggle.disabled=false;toggle.textContent='Reconnect to fleet';
      unavailable('Fleet watch disconnected. '+String(value.reason||''));
      return;
    }
    if(kind==='raid-detached'&&value?.unavailable){observed=true;unavailable(value.reason);return;}
    if(kind==='raid-target-moved'){clear();planet=value?.planet_id||null;status.textContent=planet?'Fleet arrived at '+planet+'. Reading observation…':'Fleet is between planets.';return;}
    if(kind==='raid-detached'){observed=true;clear();status.textContent='Fleet is between planets. Waiting for its next location.';return;}
    if(kind==='raid-snapshot'){observed=true;++request;accept(value);}
    else if(kind==='raid-delta')refresh();
    else if(kind==='raid-log'&&value?.generation===generation)activity?.receive(value);
   });if(!alive()||token!==epoch){await dispose();return;}stop=dispose;toggle.textContent='Stop following';if(!observed)refresh();}
   catch(error){if(alive()&&token===epoch){
     connection.textContent='Live updates unavailable. '+String(error.message||error);
     toggle.textContent='Reconnect to fleet';refresh();
   }}
   finally{if(alive()&&token===epoch)toggle.disabled=false;}
  }
  actions.append(toggle,apply,connection);body.append(actions,status,location,activityHost);
  function unavailable(reason){
    ++request;pending=null;apply.hidden=true;
    const target=location.querySelector('a[data-fleet-location]');
    if(target)target.textContent='Watch last observed planet';
    status.textContent=(reason||'Fleet location unavailable.')+(planet?' Last observed at '+planet+'.':'');
  }
  function clear(){if(!structId)view={};++revision;++request;planet=null;generation=null;pending=null;activity=null;apply.hidden=true;location.replaceChildren();activityHost.replaceChildren();}
  function paint(snapshot){location.replaceChildren();facts(location,[['Fleet',fleet],['Planet',snapshot.planet_id],['Defender',snapshot.owner_name||snapshot.owner],['Observed block',snapshot.height],['Shield',snapshot.planetary_shield],['Stored ore',snapshot.stored_ore]]);const target=node('a','Watch current planet');target.dataset.fleetLocation='';target.href='#spectator/planet/'+encodeURIComponent(snapshot.planet_id);location.append(target);window.ConsoleSpectatorRoster({host:location,snapshot,mapId:fleet,services,node,button,facts,view});}
  function accept(value){
   if(!alive())return;
   if(value?.unavailable){
     if(value.planet_id&&value.planet_id!==planet)clear();
     unavailable(value.reason);return;
   }
   const snapshot=value?.snapshot;
   if(!snapshot?.planet_id){clear();status.textContent=value?.reason||'Fleet location unavailable.';return;}
   if(planet!==snapshot.planet_id||generation!==value.generation||!location.childElementCount){
    clear();planet=snapshot.planet_id;generation=value.generation;paint(snapshot);const token=revision,pid=planet;
    activityHost.append(node('h3','Recorded planet activity'),node('p','Up to 200 entries. History may be partial.','muted'));
    const historyStatus=node('p','Reading activity…');activityHost.append(historyStatus);
    activity=window.ConsoleSpectatorActivity({host:activityHost,node,button,rows:[],players:{}});
    services.raidLog(pid).then(log=>{if(!alive()||token!==revision)return;if(log?.planet_id!==pid||!Array.isArray(log.rows))throw Error('Response did not match this planet.');historyStatus.remove();activity.receive(log);}).catch(error=>{if(alive()&&token===revision)historyStatus.textContent='History unavailable. New observations can still arrive. '+String(error.message||error);});
   }else{pending=snapshot;apply.hidden=false;const target=location.querySelector('a[data-fleet-location]');if(target)target.textContent='Watch current planet';}
   status.textContent='Fleet at '+planet+(stop?' · Following observations.':'.');
  }
  async function refresh(){const token=++request,watchEpoch=epoch;try{const value=await services.fleetState(fleet);if(alive()&&token===request&&watchEpoch===epoch)accept(value);}catch(error){if(alive()&&token===request&&watchEpoch===epoch)unavailable('Fleet observation unavailable. '+String(error.message||error));}}
  body.consoleCleanup=()=>{disposed=true;++epoch;++revision;const dispose=stop;stop=null;dispose?.().catch(()=>{});};
  toggleFollowing();
 };
})();
