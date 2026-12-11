(function(){
  'use strict';
  function whole(value){
    if(Number.isSafeInteger(value)&&value>=0)return BigInt(value);
    return typeof value==='string'&&/^\d+$/.test(value)?BigInt(value):null;
  }
  const power=mw=>mw===null?'Unavailable':mw<=BigInt(Number.MAX_SAFE_INTEGER)?window.ConsolePower(Number(mw)):mw.toLocaleString()+' mW';

  function readRecord(records,id,kind){
    const entry=records.get(id);
    const entity=entry?.record?.[kind]||entry?.record?.[kind.toLowerCase()];
    if(!entity||entry.error||entry.id!==id||entity.id!==id)throw Error(entry?.error||'Missing '+kind.toLowerCase()+' '+id+'.');
    return {entity,entry};
  }
  function activeAt(deal,height){
    const start=whole(deal.startBlock),end=whole(deal.endBlock);
    const block=typeof height==='bigint'?height:whole(height);
    return start!==null&&end!==null&&block!==null&&block>0n&&start<=block&&block<=end;
  }
  async function stationImpact({body,services,node,button,current,destination,mw,start,end,active,titleText,withoutLabel,compareArmada,inspect,expiries}){
    const section=node('section',null,'supply-expiry'),title=node('h3',titleText),message=node('p','Reading station share…');
    message.setAttribute('role','status');section.append(title,message);body.append(section);
    function during(height){return height!==null&&height>0n&&start!==null&&end!==null&&start<=height&&height<=end;}
    if(!active){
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
    for(const [label,value] of [['Share now',before],[withoutLabel,after]]){
      const group=node('div');group.append(node('dt',label),node('dd',power(value)));metrics.append(group);
    }
    section.insertBefore(metrics,message);
    message.textContent=connections.toLocaleString()+(connections===1n?' connection':' connections')+' at block '+whole(quote.height).toLocaleString()+'. Assumes other supply, load, connections and the station cap stay fixed.';
    const horizon=expiries.reduce((latest,row)=>row.end>latest?row.end:latest,0n);
    if(inspect&&window.ConsoleShareReference){
      const share=button('Share station estimate',()=>{
        if(!current()||!section.isConnected)return;
        const count=expiries.length;
        const timing=count+(count===1?' verified agreement expires':' verified agreements expire')+' by block '+horizon.toLocaleString()+'.';
        const change='Estimated share per connection: '+power(before)+' → '+power(after)+' with '+power(mw)+' removed.';
        const links=count>3?' First 3 agreements linked.':'';
        window.ConsoleShareReference({id:destination,name:'Station '+destination,kind:'status',
          relatedIds:expiries.slice(0,3).map(row=>row.id),note:timing+' '+change+' Station read at block '+whole(quote.height).toLocaleString()+'.'+links,
          services,node,button,inspect});
      });
      section.append(share);
    }
    if(!compareArmada)return;
    function draftCoverage({compared,short,alreadyShort,worstId,deficit,height}){
      // Matrix permits four related objects. Keep one link for the player with
      // the largest projected deficit and use the others for verified terms.
      const ids=expiries.slice(0,3).map(row=>row.id);
      const terms=expiries.length+(expiries.length===1?' verified agreement expires':' verified agreements expire');
      const players='If '+terms+' by block '+horizon.toLocaleString()+', '+short+' of '+compared+
        (compared===1?' compared player':' compared players')+' would be short ('+alreadyShort+' already short).';
      const estimate='Losing '+power(mw)+' would reduce share per connection from '+power(before)+' to '+power(after)+'.';
      const blocks=BigInt(height)===whole(quote.height)?'Read at block '+height.toLocaleString()+'.':
        'Station block '+whole(quote.height).toLocaleString()+', player block '+height.toLocaleString()+'.';
      const largest='Largest deficit would be '+power(deficit)+' for '+worstId+'.';
      const note=[players,estimate,largest,blocks].join(' ');
      window.ConsoleShareReference({id:destination,name:'Station '+destination,kind:'need_power',
        relatedIds:[...ids,worstId],note:note.length<=280?note:[players,estimate,blocks].join(' '),
        services,node,button,inspect});
    }
    await window.ConsoleContributionPlayers({host:section,services,node,button,station:destination,before,after,format:power,current,
      agreementPeriod:{start,end},requestCoverage:after<before&&inspect&&window.ConsoleShareReference?draftCoverage:null});
  }

  window.ConsoleAgreementSupply=({agreement,compareArmada=true,services,node,button,inspect})=>inspect('Supply from agreement '+agreement.id,(body,current)=>{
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
        const records=new Map((result?.records||[]).map(row=>[row.id,row]));
        const deal=readRecord(records,id,'Agreement'),route=readRecord(records,allocation,'Allocation');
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
        await stationImpact({body,services,node,button,current,destination,mw,compareArmada,inspect,expiries:[{id,end}],
          start:whole(deal.entity.startBlock),end,active:activeAt(deal.entity,deal.entry.height)&&activeAt(deal.entity,observed),
          titleText:'If this agreement expires',withoutLabel:'Without this allocation'});
      }catch(error){
        if(!current())return;
        const progress=body.querySelector('section [role="status"]')||status;
        progress.textContent='Supply trace unavailable. '+String(error.message||error);
        body.append(button('Retry supply trace',load));
      }
    }
    load();
  });

  window.ConsoleExpirySupply=({agreements,earlier=[],endBlock,partial,side,compareArmada=true,services,node,button,inspect})=>
    inspect((earlier.length?'Supply through block ':'Supply expiring at block ')+endBlock.toLocaleString(),(dialog,dialogCurrent)=>{
      const body=node('div');
      let combined=earlier.length>0,read=0;
      if(combined){
        const label=node('label','Include expiries','expiry-scope'),scope=node('select');
        for(const [value,text] of [['through','Through block '+endBlock.toLocaleString()],['at','Only at block '+endBlock.toLocaleString()]]){
          const option=node('option',text);option.value=value;scope.append(option);
        }
        scope.onchange=()=>{combined=scope.value==='through';load();};
        label.append(scope);dialog.append(label);
      }
      dialog.append(body);
      const end=whole(endBlock);
      const link=(text,route)=>{
        const a=node('a',text);a.href=route;a.onclick=()=>body.closest('dialog')?.close();return a;
      };
      async function load(){
        const token=++read,current=()=>dialogCurrent()&&read===token;
        const included=combined?[...earlier,...agreements]:agreements;
        const progress=node('p','Reading agreement routes…');progress.setAttribute('role','status');
        body.replaceChildren(progress);
        const ids=new Set(),allocations=new Map(),agreementsSeen=new Set(),duplicates=new Set();
        for(const row of included){
          if(/^11-\d{1,9}$/.test(row.id))ids.add(row.id);
          if(/^6-\d{1,9}$/.test(row.allocation_id))ids.add(row.allocation_id);
          if(agreementsSeen.has(row.id))duplicates.add(row.id);
          agreementsSeen.add(row.id);
          allocations.set(row.allocation_id,(allocations.get(row.allocation_id)||0)+1);
        }
        const requested=[...ids],records=new Map(),groups=new Map(),issues=[];
        for(let i=0;i<requested.length;i+=8){
          if(!current())return;
          const batch=requested.slice(i,i+8);
          try{
            const response=await services.objectRecords(batch);
            for(const row of response?.records||[])if(batch.includes(row.id))records.set(row.id,row);
          }catch(error){
            for(const id of batch)records.set(id,{id,error:String(error.message||error)});
          }
        }
        if(!current())return;
        for(const row of included){
          try{
            if(duplicates.has(row.id)||allocations.get(row.allocation_id)>1)throw Error('Duplicate agreement or allocation reference.');
            const deal=readRecord(records,row.id,'Agreement'),route=readRecord(records,row.allocation_id,'Allocation');
            const rowEnd=whole(row.end_block);
            if(rowEnd===null||rowEnd>end||(!combined&&rowEnd!==end)||whole(deal.entity.endBlock)!==rowEnd||
              deal.entity.allocationId!==row.allocation_id)throw Error('Terms or allocation changed.');
            if(!activeAt(deal.entity,deal.entry.height)||!activeAt(deal.entity,route.entry.height))throw Error('No active reading within the agreement period.');
            const mw=whole(route.entry.record.gridAttributes?.power),destination=route.entity.destinationId;
            if(mw===null||typeof destination!=='string'||(destination&&!/^(0|1|2|3|4|5|6|9|10|11)-\d{1,9}$/.test(destination)))throw Error('Destination or allocated power unavailable.');
            const group=groups.get(destination)||{destination,mw:0n,start:0n,end:rowEnd,rows:[]};
            group.mw+=mw;group.rows.push({id:row.id,allocation:row.allocation_id,mw,end:rowEnd});
            if(group.end>rowEnd)group.end=rowEnd;
            const start=whole(deal.entity.startBlock);if(start>group.start)group.start=start;
            groups.set(destination,group);
          }catch(error){issues.push({id:row.id,message:String(error.message||error)});}
        }
        progress.textContent=(side==='sold'?'Sold capacity':'Rented supply')+' · '+(included.length-issues.length).toLocaleString()+' of '+included.length.toLocaleString()+' agreement routes verified.';
        if(partial)body.append(node('p','The portfolio reading is incomplete. Other agreements may also expire.'));
        if(issues.length){
          body.append(node('p','Station estimates exclude unresolved routes.'));
          const detail=node('details'),list=node('ul');
          detail.append(node('summary',issues.length+' unresolved '+(issues.length===1?'route':'routes')));
          for(const issue of issues)list.append(node('li',(issue.id||'Agreement')+' · '+issue.message));
          detail.append(list,button('Retry routes',load));body.append(detail);
        }
        if(!groups.size)return;
        const ordered=[...groups.values()].sort((a,b)=>Number(!a.destination.startsWith('4-'))-Number(!b.destination.startsWith('4-'))||
          (a.mw===b.mw?a.destination.localeCompare(b.destination):a.mw>b.mw?-1:1));
        const layout=node('div',null,'expiry-destinations'),nav=node('section'),panel=node('section');
        nav.append(node('h3','Destinations'));
        const choices=node('div',null,'expiry-choices');choices.setAttribute('role','group');choices.setAttribute('aria-label','Expiry destinations');
        const controls=new Map();
        function destinationName(id){return id.startsWith('4-')?'Station '+id:id||'Unconnected';}
        if(ordered.length>10){
          const search=node('input');search.type='search';search.placeholder='Find destination';search.setAttribute('aria-label','Find expiry destination');
          const count=node('p');count.setAttribute('role','status');
          search.oninput=()=>{
            const q=search.value.trim().toLowerCase();let shown=0;
            for(const [id,control] of controls){control.hidden=!destinationName(id).toLowerCase().includes(q);if(!control.hidden)shown++;}
            count.textContent=shown?'':'No matching destinations.';
          };
          nav.append(search,count);
        }
        for(const group of ordered){
          const id=group.destination;
          const choice=button('',()=>show(group));
          choice.append(node('span',destinationName(id)),node('strong',power(group.mw)));
          choices.append(choice);controls.set(id,choice);
        }
        nav.append(choices);layout.append(nav,panel);body.append(layout);
        async function show(group){
          const id=group.destination;
          for(const [key,control] of controls)control.setAttribute('aria-pressed',String(key===id));
          const content=node('div');panel.replaceChildren(content);
          const visible=()=>current()&&panel.contains(content)&&body.contains(panel);
          const details=node('details'),list=node('ul');
          details.append(node('summary',group.rows.length.toLocaleString()+(group.rows.length===1?' verified allocation':' verified allocations')+' · '+power(group.mw)));
          for(const row of group.rows){
            const item=node('li');
            item.append(link(row.id,'#lab/lookup/object/'+row.id),' → ',link(row.allocation,'#lab/lookup/object/'+row.allocation),' · '+power(row.mw)+(combined?' · ends at '+row.end.toLocaleString():''));list.append(item);
          }
          const heading=node('h3'),station=id.startsWith('4-');
          if(id){
            const target=link(destinationName(id),station?'#energy/station/'+id:'#lab/lookup/object/'+id);
            target.setAttribute('aria-label',station?'Open station '+id:'Inspect '+id);heading.append(target);
          }else heading.textContent='Unconnected';
          details.append(list);content.append(heading,details);
          if(!id){content.append(node('p','No destination is connected.'));return;}
          if(!station)return;
          try{
            await stationImpact({body:content,services,node,button,current:visible,destination:id,mw:group.mw,start:group.start,end:group.end,active:true,compareArmada,inspect,expiries:group.rows,
              titleText:combined?'Share after these expiries':'Share per connection at expiry',withoutLabel:'Without verified allocations'});
          }catch(error){
            if(visible()){
              content.querySelector('.supply-expiry [role=status]').textContent='Station estimate unavailable. '+String(error.message||error);
              content.append(button('Retry station estimate',()=>show(group)));
            }
          }
        }
        show(ordered[0]);
      }
      load();
    });
})();
