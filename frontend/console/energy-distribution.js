(function(){
 'use strict';
 window.ConsoleDistribution=({services,node,button,inspect,player,destination})=>inspect('Distribute power',(body,current)=>{
  const status=node('p','Reading destinations…');status.setAttribute('role','status');body.append(status);
  const power=window.ConsolePower,key='structs.console.distribution.'+player;
  function followStation(actions,id,allocation){
    function link(label,hash){
      const a=node('a',label);a.href=hash;
      a.onclick=()=>body.closest('dialog')?.close();
      actions.append(a);
    }
    link('Station power · '+id,'#energy/station/'+id);
    if(/^6-\d{1,9}$/.test(allocation))link('Inspect allocation '+allocation,'#lab/lookup/object/'+allocation);
    link('Affected Replicants in Armada','#armada/station/'+id+'/affected');
  }
  function stationReadback(host,id){
    const reading=node('p');reading.setAttribute('role','status');
    const check=button('Check station supply',async()=>{
      if(check.disabled||!current())return;
      check.disabled=true;reading.textContent='Reading station '+id+'…';
      try{
        const response=await services.stations(id);
        if(!current())return;
        const station=response?.substations?.find(s=>s.id===id);
        if(!station)throw Error('No reading returned for station '+id+'.');
        reading.textContent='Station '+id+' · Supply '+power(station.capacity_mw)+' · Share per connection '+power(station.share_mw)+' · Connections '+(station.connections??'unavailable')+'.';
      }catch(error){if(current())reading.textContent=String(error.message||error);}
      finally{if(current())check.disabled=false;}
    });
    host.append(check,reading);
  }
  async function load(){try{
   const energy=await services.energy();if(!current())return;if(!player||energy.player_id!==player)throw Error('Account changed. Reopen Energy.');
   const pending=localStorage.getItem(key);if(pending){
     status.textContent='A previous distribution change needs checking.';
     let previous;
     try{previous=JSON.parse(pending);}catch{/* An older saved record may lack object IDs. */}
     if(previous?.player===player&&/^4-\d{1,9}$/.test(previous.destination)){
       const links=node('div',null,'actions');
       followStation(links,previous.destination,previous.sharing?.allocation_id);body.append(links);
     }
     body.append(button('I checked the allocation — continue',()=>{localStorage.removeItem(key);window.ConsoleDistribution({services,node,button,inspect,player,destination});}));return;}
   status.textContent='';body.append(node('p','Add your own generated power to a station, or stop your existing contribution. Shared power is divided among its connections.'));
   const source=node('dl',null,'object-facts');[['Source account',player],['Own generation',power(energy.own_mw)],['Already allocated out',power(energy.load_mw)],['Current headroom',power(energy.headroom_mw)]].forEach(([label,value])=>source.append(node('dt',label),node('dd',value)));body.append(source);
   if(!Array.isArray(energy.destinations)||!energy.destinations.length){status.textContent='No distribution destinations were returned. Refresh Energy to retry.';return;}
   const form=node('form',null,'rental-form'),destLabel=node('label','Destination'),select=node('select'),amountLabel=node('label','Additional power (mW unless specified)'),amount=node('input'),summary=node('p'),actions=node('div',null,'actions');amount.type='text';amount.placeholder='e.g. 1.5 kW';amount.maxLength=80;amount.required=true;
   energy.destinations.forEach(dest=>{const option=node('option',({guild:'Guild station',mine:'Your connected station',crew:'Armada station'})[dest.key]||'Station');option.value=dest.id;option.textContent+=' · '+dest.id;select.append(option);});
   if(destination){
     if(!energy.destinations.some(dest=>dest.id===destination)){status.textContent='Station '+destination+' is no longer a distribution destination.';return;}
     select.value=destination;
   }
   destLabel.append(select);amountLabel.append(amount);const review=button('Review addition',()=>{});review.type='submit';const stop=button('Stop contribution',()=>reviewChange(true));stop.type='button';actions.append(review,stop);form.append(destLabel,summary,amountLabel,actions);body.append(form);
   const selected=()=>energy.destinations.find(d=>d.id===select.value);
   function describe(){const dest=selected();summary.textContent='Connections: '+(dest.connections??'Unavailable')+' · Recorded contribution: '+(dest.sharing?power(dest.sharing.power_mw):'Not returned')+'.';stop.hidden=!dest.sharing?.allocation_id;}
   select.onchange=describe;describe();form.onsubmit=e=>{e.preventDefault();reviewChange(false);};
   function reviewChange(stopping){const dest=selected(),additional=window.StructsUnits.parsePowerExact(amount.value);if(!stopping&&(!Number.isSafeInteger(additional)||additional<=0)){status.textContent='Enter positive power in whole milliwatts, for example 250 mW or 1.5 kW.';return;}
    const plan={player,destination:dest.id,additional:stopping?0:additional,sharing:dest.sharing||null};form.hidden=true;status.textContent='';
    const reviewBody=node('section'),facts=node('dl',null,'object-facts');[['Action',stopping?'Stop contribution':'Add to contribution'],['Destination',dest.id],['Change',stopping?'Remove allocation '+dest.sharing.allocation_id:'Add '+power(additional)],['Recorded contribution',dest.sharing?power(dest.sharing.power_mw):'Not returned'],['Contribution after change',stopping?'0 mW':dest.sharing?power(Number(dest.sharing.power_mw)+additional):'Confirmed after submission']].forEach(([label,value])=>facts.append(node('dt',label),node('dd',value)));reviewBody.append(node('h3',stopping?'Stop sharing with this station?':'Review distribution'),facts);
    if(!stopping){
      const estimate=node('p',Number(dest.connections)>0?'Approximately '+power(additional/Number(dest.connections))+' additional power per connection before rounding and any per-player cap.':'The additional share depends on station connections and the per-player cap.');
      reviewBody.append(estimate);
      if(services.objectRecords){
        const observation=node('p','Reading station cap…','muted');observation.setAttribute('role','status');reviewBody.append(observation);
        services.objectRecords([dest.id]).then(records=>{
          if(!current()||!observation.isConnected)return;
          const reading=window.ConsoleStationReading(records,dest.id);
          observation.textContent='Current share '+reading.value('connectionCapacity',true)+' · Per-player cap '+reading.value('connectionCapacityMaximum',true);
          if(reading.capped){
            estimate.textContent='This contribution adds station supply. Players are already receiving the maximum share.';
            estimate.className='energy-warning';
          }
        }).catch(()=>{if(current()&&observation.isConnected)observation.textContent='Station cap unavailable.';});
      }
    }
    const loadChange=stopping?(Number.isFinite(dest.sharing?.power_mw)?-dest.sharing.power_mw:null):additional;
    if(Number.isFinite(energy.headroom_mw)&&loadChange!==null){
      const remaining=energy.headroom_mw-loadChange;
      const impact=remaining<0?power(-remaining)+' shortfall':remaining===0?'No spare power':power(remaining)+' headroom';
      facts.append(node('dt','Your projected balance'),node('dd',impact,remaining<0?'power-shortfall':''));
      reviewBody.append(node('p','Estimate holds your other demand and incoming station share constant.','muted'));
    }
    reviewBody.append(node('p',stopping?'Removing this allocation reduces the station’s supply.':'This adds power to the existing allocation; it does not set a replacement total.'));
    const controls=node('div',null,'actions'),back=button('Edit',()=>{reviewBody.remove();form.hidden=false;}),apply=button(stopping?'Stop contribution':'Add power',async()=>{
     if(apply.disabled)return;apply.disabled=true;back.disabled=true;status.textContent='Submitting distribution change…';
     let result;
     try{
       if(localStorage.getItem(key))throw Error('Another change needs checking first.');
       localStorage.setItem(key,JSON.stringify(plan));
       result=await services.distributeEnergy(plan);
       if(result?.ok!==true)throw Error('Acknowledgement unavailable.');
       localStorage.removeItem(key);
     }catch(error){
       if(!current())return;
       status.textContent='Outcome needs checking. '+(error.message||error);
       controls.replaceChildren();
       followStation(controls,dest.id,plan.sharing?.allocation_id);
       controls.querySelector('a').focus();
       return;
     }
     if(!current())return;
     const title=node('h3',stopping?'Contribution stopped':'Contribution updated');
     title.tabIndex=-1;reviewBody.replaceChildren(title);
     body.replaceChildren(reviewBody);
     const receipt=stopping?(result.stopped?'Removed allocation '+result.stopped:'No active allocation returned'):
       (result.power_mw!=null?'Recorded contribution '+power(result.power_mw):'Contribution acknowledged');
     reviewBody.append(node('p',receipt+' · Station '+dest.id));
     const links=node('div',null,'actions');
     followStation(links,dest.id,stopping?null:result.allocation_id);
     reviewBody.append(links);stationReadback(reviewBody,dest.id);title.focus();
    });controls.append(back,apply);reviewBody.append(controls);body.append(reviewBody);
   }
  }catch(error){if(current())status.textContent=error.message||String(error);}}
  load();
 });
})();
