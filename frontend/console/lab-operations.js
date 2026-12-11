(function(){
 'use strict';
  const objectId=/^(?:[0-6]|9|10|11)-\d{1,9}$/;
  const orderPath=(order,subject,issues)=>'#lab/operations/order/'+order+(subject?'/subject/'+subject:'')+(issues?'/issues':'');
  const failures=new Set(['chain_error','timeout','bridge_error','rate_limited','work_failure','block_quota','failed','settle_failed']);
  const outcomeNames={settle_failed:'Settlement failed',block_quota:'Block limit reached',success:'Accepted'};
  const outcomeLabel=value=>outcomeNames[value]||String(value||'Unavailable').replaceAll('_',' ');
  const actionNames={'/structs.structs.MsgStructBuildComplete':'Complete Struct build'};
  const actionLabel=action=>actionNames[action]||String(action||'Unknown action').replace(/^\/structs\.structs\.Msg/,'').replace(/([a-z])([A-Z])/g,'$1 $2');
 let pendingComparison=null;
 function recordedTime(ms){
   return Number.isFinite(ms)&&ms>0?new Date(ms).toLocaleString():null;
 }
 function createInspector({services,node,button,inspect,facts,current,orderId,subjectId,issuesOnly,startComparison}) {
  function compare(first,second,back){
    const rows=[first,second];
    inspect('Compare transaction attempts',(body,shown)=>{
      if(back)body.append(button('Back to earlier attempt',back));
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
      const actions=node('div',null,'actions');
      rows.forEach((row,i)=>actions.append(button(i?'Inspect second attempt':'Inspect first attempt',()=>{
        if(current()&&shown())inspectAttempt(row,row.order,()=>compare(first,second,back),'Back to comparison');
      })));
      if(window.ConsoleShareReference&&rows.every(row=>objectId.test(row.player_id))){
        const clip=(value,max)=>value.length>max?value.slice(0,max-1)+'…':value;
        const note=rows.map(row=>{
          const at=recordedTime(row.ts_ms)?new Date(row.ts_ms).toISOString():'Time unavailable';
          const action=[row.order?.name,actionLabel(row.action||row.context)].filter(Boolean).join(' / ');
          return [at,row.player_id,clip(action,46),clip(outcomeLabel(row.outcome),30)].join(' · ');
        }).join('\n');
        actions.append(button('Draft outcomes in Comms',()=>{
          if(current()&&shown())window.ConsoleShareReference({id:first.player_id,name:'Transaction outcomes',
            relatedIds:first.player_id===second.player_id?[]:[second.player_id],note,node,button,services,inspect});
        }));
      }
      body.append(actions);
      table.setAttribute('aria-label','Transaction attempt comparison');table.tabIndex=-1;table.focus();
    });
  }
  function inspectAttempt(r,order,back,backLabel='Back to earlier attempt'){
    const player=r.player_id,knownOrder=order?.name&&/^[a-z][a-z0-9_]*$/.test(order.id);
    const recorded=Number(r.ts_ms)>0?new Date(r.ts_ms):null;
    inspect('Transaction attempt',(body,shown)=>{
      const active=()=>current()&&shown();
      if(back)body.append(button(backLabel,back));
      const heading=node('h3',actionLabel(r.action||r.context));heading.title=r.action||'';
      heading.tabIndex=-1;body.append(heading);
      const state=node('p',outcomeLabel(r.outcome),failures.has(r.outcome)?'operation-exception':null);
      body.append(state);
      if(r.translated&&r.translated!==r.raw_error)body.append(node('p',r.translated));
      else if(r.raw_error&&r.outcome!=='block_quota')body.append(node('p',r.raw_error));
      else if(r.outcome==='block_quota')body.append(node('p','The chain reached a transaction limit for this block.'));
      if(r.outcome==='settle_failed'&&Number(r.accepted_at_ms)>0){
        const history=node('ol',null,'attempt-lifecycle');
        history.setAttribute('aria-label','Transaction lifecycle');
        for(const [label,when] of [['Submission accepted',new Date(r.accepted_at_ms)],['Settlement failed',recorded]]){
          const step=node('li');step.append(node('strong',label));if(when)step.append(node('time',when.toLocaleString()));history.append(step);
        }
        body.append(history);
      }
      const followSlot=node('div');body.append(followSlot);
      const metadata=[['Subject',player]];
      if(knownOrder)metadata.push(['Order',order.name]);
      for(const [label,value] of [['Context',r.context],['Attempt',r.attempt],['Code',r.code],['Submission time',Number.isFinite(r.duration_ms)?(r.duration_ms<1000?Math.round(r.duration_ms)+' ms':(r.duration_ms/1000).toLocaleString(undefined,{maximumFractionDigits:2})+' s'):null],['Recorded',recorded?.toLocaleString()],['Local record',r.record_id],['Hash',r.tx_hash]]){
        if(value!=null&&value!=='')metadata.push([label,value]);
      }
      facts(body,metadata);
      if(r.raw_error){const detail=node('details');detail.append(node('summary','Raw error'),node('pre',r.raw_error));body.append(detail);}
      if(/^[a-f0-9]{64}$/i.test(r.tx_hash||'')){
        const receipt=node('section'),status=node('p');status.setAttribute('role','status');
        const read=button('Read chain receipt',async()=>{
          read.disabled=true;status.textContent='Reading chain receipt…';
          try{
            const data=await services.transactionReceipt(r.tx_hash);
            if(!active())return;
            if(data?.hash?.toUpperCase()!==r.tx_hash.toUpperCase())throw Error('Transaction hash mismatch.');
            const fees=Array.isArray(data.fees)&&data.fees.every(f=>/^\d+$/.test(f?.amount)&&f.denom)
              ?data.fees.map(f=>f.amount+' '+f.denom).join(' + ')||'No fee listed':'Unavailable';
            status.textContent='';read.remove();receipt.prepend(node('h4','Chain receipt'));
            const fields=[['Included at block',data.height],['Gas used',data.gas_used],['Signed fee',fees]];
            if(Number.isInteger(data.code))fields.unshift(['Chain result',data.code===0?'Succeeded':'Failed · '+[data.codespace,'code '+data.code].filter(Boolean).join(' · ')]);
            facts(receipt,fields);
            if(data.code&&data.error)receipt.append(node('p',data.error,'operation-exception'));
            if(Array.isArray(data.messages)&&data.messages.length){
              const messages=node('ol',null,'receipt-messages');
              for(const msg of data.messages){
                const item=node('li'),type=msg.type||'Unknown message';
                const name=node('strong',type.startsWith('/structs.structs.Msg')?actionLabel(type):type.split('.').pop());name.title=type;item.append(name);
                const actor=msg.identity;
                if(actor?.address){
                  const line=node('div');line.append(node('span',(actor.label||'Address')+' '));
                  if(/^1-\d{1,9}$/.test(actor.player_id)){
                    const link=node('a',[actor.name,actor.player_id].filter((v,i)=>v&&(i===1||v!==actor.player_id)).join(' · '));
                    link.href='#lab/lookup/object/'+actor.player_id;link.onclick=()=>body.closest('dialog')?.close();line.append(link);
                  }
                  line.append(node('code',actor.address));item.append(line);
                }
                messages.append(item);
              }
              receipt.append(node('h4','Transaction messages'),messages);
            }
          }catch(error){if(active()){read.disabled=false;status.textContent='Chain receipt unavailable. '+String(error.message||error);}}
        });
        receipt.append(read,status);body.append(receipt);
      }
      if(knownOrder&&objectId.test(player)&&recorded&&/^\d+$/.test(r.record_id||'')&&(failures.has(r.outcome)||r.outcome==='skipped')){
        const follow=node('section',null,'attempt-followup-panel'),status=node('p');status.setAttribute('role','status');
        const read=button('Retry history',async()=>{
          read.hidden=true;status.textContent='Reading '+order.name+' attempts for '+player+'…';
          try{
            const data=await services.attemptFollowups(r.record_id,Math.trunc(r.ts_ms));
            if(!active())return;
            if(data?.record_id!==r.record_id||data.recorded_ms!==Math.trunc(r.ts_ms)||data.order!==order.id||data.subject!==player||
                data.action!==r.action||!Array.isArray(data.history)||data.history.some(row=>row.player_id!==player||
                  row.action!==r.action||row.order?.id!==order.id))
              throw Error('The requested history was unavailable.');
            const newer=data.history;
            status.textContent=newer.length?(data.more?'Showing the first five for this action and subject.':''):'No later attempt for this action and subject in recorded history.';
            const list=node('ol',null,'attempt-followups');
            for(const row of newer){
              const when=row.accepted_at_ms||row.ts_ms,seconds=Math.round(Math.abs(when-r.ts_ms)/1000);
              const elapsed=seconds<60?seconds+'s':seconds<3600?Math.round(seconds/60)+'m':Math.round(seconds/3600)+'h';
              const relative=when<r.ts_ms?' before failure was recorded':' later';
              const item=node('li'),label='Attempt '+row.attempt+' · '+outcomeLabel(row.outcome);
              const returnToFailure=()=>inspectAttempt(r,order,back,backLabel);
              const open=button(label,()=>inspectAttempt(row,order,returnToFailure));
              const time=node('time',elapsed+relative);time.title=new Date(when).toLocaleString();
              const compareLater=button('Compare',()=>compare({...r,order},row,returnToFailure),'text-button');
              compareLater.setAttribute('aria-label','Compare this failure or skip with '+label);
              item.append(open,time,compareLater);list.append(item);
            }
            if(newer.length)follow.append(list);
            read.remove();
          }catch(error){if(active()){read.hidden=false;status.textContent='History unavailable. '+String(error.message||error);}}
        });follow.append(node('h4','Later attempts'),status,read);followSlot.append(follow);read.click();
      }
      const links=node('div',null,'actions attempt-links');
      function link(label,href){const a=node('a',label);a.href=href;a.onclick=()=>body.closest('dialog')?.close();links.append(a);}
      if(knownOrder&&objectId.test(player)&&(subjectId!==player||!orderId||issuesOnly))link(order.name+' attempts for '+player,orderPath(order.id,player,false));
      if(objectId.test(player))link('Inspect '+player,'#lab/lookup/object/'+player);
      if(knownOrder)link('Open '+order.name+' in Armada','#armada/orders/'+order.id);
      if(startComparison&&r.record_id&&recorded)links.append(button('Compare with another attempt',()=>{
        if(active())startComparison({...r,order},body);
      }));
      if(links.childElementCount)body.append(links);
      if(/^1-\d{1,9}$/.test(player))body.append(button('Recorded player activity',()=>window.ConsoleTrace({services,node,button,inspect,player:{player_id:player}})));
      if(back)heading.focus();
    });
  }
  inspectAttempt.compare=compare;
  return inspectAttempt;
 }
 window.ConsoleAttempts={createInspector,actionLabel,outcomeLabel};
 window.ConsoleLabOperations=({host,services,node,button,inspect,facts,current,routeHash=location.hash,resultsCard})=>{
  if(routeHash==='#lab/operations/proofs'){
    host.replaceChildren();const back=node('a','Operations');back.href='#lab/operations';host.append(back);
    return window.ConsoleDeckProofs({host,card:{type:'tasks',title:'Proof queue'},services,node,button,current,inspect,facts});
  }
  if(routeHash==='#lab/operations/agents')return window.ConsoleLabAgents({host,services,node,button,current});
  host.replaceChildren();let serial=0;const header=node('header',null,'workspace-header'),title=node('div');title.append(node('h1','Lab'),node('p','Operations · Order health and transaction attempts','muted'));header.append(title,button('Refresh',load));const work=node('section',null,'lab-worker-health'),transactions=node('section',null,'lab-attempts');host.append(header,work,transactions);
  const agents=node('a','Agent activity');agents.href='#lab/operations/agents';header.append(agents);const proofs=node('a','Proof queue');proofs.href='#lab/operations/proofs';header.append(proofs);
  if(resultsCard){
    work.remove();title.replaceChildren(node('h3',resultsCard.title||'Transaction results'));
    if(resultsCard.params?.signer)title.append(node('p','Signer '+resultsCard.params.signer));
    agents.remove();proofs.remove();
  }
  const playerRoute=/^#lab\/operations\/player\/(1-\d{1,9})$/.exec(routeHash);
  const subjectRoute=/^#lab\/operations\/subject\/((?:[0-6]|9|10|11)-\d{1,9})$/.exec(routeHash);
  const orderRoute=/^#lab\/operations\/order\/([a-z][a-z0-9_]*)(?:\/subject\/((?:[0-6]|9|10|11)-\d{1,9}))?(\/issues)?$/.exec(routeHash);
  const orderId=orderRoute?.[1],subjectId=resultsCard?.params?.signer||playerRoute?.[1]||subjectRoute?.[1]||orderRoute?.[2],issuesOnly=!!orderRoute?.[3];
  const carried=!resultsCard&&pendingComparison?.route===routeHash?pendingComparison:null;
  let firstAttempt=carried?.first||null,showFirst=null;
  const inspectAttempt=createInspector({services,node,button,inspect,facts,current,orderId,subjectId,issuesOnly,
    startComparison:(row,body)=>{
      firstAttempt=row;
      const dialog=body.closest('dialog');
      if(dialog?.open)dialog.close();
      showFirst?.();
    }});

  let attemptQuery=carried?.query||'',attemptOutcome=carried?.outcome||(resultsCard?.params?.outcome==='failed'?'failures':resultsCard?.params?.outcome||''),attemptLimit=subjectId||orderId?200:50;
  if(!resultsCard&&(subjectId||orderId))host.insertBefore(transactions,work);
  if(routeHash.startsWith('#lab/operations/')&&!orderRoute&&!playerRoute&&!subjectRoute){
    header.querySelector('button').remove();
    const all=node('a','All transaction attempts');all.href='#lab/operations';
    transactions.append(node('p',routeHash.startsWith('#lab/operations/order/')?'Invalid Order link.':'Invalid subject link.'),all);return;
  }
  function table(parent,headers,rows){const scroll=node('div',null,'table-scroll');scroll.tabIndex=0;scroll.setAttribute('role','region');scroll.setAttribute('aria-label',headers[0]+' observations');const table=node('table'),head=node('thead'),row=node('tr'),body=node('tbody');headers.forEach(label=>{const th=node('th',label);th.scope='col';row.append(th);});head.append(row);rows.forEach(values=>{const tr=node('tr');values.forEach(value=>{const td=node('td');if(value?.nodeType)td.append(value);else td.textContent=value??'Unavailable';tr.append(td);});body.append(tr);});table.append(head,body);scroll.append(table);parent.append(scroll);}
  async function load(){
    const token=++serial;transactions.replaceChildren(node('h2','Transaction attempts'),node('p','Reading…'));
    if(resultsCard)return readTransactions(token);
    work.replaceChildren(node('h2','Order health'),node('p','Reading…'));
    await Promise.allSettled([readWork(token),readTransactions(token)]);
  }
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
    if(resultsCard)transactions.querySelector('h2').remove();
    const controls=node('div',null,'actions'),results=node('section'),search=node('input'),outcome=node('select');
    search.title='Subject ID, Order, action, hash or error';search.type='search';search.placeholder='Search attempts';search.value=attemptQuery;
    search.setAttribute('aria-label','Search transaction attempts');outcome.setAttribute('aria-label','Transaction outcome');
    const all=node('option','All outcomes');all.value='';outcome.append(all);
    function updateOutcomes(){
      const values=new Set(data.history.map(r=>r.outcome).filter(Boolean));
      if(attemptOutcome&&attemptOutcome!=='failures')values.add(attemptOutcome);
      outcome.replaceChildren(all);
      for(const value of [...values].sort()){const option=node('option',outcomeLabel(value));option.value=value;outcome.append(option);}
      if(resultsCard){
        const failed=node('option','All failures');failed.value='failures';outcome.append(failed);
      }
      outcome.value=attemptOutcome;
    }
    if(playerRoute||subjectRoute){
      const scope=node('p','Attempts for '+subjectId+' · '),allPlayers=node('a',playerRoute?'All players':'All subjects');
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
          const state=outcomeLabel(latest.outcome);
          const stamp=Number(latest.ts_ms)>0?new Date(latest.ts_ms).toLocaleTimeString():null;
          scope.append(node('strong',(issuesOnly?'Latest failure or skip':'Latest attempt')+' · '+state),
            node('span',[stamp,'Last hour'].filter(Boolean).join(' · ')));
        }else scope.append(node('span','Last hour'));
      }else scope=node('p',orderName+' · Last hour · '+(issuesOnly?'Failed or skipped attempts':'All outcomes'));
      const switchView=node('a',issuesOnly?'Include successful attempts':'Show failures and skips');
      switchView.href=orderPath(orderId,subjectId,!issuesOnly);
      switchView.onclick=event=>{
        if(!firstAttempt||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
        event.preventDefault();
        pendingComparison={route:switchView.hash,first:firstAttempt,query:attemptQuery,outcome:attemptOutcome};
        try{
          history.pushState(null,'',switchView.hash);
          window.dispatchEvent(new Event('hashchange'));
        }finally{pendingComparison=null;}
      };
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
    const comparing=node('div',null,'attempt-compare-controls'),selected=node('span');
    selected.setAttribute('role','status');
    const cancel=button('Cancel comparison',()=>{
      firstAttempt=null;draw();search.focus();
    });
    comparing.append(selected,cancel);
    transactions.append(controls,comparing,results);
    showFirst=()=>{if(current()&&token===serial){draw();cancel.focus();}};

    function draw(){
      attemptQuery=search.value;attemptOutcome=outcome.value;
      const q=attemptQuery.trim().toLowerCase();
      const exactSubject=objectId.test(q);
      const rows=data.history.filter(r=>{
        if(attemptOutcome==='failures'){if(r.outcome==='success'||r.outcome==='skipped')return false;}
        else if(attemptOutcome&&r.outcome!==attemptOutcome)return false;
        if(exactSubject)return r.player_id===q;
        return [r.player_id,r.order?.name,r.action,actionLabel(r.action),r.context,r.tx_hash,r.raw_error,r.translated].join(' ').toLowerCase().includes(q);
      });
      comparing.hidden=!firstAttempt;
      if(firstAttempt)selected.textContent='Comparing '+actionLabel(firstAttempt.action)+' · '+(firstAttempt.player_id||'Unknown subject')+' · '+outcomeLabel(firstAttempt.outcome)+'. Choose a second attempt.';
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
      table(results,['Time','Subject / action','Outcome','Attempt','Reason','Details'],rows.map(r=>{
        const player=r.player_id||'Subject unavailable',action=r.action||r.context||'Unknown action';
        const who=node('div',null,'attempt-player');who.append(node('strong',player),node('small',actionLabel(action)));
        const order=orderId?data.order_scope:r.order;
        const knownOrder=order?.name&&/^[a-z][a-z0-9_]*$/.test(order.id);
        const subjectPath=knownOrder&&objectId.test(player)?orderPath(order.id,player,false):null;
        if(subjectPath&&subjectId!==player){
          const subject=node('a',player);subject.href=subjectPath;
          subject.setAttribute('aria-label',order.name+' attempts for '+player);who.firstChild.replaceWith(subject);
        }
        const outcomeText=outcomeLabel(r.outcome);
        const result=node(failures.has(r.outcome)?'strong':'span',outcomeText,failures.has(r.outcome)?'operation-exception':null);
        const recorded=Number(r.ts_ms)>0?new Date(r.ts_ms):null;
        const open=button('Inspect',()=>inspectAttempt(r,order));
        open.setAttribute('aria-label',['Inspect',action,'for',player,'· attempt',r.attempt,recorded?.toLocaleString()].filter(v=>v!=null).join(' '));
        let control=open;
        if(firstAttempt){
          const same=r.record_id===firstAttempt.record_id&&r.ts_ms===firstAttempt.ts_ms;
          control=button(same?'First attempt':'Compare',()=>inspectAttempt.compare(firstAttempt,{...r,order}));
          control.disabled=same||!r.record_id||!recorded;
          control.setAttribute('aria-label',same?'Selected first attempt':'Compare with '+actionLabel(action)+' for '+player+' · '+outcomeText);
        }
        return [recorded?.toLocaleTimeString()||'Unavailable',who,result,r.attempt,r.translated||r.raw_error||'No error recorded',control];
      }));
    }search.oninput=outcome.onchange=draw;draw();
  }catch(error){if(current()&&token===serial)transactions.replaceChildren(node('h2','Transaction attempts'),node('p','History unavailable. '+(error.message||error)));}}
  load();
 };
})();
