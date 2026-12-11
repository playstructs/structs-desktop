(function(){
  'use strict';
  function whole(value){
    if(Number.isSafeInteger(value)&&value>=0)return BigInt(value);
    return typeof value==='string'&&/^\d+$/.test(value)?BigInt(value):null;
  }
  const power=mw=>mw===null?'Unavailable':mw<=BigInt(Number.MAX_SAFE_INTEGER)?window.ConsolePower(Number(mw)):mw.toLocaleString()+' mW';

  window.ConsoleAgreementSupply=({agreement,services,node,button,inspect})=>inspect('Supply from agreement '+agreement.id,(body,current)=>{
    function link(label,href){
      const a=node('a',label);a.href=href;a.onclick=()=>body.closest('dialog')?.close();return a;
    }
    function record(id){return link(id,'#lab/lookup/object/'+id);}
    async function load(){
      const status=node('p','Reading agreement and allocation…');
      status.setAttribute('role','status');body.replaceChildren(status);
      try{
        const id=agreement.id,allocation=agreement.allocation_id;
        const result=await services.objectRecords([id,allocation]);
        if(!current())return;
        function read(id,kind){
          const entry=result?.records?.find(row=>row.id===id);
          const entity=entry?.record?.[kind]||entry?.record?.[kind.toLowerCase()];
          if(entry?.error||entity?.id!==id)throw Error(entry?.error||'Missing '+kind.toLowerCase()+' '+id+'.');
          return {entity,entry};
        }
        const deal=read(id,'Agreement'),route=read(allocation,'Allocation');
        if(deal.entity.allocationId!==allocation)throw Error('The agreement’s allocation changed. Refresh your agreements.');
        const end=whole(deal.entity.endBlock),mw=whole(route.entry.record.gridAttributes?.power);
        const destination=route.entity.destinationId;
        const routeList=node('dl',null,'supply-route');
        const allocationLink=node('dd');allocationLink.append(record(allocation));
        const output=node('dd');
        for(const [label,value] of [['Allocation',allocationLink],['Allocated power',node('dd',power(mw))],['Destination',output]]){
          const group=node('div');group.append(node('dt',label),value);routeList.append(group);
        }
        const station=/^4-\d{1,9}$/.test(destination);
        if(station)output.append(link('Station '+destination,'#energy/station/'+destination));
        else if(/^(0|1|2|3|5|6|9|10|11)-\d{1,9}$/.test(destination))output.append(record(destination));
        else output.textContent=destination===''?'Unconnected':'Unavailable';
        const endText=end===null?'End block unavailable':'Ends at block '+end.toLocaleString();
        status.textContent=endText+' · Contracted capacity '+power(whole(deal.entity.capacity))+'.';
        body.append(routeList);
        const observed=whole(route.entry.height);
        if(observed)body.append(node('p','Allocation read at block '+observed.toLocaleString()+'.','muted'));
        if(!station)return;
        const section=node('section',null,'supply-expiry'),title=node('h3','If this agreement expires'),message=node('p','Reading station share…');
        message.setAttribute('role','status');section.append(title,message);body.append(section);
        const start=whole(deal.entity.startBlock);
        function during(height){return height!==null&&height>0n&&start!==null&&end!==null&&start<=height&&height<=end;}
        if(!during(whole(deal.entry.height))||!during(observed)){
          message.textContent='The readings do not establish that the agreement is active.';return;
        }
        if(mw===null||mw>BigInt(Number.MAX_SAFE_INTEGER)){
          message.textContent='Allocated power is unavailable for a station estimate.';return;
        }
        const quote=await services.contributionEstimate(destination,-Number(mw));
        if(!current())return;
        const before=whole(quote?.current_mw),after=whole(quote?.projected_mw),connections=whole(quote?.connections);
        if(quote?.station!==destination||!during(whole(quote.height))||before===null||after===null||after>before||connections===null)
          throw Error('A comparable station reading is unavailable.');
        if(connections===0n){message.textContent='No station connections at this reading.';return;}
        const metrics=node('dl',null,'replication-readings');
        for(const [label,value] of [['Share now',before],['Without this allocation',after]]){
          const group=node('div');group.append(node('dt',label),node('dd',power(value)));metrics.append(group);
        }
        section.insertBefore(metrics,message);
        message.textContent=connections.toLocaleString()+(connections===1n?' connection':' connections')+' at block '+whole(quote.height).toLocaleString()+'. Assumes other supply, load, connections and the station cap stay fixed.';
        await window.ConsoleContributionPlayers({host:section,services,node,button,station:destination,before,after,format:power,current,agreementPeriod:{start,end}});
      }catch(error){
        if(!current())return;
        const progress=body.querySelector('section [role="status"]')||status;
        progress.textContent='Supply trace unavailable. '+String(error.message||error);
        body.append(button('Retry supply trace',load));
      }
    }
    load();
  });
})();
