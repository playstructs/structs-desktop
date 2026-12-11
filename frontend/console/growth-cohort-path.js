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
      const chart=node('ol');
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
      reading.append(chart);
      if(activated.length)reading.append(node('p',returned.toLocaleString()+' of '+activated.length.toLocaleString()+
        ' activated players played again in week '+period+' ('+Math.round(100*returned/activated.length)+'%).'));
      const missing=joined-activated.length-unknown;
      const missingReturn=activated.filter(p=>!p.played);
      const unverified=missingReturn.filter(window.ConsoleRetentionPlayers.unverifiedReturn).length;
      const losses=node('table',null,'growth-stage-loss'),head=node('thead'),headers=node('tr'),body=node('tbody');
      const caption=node('caption','Loss between stages');
      for(const label of ['Missing milestone','Players','Loss rate']){
        const cell=node('th',label);cell.scope='col';headers.append(cell);
      }
      head.append(headers);losses.append(caption,head,body);
      for(const [label,count,entrants,low,high,group,outcome] of [
        ['First-week activation',missing,joined,missing,missing+unknown,'no_record','all'],
        ['Week '+period+' return after activation',missingReturn.length,activated.length,missingReturn.length-unverified,missingReturn.length,'recorded','missing']
      ]){
        const row=node('tr'),title=node('th',label),number=node('td');
        title.scope='row';
        if(count){
          const link=drill(label,count,group,outcome);
          link.textContent=count.toLocaleString();
          link.setAttribute('aria-label','Inspect '+count.toLocaleString()+(count===1?' player':' players')+' without recorded '+label.toLowerCase());
          number.append(link);
        }else number.textContent='0';
        const percent=n=>(n/entrants).toLocaleString(undefined,{style:'percent',maximumFractionDigits:1});
        let rate='No recorded activations';
        if(entrants){
          if(low===0&&high===entrants&&low!==high)rate='Unresolved';
          else rate=(low===high?percent(low):percent(low)+'–'+percent(high))+' of '+entrants.toLocaleString();
        }
        row.append(title,number,node('td',rate));
        body.append(row);
      }
      reading.append(losses);
      if(unknown){
        const note=node('p');note.append(drill('Unresolved activation',unknown,'unknown','all'),' excluded from the first-week loss count.');
        reading.append(note);
      }
      if(unverified)reading.append(node('p','Full-week activity coverage is unverified for '+unverified.toLocaleString()+' of '+missingReturn.length.toLocaleString()+' activated players without a recorded return.','muted'));
      if(unknown||unverified){
        reading.append(node('p','Loss ranges include players whose records are incomplete.','muted'));
      }else if(!activated.length){
        reading.append(node('p','No joiner activated in the first week.','growth-loss-finding'));
      }else if(week.exact===true){
        const countDifference=missing-missingReturn.length;
        // Compare unrounded rates. The return rate uses the activated population.
        const rateDifference=missing*activated.length-missingReturn.length*joined;
        const stage=d=>d>0?'First-week activation':'Week '+period+' return';
        let finding;
        if(!missing&&!missingReturn.length)finding='Every joiner activated and returned.';
        else if(countDifference===0&&rateDifference===0)finding='Both stages lost the same number and share of players.';
        else if(Math.sign(countDifference)===Math.sign(rateDifference))finding=stage(countDifference)+' had the largest loss by count and rate.';
        else{
          const byCount=countDifference===0?'Both stages lost the same number of players.':stage(countDifference)+' lost more players.';
          const byRate=rateDifference===0?'Both loss rates were equal.':stage(rateDifference)+' had the higher loss rate.';
          finding=byCount+' '+byRate;
        }
        reading.append(node('p',finding,'growth-loss-finding'));
      }
      reading.append(node('p','Activation requires refining Alpha and initiating a raid in the first seven days. Week '+period+' covers days '+((period-1)*7)+'–'+(period*7-1)+' after joining.','muted'));
    }
    draw();
  };
})();
