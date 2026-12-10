(function(){
 'use strict';
 window.ConsoleAssignmentReport=({host,node,button,services,current,reviewRemaining})=>{
  let rows=[],page=0,outcome='All',interacted=false;const size=50;
  const root=node('section',null,'assignment-report'),totals=node('div',null,'assignment-outcomes'),filters=node('div',null,'filters'),search=node('input'),range=node('p'),list=node('ol',null,'activity'),pager=node('div',null,'pagination');
  let report;
  const remaining=button('Review remaining assignments',()=>reviewRemaining(report));
  remaining.hidden=true;
  totals.setAttribute('role','group');totals.setAttribute('aria-label','Assignment outcome');
  const outcomes=new Map();
  for(const key of ['All','Unconfirmed','Not attempted','Confirmed']){
    const control=button('',()=>{interacted=true;outcome=key;page=0;draw();});
    outcomes.set(key,control);totals.append(control);
  }
  root.append(node('h3','Assignment results'),totals,remaining,filters,range,list,pager);host.append(root);
  search.type='search';search.placeholder='Player, request ID or error';search.setAttribute('aria-label','Find assignment result');
  filters.append(search);range.setAttribute('role','status');
  function resultItem(row){
   const item=node('li');
   item.append(node('strong',row.name+' · '+row.id+' — '+row.state));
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
   return item;
  }
  function draw(){
   for(const [key,control] of outcomes)control.setAttribute('aria-pressed',String(key===outcome));
   const q=search.value.trim().toLowerCase(),matches=rows.filter(r=>(outcome==='All'||r.state===outcome)&&[r.name,r.id,r.requestId,r.error].join(' ').toLowerCase().includes(q));
   const pages=Math.max(1,Math.ceil(matches.length/size));page=Math.min(page,pages-1);
   list.replaceChildren(...matches.slice(page*size,(page+1)*size).map(resultItem));
   list.start=page*size+1;range.textContent=matches.length?'Showing '+(page*size+1)+'–'+Math.min((page+1)*size,matches.length)+' of '+matches.length+' matching results':'No matching results';pager.replaceChildren();pager.hidden=pages<=1;if(pager.hidden)return;const previous=button('Previous results',()=>{interacted=true;page--;draw();pager.firstChild.focus();}),next=button('Next results',()=>{interacted=true;page++;draw();pager.lastChild.focus();});previous.disabled=page===0;next.disabled=page>=pages-1;pager.append(previous,node('span','Page '+(page+1)+' of '+pages),next);}
  search.oninput=()=>{interacted=true;page=0;draw();};
  return value=>{report=value;rows=report.rows;const counts=rows.reduce((a,r)=>(a[r.state]=(a[r.state]||0)+1,a),{});remaining.hidden=!(reviewRemaining && report.finished && report.id && counts['Not attempted']);
   remaining.textContent='Review '+(counts['Not attempted']||0)+' unattempted assignments';
   if(report.finished&&!interacted)outcome=counts.Unconfirmed?'Unconfirmed':counts['Not attempted']?'Not attempted':'All';
   for(const [key,control] of outcomes){
     control.textContent=key==='All'?'All '+rows.length:(counts[key]||0)+' '+key.toLowerCase();
   }
   draw();};
 };
})();
