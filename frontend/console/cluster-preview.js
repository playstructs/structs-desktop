(function(){
 'use strict';
 window.ConsoleClusterPreview=({operator,link,services,node,button,inspect,facts})=>inspect('Contribution work preview',(body,current)=>{
  let serial=0;
  async function load(){const token=++serial;body.replaceChildren(node('p','Reading candidate work…'));try{const data=await services.clusterPreview(operator,link.crew_id);if(!current()||token!==serial)return;body.replaceChildren(node('h3',link.name||link.crew_id),button('Refresh preview',load));body.append(node('p','Candidate assignments at the recorded block. This preview starts no work. Available machine slots, the percentage cap, contribution state and runtime checks can reduce what actually starts.','muted'));facts(body,[['Account',operator],['Contribution',link.crew_id],['Block',data.block],['Assignment epoch',data.epoch],['Members',data.members.length],['Rotation position (zero-based)',data.slot],['Ready tasks',data.ripe],['Candidate assignments',data.mine.length]]);
   if(!data.mine.length)body.append(node('p','No candidate assignments were returned for this contribution.'));
   else{const region=node('div',null,'table-scroll'),table=node('table'),head=node('thead'),row=node('tr'),rows=node('tbody');region.tabIndex=0;region.setAttribute('role','region');region.setAttribute('aria-label','Candidate Cluster assignments');for(const label of ['Owner','Object','Task','Cycle start','Difficulty target']){const th=node('th',label);th.scope='col';row.append(th);}head.append(row);for(const task of data.mine){const tr=node('tr');for(const [value,object] of [[task.owner_player,true],[task.object_id,true],[task.task,false],[task.block_start,false],[task.difficulty_target,false]]){const td=node('td');if(object&&/^(?:1|5|9)-\d{1,9}$/.test(value||'')){const a=node('a',value);a.href='#lab/lookup/object/'+value;a.onclick=()=>body.closest('dialog')?.close();td.append(a);}else td.textContent=value??'Unavailable';tr.append(td);}rows.append(tr);}table.append(head,rows);region.append(table);body.append(region);}
   const members=node('details'),list=node('ul');members.append(node('summary','Assignment members'));data.members.forEach(id=>list.append(node('li',id)));members.append(list);body.append(members);
  }catch(error){if(current()&&token===serial)body.replaceChildren(node('p','Preview unavailable. '+String(error.message||error)),button('Retry preview',load));}}
  load();
 });
})();
