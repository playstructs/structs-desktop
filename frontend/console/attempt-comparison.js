/* The Lab comparison and the captured readings carried by a Matrix status message. */
(function(){
 'use strict';
  const failures=new Set(['chain_error','timeout','bridge_error','rate_limited','work_failure','block_quota','failed','settle_failed']);
  const outcomeNames={settle_failed:'Settlement failed',block_quota:'Block limit reached',success:'Accepted'};
  const outcomeLabel=value=>Object.hasOwn(outcomeNames,value)?outcomeNames[value]:String(value||'Unavailable').replaceAll('_',' ');
  const actionNames={'/structs.structs.MsgStructBuildComplete':'Complete Struct build'};
  const actionLabel=action=>Object.hasOwn(actionNames,action)?actionNames[action]:String(action||'Unknown action').replace(/^\/structs\.structs\.Msg/,'').replace(/([a-z])([A-Z])/g,'$1 $2');

 const recordedTime=ms=>Number.isFinite(ms)&&ms>0?new Date(ms).toLocaleString():null;
 function render(body,node,rows){
    const [first,second]=rows;
    const scope=['player_id','action'].some(key=>first[key]&&second[key]&&first[key]!==second[key])||
      (first.order?.id&&second.order?.id&&first.order.id!==second.order.id);
    if(scope)body.append(node('p','These records refer to different subjects, actions or Orders.','operation-exception'));
    const commonAction=first.action&&first.action===second.action;
    const commonOrder=first.order?.id&&first.order.id===second.order?.id;
    const commonSubject=first.player_id&&first.player_id===second.player_id;
    const context=[commonOrder&&first.order.name,commonAction&&actionLabel(first.action),commonSubject&&first.player_id].filter(Boolean);
    if(context.length)body.append(node('h3',context.join(' · ')));
    function comparisonTable(parent,fields){
      const table=node('table',null,'attempt-comparison'),head=node('thead'),header=node('tr'),values=node('tbody');
      for(const title of ['Record','First attempt','Second attempt']){
        const cell=node('th',title);cell.scope='col';header.append(cell);
      }
      for(const [title,get,omit] of fields){
        if(omit)continue;
        const pair=rows.map(get);
        if(pair.every(value=>value==null||value==='')&&['Submission accepted','Reason','Code','Hash'].includes(title))continue;
        const row=node('tr'),label=node('th',title);label.scope='row';row.append(label);
        pair.forEach((value,i)=>{
          const cell=node('td',value==null||value===''?'Not recorded':String(value));
          if(title==='Outcome'&&failures.has(rows[i].outcome))cell.className='operation-exception';
          row.append(cell);
        });
        values.append(row);
      }
      head.append(header);table.append(head,values);parent.append(table);return table;
    }
    const table=comparisonTable(body,[
      ['Outcome',r=>r.outcome&&outcomeLabel(r.outcome)],['Reason',r=>r.translated||r.raw_error],
      ['Subject',r=>r.player_id,commonSubject],['Order',r=>r.order?.name,commonOrder],
      ['Action',r=>r.action&&actionLabel(r.action),commonAction],['Attempt number',r=>r.attempt],
      ['Recorded',r=>recordedTime(r.ts_ms)],['Submission accepted',r=>recordedTime(r.accepted_at_ms)],
      ['Submission time',r=>Number.isFinite(r.duration_ms)?r.duration_ms.toLocaleString()+' ms':null]
    ]);
    const detail=node('details',null,'attempt-comparison-details');detail.append(node('summary','Technical details'));
    comparisonTable(detail,[['Code',r=>r.code],['Context',r=>r.context],['Hash',r=>r.tx_hash],['Local record',r=>r.record_id]]);
    body.append(detail);
    table.setAttribute('aria-label','Transaction attempt comparison');
    return table;
 }
 function capture(rows){
   const result=rows.map(row=>{
     const captured={player_id:row.player_id,ts_ms:row.ts_ms,outcome:row.outcome};
     for(const [key,value,limit] of [
       ['action',row.action,256],['order_name',row.order?.name,256],['order_id',row.order?.id,256],
       ['reason',row.translated||row.raw_error,1024],['context',row.context,256],['record_id',row.record_id,64]
     ]){
       if(typeof value!=='string'||!value)continue;
       const chars=Array.from(value);
       captured[key]=chars.length<=limit?value:chars.slice(0,limit-1).join('')+'…';
     }
     for(const key of ['accepted_at_ms','duration_ms','attempt','code']){
       if(Number.isFinite(row[key]))captured[key]=row[key];
     }
     if(/^[a-f0-9]{64}$/i.test(row.tx_hash||''))captured.tx_hash=row.tx_hash;
     return captured;
   });
   return result;
 }
 function valid(pair,ids){
   return Array.isArray(pair)&&pair.length===2&&pair.every(r=>
     /^(?:[0-6]|9|10|11)-\d{1,9}$/.test(r?.player_id)&&ids.includes(r.player_id)&&
     Number.isFinite(r.ts_ms)&&r.ts_ms>0&&r.ts_ms<=8.64e15&&typeof r.outcome==='string'&&!!r.outcome)&&
     ids.every(id=>pair.some(r=>r.player_id===id));
 }
 function disclosure(pair){
   const node=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
   const details=node('details',null,'shared-attempt-comparison');
   details.append(node('summary','Compare recorded attempts'),node('p','Captured on the sender’s device.','muted'));
   const rows=pair.map(r=>({...r,translated:r.reason,order:{id:r.order_id,name:r.order_name}}));
   render(details,node,rows);return details;
 }
 window.StructsAttemptComparison={capture,valid,disclosure,render,actionLabel,outcomeLabel,failures};
})();
