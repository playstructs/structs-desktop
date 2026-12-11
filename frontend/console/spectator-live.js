(function(){
 'use strict';
 window.ConsoleSpectatorLive=({body,planet,services,node,button,current,onSnapshot,onLog,generation,autoWatch=false,needsInitial=false})=>{
  const bar=node('section',null,'actions'),status=node('span');status.setAttribute('role','status');let stop=null,epoch=0,pending=null,disposed=false;
  const toggle=button('Watch updates',toggleWatch);
  async function toggleWatch(){
    if(toggle.disabled||disposed||!current())return;
    if(stop){await end();return;}
    const token=++epoch;
    let reading=false,queued=false,revision=0,detached=false,unavailable=false;
    const active=()=>!disposed && current() && token===epoch;
    function accept(value){
      unavailable=Boolean(value.unavailable);
      if(unavailable){pending=null;apply.hidden=true;status.textContent=value.reason||'Planet observation unavailable.';return;}
      generation=value.generation;
      if(needsInitial){needsInitial=false;onSnapshot(value.snapshot);status.textContent='Watching for observations.';}
      else{pending=value.snapshot;show();}
    }
    async function pull(){
      queued=true;
      if(reading)return;
      reading=true;
      try{
        while(queued && active() && !detached){
          queued=false;
          const started=revision;
          try{
            const value=await services.raidState(planet);
            if(active() && started===revision && (value?.snapshot?.planet_id===planet||value?.unavailable&&value.planet_id===planet))accept(value);
          }catch(error){
            if(active() && started===revision)status.textContent='Latest observation unavailable. '+String(error.message || error);
          }
        }
      }finally{reading=false;}
    }
    toggle.disabled=true;status.textContent='Connecting…';
    try{
      const dispose=await services.watchRaid(planet,(kind,value)=>{
        if(!active())return;
        if(kind==='raid-detached'){
          ++revision;queued=false;detached=true;
          pending=null;apply.hidden=true;
          if(value?.ended){
            ++epoch;stop=null;toggle.disabled=false;toggle.textContent='Reconnect to planet';
            status.textContent='Planet watch disconnected. '+String(value.reason||'');
          }else status.textContent='Watch disconnected. Stop and reconnect to retry.';
        }else if(kind==='raid-snapshot' && (value?.snapshot?.planet_id===planet||value?.unavailable&&value.planet_id===planet)){
          ++revision;queued=false;detached=false;accept(value);
        }else if(kind==='raid-delta' && !detached)pull();
        else if(kind==='raid-log' && !detached && value?.generation===generation)onLog?.(value);
      });
      if(!active()){await dispose();return;}
      stop=dispose;toggle.textContent='Stop watching';
      if(!detached&&!unavailable){
        if(pending)show();
        else status.textContent='Watching for observations.';
      }
    }catch(error){if(active())status.textContent=String(error.message || error);}
    finally{if(active())toggle.disabled=false;}
  }
  function blockLabel(snapshot){
    return Number.isSafeInteger(snapshot.height)&&snapshot.height>0?'Block '+snapshot.height.toLocaleString():'';
  }
  const apply=button('Apply latest observation',()=>{
    if(!pending||!current())return;
    const block=blockLabel(pending),focused=document.activeElement===apply;
    onSnapshot(pending);pending=null;apply.hidden=true;
    status.textContent=block?block+' applied.':'Latest observation applied.';
    if(focused)toggle.focus();
  });
  apply.hidden=true;bar.append(toggle,apply,status);body.prepend(bar);
  function show(){
    apply.hidden=false;
    const block=blockLabel(pending);
    status.textContent=block?block+' available.':'Updated observation available.';
  }
  async function end(){++epoch;pending=null;apply.hidden=true;const dispose=stop;stop=null;toggle.disabled=true;try{await dispose?.();status.textContent='Watching stopped.';}catch(error){status.textContent='Could not confirm watch cleanup. '+String(error.message || error);}finally{toggle.textContent='Watch updates';toggle.disabled=false;}}
  body.consoleCleanup=()=>{disposed=true;++epoch;const dispose=stop;stop=null;dispose?.().catch(()=>{});};
  if(autoWatch)toggleWatch();
  return {initialRead(value){
    if(!needsInitial||disposed||!current()||value?.snapshot?.planet_id!==planet)return;
    needsInitial=false;generation=value.generation;onSnapshot(value.snapshot);
  }};

 };
})();
