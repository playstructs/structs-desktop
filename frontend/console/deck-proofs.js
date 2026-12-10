(function(){
  'use strict';
  const number=value=>Number.isFinite(value)?value.toLocaleString(undefined,{maximumFractionDigits:2}):'Unavailable';
  const duration=ms=>!Number.isFinite(ms)?'Unavailable':ms<1000?number(ms)+' ms':number(ms/1000)+' s';

  window.ConsoleDeckProofs=({host,card,services,node,button,current})=>{
    const performance=card.type==='solve',heading=node('h3',card.title||(performance?'Solve performance':'Proof queue'));
    const settings=node('a','Hashing engine settings');settings.href='#settings/engine';
    const controls=node('div',null,'actions'),status=node('p'),summary=node('section'),detail=node('section');
    const refresh=button('Refresh proofs',load);controls.append(refresh,settings);
    host.append(heading,controls,status,summary);status.setAttribute('role','status');
    let tasks=[],page=0,timer,disposed=false;
    host.consoleCleanup=()=>{disposed=true;clearTimeout(timer);};
    const scope=node('select'),search=node('input');
    if(!performance){
      const filters=node('div',null,'filters');scope.setAttribute('aria-label','Proof state');
      for(const [id,label] of [['active','Active proofs'],['waiting','Waiting'],['running','Running'],['all','All recorded tasks']]){
        const option=node('option',label);option.value=id;scope.append(option);
      }
      search.type='search';search.placeholder='Task ID or type';search.setAttribute('aria-label','Find proof');filters.append(search,scope);host.append(filters);
      scope.onchange=search.oninput=()=>{page=0;drawTasks();};
    }
    host.append(detail);
    function table(parent,headers,rows){
      const scroll=node('div',null,'table-scroll'),grid=node('table'),thead=node('thead'),head=node('tr'),body=node('tbody');
      for(const title of headers){const th=node('th',title);th.scope='col';head.append(th);}
      for(const values of rows){const row=node('tr');for(const value of values)row.append(node('td',value));body.append(row);}
      thead.append(head);grid.append(thead,body);scroll.append(grid);parent.append(scroll);
    }
    function drawTasks(){
      const q=search.value.trim().toLowerCase();
      const matches=tasks.filter(t=>{
        const waiting=t.status==='starting'||t.status==='waiting';
        const visible=scope.value==='all'||(scope.value==='active'?(waiting||t.status==='running'):scope.value==='waiting'?waiting:t.status==='running');
        return visible&&[t.task_id,t.task_type].join(' ').toLowerCase().includes(q);
      });
      matches.sort((a,b)=>Number(b.status==='running')-Number(a.status==='running')||
        String(a.task_id).localeCompare(String(b.task_id),undefined,{numeric:true}));
      const focused=detail.contains(document.activeElement)?document.activeElement.textContent:null;
      const pages=Math.max(1,Math.ceil(matches.length/25));page=Math.min(page,pages-1);
      detail.replaceChildren(node('p',matches.length+' matching proofs'));
      if(!matches.length){if(focused)search.focus();return;}
      table(detail,['Task','Type','State','Progress','Difficulty','Estimated time'],matches.slice(page*25,page*25+25).map(t=>[
        t.task_id,t.task_type||'Unknown',t.status,t.percent_complete??'Unavailable',number(t.current_difficulty),t.eta||'Unavailable']));
      if(pages>1){
        const pager=node('div',null,'pagination'),back=button('Previous',()=>{page--;drawTasks();}),next=button('Next',()=>{page++;drawTasks();});
        back.disabled=!page;next.disabled=page+1===pages;pager.append(back,node('span','Page '+(page+1)+' of '+pages),next);detail.append(pager);
      }
      if(focused)([...detail.querySelectorAll('button')].find(b=>b.textContent===focused&&!b.disabled)||search).focus({preventScroll:true});
    }
    function paint(data){
      const stats=Array.isArray(data.pow_stats)?data.pow_stats:null;
      if(performance){
        if(!stats)throw Error(data.pow_stats?.error||'Solve history unavailable.');
        detail.replaceChildren(node('p','Last 24 hours'));
        if(!stats.length){detail.append(node('p','No solves recorded.'));return;}
        table(detail,['Engine','Solves','Median time','90th percentile','Median difficulty','Estimated H/s'],
          [...stats].sort((a,b)=>b.solves-a.solves).map(s=>[String(s.engine||'Unknown').toUpperCase(),number(s.solves),
            duration(s.median_duration_ms),duration(s.p90_duration_ms),number(s.median_difficulty),number(s.est_hashrate_hps)]));
        return;
      }
      if(!Array.isArray(data.tasks)||!data.counts||!data.hash_config)throw Error('Proof queue unavailable.');
      const config=data.hash_config,readings=node('dl',null,'energy-readings');
      for(const [label,value] of [['Running',number(data.counts.running)],['Waiting',number(data.counts.waiting)],
        ['Solved · 24h',stats?number(stats.reduce((sum,row)=>sum+row.solves,0)):'Unavailable'],
        ['Hashing',config.enabled===true?'On':config.enabled===false?'Paused':'Unknown'],['Engine',String(config.effective_engine||'Unknown').toUpperCase()],
        ['Concurrent limit',number(config.max_concurrent)],[config.auto_tune?'Starting difficulty · auto-tuned':'Starting difficulty',number(config.difficulty_start)]]){
        const pair=node('div');pair.append(node('dt',label),node('dd',value));readings.append(pair);
      }
      summary.replaceChildren(readings);tasks=data.tasks;drawTasks();
    }
    async function load(){
      clearTimeout(timer);refresh.disabled=true;
      try{
        const data=await services.operations();if(disposed||!current())return;
        paint(data);status.textContent='Read at '+new Date().toLocaleTimeString();
      }catch(error){if(!disposed&&current())status.textContent='Proof readings unavailable. '+String(error.message||error);}
      finally{if(!disposed&&current()){refresh.disabled=false;timer=setTimeout(load,performance?30000:5000);}}
    }
    status.textContent='Reading proofs…';load();
  };
})();
