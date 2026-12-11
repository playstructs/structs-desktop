(function(){
  'use strict';
  const number=value=>Number.isFinite(value)?value.toLocaleString(undefined,{maximumFractionDigits:2}):'Unavailable';
  const duration=ms=>!Number.isFinite(ms)?'Unavailable':ms<1000?number(ms)+' ms':number(ms/1000)+' s';

  window.ConsoleDeckProofs=({host,card,services,node,button,current,inspect,facts})=>{
    const performance=card.type==='solve',queueOnly=card.type==='tasks',heading=node('h3',card.title||(performance?'Solve performance':'Proof queue'));
    const settings=node('a','Hashing engine settings');settings.href='#settings/engine';
    const controls=node('div',null,'actions'),status=node('p'),summary=node('section'),detail=node('section');
    const refresh=button('Refresh proofs',load),readAt=node('time',null,'muted');controls.append(refresh,settings,readAt);
    host.append(heading,controls,status,summary);status.setAttribute('role','status');
    let tasks=[],page=0,timer,disposed=false;
    host.consoleCleanup=()=>{disposed=true;clearTimeout(timer);};
    const type=node('select'),scope=node('select'),search=node('input');
    if(!performance){
      const filters=node('div',null,'filters');scope.setAttribute('aria-label','Proof state');
      for(const [id,label] of [['active','Active proofs'],['waiting','Waiting'],['running','Running'],['completed','Completed'],['all','All registered tasks']]){
        const option=node('option',label);option.value=id;scope.append(option);
      }
      type.setAttribute('aria-label','Proof type');
      for(const value of ['','MINE','REFINE','BUILD','RAID']){
        const opt=node('option',value?value[0]+value.slice(1).toLowerCase():'All types');opt.value=value;type.append(opt);
      }
      type.value=card.params?.type||'';scope.value=card.params?.status||'active';
      search.type='search';search.placeholder='Find task or target';search.setAttribute('aria-label','Find proof');filters.append(search,type,scope);host.append(filters);
      type.onchange=scope.onchange=search.oninput=()=>{page=0;drawTasks();};
    }
    host.append(detail);
    function table(parent,headers,rows){
      const scroll=node('div',null,'table-scroll'),grid=node('table'),thead=node('thead'),head=node('tr'),body=node('tbody');
      for(const title of headers){const th=node('th',title);th.scope='col';head.append(th);}
      for(const values of rows){
        const row=node('tr');
        for(const value of values){
          const cell=node('td');
          if(value?.nodeType)cell.append(value);else cell.textContent=value??'Unavailable';
          row.append(cell);
        }
        body.append(row);
      }
      thead.append(head);grid.append(thead,body);scroll.append(grid);parent.append(scroll);
    }
    function taskControl(t){
      if(!inspect||!t.task_id)return t.task_id;
      return button(t.task_id,()=>inspect('Proof details',(body,shown)=>{
        const active=()=>!disposed&&current()&&shown();
        const refs=node('div',null,'actions');
        for(const [label,id] of [['Object',t.task_id.split(':')[0]],['Target',t.target_id]]){
          if(!/^(?:[0-6]|9|10|11)-\d{1,9}$/.test(id||''))continue;
          const link=node('a',label+' '+id);link.href='#lab/lookup/object/'+id;
          link.onclick=()=>body.closest('dialog')?.close();refs.append(link);
        }
        const subject=t.task_id.split(':')[0];
        if(/^(?:[0-6]|9|10|11)-\d{1,9}$/.test(subject)){
          const attempts=node('a','Transaction attempts for '+subject);attempts.href='#lab/operations/subject/'+subject;
          attempts.onclick=()=>body.closest('dialog')?.close();refs.append(attempts);
        }
        body.append(node('h3',(t.task_type||'Proof')+' · '+t.task_id),refs);
        const pairs=[['State',t.status],['Since',t.state_since_ms>0?new Date(t.state_since_ms).toLocaleString():null],
          ['Started at block',t.block_start],['Iterations',number(t.iterations)],['Measured rate',t.hashrate],
          ['Current difficulty',t.current_difficulty],['Target difficulty',t.difficulty_target],['Estimated time',t.eta]];
        if(t.target_source)pairs.push(['Difficulty source',t.target_source],['Retunes',t.retunes]);
        facts(body,pairs);if(!t.run_id||t.result_exists||!['starting','waiting','running'].includes(t.status))return;
        const review=node('section'),status=node('p');status.setAttribute('role','status');
        const stop=button('Stop proof…',()=>{
          if(!active())return;
          stop.hidden=true;review.append(node('p','Stop local hashing for '+t.task_id+'? An enabled Order may schedule it again.'));
          const cancel=button('Keep hashing',()=>{review.replaceChildren();stop.hidden=false;stop.focus();});
          const confirm=button('Stop this proof',async()=>{
            if(!active()||confirm.disabled)return;
            confirm.disabled=cancel.disabled=true;
            try{await services.stopProof(t.task_id,t.run_id);if(active())status.textContent='This proof was stopped.';}
            catch(e){if(active())status.textContent=String(e.message||e);}
            finally{if(active()){review.replaceChildren();}if(!disposed&&current())load();}
          });
          review.append(cancel,confirm);cancel.focus();
        });
        body.append(stop,review,status);
      }),'text-button');
    }
    function progress(t){
      if(t.status==='completed')return 'Complete';
      const raw=t.percent_complete;
      if(typeof raw!=='string'||!/^\d+(?:\.\d+)?%$/.test(raw))return 'Unavailable';
      const percent=Number(raw.slice(0,-1));
      if(percent>100)return 'Unavailable';
      const cell=node('div',raw,'proof-progress'),bar=node('progress');
      bar.max=100;bar.value=percent;bar.setAttribute('aria-label','Estimated progress for '+t.task_id);
      cell.append(bar);return cell;
    }
    function drawTasks(){
      const q=search.value.trim().toLowerCase();
      const matches=tasks.filter(t=>{
        const waiting=t.status==='starting'||t.status==='waiting';
        const visible=scope.value==='all'||(scope.value==='active'?(waiting||t.status==='running'):scope.value==='waiting'?waiting:t.status===scope.value);
        return visible&&(!type.value||t.task_type===type.value)&&[t.task_id,t.task_type,t.target_id].join(' ').toLowerCase().includes(q);
      });
      matches.sort((a,b)=>Number(b.status==='running')-Number(a.status==='running')||
        parseFloat(b.percent_complete||0)-parseFloat(a.percent_complete||0)||String(a.task_id).localeCompare(String(b.task_id),undefined,{numeric:true}));
      const focused=detail.contains(document.activeElement)?document.activeElement:null;
      const pages=Math.max(1,Math.ceil(matches.length/25));page=Math.min(page,pages-1);
      detail.replaceChildren(node('p',matches.length+' matching proofs'));
      if(!matches.length){if(focused)search.focus();return;}
      table(detail,['Task','Type','State','Estimated progress','Difficulty','Estimated time'],matches.slice(page*25,page*25+25).map(t=>[
        taskControl(t),t.task_type||'Unknown',t.status,progress(t),number(t.current_difficulty),t.eta||'Unavailable']));
      if(pages>1){
        const pager=node('div',null,'pagination'),back=button('Previous',()=>{page--;drawTasks();}),next=button('Next',()=>{page++;drawTasks();});
        back.disabled=!page;next.disabled=page+1===pages;pager.append(back,node('span','Page '+(page+1)+' of '+pages),next);detail.append(pager);
      }
      if(focused)([...detail.querySelectorAll('button')].find(b=>b.textContent===focused.textContent&&!b.disabled)||search).focus({preventScroll:true});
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
      if(!Array.isArray(data.tasks)||!data.counts||(!queueOnly&&!data.hash_config))throw Error('Proof queue unavailable.');
      if(queueOnly){
        summary.replaceChildren(node('p',['running','waiting','completed'].map(key=>number(data.counts[key])+' '+key).join(' · ')));
        tasks=data.tasks;drawTasks();return;
      }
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
      if(disposed||!current()||refresh.disabled)return;
      clearTimeout(timer);refresh.disabled=true;
      try{
        const data=queueOnly?await services.proofTasks():await services.operations();if(disposed||!current())return;
        paint(data);status.textContent='';const now=new Date();readAt.dateTime=now.toISOString();readAt.textContent='Read at '+now.toLocaleTimeString();
      }catch(error){if(!disposed&&current())status.textContent='Proof readings unavailable. '+String(error.message||error);}
      finally{if(!disposed&&current()){refresh.disabled=false;schedule();}}
    }
    function schedule(){
      timer=setTimeout(()=>{if(disposed||!current())return;if(document.visibilityState==='hidden')schedule();else load();},performance?30000:5000);
    }
    status.textContent='Reading proofs…';load();
  };
})();
