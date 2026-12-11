(function(){
 'use strict';
 window.StructsRaidWarningRoute=(guild,room,event,actor,inThread=false)=>{
   if(!/^[!-~]{1,1024}$/.test(guild||'')||!/^![!-~]{1,1023}$/.test(room||'')||!/^\$[!-~]{1,254}$/.test(event||'')||
      !/^@[^\s:]+:[^\s]+$/.test(actor||'')||!/^[!-~]{1,255}$/.test(actor))return null;
   return 'comms/'+[guild,room].map(encodeURIComponent).join('/')+'/event/'+encodeURIComponent(event)+(inThread?'/thread-warning/':'/warning/')+encodeURIComponent(actor);
 };
 window.StructsRoomMapId=room=>{
   if(!room || room.superseded || room.replaced_by)return null;
   const match=/^#(?:planet-(2-\d{1,9})|fleet-(9-\d{1,9})):[^\s/#?]+$/.exec(room.canonical_alias||'');
   return match?(match[1]||match[2]):null;
 };
 window.StructsChatMapAction=(host,id,invoke,label,warningRoute)=>{
   const node=(tag,text)=>{
     const element=document.createElement(tag);
     if(text!=null)element.textContent=text;
     if(tag==='a'||tag==='button')element.className='sui-nav-btn';
     return element;
   };
   window.ConsoleMapAction({host,id,node,label,warningRoute,workspacePath:'console/index.html',
     button:(text,click)=>{
       const control=node('button',text);
       control.type='button';control.onclick=click;
       return control;
     },
     services:{objectRecords:ids=>invoke('mcp_object_records',{ids}),openMap:(target,structId,origin)=>invoke('mcp_raid_view_open',
       {...(target.startsWith('2-')?{planetId:target}:{fleetId:target}),...(structId?{structId}:{}),...(origin?{warningRoute:origin}:{})})}
   });
 };
 window.ConsoleMapAction=({host,id,structId,label,node,button,services,warningRoute,workspacePath=''})=>{
   const unit=/^5-\d{1,9}$/.test(id);
   if(!unit&&!/^(2|9)-[0-9]{1,9}$/.test(id))return;
   if(structId!=null && (window.__BOARD_WEB__ || !/^5-[0-9]{1,9}$/.test(structId)))return;
   const planet=id.startsWith('2-');
   if(window.__BOARD_WEB__){
     const route='#spectator/'+(unit?'struct/':planet?'planet/':'fleet/')+id;
     if(location.hash===route)return;
     const link=node('a',label||(unit?'Show on map':planet?'Watch planet':'Follow fleet'));
     link.href=workspacePath+route;host.append(link);return;
   }
   const status=node('span');status.setAttribute('role','status');
   const open=button(label||(unit||structId?'Show on game map':planet?'Open planet map':'Open fleet map'),async()=>{
     if(open.disabled)return;
     open.disabled=true;status.textContent='';
     try{if(unit){
       const target=await window.ConsoleCommandSyntax.locateStruct(id,ids=>services.objectRecords(ids));
       if(!host.isConnected)return;
       await services.openMap(target,id);
     }else if(warningRoute)await services.openMap(id,structId,warningRoute);else if(structId)await services.openMap(id,structId);else await services.openMap(id);}
     catch(error){status.textContent='Map unavailable. '+String(error.message||error);}
     finally{open.disabled=false;}
   });
   if(structId)open.setAttribute('aria-label','Show '+structId+' on game map');
   host.append(open,status);
 };
})();
