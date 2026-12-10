/* Exact chain readings for Energy objects absent from chat summaries. */
(function(){
 'use strict';
 const names={id:'ID',owner:'Owner',providerId:'Provider',allocationId:'Allocation',substationId:'Substation',sourceObjectId:'Source',destinationId:'Destination',controller:'Controller',capacity:'Capacity (mW)',power:'Power (mW)',startBlock:'Start block',endBlock:'End block'};
 window.ConsoleEnergyRecord=({host,services,node,button,id,kind,current,facts:renderFacts,inspect})=>{
  let serial=0;async function load(){const token=++serial;host.replaceChildren(node('h2',kind[0].toUpperCase()+kind.slice(1)+' '+id),node('p','Reading chain record…'));
   try{const data=await services.objectRecords([id]);if(!current()||token!==serial)return;const entry=data?.records?.find(r=>r.id===id);if(!entry||entry.error)throw Error(entry?.error||'No record returned.');const entity=entry.record?.[kind[0].toUpperCase()+kind.slice(1)]||entry.record?.[kind];if(!entity||typeof entity!=='object'||Array.isArray(entity)||entity.id!==id)throw Error('Chain record does not match the requested object.');
    host.replaceChildren(node('h2',kind[0].toUpperCase()+kind.slice(1)+' '+id),node('p',entry.height?'Read at block '+entry.height:'Block height unavailable','muted'));const facts=node('dl',null,'object-facts');Object.entries(entity).filter(([,v])=>v===null||typeof v!=='object').forEach(([key,value])=>{const label=names[key]||key.replace(/([a-z])([A-Z])/g,'$1 $2').replace(/^./,s=>s.toUpperCase()),dd=node('dd');if(typeof value==='string'&&/^(?:0|1|2|3|4|5|6|9|10|11)-\d+$/.test(value)&&value!==id){const link=node('a',value);link.href='#lab/lookup/object/'+encodeURIComponent(value);dd.append(link);}else dd.textContent=value==null?'Not recorded':String(value);facts.append(node('dt',label),dd);});host.append(facts);
    const actions=node('div',null,'actions'),activity=node('section');actions.append(button('Refresh object',load),button('Recorded activity',async()=>{activity.replaceChildren(node('p','Reading activity…'));try{const result=await services.objectActivity({kind,id});if(!current()||token!==serial)return;if(result?.error||!Array.isArray(result?.lines))throw Error(result?.error||'No activity response.');activity.replaceChildren(node('h3','Recorded activity'));window.ConsoleExecutionList({node,body:activity,lines:result.lines});}catch(e){if(current()&&token===serial)activity.replaceChildren(node('p','Activity unavailable. '+String(e.message||e)));}}));if(kind==='reactor'&&inspect&&renderFacts&&window.ConsoleInfusions){const status=node('p');status.setAttribute('role','status');const holdings=button('Manage reactor holdings',async()=>{if(holdings.disabled||!current()||token!==serial)return;holdings.disabled=true;status.textContent='Reading account…';try{const account=await services.accountContext();if(!current()||token!==serial)return;if(!/^1-\d{1,9}$/.test(account?.player_id||''))throw Error('Account unavailable.');status.textContent='';inspect('Reactor '+id,(body,visible)=>window.ConsoleInfusions({host:body,services,node,button,inspect,facts:renderFacts,current:visible,player:account.player_id,reactor:id}));}catch(e){if(current()&&token===serial)status.textContent='Holdings unavailable. '+String(e.message||e);}finally{if(current()&&token===serial)holdings.disabled=false;}});actions.append(holdings);host.append(status);}const back=node('a',kind==='reactor'?'Open Energy infusions':kind==='allocation'?'Open Energy distribution':'Open Energy market');back.href=kind==='reactor'?'#energy/infusions':kind==='allocation'?'#energy':'#energy/market';actions.append(back);
    if(kind==='agreement'&&entity.owner&&services.accountContext){
      services.accountContext().then(account=>{
        if(!current()||token!==serial||account?.player_id!==entity.owner)return;
        const extend=node('a','Extend agreement');extend.href='#energy/market/extend/'+id;
        actions.prepend(extend);
      }).catch(()=>{});
    }
    if(kind==='allocation'&&entity.controller&&!entity.destinationId){
      const visible=()=>current()&&token===serial;
      services.energy().then(energy=>{
        if(!visible()||energy?.player_id!==entity.controller||!/^4-\d{1,9}$/.test(energy.substation?.id))return;
        const plan={player:entity.controller,allocation:id,station:energy.substation.id};
        const review=button('Connect to my substation',()=>{
          review.disabled=true;
          const panel=node('section'),message=node('p','Connect allocation '+id+' to substation '+plan.station+' for player '+plan.player+'?');
          message.setAttribute('role','status');
          const cancel=button('Cancel',()=>{panel.remove();review.disabled=false;review.focus();});
          const confirm=button('Confirm connection',async()=>{
            if(confirm.disabled||!visible())return;
            confirm.disabled=cancel.disabled=true;message.textContent='Connecting allocation…';
            try{
              await services.connectEnergyAllocation(plan,visible);
              if(visible())message.textContent='Connection submitted. Refresh the object to check its destination.';
            }catch(error){if(visible())message.textContent='Connection unconfirmed. '+String(error.message||error);}
            if(visible()){confirm.remove();cancel.remove();}
          });
          panel.append(message,cancel,confirm);actions.after(panel);confirm.focus();
        });
        actions.prepend(review);
      }).catch(()=>{ /* The record remains readable when account context is unavailable. */ });
    }
    if(inspect && window.ConsoleShareReference){
      actions.append(button('Share in Comms',()=>{if(current() && token===serial)window.ConsoleShareReference({id,name:kind[0].toUpperCase()+kind.slice(1),services,node,button,inspect});}));
    }
    host.append(actions);
    const raw=node('details');raw.append(node('summary','Chain response'),node('pre',JSON.stringify(entry.record,null,2)));host.append(raw,activity);
   }catch(e){if(current()&&token===serial)host.replaceChildren(node('h2',id),node('p','Object unavailable. '+String(e.message||e)),button('Retry object',load));}
  }load();
 };
})();
