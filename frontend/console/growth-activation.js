(function(){
 'use strict';
 function medianDelay(days){
  if(!Number.isFinite(days)||days<0)return 'Unavailable';
  if(days===0)return '0 min';
  if(days*1440<1)return '<1 min';
  const [value,unit]=days<1/24?[days*1440,'min']:days<1?[days*24,'h']:[days,'d'];
  return value.toLocaleString(undefined,{maximumFractionDigits:1})+' '+unit;
 }
  const labels=[
   ['refined_only','Refined, no raid recorded'],['raided_only','Raided, no refinement recorded'],
   ['neither','Neither milestone recorded'],['unresolved','Insufficient records']
  ];
 function activationPartition(cohort){
  const total=cohort?.joined,activated=cohort?.activated,gaps=cohort?.activation_gaps;
  const valid=n=>Number.isSafeInteger(n)&&n>=0&&n<=total;
  if(!Number.isSafeInteger(total)||!valid(activated)||!labels.every(([key])=>valid(gaps?.[key]?.count)))return null;
  const incomplete=gaps.refined_only.count+gaps.raided_only.count+gaps.neither.count;
  const unresolved=gaps.unresolved.count;
  return activated+incomplete+unresolved===total?{incomplete,unresolved}:null;
 }
 window.ConsoleGrowthActivation=({host,node,cohort,weeks=[],players,inspectPlayer})=>{
  host.append(node('h3','Activation milestones'));
  const results=node('div');
  const dated=weeks.filter(w=>/^\d{4}-\d{2}-\d{2}$/.test(w?.week)).slice().sort((a,b)=>b.week.localeCompare(a.week));
  if(dated.length){
   const label=node('label','Milestone cohort '),select=node('select');
   const current=node('option','Selected join window');current.value='';select.append(current);
   for(const week of dated){
    const option=node('option','Week of '+week.week+(week.exact===false?' (approximate)':''));
    option.value=week.week;select.append(option);
   }
   select.onchange=()=>renderMilestones(results,node,dated.find(w=>w.week===select.value)||cohort,players,inspectPlayer);
   label.append(select);host.append(label);
  }
  host.append(results);renderMilestones(results,node,cohort,players,inspectPlayer);
 };
 window.ConsoleGrowthActivation.partition=activationPartition;
 const outcomeLabels=new Map([...labels,['activated','Reached both milestones']]);
 function cohortPlayers(cohort,players){
  if(!Array.isArray(players)||!Array.isArray(cohort.activation_range))return null;
  const [start,end]=cohort.activation_range;
  if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end<start||end>players.length||end-start!==cohort.joined)return null;
  const rows=players.slice(start,end),seen=new Set();
  for(const row of rows){
   if(!/^1-\d{1,9}$/.test(row?.player_id)||seen.has(row.player_id)||!outcomeLabels.has(row.outcome))return null;
   seen.add(row.player_id);
  }
  return rows;
 }
 window.ConsoleGrowthActivation.cohortPlayers=cohortPlayers;
 window.ConsoleGrowthActivation.renderPlayers=renderPlayers;
 function renderPlayers(group,node,rows,inspectPlayer,showOutcome=false){
  const search=node('input');
  search.type='search';search.placeholder='Find player or ID';search.setAttribute('aria-label','Find player in activation group');
  const list=node('ul',null,'activation-player-list'),pager=node('div',null,'pagination');
  const prev=node('button','Previous players'),next=node('button','Next players'),range=node('span');
  prev.type=next.type='button';range.setAttribute('role','status');pager.append(prev,range,next);
  let page=0,matches=rows;
  function draw(){
   list.replaceChildren();
   for(const row of matches.slice(page*25,page*25+25)){
    const item=node('li'),link=node('a',row.name||row.player_id);
    link.href='#lab/lookup/object/'+row.player_id;
    if(inspectPlayer){
     link.setAttribute('aria-haspopup','dialog');
     link.onclick=event=>{
      if(event.button||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
      event.preventDefault();link.focus();inspectPlayer(row.player_id,row.name);
     };
    }
    const player=node('span');player.append(link);
    if(row.name&&row.name!==row.player_id)player.append(node('small',row.player_id));
    if(showOutcome)player.append(node('small',outcomeLabels.get(row.outcome),'signup-player-outcome'));
    item.append(player,node('time',row.joined));list.append(item);
   }
   range.textContent=matches.length?(page*25+1)+'–'+Math.min(matches.length,page*25+25)+' of '+matches.length.toLocaleString():'No matching players';
   prev.hidden=next.hidden=matches.length<=25;
   prev.disabled=page===0;next.disabled=(page+1)*25>=matches.length;
  }
  search.oninput=()=>{
   const query=search.value.trim().toLowerCase();
   matches=rows.filter(row=>((row.name||'')+' '+row.player_id).toLowerCase().includes(query));
   page=0;draw();
  };
  prev.onclick=()=>{page--;draw();if(prev.disabled)next.focus();};
  next.onclick=()=>{page++;draw();if(next.disabled)prev.focus();};
  const titles=node('div',null,'activation-player-labels');
  titles.append(node('span','Player'),node('span','Joined (UTC)'));
  group.append(search,pager,titles,list);draw();
 }
 function renderMilestones(host,node,cohort,players,inspectPlayer){
  const total=cohort.joined,valid=n=>Number.isSafeInteger(n)&&n>=0&&Number.isSafeInteger(total)&&total>=0&&n<=total;
  const size=valid(total)?total.toLocaleString()+' joiner'+(total===1?'':'s'):'Joiner count unavailable';
  host.replaceChildren(node('p',size+' · Activation requires both refining Alpha and initiating a raid, in either order.'));
  const table=node('table',null,'activation-milestones'),head=node('thead'),tr=node('tr'),body=node('tbody');
  for(const label of ['Milestone','Players','Share of joiners','Median from joining']){
   const th=node('th',label);th.scope='col';tr.append(th);
  }
  head.append(tr);
  const milestones=[
   ['Took an action','acted'],['Mined ore','mined','days_to_mine'],
   ['Refined Alpha','refined','days_to_refine'],['Initiated a raid','raided','days_to_raid'],
   ['Activated: refined and raided','activated','days_to_activate']
  ];
  const partition=activationPartition(cohort);
  for(const [label,key,timing] of milestones){
   const row=node('tr'),value=cohort[key],share=node('td'),name=node('th',label);
   name.scope='row';row.append(name,node('td',valid(value)?value.toLocaleString():'Unavailable'));
   if(key==='activated'&&total>0&&partition?.unresolved===total)share.textContent='Awaiting records';
   else if(valid(value)&&total>0){
    const partial=key==='activated'&&partition?.unresolved;
    share.append(node('span',Math.round(value/total*100)+'%'+(partial?' recorded':'')));
    const meter=node('meter');meter.min=0;meter.max=total;meter.value=value;
    meter.setAttribute('aria-label',label+' share of joiners');share.append(meter);
   }else share.textContent=total===0?'No joiners':'Unavailable';
   let delay='Unavailable';
   if(!timing)delay='Not tracked';
   else if(valid(value))delay=value===0?'—':medianDelay(cohort[timing]);
   const timingCell=node('td',delay),timed=cohort.timed?.[timing];
   if(timing&&valid(value)&&Number.isSafeInteger(timed)&&timed>=0&&timed<value){
    if(!timed)timingCell.textContent='Unavailable';
    timingCell.append(node('small',timed.toLocaleString()+' of '+value.toLocaleString()+' timed'));
   }
   row.append(share,timingCell);body.append(row);
  }
  table.append(head,body);const scroll=node('div',null,'table-scroll');
  scroll.tabIndex=0;scroll.setAttribute('role','region');scroll.setAttribute('aria-label','Activation milestones');
  scroll.append(table);host.append(scroll,node('p','Median times use players with a recorded first milestone time.','muted'));
  const known=cohort.ledger_unread===0&&cohort.activity_unread===0;
  const evidence=cohort.activation_gaps;
  if(partition){
   if(Array.isArray(players)&&Array.isArray(cohort.activation_range)){
    const rows=cohortPlayers(cohort,players);
    const outcomes=new Map([...outcomeLabels.keys()].map(key=>[key,[]]));
    for(const row of rows||[])outcomes.get(row.outcome).push(row);
    if(rows&&outcomes.get('activated').length===cohort.activated&&labels.every(([key])=>outcomes.get(key).length===evidence[key].count)){
     if(!total){host.append(node('p','No joiners in this cohort.'));return;}
     host.append(node('h3','Players by activation outcome'));
     const groups=node('div',null,'activation-explorer');
     const choices=node('div',null,'activation-outcomes'),panel=node('section',null,'activation-players');
     choices.setAttribute('role','group');choices.setAttribute('aria-label','Activation outcomes');
     panel.hidden=true;groups.append(choices,panel);
     const ordered=[...labels.slice(0,3)].sort(([a],[b])=>outcomes.get(b).length-outcomes.get(a).length);
     for(const [key,label] of [...ordered,labels[3],['activated','Reached both milestones']]){
      const rows=outcomes.get(key);
      if(!rows.length)continue;
      const choice=node('button');
      choice.dataset.outcome=key;choice.type='button';choice.setAttribute('aria-pressed','false');
      choice.append(node('span',label),node('strong',rows.length.toLocaleString()));
      choice.onclick=()=>{
       const opening=choice.getAttribute('aria-pressed')==='false';
       for(const other of choices.children)other.setAttribute('aria-pressed',String(opening&&other===choice));
       panel.hidden=!opening;panel.replaceChildren();
       if(!opening)return;
       panel.setAttribute('aria-label',label);
       panel.append(node('h4',label));
       if(key==='unresolved')panel.append(node('p','Missing or partial records prevent classification.'));
       renderPlayers(panel,node,rows,inspectPlayer);
      };
      choices.append(choice);
     }
     host.append(groups);return;
    }
    host.append(node('p','The full player list does not match this reading. Refresh Growth to read it again.','muted'));
   }
   const remaining=total-cohort.activated;
   if(!remaining){
    host.append(node('p',total?'All '+total.toLocaleString()+' joiners reached both milestones.':'No joiners in this cohort.'));
    return;
   }
   host.append(node('h3','Joiners without recorded activation'),node('p',remaining.toLocaleString()+' of '+size));
   const groups=node('div',null,'activation-evidence');
   const ranked=labels.slice(0,3).sort(([a],[b])=>evidence[b].count-evidence[a].count);
   for(const [key,label] of [...ranked,labels[3]]){
    const {count,players}=evidence[key];
    if(!count)continue;
    const group=node('details'),heading=node('summary');
    heading.dataset.outcome=key;heading.append(node('span',label),node('strong',count.toLocaleString()));
    group.append(heading);
    if(key==='unresolved')group.append(node('p','Missing or partial records prevent classification.'));
    if(Array.isArray(players)&&players.length){
     const list=node('ul');
     for(const player of players){
      const item=node('li'),id=player?.player_id;
      if(/^1-\d{1,9}$/.test(id)){
       const link=node('a',player.name?player.name+' · '+id:id);
       link.href='#lab/lookup/object/'+id;item.append(link);
      }else item.textContent=player?.name||'Player lookup unavailable';
      list.append(item);
     }
     if(players.length<count)group.append(node('p','Most recent joiners shown: '+players.length+' of '+count.toLocaleString()));
     group.append(list);
    }else group.append(node('p','Player list unavailable.'));
    groups.append(group);
   }
   host.append(groups);
   return;
  }
  if(evidence){host.append(node('p','Activation outcome totals do not match this reading.','muted'));return;}
  if(!known){host.append(node('p','Resolve unread ledger or activity data before interpreting missing milestones as drop-off.','muted'));return;}
  const refined=cohort.refined,raided=cohort.raided,activated=cohort.activated;
  if(![refined,raided,activated].every(valid)||activated>Math.min(refined,raided)||refined+raided-activated>total)return;
  const remaining=total-activated;
  if(!remaining){
    host.append(node('p',total?'All '+total.toLocaleString()+' joiners reached both milestones.':'No joiners in this cohort.'));
    return;
  }
  host.append(node('h3','Where activation is incomplete'),node('p',remaining.toLocaleString()+' of '+total.toLocaleString()+' joiners have yet to reach both milestones.'));
  const groups=node('ol',null,'activation-groups');
  const readings=[
    ['Refined, no raid recorded',refined-activated],
    ['Raided, no refinement recorded',raided-activated],
    ['Neither milestone recorded',total-refined-raided+activated]
  ];
  for(const [label,count] of readings.sort((a,b)=>b[1]-a[1])){
    const row=node('li'),value=node('span');
    const percent=(count/remaining).toLocaleString(undefined,{style:'percent',maximumFractionDigits:1});
    row.append(node('span',label));
    value.append(node('strong',count.toLocaleString()),document.createTextNode(' · '+percent));
    row.append(value);groups.append(row);
  }
  host.append(groups,node('p','Percentages are among joiners with incomplete activation. New joiners have had less time to play.','muted'));
 }
})();
