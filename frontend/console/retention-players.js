(function(){
  'use strict';
  const dayMs=86400000;
  function day(value){
    if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return NaN;
    const time=Date.parse(value+'T00:00:00Z');
    return Number.isFinite(time)&&new Date(time).toISOString().startsWith(value)?time/dayMs:NaN;
  }

  function windowDates(joined,period){
    const start=day(joined)+(period-1)*7;
    const stamp=d=>new Date(d*dayMs).toISOString().slice(0,10);
    return stamp(start)+' – '+stamp(start+6);
  }

  function readWindow(row,start,days){
    if(row.last_activity_read===null||row.activity_unread===true)return 'No activity read';
    const read=day(row.last_activity_read);
    if(!Number.isFinite(read))return 'Read date unavailable';
    if(read<start+7)return 'Read before week closed';
    if(!Number.isSafeInteger(days)||days<7)return 'Read after week closed';
    return start<=read-days?'Latest read may miss early days':'Latest read spans week';
  }
  const unverifiedReturn=player=>!player.played&&player.coverage!=='Latest read spans week';

  // Unrecorded play and an unusable recorded date have different meanings.
  function playInWeek(row,joined,period){
    if(!Object.hasOwn(row.first_play,period))return false;
    const offset=day(row.first_play[period])-joined-7*(period-1);
    return Number.isFinite(offset)&&offset>=0&&offset<7?true:null;
  }

  // The table and player list must describe the same dated reading and segment.
  function readPlayers(week,period,activityDays){
    if(!Array.isArray(week?.players))return null;
    const start=day(week.week),seen=new Set(),players=[];
    let returned=0;
    for(const row of week.players){
      const joined=day(row?.joined),id=row?.player_id,plays=row?.first_play;
      if(!Number.isFinite(start)||!Number.isFinite(joined)||joined<start||joined>=start+7||
        !/^1-\d{1,9}$/.test(id)||seen.has(id)||!plays||typeof plays!=='object'||Array.isArray(plays))break;
      const played=playInWeek(row,joined,period);
      if(played===null)break;
      if(played)returned++;
      const previous=period>1?playInWeek(row,joined,period-1):null;
      seen.add(id);players.push({row,played,previous,coverage:readWindow(row,joined+7*(period-1),activityDays)});
    }
    return players.length===week.joined&&players.length===week.players.length&&returned===week['retained_w'+period]?players:null;
  }
  window.ConsoleRetentionPlayers=({host,node,week,period,segment,trigger,close,activityDays,inspectPlayer,initialFilter})=>{
    const players=readPlayers(week,period,activityDays),returned=week['retained_w'+period];
    const heading=node('h4','Week '+period+' return · Joined the week of '+week.week);
    heading.tabIndex=-1;
    const reviewingCoverage=initialFilter?.outcome==='unverified';
    const back=node('button',reviewingCoverage?'Back to return reading':initialFilter?'Back to cohort path':'Back to cohorts');back.type='button';back.onclick=()=>{close();trigger.focus();};
    host.hidden=false;host.replaceChildren(heading,back);
    heading.focus();
    if(!players){
      host.append(node('p','The player records do not match this cohort reading. Refresh Growth to read it again.'));return;
    }
    host.append(node('p',segment+' · '+returned.toLocaleString()+' of '+players.length.toLocaleString()+' with recorded play · Days '+((period-1)*7)+'–'+(period*7-1)+' after joining.'));
    if(week.exact===false)host.append(node('p','Join dates for this cohort are approximate.','muted'));
    const readCoverage=node('p',null,'muted');
    const filters=node('div',null,'filters'),label=node('label','Week '+period+' record '),outcome=node('select');
    const outcomeNames={missing:'No recorded play',unverified:'No recorded play · week coverage unverified',returned:'Recorded play',all:'All joiners'};
    for(const [value,title] of Object.entries(outcomeNames)){
      const option=node('option',title);option.value=value;outcome.append(option);
    }
    outcome.value=returned===players.length?'returned':'missing';label.append(outcome);
    const search=node('input');search.type='search';search.placeholder='Find player or ID';search.setAttribute('aria-label','Find player in return cohort');
    const coverageLabel=node('label','Week '+period+' activity feed '),coverage=node('select');
    coverageLabel.append(coverage);filters.append(label,coverageLabel,search);
    const previousPeriod=period-1,previousTotal=week['retained_w'+previousPeriod];
    let previousFilter=null,activationFilter=null;
    const activationButtons=new Map();
    const patterns=[];
    let clearComparison;
    if(previousPeriod>0&&Number.isSafeInteger(previousTotal)){
      const comparison=node(reviewingCoverage?'details':'section',null,'return-comparison');
      comparison.append(node(reviewingCoverage?'summary':'h5','Recorded play in weeks '+previousPeriod+' and '+period));
      if(reviewingCoverage)comparison.ontoggle=()=>{
        if(!comparison.open&&previousFilter!==null){previousFilter=null;updateFilters();}
      };
      if(players.some(p=>p.previous===null)||players.filter(p=>p.previous).length!==previousTotal){
        comparison.append(node('p','Week '+previousPeriod+' records do not match its cohort total. Refresh Growth to compare these weeks.','muted'));
      }else{
        const totals=[0,0,0,0];
        for(const p of players)totals[Number(p.previous)*2+Number(p.played)]++;
        const caption=node('p',players.length.toLocaleString()+' joiners across both weeks','muted');
        const chart=node('div',null,'return-patterns');
        for(const [prior,now,label] of [[true,true,'Both weeks'],[true,false,'Week '+previousPeriod+' only'],[false,true,'Week '+period+' only'],[false,false,'Neither week']]){
          const n=totals[Number(prior)*2+Number(now)];
          const btn=node('button'),meter=node('meter');
          btn.type='button';btn.disabled=n===0;btn.setAttribute('aria-pressed','false');
          btn.setAttribute('aria-label',label+' · '+n+' of '+players.length+' joiners');
          meter.min=0;meter.max=players.length;meter.value=n;meter.setAttribute('aria-hidden','true');
          btn.append(node('span',label),meter,node('b',n.toLocaleString()));
          btn.onclick=()=>{
            activationFilter=null;
            if(previousFilter===prior&&outcome.value===(now?'returned':'missing'))previousFilter=null;
            else{previousFilter=prior;outcome.value=now?'returned':'missing';}
            coverage.value='';updateFilters();
          };
          patterns.push({btn,prior,now,label});chart.append(btn);
        }
        clearComparison=node('button','Clear week '+previousPeriod+' filter','text-button');
        clearComparison.type='button';clearComparison.hidden=true;
        clearComparison.onclick=()=>{previousFilter=null;updateFilters();outcome.focus();};
        comparison.append(caption,chart,clearComparison);
      }
      host.append(comparison);
    }
    const activationGroups=new Map([
      ['recorded','Both milestones recorded'],['no_record','No activation recorded'],['unknown','Incomplete records']
    ]);
    // Older reports lack this field. Only compare complete, classified rosters.
    if(period>1&&players.length&&players.every(p=>activationGroups.has(p.row.week_one_activation))){
      const panel=node('details',null,'return-comparison activation-return');
      const title='Week '+period+' return by first-week activation';
      panel.append(node('summary',title),node('p','Activation requires refining Alpha and initiating a raid on UTC days 0–6 after joining.','muted'));
      const groups=node('div',null,'return-patterns');
      for(const [key,label] of activationGroups){
        const group=players.filter(p=>p.row.week_one_activation===key);
        const played=group.filter(p=>p.played).length;
        const percent=group.length?window.ConsoleGrowth.formatRate(played,group.length):'—';
        const choice=node('button'),meter=node('meter');
        choice.type='button';choice.disabled=!group.length;choice.setAttribute('aria-pressed','false');
        choice.setAttribute('aria-label',label+' · '+played+' of '+group.length+' played in week '+period);
        meter.min=0;meter.max=group.length||1;meter.value=played;meter.setAttribute('aria-hidden','true');
        choice.append(node('span',label),meter,node('span',played.toLocaleString()+' / '+group.length.toLocaleString()+' · '+percent));
        choice.onclick=()=>{
          activationFilter=activationFilter===key?null:key;
          previousFilter=null;outcome.value='all';coverage.value='';search.value='';
          updateFilters();
        };
        activationButtons.set(key,choice);groups.append(choice);
      }
      panel.append(node('p','Recorded play in week '+period+' / joiners in each group','muted'),groups);
      // Closing the breakdown restores the roster without its hidden filter.
      panel.ontoggle=()=>{if(!panel.open&&activationFilter!==null){activationFilter=null;updateFilters();}};
      host.append(panel);
      if(initialFilter&&activationGroups.has(initialFilter.activation)){
        activationFilter=initialFilter.activation;panel.open=true;
      }
    }
    if(initialFilter&&Object.hasOwn(outcomeNames,initialFilter.outcome))outcome.value=initialFilter.outcome;
    function chooseCoverage(){
      const group=players.filter(matchesGroup),withPlay=group.filter(p=>p.played).length;
      const totals={all:group.length,returned:withPlay,missing:group.length-withPlay,unverified:group.filter(unverifiedReturn).length};
      for(const option of outcome.options)option.textContent=outcomeNames[option.value]+' · '+totals[option.value].toLocaleString();
      const subset=group.filter(matchesOutcome);
      const counts=new Map();
      for(const player of subset)counts.set(player.coverage,(counts.get(player.coverage)||0)+1);
      readCoverage.hidden=!Number.isSafeInteger(activityDays)||activityDays<7||!subset.length;
      if(!readCoverage.hidden)readCoverage.textContent='Latest activity reads span all seven days of week '+period+' for '+(counts.get('Latest read spans week')||0).toLocaleString()+' of '+subset.length.toLocaleString()+' joiners in this group.';
      const previous=coverage.value;
      coverage.replaceChildren();
      for(const [key,total] of [['',subset.length],...Array.from(counts).sort(([a],[b])=>a.localeCompare(b))]){
        const option=node('option',(key||'All reads')+' · '+total.toLocaleString());option.value=key;coverage.append(option);
      }
      coverage.value=counts.has(previous)?previous:'';
    }
    function matchesGroup({row,previous}){
      return (previousFilter===null||previous===previousFilter)&&(activationFilter===null||row.week_one_activation===activationFilter);
    }
    function matchesOutcome(player){
      if(outcome.value==='unverified')return unverifiedReturn(player);
      return outcome.value==='all'||player.played===(outcome.value==='returned');
    }
    const scroll=node('div',null,'table-scroll'),table=node('table'),head=node('thead'),titles=node('tr'),body=node('tbody');
    const columns=reviewingCoverage?['player','feed','play','joined','gaps']:['player','joined','play','feed','gaps'];
    const labels={player:'Player',joined:'Joined (UTC)',play:'',feed:'Latest activity read',gaps:'Other record gaps'};
    const headers={};
    for(const key of columns){
      const th=node('th',labels[key]);th.scope='col';titles.append(th);headers[key]=th;
    }
    scroll.tabIndex=0;scroll.setAttribute('role','region');scroll.setAttribute('aria-label','Players in this return cohort');
    head.append(titles);table.append(head,body);scroll.append(table);
    const pager=node('div',null,'pagination'),range=node('span'),prev=node('button','Previous players'),next=node('button','Next players');
    range.setAttribute('role','status');prev.type=next.type='button';pager.append(prev,range,next);
    let page=0;
    function draw(){
      const query=search.value.trim().toLowerCase();
      const matches=players.filter(player=>matchesGroup(player)&&matchesOutcome(player)&&(!coverage.value||player.coverage===coverage.value)&&
        (String(player.row.name||'')+' '+player.row.player_id).toLowerCase().includes(query));
      const missing=outcome.value==='missing'||outcome.value==='unverified';
      headers.play.textContent=missing?'Play window (UTC)':'First play in week '+period+' (UTC)';
      scroll.scrollTop=0;body.replaceChildren();
      for(const {row,played,previous,coverage:status} of matches.slice(page*25,page*25+25)){
        const tr=node('tr'),who=node('td'),link=node('a',row.name||row.player_id);
        link.href='#lab/lookup/object/'+row.player_id;
        if(inspectPlayer){
          link.setAttribute('aria-haspopup','dialog');
          link.onclick=event=>{
            if(event.button||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
            event.preventDefault();link.focus();inspectPlayer(row.player_id,row.name);
          };
        }
        who.append(link);
        if(row.name&&row.name!==row.player_id)who.append(node('small',row.player_id));
        const issues=[];
        if(row.ledger_unread)issues.push('Ledger unread');else if(row.ledger_partial)issues.push('Partial ledger');
        const feed=node('td',status);
        if(Number.isFinite(day(row.last_activity_read)))feed.append(node('small',row.last_activity_read));
        if(row.raid_history_unread)issues.push('Raid history unread');
        const play=node('td',missing?windowDates(row.joined,period):played?row.first_play[period]:'No recorded play');
        if(previousFilter!==null){
          play.append(node('small','Week '+previousPeriod+' · '+(previous?row.first_play[previousPeriod]:'No recorded play')));
          feed.append(node('small','Week '+previousPeriod+' · '+readWindow(row,day(row.joined)+7*(previousPeriod-1),activityDays)));
        }
        const cells={player:who,feed,play,joined:node('td',row.joined),gaps:node('td',issues.join(' · ')||'—')};
        tr.append(...columns.map(key=>cells[key]));body.append(tr);
      }
      range.textContent=matches.length?(page*25+1)+'–'+Math.min(matches.length,page*25+25)+' of '+matches.length:'No matching players';
      const pattern=patterns.find(p=>p.prior===previousFilter&&outcome.value===(p.now?'returned':'missing'));
      if(pattern)range.textContent+=' · '+pattern.label;
      else if(previousFilter!==null)range.textContent+=' · Week '+previousPeriod+(previousFilter?' recorded play':' no recorded play');
      if(activationFilter)range.textContent+=' · '+activationGroups.get(activationFilter);
      prev.hidden=next.hidden=matches.length<=25;
      prev.disabled=page===0;next.disabled=(page+1)*25>=matches.length;
    }
    search.oninput=coverage.onchange=()=>{page=0;draw();};
    function updateFilters(){
      for(const {btn,prior,now} of patterns)btn.setAttribute('aria-pressed',String(previousFilter===prior&&outcome.value===(now?'returned':'missing')));
      for(const [key,btn] of activationButtons)btn.setAttribute('aria-pressed',String(key===activationFilter));
      if(clearComparison)clearComparison.hidden=previousFilter===null;
      chooseCoverage();page=0;draw();
    }
    outcome.onchange=updateFilters;
    prev.onclick=()=>{page--;draw();if(prev.disabled)next.focus();};
    next.onclick=()=>{page++;draw();if(next.disabled)prev.focus();};
    host.append(filters,readCoverage,pager,scroll);updateFilters();
  };
  window.ConsoleRetentionPlayers.read=readPlayers;
  window.ConsoleRetentionPlayers.unverifiedReturn=unverifiedReturn;
})();
