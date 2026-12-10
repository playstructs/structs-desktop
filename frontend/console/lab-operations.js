(function(){
 'use strict';
 window.ConsoleLabOperations=({host,services,node,button,inspect,facts,current})=>{
  host.replaceChildren();let serial=0;const header=node('header',null,'workspace-header'),title=node('div');title.append(node('h1','Lab'),node('p','Operations · Order health and transaction attempts','muted'));header.append(title,button('Refresh',load));const work=node('section'),transactions=node('section');host.append(header,work,transactions);
  function table(parent,headers,rows){const scroll=node('div',null,'table-scroll');scroll.tabIndex=0;scroll.setAttribute('role','region');scroll.setAttribute('aria-label',headers[0]+' observations');const table=node('table'),head=node('thead'),row=node('tr'),body=node('tbody');headers.forEach(label=>{const th=node('th',label);th.scope='col';row.append(th);});head.append(row);rows.forEach(values=>{const tr=node('tr');values.forEach(value=>{const td=node('td');if(value?.nodeType)td.append(value);else td.textContent=value??'Unavailable';tr.append(td);});body.append(tr);});table.append(head,body);scroll.append(table);parent.append(scroll);}
  async function load(){const token=++serial;work.replaceChildren(node('h2','Order health'),node('p','Reading…'));transactions.replaceChildren(node('h2','Transaction attempts'),node('p','Reading…'));await Promise.allSettled([readWork(token),readTransactions(token)]);}
  function orderFeed(order){
    inspect(order.name+' activity',async(body,shown)=>{
      const destination=node('a','Open '+order.name+' in Armada');
      destination.href='#armada/orders/'+encodeURIComponent(order.id);
      const feed=node('section');body.append(destination,feed);
      feed.append(node('p','Reading Order activity…'));
      try{
        const data=await services.orderActivity(order.name);
        if(!current()||!shown())return;
        if(data?.error||!Array.isArray(data?.lines))throw Error(data?.error||'No feed was returned.');
        feed.replaceChildren(node('p','Up to 100 feed entries for '+order.name+'.','muted'));
        window.ConsoleExecutionList({node,body:feed,lines:data.lines});
      }catch(error){if(current()&&shown())feed.replaceChildren(node('p','Activity unavailable. '+(error.message||error)));}
    });
  }
  async function readWork(token){
    try{
      const data=await services.operations();
      if(!current()||token!==serial)return;
      if(data?.loop_health_error||!Array.isArray(data?.loop_health))throw Error(data?.loop_health_error||'Order health was not returned.');
      work.replaceChildren(node('h2','Order health · last hour'));
      if(!data.loop_health.length){
        const empty=data.loop_health_error===null?'No loop runs recorded in the last hour.':'No health rows returned. The reading may be unavailable.';
        work.append(node('p',empty));return;
      }
      const rows=[...data.loop_health].sort((a,b)=>Number(!!b.blocked_reason)-Number(!!a.blocked_reason)||b.errors-a.errors);
      table(work,['Worker','Runs','Actions','Errors','Unfinished','Blocked reason','Order activity'],rows.map(row=>{
        const feeds=node('div',null,'actions');
        for(const order of row.orders||[]){
          if(typeof order.name==='string'&&/^[a-z][a-z0-9_]*$/.test(order.id))feeds.append(button(order.name,()=>orderFeed(order)));
        }
        const blocker=node('div',row.blocked_reason||'None recorded');
        if(row.blocked_reason && Number.isFinite(row.blocked_at_ms)){
          const when=node('small',new Date(row.blocked_at_ms).toLocaleString());blocker.append(when);
        }
        return [row.loop,row.runs,row.actions,row.errors,row.unfinished_runs,blocker,feeds.childElementCount?feeds:'—'];
      }));
      work.append(node('p','Counts are per worker. Unfinished runs may still be working.','muted'));
    }catch(error){if(current()&&token===serial)work.replaceChildren(node('h2','Order health'),node('p','Health unavailable. '+(error.message||error)));}
  }
  async function readTransactions(token){try{const data=await services.transactionSnapshot();if(!current()||token!==serial)return;transactions.replaceChildren(node('h2','Transaction attempts'));if(data?.queue_error)transactions.append(node('p','Signing queue unavailable. '+data.queue_error));if(data?.history_error)throw Error(data.history_error);if(!Array.isArray(data?.history))throw Error('Attempt history was not returned.');transactions.append(node('p','Latest 50 recorded attempts. Multiple attempts can belong to one transaction.','muted'));const search=node('input'),outcome=node('select');search.type='search';search.placeholder='Player, action, hash or error';search.setAttribute('aria-label','Search transaction attempts');outcome.setAttribute('aria-label','Transaction outcome');const all=node('option','All outcomes');all.value='';outcome.append(all);[...new Set(data.history.map(r=>r.outcome).filter(Boolean))].sort().forEach(value=>{const option=node('option',value);option.value=value;outcome.append(option);});const controls=node('div',null,'actions'),results=node('section');controls.append(search,outcome);transactions.append(controls,results);
   function draw(){const q=search.value.toLowerCase().trim(),rows=data.history.filter(r=>(!outcome.value||r.outcome===outcome.value)&&[r.player_id,r.action,r.context,r.tx_hash,r.raw_error,r.translated].join(' ').toLowerCase().includes(q));results.replaceChildren(node('p',rows.length+' matching attempts'));if(!rows.length){results.append(node('p','No recorded attempts match.'));return;}table(results,['Time','Player / action','Outcome','Attempt','Reason',''],rows.map(r=>{const who=node('div');who.append(node('strong',r.player_id||'Unknown player'),node('small',r.action||r.context));return [Number(r.ts_ms)>0?new Date(r.ts_ms).toLocaleTimeString():'Unavailable',who,r.outcome,r.attempt,r.translated||r.raw_error||'No error recorded',button('Inspect',()=>inspect('Transaction attempt',(body)=>{facts(body,[['Player',r.player_id],['Action',r.action],['Context',r.context],['Attempt',r.attempt],['Outcome',r.outcome],['Hash',r.tx_hash],['Code',r.code],['Duration (ms)',r.duration_ms],['Recorded',r.ts_ms?new Date(r.ts_ms).toLocaleString():null]]);if(r.translated)body.append(node('p',r.translated));if(r.raw_error){const details=node('details');details.append(node('summary','Raw error'),node('pre',r.raw_error));body.append(details);}if(r.player_id)body.append(button('Recorded player activity',()=>window.ConsoleTrace({services,node,button,inspect,player:{player_id:r.player_id}})));}))];}));}search.oninput=outcome.onchange=draw;draw();
  }catch(error){if(current()&&token===serial)transactions.replaceChildren(node('h2','Transaction attempts'),node('p','History unavailable. '+(error.message||error)));}}
  load();
 };
})();
