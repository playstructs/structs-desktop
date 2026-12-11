(function(){
  'use strict';
  const count=n=>Number.isSafeInteger(n)&&n>=0;
  const number=n=>count(n)?n.toLocaleString():'—';
  const rate=(part,total)=>count(part)&&count(total)&&total>0&&part<=total?part/total:null;
  const percent=n=>n.toLocaleString(undefined,{style:'percent',maximumFractionDigits:1});
  function seconds(n){
    if(!Number.isFinite(n)||n<0)return '—';
    if(n<1)return n===0?'0 s':'<1 s';
    const total=Math.round(n);
    if(total<60)return total+' s';
    if(total<3600)return Math.floor(total/60)+' min '+total%60+' s';
    return Math.floor(total/3600)+' h '+Math.floor(total%3600/60)+' min';
  }
  function stepName(key){
    return key.replace(/^tutorial\./,'').split('.').map(word=>word.replace(/_/g,' ')
      .replace(/\bcmd ship\b/gi,'command ship').replace(/^./,c=>c.toUpperCase()).replace(/\bftl\b/gi,'FTL')).join(' · ');
  }
  window.ConsoleGrowthTraining=({host,node,segment,idleHours,version,stepRecords,inspectPlayer})=>{
    const panel=node('details',null,'growth-training'),summary=node('summary','Combat Training · steps and runs');
    panel.append(summary);host.append(panel);
    const views=node('div',null,'training-views'),body=node('div');
    views.setAttribute('role','group');views.setAttribute('aria-label','Combat Training report');
    panel.append(views,body);
    let active='steps',term='',order='stops',page=0;
    const controls=new Map();
    function button(label,click){
      const control=node('button',label);control.type='button';control.onclick=click;return control;
    }
    for(const [id,name] of [['steps','Training steps'],['runs','First and repeat runs']]){
      const control=button(name,()=>{active=id;render();});
      controls.set(id,control);views.append(control);
    }
    function table(labels){
      const grid=node('table'),header=grid.createTHead().insertRow();
      for(const label of labels){const th=node('th',label);th.scope='col';header.append(th);}
      const rows=grid.createTBody();body.append(grid);return rows;
    }
    function cell(row,main,sub,heading=false){
      const td=node(heading?'th':'td',main);
      if(heading)td.scope='row';
      if(sub)td.append(node('small',sub));
      row.append(td);return td;
    }
    function steps(){
      if(!Array.isArray(segment.tutorial?.steps)){body.append(node('p','Training step readings unavailable.'));return;}
      const readings=segment.tutorial.steps.filter(s=>typeof s?.key==='string').map(s=>{
        const timing=segment.dwell?.[s.key];
        const measured=s.next&&count(timing?.n)&&timing.n>0&&Number.isFinite(timing.p50)&&timing.p50>=0;
        const stops=s.next&&count(s.dropped)&&count(s.reached)&&s.dropped<=s.reached?s.dropped:null;
        return {s,name:stepName(s.key),stops,rate:rate(stops,s.reached),median:measured?timing.p50:null,timing};
      });
      const scope=node('p',number(segment.sessions)+' sampled signup sessions · all join dates'+(version?' · '+version:''),'muted');
      const delay=count(idleHours)?' for at least '+(idleHours%24===0?idleHours/24+' days':idleHours+' hours'):' past the idle threshold';
      body.append(scope,node('p','A stop counts when a session reaches a step, stays idle'+delay+', and neither skips the step nor reaches the next one.'));
      const tools=node('div',null,'training-tools'),find=node('input'),sort=node('select');
      find.type='search';find.value=term;find.placeholder='Find training step';find.setAttribute('aria-label',find.placeholder);
      const label=node('label','Order by ');
      for(const [value,text] of [['stops','Most stops'],['rate','Highest stop rate'],['median','Longest median time'],['sequence','Training sequence']]){
        const option=node('option',text);option.value=value;sort.append(option);
      }
      sort.value=order;label.append(sort);tools.append(find,label);body.append(tools);
      const rows=table(['Step','Stopped','Time to next step']);
      const prev=button('Previous',()=>{page--;draw();}),next=button('Next',()=>{page++;draw();});
      const footer=node('div',null,'pagination'),range=node('span');
      range.setAttribute('role','status');footer.append(prev,range,next);body.append(footer);
      const players=window.ConsoleGrowthStepPlayers?.({node,records:stepRecords,segment,inspectPlayer});
      if(players)body.append(players.panel);
      function draw(){
        players?.close();
        const query=term.trim().toLowerCase();
        const matches=readings.filter(r=>r.name.toLowerCase().includes(query)||r.s.key.toLowerCase().includes(query));
        if(order!=='sequence')matches.sort((a,b)=>(b[order]??-1)-(a[order]??-1));
        const limit=8,start=page*limit;rows.replaceChildren();
        for(const {s,name,stops,rate:part,median,timing} of matches.slice(start,start+limit)){
          const tr=rows.insertRow();
          const heading=cell(tr,name,number(s.reached)+' reached · '+number(s.skipped)+' skipped',true);
          players?.addTo(heading,s.key,name);
          const stopped=cell(tr,number(stops),part===null?'':percent(part)+' of reached');
          if(part!==null){
            const bar=node('meter');bar.min=0;bar.max=1;bar.value=part;
            bar.setAttribute('aria-label','Share of sessions stopped');bar.setAttribute('aria-valuetext',percent(part));
            stopped.append(bar);
          }
          const samples=median!==null?number(timing.n)+' timed':'';
          const tail=median!==null&&Number.isFinite(timing.p90)&&timing.p90>=median?'P90 '+seconds(timing.p90)+' · ':'';
          cell(tr,median===null?'—':seconds(median)+' median',tail+samples);
        }
        rows.closest('table').hidden=!matches.length;
        prev.hidden=next.hidden=matches.length<=limit;prev.disabled=page===0;next.disabled=start+limit>=matches.length;
        range.textContent=matches.length?(start+1)+'–'+Math.min(start+limit,matches.length)+' of '+matches.length+' steps':
          readings.length?'No matching training steps.':'No steps recorded.';
      }
      find.oninput=()=>{term=find.value;page=0;draw();};sort.onchange=()=>{order=sort.value;page=0;draw();};
      draw();
    }
    function runs(){
      const groups=segment.run_comparison;
      if(!Array.isArray(groups)||!groups.length){
        body.append(node('p',Array.isArray(groups)?'No training runs recorded for this segment.':'Training run readings unavailable.'));return;
      }
      body.append(node('p','All recorded runs for this segment, including replays. Finish times use completed runs with timestamps.','muted'));
      const rows=table(['Attempt','Finished','Time to finish']);
      const names={'1':'First run','2':'Second run','3+':'Third and later',unknown:'Run number unknown'};
      for(const r of groups){
        const row=rows.insertRow(),part=rate(r.completed,r.runs),timed=count(r.time?.n)&&r.time.n>0&&r.time.n<=r.completed;
        cell(row,names[r.run]||'Run number unknown',number(r.runs)+' runs',true);
        cell(row,number(r.completed)+(part===null?'':' · '+percent(part)),number(r.left)+' left · '+number(r.playing)+' playing');
        cell(row,timed?seconds(r.time.p50)+' median':'—',timed?'P90 '+seconds(r.time.p90)+' · '+number(r.time.n)+' timed':'');
      }
    }
    function render(){
      for(const [id,control] of controls)control.setAttribute('aria-pressed',String(id===active));
      body.replaceChildren();if(active==='steps')steps();else runs();
    }
    panel.ontoggle=()=>{if(panel.open&&!body.childNodes.length)render();};
  };
})();
