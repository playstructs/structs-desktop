/* Shared execution readout for the new Armada and Orders surfaces. */
(function(){
  'use strict';
  function time(ms){return Number.isFinite(ms)?new Date(ms).toLocaleString():'Time not recorded';}
  window.ConsoleRequestTrace=({host,node,button,services,player,requestId,current})=>{
    const reading=node('section'),retry=button('Refresh trace',read),status=node('p');
    status.setAttribute('role','status');host.append(retry,status,reading);
    let lastRead=null;
    async function read(){
      if(retry.disabled)return;
      retry.disabled=true;status.textContent='Reading request trace…';
      try{
        const data=await services.assignmentTrace(player,requestId);
        if(!current())return;
        if(!Array.isArray(data?.lines)||data.error)throw Error(data?.error||'Activity unavailable.');
        reading.replaceChildren();window.ConsoleExecutionList({node,body:reading,lines:data.lines,requestId});
        lastRead=new Date().toLocaleTimeString();status.textContent='Read at '+lastRead;
      }catch(error){if(current())status.textContent=(lastRead?'Refresh failed. Showing trace read at '+lastRead+'. ':'Trace unavailable. ')+(error.message||error);}
      finally{if(current())retry.disabled=false;}
    }
    read();
  };
  window.ConsoleExecutionList=({node,body,lines,requestId=null,traceRequest,actor=null})=>{
    const records=[],seen=new Set();
    function visit(line){if(!line || typeof line!=='object')return;const keyed=typeof line.id==='string'&&line.id.length>0;if((!actor||line.actor===actor)&&(requestId===null||line.more?.request_id===requestId)&&(!keyed||!seen.has(line.id))){records.push(line);if(keyed)seen.add(line.id);}if(Array.isArray(line.lines))line.lines.forEach(visit);}
    const controls=node('div',null,'execution-filters'),search=node('input'),select=node('select'),severity=node('select');search.type='search';search.placeholder='Request ID, words, player or Order';search.setAttribute('aria-label','Filter recorded activity');
    select.setAttribute('aria-label','Activity actor');severity.setAttribute('aria-label','Activity severity');controls.append(search);if(!actor)controls.append(select);controls.append(severity);
    function options(control,label,key){
      const selected=control.value,values=new Set(records.map(record=>record[key]).filter(Boolean));
      if(selected)values.add(selected);
      control.replaceChildren();
      for(const value of ['',...Array.from(values).sort()]){
        const option=node('option',value||label);option.value=value;control.append(option);
      }
      control.value=selected;
    }
    const summary=node('p');summary.setAttribute('role','status');const list=node('ol',null,'execution-list');if(requestId===null)body.append(controls);body.append(summary,list);
    const exact=node('section');
    let lookup;
    if(traceRequest){
      lookup=node('button','Trace exact request');lookup.type='button';
      lookup.onclick=()=>openRequest(search.value.trim());
      controls.append(lookup);body.insertBefore(exact,summary);
    }
    function openRequest(id){
      const heading=node('h3','Request '+id),content=node('div');
      heading.tabIndex=-1;exact.replaceChildren(heading,content);
      traceRequest(content,id);heading.focus();
    }
    function draw(){if(lookup)lookup.hidden=!search.value.trim()||search.value.trim().length>128;
      const q=search.value.trim().toLowerCase(),matching=records.filter(r=>(!select.value || r.actor===select.value) && (!severity.value||r.severity===severity.value) && (!q || JSON.stringify([r.id,r.words,r.order,r.subject,r.refs,r.more]).toLowerCase().includes(q)));summary.textContent=requestId===null?matching.length+' of '+records.length+' loaded records':records.length+' matching request '+(records.length===1?'record':'records');list.replaceChildren();
      matching.forEach(r=>{const li=node('li'),heading=node('div',null,'execution-heading');heading.append(node('strong',r.words || r.id || 'Recorded activity'),node('time',time(r.t_ms)));li.append(heading,node('p',[r.actor,r.order,r.severity,r.block!=null?'Block '+r.block:null].filter(Boolean).join(' · ')));
        if(r.more?.request_id){
          const id=r.more.request_id;
          if(traceRequest&&typeof id==='string'&&id.length<=128){
            const open=node('button','Trace request '+id,'text-button');open.type='button';
            open.onclick=()=>openRequest(id);li.append(open);
          }else if(requestId===null&&typeof id==='string'&&id.length<=128&&/^1-\d{1,9}$/.test(r.more.player)){
            const link=node('a','Trace request '+id);
            link.href='#lab/lookup/request/'+r.more.player+'/'+encodeURIComponent(id);
            li.append(link);
          }else li.append(node('p','Request '+id));
        }
        const refs=[r.subject,...(Array.isArray(r.refs)?r.refs:[])].filter(Boolean);
        const player=r.more?.player;
        if(typeof player==='string'&&/^1-\d{1,9}$/.test(player)&&!refs.some(ref=>ref.id===player&&['player','replicant'].includes(ref.kind))){
          refs.push({kind:'player',id:player});
        }
        if(refs.length){const links=node('div',null,'actions execution-references'),codes={guild:'0',player:'1',replicant:'1',planet:'2',raid:'2',reactor:'3',substation:'4',station:'4',struct:'5',allocation:'6',fleet:'9',provider:'10',agreement:'11'},unique=new Set();for(const ref of refs){const text=[ref.kind,ref.id].filter(Boolean).join(' ');if(unique.has(text))continue;unique.add(text);if(codes[ref.kind]&&new RegExp('^'+codes[ref.kind]+'-\\d{1,9}$').test(ref.id)){const link=node('a','Inspect '+text);link.href='#lab/lookup/object/'+encodeURIComponent(ref.id);links.append(link);}else links.append(node('small',text));}li.append(links);}
        if(r.more){const detail=node('details');detail.append(node('summary','Recorded details'),node('pre',JSON.stringify(r.more,null,2)));li.append(detail);}
        list.append(li);
      });if(!matching.length)list.append(node('li',requestId!==null?'No matching request in the retained activity for this player.':records.length?'No loaded records match.':'No activity returned.'));
    }
    search.oninput=()=>{exact.replaceChildren();draw();};select.onchange=severity.onchange=draw;
    function update(lines){
      records.length=0;seen.clear();lines.forEach(visit);records.sort((a,b)=>(b.t_ms||0)-(a.t_ms||0));
      options(select,'All actors','actor');options(severity,'All severities','severity');draw();
    }
    update(lines);return {update};
  };
  window.ConsoleTrace=ctx=>{
    const {services,inspect,node,button,player}=ctx;
    async function render(body,current){
      body.append(node('p','Recorded activity for '+player.player_id+'. Up to 100 feed entries, including their grouped records. This is not a complete execution trace.'));
      const status=node('p'),results=node('section');status.setAttribute('role','status');const refresh=button('Refresh activity',load);const actions=node('div',null,'actions');actions.append(refresh);
      if(/^1-\d{1,9}$/.test(player.player_id)){
        const attempts=node('a','Transaction attempts');
        attempts.href='#lab/operations/player/'+player.player_id;
        attempts.onclick=()=>body.closest('dialog')?.close();
        actions.append(attempts);
      }
      body.append(actions,status,results);let serial=0,activityList=null,lastRead=null;
      async function load(){const request=++serial;refresh.disabled=true;status.textContent='Reading activity…';
        try{const data=await services.activity(player.player_id);if(!current() || request!==serial)return;if(!Array.isArray(data?.lines) || data.error)throw Error(data?.error || 'Activity was not returned.');if(activityList)activityList.update(data.lines);
          else activityList=window.ConsoleExecutionList({node,body:results,lines:data.lines,traceRequest:(host,requestId)=>{
          window.ConsoleRequestTrace({host,node,button,services,player:player.player_id,requestId,current:()=>current()&&results.contains(host)});
        }});lastRead=new Date().toLocaleTimeString();status.textContent='Read at '+lastRead+'.';}
        catch(e){if(current() && request===serial){status.textContent=(lastRead?'Refresh failed. Showing activity read at '+lastRead+'. ':'Activity unavailable. ')+String(e.message || e);}}
        finally{if(current() && request===serial)refresh.disabled=false;}
      }await load();
    }
    if(ctx.host)return render(ctx.host,ctx.current);
    inspect('Activity · '+(player.name || player.player_id),render);
  };
  window.ConsoleOrders=({services,inspect,node,button,facts,operator,initialOrder=null})=>inspect('Orders',async(body,current)=>{
    const note=node('p','Reading Orders…');note.setAttribute('role','status');body.append(note);
    const refresh=button('Refresh Orders',()=>window.ConsoleOrders({services,inspect,node,button,facts,operator,initialOrder:selectedOrderId}));
    const layout=node('div',null,'orders-layout'),catalogue=node('section'),detail=node('section');layout.append(catalogue,detail);body.append(layout);let selection=0,selectedOrderId=initialOrder;
    try{const data=await services.orders();if(!current())return;if(!Array.isArray(data?.orders))throw Error('Orders were not returned.');
      note.textContent='';note.hidden=true;
      if(!data.orders.length){catalogue.append(refresh,node('p','No Orders returned.'));return;}
      const filter=node('input');filter.type='search';filter.placeholder='Find Order or blocker';filter.setAttribute('aria-label','Find Order');const list=node('div',null,'order-picker');catalogue.append(refresh,filter,list);refresh.style.marginBottom='12px';filter.style.display='block';
      const buttons=[];
      function draw(){list.replaceChildren();buttons.length=0;const q=filter.value.toLowerCase();data.orders.filter(r=>[r.id,r.name,r.state,r.blocked_by,r.scope].join(' ').toLowerCase().includes(q)).forEach(r=>{const b=button('',()=>open(r));b.append(node('strong',r.name),node('small',[r.state,r.blocked_by || r.waits].filter(Boolean).join(' · ')));b.dataset.id=r.id;b.setAttribute('aria-pressed',String(r.id===selectedOrderId));buttons.push(b);list.append(b);});if(!buttons.length)list.append(node('p','No Orders match.'));}
      async function open(order){detail.dataset.commandSubjectRoute='#armada/orders/'+order.id;selectedOrderId=order.id;const turn=++selection;buttons.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.id===order.id)));detail.replaceChildren(node('h3',order.name));
        const summary=node('section'),quick=node('p'),attempts=node('a');
        detail.append(quick,attempts);
        function paintSummary(){
          const blocked=order.state==='blocked'||!!order.blocked_by;
          attempts.textContent=blocked?'Trace failed or skipped attempts':'View transaction attempts';
          attempts.href='#lab/operations/order/'+encodeURIComponent(order.id)+(blocked?'/issues':'');
          quick.textContent=[order.state,order.scope].filter(Boolean).join(' · ');summary.replaceChildren();facts(summary,[['State',order.state],['Scope',order.scope],['Blocker',order.blocked_detail || order.blocked_by || 'None recorded'],['Waiting for',order.waits || 'None recorded'],['Budget',order.budget?order.budget.used+' / '+(order.budget.limit ?? 'Not recorded')+' '+(order.budget.unit || ''):null],['Autonomy',order.autonomy]]);}paintSummary();
        const controls=node('section',null,'order-controls'),review=node('div');
        let action=order.state==='holding'?'resume':'hold',verb=action==='hold'?'Hold':'Resume';
        const change=button(verb+' '+order.name,()=>{
          change.disabled=true;review.replaceChildren(node('h4',verb+' '+order.name+'?'),node('p',action==='hold'?'Switches this Order off and drops its writes still queued for signing. This hold persists until resumed.':'Restores this Order’s switch to its setting before the hold. Blockers can still prevent work.'));
          const feedback=node('p');feedback.setAttribute('role','status');
          let attempted=false;
          const cancel=button('Cancel',()=>{review.replaceChildren();change.disabled=false;});
          const apply=button(verb+' Order',async()=>{
            if(attempted)return;attempted=true;apply.disabled=true;cancel.disabled=true;feedback.textContent='Applying change…';
            try{const result=await services.changeOrder({operator,order:structuredClone(order),action});
              if(!current() || turn!==selection)return;
              const acknowledged=action==='hold'?'Hold acknowledged. '+(result.dropped_writes ?? 'Unknown number of')+' queued writes dropped.':'Resume acknowledged.';
              feedback.textContent=acknowledged+' Reading current state…';
              try{const fresh=await services.orders();if(!current() || turn!==selection)return;if(!Array.isArray(fresh?.orders))throw Error('Orders were not returned.');data.orders=fresh.orders;draw();
                const observed=fresh.orders.find(r=>r.id===order.id);feedback.textContent=acknowledged+' Current state: '+(observed?.state || 'Order unavailable')+'.';
                if(observed)review.append(button('View updated Order',()=>open(observed)));
              }catch(e){if(current() && turn===selection)feedback.textContent=acknowledged+' Current state unavailable: '+String(e.message || e);}
            }catch(e){if(current() && turn===selection)feedback.textContent=String(e.message || e)+' Refresh Orders to check the result before another attempt.';}
          });apply.className='primary';review.append(cancel,apply,feedback);
        });change.disabled=!operator || !services.changeOrder;controls.append(change,review);detail.append(controls);
        const settings=node('section'),limits=node('section');
        const refreshDetails=async()=>{
          const fresh=await services.orders();if(!current()||turn!==selection)return;if(!Array.isArray(fresh?.orders))throw Error('Orders were not returned.');
          const observed=fresh.orders.find(r=>r.id===order.id);if(!observed)throw Error('Order no longer available.');
          data.orders=fresh.orders;Object.assign(order,observed);if(!Object.hasOwn(observed,'hold'))delete order.hold;draw();paintSummary();action=order.state==='holding'?'resume':'hold';verb=action==='hold'?'Hold':'Resume';change.textContent=verb+' '+order.name;change.disabled=!operator||!services.changeOrder;review.replaceChildren();await loadHistory();
        };
        window.ConsoleOrderSettings?.({host:settings,order,operator,services,node,button,inspect,facts,current:()=>current()&&turn===selection,onSaved:refreshDetails});
        window.ConsoleOrderLimits?.({host:limits,order,operator,services,node,button,current:()=>current()&&turn===selection,onSaved:refreshDetails});
        const activity=node('section'),history=node('section');activity.append(node('h3','Activity'),node('p','Up to 100 feed entries for this Order; grouped records are expanded below.'));history.append(node('h3','Configuration history'));
        const tabBar=node('div',null,'actions order-tabs');tabBar.setAttribute('role','tablist');tabBar.setAttribute('aria-label',order.name+' details');
        const panels=[['Overview',summary],...(window.ConsoleOrderSettings?.supports?.(order.id)?[['Settings',settings]]:[]),...(window.ConsoleOrderLimits?[['Limits',limits]]:[]),['Activity',activity],['History',history]],tabs=[];
        function selectTab(index){panels.forEach(([,panel],i)=>{panel.hidden=i!==index;tabs[i].setAttribute('aria-selected',String(i===index));tabs[i].tabIndex=i===index?0:-1;});}
        panels.forEach(([label,panel],index)=>{const tab=button(label,()=>selectTab(index));tab.id='order-tab-'+turn+'-'+index;tab.setAttribute('role','tab');panel.id='order-panel-'+turn+'-'+index;tab.setAttribute('aria-controls',panel.id);panel.setAttribute('role','tabpanel');panel.setAttribute('aria-labelledby',tab.id);tab.onkeydown=event=>{let next;if(event.key==='ArrowRight')next=(index+1)%panels.length;else if(event.key==='ArrowLeft')next=(index+panels.length-1)%panels.length;else if(event.key==='Home')next=0;else if(event.key==='End')next=panels.length-1;else return;event.preventDefault();selectTab(next);tabs[next].focus();};tabs.push(tab);tabBar.append(tab);});
        detail.append(tabBar,...panels.map(([,panel])=>panel));selectTab(window.ConsoleOrderSettings?.supports?.(order.id)?1:0);
        let historySerial=0;
        async function loadHistory(){const revisionRead=++historySerial;try{const result=await services.orderHistory(order.id);if(!current()||turn!==selection||revisionRead!==historySerial)return;if(!Array.isArray(result?.revisions))throw Error('Configuration history unavailable.');history.replaceChildren(node('h3','Configuration history'));window.ConsoleRevisionHistory({node,button,services,body:history,revisions:result.revisions,order:order.id,operator,current:()=>current()&&turn===selection,refresh:()=>window.ConsoleOrders({services,inspect,node,button,facts,operator,initialOrder:order.id})});}catch(error){if(current()&&turn===selection&&revisionRead===historySerial)history.replaceChildren(node('h3','Configuration history'),node('p',String(error.message||error)),button('Retry history',loadHistory));}}
        await Promise.allSettled([
          (async()=>{try{const result=await services.orderActivity(order.name);if(!current() || turn!==selection)return;if(!Array.isArray(result?.lines) || result.error)throw Error(result?.error || 'Activity unavailable.');window.ConsoleExecutionList({node,body:activity,lines:result.lines});}catch(e){if(current() && turn===selection)activity.append(node('p',String(e.message || e)));}})(),
          loadHistory()
        ]);
      }
      filter.oninput=draw;draw();const requested=initialOrder?data.orders.find(order=>order.id===initialOrder):data.orders[0];if(requested)await open(requested);else detail.append(node('h3','Order unavailable'),node('p','The requested Order '+initialOrder+' was not returned. Choose another Order or refresh.'));
    }catch(e){if(current()){note.hidden=false;note.textContent=String(e.message || e);}}
  });
})();
