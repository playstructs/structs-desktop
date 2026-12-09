(function(){
 'use strict';
 window.ConsoleSpectatorLive=({body,planet,services,node,button,current,onSnapshot})=>{
  const bar=node('section',null,'actions'),status=node('span');status.setAttribute('role','status');let stop=null,epoch=0,pending=null,reading=false,disposed=false;
  const toggle=button('Watch updates',async()=>{if(stop){await end();return;}const token=++epoch;toggle.disabled=true;status.textContent='Connecting…';try{const dispose=await services.watchRaid(planet,(kind,value)=>{if(disposed||!current()||token!==epoch)return;if(kind==='raid-detached'){status.textContent='Watch disconnected. Stop and reconnect to retry.';return;}if(kind==='raid-snapshot'&&value?.snapshot?.planet_id===planet){pending=value.snapshot;show();}else if(kind==='raid-delta')pull(token);});if(disposed||!current()||token!==epoch){await dispose();return;}stop=dispose;toggle.textContent='Stop watching';status.textContent=pending?'Updated observation available.':'Watching for observations.';}catch(error){if(!disposed&&current()&&token===epoch)status.textContent=String(error.message || error);}finally{if(!disposed&&current()&&token===epoch)toggle.disabled=false;}});
  const apply=button('Apply latest observation',()=>{if(!pending)return;onSnapshot(pending);pending=null;apply.hidden=true;status.textContent='Latest observation applied.';});apply.hidden=true;bar.append(toggle,apply,status);body.prepend(bar);
  function show(){apply.hidden=false;status.textContent='Updated observation available.';}
  async function pull(token){if(reading)return;reading=true;try{const value=await services.raidState(planet);if(!disposed&&current()&&token===epoch&&value?.snapshot?.planet_id===planet){pending=value.snapshot;show();}}catch(error){if(!disposed&&current()&&token===epoch)status.textContent='Latest observation unavailable. '+String(error.message || error);}finally{reading=false;}}
  async function end(){++epoch;const dispose=stop;stop=null;toggle.disabled=true;try{await dispose?.();status.textContent='Watching stopped.';}catch(error){status.textContent='Could not confirm watch cleanup. '+String(error.message || error);}finally{toggle.textContent='Watch updates';toggle.disabled=false;}}
  body.consoleCleanup=()=>{disposed=true;++epoch;const dispose=stop;stop=null;dispose?.().catch(()=>{});};
 };
})();
