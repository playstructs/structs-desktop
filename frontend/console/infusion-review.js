(function(){
 'use strict';
 window.ConsoleInfusionReview=({data,player,services,node,button,inspect,facts})=>inspect('Infuse Alpha',(body,current)=>{
  const alpha=value=>Number.isFinite(value)?(value/1e6).toLocaleString(undefined,{maximumFractionDigits:6})+' g Alpha':'Unavailable';
  const form=node('form',null,'rental-form'),account=node('select'),reactor=node('select'),amount=node('input'),status=node('p'),reviewHost=node('section');status.setAttribute('role','status');
  for(const candidate of data.candidates){if(!candidate.player_id||!candidate.address)continue;const option=node('option',(candidate.name||candidate.player_id)+' · '+alpha(candidate.alpha_ualpha));option.value=candidate.player_id;account.append(option);}account.value=player;if(!account.value)account.selectedIndex=0;
  const empty=node('option','Choose a reactor');empty.value='';reactor.append(empty);for(const destination of data.reactors){const option=node('option',(destination.moniker||destination.id)+' · '+destination.id+(destination.is_our_guild?' · Your guild':''));option.value=destination.id;reactor.append(option);}reactor.required=true;
  amount.type='text';amount.inputMode='decimal';amount.required=true;amount.placeholder='0.000001';
  for(const [text,input] of [['Source player',account],['Reactor',reactor],['Amount (g Alpha)',amount]]){const label=node('label',text);label.append(input);form.append(label);}
  const review=button('Review infusion',()=>{});review.type='submit';form.append(node('p','Balances shown here are cached. Review reads the current balance and expected generation.','muted'),review);body.append(form,status,reviewHost);
  form.onsubmit=async event=>{event.preventDefault();if(review.disabled)return;const value=amount.value.trim();if(!/^\d+(?:\.\d{1,6})?$/.test(value)){status.textContent='Enter a positive amount with up to six decimal places.';return;}const [whole,fraction='']=value.split('.'),raw=BigInt(whole)*1000000n+BigInt(fraction.padEnd(6,'0'));if(raw<=0n||raw>BigInt(Number.MAX_SAFE_INTEGER)){status.textContent='Amount is outside the supported range.';return;}
   const holder=data.candidates.find(c=>c.player_id===account.value),destination=data.reactors.find(r=>r.id===reactor.value);if(!holder||!destination){status.textContent='Select a player and reactor.';return;}
   review.disabled=true;status.textContent='Reading infusion estimate…';const plan={operator:player,holder:holder.player_id,address:holder.address,reactor:destination.id,amount:Number(raw)};
   try{const preview=await services.previewInfusion(plan);if(!current())return;if(preview?.player_id!==plan.holder||preview.amount_ualpha!==plan.amount||preview.validator!==destination.validator)throw Error('Infusion preview does not match the selected player and reactor.');plan.preview=preview;form.hidden=true;reviewHost.replaceChildren(node('h3','Review infusion'));
    const p=preview.facts||{};facts(reviewHost,[['Source player',holder.name||holder.player_id],['Player ID',holder.player_id],['Reactor',destination.id],['Validator',preview.validator],['Infuse',alpha(plan.amount)],['Balance after',alpha(p.balance_after_ualpha)],['Net generation change',window.ConsolePower(p.net_mw)],['Generation after',window.ConsolePower(p.capacity_after_mw)],['Diversity bonus change',window.ConsolePower(p.bonus_change_mw)],['Commission',Number.isFinite(p.commission)?(p.commission*100).toLocaleString()+'%':'Unavailable']]);
    for(const warning of preview.warnings||[])reviewHost.append(node('p',warning,'energy-warning'));if(preview.ok!==true)reviewHost.append(node('p',preview.refusal||'Infusion unavailable.','energy-warning'));
    reviewHost.append(node('p','Conditions are checked again before submission. Generation can change with reactor conditions.','muted'));
    const actions=node('div',null,'actions'),back=button('Edit amount or reactor',()=>{reviewHost.replaceChildren();form.hidden=false;status.textContent='';}),submit=button('Infuse '+alpha(plan.amount),async()=>{
     if(submit.disabled)return;submit.disabled=true;back.disabled=true;status.textContent='Submitting infusion…';
     try{const result=await services.infuse(plan);if(!current())return;if(result?.ok!==true)throw Error('Submission acknowledgement unavailable.');status.textContent=result.tx&&result.tx!=='(pending)'?'Infusion submitted · '+result.tx:'Infusion submitted; transaction confirmation pending.';}
     catch(error){if(current()){status.textContent=(error.beforeSubmission?'Not submitted. ':'Check Operations before trying again. ')+String(error.message||error);if(error.beforeSubmission)back.disabled=false;}}
     if(current()){const link=node('a','Review transaction attempts');link.href='#lab/operations';reviewHost.append(link);}
    },'primary');submit.disabled=preview.ok!==true;actions.append(back,submit);reviewHost.append(actions);status.textContent='';
   }catch(error){if(current())status.textContent=String(error.message||error);}finally{if(current())review.disabled=false;}
  };
 });
})();
