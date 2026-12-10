(function(){
 'use strict';
 const actions={withdraw:'Collect earnings',capacity_min:'Minimum capacity',capacity_max:'Maximum capacity',duration_min:'Minimum duration',duration_max:'Maximum duration',access:'Access policy',delete:'Close provider'};
 const amount=v=>/^\d+$/.test(String(v))?BigInt(v).toLocaleString():String(v??'Unavailable');
 const money=rows=>Array.isArray(rows)&&rows.length?rows.map(r=>amount(r.amount)+' '+r.denom).join(' · '):'No balance returned';
 window.ConsoleEnergyProviders=({services,node,button,inspect,facts,player,selectedProvider,station})=>inspect(station?'Provider agreements · '+station:'Manage providers',async(body,current)=>{
  const status=node('p','Reading providers…');status.setAttribute('role','status');body.append(status);let selected=selectedProvider,submitting=false;const refresh=button('Refresh providers',()=>{if(!submitting)window.ConsoleEnergyProviders({services,node,button,inspect,facts,player,selectedProvider:selected,station});});const toolbar=node('div',null,'actions');toolbar.append(refresh);body.append(toolbar);
  try{const data=await services.energyProviders();if(!current())return;if(data?.owner!==player||!Array.isArray(data.providers))throw Error('Provider account could not be verified.');
   status.textContent='Your providers and guild-owned providers. Review each action to check permissions and effects.';
   const providers=station?data.providers.filter(p=>p.substation_id===station):data.providers;
   if(selected&&!providers.some(p=>p.id===selected)){status.textContent='Provider '+selected+' was not returned for this account. Refresh providers to check again.';return;}
   if(!providers.length){body.append(node('p',station?'No owned or guild providers returned for this substation.':'No owned or guild providers returned.'));return;}
   const select=node('select');select.setAttribute('aria-label','Provider');providers.forEach(p=>{const o=node('option',p.id+(p.guild_owned?' · Guild':' · Yours'));o.value=p.id;select.append(o);});if(providers.some(p=>p.id===selected))select.value=selected;toolbar.append(select);const content=node('section');body.append(content);
   function draw(){selected=select.value;const provider=providers.find(p=>p.id===select.value);content.replaceChildren();facts(content,[['Owner',provider.owner],['Substation',provider.substation_id],['Earnings',money(provider.earnings)],['Collateral',money(provider.collateral)],['Capacity range',amount(provider.capacity_min)+ ' – '+amount(provider.capacity_max)+ ' mW'],['Duration range',amount(provider.duration_min)+ ' – '+amount(provider.duration_max)+ ' blocks'],['Access',({openMarket:'Open market',guildMarket:'Granted access',closedMarket:'Closed to new agreements'})[provider.access]||provider.access]]);
    const contracts=node('details',null,'provider-agreements'),records=provider.agreements;
    contracts.open=!!station;
    contracts.append(node('summary',Array.isArray(records)?'Agreements · '+records.length:'Agreements unavailable'));
    if(Array.isArray(records)&&records.length){
      const height=Number.isSafeInteger(data.height)&&data.height>0?data.height:null;
      const endBlock=a=>Number.isSafeInteger(a.end_block)&&a.end_block>0?a.end_block:Infinity;
      const ended=a=>height!==null&&endBlock(a)<height;
      const ordered=records.slice().sort((a,b)=>Number(ended(a))-Number(ended(b))||endBlock(a)-endBlock(b));
      const search=node('input');search.type='search';search.placeholder='Agreement or consumer ID';
      search.setAttribute('aria-label','Find provider agreements');
      if(records.length>1)contracts.append(search);
      const scroll=node('div',null,'table-scroll');scroll.tabIndex=0;scroll.setAttribute('role','region');
      scroll.setAttribute('aria-label','Provider agreements by end block');
      const table=node('table'),head=table.createTHead().insertRow(),rows=table.createTBody();
      for(const label of ['Agreement','Consumer','Capacity','End block']){
        const th=node('th',label);th.scope='col';head.append(th);
      }
      const empty=node('p','No matching agreements.');scroll.append(table);contracts.append(scroll,empty);
      function drawContracts(){
        const query=search.value.trim().toLowerCase();rows.replaceChildren();
        for(const a of ordered){
          if(query&&![a.id,a.owner].some(id=>String(id||'').toLowerCase().includes(query)))continue;
          const row=rows.insertRow(),agreement=row.insertCell(),consumer=row.insertCell();
          for(const [cell,id,valid] of [[agreement,a.id,/^11-\d{1,9}$/],[consumer,a.owner,/^1-\d{1,9}$/]]){
            if(valid.test(id)){
              const link=node('a',id);link.href='#lab/lookup/object/'+id;
              link.onclick=()=>body.closest('dialog')?.close();cell.append(link);
            }else cell.textContent=id||'Unavailable';
          }
          row.insertCell().textContent=a.capacity_mw==null?'Unavailable':amount(a.capacity_mw)+' mW';
          const expiry=row.insertCell();expiry.textContent=endBlock(a)===Infinity?'Unavailable':amount(a.end_block);
          if(height!==null&&endBlock(a)!==Infinity){
            const left=a.end_block-height;
            expiry.append(node('small',left<0?'Ended':left===0?'At observed block':amount(left)+(left===1?' block left':' blocks left')));
          }
        }
        empty.hidden=!!rows.rows.length;scroll.hidden=!rows.rows.length;
      }
      search.oninput=drawContracts;drawContracts();
    }else if(!Array.isArray(records)){
      contracts.append(node('p','Refresh providers to check these agreements again.'));
    }
    if(station)content.prepend(contracts);else content.append(contracts);
    const activity=node('section');let activityRequest=0;const trace=button('Recorded provider activity',async()=>{const token=++activityRequest;trace.disabled=true;activity.replaceChildren(node('p','Reading provider activity…'));try{const result=await services.objectActivity({kind:'provider',id:provider.id});if(!current()||!content.contains(activity)||token!==activityRequest)return;if(result?.error||!Array.isArray(result?.lines))throw Error(result?.error||'No activity response.');activity.replaceChildren(node('h3','Recorded activity'));window.ConsoleExecutionList({node,body:activity,lines:result.lines});}catch(error){if(current()&&content.contains(activity)&&token===activityRequest)activity.replaceChildren(node('p','Activity unavailable. '+String(error.message||error)));}finally{if(current()&&content.contains(activity)&&token===activityRequest)trace.disabled=false;}});const historyActions=node('div',null,'actions');historyActions.append(trace);content.append(historyActions,activity);
    if(provider.substation_closing)content.append(node('p','The provider’s substation is closing.'));
    const form=node('form',null,'rental-form'),action=node('select'),value=node('input'),policy=node('select'),field=node('label');action.setAttribute('aria-label','Provider action');Object.entries(actions).forEach(([key,title])=>{const o=node('option',title);o.value=key;action.append(o);});value.type='text';value.inputMode='numeric';value.setAttribute('aria-label','New contract limit');policy.setAttribute('aria-label','New access policy');[['open','Open market'],['guild','Granted access'],['closed','Closed to new agreements']].forEach(([key,title])=>{const o=node('option',title);o.value=key;policy.append(o);});const preview=node('section'),submit=button('Review action',()=>{});submit.type='submit';form.append(action,field,submit);content.append(form,preview);let serial=0,busy=false;
    const configure=()=>{++serial;preview.replaceChildren();field.replaceChildren();if(action.value==='access')field.append('New access policy',policy);else if(!['withdraw','delete'].includes(action.value)){value.value=provider[action.value];field.append(action.value.startsWith('capacity')?'Capacity (mW)':'Duration (blocks)',value);}};action.onchange=configure;value.oninput=()=>{++serial;preview.replaceChildren();};policy.onchange=()=>{++serial;preview.replaceChildren();};configure();
    form.onsubmit=async e=>{e.preventDefault();if(busy)return;const chosen=action.value,args=chosen==='access'?{policy:policy.value}:['withdraw','delete'].includes(chosen)?{}:{value:value.value.trim()};if(args.value!==undefined&&!/^[1-9]\d*$/.test(args.value)){status.textContent='Enter a positive whole-number limit.';return;}const token=++serial;submit.disabled=true;preview.replaceChildren();status.textContent='Checking action…';
     try{const plan={player,provider:provider.id,action:chosen,args},pv=await services.previewProvider(plan);if(!current()||!content.contains(form)||token!==serial||select.value!==provider.id)return;if(pv.provider_id!==provider.id||pv.action!==chosen||pv.signed_as?.player_id!==player)throw Error('Preview context changed.');status.textContent='';preview.append(node('h3',actions[chosen]),node('p',pv.summary));for(const text of [...(pv.problems||[]),...(pv.warnings||[])])preview.append(node('p',text));if(pv.ok!==true)return;
      const apply=button(actions[chosen],async()=>{if(busy)return;busy=true;submitting=true;refresh.disabled=true;form.querySelectorAll('button,input,select').forEach(n=>n.disabled=true);select.disabled=true;apply.disabled=true;status.textContent='Submitting provider action…';try{const result=await services.changeProvider({...plan,preview:pv},()=>current()&&content.contains(form)&&token===serial);if(current()){status.textContent='Provider action acknowledged. Refresh agreements and providers for current state.';if(result.tx)preview.append(node('p','Transaction '+result.tx));}}catch(error){if(current())status.textContent='Provider action could not be confirmed. '+String(error.message||error)+' Check activity before submitting again.';}finally{submitting=false;if(current())refresh.disabled=false;}},chosen==='delete'?'danger':'primary');preview.append(apply);
     }catch(error){if(current()&&token===serial)status.textContent='Preview unavailable. '+String(error.message||error);}finally{if(current()&&content.contains(form))submit.disabled=false;}
    };
   }
   select.onchange=draw;draw();
  }catch(error){if(current())status.textContent='Providers unavailable. '+String(error.message||error);}
 });
})();
