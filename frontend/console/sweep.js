(function(){
  'use strict';
  const alpha=raw=>window.ConsoleTransferDisplayUnits(String(raw),6)+' g';
  function sources(host,rows,node,button,title='Review sources',trace=false,reveal=false){
    if(!rows.length)return;
    const summary=node('details'),search=node('input'),list=node('ul');
    const pager=node('div',null,'actions'),range=node('span');
    let page=0;
    const prev=button('Previous',()=>{page--;draw();}),next=button('Next',()=>{page++;draw();});
    search.type='search';search.placeholder='Find a Replicant';search.setAttribute('aria-label','Find a sweep source');
    pager.append(prev,range,next);
    summary.open=reveal&&rows.length<=5;
    summary.append(node('summary',title+' · '+rows.length.toLocaleString()));
    if(rows.length>5)summary.append(search);
    summary.append(list,pager);
    host.append(summary);
    function draw(){
      const query=search.value.toLowerCase().trim();
      const matches=rows.filter(r=>(r.player_id+' '+(r.name||'')).toLowerCase().includes(query));
      const start=page*25;
      list.replaceChildren(...matches.slice(start,start+25).map(r=>{
        const row=node('li'),link=trace&&r.stage==='submit',identity=node(link?'a':'strong',r.name||r.player_id);
        if(link){
          identity.href='#lab/operations/order/sweep/subject/'+r.player_id+'/issues';
          identity.setAttribute('aria-label','Trace Sweep issues for '+(r.name||r.player_id));
          identity.onclick=()=>host.closest('dialog')?.close();
        }
        row.append(identity);
        const outcome=r.reason||(r.amount_ualpha!=null?alpha(r.amount_ualpha):'');
        const detail=[r.name?r.player_id:'',outcome].filter(Boolean).join(' · ');
        if(detail)row.append(node('span',detail));
        return row;
      }));
      if(!matches.length)list.append(node('li','No matching Replicants.'));
      pager.hidden=matches.length<=25;
      prev.disabled=page===0;next.disabled=start+25>=matches.length;
      range.textContent=(start+1)+'–'+Math.min(start+25,matches.length)+' of '+matches.length;
    }
    search.oninput=()=>{page=0;draw();};draw();
  }
  function failedSources(host,rows,node,button){
    if(!Array.isArray(rows))return;
    sources(host,rows.filter(r=>r.stage==='preflight'),node,button,'Stopped before signing',false,true);
    sources(host,rows.filter(r=>r.stage!=='preflight'),node,button,'Failed transfers',true,true);
  }
  function skippedSources(host,ids,node,button){
    if(Array.isArray(ids))sources(host,ids.map(player_id=>({player_id,reason:'Eligibility changed'})),node,button,'Skipped after review');
  }
  window.ConsoleSweepResult=({services,inspect,node,button,facts,operator})=>inspect('Latest sweep result',async(body,current)=>{
    let timer,closed=false;
    body.consoleCleanup=()=>{closed=true;clearTimeout(timer);};
    const status=node('p','Reading the latest sweep…'),details=node('section',null,'sweep-review');
    status.setAttribute('role','status');body.append(status);
    let job=null;
    async function load(){
      try{
        const run=await services.latestSweep(operator);
        if(closed||!current())return;
        if(!run){status.textContent='No sweep for this account in this desktop session.';return;}
        if(run.to_owner_id!==operator||!run.job_id||!Array.isArray(run.failed_players)||!Array.isArray(run.skipped_players))throw Error('Sweep result unavailable.');
        if(job!==run.job_id){
          job=run.job_id;details.replaceChildren();body.replaceChildren(status,details);
          const scope={armada:'Full Armada',selected:'Selected Replicants',filtered:'Matching Replicants'};
          facts(details,[['Vault',operator],['Scope',scope[run.scope]],['Started',new Date(run.started_ms).toLocaleString()],['Reviewed',run.total+run.skipped_players.length]]);
          skippedSources(details,run.skipped_players,node,button);
        }
        const failed=run.failed_players.length,done=run.ok+failed;
        status.textContent=run.finished?'Finished · '+run.ok+' submitted · '+failed+' failed'
          :done+' of '+run.total+' processed · '+failed+' failed';
        if(run.finished){
          failedSources(details,run.failed_players,node,button);
          const trace=node('a','Trace Sweep attempts');trace.href='#lab/operations/order/sweep';
          trace.onclick=()=>body.closest('dialog')?.close();body.append(trace);
        }else timer=setTimeout(load,2000);
      }catch(error){
        if(closed||!current())return;
        job=null;body.replaceChildren(status);
        status.textContent=String(error.message||error);
        body.append(button('Read again',()=>{body.replaceChildren(status);load();}));
      }
    }
    await load();
  });
  window.ConsoleSweep=({services,node,button,inspect,facts,operator,players=null,filtered=false,outsideIds=[]})=>inspect('Sweep Alpha now',async(body,current)=>{
    const status=node('p','Reading Sweep settings…');status.setAttribute('role','status');
    const form=node('form',null,'rental-form'),fields=node('fieldset'),review=node('section',null,'sweep-review');
    const args={to_owner_id:operator};
    let version=0,submitted=false,stop=null;
    body.consoleCleanup=()=>{version++;stop?.();};
    let scope='All eligible Replicants in your Armada.';
    if(players){
      const count=players.length.toLocaleString();
      scope=filtered?count+' matching Replicants across all roster pages. Sweep follows their Behaviours.'
        :count+' selected Replicants. Selection overrides their Behaviour’s sweep preference.';
    }
    body.append(node('p',scope));
    if(outsideIds.length)sources(body,outsideIds.map(player_id=>({player_id})),node,button,'Selected outside roster filters');
    body.append(status,form,review);
    if(filtered){
      if(!players?.length){status.textContent='No matching Replicants.';return;}
      args.respect_behaviour=true;
    }
    try{
      const settings=await services.orderSettings('sweep');if(!current())return;
      fields.append(node('legend','This sweep'));
      const controls=[];
      for(const [key,label,value,step] of [
        ['keep_reserve','Keep per sender (g)',settings.keep_reserve_alpha,'0.000001'],
        ['min_send','Minimum transfer (g)',settings.min_send_alpha,'0.000001'],
        ['min_charge','Minimum charge',settings.min_charge,'1']
      ]){
        if(!Number.isFinite(value)||value<0)throw Error('Sweep settings unavailable.');
        const field=node('label',label),input=node('input');input.type='number';input.step=step;input.min='0';input.required=true;input.value=value;
        field.append(input);fields.append(field);controls.push([key,input]);
      }
      args.include_bait=settings.include_bait===true;
      if(!players||filtered){
        const field=node('label','Include bait'),flag=node('input');flag.type='checkbox';flag.checked=args.include_bait;
        flag.oninput=()=>{args.include_bait=flag.checked;};field.prepend(flag);fields.append(field);
      }
      const preview=button('Update preview',()=>{});preview.type='submit';fields.append(preview);form.append(fields);
      form.oninput=()=>{version++;review.replaceChildren();status.textContent='Update the preview to review these settings.';};
      form.onsubmit=e=>{e.preventDefault();load();};
      async function load(){
        if(submitted||!current()||!form.reportValidity())return;
        const turn=++version;
        for(const [key,input] of controls)args[key]=input.valueAsNumber;
        const options={...args};
        review.replaceChildren();status.textContent='Checking eligible transfers…';
        try{
          const plan=await services.sweepPreview(players,options);
          if(!current()||turn!==version)return;
          if(plan?.to_owner_id!==operator||!Array.isArray(plan.entries)||!Array.isArray(plan.skipped))throw Error('Sweep destination or roster changed. Reopen Armada.');
          if(filtered&&plan.respect_behaviour!==true)throw Error('The preview could not verify Behaviour preferences. Refresh Armada.');
          const seen=new Set(),selection=players&&new Set(players);
          let total=0n;
          for(const row of plan.entries){
            if(!/^1-\d{1,9}$/.test(row.player_id)||row.player_id===operator||!/^\d+$/.test(row.amount_ualpha)||BigInt(row.amount_ualpha)<=0n||seen.has(row.player_id)||(selection&&!selection.has(row.player_id)))throw Error('Invalid transfer in preview.');
            seen.add(row.player_id);total+=BigInt(row.amount_ualpha);
          }
          const rows=[...plan.entries,...plan.skipped];
          if(selection){
            for(const r of plan.skipped)seen.add(r.player_id);
            for(const id of selection)if(!seen.has(id))rows.push({player_id:id,reason:'Unavailable in this roster'});
          }
          status.textContent=plan.entries.length?'Sending resets each sender’s charge.':'No eligible transfers.';
          facts(review,[['To vault',operator],['Total Alpha',alpha(total)],['Sending',plan.entries.length.toLocaleString()],['Skipped',(rows.length-plan.entries.length).toLocaleString()]]);
          if(Number.isFinite(plan.roster_age_ms)&&plan.roster_age_ms>=0){
            const minutes=Math.floor(plan.roster_age_ms/60000);
            review.append(node('small',minutes?'Roster read '+minutes.toLocaleString()+' min ago':'Roster read within the last minute','muted'));
          }
          sources(review,rows,node,button);
          if(!plan.entries.length)return;
          review.append(button('Sweep '+alpha(total),()=>submit(plan,options,turn),'primary'));
        }catch(error){if(current()&&turn===version)status.textContent=String(error.message||error);}
      }
      async function submit(plan,options,turn){
        if(submitted||!current()||turn!==version)return;
        submitted=true;fields.disabled=true;review.querySelector('button.primary').disabled=true;
        const activity=node('a','Trace Sweep attempts');activity.href='#lab/operations/order/sweep';activity.onclick=()=>body.closest('dialog')?.close();review.append(activity);
        const progress=node('p');progress.setAttribute('role','status');review.append(progress);
        const pending=new Map();let job=null,finished=false,lastDone=0;
        function observe(kind,event){
          if(!current()||finished||event?.action!=='sweep_alpha')return;
          if(!job){const earlier=pending.get(event.job_id);if(earlier?.kind!=='board-mass-done')pending.set(event.job_id,{kind,event});return;}
          if(event.job_id!==job)return;
          if(kind==='board-mass-done'){
            finished=true;progress.textContent='Finished · '+event.ok+' submitted · '+event.failed+' failed';
            failedSources(review,event.failed_players,node,button);
            stop?.();return;
          }
          if(event.done>=lastDone){lastDone=event.done;progress.textContent=event.done+' of '+event.total+' processed · '+event.failed+' failed';}
        }
        try{
          status.textContent='Submitting reviewed transfers…';
          stop=await services.sweepEvents(observe);
          if(!current()||turn!==version){stop();return;}
          const result=await services.sweepNow(players,options,plan.entries);
          if(!current())return;
          if(!result?.job_id||!Number.isInteger(result.accepted))throw Error('Sweep acknowledgement unavailable.');
          job=result.job_id;
          status.textContent='Sweep accepted · '+result.accepted+' transfers · '+result.skipped_stale+' skipped after review';
          skippedSources(review,result.skipped_players,node,button);
          const early=pending.get(job);if(early)observe(early.kind,early.event);pending.clear();
        }catch(error){stop?.();if(current())status.textContent='Sweep could not be confirmed. '+String(error.message||error);}
      }
      await load();
    }catch(error){if(current())status.textContent=String(error.message||error);}
  });
})();
