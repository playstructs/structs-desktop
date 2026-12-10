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

  // The table and player list must describe the same dated reading and segment.
  window.ConsoleRetentionPlayers=({host,node,week,period,segment,trigger,close,activityDays})=>{
    const start=day(week.week),seen=new Set(),players=[];
    let returned=0;
    for(const row of week.players){
      const joined=day(row?.joined),id=row?.player_id,plays=row?.first_play;
      if(!Number.isFinite(start)||!Number.isFinite(joined)||joined<start||joined>=start+7||
        !/^1-\d{1,9}$/.test(id)||seen.has(id)||!plays||typeof plays!=='object'||Array.isArray(plays))break;
      const played=Object.hasOwn(plays,period);
      if(played){
        const first=day(plays[period]),offset=first-joined-7*(period-1);
        if(!Number.isFinite(offset)||offset<0||offset>=7)break;
        returned++;
      }
      seen.add(id);players.push({row,played,coverage:readWindow(row,joined+7*(period-1),activityDays)});
    }
    const heading=node('h4','Week '+period+' return · Joined the week of '+week.week);
    heading.tabIndex=-1;
    const back=node('button','Back to cohorts');back.type='button';back.onclick=()=>{close();trigger.focus();};
    host.hidden=false;host.replaceChildren(heading,back);
    heading.focus();
    if(players.length!==week.joined||players.length!==week.players.length||returned!==week['retained_w'+period]){
      host.append(node('p','The player records do not match this cohort reading. Refresh Growth to read it again.'));return;
    }
    host.append(node('p',segment+' · '+returned.toLocaleString()+' of '+players.length.toLocaleString()+' with recorded play · Days '+((period-1)*7)+'–'+(period*7-1)+' after joining.'));
    if(week.exact===false)host.append(node('p','Join dates for this cohort are approximate.','muted'));
    const missingPlayers=players.filter(player=>!player.played);
    if(Number.isInteger(activityDays)&&missingPlayers.length){
      const spanning=missingPlayers.filter(player=>player.coverage==='Latest read spans week').length;
      const count=missingPlayers.length.toLocaleString(),people=missingPlayers.length===1?'joiner':'joiners';
      host.append(node('p','Activity reads span the full week for '+spanning.toLocaleString()+' of '+count+' '+people+' without recorded play.','muted'));
    }
    const filters=node('div',null,'filters'),label=node('label','Return record'),outcome=node('select');
    for(const [value,title,count] of [['missing','No recorded play',players.length-returned],['returned','Recorded play',returned],['all','All joiners',players.length]]){
      const option=node('option',title+' · '+count.toLocaleString());option.value=value;outcome.append(option);
    }
    outcome.value=returned===players.length?'returned':'missing';label.append(outcome);
    const search=node('input');search.type='search';search.placeholder='Find player or ID';search.setAttribute('aria-label','Find player in return cohort');
    const coverageLabel=node('label','Activity feed'),coverage=node('select');
    coverageLabel.append(coverage);filters.append(label,coverageLabel,search);
    function chooseCoverage(){
      const subset=players.filter(matchesOutcome);
      const counts=new Map();
      for(const player of subset)counts.set(player.coverage,(counts.get(player.coverage)||0)+1);
      const previous=coverage.value;
      coverage.replaceChildren();
      for(const [key,total] of [['',subset.length],...Array.from(counts).sort(([a],[b])=>a.localeCompare(b))]){
        const option=node('option',(key||'All reads')+' · '+total.toLocaleString());option.value=key;coverage.append(option);
      }
      coverage.value=counts.has(previous)?previous:'';
    }
    function matchesOutcome({played}){
      return outcome.value==='all'||played===(outcome.value==='returned');
    }
    const scroll=node('div',null,'table-scroll'),table=node('table'),head=node('thead'),titles=node('tr'),body=node('tbody');
    for(const name of ['Player','Joined (UTC)','First play in week '+period+' (UTC)','Latest activity read','Other record gaps']){
      const th=node('th',name);th.scope='col';titles.append(th);
    }
    scroll.tabIndex=0;scroll.setAttribute('role','region');scroll.setAttribute('aria-label','Players in this return cohort');
    head.append(titles);table.append(head,body);scroll.append(table);
    const pager=node('div',null,'pagination'),range=node('span'),prev=node('button','Previous players'),next=node('button','Next players');
    range.setAttribute('role','status');prev.type=next.type='button';pager.append(prev,range,next);
    let page=0;
    function draw(){
      const query=search.value.trim().toLowerCase();
      const matches=players.filter(player=>matchesOutcome(player)&&(!coverage.value||player.coverage===coverage.value)&&
        (String(player.row.name||'')+' '+player.row.player_id).toLowerCase().includes(query));
      const missing=outcome.value==='missing';
      titles.cells[2].textContent=missing?'Play window (UTC)':'First play in week '+period+' (UTC)';
      scroll.scrollTop=0;body.replaceChildren();
      for(const {row,played,coverage:status} of matches.slice(page*25,page*25+25)){
        const tr=node('tr'),who=node('td'),link=node('a',row.name||row.player_id);
        link.href='#lab/lookup/object/'+row.player_id;who.append(link);
        if(row.name&&row.name!==row.player_id)who.append(node('small',row.player_id));
        const issues=[];
        if(row.ledger_unread)issues.push('Ledger unread');else if(row.ledger_partial)issues.push('Partial ledger');
        const feed=node('td',status);
        if(Number.isFinite(day(row.last_activity_read)))feed.append(node('small',row.last_activity_read));
        if(row.raid_history_unread)issues.push('Raid history unread');
        tr.append(who,node('td',row.joined),node('td',missing?windowDates(row.joined,period):played?row.first_play[period]:'No recorded play'),feed,node('td',issues.join(' · ')||'—'));body.append(tr);
      }
      range.textContent=matches.length?(page*25+1)+'–'+Math.min(matches.length,page*25+25)+' of '+matches.length:'No matching players';
      prev.hidden=next.hidden=matches.length<=25;
      prev.disabled=page===0;next.disabled=(page+1)*25>=matches.length;
    }
    search.oninput=coverage.onchange=()=>{page=0;draw();};
    outcome.onchange=()=>{chooseCoverage();page=0;draw();};
    prev.onclick=()=>{page--;draw();if(prev.disabled)next.focus();};
    next.onclick=()=>{page++;draw();if(next.disabled)prev.focus();};
    host.append(filters,pager,scroll);chooseCoverage();draw();
  };
})();
