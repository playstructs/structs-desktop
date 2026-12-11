(function () {
  'use strict';
  const sources=[['guild_api_requests','Guild API'],['lcd_requests','Chain LCD']];
  const number=value=>Number.isFinite(value)?value.toLocaleString():'Unavailable';
  const time=value=>Number.isFinite(value)&&value>0?new Date(value).toLocaleString():'Not recorded';

  window.ConsoleLabNetwork=({host,services,node,button,inspect,facts,current})=>{
    const historyState={open:location.hash==='#lab/network/history',period:'24h',at:null};
    let snapshot=null,selectedSource='lcd_requests',lastRead=0,timer=null,pending=false,closed=false,historyGeneration=0;
    const active=()=>!closed&&current();

    const header=node('header',null,'workspace-header network-heading'),title=node('div');
    title.append(node('h1','Lab'),node('p','Network diagnostics','muted'));
    const refresh=button('Refresh',()=>load(true)),cadence=node('select'),rate=node('label','Refresh rate ');
    for(const [ms,name] of [[0,'Manual'],[15000,'Every 15 seconds'],[60000,'Every minute']]){
      const option=node('option',name);option.value=String(ms);cadence.append(option);
    }
    cadence.onchange=schedule;
    rate.append(cadence);
    const controls=node('div',null,'actions');controls.append(rate,refresh);header.append(title,controls);
    const notice=node('p','Reading network health…');notice.setAttribute('role','status');
    const verdict=node('section'),history=node('div');
    const parts=node('details'),partsLabel=node('summary','Subsystem readings'),partList=node('div');
    parts.append(partsLabel,partList);

    const traffic=node('section',null,'network-traffic'),stats=node('div',null,'network-stats');
    const summary=node('table'),columns=node('tr'),thead=node('thead'),rows=node('tbody');
    summary.setAttribute('aria-label','Network request counts');
    for(const label of ['Source','Since launch','This minute','Last minute']){
      const th=node('th',label);th.scope='col';columns.append(th);
    }
    thead.append(columns);summary.append(thead,rows);
    const sourceRows=[];
    for(const [key,name] of sources){
      const row=node('tr'),label=node('th');label.scope='row';
      const pick=button(name,()=>{selectedSource=key;drawPaths();});
      pick.setAttribute('aria-label','Show '+name+' request paths');
      label.append(pick);
      const cells=['total','this_minute','last_minute'].map(()=>node('td'));
      row.append(label,...cells);rows.append(row);sourceRows.push({key,pick,cells});
    }
    const paths=node('section',null,'network-paths'),verification=node('section',null,'network-verification');
    const split=node('div',null,'network-read-breakdown');split.append(paths,verification);
    traffic.append(node('h3','Requests from this app'),node('p','Local request counts. This minute is still in progress.','muted'),summary,split);
    const raw=node('details'),rawData=node('pre');
    raw.append(node('summary','Raw diagnostic response'),rawData);
    raw.ontoggle=()=>{if(raw.open&&snapshot)rawData.textContent=JSON.stringify(snapshot,null,2);};
    const detail=node('div',null,'network-diagnostic-detail');
    detail.hidden=true;detail.append(stats,traffic,parts,raw);
    host.replaceChildren(header,notice,verdict,history,detail);

    function mountHistory(){
      const token=++historyGeneration;
      history.replaceChildren();
      window.ConsoleHealthHistory({host:history,services,node,button,inspect,facts,state:historyState,
        current:()=>active()&&token===historyGeneration});
    }
    function drawPaths(){
      const name=sources.find(([key])=>key===selectedSource)[1],data=snapshot?.[selectedSource];
      for(const {key,pick} of sourceRows)pick.setAttribute('aria-pressed',String(key===selectedSource));
      paths.replaceChildren(node('h4','Busiest paths · '+name));
      if(!Array.isArray(data?.top_paths)){paths.append(node('p','Path counts unavailable.'));return;}
      if(!data.top_paths.length){paths.append(node('p','No paths recorded.'));return;}
      const at=data.top_paths_at_ms;
      paths.append(node('p',Number.isFinite(at)?'Minute starting '+time(at):'Recorded minute · exact time unavailable','muted'));
      const list=node('ol');
      for(const path of data.top_paths){
        const row=node('li');row.append(node('code',path.path),node('strong',number(path.count)));list.append(row);
      }
      paths.append(list);
    }
    function draw(data){
      verdict.replaceChildren(node('h2',data.verdict.line||'System health'),node('p','Observed '+time(data.verdict.at_ms),'muted'));
      const affected=data.verdict.parts.filter(p=>p.state==='stopped'||p.state==='degraded');
      if(affected.length){
        const issues=node('ul',null,'network-issues');
        for(const p of affected)issues.append(node('li',p.name+' · '+[p.word||p.state,...(p.words||[])].join(' · ')));
        verdict.append(issues);
      }
      partsLabel.textContent='Subsystem readings ('+data.verdict.parts.length+')';
      partList.replaceChildren();
      for(const [group,label] of [['relays','Chain and relays'],['uplink','Connections'],['work','Signing and work']]){
        const parts=data.verdict.parts.filter(p=>p.group===group);
        if(!parts.length)continue;
        const list=node('dl',null,'network-parts');
        for(const p of parts){
          const dd=node('dd');dd.append(node('strong',p.word||p.state),node('span',(p.words||[]).join(' · ')));
          if(p.since_ms)dd.append(node('small','Since '+time(p.since_ms)));
          if(p.at_ms)dd.append(node('small','Last observation '+time(p.at_ms)));
          list.append(node('dt',p.name),dd);
        }
        partList.append(node('h3',label),list);
      }
      const seconds=ms=>Number.isFinite(ms)?number(Math.round(ms/1000))+' s':'Unavailable';
      const readings=node('dl',null,'energy-readings');
      for(const [label,value] of [['Sync age',seconds(data.sync_age_ms)],['Sync interval',seconds(data.sync_interval_ms)],['Dropped telemetry',number(data.telemetry_dropped)],['Agent last call',time(data.agent?.last_call_ms)]]){
        const pair=node('div');pair.append(node('dt',label),node('dd',value));readings.append(pair);
      }
      stats.replaceChildren(readings);
      for(const {key,cells} of sourceRows){
        ['total','this_minute','last_minute'].forEach((field,i)=>{cells[i].textContent=number(data[key]?.[field]);});
      }
      drawPaths();
      const verify=data.verify||{},counts=node('dl');
      for(const [field,name] of [['snapshot_hits','Snapshot hits'],['guild_reads','Guild reads'],['lcd_reads','LCD reads'],['failovers_to_lcd','Fallbacks to LCD']]){
        counts.append(node('dt',name),node('dd',number(verify[field])));
      }
      const source={guild:'Guild API',lcd:'Chain LCD'}[verify.source]||verify.source||'Unavailable';
      verification.replaceChildren(node('h4','Pre-sign verification'),node('p','Configured source · '+source,'muted'),counts);
      if(raw.open)rawData.textContent=JSON.stringify(data,null,2);
      detail.hidden=false;
    }
    function schedule(){
      clearTimeout(timer);
      const ms=Number(cadence.value);
      if(ms&&active()&&!pending&&!document.hidden)timer=setTimeout(()=>load(false),ms);
    }
    async function load(manual){
      if(!active()||pending)return;
      clearTimeout(timer);pending=true;refresh.setAttribute('aria-disabled','true');
      try{
        const data=await services.networkHealth();
        if(!active())return;
        if(!Array.isArray(data?.verdict?.parts))throw Error('Network health response unavailable.');
        snapshot=data;draw(data);lastRead=Date.now();
        notice.textContent='';notice.hidden=true;refresh.textContent='Refresh';
        if(manual)mountHistory();
      }catch(error){
        if(!active())return;
        refresh.textContent='Retry';notice.hidden=false;
        notice.textContent=(lastRead?'Refresh failed. Showing readings from '+time(lastRead)+'. ':'Network diagnostics unavailable. ')+String(error.message||error);
      }finally{
        pending=false;
        if(active()){refresh.removeAttribute('aria-disabled');schedule();}
      }
    }
    host.consoleCleanup=()=>{
      closed=true;clearTimeout(timer);document.removeEventListener('visibilitychange',schedule);
    };
    document.addEventListener('visibilitychange',schedule);
    mountHistory();load(false);
  };
})();
