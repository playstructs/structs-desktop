(function(){
 'use strict';
 window.ConsoleDeckSeat=({host,seat,services,node,button,inspect,facts,current})=>{
  let powerHost=null,lastStatus=null,powerMessage='';
  function paintPower(){
    if(!powerHost?.isConnected)return;
    powerHost.replaceChildren(node('h3','Power · '+(seat.name||seat.owner)));
    if(!lastStatus){powerHost.append(node('p',powerMessage));return;}
    const milliwatts=value=>{
      const n=typeof value==='string'&&/^\d+$/.test(value)?Number(value):value;
      return Number.isSafeInteger(n)&&n>=0?n:null;
    };
    const supply=milliwatts(lastStatus.power?.capacity),draw=milliwatts(lastStatus.power?.load);
    if(supply!==null&&draw!==null){
      window.ConsoleEnergyBalance({host:powerHost,node,power:window.ConsolePower,data:{supply_mw:supply,draw_mw:draw}});
    }else facts(powerHost,[['Roster capacity',window.ConsolePower(supply)],['Roster load',window.ConsolePower(draw)]]);
    powerHost.append(node('p','Owner roster reading · '+seat.owner,'muted'));
  }
  let generation=0;const root=node('section',null,'deck-seat');host.append(root);
  const active=()=>current()&&host.contains(root);
  async function load(){const serial=++generation;lastStatus=null;powerMessage='Waiting for the owner’s power reading…';paintPower();root.replaceChildren(node('h3','Owner’s operations'),node('p','Asking '+(seat.name || seat.owner)+'’s app…'));try{const reply=await services.deckSeat(seat);if(!active()||serial!==generation)return;draw(reply.status);}catch(error){if(active()&&serial===generation){powerMessage='Owner power unavailable. Retry owner status.';paintPower();root.replaceChildren(node('h3','Owner’s operations'),node('p',String(error.message || error)),button('Retry owner status',load));}}}
  function draw(status){lastStatus=status;paintPower();root.replaceChildren(node('h3',(seat.name || seat.owner)+' · Orders'),button('Refresh owner status',load));facts(root,[['Owner',status.owner],['Observed',status.at_ms?new Date(status.at_ms).toLocaleString():'Unavailable'],['Running',status.orders?.running],['Holding',status.orders?.holding],['Blocked',status.orders?.blocked],['Power draw',window.ConsolePower(status.power?.load)],['Power capacity',window.ConsolePower(status.power?.capacity)]]);if(status.blocked_by?.length)root.append(node('p','Blocked by: '+status.blocked_by.join(', ')));if(status.held_by_seat?.length)root.append(node('p','Held through this code: '+status.held_by_seat.join(', ')));
   if(!status.can_hold){root.append(node('p','Read-only access.'));return;}
   const actions=node('div',null,'actions');actions.append(button('Stand down',()=>review('stand_down',status)),button('Hold all Orders',()=>review('all',status)));if(status.held_by_seat?.length)actions.append(button('Resume held Orders',()=>review('resume',status)));root.append(actions);
  }
  function review(scope,status){const title=scope==='stand_down'?'Stand down':scope==='all'?'Hold all Orders':'Resume held Orders';inspect(title,(body,visible)=>{facts(body,[['Owner',seat.name || seat.owner],['Deck code',seat.code],['Scope',scope==='stand_down'?'Charge-spending Orders':scope==='all'?'All owner Orders':'Orders held through this code'],['Observed count',scope==='resume'?status.held_by_seat.length:scope==='all'?status.all_n:status.stand_down_n]]);body.append(node('p',scope==='resume'?'Only the listed Orders held through this code will be requested to resume.':'The owner’s app applies this request to its current Orders. Counts may change before it responds.'));if(scope==='resume')body.append(node('p',status.held_by_seat.join(', ')));const result=node('p');result.setAttribute('role','status');let attempted=false;const submit=button(title,async()=>{if(attempted)return;attempted=true;submit.disabled=true;result.textContent='Waiting for the owner’s app…';try{const reply=await services.deckSeatAction(seat,scope,scope==='resume'?status.held_by_seat:undefined);if(!visible())return;const ids=scope==='resume'?reply.result?.resumed:reply.result?.held;result.textContent='Owner’s app acknowledged '+(Array.isArray(ids)?ids.length:'the requested')+' Orders.';if(ids?.length)body.append(node('p',ids.join(', ')));if(active())draw(reply.status);}catch(error){if(visible())result.textContent='Request could not be confirmed. '+String(error.message || error)+' Refresh owner status before trying again.';}});submit.className='primary';body.append(submit,result);});}
  load();
  return {showPower(host){powerHost=host;paintPower();}};
 };
})();
