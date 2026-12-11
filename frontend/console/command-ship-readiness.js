(function(){
  'use strict';
  const states={missing:'No ship registered',destroyed:'Destroyed',building:'Building',offline:'Offline',unknown:'Reading unavailable',online:'Online'};
  const count=n=>Number.isSafeInteger(n)&&n>=0;
  window.ConsoleCommandShipReadiness=({host,current,node,button,services,owners})=>{
    const players=new Map(owners.map(r=>[r.player_id,r]));
    const ids=[...players.keys()],status=node('p'),content=node('div',null,'command-ship-list'),select=node('select');
    const choices={attention:'Needs attention',...states,all:'All fleets'};
    const controls=node('div',null,'actions'),label=node('label','Fleet condition ');
    const order=node('a','Rebuild losses Order');order.href='#armada/orders/rebuild_losses';
    for(const [key,text] of Object.entries(choices)){
      const option=node('option',text);option.value=key;select.append(option);
    }
    label.append(select);controls.append(label,order);
    let page=0,revision=0;
    const previous=button('Previous page',()=>{page--;read();}),next=button('Next page',()=>{page++;read();});
    const refresh=button('Refresh fleets',()=>read()),pager=node('div',null,'pagination');
    select.onchange=()=>{page=0;read();};
    pager.append(previous,next);status.setAttribute('role','status');
    host.append(controls,status,content,pager,refresh);
    function renderRow(r){
      const row=node('li'),who=node('div',null,'command-ship-owner'),condition=node('div'),actions=node('div',null,'actions');
      const player=players.get(r.owner),identity=node('div');
      if(player.pfp_attrs&&window.ConsolePortrait)who.append(window.ConsolePortrait(node,player.pfp_attrs));
      identity.append(node('strong',player.name||r.owner),node('small',r.owner+' · '+r.fleet));who.append(identity);
      condition.append(node('strong',states[r.state]));
      if(r.ship){
        const ship=node('a',r.ship);ship.href='#lab/lookup/object/'+r.ship;condition.append(ship);
      }
      const attempts=node('details'),title=node('summary','Rebuild attempts'),history=node('div');
      title.setAttribute('aria-label','Rebuild attempts for '+r.owner);
      const trace=node('a','Full trace in Lab');trace.href='#lab/operations/order/rebuild_losses/subject/'+r.owner;
      let loaded=false,pending=false;
      async function readAttempts(){
        if(pending||!current())return;
        pending=true;history.replaceChildren(node('p','Reading rebuild attempts…'));
        try{
          const data=await services.transactionHistory(3,r.owner,'rebuild_losses',false);
          if(!current()||!content.contains(row))return;
          if(data?.history_error||data?.order_scope?.id!=='rebuild_losses'||data.order_scope.issues_only!==false||
            !Array.isArray(data.history)||data.history.some(a=>a.player_id!==r.owner))throw Error(data?.history_error||'The trace did not match this Replicant.');
          loaded=true;history.replaceChildren(node('p',data.history.length?'Latest rebuild attempts · last hour':'No rebuild attempts recorded in the last hour.'));
          for(const attempt of data.history){
            const when=Number(attempt.ts_ms)>0?new Date(attempt.ts_ms).toLocaleTimeString():null;
            const line=node('p');line.append(node('strong',[when,window.ConsoleAttempts.outcomeLabel(attempt.outcome)].filter(Boolean).join(' · ')));
            if(attempt.translated||attempt.raw_error)line.append(node('span',attempt.translated||attempt.raw_error));
            history.append(line);
          }
        }catch(error){if(current()&&content.contains(row))history.replaceChildren(node('p','Trace unavailable. '+String(error.message||error)),button('Retry trace',readAttempts));}
        finally{pending=false;}
      }
      attempts.append(title,history,trace);
      attempts.ontoggle=()=>{if(attempts.open&&!loaded)readAttempts();};
      actions.append(attempts);
      window.ConsoleMapAction({host:actions,id:r.fleet,node,button,services,label:'Fleet map'});
      row.append(who,condition,actions);return row;
    }
    async function read(){
      const token=++revision,condition=select.value;
      refresh.disabled=previous.disabled=next.disabled=true;
      content.replaceChildren();status.textContent='Reading fleet registrations…';
      try{
        const data=await services.commandShips(ids,condition,page);
        if(!current()||token!==revision)return;
        const counts=data?.conditions;
        if(!counts||!Object.keys(states).every(key=>count(counts[key]))||
          Object.keys(states).reduce((n,k)=>n+counts[k],0)!==ids.length||
          !count(data.page)||!count(data.pages)||!data.pages||data.page>=data.pages||!count(data.at_block)||data.at_block===0||
          !Array.isArray(data.rows)||data.rows.some(r=>!players.has(r.owner)||r.fleet!=='9-'+r.owner.slice(2)||
            !Object.hasOwn(states,r.state)||(condition==='attention'&&r.state==='online')||
            (Object.hasOwn(states,condition)&&r.state!==condition)||(r.ship!=null&&!/^5-\d{1,9}$/.test(r.ship))))throw Error('The desktop returned incomplete fleet registrations.');
        const totals={...counts,all:ids.length,attention:ids.length-counts.online};
        if(data.total!==totals[condition])throw Error('Fleet totals do not match this scope.');
        for(const option of select.options)option.textContent=choices[option.value]+' · '+totals[option.value].toLocaleString();
        page=data.page;
        status.textContent=(data.total?data.total.toLocaleString()+(data.total===1?' fleet':' fleets')+(data.pages>1?' · Page '+(page+1)+' of '+data.pages:''):
          condition==='attention'?'All registered Command Ships are online.':'No fleets in this condition.')+' · Block '+data.at_block.toLocaleString();
        if(data.rows.length){
          const list=node('ul');list.setAttribute('aria-label','Command Ship registrations');
          for(const r of data.rows)list.append(renderRow(r));content.append(list);
        }
        pager.hidden=data.pages<=1;previous.disabled=!page;next.disabled=page+1>=data.pages;
      }catch(error){
        if(current()&&token===revision){
          status.textContent='Command Ship readings unavailable. '+String(error.message||error);
          pager.hidden=true;for(const option of select.options)option.textContent=choices[option.value];
        }
      }finally{if(current()&&token===revision)refresh.disabled=false;}
    }
    read();
  };
})();
