(function(){
 'use strict';
 window.ConsoleGrowthActivation=({host,node,cohort})=>{
  const total=cohort.joined,valid=n=>Number.isSafeInteger(n)&&n>=0&&Number.isSafeInteger(total)&&total>=0&&n<=total;
  host.append(node('h3','Activation milestones'),node('p','Activation requires both refining Alpha and initiating a raid. Each count uses the same join cohort; milestones can happen in either order.','muted'));
  const table=node('table'),head=node('thead'),tr=node('tr'),body=node('tbody');['Milestone','Players','Share of joiners'].forEach(label=>{const th=node('th',label);th.scope='col';tr.append(th);});head.append(tr);
  for(const [label,key] of [['Took an action','acted'],['Mined ore','mined'],['Refined Alpha','refined'],['Initiated a raid','raided'],['Activated: refined and raided','activated']]){const row=node('tr'),value=cohort[key],share=node('td');row.append(node('td',label),node('td',valid(value)?value.toLocaleString():'Unavailable'));if(valid(value)&&total>0){share.append(node('span',Math.round(value/total*100)+'%'));const meter=node('meter');meter.min=0;meter.max=total;meter.value=value;meter.setAttribute('aria-label',label+' share of joiners');share.append(meter);}else share.textContent=total===0?'No joiners':'Unavailable';row.append(share);body.append(row);}table.append(head,body);const scroll=node('div',null,'table-scroll');scroll.tabIndex=0;scroll.setAttribute('role','region');scroll.setAttribute('aria-label','Activation milestones');scroll.append(table);host.append(scroll);
  const delay=cohort.days_to_activate;host.append(node('p','Median time to activation: '+(typeof delay==='number'&&Number.isFinite(delay)&&delay>=0?delay.toLocaleString(undefined,{maximumFractionDigits:1})+' days among activated players with recorded timing.':'Unavailable.')));
  const known=cohort.ledger_unread===0&&cohort.activity_unread===0;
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
 };
})();
