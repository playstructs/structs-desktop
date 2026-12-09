/* Replication workspace controls, independent of the legacy card. */
(function(){
  'use strict';
  window.ConsoleReplication=({services,inspect,node,button,facts,operator})=>inspect('Replication',async(body,current)=>{
    const note=node('p','Reading replication capacity…');note.setAttribute('role','status');body.append(note);
    const capacity=node('section');body.append(capacity);
    try{
      const d=await services.capacity();if(!current())return;
      if(!d || typeof d!=='object')throw new Error('Capacity was not returned.');
      capacity.append(node('h3','Capacity now'));
      facts(capacity,[['Room now',d.room_now],['Queued',d.queue],['Ceiling',d.config?.ceiling===0?'Unlimited':d.config?.ceiling],['Limiting factor',d.room_reason===null?'No additional limit':d.room_reason]]);
      if(d.energy){const power=window.ConsolePower || (v=>v==null?'Unavailable':v+' mW');capacity.append(node('h3','Energy per connection'));facts(capacity,[['Current share',power(d.energy.connection_capacity_mw)],['After queued births',power(d.energy.after_queue_mw)],['Minimum share',power(d.energy.min_share_mw)]]);}
      note.textContent='Observed capacity. Refresh by reopening these controls.';
    }catch(e){if(current())note.textContent=String(e.message || e);}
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
