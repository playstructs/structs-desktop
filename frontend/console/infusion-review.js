(function(){
 'use strict';
 window.ConsoleInfusionReview=({data,player,services,node,button,inspect,facts,op='infuse',holding=null})=>inspect(op==='defuse'?'Defuse Alpha':op==='migrate'?'Move Alpha to another reactor':'Infuse Alpha',(body,current)=>{
  if(!['infuse','defuse','migrate'].includes(op)||(op!=='infuse'&&(!holding?.reversible||!holding.address))){body.append(node('p','This holding does not support that action.'));return;}
  const verb=op==='defuse'?'Defuse':op==='migrate'?'Move':'Infuse';
  const candidates=op==='infuse'?data.candidates:[{player_id:holding.player_id,address:holding.address,name:holding.player_name,alpha_ualpha:holding.fuel_ualpha}];
  const alpha=value=>Number.isFinite(value)?(value/1e6).toLocaleString(undefined,{maximumFractionDigits:6})+' g Alpha':'Unavailable';
  const form=node('form',null,'rental-form'),account=node('select'),reactor=node('select'),amount=node('input'),status=node('p'),reviewHost=node('section');status.setAttribute('role','status');
  for(const candidate of candidates){if(!candidate.player_id||!candidate.address)continue;const option=node('option',(candidate.name||candidate.player_id)+' · '+alpha(candidate.alpha_ualpha));option.value=candidate.player_id;account.append(option);}account.value=player;if(!account.value)account.selectedIndex=0;
  const empty=node('option','Choose a reactor');empty.value='';reactor.append(empty);for(const destination of data.reactors){if(op==='migrate'&&destination.id===holding.destination_id)continue;const option=node('option',(destination.moniker||destination.id)+' · '+destination.id+(destination.is_our_guild?' · Your guild':''));option.value=destination.id;reactor.append(option);}reactor.required=op!=='defuse';if(op!=='infuse')account.disabled=true;
  amount.type='text';amount.inputMode='decimal';amount.required=true;amount.placeholder='0.000001';
  if(holding)form.append(node('p','Current reactor: '+(holding.destination_label||holding.destination_id)+' · Holding: '+alpha(holding.fuel_ualpha)));
  for(const [text,input] of [['Source player',account],...(op==='defuse'?[]:[[op==='migrate'?'Destination reactor':'Reactor',reactor]]),['Amount (g Alpha)',amount]]){const label=node('label',text);label.append(input);form.append(label);}
  const review=button('Review '+(op==='migrate'?'move':op==='defuse'?'defusion':'infusion'),()=>{});review.type='submit';form.append(node('p','Amounts shown here are cached. Review reads the current holding and expected generation.','muted'),review);body.append(form,status,reviewHost);
  form.onsubmit=async event=>{event.preventDefault();if(review.disabled)return;const value=amount.value.trim();if(!/^\d+(?:\.\d{1,6})?$/.test(value)){status.textContent='Enter a positive amount with up to six decimal places.';return;}const [whole,fraction='']=value.split('.'),raw=BigInt(whole)*1000000n+BigInt(fraction.padEnd(6,'0'));if(raw<=0n||raw>BigInt(Number.MAX_SAFE_INTEGER)){status.textContent='Amount is outside the supported range.';return;}
   const holder=candidates.find(c=>c.player_id===account.value),destination=op==='infuse'?data.reactors.find(r=>r.id===reactor.value):{id:holding.destination_id,validator:holding.validator};if(!holder||!destination||(op==='migrate'&&!reactor.value)){status.textContent='Select a player and reactor.';return;}
   review.disabled=true;status.textContent='Reading infusion estimate…';const plan={op,target:op==='migrate'?reactor.value:null,operator:player,holder:holder.player_id,address:holder.address,reactor:destination.id,amount:Number(raw)};
   try{const preview=await services.previewInfusion(plan);if(!current())return;if(preview?.op!==op||preview?.player_id!==plan.holder||preview.amount_ualpha!==plan.amount||preview.validator!==destination.validator||(op==='migrate'&&(preview.facts?.from_reactor!==plan.reactor||preview.facts?.to_reactor!==plan.target))||(op!=='infuse'&&preview.address!==plan.address))throw Error('Infusion preview does not match the selected player and reactor.');plan.preview=preview;form.hidden=true;reviewHost.replaceChildren(node('h3','Review '+(op==='migrate'?'move':op==='defuse'?'defusion':'infusion')));
    const p=preview.facts||{},net=op==='defuse'?(Number.isFinite(p.capacity_lost_mw)?-p.capacity_lost_mw:null):p.net_mw;
    const entries=[['Source player',holder.name||holder.player_id],['Player ID',holder.player_id],[op==='infuse'?'Destination reactor':'Current reactor',destination.id],...(plan.target?[['Destination reactor',plan.target]]:[]),[verb,alpha(plan.amount)],['Net generation change',window.ConsolePower(net)],['Generation after',window.ConsolePower(p.capacity_after_mw)],['Diversity bonus change',window.ConsolePower(p.bonus_change_mw)]];
    if(op==='infuse')entries.push(['Balance after',alpha(p.balance_after_ualpha)],['Commission',Number.isFinite(p.commission)?(p.commission*100).toLocaleString()+'%':'Unavailable']);
    else {entries.push(['Current holding',alpha(p.staked_ualpha??holding.fuel_ualpha)]);if(op==='defuse')entries.push(['Already defusing',alpha(p.already_defusing_ualpha)]);if(Number.isFinite(p.cooldown_secs))entries.push([op==='defuse'?'Alpha return wait':'Migration cooldown',(p.cooldown_secs/86400).toLocaleString(undefined,{maximumFractionDigits:2})+' days']);}
    if(op==='migrate')for(const [label,value] of [['Current commission',p.from_commission],['Destination commission',p.to_commission]])entries.push([label,Number.isFinite(value)?(value*100).toLocaleString()+'%':'Unavailable']);
    facts(reviewHost,entries);
    if(op==='defuse')reviewHost.append(node('p','Generation changes when defusion starts. Alpha becomes available after the return wait.'));
    if(op==='migrate')reviewHost.append(node('p','Alpha moves to the destination reactor. This does not withdraw it to your balance.'));
    for(const warning of preview.warnings||[])reviewHost.append(node('p',warning,'energy-warning'));if(preview.ok!==true)reviewHost.append(node('p',preview.refusal||'Infusion unavailable.','energy-warning'));
    reviewHost.append(node('p','Conditions are checked again before submission. Generation can change with reactor conditions.','muted'));
    const actions=node('div',null,'actions'),back=button(op==='defuse'?'Edit amount':'Edit amount or reactor',()=>{reviewHost.replaceChildren();form.hidden=false;status.textContent='';}),submit=button(verb+' '+alpha(plan.amount),async()=>{
     if(submit.disabled)return;submit.disabled=true;back.disabled=true;status.textContent='Submitting '+verb.toLowerCase()+' request…';
     try{const result=await services.changeInfusion(plan);if(!current())return;if(result?.ok!==true)throw Error('Submission acknowledgement unavailable.');status.textContent=result.tx&&result.tx!=='(pending)'?verb+' request submitted · '+result.tx:verb+' request submitted; transaction confirmation pending.';}
     catch(error){if(current()){status.textContent=(error.beforeSubmission?'Not submitted. ':'Check Operations before trying again. ')+String(error.message||error);if(error.beforeSubmission)back.disabled=false;}}
     if(current()){const link=node('a','Review transaction attempts');link.href='#lab/operations';reviewHost.append(link);}
    },'primary');submit.disabled=preview.ok!==true;actions.append(back,submit);reviewHost.append(actions);status.textContent='';
   }catch(error){if(current())status.textContent=String(error.message||error);}finally{if(current())review.disabled=false;}
  };
 });
})();
