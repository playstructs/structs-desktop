(function(){
 'use strict';
 window.ConsoleAssignmentReport=({host,node,button,services,current,reviewRemaining})=>{
  let rows=[],page=0,outcome='All',interacted=false;const size=50;
  const root=node('section',null,'assignment-report'),totals=node('div',null,'assignment-outcomes'),filters=node('div',null,'filters'),search=node('input'),range=node('p'),list=node('ol',null,'activity'),pager=node('div',null,'pagination');
  let report,observed=null,readSerial=0;
  const reading=node('p',null,'muted');
  reading.setAttribute('role','status');
  const compare=button('Check unconfirmed Behaviours',async()=>{
    if(compare.disabled||compare.hidden||!current())return;
    const request=++readSerial,batch=report;
    compare.disabled=true;reading.textContent='Reading Armada roster…';
    try{
      const roster=await services.armada(true);
      if(request!==readSerial||!current()||!host.contains(root))return;
      if(roster.primary?.player_id!==batch.operator)throw Error('The active account differs from this batch.');
      const assignments=new Map(roster.rows.map(r=>[r.player_id,r.err?null:r.profile||r.behaviour||r.role]));
      observed=new Map();
      let matching=0,other=0,missing=0;
      for(const r of batch.rows){
        if(r.state!=='Unconfirmed')continue;
        const profile=assignments.get(r.id);
        observed.set(r.id,profile||null);
        if(!profile)missing++;
        else if(profile===batch.target)matching++;
        else other++;
      }
      reading.textContent='Roster shows '+matching+' on '+batch.target+' · '+other+' on another Behaviour · '+missing+' unavailable.'+
        (roster.freshness?.rosterAt?' Roster sweep '+new Date(roster.freshness.rosterAt).toLocaleString()+'.':' Roster sweep time unavailable.')+
        (roster.freshness?.refreshing?' Refresh in progress.':'');
      draw();
    }catch(error){
      if(request===readSerial&&current()&&host.contains(root)){observed=null;reading.textContent='Roster comparison unavailable. '+String(error.message||error);draw();}
    }finally{if(request===readSerial)compare.disabled=false;}
  });
  compare.hidden=true;
  const remaining=button('Review remaining assignments',()=>reviewRemaining(report));
  remaining.hidden=true;
  totals.setAttribute('role','group');totals.setAttribute('aria-label','Assignment outcome');
  const outcomes=new Map();
  for(const key of ['All','Unconfirmed','Not attempted','Confirmed']){
    const control=button('',()=>{interacted=true;outcome=key;page=0;draw();});
    outcomes.set(key,control);totals.append(control);
  }
  root.append(node('h3','Assignment results'),totals,remaining,compare,reading,filters,range,list,pager);host.append(root);
  search.type='search';search.placeholder='Player, request ID or error';search.setAttribute('aria-label','Find assignment result');
  const rosterFilter=node('label','Roster comparison '),rosterChoice=node('select');
  for(const [value,label] of [['all','All readings'],['matching','On target Behaviour'],['other','On another Behaviour'],['missing','Reading unavailable']]){
    const option=node('option',label);option.value=value;rosterChoice.append(option);
  }
  rosterFilter.append(rosterChoice);rosterFilter.hidden=true;
  rosterChoice.onchange=()=>{interacted=true;page=0;draw();};
  const errorFilter=node('label','Reported error '),errorChoice=node('select');
  errorFilter.append(errorChoice);errorFilter.hidden=true;
  errorChoice.onchange=()=>{interacted=true;page=0;draw();};
  let matchingIds=[];
  const copyStatus=node('span');copyStatus.setAttribute('role','status');
  const manual=node('textarea');manual.readOnly=true;manual.hidden=true;
  manual.setAttribute('aria-label','Matching Replicant IDs');
  const copy=button('Copy matching IDs',async()=>{
    const ids=matchingIds;
    if(!ids.length)return;
    const text=ids.join(' ');
    try{
      await navigator.clipboard.writeText(text);
      if(ids===matchingIds)copyStatus.textContent=ids.length+(ids.length===1?' Replicant ID copied.':' Replicant IDs copied.');
    }catch{
      if(ids!==matchingIds)return;
      manual.value=text;manual.hidden=false;manual.focus();manual.select();
      copyStatus.textContent='Copy the selected IDs.';
    }
  });
  filters.append(search,errorFilter,rosterFilter,copy,copyStatus,manual);range.setAttribute('role','status');
  function resultItem(row){
   const item=node('li');
   item.append(node('strong',row.name+' · '+row.id+' — '+row.state));
   if(observed?.has(row.id))item.append(node('p','Roster Behaviour · '+(observed.get(row.id)||'Unavailable')));
   if(row.error)item.append(node('p',row.error));
   if(row.requestId){
    item.append(node('small','Request '+row.requestId));
    if(row.state==='Unconfirmed'){
     if(report.finished && services && current){
      const details=node('details'),body=node('section');details.append(node('summary','Request trace'),body);
      details.ontoggle=()=>{
       if(!details.open||body.childNodes.length||!current())return;
       window.ConsoleRequestTrace({host:body,node,button,services,player:row.id,requestId:row.requestId,current:()=>current()&&root.contains(details)});
      };
      item.append(details);
     }
     const trace=node('a','Trace request in Lab');
     trace.href='#lab/lookup/request/'+encodeURIComponent(row.id)+'/'+encodeURIComponent(row.requestId);
     const actions=node('div',null,'actions');actions.append(trace);item.append(actions);
    }
   }
   if(row.state==='Unconfirmed'&&!row.requestId&&/^1-\d{1,9}$/.test(row.id)){
    const activity=node('a','View player activity');
    activity.href='#armada/trace/'+row.id;
    item.append(node('small','No request ID recorded.'),activity);
   }
   return item;
  }
  function draw(){
   for(const [key,control] of outcomes)control.setAttribute('aria-pressed',String(key===outcome));
   rosterFilter.hidden=!observed||!['All','Unconfirmed'].includes(outcome);
   errorFilter.hidden=errorChoice.options.length<3||!['All','Unconfirmed'].includes(outcome);
   const q=search.value.trim().toLowerCase();
   const matches=rows.filter(row=>{
     if(!errorFilter.hidden&&errorChoice.value&&(row.state!=='Unconfirmed'||row.error!==errorChoice.value))return false;
     if(outcome!=='All'&&row.state!==outcome)return false;
     if(!rosterFilter.hidden&&rosterChoice.value!=='all'){
       if(!observed.has(row.id))return false;
       const profile=observed.get(row.id);
       const bucket=!profile?'missing':profile===report.target?'matching':'other';
       if(bucket!==rosterChoice.value)return false;
     }
     return [row.name,row.id,row.requestId,row.error].join(' ').toLowerCase().includes(q);
   });
   matchingIds=[...new Set(matches.map(row=>row.id).filter(id=>/^1-\d{1,9}$/.test(id)))];
   copy.hidden=!report.finished;copy.disabled=!matchingIds.length;
   copyStatus.textContent='';manual.hidden=true;manual.value='';
   const pages=Math.max(1,Math.ceil(matches.length/size));page=Math.min(page,pages-1);
   list.replaceChildren(...matches.slice(page*size,(page+1)*size).map(resultItem));
   list.start=page*size+1;range.textContent=matches.length?'Showing '+(page*size+1)+'–'+Math.min((page+1)*size,matches.length)+' of '+matches.length+' matching results':'No matching results';pager.replaceChildren();pager.hidden=pages<=1;if(pager.hidden)return;const previous=button('Previous results',()=>{interacted=true;page--;draw();pager.firstChild.focus();}),next=button('Next results',()=>{interacted=true;page++;draw();pager.lastChild.focus();});previous.disabled=page===0;next.disabled=page>=pages-1;pager.append(previous,node('span','Page '+(page+1)+' of '+pages),next);}
  search.oninput=()=>{interacted=true;page=0;draw();};
  return value=>{
   if(report!==value){readSerial++;observed=null;rosterChoice.value='all';reading.textContent='';compare.disabled=false;}
   report=value;rows=report.rows;const counts=rows.reduce((a,r)=>(a[r.state]=(a[r.state]||0)+1,a),{});remaining.hidden=!(reviewRemaining && report.finished && report.id && counts['Not attempted']);
   const previousError=errorChoice.value;
   const errors=new Map();
   for(const row of rows)if(row.state==='Unconfirmed'&&row.error)errors.set(row.error,(errors.get(row.error)||0)+1);
   const allErrors=node('option','All errors');allErrors.value='';errorChoice.replaceChildren(allErrors);
   for(const [error,count] of [...errors].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]))){
     const option=node('option',count+' · '+error);option.value=error;errorChoice.append(option);
   }
   if(errors.has(previousError))errorChoice.value=previousError;
   compare.hidden=!(report.finished&&report.operator&&report.target&&counts.Unconfirmed&&services?.armada&&current);
   remaining.textContent='Review '+(counts['Not attempted']||0)+' unattempted assignments';
   if(report.finished&&!interacted)outcome=counts.Unconfirmed?'Unconfirmed':counts['Not attempted']?'Not attempted':'All';
   for(const [key,control] of outcomes){
     control.textContent=key==='All'?'All '+rows.length:(counts[key]||0)+' '+key.toLowerCase();
   }
   draw();};
 };
})();
