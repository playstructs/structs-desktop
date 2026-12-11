(function(){
  'use strict';
  // A direct copy and the guild post are different Matrix events.
  window.StructsRallyOrigin=(frame,account,here,lobby)=>{
    const guild=/^(0-\d{1,9})(?:#1-\d{1,9})?$/.exec(account||'')?.[1];
    if(!guild)return null;
    const event=frame.guild_event_id;
    const hasEvent=typeof event==='string'&&/^\$[!-~]{1,254}$/.test(event);
    const room=frame.guild_room_id||lobby;
    if(hasEvent&&typeof room==='string'&&/^![!-~]{1,254}$/.test(room)&&room!==here){
      return {label:'Open original rally',route:'comms/'+[account,room].map(encodeURIComponent).join('/')+'/event/'+encodeURIComponent(event)};
    }
    const defence='guild/'+guild+'/defence';
    return hasEvent?{label:'Open rally in Guild defence',route:defence+'/rally/'+encodeURIComponent(event)}:{label:'Guild defence',route:defence};
  };
})();
