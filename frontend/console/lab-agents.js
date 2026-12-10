(function(){
  'use strict';
  const labels={working:'Working',input_required:'Awaiting input',failed:'Failed',tool_error:'Tool error',completed:'Completed',cancelled:'Cancelled'};
  function stamp(value){
    const date=new Date(value);
    return value && Number.isFinite(date.getTime())?date.toLocaleString():'Time unavailable';
  }
  window.ConsoleLabAgents=({host,services,node,button,current})=>{
    host.replaceChildren();
    const header=node('header',null,'workspace-header'),title=node('div');
    title.append(node('h1','Lab'),node('p','Agent activity','muted'));
    const back=node('a','Order and transaction activity');back.href='#lab/operations';
    const refresh=button('Refresh',()=>load(view)),actions=node('div',null,'actions');
    actions.append(back,refresh);header.append(title,actions);
    const nav=node('div',null,'actions agent-views'),tasks=node('section'),events=node('section');
    nav.setAttribute('role','group');nav.setAttribute('aria-label','Agent activity views');
    const panes={tasks,events},choices={},reads={tasks:0,events:0},loaded={tasks:false,events:false};
    let view='tasks',snapshot=null,activityList=null,timer;
    const hasWork=()=>snapshot?.tasks.some(t=>t.status==='working'||t.status==='input_required');
    function schedule(){
      clearTimeout(timer);
      if(current()&&view==='tasks'&&!document.hidden&&hasWork())timer=setTimeout(()=>load('tasks'),15000);
    }
    function visibility(){
      clearTimeout(timer);
      if(!document.hidden&&current()&&view==='tasks'&&hasWork())load('tasks');
    }
    document.addEventListener('visibilitychange',visibility);
    host.consoleCleanup=()=>{
      clearTimeout(timer);document.removeEventListener('visibilitychange',visibility);
      ++reads.tasks;++reads.events;
    };
    for(const [key,label] of [['tasks','Agent tasks'],['events','Recorded actions']]){
      choices[key]=button(label,()=>show(key));nav.append(choices[key]);
    }
    const search=node('input'),filter=node('select'),controls=node('div',null,'execution-filters');
    search.type='search';search.placeholder='Task, tool or object ID';search.setAttribute('aria-label','Find agent tasks');
    filter.setAttribute('aria-label','Task status');
    for(const [value,label] of [['','All statuses'],...Object.entries(labels)]){
      const option=node('option',label);option.value=value;filter.append(option);
    }
    controls.append(search,filter);
    const count=node('p',null,'muted'),list=node('div',null,'agent-task-list');
    const taskStatus=node('p'),eventStatus=node('p'),feed=node('div');
    for(const s of [count,taskStatus,eventStatus])s.setAttribute('role','status');
    tasks.append(node('h2','Agent tasks'),controls,taskStatus,count,list);
    events.append(node('h2','Recorded agent actions'),node('p','Up to 100 feed entries attributed to agents.','muted'),eventStatus,feed);
    host.append(header,nav,tasks,events);
    function draw(){
      if(!snapshot)return;
      const opened=new Set([...list.querySelectorAll('details[open]')].map(el=>el.dataset.task));
      const focused=document.activeElement?.closest('details')?.dataset.task;
      const focusHref=document.activeElement?.getAttribute('href');
      const q=search.value.trim().toLowerCase();
      const rows=snapshot.tasks.filter(t=>{
        const state=t.tool_error?'tool_error':t.status;
        return (!filter.value||filter.value===state)&&(!q||[t.id,t.summary,t.tool,t.reason,t.progress,...(t.objects||[])].join(' ').toLowerCase().includes(q));
      });
      list.replaceChildren();
      count.textContent=rows.length+' of '+snapshot.tasks.length+' loaded tasks'+(snapshot.total>snapshot.tasks.length?' · '+snapshot.total+' recorded':'');
      if(!rows.length){
        list.append(node('p',snapshot.tasks.length?'No tasks match these filters.':'No agent tasks recorded. Short actions may appear under Recorded actions.'));
        return;
      }
      for(const task of rows){
        const state=task.tool_error?'tool_error':task.status;
        const row=node('details'),line=node('summary'),name=node('strong',task.summary||task.tool),status=node('span',labels[state]||'Unknown status');
        row.dataset.task=task.id;row.open=opened.has(task.id);
        if(['failed','tool_error'].includes(state))status.className='operation-exception';
        const when=node('time',stamp(task.updated_at));
        line.append(name,status,when);row.append(line);
        const message=task.reason||(['working','input_required','failed'].includes(state)?task.progress:null);
        if(message)line.append(node('span',message,'agent-progress'));
        const facts=node('dl',null,'object-facts');
        for(const [label,value] of [['Tool',task.tool],['Task ID',task.id],['Started',stamp(task.created_at)]]){
          facts.append(node('dt',label),node('dd',value));
        }
        row.append(facts);
        const refs=node('div',null,'actions');
        for(const id of task.objects||[]){
          if(!/^(?:0|1|2|3|4|5|6|9|10|11)-\d{1,9}$/.test(id))continue;
          const ref=node('a','Inspect '+id);ref.href='#lab/lookup/object/'+id;refs.append(ref);
        }
        if(refs.childElementCount)row.append(refs);
        list.append(row);
        if(task.id===focused){
          const target=[...refs.children].find(link=>link.getAttribute('href')===focusHref)||line;
          target.focus({preventScroll:true});
        }
      }
    }
    search.oninput=filter.onchange=draw;
    function show(key){
      clearTimeout(timer);view=key;
      for(const [id,pane] of Object.entries(panes)){
        pane.hidden=id!==key;choices[id].setAttribute('aria-pressed',String(id===key));
      }
      if(!loaded[key])load(key);
      else schedule();
    }
    async function load(key){
      const turn=++reads[key],status=key==='tasks'?taskStatus:eventStatus;
      const active=()=>current()&&reads[key]===turn;
      if(key==='tasks')clearTimeout(timer);
      if(!loaded[key])status.textContent=key==='tasks'?'Reading tasks…':'Reading agent actions…';
      try{
        if(key==='tasks'){
          const data=await services.agentTasks();
          if(!active())return;
          if(!Array.isArray(data?.tasks)||!Number.isSafeInteger(data.total)||data.total<data.tasks.length)throw Error('Task archive unavailable.');
          snapshot=data;draw();
        }else{
          const data=await services.agentActivity();
          if(!active())return;
          if(data?.error||!Array.isArray(data?.lines))throw Error(data?.error||'Activity unavailable.');
          if(activityList)activityList.update(data.lines);
          else activityList=window.ConsoleExecutionList({node,body:feed,lines:data.lines,actor:'AGENT'});
        }
        loaded[key]=true;status.textContent='';
      }catch(error){
        if(active())status.textContent=(loaded[key]?'Refresh failed. Showing the last reading. ':'')+String(error.message||error);
      }finally{
        if(key==='tasks'&&active())schedule();
      }
    }
    show(view);
  };
})();
