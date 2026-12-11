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
  window.ConsoleEnergyStation=({host,id,services,node,button,inspect,current,reopen})=>{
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
    const grid=node('section'),armada=node('section');
    header.classList.add('station-power-header');
    const layout=node('div',null,'station-power-layout');
    layout.append(grid,armada);host.append(header,layout);
    const playerNames=new Map();
    let generation=0;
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
    function drawArmada(snapshot){
      if(snapshot?.scope!=='armada'||!Array.isArray(snapshot.cells))throw Error('No Armada reading returned.');
      const members=snapshot.cells.filter(row=>row.substation===id);
      for(const row of members)if(row.name&&row.name!==row.id)playerNames.set(row.id,row.name);
      const complete=row=>Number.isFinite(row.share_mw)&&Number.isFinite(row.headroom_mw);
      const short=members.filter(row=>complete(row)&&row.headroom_mw<0).sort((a,b)=>a.headroom_mw-b.headroom_mw);
      const missing=members.filter(row=>!complete(row)).length;
      const count=short.length;
      armada.append(node('p',members.length?count+' confirmed short on power · '+members.length+' observed'+(missing?' · '+missing+' incomplete':''):'No players in your Armada observed at this station.'));
      if(count){
        const list=node('ul',null,'station-shortfalls');
        for(const member of short.slice(0,5)){
          const item=node('li'),valid=/^1-\d{1,9}$/.test(member.id);
          item.append(valid?link(member.name||member.id,'#lab/lookup/object/'+member.id):node('span',member.name||'Player unknown'),
            node('strong',window.ConsolePower(-member.headroom_mw)+' short'));list.append(item);
        }
        armada.append(list);
        const actions=node('div',null,'actions');actions.append(link('View all affected in Armada','#armada/station/'+id+'/affected'));
        if(window.ConsoleShareReference)actions.append(button('Request power in Comms',()=>window.ConsoleShareReference({
          id,kind:'need_power',relatedIds:short.map(row=>row.id),services,node,button,inspect
        })));
        armada.append(actions);
      }
      if(snapshot.height)armada.append(node('p','Armada observation · Block '+snapshot.height,'muted'));
    }
    async function load(){
      const turn=++generation;
      refresh.disabled=true;playerNames.clear();
      title.lastChild.textContent='Substation '+id;
      grid.replaceChildren(node('h2','Station power'));
      armada.replaceChildren(node('h2','Your Armada'));
      const actions=node('div',null,'actions');
      actions.append(link('Review contribution','#energy/distribution/'+id),link('Provider agreements','#energy/providers/'+id),
        link('Station controls','#energy/substations/'+id),link('Inspect record','#lab/lookup/object/'+id));
      async function read(section,get,draw,message){
        const status=node('p','Reading…');status.setAttribute('role','status');section.append(status);
        const active=()=>current()&&turn===generation;
        try{const result=await get();if(active()){draw(result);status.remove();}}
        catch(error){if(active())status.textContent=message+' '+String(error.message||error);}
      }
      const gridRead=read(grid,()=>services.objectRecords([id]),drawGrid,'Station record unavailable.');
      gridRead.then(()=>{
        if(!current()||turn!==generation)return;
        if(grid.querySelector('.energy-warning a'))actions.querySelector('a[href^="#energy/substations/"]').remove();
        grid.append(actions);
      });
      await Promise.all([gridRead,read(armada,()=>services.stations(id),drawArmada,'Armada observation unavailable.')]);
      if(current()&&turn===generation)refresh.disabled=false;
    }
    load();return {refresh:load,nameOfPlayer:id=>playerNames.get(id)};
  };
})();
