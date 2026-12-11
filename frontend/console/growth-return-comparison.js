(function(){
  'use strict';
  const count=n=>Number.isSafeInteger(n)&&n>=0;
  function measured(week,key){
    return count(week?.joined)&&week.joined>0&&count(week[key])&&week[key]<=week.joined;
  }
  window.ConsoleGrowthReturnComparison=({host,node,segments,selection,save,inspectPlayer,focus,compare})=>{
    const groups=segments.map(segment=>({
      label:segment.label||segment.key,
      activityDays:segment.pirate_cohorts?.activity_window_days,
      weeks:new Map((segment.pirate_cohorts?.weeks||[]).filter(w=>/^\d{4}-\d{2}-\d{2}$/.test(w?.week)).map(w=>[w.week,w]))
    }));
    const dates=[...new Set(groups.flatMap(group=>[...group.weeks.keys()]))].sort().reverse();
    if(!dates.length&&!selection)return;
    const groupLabel={tutorial:'training outcome',guild:'guild',interface:'interface',replicant:'player type'}[compare]||'group';
    const panel=node('details',null,'return-comparison'),summary=node('summary','Compare retention by '+groupLabel);
    const filters=node('div',null,'filters'),date=node('select'),period=node('select');
    const label=(title,input)=>{const field=node('label',title);field.append(input);return field;};
    for(const day of dates){const option=node('option',day);option.value=day;date.append(option);}
    for(let n=1;n<=8;n++){
      const option=node('option','Week '+n+' · days '+((n-1)*7)+'–'+(n*7-1));option.value=String(n);period.append(option);
    }
    period.value=selection?.period||'2';
    if(selection&&!dates.includes(selection.week)){
      const option=node('option',selection.week+' · unavailable');option.value=selection.week;date.append(option);
    }
    const eligible=day=>groups.filter(g=>measured(g.weeks.get(day),'retained_w'+period.value)).length;
    date.value=selection?.week||dates.find(day=>eligible(day)>=2)||dates.find(day=>eligible(day)>0)||dates[0];
    filters.append(label('Join week (UTC) ',date),label('Week after joining ',period));
    const scroll=node('div',null,'table-scroll'),table=node('table',null,'growth-comparison'),header=node('thead'),labels=node('tr'),body=node('tbody');
    scroll.tabIndex=0;scroll.setAttribute('role','region');scroll.setAttribute('aria-label','Retention comparison');
    for(const title of ['Group','Joiners','Recorded return','No recorded play','Unread records']){
      const th=node('th',title);th.scope='col';labels.append(th);
    }
    header.append(labels);table.append(header,body);scroll.append(table);
    const players=node('section',null,'retention-players');players.hidden=true;
    let trigger;
    function closePlayers(){
      trigger?.setAttribute('aria-expanded','false');trigger=null;players.hidden=true;players.replaceChildren();
    }
    function draw(){
      closePlayers();body.replaceChildren();
      const n=Number(period.value),key='retained_w'+n;
      for(const group of groups){
        const week=group.weeks.get(date.value),row=node('tr'),name=node('th',group.label);name.scope='row';
        if(week?.exact===false)name.append(node('small','Approximate join week'));
        const valid=measured(week,key);
        const reading=node('td');
        if(valid){
          const total=week.joined,returned=week[key],percent=(100*returned/total).toLocaleString(undefined,{maximumFractionDigits:1});
          const rate=node('strong',percent+'%'),numbers=node('small',returned.toLocaleString()+' / '+total.toLocaleString());
          if(Array.isArray(week.players)&&window.ConsoleRetentionPlayers){
            const open=node('button',null,'text-button');open.type='button';
            open.setAttribute('aria-expanded','false');open.setAttribute('aria-label','Inspect '+group.label+' · '+returned+' of '+total+' returned');
            open.onclick=()=>{
              const alreadyOpen=trigger===open;closePlayers();if(alreadyOpen)return;
              trigger=open;open.setAttribute('aria-expanded','true');
              window.ConsoleRetentionPlayers({host:players,node,week,period:n,segment:group.label,activityDays:group.activityDays,trigger,close:closePlayers,inspectPlayer});
            };
            open.append(rate,numbers);reading.append(open);
          }else reading.append(rate,numbers);
          const meter=node('meter');meter.min=0;meter.max=total;meter.value=returned;meter.setAttribute('aria-hidden','true');reading.append(meter);
        }else reading.textContent=week?.joined===0?'No joiners':week?.[key]===null?'Window still open':'Unavailable';
        const coverage=node('td');
        if(count(week?.ledger_unread)&&count(week?.activity_unread)){
          coverage.textContent='Ledger '+week.ledger_unread+' · Activity '+week.activity_unread;
        }else coverage.textContent='Unknown';
        row.append(name,node('td',count(week?.joined)?week.joined.toLocaleString():'—'),reading,node('td',valid?(week.joined-week[key]).toLocaleString():'—'),coverage);
        body.append(row);
      }
    }
    function select(){if(!panel.open)return;save({week:date.value,period:period.value});draw();}
    date.onchange=period.onchange=select;
    panel.ontoggle=()=>{if(!panel.isConnected)return;if(panel.open)select();else{closePlayers();save(null);}};
    panel.append(summary,filters,scroll,players);host.append(panel);
    if(selection){panel.open=true;if(focus){summary.focus();summary.scrollIntoView?.({block:'nearest'});}}
  };
})();
