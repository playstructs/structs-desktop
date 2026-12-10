(function(){
 'use strict';
 window.ConsoleAssignmentReport=({host,node,button,services,current,reviewRemaining})=>{
  let rows=[],page=0;const size=50;
  const root=node('section',null,'assignment-report'),totals=node('p'),filters=node('div',null,'filters'),search=node('input'),state=node('select'),range=node('p'),list=node('ol',null,'activity'),pager=node('div',null,'pagination');
  let report;
  const remaining=button('Review remaining assignments',()=>reviewRemaining(report));
  remaining.hidden=true;
  totals.setAttribute('role','status');
  root.append(node('h3','Assignment results'),totals,remaining,filters,range,list,pager);host.append(root);search.type='search';search.placeholder='Player, request ID or error';search.setAttribute('aria-label','Find assignment result');state.setAttribute('aria-label','Assignment outcome');for(const value of ['All','Unconfirmed','Not attempted','Confirmed']){const option=node('option',value);option.value=value;state.append(option);}filters.append(search,state);range.setAttribute('role','status');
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
   const q=search.value.trim().toLowerCase(),matches=rows.filter(r=>(state.value==='All'||r.state===state.value)&&[r.name,r.id,r.requestId,r.error].join(' ').toLowerCase().includes(q));
   const pages=Math.max(1,Math.ceil(matches.length/size));page=Math.min(page,pages-1);
   list.replaceChildren(...matches.slice(page*size,(page+1)*size).map(resultItem));
   list.start=page*size+1;range.textContent=matches.length?'Showing '+(page*size+1)+'–'+Math.min((page+1)*size,matches.length)+' of '+matches.length+' matching results':'No matching results';pager.replaceChildren();const previous=button('Previous results',()=>{page--;draw();pager.firstChild.focus();}),next=button('Next results',()=>{page++;draw();pager.lastChild.focus();});previous.disabled=page===0;next.disabled=page>=pages-1;pager.append(previous,node('span','Page '+(page+1)+' of '+pages),next);}
  search.oninput=state.onchange=()=>{page=0;draw();};
  return value=>{report=value;rows=report.rows;const counts=rows.reduce((a,r)=>(a[r.state]=(a[r.state]||0)+1,a),{});remaining.hidden=!(reviewRemaining && report.finished && report.id && counts['Not attempted']);
   remaining.textContent='Review '+(counts['Not attempted']||0)+' unattempted assignments';
   totals.textContent=(counts.Confirmed||0)+' confirmed · '+(counts.Unconfirmed||0)+' unconfirmed · '+(counts['Not attempted']||0)+' not attempted';draw();};
 };
})();
