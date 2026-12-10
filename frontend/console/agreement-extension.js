(function(){
  'use strict';
  const whole=value=>typeof value==='string'&&/^\d+$/.test(value);
  const format=value=>BigInt(value).toLocaleString();
  window.ConsoleAgreementExtension=({agreement,player,services,node,button,inspect,onRecorded})=>{
    inspect('Extend agreement '+agreement,(body,current)=>{
      const status=node('p','Reading agreement…'),content=node('section');
      status.setAttribute('role','status');body.append(status,content);
      const storageKey='structs.console.extension.'+player+'.'+agreement;
      const record=node('a','Inspect agreement '+agreement);
      record.href='#lab/lookup/object/'+agreement;
      record.onclick=()=>body.closest('dialog')?.close();
      async function terms(){
        const q=await services.agreementTerms(agreement);
        if(q?.agreement===agreement&&q.owner!==player)throw Error('Agreement owner '+q.owner+' differs from the selected player '+player+'.');
        if(q?.agreement!==agreement||!/^10-\d{1,9}$/.test(q.provider)||
           ![q.capacity,q.end_block,q.rate].every(whole)||!q.denom)throw Error('Agreement owner or terms changed.');
        return q;
      }
      function receipt(end,tx){
        content.replaceChildren();
        if(tx)content.append(node('p','Transaction '+tx));
        const again=button('I checked the transaction · Review again',()=>{
          if(localStorage.getItem(storageKey)===end)localStorage.removeItem(storageKey);
          load();
        });
        again.hidden=true;
        const check=button('Check recorded end block',async()=>{
          check.disabled=true;
          try{
            const q=await terms();if(!current())return;
            status.textContent='Recorded end block '+format(q.end_block)+' · Reviewed end block '+format(end)+'.';
            if(BigInt(q.end_block)>=BigInt(end)){
              if(localStorage.getItem(storageKey)===end)localStorage.removeItem(storageKey);
              check.remove();again.remove();content.append(button('Review another extension',load));onRecorded?.();
            }else again.hidden=false;
          }catch(e){if(current())status.textContent='Agreement read unavailable. '+String(e.message||e);}
          finally{check.disabled=false;}
        });
        content.append(check,again,record);
      }
      async function load(){
        content.replaceChildren();status.textContent='Reading agreement…';
        try{
          const q=await terms();if(!current())return;
          const pending=localStorage.getItem(storageKey);
          if(whole(pending)){
            status.textContent='Extension awaiting verification.';receipt(pending);return;
          }
          status.textContent='';
          const capacity=BigInt(q.capacity)<=BigInt(Number.MAX_SAFE_INTEGER)?window.ConsolePower(q.capacity):format(q.capacity)+' mW';
          const summary=node('p','Provider '+q.provider+' · '+capacity+' · Ends at block '+format(q.end_block));
          const form=node('form',null,'rental-form'),label=node('label','Additional blocks'),input=node('input');
          input.type='text';input.inputMode='numeric';input.maxLength=20;input.required=true;
          const review=button('Review extension',()=>{});review.type='submit';
          label.append(input);form.append(label,review);content.append(summary,form);input.focus();
          form.onsubmit=event=>{
            event.preventDefault();
            const value=input.value.trim();
            if(!whole(value)||BigInt(value)===0n||BigInt(q.end_block)+BigInt(value)>18446744073709551615n){
              status.textContent='Enter a positive whole number of blocks within the block range.';input.focus();return;
            }
            status.textContent='';const blocks=BigInt(value),end=String(BigInt(q.end_block)+blocks);
            form.hidden=true;
            summary.hidden=true;
            const panel=node('section',null,'extension-review'),facts=node('dl',null,'extension-terms');
            const payment=BigInt(q.capacity)*BigInt(q.rate)*blocks;
            const display=q.denom==='ualpha'&&window.ConsoleTransferDisplayUnits?.(String(payment),6);
            const expiry=node('div'),cost=node('div'),collateral=node('dd');
            expiry.append(node('dt','New end block'),node('dd',format(end)),node('dd','From '+format(q.end_block),'muted'));
            cost.append(node('dt','Additional collateral'));
            if(display){
              const icon=node('img');icon.src='../img/sui/icon/icon-alpha-matter.png';icon.alt='';
              collateral.append(icon,document.createTextNode(display+' Alpha'));
            }else collateral.textContent=payment.toLocaleString()+' '+q.denom;
            cost.append(collateral);
            if(display)cost.append(node('dd',payment.toLocaleString()+' '+q.denom,'muted'));
            facts.append(expiry,cost);
            panel.append(node('p',capacity+' from '+q.provider+' · Paying player '+player));
            const edit=button('Edit duration',()=>{panel.remove();summary.hidden=false;form.hidden=false;input.focus();});
            const send=button('Extend by '+format(value)+(blocks===1n?' block':' blocks'),async()=>{
              if(send.disabled||!current())return;
              send.disabled=edit.disabled=true;
              try{
                const previous=localStorage.getItem(storageKey);
                if(whole(previous)){status.textContent='Check the previous extension.';receipt(previous);return;}
                localStorage.setItem(storageKey,end);
                const result=await services.extendAgreement(q,end,current);
                if(!current())return;
                status.textContent=result?.state==='submitted'?'Extension submitted.':'Submission unconfirmed. '+(result?.reason||'');
                receipt(end,result?.tx);
              }catch(e){
                if(e.beforeSigning||e.refused){
                  if(localStorage.getItem(storageKey)===end)localStorage.removeItem(storageKey);
                  if(current()){status.textContent=String(e.message||e);content.replaceChildren(button('Read current terms',load),record);}
                }else if(current()){status.textContent='Submission unconfirmed. '+String(e.message||e);receipt(end);}
              }
            },'primary');
            const actions=node('div',null,'actions');actions.append(send,edit);
            panel.append(facts,actions);content.append(panel);send.focus();
          };
        }catch(e){if(current()){status.textContent='Agreement unavailable. '+String(e.message||e);content.replaceChildren(button('Retry agreement',load),record);}}
      }
      load();
    });
  };
})();
