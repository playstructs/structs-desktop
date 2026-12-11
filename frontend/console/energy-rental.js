(function(){
 'use strict';
 window.ConsoleEnergyRental=({offer,player,services,node,button,inspect,draft})=>inspect('Rent power',(body,current)=>{
  const p=offer.provider||{},form=node('form',null,'rental-form'),status=node('p');status.setAttribute('role','status');
  body.append(node('p',offer.title||offer.id),node('p','Rent capacity and connect its allocation to your current substation. Payment is charged when the agreement opens.'),form,status);
  function field(label,value){const wrapper=node('label',label),input=node('input');input.type='number';input.step='1';input.min='1';input.required=true;input.value=value??'';wrapper.append(input);form.append(wrapper);return input;}
  const capacity=field('Capacity (mW unless specified)',draft?.capacity??p.capacity_min),duration=field('Duration (blocks)',draft?.duration??p.duration_min);
  capacity.type='text';capacity.maxLength=80;capacity.placeholder='e.g. 1.5 kW';
  capacity.value=draft?.capacity??p.capacity_min??'';
  form.append(node('p','Capacity: '+window.ConsolePower(p.capacity_min)+' – '+window.ConsolePower(p.capacity_max)+'. Duration: '+p.duration_min+' – '+p.duration_max+' blocks.','muted'));
  const review=button('Review rental',()=>{});review.type='submit';form.append(review);
  const key='structs.console.rental.'+player;let busy=false;
  function pending(){try{return JSON.parse(localStorage.getItem(key)||'null');}catch{return {state:'unavailable'};}}
  function link(id,label){
    const a=node('a',label+' '+id);a.href='#lab/lookup/object/'+id;
    a.onclick=()=>body.closest('dialog')?.close();return a;
  }
  function receiptLinks(container,record){
    for(const [id,pattern,label] of [[record.agreement,/^11-\d{1,9}$/,'Inspect agreement'],
      [record.allocation,/^6-\d{1,9}$/,'Inspect allocation'],[record.destination,/^4-\d{1,9}$/,'Inspect destination']]){
      if(pattern.test(id))container.append(link(id,label));
    }
  }
  function agreementLookup(record){
    const panel=node('section'),rows=node('ul'),message=node('p');message.setAttribute('role','status');
    const records=node('div',null,'actions');receiptLinks(records,record);
    if(records.childElementCount)panel.append(records);
    if(!record?.provider){body.append(panel);return;}
    const read=button('Check agreements for '+record.provider,async()=>{
      read.disabled=true;message.textContent='Reading purchased agreements…';rows.replaceChildren();
      try{
        const data=await services.energyAgreements(player);
        if(!current() || !body.contains(panel))return;
        if(data?.player!==player || !Array.isArray(data.bought))throw Error('Purchased agreements unavailable for this account.');
        const matches=data.bought.filter(a=>a.provider_id===record.provider && /^11-\d{1,9}$/.test(a.id));
        for(const a of matches){
          const row=node('li');row.append(link(a.id,'Agreement'),node('span',' · '+window.ConsolePower(a.capacity)+' · '));
          if(/^6-\d{1,9}$/.test(a.allocation_id))row.append(link(a.allocation_id,'Inspect allocation'));
          else row.append(node('span','Allocation unavailable'));
          rows.append(row);
        }
        message.textContent=matches.length?'Purchased agreements from this provider':'No purchased agreement from this provider was returned.';
      }catch(error){if(current())message.textContent=String(error.message||error);}
      finally{read.disabled=false;}
    });
    panel.append(read,message,rows);body.append(panel);
  }
  function recovery(record){
    form.hidden=true;
    status.textContent='A previous rental needs checking before another is submitted. Review your agreements and allocation connection.';
    if(record.note)body.append(node('p',record.note));
    agreementLookup(record);
    if(record.provider)body.append(node('p','Provider '+record.provider+' · '+record.capacity+' mW · '+record.duration+' blocks'));
    body.append(button('I checked agreements — start a new review',()=>{
      localStorage.removeItem(key);
      window.ConsoleEnergyRental({offer,player,services,node,button,inspect});
    }));
  }
  const previousRental=pending();
  if(previousRental){recovery(previousRental);return;}
  if(!player || offer.policy!=='openMarket'){form.hidden=true;status.textContent='An account and an open-market provider are required for this rental flow.';return;}
  const bounds=window.ConsoleRentalBounds(p);
  if(!bounds){form.hidden=true;status.textContent='Published rental limits are unavailable. Refresh offers to check this provider.';return;}
  form.onsubmit=async event=>{event.preventDefault();if(busy)return;
   const c=window.StructsUnits.parsePowerExact(capacity.value),d=Number(duration.value),rate=window.ConsoleEnergyQuotedRate(p);
   if(!Number.isSafeInteger(c)||!Number.isSafeInteger(d)||c<1||d<1||c<bounds.capacity_min||c>bounds.capacity_max||d<bounds.duration_min||d>bounds.duration_max){status.textContent='Enter power in whole milliwatts and a whole number of blocks within the published limits.';return;}
   if(rate===null){status.textContent='The quoted rate cannot be verified. Refresh offers.';return;}
   busy=true;review.disabled=true;capacity.readOnly=duration.readOnly=true;status.textContent='Reading account and destination…';
   try{const energy=await services.energy();if(!current())return;if(energy?.player_id!==player)throw Error('Account changed. Reopen Energy.');if(!energy.substation?.id)throw Error('Connect to a substation before renting power.');
    const plan={player,provider:offer.id,capacity:c,duration:d,substation:energy.substation.id,terms:{...p},policy:offer.policy};
    const payment=BigInt(c)*BigInt(d)*BigInt(rate);
    const quoted=payment.toLocaleString()+' '+p.rate_denom;
    const alpha=p.rate_denom==='ualpha'?window.ConsoleTransferDisplayUnits(payment.toString(),6):null;
    form.hidden=true;status.textContent='';const details=node('dl',null,'object-facts');[['Account',player],['Provider',offer.id],['Capacity',c>=1000?window.ConsolePower(c)+' ('+c.toLocaleString()+' mW)':window.ConsolePower(c)],['Duration',d+' blocks'],['Destination',plan.substation],['Rate per mW per block',rate.toLocaleString()+' '+p.rate_denom],['Estimated upfront payment',alpha===null?quoted:alpha+' Alpha ('+quoted+')']].forEach(([label,value])=>details.append(node('dt',label),node('dd',value)));body.append(details,node('p','Estimate uses the published rate. Provider terms can change before execution; the network determines the accepted price.'));
    const actions=node('div',null,'actions'),edit=button('Edit',()=>window.ConsoleEnergyRental({offer,player,services,node,button,inspect,draft:{capacity:capacity.value,duration:d}})),submit=button('Rent and connect',async()=>{
     if(submit.disabled)return;submit.disabled=true;edit.disabled=true;status.textContent='Submitting rental…';
     const pendingRecord=JSON.stringify({...plan,state:'pending',request:Array.from(crypto.getRandomValues(new Uint32Array(4)))});
     try{
       const previous=pending();
       if(previous){actions.remove();recovery(previous);return;}
       localStorage.setItem(key,pendingRecord);
       const result=await services.rentEnergy(plan,current);
       if(result?.ok!==true)throw Error('Rental acknowledgement unavailable.');
       const receipt={...plan,state:'opened',agreement:result.agreement_id,allocation:result.allocation_id,destination:result.substation_id,note:result.note};
       if(localStorage.getItem(key)===pendingRecord){
         if(result.connected===true)localStorage.removeItem(key);
         else localStorage.setItem(key,JSON.stringify(receipt));
       }
       if(!current())return;
       status.textContent=result.connected===true?'Rental connected to '+result.substation_id+'. Refresh Energy to read the new supply.':result.note||'Agreement opened. Its allocation is not connected yet. Check agreements before renting again.';
       actions.replaceChildren();
       if(result.connected===true)receiptLinks(actions,receipt);
       else agreementLookup(receipt);
     }catch(error){
       if(error.beforeSubmission){
         if(localStorage.getItem(key)===pendingRecord)localStorage.removeItem(key);
         if(!current())return;
         status.textContent='Rental not submitted. '+error.message;
         const refresh=button('Review current offer',async()=>{
           refresh.disabled=true;
           try{
             const market=await services.energyMarket();
             if(!current())return;
             const fresh=market?.providers?.find(o=>o.id===plan.provider && o.policy==='openMarket');
             if(!fresh)throw Error('Provider is no longer offering open-market rentals.');
             window.ConsoleEnergyRental({offer:fresh,player,services,node,button,inspect,draft:{capacity:capacity.value,duration:d}});
           }catch(e){if(current())status.textContent=String(e.message||e);}
           finally{refresh.disabled=false;}
         });
         actions.replaceChildren(refresh);
       }else if(current()){
         status.textContent='Rental outcome needs checking. '+(error.message||error)+' Review agreements before trying again.';agreementLookup(plan);
       }
     }
    });actions.append(edit,submit);body.append(actions);
   }catch(error){if(current()){status.textContent=error.message||String(error);review.disabled=false;capacity.readOnly=duration.readOnly=false;busy=false;}}
  };
 });
})();
