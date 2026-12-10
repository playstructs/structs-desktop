(function(){
 'use strict';
 window.ConsoleLabOperations=({host,services,node,button,inspect,facts,current,routeHash=location.hash})=>{
  if(routeHash==='#lab/operations/agents')return window.ConsoleLabAgents({host,services,node,button,current});
  host.replaceChildren();let serial=0;const header=node('header',null,'workspace-header'),title=node('div');title.append(node('h1','Lab'),node('p','Operations · Order health and transaction attempts','muted'));header.append(title,button('Refresh',load));const work=node('section',null,'lab-worker-health'),transactions=node('section',null,'lab-attempts');host.append(header,work,transactions);
  const agents=node('a','Agent activity');agents.href='#lab/operations/agents';header.append(agents);
  const objectId=/^(?:[0-6]|9|10|11)-\d{1,9}$/;
  const playerRoute=/^#lab\/operations\/player\/(1-\d{1,9})$/.exec(routeHash);
  const orderRoute=/^#lab\/operations\/order\/([a-z][a-z0-9_]*)(?:\/subject\/((?:[0-6]|9|10|11)-\d{1,9}))?(\/issues)?$/.exec(routeHash);
  const orderId=orderRoute?.[1],subjectId=playerRoute?.[1]||orderRoute?.[2],issuesOnly=!!orderRoute?.[3];
  const orderPath=(order,subject,issues)=>'#lab/operations/order/'+order+(subject?'/subject/'+subject:'')+(issues?'/issues':'');
  let attemptQuery='',attemptOutcome='',attemptLimit=subjectId||orderId?200:50;
  if(subjectId||orderId)host.insertBefore(transactions,work);
  if(routeHash.startsWith('#lab/operations/')&&!orderRoute&&!playerRoute){
    header.querySelector('button').remove();
    const all=node('a','All transaction attempts');all.href='#lab/operations';
    transactions.append(node('p',routeHash.startsWith('#lab/operations/order/')?'Invalid Order link.':'Invalid subject link.'),all);return;
  }
  function table(parent,headers,rows){const scroll=node('div',null,'table-scroll');scroll.tabIndex=0;scroll.setAttribute('role','region');scroll.setAttribute('aria-label',headers[0]+' observations');const table=node('table'),head=node('thead'),row=node('tr'),body=node('tbody');headers.forEach(label=>{const th=node('th',label);th.scope='col';row.append(th);});head.append(row);rows.forEach(values=>{const tr=node('tr');values.forEach(value=>{const td=node('td');if(value?.nodeType)td.append(value);else td.textContent=value??'Unavailable';tr.append(td);});body.append(tr);});table.append(head,body);scroll.append(table);parent.append(scroll);}
  async function load(){const token=++serial;work.replaceChildren(node('h2','Order health'),node('p','Reading…'));transactions.replaceChildren(node('h2','Transaction attempts'),node('p','Reading…'));await Promise.allSettled([readWork(token),readTransactions(token)]);}
  function orderFeed(order){
    inspect(order.name+' activity',async(body,shown)=>{
      const destination=node('a','Open '+order.name+' in Armada');
      destination.href='#armada/orders/'+encodeURIComponent(order.id);
      const attempts=node('a','Transaction attempts in Lab');
      attempts.href='#lab/operations/order/'+order.id;
      attempts.onclick=()=>body.closest('dialog')?.close();
      const actions=node('div',null,'actions');actions.append(destination,attempts);
      const feed=node('section');body.append(actions,feed);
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
      work.replaceChildren(node('h2',subjectId?'Worker totals · all subjects · last hour':'Order health · last hour'));
      if(!data.loop_health.length){
        const empty=data.loop_health_error===null?'No loop runs recorded in the last hour.':'No health rows returned. The reading may be unavailable.';
        work.append(node('p',empty));return;
      }
      const workers=orderId?data.loop_health.filter(row=>row.orders?.some(order=>order.id===orderId)):data.loop_health;
      if(!workers.length){work.append(node('p','No worker health returned for this Order in the last hour.'));return;}
      const rows=[...workers].sort((a,b)=>Number(!!b.blocked_reason)-Number(!!a.blocked_reason)||b.errors-a.errors);
      table(work,['Worker','Runs','Actions','Errors','Unfinished','Blocked reason','Order activity'],rows.map(row=>{
        const feeds=node('div',null,'actions');
        for(const order of row.orders||[]){
          if(typeof order.name==='string'&&/^[a-z][a-z0-9_]*$/.test(order.id))feeds.append(button(order.name,()=>orderFeed(order)));
        }
        const blocker=node('div',row.blocked_reason||'None recorded',row.blocked_reason?'operation-exception':null);
        if(row.blocked_reason && Number.isFinite(row.blocked_at_ms)){
          const when=node('small',new Date(row.blocked_at_ms).toLocaleString());blocker.append(when);
        }
        const errors=row.errors>0?node('strong',String(row.errors),'operation-exception'):row.errors;
        return [row.loop,row.runs,row.actions,errors,row.unfinished_runs,blocker,feeds.childElementCount?feeds:'—'];
      }));
      work.append(node('p','Counts are per worker. Unfinished runs may still be working.','muted'));
    }catch(error){if(current()&&token===serial)work.replaceChildren(node('h2','Order health'),node('p','Health unavailable. '+(error.message||error)));}
  }
  async function readTransactions(token){
   try{
    let data=await services.transactionHistory(attemptLimit,subjectId,orderId,issuesOnly);
    if(!current()||token!==serial)return;
    if(data?.history_error||!Array.isArray(data?.history))throw Error(data?.history_error||'Attempt history was not returned.');
    if(orderId&&(data.order_scope?.id!==orderId||data.order_scope.issues_only!==issuesOnly||!data.order_scope.name))throw Error('The desktop service did not return the requested Order scope.');
    if(subjectId&&data.history.some(row=>row.player_id!==subjectId))throw Error('The desktop service returned attempts for a different subject.');
    transactions.replaceChildren(node('h2','Transaction attempts'));
    const controls=node('div',null,'actions'),results=node('section'),search=node('input'),outcome=node('select');
    search.title='Subject ID, Order, action, hash or error';search.type='search';search.placeholder='Search attempts';search.value=attemptQuery;
    search.setAttribute('aria-label','Search transaction attempts');outcome.setAttribute('aria-label','Transaction outcome');
    const all=node('option','All outcomes');all.value='';outcome.append(all);
    function updateOutcomes(){
      const values=new Set(data.history.map(r=>r.outcome).filter(Boolean));
      if(attemptOutcome)values.add(attemptOutcome);
      outcome.replaceChildren(all);
      for(const value of [...values].sort()){const option=node('option',value);option.value=value;outcome.append(option);}
      outcome.value=attemptOutcome;
    }
    if(playerRoute){
      const scope=node('p','Attempts for '+playerRoute[1]+' · '),allPlayers=node('a','All players');
      allPlayers.href='#lab/operations';scope.append(allPlayers);transactions.append(scope);
    }
    if(orderId){
      const orderName=data.order_scope.name;
      let scope;
      if(subjectId){
        transactions.querySelector('h2').textContent=orderName+' attempts for '+subjectId;
        const latest=data.history[0];
        scope=node('div',null,'attempt-scope');
        if(latest){
          const state=String(latest.outcome||'Unknown').replaceAll('_',' ');
          const stamp=Number(latest.ts_ms)>0?new Date(latest.ts_ms).toLocaleTimeString():null;
          scope.append(node('strong',(issuesOnly?'Latest failure or skip':'Latest attempt')+' · '+state),
            node('span',[stamp,'Last hour'].filter(Boolean).join(' · ')));
        }else scope.append(node('span','Last hour'));
      }else scope=node('p',orderName+' · Last hour · '+(issuesOnly?'Failed or skipped attempts':'All outcomes'));
      const switchView=node('a',issuesOnly?'Include successful attempts':'Show failures and skips');
      switchView.href=orderPath(orderId,subjectId,!issuesOnly);
      const order=node('a','Open '+data.order_scope.name+' in Armada');
      order.href='#armada/orders/'+orderId;
      const links=node('div',null,'actions');links.append(switchView,order);
      if(subjectId){
        const all=node('a','All subjects for '+data.order_scope.name);
        all.href=orderPath(orderId,null,issuesOnly);links.append(all);
      }
      transactions.append(scope,links);
    }
    updateOutcomes();controls.append(search,outcome);
    if(attemptLimit===50 && data.history.length>=50){
      const status=node('span');status.setAttribute('role','status');
      const expand=button('Search latest 200 attempts',async()=>{
        if(expand.getAttribute('aria-disabled')==='true')return;
        expand.setAttribute('aria-disabled','true');status.textContent='Reading attempts…';
        try{
          const more=await services.transactionHistory(200);
          if(!current()||token!==serial)return;
          if(more?.history_error||!Array.isArray(more?.history))throw Error(more?.history_error||'Attempt history was not returned.');
          attemptLimit=200;data=more;updateOutcomes();draw();
          if(document.activeElement===expand)search.focus();
          expand.remove();status.remove();
        }catch(error){
          if(!current()||token!==serial)return;
          expand.removeAttribute('aria-disabled');
          status.textContent='Could not load more attempts. '+(error.message||error);
        }
      });
      controls.append(expand,status);
    }
    transactions.append(controls,results);
    function draw(){
      attemptQuery=search.value;attemptOutcome=outcome.value;
      const q=attemptQuery.trim().toLowerCase();
      const exactSubject=objectId.test(q);
      const rows=data.history.filter(r=>{
        if(attemptOutcome && r.outcome!==attemptOutcome)return false;
        if(exactSubject)return r.player_id===q;
        return [r.player_id,r.order?.name,r.action,r.context,r.tx_hash,r.raw_error,r.translated].join(' ').toLowerCase().includes(q);
      });
      results.replaceChildren(node('p',rows.length+' of '+data.history.length+' loaded attempts · latest '+attemptLimit,'muted'));
      if(!subjectId&&(orderId?objectId.test(q):/^1-\d{1,9}$/.test(q))){
        const history=node('a','Open transaction history for '+q);
        history.href=orderId?orderPath(orderId,q,issuesOnly):'#lab/operations/player/'+q;results.append(history);
      }
      if(!rows.length){
        if(orderId&&!data.history.length){
          results.append(node('p','No '+(issuesOnly?'failed or skipped attempts':'transaction attempts')+' recorded for '+(subjectId?subjectId+' under this Order':'this Order')+' in the last hour.'),
            button('Read Order activity',()=>orderFeed(data.order_scope)));
        }else results.append(node('p',data.history.length?'No recorded attempts match.':'No transaction attempts recorded.'));
        return;
      }
      const failed=new Set(['chain_error','timeout','bridge_error','rate_limited','work_failure','block_quota','failed']);
      table(results,['Time','Subject / action','Outcome','Attempt','Reason','Details'],rows.map(r=>{
        const player=r.player_id||'Subject unavailable',action=r.action||r.context||'Unknown action';
        const who=node('div',null,'attempt-player');who.append(node('strong',player),node('small',action));
        const order=orderId?data.order_scope:r.order;
        const knownOrder=order?.name&&/^[a-z][a-z0-9_]*$/.test(order.id);
        const subjectPath=knownOrder&&objectId.test(player)?orderPath(order.id,player,false):null;
        if(subjectPath&&subjectId!==player){
          const subject=node('a',player);subject.href=subjectPath;
          subject.setAttribute('aria-label',order.name+' attempts for '+player);who.firstChild.replaceWith(subject);
        }
        const outcomeText=String(r.outcome||'Unavailable').replaceAll('_',' ');
        const result=node(failed.has(r.outcome)?'strong':'span',outcomeText,failed.has(r.outcome)?'operation-exception':null);
        const recorded=Number(r.ts_ms)>0?new Date(r.ts_ms):null;
        const open=button('Inspect',()=>inspect('Transaction attempt',(body,shown)=>{
          facts(body,[[/^1-\d+$/.test(r.player_id)?'Player':'Subject',r.player_id],['Action',r.action],['Context',r.context],['Attempt',r.attempt],['Outcome',r.outcome],['Hash',r.tx_hash],['Code',r.code],['Duration (ms)',r.duration_ms],['Recorded',recorded?.toLocaleString()]]);
          if(/^[a-f0-9]{64}$/i.test(r.tx_hash||'')){
            const receipt=node('section'),status=node('p');status.setAttribute('role','status');
            const read=button('Read chain receipt',async()=>{
              read.disabled=true;status.textContent='Reading chain receipt…';
              try{
                const data=await services.transactionReceipt(r.tx_hash);
                if(!current()||!shown())return;
                if(data?.hash?.toUpperCase()!==r.tx_hash.toUpperCase())throw Error('Transaction hash mismatch.');
                const fees=Array.isArray(data.fees)&&data.fees.every(f=>/^\d+$/.test(f?.amount)&&f.denom)
                  ?data.fees.map(f=>f.amount+' '+f.denom).join(' + ')||'No fee listed':'Unavailable';
                status.textContent='';read.remove();
                facts(receipt,[['Included at block',data.height],['Gas used',data.gas_used],['Signed fee',fees]]);
              }catch(error){if(current()&&shown()){read.disabled=false;status.textContent='Chain receipt unavailable. '+String(error.message||error);}}
            });
            receipt.append(read,status);body.append(receipt);
          }
          const links=node('div',null,'actions');
          function link(label,href){
            const a=node('a',label);a.href=href;a.onclick=()=>body.closest('dialog')?.close();links.append(a);
          }
          if(subjectPath&&(subjectId!==player||!orderId||issuesOnly))link(order.name+' attempts for '+player,subjectPath);
          if(objectId.test(player))link('Inspect '+player,'#lab/lookup/object/'+player);
          if(knownOrder)link('Open '+order.name+' in Armada','#armada/orders/'+order.id);
          if(links.childElementCount)body.append(links);
          if(r.translated)body.append(node('p',r.translated));
          if(r.raw_error){const detail=node('details');detail.append(node('summary','Raw error'),node('pre',r.raw_error));body.append(detail);}
          if(/^1-\d{1,9}$/.test(r.player_id))body.append(button('Recorded player activity',()=>window.ConsoleTrace({services,node,button,inspect,player:{player_id:r.player_id}})));
        }));
        open.setAttribute('aria-label',['Inspect',action,'for',player,'· attempt',r.attempt,recorded?.toLocaleString()].filter(v=>v!=null).join(' '));
        return [recorded?.toLocaleTimeString()||'Unavailable',who,result,r.attempt,r.translated||r.raw_error||'No error recorded',open];
      }));
    }search.oninput=outcome.onchange=draw;draw();
  }catch(error){if(current()&&token===serial)transactions.replaceChildren(node('h2','Transaction attempts'),node('p','History unavailable. '+(error.message||error)));}}
  load();
 };
})();
