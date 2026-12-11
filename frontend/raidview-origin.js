(function(){
  'use strict';
  const back=document.getElementById('rv-warning-origin'),status=document.getElementById('rv-warning-status');
  let active=null;
  function valid(route){
    if(typeof route!=='string')return false;
    const parts=route.split('/');
    if(parts.length!==7||parts[0]!=='comms'||parts[3]!=='event'||!['warning','thread-warning'].includes(parts[5]))return false;
    try{
      return window.StructsRaidWarningRoute(...[1,2,4,6].map(i=>decodeURIComponent(parts[i])),parts[5]==='thread-warning')===route;
    }catch{return false;}
  }
  window.setRaidWarningOrigin=function(route){
    const url=new URL(location.href);
    active=valid(route)&&!document.documentElement.hasAttribute('data-sim')?route:null;
    back.classList.toggle('hidden',!active);
    back.disabled=false;
    status.textContent='';status.classList.add('hidden');
    if(url.searchParams.get('warning')===active)return;
    if(active)url.searchParams.set('warning',active);else url.searchParams.delete('warning');
    history.replaceState(history.state,'',url);
  };
  back.onclick=async()=>{
    const route=active;
    if(!route||back.disabled)return;
    back.disabled=true;status.classList.add('hidden');
    try{await window.__TAURI__.core.invoke('open_console_workspace',{route});}
    catch(error){if(active===route){status.textContent='Could not reopen the warning. '+String(error.message||error);status.classList.remove('hidden');}}
    finally{if(active===route)back.disabled=false;}
  };
  window.setRaidWarningOrigin(Object.hasOwn(window,'pendingRaidWarningOrigin')?window.pendingRaidWarningOrigin:new URL(location.href).searchParams.get('warning'));
  delete window.pendingRaidWarningOrigin;
})();
