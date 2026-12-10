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

  // The table and player list must describe the same dated reading and segment.
  window.ConsoleRetentionPlayers=({host,node,week,period,segment,trigger,close,playedSince})=>{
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
      seen.add(id);players.push({row,played});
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
    if(Number.isFinite(day(playedSince)) && start+7*(period-1)<day(playedSince))
      host.append(node('p','Before '+playedSince+', play counts only mining, refining and raids.','muted'));
    const filters=node('div',null,'filters'),label=node('label','Return record'),outcome=node('select');
    for(const [value,title,count] of [['missing','No recorded play',players.length-returned],['returned','Recorded play',returned],['all','All joiners',players.length]]){
      const option=node('option',title+' · '+count.toLocaleString());option.value=value;outcome.append(option);
    }
    outcome.value=returned===players.length?'returned':'missing';label.append(outcome);
    const search=node('input');search.type='search';search.placeholder='Find player or ID';search.setAttribute('aria-label','Find player in return cohort');
    filters.append(label,search);
    const scroll=node('div',null,'table-scroll'),table=node('table'),head=node('thead'),titles=node('tr'),body=node('tbody');
    for(const name of ['Player','Joined (UTC)','First play in week '+period+' (UTC)','Record gaps']){
      const th=node('th',name);th.scope='col';titles.append(th);
    }
    scroll.tabIndex=0;scroll.setAttribute('role','region');scroll.setAttribute('aria-label','Players in this return cohort');
    head.append(titles);table.append(head,body);scroll.append(table);
    const pager=node('div',null,'pagination'),range=node('span'),prev=node('button','Previous players'),next=node('button','Next players');
    range.setAttribute('role','status');prev.type=next.type='button';pager.append(prev,range,next);
    let page=0;
    function draw(){
      const query=search.value.trim().toLowerCase();
      const matches=players.filter(({row,played})=>(outcome.value==='all'||played===(outcome.value==='returned'))&&
        (String(row.name||'')+' '+row.player_id).toLowerCase().includes(query));
      const missing=outcome.value==='missing';
      titles.cells[2].textContent=missing?'Play window (UTC)':'First play in week '+period+' (UTC)';
      scroll.scrollTop=0;body.replaceChildren();
      for(const {row,played} of matches.slice(page*25,page*25+25)){
        const tr=node('tr'),who=node('td'),link=node('a',row.name||row.player_id);
        link.href='#lab/lookup/object/'+row.player_id;who.append(link);
        if(row.name&&row.name!==row.player_id)who.append(node('small',row.player_id));
        const issues=[];
        if(row.ledger_unread)issues.push('Ledger unread');else if(row.ledger_partial)issues.push('Partial ledger');
        if(row.activity_unread)issues.push('Activity unread');
        if(row.raid_history_unread)issues.push('Raid history unread');
        tr.append(who,node('td',row.joined),node('td',missing?windowDates(row.joined,period):played?row.first_play[period]:'No recorded play'),node('td',issues.join(' · ')||'—'));body.append(tr);
      }
      range.textContent=matches.length?(page*25+1)+'–'+Math.min(matches.length,page*25+25)+' of '+matches.length:'No matching players';
      prev.disabled=page===0;next.disabled=(page+1)*25>=matches.length;
    }
    search.oninput=outcome.onchange=()=>{page=0;draw();};
    prev.onclick=()=>{page--;draw();if(prev.disabled)next.focus();};
    next.onclick=()=>{page++;draw();if(next.disabled)prev.focus();};
    host.append(filters,pager,scroll);draw();
  };
})();
