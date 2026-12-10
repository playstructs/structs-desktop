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

  function editLimits({editor,node,button,facts,operator,services,current,data,readCapacity}){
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
      if(draft.ceiling>0&&draft.ceiling<=data.replicants&&changed.some(([key])=>key==='ceiling')){
        review.append(node('p','The roster already has '+data.replicants+' Replicants. This ceiling leaves no room for new births.'));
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

  window.ConsoleReplication=({services,inspect,node,button,facts,operator})=>inspect('Replication',async(body,current)=>{
    const note=node('p');note.setAttribute('role','status');
    const capacity=node('section',null,'replication-capacity'),editor=node('section');
    body.append(note,capacity,editor);
    async function readCapacity(saved=''){
      capacity.replaceChildren();editor.replaceChildren();note.textContent=[saved,'Reading capacity…'].filter(Boolean).join(' ');
      try{
        const d=await services.capacity();if(!current())return;
        if(!Number.isSafeInteger(d?.room_now)||d.room_now<0)throw Error('Current replication capacity unavailable.');
        const title=node('h3','Replication capacity');
        const metrics=node('dl',null,'replication-readings');
        for(const [label,value] of [['Replicants',d.replicants],['Queued',d.queue],['Room this round',d.room_now]]){
          const pair=node('div');pair.append(node('dt',label),node('dd',value==null?'—':String(value)));metrics.append(pair);
        }
        capacity.append(title,metrics);
        const reasons={bridge:'Game bridge unavailable',chain:'Guild power unavailable',energy:'Energy per connection',hashing:'Hashing capacity',ceiling:'Roster ceiling'};
        const limits=[['Roster ceiling',d.config?.ceiling===0?'Unlimited':d.config?.ceiling],['Births per round',d.config?.max_per_round]];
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
        if(operator&&fields.every(([key])=>valid(key,d.config?.[key]))){
          actions.append(button('Edit replication limits',()=>{
            actions.hidden=true;
            editLimits({editor,node,button,facts,operator,services,current,data:d,readCapacity});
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
        if(current()){note.textContent=[saved,String(error.message||error)].filter(Boolean).join(' ');capacity.append(button('Retry capacity',()=>readCapacity(saved)));}
      }
    }
    await readCapacity();
    if(!current())return;
    try{const report=JSON.parse(localStorage.getItem('structs.console.replication.'+operator) || 'null');
      if(report?.operator===operator && Array.isArray(report.rows)){const saved=node('details');saved.append(node('summary','Last replication save'));const list=node('ul');report.rows.forEach(r=>list.append(node('li',r.id+' · Weight '+r.weight+' · '+r.state+(r.requestId?' · Request '+r.requestId:''))));saved.append(node('p','Saved request outcomes on this device. Current weights are shown below.'),list);body.append(saved);}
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
          const paint=report=>{if(!current())return;results.replaceChildren();report.rows.forEach(r=>results.append(node('li',r.id+' — '+r.state+(r.error?' · '+r.error:'')+(r.requestId?' · Request '+r.requestId:''))));};
          try{const result=await services.saveReplicationMix(plan,paint);if(current())status.textContent=result.rows.every(r=>r.state==='Confirmed')?'Weights acknowledged. Reopen replication to read the current mix.':'Stopped after an unconfirmed response. Reopen replication to check the current mix before another save.';}
          catch(error){if(current())status.textContent=String(error.message || error);}
        },'primary');reviewArea.append(back,save);
      };
    }catch(e){if(current())mix.append(node('p','Behaviour mix unavailable. '+String(e.message || e)));}
  });
})();
