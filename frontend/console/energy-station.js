(function(){
  'use strict';
  window.ConsoleStationReading=(result,id)=>{
    const entry=result?.records?.find(row=>row.id===id);
    const station=entry?.record?.Substation||entry?.record?.substation;
    if(entry?.error||station?.id!==id)throw Error(entry?.error||'No matching station record.');
    function amount(key){
      const raw=entry.record.gridAttributes?.[key];
      if(typeof raw==='string'&&/^\d+$/.test(raw)||Number.isSafeInteger(raw)&&raw>=0)return BigInt(raw);
      return null;
    }
    function value(key,unit){
      const n=amount(key);
      if(n===null)return 'Unavailable';
      if(key==='connectionCapacityMaximum'&&n===0n)return 'Unlimited';
      if(unit&&n<=BigInt(Number.MAX_SAFE_INTEGER))return window.ConsolePower(Number(n));
      return n.toLocaleString()+(unit?' mW':'');
    }
    const share=amount('connectionCapacity'),cap=amount('connectionCapacityMaximum');
    return {station,height:entry.height,value,share,maximum:cap,capped:cap!==null&&cap>0n&&share!==null&&share>=cap};
  };
  window.ConsoleEnergyStation=({host,id,services,node,button,inspect,current,reopen,memberFilter,guild})=>{
    host.replaceChildren();
    const link=(label,href)=>{
      const a=node('a',label);a.href=href;
      if(reopen&&href===location.hash)a.onclick=e=>{
        if(e.button===0&&!e.metaKey&&!e.ctrlKey&&!e.shiftKey&&!e.altKey){e.preventDefault();reopen();}
      };
      return a;
    };
    const header=node('header',null,'workspace-header');
    const heading=node('div'),title=node('h1','Substation '+id),icon=node('img');
    icon.src='../img/sui/icon/icon-energy.png';icon.alt='';icon.width=24;icon.height=24;
    title.prepend(icon,document.createTextNode(' '));
    heading.append(link('Energy','#energy'),title);
    const refresh=button('Refresh readings',load);
    header.append(heading,refresh);
    const grid=node('section'),population=node('section');
    const scope=guild?'guild:'+guild:'armada',populationName=guild?'Guild '+guild:'Your Armada';
    header.classList.add('station-power-header');
    const layout=node('div',null,'station-power-layout');
    layout.append(grid,population);host.append(header,layout);
    const memberStatus=node('p'),memberList=node('div');
    memberStatus.setAttribute('role','status');
    population.append(node('h2',populationName),memberStatus,memberList);
    const playerNames=new Map();
    let generation=0,filter=memberFilter||'',query='',page=0;
    let focusMembers=!!memberFilter;
    layout.dataset.workspaceCommands='';
    layout.workspaceCommands=()=>{
      const title=populationName+' · Station '+id;
      const items=[...population.querySelectorAll('[data-station-command]:not(:disabled)')].map(control=>{
        const available=()=>current()&&layout.isConnected&&population.contains(control)&&!control.disabled;
        return {label:control.dataset.stationCommand,description:title,contextAction:true,run:()=>{
          if(!available())throw Error('Station readings changed. Reopen Commands.');
          return ()=>{
            if(!available())return;
            control.focus();
            if(control.tagName==='BUTTON')control.click();
          };
        }};
      });
      return items.length?{title,items}:null;
    };
    function readings(host,items){
      const list=node('dl',null,'replication-readings');
      for(const [label,value] of items){
        const pair=node('div');pair.append(node('dt',label),node('dd',value));list.append(pair);
      }
      host.append(list);
    }
    function drawGrid(result){
      const {station,height,value,capped}=window.ConsoleStationReading(result,id);
      if(station.name)title.lastChild.textContent=station.name+' · '+id;
      if(station.deletion_pending===true||station.deletionPending===true)grid.append(node('p','This station is closing.','energy-warning'));
      readings(grid,[['Share per connection',value('connectionCapacity',true)],['Per-player cap',value('connectionCapacityMaximum',true)]]);
      const source=node('p',value('capacity',true)+' supply · '+value('load',true)+' station load · '+value('connectionCount',false)+' connections');
      grid.append(source);
      if(capped){
        const warning=node('section',null,'energy-warning');
        warning.append(node('strong','Per-player cap reached'),node('p','More supply alone cannot raise the share per connection.'),
          link('Review station cap','#energy/substations/'+id));
        grid.append(warning);
      }
      if(height)grid.append(node('p','Station record · Block '+height,'muted'));
    }
    function drawMembers(snapshot){
      if(snapshot?.scope!==scope||!Array.isArray(snapshot.cells))throw Error('No matching player readings returned.');
      const active=document.activeElement;
      const focused=memberList.contains(active)?active.getAttribute('aria-label'):null;
      const caret=active?.type==='search'?[active.selectionStart,active.selectionEnd]:null;
      memberList.replaceChildren();
      playerNames.clear();
      const members=snapshot.cells.filter(row=>row.substation===id);
      for(const row of members)if(row.name&&row.name!==row.id)playerNames.set(row.id,row.name);
      const complete=row=>Number.isFinite(row.share_mw)&&Number.isFinite(row.headroom_mw);
      const isShort=row=>complete(row)&&row.headroom_mw<0;
      const short=members.filter(isShort).sort((a,b)=>a.headroom_mw-b.headroom_mw);
      const missing=members.filter(row=>!complete(row)).length;
      const count=short.length;
      memberList.append(node('p',members.length?count+' confirmed short on power · '+members.length+' observed'+(missing?' · '+missing+' incomplete':''):(guild?'No guild members observed at this station.':'No players in your Armada observed at this station.')));
      if(snapshot.height)memberList.append(node('p',(guild?'Guild':'Armada')+' observation · Block '+snapshot.height,'muted'));
      if(count){
        const actions=node('div',null,'actions');if(guild)actions.append(link('View guild members','#guild/'+guild+'/members/station/'+id));
        actions.append(link(guild?'Check my Armada at this station':'View all affected in Armada','#armada/station/'+id+'/affected'));
        if(window.ConsoleShareReference){
          const request=button('Request power in Comms',()=>window.ConsoleShareReference({
          id,kind:'need_power',preferredGuild:guild,relatedIds:guild?[guild,...(short.length<=3?short.map(row=>row.id):[])]:short.map(row=>row.id),powerObservation:{scope:guild?'guild':'armada',height:snapshot.height,members:short},services,node,button,inspect
          }));
          request.dataset.stationCommand='Request power in Comms for '+id;
          actions.append(request);
        }
        memberList.append(actions);
      }
      if(members.length){
        if(!filter)filter=count?'short':missing?'incomplete':'all';
        const rank=row=>isShort(row)?0:complete(row)?2:1;
        const sorted=members.slice().sort((a,b)=>{
          return rank(a)-rank(b)||(isShort(a)&&isShort(b)?a.headroom_mw-b.headroom_mw:0)||
            String(a.id).localeCompare(String(b.id),undefined,{numeric:true});
        });
        const tools=node('div',null,'station-member-filters'),select=node('select'),find=node('input');
        select.setAttribute('aria-label','Station member readings');
        for(const [key,title] of [['all','All observed players'],['short','Confirmed shortfalls'],['incomplete','Incomplete readings'],['flagged','Flagged readings']]){
          const option=node('option',title);option.value=key;select.append(option);
        }
        select.value=filter;find.type='search';find.placeholder='Player name or ID';
        find.setAttribute('aria-label','Find station member');find.value=query;
        find.dataset.stationCommand='Find a member at '+id;
        select.dataset.stationCommand='Filter station power readings';
        tools.append(select,find);
        const range=node('p');range.setAttribute('role','status');
        const region=node('div',null,'table-scroll station-member-readings'),table=node('table');
        region.tabIndex=0;region.setAttribute('role','region');region.setAttribute('aria-label','Station member power readings');
        const header=table.createTHead().insertRow();
        for(const title of ['Player','Share','Power balance']){
          const th=node('th',title);th.scope='col';header.append(th);
        }
        const body=table.createTBody();region.append(table);
        const pager=node('div',null,'actions');
        const previous=button('Previous',()=>move(-1)),next=button('Next',()=>move(1));
        function move(delta){
          const pressed=delta>0?next:previous,other=delta>0?previous:next;
          page+=delta;draw();(pressed.disabled?other:pressed).focus();
        }
        function draw(){
          const term=query.trim().toLowerCase();
          const matches=sorted.filter(row=>{
            if(filter==='short'&&!isShort(row)||filter==='incomplete'&&complete(row)||
               filter==='flagged'&&!isShort(row)&&row.dark!==true)return false;
            return [row.name,row.id].some(v=>String(v||'').toLowerCase().includes(term));
          });
          const size=20;
          page=Math.min(page,Math.max(0,Math.ceil(matches.length/size)-1));
          const start=page*size;
          range.textContent=matches.length?(start+1)+'–'+Math.min(start+size,matches.length)+' of '+matches.length.toLocaleString()+' players':'No players match these filters.';
          body.replaceChildren();region.scrollTop=0;
          for(const member of matches.slice(start,start+size)){
            const row=body.insertRow(),who=row.insertCell();
            const name=member.name||member.id||'Unknown player';
            who.append(/^1-\d{1,9}$/.test(member.id)?link(name,guild?'#guild/'+guild+'/members/player/'+member.id:'#lab/lookup/object/'+member.id):node('span',name));
            if(member.id&&member.name&&member.name!==member.id)who.append(node('small',member.id));
            row.insertCell().textContent=window.ConsolePower(member.share_mw);
            const balance=row.insertCell();
            balance.textContent=complete(member)?window.ConsolePower(Math.abs(member.headroom_mw))+(isShort(member)?' short':' headroom'):'Incomplete';
            if(isShort(member))balance.className='power-shortfall';
          }
          region.hidden=!matches.length;pager.hidden=matches.length<=size;
          previous.disabled=!page;next.disabled=start+size>=matches.length;
        }
        select.onchange=()=>{filter=select.value;page=0;draw();};
        find.oninput=()=>{query=find.value;page=0;draw();};
        pager.append(previous,next);
        memberList.append(tools,range,region,pager);draw();
        if(focusMembers){focusMembers=false;select.focus();}
        else if(focused===find.getAttribute('aria-label')){
          find.focus({preventScroll:true});
          if(caret)find.setSelectionRange(...caret);
        }else if(focused===select.getAttribute('aria-label'))select.focus({preventScroll:true});
      }
    }
    async function load(){
      const turn=++generation;
      refresh.disabled=true;
      title.lastChild.textContent='Substation '+id;
      grid.replaceChildren(node('h2','Station power'));
      const previousRequest=memberList.querySelector('button[data-station-command]');
      if(previousRequest)previousRequest.disabled=true;
      const actions=node('div',null,'actions');
      actions.append(link('Review contribution','#energy/distribution/'+id+(guild?'/guild/'+guild:'')),link('Provider agreements','#energy/providers/'+id),
        link('Station controls','#energy/substations/'+id),link('Inspect record','#lab/lookup/object/'+id));
      async function read(section,get,draw,message){
        const status=section===population?memberStatus:node('p');
        status.textContent=section===population&&memberList.childElementCount?'Refreshing member readings…':'Reading…';
        status.hidden=false;
        if(section!==population){status.setAttribute('role','status');section.append(status);}
        const active=()=>current()&&turn===generation;
        try{const result=await get();if(active()){draw(result);status.hidden=true;}}
        catch(error){if(active())status.textContent=message+' '+String(error.message||error)+(section===population&&memberList.childElementCount?' Showing the previous member readings.':'');}
      }
      const gridRead=read(grid,()=>services.objectRecords([id]),drawGrid,'Station record unavailable.');
      gridRead.then(()=>{
        if(!current()||turn!==generation)return;
        if(grid.querySelector('.energy-warning a'))actions.querySelector('a[href^="#energy/substations/"]').remove();
        grid.append(actions);
      });
      await Promise.all([gridRead,read(population,()=>guild?services.guildDistribution(guild,id):services.stations(id),drawMembers,(guild?'Guild':'Armada')+' observation unavailable.')]);
      if(current()&&turn===generation)refresh.disabled=false;
    }
    load();return {refresh:load,nameOfPlayer:id=>playerNames.get(id)};
  };
})();
