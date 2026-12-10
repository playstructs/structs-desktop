(function(){
 'use strict';
 window.ConsoleMapAction=({host,id,node,button,services})=>{
   if(!/^(2|9)-[0-9]{1,9}$/.test(id))return;
   const planet=id.startsWith('2-');
   if(window.__BOARD_WEB__){
     const route='#spectator/'+(planet?'planet/':'fleet/')+id;
     if(location.hash===route)return;
     const link=node('a',planet?'Watch planet':'Follow fleet');
     link.href=route;host.append(link);return;
   }
   const status=node('span');status.setAttribute('role','status');
   const open=button(planet?'Open planet map':'Open fleet map',async()=>{
     if(open.disabled)return;
     open.disabled=true;status.textContent='';
     try{await services.openMap(id);}
     catch(error){status.textContent='Map unavailable. '+String(error.message||error);}
     finally{open.disabled=false;}
   });
   host.append(open,status);
 };
})();
