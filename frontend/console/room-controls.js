(function(){
 'use strict';
 window.ConsoleRoomControls=({host,services,node,button,network,room,latestEvent,current,onMuted})=>{
  let muted=room.muted,busy=false;const status=node('span');status.setAttribute('role','status');const toggle=button('',async()=>{if(busy)return;busy=true;toggle.disabled=true;status.textContent='Updating room notifications…';const next=!muted;try{await services.commsMute({network,roomId:room.room_id,before:muted,muted:next});if(!current())return;muted=next;onMuted?.(next);status.textContent=next?'Notifications muted. Unread messages still count.':'Room notifications enabled.';}catch(error){if(current())status.textContent=String(error.message||error);}finally{busy=false;if(current())paint();}});
  function paint(){toggle.textContent=muted?'Enable notifications':'Mute notifications';toggle.disabled=busy||typeof muted!=='boolean';}
  let readBusy=false;const read=button('Mark conversation read',async()=>{if(readBusy)return;const eventId=latestEvent();if(!eventId){status.textContent='No server message is available to mark read.';return;}readBusy=true;read.disabled=true;status.textContent='Requesting read marker…';try{await services.commsMarkRead({network,roomId:room.room_id,eventId});if(current())status.textContent='Read marker requested. Unread counts update when the server syncs.';}catch(error){if(current())status.textContent=String(error.message||error);}finally{readBusy=false;if(current())read.disabled=false;}});
  host.append(toggle,read,status);paint();return {update:next=>{if(next?.room_id===room.room_id){muted=next.muted;paint();}}};
 };
})();
