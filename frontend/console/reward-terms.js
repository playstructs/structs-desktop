(function(){
  'use strict';
  const fields=[['rate_per_difficulty','Rate per difficulty'],['per_helper_cap','Cap per helper per epoch'],['epoch_cap','Cap per epoch'],['min_payout','Minimum payout'],['epoch_secs','Epoch length (seconds)']];
  window.ConsoleRewardTerms=({services,node,button,inspect,facts,operator,guild,crew,onSaved})=>inspect('Edit reward terms',async(body,current)=>{
    body.append(node('p','Reading current reward terms…'));
    try{
      const source=await services.clusterCrews();if(!current())return;
      const fresh=source?.crews?.find(item=>item.room_id===crew.room_id);
      if(source?.player_id!==operator||!fresh?.pay)throw Error('Contribution or acting player changed.');
      crew=fresh;guild=source.guild_id;body.replaceChildren();
    }catch(error){if(current())body.replaceChildren(node('p',String(error.message||error)));return;}
    const before={...crew.pay},inputs=new Map(),form=node('form',null,'deck-editor');
    const token=node('select'),units=node('p'),automatic=node('input'),status=node('p'),review=node('section');
    status.setAttribute('role','status');automatic.type='checkbox';automatic.checked=before.enabled;
    const label=(text,input)=>{const wrap=node('label',text);wrap.append(input);return wrap;};
    const options=new Set(),addToken=(id,title)=>{if(!id||options.has(id))return;options.add(id);const o=node('option',title||id);o.value=id;token.append(o);};
    addToken('ualpha','Alpha');addToken(before.denom);if(guild)addToken('uguild.'+guild);
    const unit=id=>id==='ualpha'?'µAlpha':id;
    token.value=before.denom;token.onchange=()=>{units.textContent='Amounts in '+unit(token.value)+'. Zero caps are unlimited.';};token.onchange();
    form.append(label('Payout token',token),units);
    for(const [key,title] of fields){
      const input=node('input');input.type='number';input.required=true;input.min=key==='epoch_secs'?'1':'0';input.step=key==='epoch_secs'?'1':'any';
      input.value=before[key];inputs.set(key,input);form.append(label(title,input));
    }
    form.append(label('Send payments automatically',automatic));const submit=button('Review terms',()=>{});submit.type='submit';form.append(submit);
    body.append(node('p',(crew.name||crew.room_id)+' · '+operator),form,review,status);
    form.onsubmit=e=>{
      e.preventDefault();if(!form.reportValidity())return;
      const after={...before,denom:token.value,enabled:automatic.checked};
      for(const [key,input] of inputs)after[key]=input.valueAsNumber;
      const changes=[];
      if(before.denom!==after.denom)changes.push(['Payout token',unit(before.denom)+' → '+unit(after.denom)]);
      for(const [key,title] of fields){
        const amount=key!=='epoch_secs';
        if(before[key]!==after[key]||(amount&&before.denom!==after.denom)){
          const format=pay=>pay[key]===0&&['per_helper_cap','epoch_cap'].includes(key)?'Unlimited':pay[key]+' '+(amount?unit(pay.denom):'s');
          changes.push([title,format(before)+' → '+format(after)]);
        }
      }
      if(before.enabled!==after.enabled)changes.push(['Automatic payments',after.enabled?'Off → On':'On → Off']);
      if(!changes.length){status.textContent='No changes to review.';return;}
      status.textContent='';form.hidden=true;review.replaceChildren();facts(review,[['Contribution',crew.room_id],...changes]);
      if(crew.scope==='anyone')review.append(node('p','Saving publishes these terms to helpers on the work bus.'));
      if(after.enabled)review.append(node('p','Eligible work can trigger automatic payments under these terms.'));
      const back=button('Back',()=>{form.hidden=false;review.replaceChildren();}),save=button('Save reward terms',async()=>{
        if(save.disabled)return;save.disabled=back.disabled=true;
        try{const result=await services.saveRewardTerms({operator,room:crew.room_id,before,after});if(!current())return;
          if(result?.room!==crew.room_id||Object.keys(after).some(k=>result.pay?.[k]!==after[k]))throw Error('Saved terms differ from the review.');
          status.textContent='Reward terms saved.';onSaved(result.pay);
        }catch(error){if(current())status.textContent=String(error.message||error)+' Reopen reward terms to read the current values.';}
      });review.append(back,save);
    };
    try{const inv=await services.transferInventory(operator);if(current())for(const asset of inv?.assets||[])if(/^uguild\.0-\d+$/.test(asset.denom))addToken(asset.denom,asset.display_name||asset.denom);}catch{/* The configured denomination and guild token remain available. */}
  });
})();
