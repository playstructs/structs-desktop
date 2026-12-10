(function(){
 'use strict';
 function medianDelay(days){
  if(!Number.isFinite(days)||days<0)return 'Unavailable';
  if(days===0)return '0 min';
  if(days*1440<1)return '<1 min';
  const [value,unit]=days<1/24?[days*1440,'min']:days<1?[days*24,'h']:[days,'d'];
  return value.toLocaleString(undefined,{maximumFractionDigits:1})+' '+unit;
 }
 window.ConsoleGrowthActivation=({host,node,cohort,weeks=[]})=>{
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
   select.onchange=()=>renderMilestones(results,node,dated.find(w=>w.week===select.value)||cohort);
   label.append(select);host.append(label);
  }
  host.append(results);renderMilestones(results,node,cohort);
 };
 function renderMilestones(host,node,cohort){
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
  for(const [label,key,timing] of milestones){
   const row=node('tr'),value=cohort[key],share=node('td'),name=node('th',label);
   name.scope='row';row.append(name,node('td',valid(value)?value.toLocaleString():'Unavailable'));
   if(valid(value)&&total>0){
    share.append(node('span',Math.round(value/total*100)+'%'));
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
  const labels=[
   ['refined_only','Refined, no raid recorded'],['raided_only','Raided, no refinement recorded'],
   ['neither','Neither milestone recorded'],['unresolved','Insufficient records']
  ];
  if(evidence&&valid(cohort.activated)&&labels.every(([key])=>valid(evidence[key]?.count))
      &&labels.reduce((sum,[key])=>sum+evidence[key].count,cohort.activated)===total){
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
    heading.append(node('span',label),node('strong',count.toLocaleString()));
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
