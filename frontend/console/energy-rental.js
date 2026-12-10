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
  function recovery(record){form.hidden=true;status.textContent='A previous rental needs checking before another is submitted. Review your agreements and allocation connection.';if(record?.provider)body.append(node('p','Provider '+record.provider+' · '+record.capacity+' mW · '+record.duration+' blocks'));body.append(button('I checked agreements — start a new review',()=>{localStorage.removeItem(key);window.ConsoleEnergyRental({offer,player,services,node,button,inspect});}));}
  if(pending()){recovery(pending());return;}
  if(!player || offer.policy!=='openMarket'){form.hidden=true;status.textContent='An account and an open-market provider are required for this rental flow.';return;}
  form.onsubmit=async event=>{event.preventDefault();if(busy)return;
   const c=window.StructsUnits.parsePowerExact(capacity.value),d=Number(duration.value),rate=Number(p.rate_amount);
   if(!Number.isSafeInteger(c)||!Number.isSafeInteger(d)||c<1||d<1||c<Number(p.capacity_min)||c>Number(p.capacity_max)||d<Number(p.duration_min)||d>Number(p.duration_max)){status.textContent='Enter power in whole milliwatts and a whole number of blocks within the published limits.';return;}
   if(p.rate_amount==null||!Number.isSafeInteger(rate)||rate<0||!p.rate_denom){status.textContent='The quoted rate cannot be verified. Refresh offers.';return;}
   busy=true;review.disabled=true;status.textContent='Reading account and destination…';
   try{const energy=await services.energy();if(!current())return;if(energy?.player_id!==player)throw Error('Account changed. Reopen Energy.');if(!energy.substation?.id)throw Error('Connect to a substation before renting power.');
    const plan={player,provider:offer.id,capacity:c,duration:d,substation:energy.substation.id,terms:{...p},policy:offer.policy};
    form.hidden=true;status.textContent='';const details=node('dl',null,'object-facts');[['Account',player],['Provider',offer.id],['Capacity',window.ConsolePower(c)],['Duration',d+' blocks'],['Destination',plan.substation],['Rate per mW per block',rate.toLocaleString()+' '+p.rate_denom],['Estimated upfront payment',(BigInt(c)*BigInt(d)*BigInt(rate)).toLocaleString()+' '+p.rate_denom]].forEach(([label,value])=>details.append(node('dt',label),node('dd',value)));body.append(details,node('p','Estimate uses the published rate. Provider terms can change before execution; the network determines the accepted price.'));
    const actions=node('div',null,'actions'),edit=button('Edit',()=>window.ConsoleEnergyRental({offer,player,services,node,button,inspect,draft:{capacity:capacity.value,duration:d}})),submit=button('Rent and connect',async()=>{
     if(submit.disabled)return;submit.disabled=true;edit.disabled=true;status.textContent='Submitting rental…';
     try{if(pending())throw Error('Another rental needs checking first.');localStorage.setItem(key,JSON.stringify({...plan,state:'pending'}));const result=await services.rentEnergy(plan);if(result?.ok!==true)throw Error('Rental acknowledgement unavailable.');if(result.connected===true)localStorage.removeItem(key);else localStorage.setItem(key,JSON.stringify({...plan,state:'opened',agreement:result.agreement_id}));if(!current())return;status.textContent=result.connected===true?'Rental connected to '+result.substation_id+'. Refresh Energy to read the new supply.':'Agreement opened. Its allocation is not connected yet. Check agreements before renting again.';if(result.agreement_id)body.append(node('p','Agreement '+result.agreement_id));}
     catch(error){if(current())status.textContent='Rental outcome needs checking. '+(error.message||error)+' Review agreements before trying again.';}
    });actions.append(edit,submit);body.append(actions);
   }catch(error){if(current()){status.textContent=error.message||String(error);review.disabled=false;busy=false;}}
  };
 });
})();
