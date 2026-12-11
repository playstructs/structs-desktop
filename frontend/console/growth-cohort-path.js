(function(){
  'use strict';
  window.ConsoleGrowthCohortPath=({host,node,weeks,selected,select,period,activityDays,inspect})=>{
    if(!selected&&!weeks.some(w=>Array.isArray(w.players)&&w.players.some(p=>p?.week_one_activation)))return;
    const date=node('select'),label=node('label','Join week (UTC) '),reading=node('div');
    const latest=node('option','Latest closed join week'+(weeks.length?' · '+weeks[0].week:''));latest.value='';date.append(latest);
    for(const week of weeks){
      const option=node('option',week.week);option.value=week.week;date.append(option);
    }
    if(selected&&!weeks.some(w=>w.week===selected)){
      const missing=node('option',selected+' · Unavailable');missing.value=selected;date.append(missing);
    }
    date.value=selected||'';label.append(date);
    host.hidden=false;host.append(node('h3','From join to return'),label,reading);
    date.onchange=()=>{select(date.value||null);draw();};
    function draw(){
      const week=date.value?weeks.find(w=>w.week===date.value):weeks[0];
      reading.replaceChildren();
      const players=week&&window.ConsoleRetentionPlayers?.read?.(week,period,activityDays);
      if(!players?.length||players.some(p=>!['recorded','no_record','unknown'].includes(p.row.week_one_activation))){
        reading.append(node('p','A complete player breakdown is unavailable for this join week.'));return;
      }
      const joined=players.length;
      const activated=players.filter(p=>p.row.week_one_activation==='recorded');
      const returned=activated.filter(p=>p.played).length;
      const unknown=players.filter(p=>p.row.week_one_activation==='unknown').length;
      if(week.exact===false)reading.append(node('p','Approximate join dates.','muted'));
      const chart=node('ol'),actions=node('div',null,'actions');
      function drill(label,n,activation,outcome){
        const button=node('button',label+' · '+n.toLocaleString(),'text-button');button.type='button';
        button.disabled=!n;button.setAttribute('aria-expanded','false');
        button.onclick=()=>inspect(week,period,button,{activation,outcome});
        return button;
      }
      for(const [label,n,group,outcome] of [
        ['Joined',joined,null,'all'],
        ['Activated in week 1',activated.length,'recorded','all'],
        ['Played again in week '+period,returned,'recorded','returned']
      ]){
        const row=node('li'),bar=node('meter');
        bar.min=0;bar.max=joined;bar.value=n;bar.setAttribute('aria-hidden','true');
        row.append(drill(label,n,group,outcome),bar,node('span',Math.round(100*n/joined)+'% of joiners'));
        chart.append(row);
      }
      const missing=joined-activated.length-unknown;
      if(missing)actions.append(drill('No first-week activation recorded',missing,'no_record','all'));
      if(unknown)actions.append(drill('Unresolved activation',unknown,'unknown','all'));
      if(activated.length>returned)actions.append(drill('No recorded week '+period+' return after activation',activated.length-returned,'recorded','missing'));
      reading.append(chart);
      if(activated.length)reading.append(node('p',returned.toLocaleString()+' of '+activated.length.toLocaleString()+' activated players played again in week '+period+' ('+Math.round(100*returned/activated.length)+'%).'));
      reading.append(node('p','Activation requires refining Alpha and initiating a raid in the first seven days. Week '+period+' covers days '+((period-1)*7)+'–'+(period*7-1)+' after joining.','muted'));
      if(actions.childElementCount)reading.append(actions);
      const missingReturn=activated.filter(p=>!p.played);
      if(missingReturn.length){
        const covered=missingReturn.filter(p=>p.coverage==='Latest read spans week').length;
        const unverified=missingReturn.length-covered;
        if(unverified)reading.append(node('p','Full-week activity coverage is unverified for '+unverified.toLocaleString()+' of '+missingReturn.length.toLocaleString()+' activated players without a recorded return.','muted'));
      }
    }
    draw();
  };
})();
