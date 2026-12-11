(function(){
 'use strict';
 // Exact decimal parsing before crossing the existing numeric native contract.
 function baseUnits(text,exponent){if(!Number.isInteger(exponent)||exponent<0||exponent>18)throw Error('Asset precision unavailable.');const match=/^(\d+)(?:\.(\d+))?$/.exec(text.trim());if(!match||((match[2]||'').length>exponent))throw Error('Enter a positive amount with at most '+exponent+' decimal places.');const amount=BigInt(match[1])*10n**BigInt(exponent)+BigInt((match[2]||'').padEnd(exponent,'0')||'0');if(amount<=0n||amount>BigInt(Number.MAX_SAFE_INTEGER))throw Error('Amount is outside the supported exact range.');return Number(amount);}
 function displayUnits(amount,exponent){
  if(!Number.isInteger(exponent)||exponent<0||exponent>18||!(typeof amount==='string'?/^\d+$/.test(amount):Number.isSafeInteger(amount)&&amount>=0))return null;
  const value=BigInt(amount),scale=10n**BigInt(exponent),fraction=(value%scale).toString().padStart(exponent,'0').replace(/0+$/,'');
  return (value/scale).toLocaleString('en-US')+(fraction?'.'+fraction:'');
 }
 window.ConsoleTransferUnits=baseUnits;window.ConsoleTransferDisplayUnits=displayUnits;
 window.ConsoleWalletBalances=({host,assets,node,button,services,inspect,facts,source,operator,current})=>{
   const table=node('table'),head=node('thead'),labels=node('tr'),body=node('tbody'),scroll=node('div',null,'table-scroll');
   scroll.tabIndex=0;scroll.setAttribute('role','region');scroll.setAttribute('aria-label','Wallet balances');
   for(const label of ['Asset','Location','Amount',...(operator?['Action']:[])]){
     const th=node('th',label);th.scope='col';labels.append(th);
   }
   head.append(labels);table.append(head,body);scroll.append(table);host.append(scroll);
   for(const asset of assets){
     const tr=node('tr'),label=asset.denom==='ualpha'?'Alpha':asset.display_name||asset.denom,name=node('th',label);
     name.scope='row';if(label!==asset.denom)name.append(node('small',asset.denom));
     const exponent=asset.denom==='ualpha'?6:asset.denom==='ore'?0:asset.exponent;
     const amount=displayUnits(asset.amount,exponent);
     tr.append(name,node('td',asset.retained?'Signing address':asset.denom==='ore'?'Planet':'Vault'),
       node('td',amount===null?'Exact balance unavailable':amount));
     if(operator){
       const action=node('td');tr.append(action);
       if(!asset.retained&&asset.denom!=='ore'&&asset.sendable!==false&&amount!==null&&BigInt(asset.amount)>0n){
         const send=button('Send',()=>{if(current())window.ConsoleTransfers({
           services,node,button,inspect,facts,operator,sourceId:source,assetDenom:asset.denom
         });},'text-button');
         send.setAttribute('aria-label','Send '+label+' from '+source);action.append(send);
       }
     }
     body.append(tr);
   }
 };
 window.ConsolePlayerTransferAction=({node,button,services,inspect,facts,network,player,current,label='Send to this player'})=>{
  const controls=document.createDocumentFragment(),status=node('span');status.setAttribute('role','status');
  const send=button(label,async()=>{
    if(send.disabled||!current())return;
    send.disabled=true;status.textContent='Reading account…';
    try{
      const [account,state]=await Promise.all([services.accountContext(),network?services.commsStatus(network.guild_id):null]);
      if(!current())return;
      if(!/^1-\d{1,9}$/.test(account?.player_id||''))throw Error('Account unavailable.');
      if(network){
        const session=state?.networks?.find(n=>n.guild_id===network.guild_id);
        if(!network.user_id||!session?.logged_in||session.user_id!==network.user_id||(session.as_player||null)!==(network.as_player||null))throw Error('Comms account changed. Reopen the conversation.');
      }
      status.textContent='';
      window.ConsoleTransfers({services,node,button,inspect,facts,operator:account.player_id,recipientId:player,
        sourceId:network?(network.as_player||account.player_id):undefined});
    }catch(error){if(current())status.textContent='Transfers unavailable. '+String(error.message||error);}
    finally{send.disabled=false;}
  });
  send.classList.add('player-transfer');controls.append(send,status);return controls;
 };
 window.ConsoleTransfers=({services,node,button,inspect,facts,operator,sourceId,recipientId,assetDenom})=>inspect('Send Alpha or tokens',async(body,current)=>{
  const status=node('p','Reading available sources…');status.setAttribute('role','status');body.append(status);const key='structs.console.transfer.'+operator;let busy=false,serial=0,assets=[];
  try{if(recipientId!==undefined&&!/^1-\d{1,9}$/.test(recipientId))throw Error('Requested recipient must be an exact player ID.');if(!operator)throw Error('Account unavailable. Reopen Energy.');const pending=localStorage.getItem(key);if(pending){status.textContent='A previous transfer needs checking before another is submitted.';const record=JSON.parse(pending);facts(body,[['From',record.args?.guild||record.args?.from],['Asset',record.asset?.label||record.args?.denom],['Denomination',record.args?.denom],['Requested',record.at]]);const list=node('ul');for(const [i,recipient] of (record.args?.to||[]).entries()){const amount=record.asset?displayUnits(recipient.amount,record.asset.exponent):null,step=record.result?.steps?.[record.act==='guild_send'?i:0];list.append(node('li',recipient.player+' · '+(amount===null?recipient.amount+' base units':amount+' '+record.asset.label)+(step?' · '+(step.done?'Signed; check confirmation':'No signing acknowledgement'):'')));}body.append(list);if(record.result?.refusal?.words)body.append(node('p',record.result.refusal.words));const details=node('details');details.append(node('summary','Original request'),node('pre',pending));body.append(details);const activity=node('a','Open transaction activity');activity.href='#lab/operations';activity.onclick=()=>body.closest('dialog')?.close();const actions=node('div',null,'actions');actions.append(activity,button('I checked the transfer result',()=>{localStorage.removeItem(key);window.ConsoleTransfers({services,node,button,inspect,facts,operator,sourceId,recipientId,assetDenom});}));body.append(actions);return;}
   const [account,stores]=await Promise.all([services.armada(true),services.transferStores()]);if(!current())return;if(account.primary?.player_id!==operator)throw Error('Account changed. Reopen Energy.');if(!Array.isArray(stores?.guilds))throw Error('Treasury sources unavailable.');
   const sources=[account.primary,...account.rows||[]].filter(r=>r?.player_id).map(r=>({id:r.player_id,label:(r.name||r.player_id)+' · '+r.player_id}));for(const g of stores.guilds)sources.push({id:g.guild_id,label:(g.name||g.guild_id)+' treasury',guild:g,disabled:!g.signs_as||(!Array.isArray(g.assets)&&g.vault_ualpha==null)});
   const form=node('form',null,'rental-form transfer-form'),fields=node('fieldset'),review=node('section'),from=node('select'),asset=node('select'),recipients=node('div'),balance=node('p',null,'transfer-balance'),retained=node('section');balance.setAttribute('role','status');from.setAttribute('aria-label','Transfer source');asset.setAttribute('aria-label','Asset');
   const field=(label,input)=>{const wrap=node('label',label);wrap.append(input);fields.append(wrap);};field('From',from);field('Asset',asset);fields.append(balance);
   for(const source of sources){const option=node('option',source.label+(source.disabled?' · unavailable':''));option.value=source.id;option.disabled=!!source.disabled;from.append(option);}if(sourceId){if(!sources.some(s=>s.id===sourceId&&!s.disabled))throw Error('Requested transfer source unavailable. Reopen Transfers for that account.');from.value=sourceId;}fields.append(recipients);
   function invalidate(){serial++;review.replaceChildren();}
   function showBalance(){const coin=assets.find(a=>a.denom===asset.value),amount=coin&&displayUnits(coin.amount,coin.exponent);balance.textContent=coin?(amount===null?'Balance unavailable':amount+' '+(coin.display_name||coin.denom)+' available')+' · '+coin.denom:'';}

   function add(initial=''){const row=node('div',null,'transfer-recipient'),to=node('input'),amount=node('input'),remove=button('Remove recipient',()=>{row.remove();invalidate();});to.placeholder=from.value.startsWith('0-')?'Player or guild ID':'Player or guild ID, or address';to.setAttribute('aria-label','Recipient');to.required=true;to.value=typeof initial==='string'?initial:'';amount.placeholder='Amount';amount.setAttribute('aria-label','Amount');amount.inputMode='decimal';amount.required=true;const toLabel=node('label','Recipient'),amountLabel=node('label','Amount');toLabel.append(to);amountLabel.append(amount);row.append(toLabel,amountLabel,remove);recipients.append(row);invalidate();}add(recipientId||'');fields.append(button('Add recipient',()=>add()));const next=button('Review transfer',()=>{});next.type='submit';fields.append(next);form.append(fields);body.append(form,retained,review);
   form.oninput=invalidate;
   async function loadAssets(preferred){
     const turn=++serial,source=sources.find(r=>r.id===from.value);
     asset.replaceChildren();assets=[];balance.textContent='';retained.replaceChildren();next.disabled=true;
     fields.disabled=true;review.replaceChildren();status.textContent='Reading assets…';
     try{
       if(!source||source.disabled)throw Error('Source unavailable.');
       let rows;
       if(source.guild){
         rows=Array.isArray(source.guild.assets)?source.guild.assets:[{denom:'ualpha',display_name:'Alpha',exponent:6,amount:source.guild.vault_ualpha}];
       }else{
         const inventory=await services.transferInventory(source.id);
         if(inventory?.player?.player_id!==source.id)throw Error('Wallet did not match the selected player. Reopen Transfers.');
         if(!Array.isArray(inventory.assets))throw Error('Inventory unavailable.');
         rows=inventory.assets;
       }
       if(!current()||turn!==serial)return;
       if(!source.guild&&rows.some(a=>a.retained)){
         retained.append(node('h3','Retained coins'),node('p','Move coins at the signing address into the vault to make them available there.'),
           button('Review move to vault',()=>window.ConsoleRetained({services,node,button,inspect,facts,operator,player:source.id})));
       }
       assets=rows.filter(a=>a.sendable!==false&&a.denom!=='ore'&&!a.retained)
         .map(a=>({...a,exponent:a.denom==='ualpha'?6:a.exponent})).filter(a=>Number.isInteger(a.exponent));
       for(const a of assets){
         const o=node('option',a.denom==='ualpha'?'Alpha':(a.display_name?a.display_name+' · '+a.denom:a.denom+' (base units)'));
         o.value=a.denom;asset.append(o);
       }
       if(preferred!==undefined)asset.value=preferred;
       showBalance();next.disabled=!asset.value;
       status.textContent=preferred!==undefined&&!asset.value?'Selected asset '+preferred+' is unavailable in this wallet.'
         :assets.length?'':'No transferable assets returned.';
     }catch(error){if(current()&&turn===serial)status.textContent=String(error.message||error);}
     finally{if(current()&&turn===serial)fields.disabled=false;}
   }
   from.onchange=()=>{
     for(const input of recipients.querySelectorAll('[aria-label=Recipient]'))input.placeholder=from.value.startsWith('0-')?'Player or guild ID':'Player or guild ID, or address';
     loadAssets();
   };
   asset.onchange=()=>{invalidate();showBalance();next.disabled=!asset.value;if(asset.value)status.textContent='';};
   form.onsubmit=async event=>{event.preventDefault();if(busy||!form.reportValidity())return;const turn=++serial;review.replaceChildren();try{const source=sources.find(r=>r.id===from.value),coin=assets.find(a=>a.denom===asset.value);if(!source||!coin)throw Error('Select a source and asset.');const to=[...recipients.children].map(row=>{const inputs=row.querySelectorAll('input');return {player:inputs[0].value.trim(),amount:baseUnits(inputs[1].value,coin.exponent)};});if(!to.length)throw Error('Add a recipient.');if(to.some(r=>!r.player))throw Error('Enter each recipient.');if(new Set(to.map(r=>r.player)).size!==to.length)throw Error('Combine amounts for duplicate recipients.');const total=to.reduce((n,r)=>n+BigInt(r.amount),0n);if(total>BigInt(Number.MAX_SAFE_INTEGER))throw Error('Total exceeds the supported exact range.');const args={...(source.guild?{guild:source.id}:{from:source.id}),denom:coin.denom,to},act=source.guild?'guild_send':'send';busy=true;fields.disabled=true;status.textContent='Reading native transfer preview…';const preview=await services.previewTransfer(act,args);if(!current()||turn!==serial)return;status.textContent='';review.append(node('h3',preview.plan?.label||'Review transfer'));facts(review,[['From',source.label],['Asset',coin.denom==='ualpha'?'Alpha · ualpha':coin.display_name&&coin.display_name!==coin.denom?coin.display_name+' · '+coin.denom:coin.denom],['Signs as',preview.signs_as?.words||preview.signs_as?.id],['Signing',preview.signs_words]]);for(const r of to)review.append(node('p',r.player+' · '+displayUnits(r.amount,coin.exponent)+' '+(coin.denom==='ualpha'?'Alpha':coin.display_name||coin.denom)));for(const effect of preview.effect||[])review.append(node('p',Object.values(effect).join(' · ')));if(preview.refusal||preview.none_held||!preview.signs_as?.id){review.append(node('p',preview.refusal?.words||'No held identity can sign this transfer.'));return;}review.append(node('p','Transfers cannot be undone. '+(source.guild&&to.length>1?'Each treasury recipient is a separate transaction. Some may be signed before a later transfer stops.':to.length>1?'Multiple recipients are sent in one transaction.':'Check the recipient and amount before signing.')));
    const apply=button('Sign transfer',async()=>{if(busy||!current()||turn!==serial)return;busy=true;fields.disabled=true;apply.disabled=true;status.textContent='Submitting transfer…';try{if(localStorage.getItem(key))throw Error('Another transfer needs checking.');const receipt={act,args,asset:{label:coin.display_name||coin.denom,exponent:coin.exponent},at:new Date().toISOString()};localStorage.setItem(key,JSON.stringify(receipt));const result=await services.sendTransfer({act,args,preview,operator},current);if(result?.ok!==true){localStorage.setItem(key,JSON.stringify({...receipt,result}));if(current()&&Array.isArray(result?.steps)){const list=node('ul');result.steps.forEach((step,i)=>list.append(node('li',(source.guild?to[i]?.player||'Transfer '+(i+1):'Transfer')+' · '+(step.done?'Signed; check confirmation':'No signing acknowledgement'))));review.append(list);}}if(result?.ok!==true)throw Error(result?.refusal?.words||'Transfer not confirmed.');localStorage.removeItem(key);if(current()){status.textContent=result.result?.words||'Transfer acknowledged. Check transaction activity for confirmation.';review.replaceChildren(node('p',status.textContent));}}catch(error){if(error.beforeSubmission)localStorage.removeItem(key);if(current())status.textContent=String(error.message||error)+' Reopen Transfers and check activity before another attempt.';}},'primary');review.append(apply);
   }catch(error){if(current()&&turn===serial)status.textContent=String(error.message||error);}finally{busy=false;if(current())fields.disabled=false;}};
   await loadAssets(assetDenom);
  }catch(error){if(current())status.textContent=String(error.message||error);}
 });
})();
