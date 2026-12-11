(function(){
 'use strict';
 window.ConsoleDistribution=({services,node,button,inspect,player,destination,requestReply})=>inspect('Distribute power',(body,current)=>{
  const status=node('p','Reading destinations…');status.setAttribute('role','status');body.append(status);
  const power=window.ConsolePower,key='structs.console.distribution.'+player;
  function exactPower(mw){
    return mw<=BigInt(Number.MAX_SAFE_INTEGER)?power(Number(mw)):mw.toLocaleString()+' mW';
  }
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
  function stationReadback(host,id,projection,onRead){
    const reading=node('p');reading.setAttribute('role','status');
    const check=button('Check station supply',async()=>{
      if(check.disabled||!current())return;
      check.disabled=true;reading.textContent='Reading station '+id+'…';
      try{
        const response=await services.objectRecords([id]);
        if(!current())return;
        const record=window.ConsoleStationReading(response,id);
        reading.textContent='Station '+id+' · Supply '+record.value('capacity',true)+' · Share per connection '+record.value('connectionCapacity',true)+' · Connections '+record.value('connectionCount',false)+(record.height?' · Block '+record.height:'')+'.';
        onRead?.(record);
        if(projection&&record.share!==null){
          if(Number.isSafeInteger(projection.height)&&Number.isSafeInteger(record.height)&&record.height<=projection.height){
            reading.textContent+=' A newer station block has not been observed yet.';
          }else{
            reading.textContent+=record.share===projection.share?' Matches the reviewed share.':' The reviewed estimate was '+exactPower(projection.share)+'.';
          }
        }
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
     body.append(button('I checked the allocation — continue',()=>{localStorage.removeItem(key);window.ConsoleDistribution({services,node,button,inspect,player,destination,requestReply});}));return;}
   status.textContent='';const setup=node('section');body.append(setup);setup.append(node('p','Contribute your generated power to a connected station.'));
   const source=node('dl',null,'object-facts');[['Source account',player],['Own generation',power(energy.own_mw)],['Already allocated out',power(energy.load_mw)],['Current headroom',power(energy.headroom_mw)]].forEach(([label,value])=>source.append(node('dt',label),node('dd',value)));setup.append(source);
   if(!Array.isArray(energy.destinations)||!energy.destinations.length){status.textContent='No distribution destinations were returned. Refresh Energy to retry.';return;}
   const form=node('form',null,'rental-form'),destLabel=node('label','Destination'),select=node('select'),amountLabel=node('label','Additional power (mW unless specified)'),amount=node('input'),summary=node('p'),actions=node('div',null,'actions');amount.type='text';amount.placeholder='e.g. 1.5 kW';amount.maxLength=80;amount.required=true;
   energy.destinations.forEach(dest=>{const option=node('option',({guild:'Guild station',mine:'Your connected station',crew:'Armada station'})[dest.key]||'Station');option.value=dest.id;option.textContent+=' · '+dest.id;select.append(option);});
   if(destination){
     if(!energy.destinations.some(dest=>dest.id===destination)){status.textContent='Station '+destination+' is no longer a distribution destination.';return;}
     select.value=destination;
   }
   destLabel.append(select);amountLabel.append(amount);const review=button('Review addition',()=>{});review.type='submit';const stop=button('Stop contribution',()=>reviewChange(true));stop.type='button';actions.append(review,stop);const sizing=node('div');form.append(destLabel,summary,amountLabel,sizing,actions);body.append(form);
   const selected=()=>energy.destinations.find(d=>d.id===select.value);
   function describe(){const dest=selected();summary.textContent='Connections: '+(dest.connections??'Unavailable')+' · Recorded contribution: '+(dest.sharing?power(dest.sharing.power_mw):'Not returned')+'.';stop.hidden=!dest.sharing?.allocation_id;
     window.ConsoleContributionSize({host:sizing,services,node,button,station:dest.id,player,amount,format:exactPower,current});
   }
   select.onchange=describe;describe();form.onsubmit=e=>{e.preventDefault();reviewChange(false);};
   function reviewChange(stopping){const dest=selected(),additional=window.StructsUnits.parsePowerExact(amount.value);if(!stopping&&(!Number.isSafeInteger(additional)||additional<=0)){status.textContent='Enter positive power in whole milliwatts, for example 250 mW or 1.5 kW.';return;}
    const plan={player,destination:dest.id,additional:stopping?0:additional,sharing:dest.sharing||null};form.hidden=true;setup.hidden=true;status.textContent='';
    const reviewBody=node('section',null,'contribution-review'),facts=node('dl',null,'object-facts');
    const heading=node('h3',stopping?'Stop contributing to '+dest.id+'?':'Add '+power(additional)+' to '+dest.id+'?');
    heading.tabIndex=-1;reviewBody.append(heading);
    const total=stopping?'0 mW':Number.isSafeInteger(dest.sharing?.power_mw)?exactPower(BigInt(dest.sharing.power_mw)+BigInt(additional)):'Confirmed after submission';
    if(stopping)reviewBody.append(node('p','Remove allocation '+dest.sharing.allocation_id));
    for(const [label,value] of [['Recorded contribution',dest.sharing?power(dest.sharing.power_mw):'Not returned'],['Contribution after change',total]]){
      facts.append(node('dt',label),node('dd',value));
    }
    const change=stopping?(Number.isSafeInteger(dest.sharing?.power_mw)?-dest.sharing.power_mw:null):additional;
    const ownBalance=node('dd'),sameStation=energy.substation?.id===dest.id;
    const base=Number.isSafeInteger(energy.headroom_mw)&&change!==null?BigInt(energy.headroom_mw)-BigInt(change):null;
    function balance(mw){
      ownBalance.classList.toggle('power-shortfall',mw<0n);
      ownBalance.textContent=mw<0n?exactPower(-mw)+' shortfall':mw===0n?'No spare power':exactPower(mw)+' headroom';
    }
    if(base!==null){
      facts.append(node('dt','Your projected balance'),ownBalance);
      if(sameStation)ownBalance.textContent='Waiting for station share…';
      else balance(base);
    }
    const impact=node('section',null,'station-contribution-estimate'),observed=node('p','Reading station supply…');
    observed.setAttribute('role','status');impact.append(node('h4','Station impact'),observed);
    const columns=node('div',null,'contribution-review-columns'),own=node('section'),playersHost=node('div');
    own.append(node('h4','Your contribution'),facts);columns.append(own,impact);reviewBody.append(columns,playersHost);
    let projection=null;
    async function estimate(){
      try{
        if(change===null)throw Error('The allocation size was unavailable.');
        const quote=await services.contributionEstimate(dest.id,change);
        if(!current()||!impact.isConnected)return;
        const fields=['current_mw','projected_mw','cap_mw','connections'];
        if(quote?.station!==dest.id||!fields.every(k=>typeof quote[k]==='string'&&/^\d+$/.test(quote[k])))throw Error('The station reading was incomplete.');
        const [before,after,cap,connections]=fields.map(k=>BigInt(quote[k]));
        if(!connections){observed.textContent='No players connected at this reading.';if(sameStation)ownBalance.textContent='Unavailable';return;}
        projection={share:after,height:quote.height};
        const data=node('dl',null,'replication-readings');
        for(const [label,value] of [['Recorded share',exactPower(before)],['Projected share',exactPower(after)],['Per-player cap',cap?exactPower(cap):'Unlimited']]){
          const item=node('div');item.append(node('dt',label),node('dd',value));data.append(item);
        }
        impact.insertBefore(data,observed);
        const difference=after-before;
        const summary=difference===0n?'No change per connection':exactPower(difference<0n?-difference:difference)+(difference<0n?' less':' more')+' per connection';
        observed.textContent=summary+' · '+connections.toLocaleString()+(connections===1n?' connection':' connections')+(quote.height?' · Block '+quote.height:'')+'.';
        if(cap&&after===cap){
          const warning=node('p',before===cap?'Players are already receiving the maximum share.':'The projected share reaches the per-player cap.','energy-warning');
          const link=node('a','Review station cap');link.href='#energy/substations/'+dest.id;
          link.onclick=()=>body.closest('dialog')?.close();
          warning.append(document.createTextNode(' '),link);impact.append(warning);
        }
        impact.append(node('p','Includes station operating loss and existing load. Assumes connections, load and cap stay fixed.','muted'));
        window.ConsoleContributionPlayers({host:playersHost,services,node,button,station:dest.id,player,before,after,format:exactPower,current});
        if(sameStation&&base!==null){
          const incoming=energy.shared_mw+energy.rented_mw;
          if(Number.isFinite(energy.shared_mw)&&Number.isFinite(energy.rented_mw)&&Number.isSafeInteger(incoming)){
            balance(base+after-BigInt(incoming));
          }else ownBalance.textContent='Unavailable';
        }
      }catch(error){
        if(!current()||!impact.isConnected)return;
        observed.textContent='Projected share unavailable. '+String(error.message||error);
        if(sameStation)ownBalance.textContent='Unavailable';
      }
    }
    const controls=node('div',null,'actions'),back=button('Edit',()=>{reviewBody.remove();form.hidden=false;setup.hidden=false;(stopping?stop:amount).focus();}),apply=button(stopping?'Stop contribution':'Add power',async()=>{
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
     reviewBody.append(links);
     let observedShare='';
     stationReadback(reviewBody,dest.id,projection,record=>{
       observedShare=record.share!==null&&record.height?' At block '+record.height+', the station recorded '+exactPower(record.share)+' per connection.':'';
     });
     if(requestReply&&destination===dest.id){
       const reply=button('Draft reply to power request',()=>{
         let text;
         if(stopping){
           text=result.stopped?player+' stopped allocation '+result.stopped+' to station '+dest.id+'.':
             'Station '+dest.id+' had no active contribution from '+player+'.';
         }else{
           text=player+' added '+exactPower(BigInt(additional))+' to station '+dest.id+'.';
           if(/^6-\d{1,9}$/.test(result.allocation_id)){
             text+=' Allocation '+result.allocation_id+(Number.isSafeInteger(result.power_mw)?' now supplies '+exactPower(BigInt(result.power_mw)):'')+'.';
           }
         }
         text+=observedShare;
         try{
           const editor=requestReply(text),dialog=body.closest('dialog');
           const focus=()=>{if(editor?.isConnected&&!editor.disabled)editor.focus();};
           if(dialog?.open){dialog.addEventListener('close',focus,{once:true});dialog.close();}
           else focus();
         }catch(error){
           replyStatus.textContent=String(error.message||error);
           copy.hidden=false;copy.value=text;copy.focus();copy.select();
         }
       });
       const replyStatus=node('p'),copy=node('textarea');
       replyStatus.setAttribute('role','status');copy.readOnly=true;copy.hidden=true;
       copy.setAttribute('aria-label','Power update to copy');
       reviewBody.append(reply,replyStatus,copy);
     }
     title.focus();
    },'primary');controls.append(back,apply);reviewBody.append(controls);body.append(reviewBody);heading.focus();estimate();
   }
  }catch(error){if(current())status.textContent=error.message||String(error);}}
  load();
 });
})();
