(function(){
 'use strict';
 window.ConsoleEnergySell=({services,node,button,inspect,facts,player})=>inspect('Sell power',async(body,current)=>{
  const status=node('p','Reading selling setup…');status.setAttribute('role','status');body.append(status);
  const key='structs.console.sell.'+player;
  try{
   const pending=localStorage.getItem(key);if(pending){status.textContent='A previous selling request needs checking. Inspect providers, allocations and activity before submitting another request.';body.append(button('I checked the previous request',()=>{localStorage.removeItem(key);window.ConsoleEnergySell({services,node,button,inspect,facts,player});}));return;}
   const energy=await services.energy();if(!current())return;if(!player||energy?.player_id!==player)throw Error('Account changed. Reopen Energy.');
   const existing=energy.selling;status.textContent=existing?'Add power to '+existing.provider_id+'. Its price, access policy and contract limits stay unchanged.':'Create an open-market offer. This creates a power allocation, a substation and a provider.';
   facts(body,[['Own generation',window.ConsolePower(energy.own_mw)],['Current headroom',window.ConsolePower(energy.headroom_mw)],['Already allocated out',window.ConsolePower(energy.load_mw)]]);
   const form=node('form',null,'rental-form'),review=node('section');body.append(form,review);
   const field=(title,value)=>{const label=node('label',title),input=node('input');input.type='number';input.step='1';input.min='1';input.required=true;input.value=value;label.append(input);form.append(label);return input;};
   const power=field(existing?'Additional power (kW unless specified)':'Power to offer (kW unless specified)',1),rate=existing?null:field('Price (ualpha / mW / block)',1),days=existing?null:field('Maximum agreement length (days)',7);
   power.type='text';power.maxLength=80;power.placeholder='e.g. 1.5 kW';
   if(!existing)form.append(node('p','Minimum agreement length: 1 day. The new offer uses zero cancellation penalties.','muted'));
   const next=button('Review offer',()=>{});next.type='submit';form.append(next);let busy=false;
   form.oninput=()=>review.replaceChildren();
   form.onsubmit=e=>{e.preventDefault();if(busy)return;const powerMw=window.StructsUnits.parsePowerExact(power.value,'kW'),r=existing?1:Number(rate.value),maxDays=existing?1:Number(days.value);
    if(!Number.isSafeInteger(powerMw)||powerMw<1e6||!Number.isSafeInteger(r)||r<1||!Number.isSafeInteger(maxDays)||maxDays<1){status.textContent='Enter at least 1 kW, a positive whole-number price and whole days.';return;}
    const plan={player,powerMw,rate:r,maxDays,provider:existing?.provider_id||null,substation:existing?.substation_id||null,offered:existing?.offered_mw??null};review.replaceChildren(node('h3',existing?'Add offered power':'Create offer'));facts(review,[['Account',player],['Power',window.ConsolePower(powerMw)],...(existing?[['Provider',plan.provider],['Contract terms','Unchanged']]:[['Price',r.toLocaleString()+' ualpha / mW / block'],['Agreement duration','1 – '+maxDays+' days'],['Access','Open market']])]);
    if(!existing&&Number.isFinite(energy.block_secs)&&energy.block_secs>0)review.append(node('p','Comparable price: '+(r*86400/energy.block_secs).toLocaleString()+' Alpha / kW / day. Earnings depend on actual rentals.'));
    review.append(node('p',existing?'This adds to the allocation feeding your provider.':'Several transactions create the selling setup. If a step fails, check what was created before trying again.'));
    const apply=button(existing?'Add power':'Create offer',async()=>{if(busy)return;busy=true;form.querySelectorAll('input,button').forEach(n=>n.disabled=true);apply.disabled=true;status.textContent='Submitting selling request…';try{if(localStorage.getItem(key))throw Error('Another selling request needs checking.');localStorage.setItem(key,JSON.stringify(plan));const result=await services.sellEnergy(plan,current);localStorage.removeItem(key);if(current()){status.textContent='Selling request acknowledged. Refresh Energy and providers to read the resulting offer.';if(result.substation_id)review.append(node('p','Substation '+result.substation_id));}}catch(error){if(error.beforeSubmission)localStorage.removeItem(key);if(current())status.textContent='Selling request could not be confirmed. '+String(error.message||error)+' Reopen Sell power after checking providers and activity.';}},'primary');review.append(apply);
   };
  }catch(error){if(current())status.textContent='Selling unavailable. '+String(error.message||error);}
 });
})();
