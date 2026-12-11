(function(){
  'use strict';
  const label=id=>id.replaceAll('_',' ').replace(/^./,c=>c.toUpperCase());
  window.ConsoleDeckSeat=({host,seat,services,node,button,inspect,facts,current})=>{
    const owner=seat.name||seat.owner,home=node('details',null,'deck-seat-controls'),root=node('section',null,'deck-seat');
    home.append(node('summary','Owner status and Orders'),root);host.append(home);
    const active=()=>current()&&host.contains(root);
    let status=null,powerHost=null,powerMessage='',revision=0;

    function paintPower(){
      if(!powerHost?.isConnected)return;
      powerHost.replaceChildren(node('h3','Power · '+owner));
      if(!status){powerHost.append(node('p',powerMessage));if(powerMessage.startsWith('Owner power unavailable'))powerHost.append(button('Retry power reading',load));return;}
      const amount=value=>{
        const n=typeof value==='string'&&/^\d+$/.test(value)?Number(value):value;
        return Number.isSafeInteger(n)&&n>=0?n:null;
      };
      const supply=amount(status.power?.capacity),draw=amount(status.power?.load);
      if(supply!==null&&draw!==null){
        window.ConsoleEnergyBalance({host:powerHost,node,power:window.ConsolePower,data:{supply_mw:supply,draw_mw:draw}});
      }else facts(powerHost,[['Roster capacity',window.ConsolePower(supply)],['Roster load',window.ConsolePower(draw)]]);
      powerHost.append(node('p','Owner roster reading · '+seat.owner,'muted'));
    }
    async function load(){
      const turn=++revision;status=null;powerMessage='Waiting for the owner’s power reading…';paintPower();
      const restoreFocus=root.contains(document.activeElement);
      root.replaceChildren(node('h3',owner+' · Orders'),node('p','Asking '+owner+'’s app…'));
      try{
        const reply=await services.deckSeat(seat);if(!active()||turn!==revision)return;
        draw(reply.status);
      }catch(error){
        if(!active()||turn!==revision)return;
        status=null;powerMessage='Owner power unavailable. Retry owner status.';paintPower();
        root.replaceChildren(node('h3',owner+' · Orders'),node('p',String(error.message||error)),button('Retry owner status',load));
      }
      if(restoreFocus && document.activeElement===document.body)root.querySelector('button')?.focus();
    }
    function draw(reading){
      status=reading;paintPower();
      const header=node('header',null,'workspace-header');
      header.append(node('h3',owner+' · Orders'),button('Refresh owner status',load));root.replaceChildren(header);
      const readings=node('dl',null,'replication-readings');
      for(const [key,title] of [['running','Running'],['holding','Holding'],['blocked','Blocked']]){
        const pair=node('div'),value=status.orders?.[key];
        pair.append(node('dt',title),node('dd',Number.isSafeInteger(value)&&value>=0?value:'Unavailable'));readings.append(pair);
      }
      root.append(readings);
      const power=node('details');power.append(node('summary','Owner power'));
      facts(power,[['Roster load',window.ConsolePower(status.power?.load)],['Roster capacity',window.ConsolePower(status.power?.capacity)]]);
      root.append(power);
      if(status.orders?.blocked>0&&status.blocked_by?.length)root.append(node('p','Blocked by '+status.blocked_by.join(', '),'roster-exception'));
      const held=Array.isArray(status.held_by_seat)?status.held_by_seat.filter(id=>typeof id==='string'&&id.length):[];
      if(held.length)root.append(node('p','Held through this code · '+held.map(label).join(', ')));
      const at=new Date(status.at_ms);
      root.append(node('p',seat.owner+' · '+(status.at_ms>0&&Number.isFinite(at.getTime())?'Owner replied '+at.toLocaleString():'Observation time unavailable'),'muted'));
      if(status.can_hold!==true){root.append(node('p','Read-only access.'));return;}
      const actions=node('div',null,'actions');
      actions.append(button('Stand down',()=>review('stand_down',reading)),button('Hold all Orders',()=>review('all',reading)));
      if(held.length)actions.append(button('Resume held Orders',()=>review('resume',reading,held)));
      root.append(actions);
    }
    function review(scope,reading,held=[]){
      const resume=scope==='resume',title=resume?'Resume held Orders':scope==='stand_down'?'Stand down':'Hold all Orders';
      inspect(title,(body,visible)=>{
        const choices=new Set(held);
        facts(body,[['Owner',owner+' · '+seat.owner],['Deck code',seat.code]]);
        const fields=node('fieldset',null,'seat-held-orders');
        if(resume){
          fields.append(node('legend','Orders held through this code'));
          for(const id of choices){
            const row=node('label'),box=node('input');box.type='checkbox';box.checked=true;box.value=id;
            box.onchange=()=>{if(box.checked)choices.add(id);else choices.delete(id);setLabel();};
            row.append(box,document.createTextNode(label(id)));fields.append(row);
          }
          body.append(fields);
        }else{
          facts(body,[['Scope',scope==='all'?'All owner Orders':'Charge-spending Orders'],['Orders at last reading',scope==='all'?reading.all_n:reading.stand_down_n]]);
          body.append(node('p','The owner’s app checks the current Orders when it receives the hold. Queued writes for those Orders can be dropped.'));
        }
        const result=node('p');result.setAttribute('role','status');let attempted=false;
        const live=()=>visible()&&active();
        const submit=button(title,async()=>{
          if(attempted||!live()||(resume&&!choices.size))return;
          attempted=true;submit.disabled=fields.disabled=true;
          result.textContent='Waiting for '+owner+'’s app…';
          try{
            const reply=await services.deckSeatAction(seat,scope,resume?[...choices]:undefined,live);
            if(active()){++revision;draw(reply.status);}
            if(!visible())return;
            const ids=resume?reply.result?.resumed:reply.result?.held;
            if(!Array.isArray(ids)||ids.some(id=>typeof id!=='string'||(resume&&!choices.has(id)))||new Set(ids).size!==ids.length)throw Error('The owner returned an incomplete Order receipt.');
            result.textContent=(resume?'Resumed ':'Held ')+ids.length+(ids.length===1?' Order':' Orders')+(ids.length?' · '+ids.map(label).join(', '):'')+'.';
            if(!resume&&Array.isArray(reply.result?.newly)){
              const already=ids.length-reply.result.newly.length;
              if(already>0)body.append(node('p',reply.result.newly.length+' newly held · '+already+' already held.'));
            }
            const remaining=resume?[...choices].filter(id=>!ids.includes(id)):[];
            if(remaining.length)body.append(node('p','Not resumed · '+remaining.map(label).join(', ')));
            const dropped=reply.result?.dropped_writes;
            if(!resume&&Number.isSafeInteger(dropped)&&dropped>0)body.append(node('p',dropped+' queued '+(dropped===1?'write was':'writes were')+' dropped.'));
          }catch(error){
            if(visible())result.textContent='Request could not be confirmed. '+String(error.message||error);
            if(active())load();
          }
        },'primary');
        function setLabel(){
          if(resume){submit.textContent='Resume '+choices.size+(choices.size===1?' Order':' Orders');submit.disabled=!choices.size;}
        }
        setLabel();body.append(submit,result);
      });
    }
    load();
    return {
      showPower(target){powerHost=target;paintPower();},
      showOrders(target){
        home.hidden=true;target.append(root);
        target.consoleCleanup=()=>{if(root.parentNode===target&&home.isConnected){home.append(root);home.hidden=false;}target.consoleCleanup=null;};
      }
    };
  };
})();
