/* Replication workspace controls, independent of the legacy card. */
(function(){
  'use strict';
  const fields=[
    ['ceiling','Roster ceiling'],['max_per_round','Births per round'],
    ['interval_secs','Seconds between rounds'],['min_share_mw','Minimum share per connection (mW)']
  ];
  const power=value=>window.ConsolePower?window.ConsolePower(value):value+' mW';
  const format=(key,value)=>key==='ceiling'&&value===0?'Unlimited':key==='min_share_mw'?value+' mW':String(value);
  const valid=(key,value)=>Number.isFinite(value)&&value>=0&&(key==='min_share_mw'||Number.isSafeInteger(value));

  function editLimits({editor,node,button,facts,operator,services,current,data,queueReading,readCapacity}){
    const before=Object.fromEntries(fields.map(([key])=>[key,data.config[key]]));
    const form=node('form',null,'order-settings'),inputs=node('fieldset'),review=node('section');
    inputs.append(node('legend','Replication limits'));
    const controls=new Map();
    for(const [key,title] of fields){
      const label=node('label',title),input=node('input');
      input.type='number';input.min='0';input.step=key==='min_share_mw'?'any':'1';
      input.required=true;input.value=String(before[key]);label.append(input);
      if(key==='min_share_mw'){
        const reading=node('small',power(before[key]));label.append(reading);
        input.oninput=()=>{reading.textContent=valid(key,input.valueAsNumber)?power(input.valueAsNumber):'';};
      }
      if(key==='ceiling')label.append(node('small','0 allows an unlimited roster.'));
      controls.set(key,input);inputs.append(label);
    }
    const next=button('Review limits',()=>{},'primary');next.type='submit';next.disabled=true;
    const cancel=button('Cancel',()=>readCapacity());
    const actions=node('div',null,'actions');actions.append(next,cancel);form.append(inputs,actions);
    editor.replaceChildren(form,review);
    controls.get('ceiling').focus();
    const values=()=>Object.fromEntries([...controls].map(([key,input])=>[key,input.valueAsNumber]));
    form.oninput=()=>{
      const draft=values();
      next.disabled=!fields.every(([key])=>valid(key,draft[key]))||fields.every(([key])=>draft[key]===before[key]);
    };
    form.onsubmit=e=>{
      e.preventDefault();if(next.disabled||form.hidden||!form.reportValidity())return;
      const draft=values(),changed=fields.filter(([key])=>before[key]!==draft[key]);
      form.hidden=true;
      const heading=node('h3','Review replication limits');heading.tabIndex=-1;
      review.replaceChildren(heading);
      facts(review,changed.map(([key,title])=>[title,format(key,before[key])+' → '+format(key,draft[key])]));
      const reading=queueReading(),roster=reading?.replicants,queue=reading?.queue;
      if(changed.some(([key])=>key==='ceiling')&&draft.ceiling>0&&Number.isSafeInteger(roster)&&roster>=0){
        const spaces=Math.max(0,draft.ceiling-roster);
        if(!spaces)review.append(node('p','The roster already has '+roster+' Replicants. This ceiling leaves no room for new births.'));
        else review.append(node('p','At the observed roster size, the proposed ceiling leaves '+spaces.toLocaleString()+(spaces===1?' place.':' places.')));
        if(Number.isSafeInteger(queue)&&queue>spaces){
          review.append(node('p',births(queue-spaces)+' beyond the proposed ceiling at the last queue reading.','roster-exception'));
        }
      }
      const stationCap=data.energy?.connection_max_mw;
      if(changed.some(([key])=>key==='min_share_mw')&&Number.isFinite(stationCap)&&stationCap>0&&draft.min_share_mw>stationCap){
        review.append(node('p','The proposed minimum share exceeds the station cap of '+power(stationCap)+' per player.','roster-exception'));
      }
      if(draft.max_per_round===0)review.append(node('p','These limits allow zero births per round.'));
      const buttons=node('div',null,'actions'),status=node('p');status.setAttribute('role','status');
      const back=button('Edit limits',()=>{form.hidden=false;review.replaceChildren();next.focus();});
      const save=button('Save limits',async()=>{
        if(save.disabled||!current())return;
        back.disabled=save.disabled=true;status.textContent='Saving limits…';
        try{
          await services.saveReplicationLimits(operator,before,draft,current);
        }catch(error){
          if(current()){
            status.textContent=String(error.message||error);
            buttons.replaceChildren(button('Read current limits',()=>readCapacity()));
          }
          return;
        }
        if(current())await readCapacity('Replication limits saved.');
      },'primary');
      buttons.append(back,save);review.append(buttons,status);heading.focus();
    };
  }

  const reasons={bridge:'Game bridge unavailable',chain:'Guild power unavailable',energy:'Energy per connection',
    hashing:'Hashing capacity',ceiling:'Roster ceiling','no snapshot':'No Behaviour has a positive replication weight'};
  const births=n=>n===1?'1 birth':n+' births';
  const sameRequest=(a,b)=>a&&['request_id','count','operator','dry_run'].every(k=>a[k]===b[k]);

  function requestBirths({editor,node,button,operator,services,current,data,readCapacity}){
    const form=node('form',null,'order-settings'),fields=node('fieldset'),count=node('input');
    count.type='number';count.min='1';count.max='50';count.step='1';count.required=true;count.value='1';
    const label=node('label','Births to add (1–50)');label.append(count);
    fields.append(node('legend','Queue Replicants'),label);form.append(fields);
    const summary=node('p'),status=node('p');status.setAttribute('role','status');
    const mode=node('p',data.config.dry_run?'Dry run is on. Births stay queued and can start when dry run is turned off.':
      'Queued births use the Behaviour mix. Each new Replicant signs up and explores its own planet.');
    const actions=node('div',null,'actions'),submit=button('Queue 1 birth',()=>{},'primary'),cancel=button('Cancel',()=>readCapacity());
    submit.type='submit';actions.append(submit,cancel);
    form.append(mode,summary,actions,status);editor.replaceChildren(form);count.focus();
    const update=()=>{
      const n=count.valueAsNumber,valid=count.validity.valid&&Number.isInteger(n);
      submit.disabled=!valid;
      submit.textContent=valid?'Queue '+births(n):'Queue births';
      summary.textContent=valid?'Add '+births(n)+' to the local Armada as '+operator+'. Room at last check: '+data.room_now+'.':'';
    };
    count.oninput=update;update();
    form.onsubmit=async event=>{
      event.preventDefault();if(fields.disabled||submit.disabled||!form.reportValidity()||!current())return;
      const request={request_id:crypto.randomUUID(),operator,count:count.valueAsNumber,dry_run:data.config.dry_run};
      fields.disabled=submit.disabled=cancel.disabled=true;
      status.textContent='Adding births to the queue…';
      const accepted=()=>readCapacity('Queue accepted '+births(request.count)+'.');
      try{
        const receipt=await services.queueBirths(request);
        if(!current())return;
        if(!sameRequest(receipt?.accepted,request))throw Error('Receipt unavailable.');
        await accepted();
      }catch(error){
        if(!current())return;
        status.textContent='Queue request unconfirmed. '+String(error.message||error);
        const check=button('Check receipt',async()=>{
          if(check.disabled)return;check.disabled=true;
          try{
            const fresh=await services.capacity(request.request_id);if(!current())return;
            if(sameRequest(fresh?.request_receipt,request)){await accepted();return;}
            status.textContent='No matching receipt in the last 64 requests. Check the queue before adding more births.';
          }catch(e){if(current())status.textContent='Receipt unavailable. '+String(e.message||e);}
          finally{if(current())check.disabled=false;}
        });
        actions.replaceChildren(check,button('Return to queue',()=>readCapacity()));check.focus();
      }
    };
  }

  window.ConsoleReplication=({services,inspect,node,button,facts,operator,queueFirst=false})=>inspect('Replication',async(body,current)=>{
    const note=node('p');note.setAttribute('role','status');
    const capacity=node('section',null,'replication-capacity'),editor=node('section');
    body.append(note,capacity,editor);
    if(operator&&services.replicantSignup){
      const create=button('Create one Replicant',()=>window.ConsoleReplicantSignup({services,inspect,node,button,facts,operator}));
      body.append(create);
    }
    let newest=null,paintQueue=null,queueRead=0;
    const stop=Promise.resolve(services.watchReplication?.(reading=>{
      if(!current()||!Number.isSafeInteger(reading?.queue_reading)||
          (newest?.queue_instance===reading.queue_instance&&newest?.queue_reading>=reading.queue_reading))return;
      newest=reading;paintQueue?.(reading);
    })).catch(()=>null);
    body.consoleCleanup=()=>{stop.then(unlisten=>unlisten?.());};
    async function readCapacity(saved=''){
      const serial=++queueRead,atStart=newest;paintQueue=null;
      capacity.replaceChildren();editor.replaceChildren();note.textContent=[saved,'Reading capacity…'].filter(Boolean).join(' ');
      try{
        const d=await services.capacity();if(!current()||serial!==queueRead)return;
        if(!Number.isSafeInteger(d?.room_now)||d.room_now<0)throw Error('Current replication capacity unavailable.');
        const title=node('h3','Replication capacity');
        const metrics=node('dl',null,'replication-readings');
        const numbers=['Replicants','Queued','Room at last check'].map(label=>{
          const pair=node('div'),value=node('dd','—');pair.append(node('dt',label),value);metrics.append(pair);return value;
        });
        numbers[2].textContent=String(d.room_now);
        const queueInfo=node('details'),queueLabel=node('summary'),queueBody=node('div');
        queueInfo.append(queueLabel,queueBody);capacity.append(title,metrics,queueInfo);
        paintQueue=reading=>{
          numbers[0].textContent=String(reading.replicants??'—');numbers[1].textContent=String(reading.queue??'—');
          const starting=Array.isArray(reading.incubating)?reading.incubating:[];
          const waiting=reading.held?.n,reason=reading.held?.reason,receipt=reading.last_request;
          queueInfo.hidden=!(starting.length||waiting>0||receipt);
          queueLabel.textContent=[starting.length?starting.length+' starting':'',waiting>0?waiting+' waiting':''].filter(Boolean).join(' · ')||'Last queue request';
          queueBody.replaceChildren();
          if(waiting>0&&reason)queueBody.append(node('p','Last round held by '+(reasons[reason]||reason)+'.'));
          if(starting.length){
            const list=node('ul');for(const birth of starting)list.append(node('li',[birth.name,birth.snapshot].filter(Boolean).join(' · ')));queueBody.append(list);
          }
          if(receipt){
            queueBody.append(node('p','Last request · '+births(receipt.count)+' from '+receipt.operator));
            if(/^1-\d{1,9}$/.test(receipt.operator)&&typeof receipt.request_id==='string'&&receipt.request_id.length<=128){
              const trace=node('a','Trace queue request');
              trace.href='#lab/lookup/request/'+receipt.operator+'/'+encodeURIComponent(receipt.request_id);
              trace.onclick=()=>body.closest('dialog')?.close();queueBody.append(trace);
            }
          }
        };
        if(!newest||(newest.queue_instance===d.queue_instance
          ? !Number.isSafeInteger(newest.queue_reading)||newest.queue_reading<=d.queue_reading
          : newest===atStart))newest=d;
        paintQueue(newest);
        const limits=[['Roster ceiling',d.config?.ceiling===0?'Unlimited':d.config?.ceiling],['Births per round',d.config?.max_per_round]];
        if(valid('interval_secs',d.config?.interval_secs))limits.push(['Seconds between rounds',d.config.interval_secs]);
        if(d.config?.dry_run===true)limits.push(['Mode','Dry run']);
        if(d.order_held===true)limits.push(['Replicate Order','Held']);
        if(d.room_reason)limits.push(['Limited by',reasons[d.room_reason]||d.room_reason]);
        if(d.energy){
          if(d.energy.connection_max_mw>0&&d.energy.connection_max_mw<d.config?.min_share_mw){
            limits.push(['Station cap per player',power(d.energy.connection_max_mw)]);
          }
          limits.push(['Available per connection',power(d.energy.connection_capacity_mw)]);
          if(d.queue>0&&d.energy.after_queue_mw!=null)limits.push(['After queued births',power(d.energy.after_queue_mw)]);
        }
        if(d.config?.min_share_mw!=null)limits.push(['Minimum share',power(d.config.min_share_mw)]);
        facts(capacity,limits);
        const actions=node('div',null,'actions'),refresh=button('Refresh capacity',()=>readCapacity());
        if(operator&&typeof d.config?.dry_run==='boolean'&&typeof d.order_held==='boolean'&&services.queueBirths){
          if(d.order_held){
            const order=node('a','Open held Replicate Order');order.href='#armada/orders/replicate';
            order.onclick=()=>body.closest('dialog')?.close();actions.append(order);
          }else{
            const openQueue=()=>{
              actions.hidden=true;
              requestBirths({editor,node,button,operator,services,current,data:d,readCapacity});
            };
            actions.append(button('Queue births…',openQueue,'primary'));
            if(queueFirst){queueFirst=false;openQueue();}
          }
        }
        if(operator&&fields.every(([key])=>valid(key,d.config?.[key]))){
          actions.append(button('Edit replication limits',()=>{
            actions.hidden=true;
            editLimits({editor,node,button,facts,operator,services,current,data:d,queueReading:()=>newest,readCapacity});
          }));
        }
        if(/^4-\d{1,9}$/.test(d.energy?.substation_id||'')){
          const station=node('a','Open substation '+d.energy.substation_id);
          station.href='#energy/substations/'+d.energy.substation_id;
          station.onclick=()=>body.closest('dialog')?.close();
          actions.append(station);
        }
        actions.append(refresh);capacity.append(actions);note.textContent=saved;
      }catch(error){
        if(current()&&serial===queueRead){note.textContent=[saved,String(error.message||error)].filter(Boolean).join(' ');capacity.append(button('Retry capacity',()=>readCapacity(saved)));}
      }
    }
    await readCapacity();
    if(!current())return;
    function showMixResults(list,report){
      list.replaceChildren();
      for(const row of report.rows){
        const item=node('li',row.id+' · Weight '+row.weight+' · '+row.state);
        if(row.error)item.append(node('p',row.error,'roster-exception'));
        if(row.requestId){
          if(row.tracePlayer===operator&&/^1-\d{1,9}$/.test(operator)){
            const link=node('a','Trace request');
            link.href='#lab/lookup/request/'+operator+'/'+encodeURIComponent(row.requestId);
            link.setAttribute('aria-label','Trace weight change for '+row.id);
            link.onclick=()=>body.closest('dialog')?.close();
            item.append(' · ',link);
          }else item.append(' · Request '+row.requestId);
        }
        list.append(item);
      }
    }
    const previousSave=node('details');
    try{
      const report=JSON.parse(localStorage.getItem('structs.console.replication.'+operator)||'null');
      if(report?.operator===operator&&Array.isArray(report.rows)){
        const list=node('ul');showMixResults(list,report);
        previousSave.append(node('summary','Last replication save'),list);
        body.append(previousSave);
      }
    }catch(e){body.append(node('p','Previous replication save could not be read.'));}
    const mix=node('section',null,'replication-mix');body.append(mix);
    try{
      const data=await services.profiles();if(!current())return;
      if(!Array.isArray(data?.profiles))throw new Error('Behaviours were not returned.');
      const profiles=data.profiles.filter(p=>p.id && p.id!=='founder');
      if(!profiles.length || profiles.some(p=>!Number.isFinite(p.replication_weight)))throw new Error('Replication weights are unavailable.');
      const before=profiles.map(p=>({id:p.id,weight:p.replication_weight})),draft=before.map(p=>({...p}));
      mix.append(node('h3','Behaviour mix'),node('p','Relative weights guide autonomous replication. A weight of zero excludes a Behaviour from this mix; manual assignment remains available. Existing assignments stay unchanged.'));
      const form=node('form'),scroll=node('div',null,'table-scroll'),table=node('table'),head=node('thead'),hr=node('tr');
      ['Behaviour','Weight','Current share','Proposed share'].forEach(t=>{const th=node('th',t);th.scope='col';hr.append(th);});head.append(hr);table.append(head);const rows=node('tbody');table.append(rows);scroll.append(table);form.append(scroll);mix.append(form);
      const share=(weight,total)=>total?(weight/total*100).toFixed(1)+'%':'Excluded';
      const totalBefore=before.reduce((n,p)=>n+p.weight,0),cells=[],inputs=[];
      const summary=node('p');summary.setAttribute('role','status');form.append(summary);
      const review=button('Review mix',()=>{} ,'primary');review.type='submit';form.append(review);
      function update(){const total=draft.reduce((n,p)=>n+p.weight,0),valid=inputs.every(i=>i.validity.valid && i.value!=='');cells.forEach((c,i)=>c.textContent=valid?share(draft[i].weight,total):'—');summary.textContent=!valid?'Enter weights from 0 to 100.':total===0?'All Behaviours excluded. Autonomous replication has no Behaviour to select.':'Relative shares, not guaranteed birth counts or an energy forecast.';review.disabled=!valid || draft.every((p,i)=>p.weight===before[i].weight);}
      profiles.forEach((p,i)=>{const tr=node('tr'),input=node('input'),cell=node('td'),proposed=node('td');input.type='number';input.min='0';input.max='100';input.step='any';input.required=true;input.value=String(draft[i].weight);input.setAttribute('aria-label','Replication weight for '+(p.label || p.id));input.oninput=()=>{draft[i].weight=input.valueAsNumber;update();};inputs.push(input);cells.push(proposed);cell.append(input);tr.append(node('td',p.label || p.id),cell,node('td',share(p.replication_weight,totalBefore)),proposed);rows.append(tr);});update();
      const reviewArea=node('section');mix.append(reviewArea);let attempted=false;
      form.onsubmit=e=>{e.preventDefault();if(attempted || !form.reportValidity() || review.disabled)return;
        const plan={operator,before,rows:draft.filter((p,i)=>p.weight!==before[i].weight).map(p=>({...p}))};
        inputs.forEach(i=>i.disabled=true);review.disabled=true;
        reviewArea.replaceChildren(node('h3','Review mix'));
        const changes=node('ul');plan.rows.forEach(r=>changes.append(node('li',(profiles.find(p=>p.id===r.id).label || r.id)+': '+before.find(p=>p.id===r.id).weight+' → '+r.weight)));reviewArea.append(changes);
        const status=node('p','Weights are saved individually. A failure can leave a partially updated mix.');status.setAttribute('role','status');reviewArea.append(status);
        const results=node('ul');reviewArea.append(results);
        const back=button('Back to editing',()=>{inputs.forEach(i=>i.disabled=false);reviewArea.replaceChildren();update();});
        const save=button('Save mix',async()=>{if(attempted)return;attempted=true;save.disabled=true;back.disabled=true;status.textContent='Saving reviewed weights…';
          const paint=report=>{if(current()){previousSave.remove();showMixResults(results,report);}};
          try{const result=await services.saveReplicationMix(plan,paint);if(current())status.textContent=result.rows.every(r=>r.state==='Confirmed')?'Weights acknowledged. Reopen replication to read the current mix.':'Stopped after an unconfirmed response. Reopen replication to check the current mix before another save.';}
          catch(error){if(current())status.textContent=String(error.message || error);}
        },'primary');reviewArea.append(back,save);
      };
    }catch(e){if(current())mix.append(node('p','Behaviour mix unavailable. '+String(e.message || e)));}
  });
})();
