(function(){
 'use strict';
 window.ConsoleAssignmentReport=({host,node,button,services,current,reviewRemaining,origin,running=false,behaviourName=id=>id})=>{
  let rows=[],page=0,outcome='All',interacted=false;const size=50;
  const root=node('section',null,'assignment-report'),totals=node('div',null,'assignment-outcomes'),filters=node('div',null,'filters'),search=node('input'),range=node('p'),list=node('ol',null,'activity'),pager=node('div',null,'pagination');
  let report,observed=null,readSerial=0,firstReading=true;
  const displayState=row=>running&&report.finished===false&&row.state==='Unconfirmed'&&
    Number.isFinite(row.preparedAt)&&!Number.isFinite(row.settledAt)?'Awaiting acknowledgement':row.state;
  const isOrigin=row=>origin&&row.id===origin.player&&row.requestId===origin.requestId;
  const title=node('h3','Assignment results'),captured=node('p',null,'muted');
  const reading=node('p',null,'muted');
  reading.setAttribute('role','status');
  const compare=button('Check current assignments',async()=>{
    if(compare.disabled||compare.hidden||!current())return;
    const request=++readSerial,batch=report;
    compare.disabled=true;reading.textContent='Reading assigned Behaviours…';
    try{
      const registry=await services.currentAssignments(batch.operator);
      if(request!==readSerial||!current()||!host.contains(root))return;
      const assignments=new Map(registry.map(entry=>[entry.player_id,entry]));
      observed=new Map();
      const counts={matching:0,other:0,default:0,missing:0};
      for(const row of batch.rows){
        if(row.state!=='Confirmed'&&row.state!=='Unconfirmed')continue;
        const entry=assignments.get(row.id);
        let bucket='missing',label='Unavailable';
        if(typeof entry?.profile==='string'&&entry.profile){
          label=behaviourName(entry.profile);
          bucket=entry.profile===batch.target?'matching':'other';
        }else if(entry?.profile===null){
          label=entry.role?'Role default ('+behaviourName(entry.role)+')':'Role default';
          bucket='default';
        }
        observed.set(row.id,{bucket,label});
        counts[bucket]++;
      }
      reading.textContent='Checked '+new Date().toLocaleTimeString()+' · '+counts.matching+' on '+behaviourName(batch.target)+
        ' · '+counts.other+' on another Behaviour · '+counts.default+' using role default · '+counts.missing+' unavailable.';
      draw();
    }catch(error){
      if(request===readSerial&&current()&&host.contains(root)){
        observed=null;rosterChoice.value='all';
        reading.textContent='Assignment comparison unavailable. '+String(error.message||error);draw();
      }
    }finally{if(request===readSerial)compare.disabled=false;}
  });
  compare.hidden=true;
  let remainingIds=[],totalUnattempted=0;
  const remaining=button('Review remaining assignments',()=>{
    if(remainingIds.length)reviewRemaining(report,remainingIds);
  });
  remaining.hidden=true;
  totals.setAttribute('role','group');totals.setAttribute('aria-label','Assignment outcome');
  const outcomes=new Map();
  for(const key of ['All','Awaiting acknowledgement','Unconfirmed','Not attempted','Confirmed']){
    const control=button('',()=>{interacted=true;outcome=key;page=0;draw();});
    outcomes.set(key,control);totals.append(control);
  }
  root.append(title,captured,totals,compare,reading,filters,remaining,range,list,pager);host.append(root);
  search.type='search';search.placeholder='Name, player IDs, request or error';search.setAttribute('aria-label','Find assignment result');
  search.title='Find a player, request or error, or paste multiple player IDs.';
  search.onpaste=event=>{
    const pasted=event.clipboardData?.getData('text/plain');
    if(!pasted||!/[\r\n]/.test(pasted))return;
    event.preventDefault();
    search.setRangeText(pasted.replace(/[\r\n]+/g,' '),search.selectionStart,search.selectionEnd,'end');
    search.dispatchEvent(new Event('input',{bubbles:true}));
  };
  const absent=node('details'),absentTitle=node('summary'),absentIds=node('p');
  absent.append(absentTitle,absentIds);absent.hidden=true;range.after(absent);
  const rosterFilter=node('label','Current assignment '),rosterChoice=node('select');
  for(const [value,label] of [['all','All readings'],['matching','On target Behaviour'],['other','On another Behaviour'],['default','Using role default'],['missing','Reading unavailable']]){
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
  root.dataset.workspaceCommands='';
  root.workspaceCommands=()=>{
    if(!report||!root.isConnected)return null;
    const batch=report,title='Assignment results',items=[];
    function offer(control,label,action){
      const available=()=>root.isConnected&&report===batch&&root.contains(control)&&!control.closest('[hidden]')&&!control.disabled&&(!current||current());
      if(!available())return;
      items.push({label,description:title,contextAction:true,run:()=>{
        if(!available())throw Error('Assignment results changed. Reopen Commands.');
        return ()=>{if(available()){control.focus();action?.();}};
      }});
    }
    offer(search,'Find assignment result');
    const unconfirmed=outcomes.get('Unconfirmed');
    if(outcome!=='Unconfirmed'&&rows.some(row=>displayState(row)==='Unconfirmed')){
      offer(unconfirmed,'Show unconfirmed assignments',()=>unconfirmed.click());
    }
    offer(errorChoice,'Filter assignments by reported error');
    const trace=matchingIds.length===1&&list.children.length===1&&list.querySelector('a[href^="#lab/lookup/request/"]');
    if(trace)offer(trace,'Trace assignment request · '+matchingIds[0],()=>trace.click());
    return {title,items};
  };
  function resultItem(row){
   const item=node('li');
   if(isOrigin(row)){
     item.classList.add('assignment-origin');item.setAttribute('aria-current','true');
     item.append(node('small','Traced request'));
   }
   const identity=node('div',null,'assignment-result-heading');
   const player=node(/^1-\d{1,9}$/.test(row.id)?'a':'strong',row.name+' · '+row.id);
   if(player.tagName==='A')player.href='#lab/lookup/object/'+row.id;
   const state=displayState(row);
   const outcomeLabel=node('strong',state);outcomeLabel.dataset.outcome=state;
   identity.append(player,outcomeLabel);item.append(identity);
   if(observed?.has(row.id))item.append(node('p','Current Behaviour · '+observed.get(row.id).label));
   if(row.error)item.append(node('p',row.error));
   const attempted=row.state==='Confirmed'||row.state==='Unconfirmed';
   if(attempted && row.requestId){
    item.append(node('small','Request '+row.requestId));
    const trace=node('a','Trace request in Lab');
    trace.href='#lab/lookup/request/'+encodeURIComponent(row.id)+'/'+encodeURIComponent(row.requestId);
    if(report.finished && services?.assignmentTrace && current){
     const details=node('details'),body=node('section');
     details.append(node('summary','Request trace'));
     if(Number.isFinite(row.preparedAt)){
      const localTime=ms=>new Date(ms).toLocaleString();
      details.append(node('p','Prepared '+localTime(row.preparedAt)));
      if(Number.isFinite(row.settledAt))details.append(node('p',(row.state==='Confirmed'?'Acknowledged ':'Error observed ')+localTime(row.settledAt)));
     }
     if(row.state==='Confirmed'&&!isOrigin(row))details.append(trace);
     details.append(body);
     details.ontoggle=()=>{
      if(!details.open||body.childNodes.length||!current())return;
      window.ConsoleRequestTrace({host:body,node,button,services,player:row.id,requestId:row.requestId,current:()=>current()&&root.contains(details)});
     };
     item.append(details);
     if(row.state==='Unconfirmed'&&!isOrigin(row))item.append(trace);
    }else if(!isOrigin(row))item.append(trace);
   }else if(attempted && /^1-\d{1,9}$/.test(row.id)){
    const activity=node('a','View player activity');
    activity.href='#armada/trace/'+row.id;
    item.append(node('small','No request ID recorded.'),activity);
   }
   return item;
  }
  const pageChoice=node('select');
  pageChoice.setAttribute('aria-label','Assignment results page');
  const previous=button('Previous results',()=>move(page-1,previous));
  const next=button('Next results',()=>move(page+1,next));
  pageChoice.onchange=()=>move(Number(pageChoice.value),pageChoice);
  pager.append(previous,pageChoice,next);
  function move(index,control){
   interacted=true;page=index;draw();
   (control.disabled?pageChoice:control).focus();
  }
  function draw(){
   for(const [key,control] of outcomes)control.setAttribute('aria-pressed',String(key===outcome));
   rosterFilter.hidden=!observed||outcome==='Not attempted';
   const firstError=errorChoice.options[1];
   const canNarrowByError=firstError&&rows.some(row=>
     (outcome==='All'||displayState(row)==='Unconfirmed')&&(displayState(row)!=='Unconfirmed'||(row.error||'')!==firstError.value));
   errorFilter.hidden=!['All','Unconfirmed'].includes(outcome)||!canNarrowByError;
   const q=search.value.trim().toLowerCase();
   const tokens=q.split(/[\s,]+/).filter(Boolean);
   const playerIds=tokens.length&&tokens.every(token=>/^1-\d{1,9}$/.test(token))?new Set(tokens):null;
   const matches=rows.filter(row=>{
     if(!errorFilter.hidden&&errorChoice.selectedIndex>0&&(displayState(row)!=='Unconfirmed'||(row.error||'')!==errorChoice.value))return false;
     if(outcome!=='All'&&displayState(row)!==outcome)return false;
     if(!rosterFilter.hidden&&rosterChoice.value!=='all'){
       if(observed.get(row.id)?.bucket!==rosterChoice.value)return false;
     }
     return playerIds?playerIds.has(row.id):[row.name,row.id,row.requestId,row.error].join(' ').toLowerCase().includes(q);
   });
   const missing=new Set(playerIds||[]);
   if(missing.size)for(const row of rows)missing.delete(row.id);
   absent.hidden=!missing.size;
   if(!missing.size)absent.open=false;
   absentTitle.textContent=missing.size+(missing.size===1?' player ID is':' player IDs are')+' absent from this batch';
   absentIds.textContent=[...missing].join(', ');
   const originIndex=origin?matches.findIndex(isOrigin):-1;
   if(originIndex>0)matches.unshift(matches.splice(originIndex,1)[0]);
   matchingIds=[...new Set(matches.map(row=>row.id).filter(id=>/^1-\d{1,9}$/.test(id)))];
   remainingIds=matches.filter(row=>row.state==='Not attempted').map(row=>row.id);
   remaining.hidden=!(reviewRemaining&&report.finished&&report.id&&remainingIds.length);
   const filtered=remainingIds.length!==totalUnattempted;
   remaining.textContent='Review '+remainingIds.length.toLocaleString()+(filtered?' matching':'')+
     (remainingIds.length===1?' unattempted assignment':' unattempted assignments');
   copy.hidden=!report.finished;copy.disabled=!matchingIds.length;
   copyStatus.textContent='';manual.hidden=true;manual.value='';

   const pages=Math.max(1,Math.ceil(matches.length/size));page=Math.min(page,pages-1);
   list.replaceChildren(...matches.slice(page*size,(page+1)*size).map(resultItem));
   list.start=page*size+1;
   range.textContent=matches.length?'Showing '+list.start+'–'+Math.min((page+1)*size,matches.length)+' of '+matches.length+' matching results':'No matching results';
   pager.hidden=pages<=1;
   if(pager.hidden)return;
   pageChoice.replaceChildren();
   for(let i=0;i<pages;i++){
     const option=node('option',(i*size+1)+'–'+Math.min((i+1)*size,matches.length)+' of '+matches.length);
     option.value=String(i);pageChoice.append(option);
   }
   pageChoice.value=String(page);previous.disabled=page===0;next.disabled=page===pages-1;
  }
  search.oninput=()=>{interacted=true;page=0;draw();};
  return value=>{
   if(report!==value){readSerial++;observed=null;rosterChoice.value='all';reading.textContent='';compare.disabled=false;}
   report=value;
   title.textContent=report.target?'Requested Behaviour · '+behaviourName(report.target):'Assignment results';
   captured.hidden=!Number.isFinite(report.at);
   captured.textContent=captured.hidden?'':new Date(report.at).toLocaleString()+' · '+report.rows.length+(report.rows.length===1?' Replicant':' Replicants');
   rows=report.rows;const counts={};
   for(const row of rows){const state=displayState(row);counts[state]=(counts[state]||0)+1;}
   if(outcome==='Awaiting acknowledgement'&&!counts[outcome])outcome=counts.Unconfirmed?'Unconfirmed':'All';
   totalUnattempted=counts['Not attempted']||0;
   const previousError=errorChoice.selectedIndex>0?errorChoice.value:null;
   const errors=new Map();
   for(const row of rows)if(displayState(row)==='Unconfirmed'){
     const error=row.error||'';errors.set(error,(errors.get(error)||0)+1);
   }
   const allErrors=node('option','All errors');allErrors.value='';errorChoice.replaceChildren(allErrors);
   for(const [error,count] of [...errors].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]))){
     const option=node('option',count+' · '+(error||'No error recorded'));option.value=error;errorChoice.append(option);
     if(error===previousError)option.selected=true;
   }
   compare.hidden=!(report.finished&&report.operator&&report.target&&(counts.Unconfirmed||counts.Confirmed)&&services?.currentAssignments&&current);
   if(origin&&!report.finished){captured.hidden=false;captured.textContent=[captured.textContent,'Completion not recorded'].filter(Boolean).join(' · ');}
   const traced=firstReading&&origin?rows.find(isOrigin):null;
   firstReading=false;
   if(traced){outcome=traced.state;interacted=true;}
   else if(report.finished&&!interacted)outcome=counts.Unconfirmed?'Unconfirmed':counts['Not attempted']?'Not attempted':'All';
   for(const [key,control] of outcomes){
     control.hidden=key==='Awaiting acknowledgement'&&!counts[key];
     control.textContent=key==='All'?'All '+rows.length:(counts[key]||0)+' '+key.toLowerCase();
   }
   draw();};
 };
})();
