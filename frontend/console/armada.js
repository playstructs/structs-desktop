/* New Armada screen. Its DOM and interaction state belong to this renderer. */
(function () {
  'use strict';
  const services=window.ConsoleServices, host=document.querySelector('#workspace');
  const state={rows:[],profiles:[],selected:new Set(),query:'',cohorts:[],role:'',assignmentSource:'',status:'',powerFilter:'',ranges:{},onlySelected:false,page:0,size:20,sort:'id',target:'',generation:0};
  const dialog=document.querySelector('#inspector'), detail=document.querySelector('#inspector-body');
  let accountControl;
  let detailGeneration=0, returnFocus=null, pendingRosterView=null;
  function node(tag, text, cls) { const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n; }
  function button(text, action, cls) { const n=node('button',text,cls);n.type='button';n.onclick=action;return n; }
  function label(text,input) { const n=node('label',text);n.append(input);return n; }
  function select(options,value,change) {const n=node('select');options.forEach(([id,name])=>{const o=node('option',name);o.value=id;n.append(o);});n.value=value;n.onchange=()=>change(n.value);return n;}
  function behaviour(r) {return r.profile || r.behaviour || r.role || '';}
  const sourceNames={default:'Role default',assigned:'Explicit assignment',unknown:'Source unknown'};
  function sourceOf(row){
    if(row.assignedProfile===null)return 'default';
    return typeof row.assignedProfile==='string'&&row.assignedProfile.length?'assigned':'unknown';
  }
  function hasRosterFilters(){
    return Boolean(state.query.trim()||state.role||state.assignmentSource||state.cohorts.length||state.status||
      state.powerFilter||Object.keys(state.ranges).length||state.onlySelected);
  }
  function name(id) {const p=state.profiles.find(p=>p.id===id);return p ? (p.builtin ? String(p.label || p.id).split(' — ')[0] : p.label || p.id) : id || 'Not recorded';}
  function status(row) {
    if (row.err) return 'Unavailable';
    if (row.offline === true || row.online === false) return 'Offline';
    if (row.doing) return row.doing;
    if (row.mine_eta_s != null && row.refine_eta_s != null) return 'Mining and refining';
    if (row.mine_eta_s != null) return 'Mining';
    if (row.refine_eta_s != null) return 'Refining';
    return row.planet_id ? 'Idle' : 'Unexplored';
  }
  const rosterOrder=new Intl.Collator(undefined,{numeric:true});
  const attentionFilter = ':attention';
  function needsAttention(observed) {
    return ['blocked', 'failed', 'offline', 'unavailable'].includes(observed.toLowerCase());
  }
  function rowNeedsAttention(row,observed){
    return needsAttention(observed)||Boolean(state.station&&shortfall(row.player_id)>0);
  }
  function shortfall(id){
    const reading=state.stationMembers?.get(id);
    if(!Number.isFinite(reading?.share_mw) || !Number.isFinite(reading.headroom_mw))return null;
    return Math.max(0,-reading.headroom_mw);
  }
  function rosterQuery(value) {
    const q=value.toLowerCase().trim();
    const tokens=q.split(/[\s,]+/).filter(Boolean);
    const ids=tokens.length&&tokens.every(token=>/^(1|2|9)-\d{1,9}$/.test(token))?new Set(tokens):null;
    const missing=new Set(ids);
    function search(row){
      if(!q)return true;
      if(ids){
        let found=false;
        for(const id of [row.player_id,row.planet_id,row.fleet_id]){
          if(ids.has(id)){missing.delete(id);found=true;}
        }
        return found;
      }
      return [row.name,row.player_id,name(behaviour(row)),row.planet_id,row.fleet_id,status(row)].join(' ').toLowerCase().includes(q);
    }
    return {search,missing};
  }
  function pasteRosterIds(event){
    const pasted=event.clipboardData?.getData('text/plain');
    if(!pasted||!/[\r\n]/.test(pasted))return;
    const input=event.currentTarget;
    event.preventDefault();input.setRangeText(pasted.replace(/[\r\n]+/g,' '),input.selectionStart,input.selectionEnd,'end');
    input.dispatchEvent(new Event('input',{bubbles:true}));
  }
  function matches(cohorts=state.cohorts) {
    const included=new Set(cohorts);
    const {search,missing}=rosterQuery(state.query);
    function matchesPower(id){
      if(!state.station||!state.powerFilter)return true;
      const amount=shortfall(id);
      return state.powerFilter==='confirmed'?amount>0:amount===null;
    }
    const ranges=Object.entries(state.ranges);
    function matchesRanges(row){
      return ranges.every(([metric,{min,max}])=>{
        const reading=window.ConsoleRosterMetrics.value(row,metric);
        return reading!==null&&(min==null||reading>=min)&&(max==null||reading<=max);
      });
    }
    const stateCounts=new Map();
    const record=key=>stateCounts.set(key,(stateCounts.get(key)||0)+1);
    const rows=state.rows.filter(r=>{
      if(!search(r)||!matchesRanges(r)||(state.assignmentSource&&sourceOf(r)!==state.assignmentSource)||
         (state.role&&r.role!==state.role)||!matchesPower(r.player_id)||(included.size&&!included.has(behaviour(r)))||
         (state.onlySelected&&!state.selected.has(r.player_id)))return false;
      const observed=status(r),attention=rowNeedsAttention(r,observed),both=observed==='Mining and refining';
      record('');record(observed);
      if(attention)record(attentionFilter);
      if(both){record('Mining');record('Refining');}
      return !state.status||state.status===observed||(state.status===attentionFilter&&attention)||
        (both&&['Mining','Refining'].includes(state.status));
    }).sort((a,b)=>{
      if(Object.hasOwn(window.ConsoleRosterMetrics?.sorts||{},state.sort)){
        const difference=window.ConsoleRosterMetrics.compare(a,b,state.sort);
        if(difference)return difference;
      }
      if(state.sort==='shortfall'){
        const difference=(shortfall(b.player_id)??-1)-(shortfall(a.player_id)??-1);
        if(difference)return difference;
      }
      const value=r=>state.sort==='name'?(r.name||r.player_id):state.sort==='behaviour'?name(behaviour(r)):state.sort==='state'?status(r):r.player_id;return rosterOrder.compare(value(a),value(b))||rosterOrder.compare(a.player_id,b.player_id);});
    return {rows,missing,stateCounts};
  }
  function cohortPicker(onApply){
    const counts=new Map();
    for(const row of state.rows){const id=behaviour(row);counts.set(id,(counts.get(id)||0)+1);}
    const ids=[...new Set([...state.profiles.map(p=>p.id),...counts.keys(),...state.cohorts])];
    const control=node('select'),all=node('option','All'),multiple=node('option'),choose=node('option','Choose several cohorts…');
    all.value='';control.append(all);
    const options=new Map();
    for(const id of ids){
      const option=node('option',name(id)+' · '+(counts.get(id)||0).toLocaleString());
      option.value=id;options.set(id,option);control.append(option);
    }
    control.append(multiple,choose);
    function sync(){
      const active=state.cohorts;
      multiple.hidden=active.length<2;
      multiple.textContent=active.length===2?active.map(name).join(' + '):active.length+' cohorts';
      const selected=active.length>1?multiple:active.length?options.get(active[0]):all;
      selected.selected=true;
    }
    function apply(ids){state.cohorts=ids;state.page=0;sync();onApply();}
    control.onchange=()=>{
      const selected=control.selectedOptions[0];
      if(selected===choose||selected===multiple){sync();openPicker();return;}
      apply(selected===all?[]:[selected.value]);
    };
    function openPicker(){
      const draft=new Set(state.cohorts),available=new Map();
      for(const row of matches([]).rows){
        const id=behaviour(row),group=available.get(id)||{members:0,attention:0};
        group.members++;if(rowNeedsAttention(row,status(row)))group.attention++;available.set(id,group);
      }
      inspect('Choose Behaviour cohorts',(body,current)=>{
        const panel=node('section',null,'cohort-picker'),list=node('fieldset'),legend=node('legend','Cohorts'),search=node('input');
        search.type='search';search.placeholder='Find a cohort';search.setAttribute('aria-label','Find a cohort');
        list.append(legend);
        const entries=[];
        const submit=button('',()=>{
          if(!current()||!control.isConnected||!draft.size)return;
          apply([...draft]);dialog.close();control.focus();
        },'primary');
        function update(){
          const matching=[...draft].reduce((sum,id)=>sum+(available.get(id)?.members||0),0);
          submit.disabled=!draft.size;
          submit.textContent=draft.size?'Show '+matching.toLocaleString()+' matching':'Choose a cohort';
        }
        for(const id of ids){
          const group=available.get(id),input=node('input'),row=node('label'),identity=node('span',name(id));
          input.type='checkbox';input.checked=draft.has(id);input.value=id;
          if(group?.attention)identity.append(node('small',group.attention.toLocaleString()+(group.attention===1?' needs attention':' need attention')));
          row.append(input,identity,node('b',(group?.members||0).toLocaleString()));
          input.onchange=()=>{if(input.checked)draft.add(id);else draft.delete(id);update();};
          list.append(row);entries.push({row,text:(name(id)+' '+id).toLowerCase()});
        }
        const empty=node('p','No matching cohorts.');empty.hidden=Boolean(ids.length);
        search.oninput=()=>{
          const query=search.value.trim().toLowerCase();
          for(const entry of entries)entry.row.hidden=!entry.text.includes(query);
          empty.hidden=entries.some(entry=>!entry.row.hidden);
        };
        const actions=node('div',null,'actions');
        actions.append(submit,button('Show all cohorts',()=>{
          if(current()&&control.isConnected){apply([]);dialog.close();control.focus();}
        }),button('Cancel',()=>dialog.close()));
        panel.append(node('p','Counts include the other roster filters.','muted'));
        if(ids.length>8)panel.append(search);
        panel.append(list,empty,actions);body.append(panel);update();
      });
    }
    sync();return {control,sync};
  }
  function inspect(title, render) {
    if(!dialog.open)returnFocus=document.activeElement;const generation=++detailGeneration;
    detail.consoleCleanup?.();detail.consoleCleanup=null;document.querySelector('#inspector-title').textContent=title;detail.replaceChildren();const opening=!dialog.open;dialog.showModal();if(opening)window.ConsoleMotion?.panel(dialog);
    render(detail,()=>generation===detailGeneration && dialog.open);
  }
  document.querySelector('#close-inspector').onclick=()=>dialog.close();
  dialog.addEventListener('close',()=>{
    // A route can reopen the shared dialog before the previous close event is delivered.
    if(dialog.open)return;
    window.ConsoleMotion?.cancel();detail.consoleCleanup?.();detail.consoleCleanup=null;++detailGeneration;if(returnFocus && returnFocus.isConnected)returnFocus.focus();});
  function inspectOutsideSelection(rows,onRemove){
    inspect('Selected outside roster filters',(body,current)=>{
      const findPlayer=node('input'),list=node('ul',null,'outside-replicants'),range=node('p'),pager=node('div',null,'pagination');
      findPlayer.type='search';findPlayer.setAttribute('aria-label','Find outside selection');findPlayer.placeholder='Find Replicants';findPlayer.title='Find by name or Behaviour, or paste player, planet or fleet IDs.';
      findPlayer.onpaste=pasteRosterIds;
      range.setAttribute('role','status');
      const pending=new Set();
      let start=0,matches=[];
      const bulk=node('input');bulk.type='checkbox';
      const bulkLabel=label('',bulk);
      const bulkText=document.createTextNode('');bulkLabel.append(bulkText);
      bulk.onchange=()=>{
        for(const row of matches){if(bulk.checked)pending.add(row.player_id);else pending.delete(row.player_id);}
        draw();
      };
      const previous=button('Previous',()=>{start-=20;draw();(previous.disabled?next:previous).focus();});
      const next=button('Next',()=>{start+=20;draw();(next.disabled?previous:next).focus();});
      const apply=button('Deselect',()=>{
        if(current())onRemove(pending);
      },'primary');
      function updateCount(){
        apply.textContent='Deselect '+pending.size.toLocaleString()+' Replicant'+(pending.size===1?'':'s');
        apply.disabled=!pending.size;
        const marked=matches.filter(row=>pending.has(row.player_id)).length;
        bulk.checked=marked>0&&marked===matches.length;
        bulk.indeterminate=marked>0&&marked<matches.length;
      }
      function draw(){
        const query=findPlayer.value.trim().toLowerCase();
        matches=rows.filter(rosterQuery(query).search);
        bulkLabel.hidden=!query||matches.length<2;
        bulkText.textContent=' Mark all '+matches.length.toLocaleString()+' matches for removal';
        list.replaceChildren();list.scrollTop=0;
        for(const row of matches.slice(start,start+20)){
          const item=node('li'),choice=node('input'),identity=node('span'),info=node('small');
          choice.type='checkbox';choice.checked=pending.has(row.player_id);
          choice.onchange=()=>{if(choice.checked)pending.add(row.player_id);else pending.delete(row.player_id);updateCount();};
          identity.append(node('strong',row.name||row.player_id));
          info.textContent=[row.name?row.player_id:null,name(behaviour(row)),status(row)].filter(Boolean).join(' · ');
          identity.append(info);
          const entry=node('label');entry.append(choice);
          if(window.ConsolePortrait&&row.pfp_attrs)entry.append(window.ConsolePortrait(node,row.pfp_attrs));
          entry.append(identity);item.append(entry);list.append(item);
        }
        range.textContent=matches.length?(start+1)+'–'+Math.min(start+20,matches.length)+' of '+matches.length.toLocaleString()+' matching':'No matching Replicants.';
        previous.disabled=start===0;next.disabled=start+20>=matches.length;pager.hidden=matches.length<=20;
        updateCount();
      }
      findPlayer.oninput=()=>{start=0;draw();};
      pager.append(previous,next);
      const controls=node('div',null,'actions');controls.append(findPlayer,apply);
      body.append(node('p','Choose Replicants to remove from the batch selection.'),controls,bulkLabel,range,list,pager);
      draw();findPlayer.focus();
    });
  }
  function facts(parent,entries) {const dl=node('dl',null,'facts');entries.forEach(([key,value])=>{dl.append(node('dt',key),node('dd',value==null?'Not recorded':String(value)));});parent.append(dl);}
  function activity(r) {window.ConsoleTrace({services,inspect,node,button,facts,player:r});}
  function orders(initialOrder=null) {window.ConsoleOrders({services,inspect,node,button,facts,operator:state.identity,initialOrder:typeof initialOrder==='string'?initialOrder:null});}
  function behaviourContext(profileId,operator=state.identity) {
    const showCohort=(id=profileId)=>{
      if(dialog.open)dialog.close();
      if(location.hash!=='#armada')history.pushState(null,'','#armada');
      host.replaceChildren(node('h1','Armada'),node('p','Reading cohort…'));
      return load({profileId:id,operator});
    };
    return {services,inspect,node,button,facts,profileId,operator,showCohort};
  }
  function inspectBehaviour(profileId,operator=state.identity) {
    window.ConsoleBehaviourInspection(behaviourContext(profileId,operator));
  }
  function capacity() {window.ConsoleReplication({services,inspect,node,button,facts,operator:state.identity,queueFirst:location.hash==='#armada/replication/queue'});}
  function sweep(players=null,scope={}){
    window.ConsoleSweep({services,inspect,node,button,facts,operator:state.identity,players,...scope});
  }
  function batchReport(){
    inspect('Assignment history',(body,current)=>{
      let latest=state.lastReport;
      if(!latest){body.append(node('p','No assignment report available.'));return;}
      const reports=[latest,...(services.assignmentHistory?.(state.identity)||[]).filter(r=>r.id!==latest.id)];
      const panel=node('section');
      function show(report){
        panel.replaceChildren();
        if(report===latest&&!report.finished&&report.windowLocked&&navigator.locks?.request){
          const status=node('p','This batch has no completion record.');status.setAttribute('role','status');
          const check=button('Check batch status',async()=>{
            if(check.disabled)return;
            check.disabled=true;
            try{
              const saved=await services.recoverAssignment(state.identity,report.id);
              if(!current()||!panel.contains(check))return;
              reports[0]=latest=state.lastReport=saved;show(saved);
            }catch(error){if(current())status.textContent=String(error.message||error);}
            finally{check.disabled=false;}
          });
          panel.append(status,check);
        }
        window.ConsoleAssignmentReport({host:panel,node,button,services,current,behaviourName:name,reviewRemaining:report===latest?reviewRemaining:null})(report);
      }
      if(reports.length>1){
        const picker=select(reports.map((r,i)=>[String(i),(i===0?'Latest · ':'')+new Date(r.at).toLocaleString()+' · '+name(r.target)+' · '+r.rows.length+' Replicants']),'0',value=>show(reports[Number(value)]));
        body.append(label('Assignment batch',picker));
      }
      body.append(panel);show(latest);
    });
  }
  function review() {
    if(state.assigning)return;
    const ids=[...state.selected],target=state.target;if(!ids.length || !state.profiles.some(p=>p.id===target))return;
    const byId=new Map(state.rows.map(r=>[r.player_id,r]));const plan={operator:state.identity,target,rows:ids.map(id=>{const r=byId.get(id);return {id,name:r?.name || id,pfp_attrs:r?.pfp_attrs,before:behaviour(r || {}),...(r&&Object.hasOwn(r,'assignedProfile')?{beforeExplicit:r.assignedProfile}:{})};})};
    const visibleIds=new Set(matches().rows.map(row=>row.player_id));
    reviewPlan(plan,new Set(ids.filter(id=>!visibleIds.has(id))));
  }
  function reviewRemaining(report,ids){
    if(state.assigning || !report.finished || report.operator!==state.identity)return;
    const selected=new Set(ids);
    const remaining=report.rows.filter(r=>r.state==='Not attempted');
    const rows=remaining.filter(row=>selected.has(row.id));
    if(rows.length&&rows.length===selected.size)reviewPlan({
      previousReport:report.id,operator:report.operator,target:report.target,rows,omitted:remaining.length-rows.length
    });
  }
  function reviewPlan(plan,outsideIds=new Set(),original=plan,focusScope=false){
    const ids=plan.rows.map(r=>r.id),target=plan.target;
    inspect('Assign '+name(target),async(body,current)=>{
      const scope=node('dl',null,'assignment-scope');
      for(const [term,value] of [['Selected Replicants',ids.length],['Acting account',plan.operator],['Replication weights','Unchanged']]){
        const field=node('div');field.append(node('dt',term),node('dd',value));scope.append(field);
      }
      if(plan!==original){
        const source=node('div');
        source.append(node('dt','Original review'),node('dd',original.rows.length.toLocaleString()+' Replicants'));
        scope.append(source);
      }
      body.append(scope);
      if(focusScope){
        const title=document.querySelector('#inspector-title');title.tabIndex=-1;title.focus();
        dialog.scrollTop=0;
      }
      if(plan.omitted){
        const omitted=node('div');
        omitted.append(node('dt','Left for later review'),node('dd',plan.omitted.toLocaleString()+(plan.omitted===1?' unattempted assignment':' unattempted assignments')));
        scope.append(omitted);
      }
      const layout=node('div',null,'assignment-layout'),changes=node('section'),effects=node('section');layout.append(changes,effects);body.append(layout);
      changes.append(node('h3','Assignments'));
      const outcome=row=>!row.before?'unknown':row.before===target?'same':'change';
      const counts={same:0,change:0,unknown:0};
      for(const row of plan.rows)counts[outcome(row)]++;
      const outcomes=[
        ['change',counts.change.toLocaleString()+' changing Behaviour'],
        ['same',counts.same.toLocaleString()+' already on '+name(target)],
        ['unknown',counts.unknown.toLocaleString()+' with current Behaviour unknown']
      ].filter(([key])=>counts[key]);
      const comparison=plan.previousReport?'At original review':'At review';
      const impact=select([['','All selected'],...outcomes],'',refreshTargets);
      if(outcomes.length>1)changes.append(label(comparison+' · Behaviour impact',impact));
      changes.append(node('p',comparison+' · '+outcomes.map(([,text])=>text).join(' · ')));
      const defaults=plan.rows.filter(row=>row.beforeExplicit===null).length;
      if(defaults)changes.append(node('p',defaults.toLocaleString()+(defaults===1?' Replicant uses its role default.':' Replicants use their role default.')+' Assigning '+name(target)+' overrides that default.'));
      const rules=window.ConsoleAssignmentRules(plan.rows,target,state.profiles);
      plan.ruleSnapshot=rules.snapshot;
      const rulePanel=node('section',null,'assignment-rules'),ruleControls=[];
      let selectedRule=null;
      rulePanel.append(node('h3','Activity rule changes'));
      for(const group of rules.groups){
        const control=button(group.label+' · '+group.count,()=>{
          selectedRule=selectedRule===group?null:group;
          for(const [rule,btn] of ruleControls)btn.setAttribute('aria-pressed',String(rule===selectedRule));
          targetPage=0;scroller.scrollTop=0;drawTargets();
        });
        control.setAttribute('aria-pressed','false');
        control.title='Filter selected players by this rule change';
        ruleControls.push([group,control]);rulePanel.append(control);
      }
      if(!rules.groups.length)rulePanel.append(node('p','Selected players keep their activity rules.'));
      else rulePanel.append(node('p','Select a change to see the players it affects.','muted'));
      changes.append(rulePanel);
      const outsideCount=ids.filter(id=>outsideIds.has(id)).length;
      const insideCount=ids.length-outsideCount;
      const rosterScope=select([
        ['', 'Entire selection'],
        ['inside', insideCount.toLocaleString()+' within roster filters'],
        ['outside', outsideCount.toLocaleString()+' outside roster filters']
      ],'',refreshTargets);
      if(outsideCount&&insideCount)changes.append(label('Roster scope',rosterScope));
      else if(outsideCount)changes.append(node('p','All selected Replicants are outside the roster filters.'));
      const onlyDefaults=node('input');onlyDefaults.type='checkbox';
      if(defaults&&defaults<ids.length)changes.append(label('Show role defaults only',onlyDefaults));
      const find=node('input');find.type='search';find.placeholder='Name or player IDs';find.title='Paste player IDs separated by spaces, commas or lines.';find.onpaste=pasteRosterIds;find.setAttribute('aria-label','Find selected player');changes.append(find);
      const scroller=node('div',null,'assignment-targets'),table=node('table'),head=node('thead'),row=node('tr');
      scroller.tabIndex=0;scroller.setAttribute('role','region');scroller.setAttribute('aria-label','Selected Replicants and proposed Behaviours');
      ['Replicant',plan.previousReport?'At original review':'Current','Proposed'].forEach(text=>{const th=node('th',text);th.scope='col';row.append(th);});head.append(row);const tbody=node('tbody');table.append(head,tbody);scroller.append(table);changes.append(scroller);
      let targetPage=0,matchingRows=plan.rows;const targetRange=node('p'),targetPager=node('div',null,'pagination');targetRange.setAttribute('role','status');changes.append(targetRange,targetPager);
      function drawTargets(){
        const query=find.value.toLowerCase().trim();
        const terms=query.split(/[\s,]+/).filter(Boolean);
        const playerIds=terms.length&&terms.every(id=>/^1-\d{1,9}$/.test(id))?new Set(terms):null;
        const rows=plan.rows.filter(row=>
          (!impact.value||impact.value===outcome(row))&&
          (!selectedRule||selectedRule.sources.has(row.before))&&
          (!rosterScope.value||outsideIds.has(row.id)===(rosterScope.value==='outside'))&&
          (!onlyDefaults.checked||row.beforeExplicit===null)&&
          (playerIds?playerIds.has(row.id):(row.name+' '+row.id).toLowerCase().includes(query))
        );
        matchingRows=rows;
        const pages=Math.max(1,Math.ceil(rows.length/50));
        targetPage=Math.min(targetPage,pages-1);
        const start=targetPage*50,end=Math.min(start+50,rows.length);
        tbody.replaceChildren();
        for(const entry of rows.slice(start,end)){
          const tr=node('tr'),who=node('td'),identity=node('div',null,'assignment-identity');
          if(window.ConsolePortrait)identity.append(window.ConsolePortrait(node,entry.pfp_attrs));
          const names=node('span',entry.name);
          if(entry.name!==entry.id)names.append(node('small',entry.id));
          identity.append(names);who.append(identity);
          const prior=node('td',name(entry.before));
          if(entry.beforeExplicit===null)prior.append(node('small','Role default'));
          tr.append(who,prior,node('td',name(target)));tbody.append(tr);
        }
        const range=rows.length?'Showing '+(start+1)+'–'+end+' of '+rows.length:'No matching players';
        targetRange.textContent=range+' · '+plan.rows.length+' total selected';
        prev.disabled=targetPage===0;next.disabled=targetPage===pages-1;
        pageLabel.textContent='Page '+(targetPage+1)+' of '+pages;
        const narrowed=rows.length<ids.length;
        apply.hidden=narrowed;
        apply.textContent='Assign '+ids.length+(ids.length===1?' Replicant':' Replicants');
        subset.hidden=!narrowed||!rows.length;
        subset.textContent='Review '+rows.length.toLocaleString()+' matching '+(rows.length===1?'Replicant':'Replicants');
        reset.hidden=!narrowed;
        retry.hidden=narrowed;
        effectsTitle.textContent=narrowed?'Estimated effects · all '+ids.length.toLocaleString():'Estimated effects';
      }
      function changeTargetPage(offset){
        targetPage+=offset;scroller.scrollTop=0;drawTargets();
        const control=offset>0?next:prev;
        if(control.disabled)(offset>0?prev:next).focus();
      }
      const prev=button('Previous players',()=>changeTargetPage(-1)),next=button('Next players',()=>changeTargetPage(1));
      const pageLabel=node('span');targetPager.append(prev,pageLabel,next);
      function refreshTargets(){targetPage=0;scroller.scrollTop=0;drawTargets();}
      find.oninput=onlyDefaults.onchange=refreshTargets;
      const effectsTitle=node('h3','Estimated effects');effects.append(effectsTitle);const note=node('p','Reading assignment effects…');note.setAttribute('role','status');effects.append(note);
      const estimates=node('div');effects.append(estimates);
      const actions=node('div',null,'actions assignment-actions'),apply=button('',submit,'primary'),retry=button('Refresh preview',preview);
      const subset=button('',()=>{
        if(!current()||state.assigning||!matchingRows.length||matchingRows.length===ids.length)return;
        const next={...plan,rows:matchingRows};
        if(plan.previousReport)next.omitted=(plan.omitted||0)+ids.length-matchingRows.length;
        reviewPlan(next,outsideIds,original,true);
      },'primary');
      const reset=button('Show all '+ids.length.toLocaleString(),()=>{
        selectedRule=null;
        for(const [,control] of ruleControls)control.setAttribute('aria-pressed','false');
        impact.value=rosterScope.value='';onlyDefaults.checked=false;find.value='';targetPage=0;
        scroller.scrollTop=0;drawTargets();find.focus();
      });
      apply.disabled=true;actions.append(apply,subset,reset,retry);
      if(plan!==original)actions.append(button('Review original '+original.rows.length.toLocaleString(),()=>{
        if(current()&&!state.assigning)reviewPlan(original,outsideIds,original,true);
      },'text-button'));
      body.append(actions);drawTargets();
      const result=node('section',null,'assignment-result');body.append(result);
      let previewSerial=0,attempted=false;
      async function preview() {
        const serial=++previewSerial;apply.disabled=true;retry.disabled=true;estimates.replaceChildren();note.textContent='Reading assignment effects…';
        try {const value=await services.preview(ids,target);if(!current() || serial!==previewSerial)return;
          if(!value || !Array.isArray(value.effect) || value.players!==ids.length || value.to?.id!==target)throw new Error('The preview does not cover every selected player and the requested Behaviour.');
          note.textContent=value.window_h!=null?'Based on '+value.window_h+' hours of recorded activity.':'Observed effects';
          facts(estimates,value.effect.filter(e=>e && e.label).map(e=>[e.label,e.value]));
          if(Array.isArray(value.gaps) && value.gaps.length){const gaps=node('details');gaps.append(node('summary','Not included in this estimate'));const list=node('ul');
            const labels=[['Expected ore','Expected ore'],['Expected losses','Expected losses'],['Net by','Net Alpha forecast'],['Power knock-on','Power impact'],['Hours','Behaviour schedules'],['Births waiting','Births waiting']];
            value.gaps.forEach(g=>{const text=String(g);list.append(node('li',labels.find(l=>text.startsWith(l[0]))?.[1] || text.split(' (')[0]));});gaps.append(list);estimates.append(gaps);}
          apply.disabled=attempted;
        }catch(e){if(current() && serial===previewSerial)note.textContent='Preview unavailable. '+String(e.message || e);}
        finally {if(current() && serial===previewSerial)retry.disabled=attempted;}
      }
      let reportRenderer;
      function paintReport(report) {
        if(report.operator===state.identity)state.lastReport=report;
        if(!current())return;
        if(!reportRenderer)reportRenderer=window.ConsoleAssignmentReport({host:result,node,button,services,current,running:true,behaviourName:name,reviewRemaining});
        reportRenderer(report);
      }
      async function submit() {
        if(!current()||attempted||apply.disabled||matchingRows.length!==ids.length)return;
        attempted=true;state.assigning=true;apply.disabled=retry.disabled=true;
        document.querySelector('#inspector-title').textContent='Assignment results';
        const reviewed=node('details');
        reviewed.append(node('summary','Reviewed assignments'),scope,layout);
        const submissionStatus=node('p','Submitting '+ids.length.toLocaleString()+(ids.length===1?' reviewed assignment':' reviewed assignments')+' as '+plan.operator+'…');
        submissionStatus.setAttribute('role','status');submissionStatus.tabIndex=-1;
        body.replaceChildren(submissionStatus,result,reviewed);
        submissionStatus.focus();
        try {
          const report=await services.assign(plan,paintReport);
          if(!current())return;
          paintReport(report);
          const reviewedIds=new Set(ids);
          const submitted=report.rows.filter(row=>reviewedIds.has(row.id)&&row.state!=='Not attempted');
          const confirmed=submitted.filter(row=>row.state==='Confirmed').length;
          let message=confirmed.toLocaleString()+' of '+ids.length.toLocaleString()+(ids.length===1?' reviewed assignment acknowledged.':' reviewed assignments acknowledged.');
          if(submitted.length<ids.length)message+=' Stopped with '+(ids.length-submitted.length).toLocaleString()+' unattempted.';
          submissionStatus.textContent=message;
        }
        catch(e){if(current())submissionStatus.textContent='Assignment could not finish. '+String(e.message || e);}
        finally {state.assigning=false;render();}
      }
      preview();
    });
  }
  function render(removedSelection=[]) {
    if(['#comms','#energy','#guild','#lab','#decks','#cluster','#spectator','#settings'].includes(location.hash.split('/')[0]))return;
    host.replaceChildren();
    const header=node('header',null,'workspace-header armada-header'), intro=node('div'),sourceControls=node('div',null,'armada-sources');
    const count=state.rows.length.toLocaleString()+(state.rows.length===1?' Replicant':' Replicants');
    const stationLabel=state.stationName && state.stationName!==state.station?state.stationName+' · '+state.station:state.station;
    const heading=state.station?'Power shortfalls · '+stationLabel:'Armada · '+count;
    const confirmed=state.station?state.rows.filter(r=>shortfall(r.player_id)>0).length:0;
    const incomplete=state.station?state.rows.filter(r=>shortfall(r.player_id)===null).length:0;
    const subtitle=state.station?(state.stationObserved?count+' flagged · '+confirmed+' confirmed short on power'+(incomplete?' · '+incomplete+' with incomplete readings':''):'Station member readings unavailable'):state.production?'From Energy production · '+state.production.size+' requested · '+state.rows.length+' in roster':'Owned roster across stations';
    intro.append(node('h1',heading),node('p',subtitle,'muted'));sourceControls.append(button('Refresh',()=>load({fresh:true})));header.append(intro,sourceControls);host.append(header);if(state.station||state.production){const all=node('a','Show full Armada');all.href='#armada';intro.append(all);}if(state.founders?.length){const founders=button('Founder accounts · '+state.founders.length,()=>inspect('Guild founder accounts',body=>{body.append(node('p','Founder accounts hold guilds and are excluded from Replicant Behaviour assignments.'));const list=node('ul',null,'activity');for(const row of state.founders){const item=node('li'),link=node('a',(row.name||row.player_id)+' · '+row.player_id);link.href='#lab/lookup/object/'+encodeURIComponent(row.player_id);item.append(link);list.append(item);}body.append(list);}));intro.append(founders);}window.ConsoleRosterFreshness?.({host:sourceControls,info:state.freshness,rows:state.rows,node,button,inspect,facts});
    const layout=node('div',null,'armada-layout'), main=node('section',null,'roster'), rail=node('aside',null,'control-rail');rail.setAttribute('aria-label','Armada controls');layout.append(main,rail);host.append(layout);
    const filters=node('div',null,'filters'), find=node('input');find.type='search';find.placeholder='Name, ID, activity';find.title='Find names, Behaviours or activities. Paste player, planet or fleet IDs separated by spaces, commas or lines.';find.value=state.query;find.setAttribute('aria-label','Find Replicants');
    find.onpaste=pasteRosterIds;
    find.oninput=()=>{state.query=find.value;state.page=0;paintRows();};filters.append(label('Find',find));
    const cohort=cohortPicker(paintRows);filters.append(label('Cohort',cohort.control));
    const observedStates = new Set(state.rows.map(status));
    if (observedStates.has('Mining and refining')) {
      observedStates.add('Mining');
      observedStates.add('Refining');
    }
    if (state.status && state.status !== attentionFilter) observedStates.add(state.status);
    const stateOptions = [['', 'All'], [attentionFilter, 'Needs attention'], ...[...observedStates].sort().map(s => [s, s])];
    const stateFilter=select(stateOptions, state.status, value => {
      state.status = value;
      state.page = 0;
      paintRows();
    });
    filters.append(label('State',stateFilter));
    let powerFilter;
    if(state.station){
      powerFilter=select([['','All flagged'],['confirmed','Confirmed shortfall'],['incomplete','Incomplete reading']],state.powerFilter,value=>{
        state.powerFilter=value;state.page=0;paintRows();
      });
      filters.append(label('Power reading',powerFilter));
    }
    const resetFilters=button('Clear filters',()=>{
      Object.assign(state,{query:'',cohorts:[],status:'',powerFilter:'',ranges:{},role:'',assignmentSource:'',onlySelected:false,page:0});
      find.value=stateFilter.value=roleFilter.value=sourceFilter.value='';
      if(powerFilter)powerFilter.value='';
      cohort.sync();syncRanges?.({});only.checked=false;
      paintRows();find.focus();
    },'text-button');
    filters.append(resetFilters);main.append(filters);
    const tools=node('div',null,'roster-view-tools');main.append(tools);
    const syncRanges=window.ConsoleRosterRanges?.editor({host:tools,node,button,ranges:state.ranges,onApply:ranges=>{
      state.ranges=ranges;state.page=0;paintRows();
    }});
    const options=node('details',null,'roster-options'),optionsTitle=node('summary');options.append(optionsTitle);tools.append(options);
    if(Object.hasOwn(window.ConsoleRosterMetrics?.sorts||{},state.sort))options.open=true;
    const display=node('div',null,'actions roster-display');const roleChoices=[['','All roles'],...['productive','raider','bait'].map(r=>[r,r[0].toUpperCase()+r.slice(1)])];
    const roleFilter=select(roleChoices,state.role,v=>{state.role=v;state.page=0;paintRows();});
    const sourceFilter=select([['','All sources'],...Object.entries(sourceNames)],state.assignmentSource,v=>{
      state.assignmentSource=v;state.page=0;paintRows();
    });
    display.append(label('Roster role',roleFilter),label('Assignment source',sourceFilter),label('Sort by',select([...(state.station?[['shortfall','Largest power shortfall']]:[]),['id','Player ID'],['name','Name'],['behaviour','Behaviour'],['state','State'],...Object.entries(window.ConsoleRosterMetrics?.sorts||{})],state.sort,v=>{state.sort=v;state.page=0;paintRows();})),label('Rows per page',select([['20','20'],['50','50'],['100','100']],String(state.size),v=>{state.size=Number(v);state.page=0;paintRows();})));options.append(display);window.ConsoleArmadaViews?.({host:tools,node,button,operator:state.identity,station:state.station,snapshot:()=>state,onApply:(view,ids)=>{
      const destination=ids?'#armada/production/'+state.identity+'/'+ids.join(','):'#armada';
      if(!state.station&&(ids||state.production)&&location.hash!==destination){
        pendingRosterView={destination,operator:state.identity,view};location.hash=destination;return;
      }
      Object.assign(state,view,{page:0,onlySelected:false});render();
    }});
    const groups=window.ConsoleControlGroups?.({host:tools,node,button,inspect,operator:state.identity,rows:state.rows,selected:()=>state.selected,recall:ids=>{
      state.selected=new Set(ids);state.page=0;paintRows();
    }});
    const keyHelp=node('details',null,'roster-keys');
    const keyText=node('p','Use ↑ and ↓ to move, Shift to extend a selection, and Space to check a Replicant. Home, End and Page Up or Down move through matching rows. Enter opens the player. Command or Control + A selects all matching. Press . for the next idle Replicant.');
    keyText.id='roster-keyboard-help';keyHelp.append(node('summary','Keyboard shortcuts'),keyText);
    options.append(keyHelp);
    const only=node('input');only.type='checkbox';only.checked=state.onlySelected;only.onchange=()=>{state.onlySelected=only.checked;state.page=0;paintRows();};const onlyLabel=label('',only);onlyLabel.append(document.createTextNode(' Show selected identities only'));main.append(onlyLabel);
    const summary=node('p',null,'selection-summary');summary.setAttribute('role','status');
    const tally=node('div',null,'roster-tally'),attention=button('',()=>{
      stateFilter.value=state.status===attentionFilter?'':attentionFilter;stateFilter.onchange();
    },'text-button roster-attention');
    attention.title='Filter by failed, blocked, offline or unavailable readings and confirmed station power shortfalls.';
    tally.append(summary,attention);main.append(tally);
    const missingDetails=node('details'),missingTitle=node('summary'),missingList=node('p');
    missingDetails.append(missingTitle,missingList);main.append(missingDetails);
    if(state.production||state.station){
      const available=new Set(state.rows.map(row=>row.player_id));
      const requested=state.production||state.stationMembers.keys();
      const absent=[...requested].filter(id=>!available.has(id));
      if(absent.length){
        const group=node('details',null,'roster-missing');
        const summary=state.station
          ? absent.length+(absent.length===1?' flagged station member':' flagged station members')+' outside this roster'
          : absent.length+(absent.length===1?' production Replicant is':' production Replicants are')+' absent from this roster';
        group.append(node('summary',summary));
        group.ontoggle=()=>{
          if(!group.open||group.childElementCount>1)return;
          const list=node('ul');
          for(const id of absent){
            const item=node('li'),member=state.stationMembers?.get(id);
            const profile=node('a',member?.name&&member.name!==id?member.name+' · '+id:id);
            profile.href='#lab/lookup/object/'+id;item.append(profile);
            if(member){
              const amount=shortfall(id);
              const reading=amount===null?'Reading incomplete':amount>0?window.ConsolePower(amount)+' short':'No measured shortfall';
              item.append(node('span',' · '+reading));
            }
            list.append(item);
          }
          group.append(list);
        };
        main.append(group);
      }
    }
    if(removedSelection.length){
      const notice=node('details'),count=removedSelection.length;
      notice.append(node('summary',count.toLocaleString()+(count===1?' Replicant removed':' Replicants removed')+' from selection'));
      notice.append(node('p','These players are absent from the updated roster.'),node('p',removedSelection.join(', ')));
      main.append(notice);
    }
    let matchingPlayers=new Set();
    const actions=node('div',null,'actions');
    const all=button('Select all matching',()=>{
      const added=new Set();
      for(const id of matchingPlayers){
        if(!state.selected.has(id)){state.selected.add(id);added.add(id);}
      }
      const hadFocus=document.activeElement===all;
      paintRows(added);
      if(hadFocus&&all.disabled)(reviewButton.disabled?only:reviewButton).focus();
    });
    const inspectOutside=button('Inspect outside selection',()=>{
      const rows=state.rows.filter(row=>state.selected.has(row.player_id)&&!matchingPlayers.has(row.player_id));
      if(!rows.length)return;
      inspectOutsideSelection(rows,ids=>{
        if(!main.isConnected)return;
        for(const id of ids)state.selected.delete(id);
        paintRows();
        returnFocus=inspectOutside.hidden?find:inspectOutside;
        dialog.close();
      });
    },'text-button');
    const trim=button('Deselect outside filters',()=>{
      for(const id of state.selected)if(!matchingPlayers.has(id))state.selected.delete(id);
      paintRows();(reviewButton.disabled?find:reviewButton).focus();
    });
    const clear=button('Clear selection',()=>{state.selected.clear();paintRows();(state.onlySelected?only:find).focus();});
    const reviewButton=button('Review selected',review,'primary');
    const jumpToDraft=button('Choose Behaviour',()=>{draft.open=true;target.focus();},'armada-draft-jump');
    actions.append(all,inspectOutside,trim,clear,reviewButton,jumpToDraft);main.append(actions);
    const scroll=node('div',null,'table-scroll roster-scroll');scroll.tabIndex=0;scroll.setAttribute('role','region');scroll.setAttribute('aria-label','Replicant roster');const table=node('table'),head=node('thead'),hr=node('tr');['Select','Replicant','Cohort / Behaviour','State',...(state.station?['Power shortfall']:[]),'Actions'].forEach(t=>{const th=node('th',t);th.scope='col';hr.append(th);});head.append(hr);const tbody=node('tbody');table.append(head,tbody);scroll.append(table);main.append(scroll);
    const pageCheck=node('input');
    pageCheck.type='checkbox';
    const pageSelection=label('Page ',pageCheck);
    hr.firstChild.replaceChildren(pageSelection);
    scroll.setAttribute('aria-describedby',keyText.id);
    let pageRows=[],orderedRows=[],lastResult,range=null,lastIdle=null;
    const isIdle=row=>/^idle\b/i.test(status(row));
    function focusPlayer(index){
      const id=orderedRows[index]?.player_id;
      if(!id)return;
      const pageIndex=Math.floor(index/state.size);
      if(state.page!==pageIndex){state.page=pageIndex;paintRows(new Set(),lastResult);}
      const checkbox=tbody.rows[index%state.size]?.querySelector('input');
      if(checkbox?.dataset.id===id){checkbox.focus();return checkbox;}
    }
    function openPlayer(index){
      const checkbox=focusPlayer(index);
      checkbox?.closest('tr').querySelector('.replicant-identity button')?.click();
    }
    function nextIdle(afterId){
      const start=orderedRows.findIndex(row=>row.player_id===afterId);
      for(let offset=1;offset<=orderedRows.length;offset++){
        const index=(start+offset)%orderedRows.length;
        if(isIdle(orderedRows[index])){
          lastIdle=orderedRows[index].player_id;openPlayer(index);return;
        }
      }
    }
    scroll.onkeydown=event=>{
      const onRegion=event.target===scroll;
      if(!onRegion&&!event.target.matches('tbody input[data-id]'))return;
      if(!orderedRows.length||event.defaultPrevented||event.altKey||event.isComposing)return;
      const id=onRegion?pageRows[0]?.player_id:event.target.dataset.id;
      const index=orderedRows.findIndex(row=>row.player_id===id);
      if(index<0)return;
      const key=event.key;
      if(event.metaKey||event.ctrlKey){
        if(key.toLowerCase()!=='a'||event.shiftKey)return;
        event.preventDefault();all.click();focusPlayer(index);return;
      }
      if(key==='Enter'||key==='.'||key===' '||key==='Spacebar'){
        event.preventDefault();if(event.repeat)return;
        if(key==='Enter')openPlayer(index);
        else if(key==='.')nextIdle(onRegion?lastIdle:id);
        else focusPlayer(index)?.click();
        return;
      }
      let target;
      switch(key){
        case 'ArrowDown':target=index+(onRegion?0:1);break;
        case 'ArrowUp':target=index-(onRegion?0:1);break;
        case 'Home':target=0;break;
        case 'End':target=orderedRows.length-1;break;
        case 'PageDown':target=index+state.size;break;
        case 'PageUp':target=index-state.size;break;
        default:return;
      }
      event.preventDefault();target=Math.max(0,Math.min(orderedRows.length-1,target));
      if(event.shiftKey){
        if(!range||range.last!==index)range={anchor:index,before:new Set(state.selected)};
        const selected=new Set(range.before),added=new Set();
        for(let i=Math.min(range.anchor,target);i<=Math.max(range.anchor,target);i++){
          const member=orderedRows[i].player_id;
          selected.add(member);if(!state.selected.has(member))added.add(member);
        }
        state.selected=selected;range.last=target;state.page=Math.floor(target/state.size);
        paintRows(added,lastResult);
      }else range=null;
      focusPlayer(target);
    };
    pageCheck.onchange=()=>{
      const added=new Set();
      for(const {player_id:id} of pageRows){
        if(!pageCheck.checked)state.selected.delete(id);
        else if(!state.selected.has(id)){state.selected.add(id);added.add(id);}
      }
      paintRows(added);
      if(pageCheck.disabled)(state.onlySelected?only:find).focus();
    };
    const pager=node('div',null,'pagination');main.append(pager);
    const page=node('input'),pageTotal=document.createTextNode('');
    page.type='number';page.min=1;page.setAttribute('aria-label','Roster page');
    function changePage(index,control){
      state.page=index;scroll.scrollTop=0;paintRows();
      (control.disabled?page:control).focus();
    }
    const prev=button('Previous',()=>changePage(state.page-1,prev));
    const next=button('Next',()=>changePage(state.page+1,next));
    page.onchange=()=>{
      const value=Number(page.value);
      if(!Number.isInteger(value)||value<1||value>Number(page.max)){page.value=state.page+1;return;}
      changePage(value-1,page);
    };
    const pageLabel=label('Page ',page);pageLabel.append(pageTotal);pager.append(prev,pageLabel,next);
    const idleButton=button('Next idle Replicant',()=>nextIdle(lastIdle),'text-button');
    pager.append(idleButton);
    if(state.station){
      const station=state.station,player=state.identity,stationName=state.stationName;
      const powerActions=node('section',null,'station-power-actions');
      powerActions.append(node('h2','Station power'));
      if(player && window.ConsoleDistribution)powerActions.append(button('Review power contribution',()=>{
        window.ConsoleDistribution({services,node,button,inspect,player,destination:station});
      }));
      const relatedIds=[...state.stationMembers.keys()].filter(id=>shortfall(id)>0);
      if(relatedIds.length && window.ConsoleShareReference)powerActions.append(button('Request power in Comms',()=>{
        window.ConsoleShareReference({id:station,name:stationName,kind:'need_power',relatedIds,
          powerObservation:{scope:'armada',height:state.stationHeight,members:relatedIds.map(id=>state.stationMembers.get(id))},services,node,button,inspect});
      }));
      rail.append(powerActions);
    }
    let hadSelection=false;
    const draft=node('details',null,'armada-draft'),draftActions=node('div',null,'armada-tools');
    const targets=state.profiles.map(p=>[p.id,name(p.id)]);
    const targetMissing=state.target && !state.profiles.some(p=>p.id===state.target);
    if(targetMissing)targets.unshift([state.target,state.target+' (unavailable)']);
    const target=select(targets,state.target,v=>{state.target=v;paintRows();});
    if(targetMissing)target.options[0].disabled=true;
    target.setAttribute('aria-label','Assignment Behaviour');
    const inspectTarget=button('Inspect Behaviour',()=>inspectBehaviour(state.target),'text-button');
    const editTarget=button('Edit Behaviour',()=>window.ConsoleBehaviourEditor(behaviourContext(state.target)),'text-button');
    draftActions.append(inspectTarget,editTarget);
    const draftHeading=node('summary','Behaviours');
    draft.append(draftHeading,label('Assign Behaviour',target),draftActions);
    if(state.lastReport)draft.append(button('Assignment history',batchReport,'text-button'));
    rail.append(draft);
    const operations=node('section',null,'armada-operations');
    const filteredSweep=()=>Boolean(state.station||state.production||hasRosterFilters());
    const sweepButton=button('Review Alpha sweep',()=>{
      if(state.selected.size){
        const players=[...state.selected];
        sweep(players,{outsideIds:players.filter(id=>!matchingPlayers.has(id))});
      }else if(filteredSweep()){
        if(matchingPlayers.size)sweep([...matchingPlayers],{filtered:true});
      }else sweep();
    });
    const latestSweep=button('Latest sweep result',()=>window.ConsoleSweepResult({services,inspect,node,button,facts,operator:state.identity}),'text-button');
    latestSweep.disabled=!state.identity;
    const marginsButton=button('Review power margins',()=>{
      const selected=[...state.selected],ids=selected.length?selected:[...matchingPlayers];
      if(!state.identity||!ids.length)return;
      const {query,cohorts,role,assignmentSource,status,powerFilter,ranges,onlySelected,page,size,sort,target}=state;
      const origin={operator:state.identity,route:location.hash,selected,view:{query,cohorts,role,assignmentSource,status,powerFilter,ranges,onlySelected,page,size,sort,target}};
      history.replaceState({...history.state,armadaPowerOrigin:origin},'',location.href);
      history.pushState({armadaPowerGroup:{operator:state.identity,ids,kind:selected.length?'selected':filteredSweep()?'matching':'roster'}},'','#energy/margins/roster');
      window.dispatchEvent(new Event('hashchange'));
    });
    const hullsButton=button('Inspect hull readiness',()=>{
      const ids=state.selected.size?state.selected:matchingPlayers;
      const owners=state.rows.filter(r=>ids.has(r.player_id));
      if(!owners.length)return;
      const scope=state.selected.size?'selected':filteredSweep()?'matching':'roster';
      inspect('Hull readiness',(body,current)=>window.ConsoleHullReadiness({body,current,node,button,services,owners,scope,inspect}));
    });
    operations.append(node('h2','Armada controls'),sweepButton,latestSweep,marginsButton,hullsButton,button('Review Orders and activity',orders),button('Limits and blockers',capacity),
      button('Replicant appearance',()=>window.ConsoleAppearance({services,inspect,node,button,facts,operator:state.identity})));
    rail.append(operations);
    main.dataset.workspaceCommands='';
    main.workspaceCommands=()=>{
      const selected=new Set(state.selected),matched=new Set(matchingPlayers);
      const operator=state.identity,route=location.hash,behaviour=state.target,filtered=filteredSweep();
      const size=n=>n.toLocaleString();
      const noun=n=>n===1?'Replicant':'Replicants';
      const outside=[...selected].filter(id=>!matched.has(id)).length;
      const extra=matched.size-(selected.size-outside);
      const title=state.station?'Station '+state.station:state.production?'Energy production roster':'Armada roster';
      const items=[];
      const same=(a,b)=>a.size===b.size&&[...a].every(id=>b.has(id));
      const unchanged=()=>same(selected,state.selected)&&same(matched,matchingPlayers)&&filtered===filteredSweep();
      function offer(control,label,keywords,scope=()=>true,focusOnly=false){
        if(control.hidden||control.disabled)return;
        const available=()=>main.isConnected&&route===location.hash&&state.identity===operator&&
          control.isConnected&&!control.hidden&&!control.disabled&&scope();
        items.push({label,description:title,keywords,contextAction:true,run:()=>{
          if(!available())throw Error('The roster changed. Reopen Commands to review the current selection.');
          return ()=>{if(available()){if(control===target)draft.open=true;control.focus();if(!focusOnly)control.click();}};
        }});
      }
      const findCommand=()=>offer(find,'Find Replicants',['search','filter','player','roster'],undefined,true);
      if(!selected.size&&!filtered)findCommand();
      offer(reviewButton,'Review Behaviour assignment · '+size(selected.size)+' selected',
        ['assign','cohort','batch','Replicants'],()=>unchanged()&&state.target===behaviour);
      if(outside)offer(inspectOutside,'Inspect '+size(outside)+' selected outside filters',
        ['review','batch','Replicants'],unchanged);
      if(extra)offer(all,'Select '+size(extra)+(selected.size?' more matching ':' matching ')+noun(extra),
        ['all','filtered','roster'],unchanged);
      const group=selected.size?size(selected.size)+' selected':filtered?size(matched.size)+' matching':'full Armada';
      offer(sweepButton,'Review Alpha sweep · '+group,['collection','batch','Replicants'],unchanged);
      offer(latestSweep,'Latest sweep result',['batch','trace','failed transfers','Replicants']);
      offer(hullsButton,'Inspect hull readiness · '+group,['damage','fleet','health','Structs'],unchanged);
      offer(marginsButton,marginsButton.textContent,['energy','shortfalls','supply','Replicants'],unchanged);
      if(selected.size&&state.profiles.length)offer(target,'Choose assignment Behaviour',['cohort','batch','target'],unchanged,true);
      offer(idleButton,'Inspect next idle Replicant',['cycle','inactive','worker','roster'],unchanged);
      if(groups)offer(groups,'Manage Armada control groups',['squad','recall','save','numbered selection']);
      if(selected.size||filtered)findCommand();
      if(hasRosterFilters())offer(resetFilters,'Clear roster filters',['reset','show all','Replicants'],unchanged);
      if(selected.size)offer(only,only.checked?'Show full filtered roster':'Show selected Replicants',
        ['selection','filter'],unchanged);
      return {title,items};
    };
    function paintRows(added=new Set(),orderedResult=null) {
      groups?.clearNotice();
      if(!orderedResult)range=null;
      lastResult=orderedResult||matches();
      const {rows,missing,stateCounts}=lastResult;
      for(const option of stateFilter.options){
        option.dataset.label??=option.textContent;
        option.textContent=option.dataset.label+' · '+(stateCounts.get(option.value)||0).toLocaleString();
      }
      const issues=stateCounts.get(attentionFilter)||0;
      attention.hidden=!issues&&state.status!==attentionFilter;
      attention.textContent=issues.toLocaleString()+(issues===1?' needs attention':' need attention');
      attention.setAttribute('aria-pressed',String(state.status===attentionFilter));
      orderedRows=rows;
      const idleCount=rows.reduce((n,row)=>n+Number(isIdle(row)),0);
      idleButton.disabled=!idleCount;
      idleButton.textContent='Next idle · '+idleCount.toLocaleString();
      idleButton.title='Inspect the next idle Replicant in this filtered roster (.)';
      resetFilters.hidden=!hasRosterFilters();
      optionsTitle.textContent=['Roster options',state.role&&roleFilter.selectedOptions[0]?.textContent,sourceNames[state.assignmentSource]].filter(Boolean).join(' · ');
      const rangeKeys=Object.keys(state.ranges);
      table.classList.toggle('roster-core',!state.station&&!rangeKeys.length);
      const metricNames={alpha:'Alpha',ore:'Held ore',charge:'Charge',stale:'Last read'};
      for(const header of hr.querySelectorAll('.roster-reading'))header.remove();
      const cohortHeader=hr.children[2];
      for(const key of rangeKeys){
        const header=node('th',metricNames[key],'roster-reading');header.scope='col';
        cohortHeader.before(header);
      }
      matchingPlayers=new Set(rows.map(r=>r.player_id));
      sweepButton.textContent=state.selected.size?'Review sweep · '+state.selected.size+' selected':filteredSweep()?'Review sweep · '+matchingPlayers.size+' matching':'Review Armada sweep';
      sweepButton.disabled=!state.identity||(!state.selected.size&&(!state.rows.length||(filteredSweep()&&!matchingPlayers.size)));
      const count=state.selected.size||matchingPlayers.size;
      hullsButton.disabled=!count;
      marginsButton.disabled=!state.identity||!count;
      marginsButton.textContent='Power margins · '+count.toLocaleString()+(state.selected.size?' selected':filteredSweep()?' matching':' in roster');
      const outside=[...state.selected].filter(id=>!matchingPlayers.has(id)).length;
      inspectOutside.hidden=!outside;
      inspectOutside.textContent='Inspect '+outside.toLocaleString()+' outside filters';
      trim.hidden=!outside;
      trim.textContent='Deselect '+outside+' outside filters';
      missingDetails.hidden=!missing.size;
      missingTitle.textContent=missing.size+(missing.size===1?' ID':' IDs')+' absent from this roster';
      missingList.textContent=[...missing].join(', ');
      summary.textContent=rows.length+' matching · '+state.selected.size+' selected'+(outside?' · '+outside+' selected outside these filters':'');
      const hasTarget=state.profiles.some(p=>p.id===state.target);
      inspectTarget.disabled=editTarget.disabled=!hasTarget;
      const matchedSelected=state.selected.size-outside;
      const remaining=matchingPlayers.size-matchedSelected;
      all.textContent=remaining&&matchedSelected?'Select '+remaining.toLocaleString()+' more matching':
        !remaining&&matchedSelected?'All '+matchedSelected.toLocaleString()+' matching selected':'Select all '+rows.length+' matching';
      all.disabled=!remaining;
      const hasSelection=state.selected.size>0;
      if(hasSelection!==hadSelection){
        hadSelection=hasSelection;draft.open=hasSelection;
        draftHeading.textContent=hasSelection?'Behaviour assignment':'Behaviours';
      }
      clear.hidden=reviewButton.hidden=jumpToDraft.hidden=!hasSelection;
      clear.disabled=!state.selected.size;reviewButton.textContent='Review '+state.selected.size+' selected';reviewButton.disabled=!!state.assigning || !state.selected.size || !hasTarget;
      const pages=Math.max(1,Math.ceil(rows.length/state.size));state.page=Math.min(state.page,pages-1);tbody.replaceChildren();
      pageRows=rows.slice(state.page*state.size,(state.page+1)*state.size);
      const selectedOnPage=pageRows.filter(row=>state.selected.has(row.player_id)).length;
      pageCheck.disabled=!pageRows.length;
      pageCheck.checked=pageRows.length>0 && selectedOnPage===pageRows.length;
      pageCheck.indeterminate=selectedOnPage>0 && !pageCheck.checked;
      pageSelection.title=(pageCheck.checked?'Deselect':'Select')+' all Replicants on this page';
      pageCheck.setAttribute('aria-label',pageSelection.title);
      pageRows.forEach((r,index)=>{const tr=node('tr'),cell=node('td'),check=node('input');check.type='checkbox';check.checked=state.selected.has(r.player_id);check.setAttribute('aria-label','Select '+(r.name || r.player_id));check.onchange=()=>{check.checked?state.selected.add(r.player_id):state.selected.delete(r.player_id);paintRows(check.checked?new Set([r.player_id]):new Set());const checks=[...tbody.querySelectorAll('input')];
          const target=checks.find(n=>n.dataset.id===r.player_id)||checks[Math.min(index,checks.length-1)]||only;
          target.focus();};check.dataset.id=r.player_id;cell.append(check);tr.append(cell);
        tr.classList.toggle('is-selected',check.checked);const who=node('td',null,'replicant-identity');if(window.ConsolePortrait)who.append(window.ConsolePortrait(node,r.pfp_attrs));const profile=button(r.name || r.player_id,()=>inspect('Player '+r.player_id,(body,current)=>{
          window.ConsolePlayerOverview({host:body,player:r.player_id,replicantComms:r.player_id!==state.identity,services,node,button,current,inspect,facts});
        }),'text-button');
        profile.setAttribute('aria-label','Inspect '+(r.name?r.name+' · ':'')+r.player_id);
        who.append(profile,node('small',r.player_id));
        if(Object.hasOwn(window.ConsoleRosterMetrics?.sorts||{},state.sort)&&!rangeKeys.includes(state.sort)){
          who.append(node('small',metricNames[state.sort]+' · '+window.ConsoleRosterMetrics.reading(r,state.sort)));
        }
        tr.append(who);
        for(const key of rangeKeys){
          const raw=window.ConsoleRosterMetrics.value(r,key);
          const cell=node('td',key==='charge'?raw.toLocaleString():window.ConsoleRosterMetrics.reading(r,key),'roster-reading');
          cell.title=raw.toLocaleString()+' '+{alpha:'μα',ore:'g',charge:'charge'}[key];
          tr.append(cell);
        }
        const observed=status(r),stateCell=node('td',observed);if(needsAttention(observed))stateCell.className='roster-exception';if (r.err) {
          stateCell.replaceChildren(button(observed, () => inspect('Roster read failure', body => {
            const stamp = Number(r.fetched_at_ms);
            facts(body, [['Replicant', r.name || r.player_id], ['Player ID', r.player_id],
              ['Roster timestamp', stamp > 0 ? new Date(stamp).toLocaleString() : 'Not recorded'],
              ['Read failure', String(r.err)]]);
            body.append(button('Trace activity', () => activity(r)));
          }), 'text-button'));
        }
        const cohort=node('td',null,'roster-behaviour');if(behaviour(r))cohort.append(button(name(behaviour(r)),()=>inspectBehaviour(behaviour(r)),'text-button'));else cohort.textContent='Not recorded';
        cohort.append(node('small',sourceNames[sourceOf(r)]));tr.append(cohort,stateCell);
        if(state.station){
          const amount=shortfall(r.player_id);
          const power=node('td',amount===null?'Reading incomplete':window.ConsolePower(amount),'roster-power');
          if(amount>0)power.classList.add('roster-exception');
          tr.append(power);
        }
        const trace=node('td',null,'roster-row-actions');trace.append(button('Trace',()=>activity(r),'text-button'),button('Fleet',()=>window.ConsoleFleetMove({player:r.player_id,services,node,button,inspect,facts}),'text-button'));tr.append(trace);tbody.append(tr);if(added.has(r.player_id))window.ConsoleMotion?.selection(tr);
      });
      if(!rows.length){
        let message='No Replicants match these filters.';
        if(state.production&&!state.rows.length)message='None of the requested production Replicants are in this roster.';
        if(state.station && !state.rows.length){
          message=state.stationObserved?'No owned Replicants were flagged at '+state.station+' in this reading.':'No member readings returned for '+state.station+'.';
          if(state.incompleteReadings)message+=' Incomplete power readings: '+state.incompleteReadings+'.';
        }
        const row=node('tr'),cell=node('td',message);cell.colSpan=hr.children.length;row.append(cell);tbody.append(row);}
      prev.disabled=state.page===0;next.disabled=state.page===pages-1;
      page.max=pages;page.value=state.page+1;pageTotal.textContent=' of '+pages;
    }
    paintRows();
  }
  async function load(request=null) {const cohort=request?.profileId ? request : null;const generation=++state.generation;document.querySelector('#connection').textContent='Reading Armada…';try{
    const stationRoute=/^#armada\/station\/(4-\d{1,9})\/affected$/.exec(location.hash);
    const station=stationRoute?.[1]||null;
    const [d,distribution]=await Promise.all([
      services.armada(request?.fresh===true||!!cohort||location.hash.startsWith('#armada/orders')||/^#armada\/replication(?:\/queue)?$/.test(location.hash)),
      station?services.stations(station):null
    ]);
    if(generation!==state.generation)return;
    const identity=d.primary && d.primary.player_id;
    const presetPath=location.hash.startsWith('#armada/roster/')?location.hash:null;
    const preset=presetPath&&/^#armada\/roster\/(1-\d{1,9})\/(all|productive|raider|bait)\/(alpha|ore|charge|stale)$/.exec(presetPath);
    if(presetPath&&(!preset||preset[1]!==identity)){
      document.querySelector('#connection').textContent='';
      const back=node('a','Open full Armada');back.href='#armada';
      host.replaceChildren(node('h1','Armada'),node('p','This saved roster view is unavailable for the active account.'),back);return;
    }
    const productionRoute=location.hash.startsWith('#armada/production/')?location.hash:null;
    let production=null;
    if(productionRoute){
      const [, ,operator,ids,...extra]=productionRoute.split('/');
      const list=(ids||'').split(',');
      if(extra.length||!/^1-\d{1,9}$/.test(operator)||operator!==identity||!list.every(id=>/^1-\d{1,9}$/.test(id))){
        const back=node('a','Open Energy production');back.href='#energy/production';
        document.querySelector('#connection').textContent='';
        host.replaceChildren(node('h1','Armada'),node('p','This production group is unavailable for the active account.'),back);
        return;
      }
      production=new Set(list);
    }
    let stationMembers=null;
    if(station){
      if(!Array.isArray(distribution?.cells))throw Error('Station member observations are unavailable.');
      const readings=distribution.cells.filter(cell=>cell.substation===station);
      state.stationObserved=readings.length>0;
      state.incompleteReadings=readings.filter(cell=>!Number.isFinite(cell.headroom_mw)||!Number.isFinite(cell.share_mw)).length;
      stationMembers=new Map(readings.filter(cell=>(cell.dark===true||(Number.isFinite(cell.share_mw)&&Number.isFinite(cell.headroom_mw)&&cell.headroom_mw<0))&&/^1-\d{1,9}$/.test(cell.id)).map(cell=>[cell.id,cell]));
    }
    state.stationHeight=distribution?.height;state.stationMembers=stationMembers;state.stationName=distribution?.substations?.find(s=>s.id===station)?.name;
    if((state.station||null)!==station||(state.productionRoute||null)!==productionRoute||(state.presetPath||null)!==presetPath){
      state.sort=station?'shortfall':'id';
      state.selected.clear();Object.assign(state,{station,query:'',cohorts:[],role:'',assignmentSource:'',status:'',powerFilter:'',ranges:{},onlySelected:false,page:0});
    }
    state.production=production;state.productionRoute=productionRoute;
    if(state.identity!==identity){if(dialog.open)dialog.close();state.target='';state.selected.clear();state.query='';state.page=0;state.cohorts=[];state.role='';state.assignmentSource='';state.status='';state.powerFilter='';state.ranges={};state.onlySelected=false;state.sort=station?'shortfall':'id';state.size=20;}state.identity=identity;
    if(preset&&(!state.presetPath||state.presetPath!==presetPath)){
      state.role=preset[2]==='all'?'':preset[2];state.sort=preset[3];
    }
    state.presetPath=presetPath;
    if(cohort){
      if(!identity || identity!==cohort.operator){
        document.querySelector('#connection').textContent='';
        host.replaceChildren(node('h1','Armada'),node('p','Active player changed. Reopen the Behaviour from the current roster.'),button('Open Armada roster',()=>load()));
        return;
      }
      Object.assign(state,{cohorts:[cohort.profileId],role:'',assignmentSource:'',query:'',status:'',ranges:{},onlySelected:false,page:0});
    }
    const origin=request?.powerOrigin;
    if(origin?.operator===identity&&origin.route===location.hash){
      Object.assign(state,{assignmentSource:''},origin.view);
      state.selected=new Set(origin.selected);
    }
    if(pendingRosterView){
      if(pendingRosterView.destination===location.hash&&pendingRosterView.operator===identity)
        Object.assign(state,pendingRosterView.view,{page:0,onlySelected:false});
      pendingRosterView=null;
    }
    if(!state.assigning){try{const saved=JSON.parse(localStorage.getItem('structs.console.assignment.'+identity) || 'null');state.lastReport=saved && saved.operator===identity && Array.isArray(saved.rows)?saved:null;}catch(e){state.lastReport=null;}}
    state.founders=station||production?[]:d.rows.filter(r=>r.role==='founder');state.rows=d.rows.filter(r=>r.role!=='founder' && (!production||production.has(r.player_id)) && (!stationMembers||stationMembers.has(r.player_id)));state.freshness=d.freshness;state.profiles=d.profiles;if(!state.target || (!state.selected.size && !d.profiles.some(p=>p.id===state.target)))state.target=d.profiles[0]?.id || '';
    const valid=new Set(state.rows.map(r=>r.player_id));
    const removedSelection=[];
    for(const id of state.selected){
      if(!valid.has(id)){removedSelection.push(id);state.selected.delete(id);}
    }
    if(!window.ConsoleAccountContext)document.querySelector('#identity').textContent=d.primary?(d.primary.name || identity)+' · '+identity:'Account not returned';document.querySelector('#connection').textContent='';render(removedSelection);if(/^#armada\/orders(?:\/[a-z_]+)?$/.test(location.hash)&&identity)orders(location.hash.split('/')[2]||null);else if(/^#armada\/replication(?:\/queue)?$/.test(location.hash)&&identity)capacity();else if(location.hash==='#armada/replication/create'&&identity)window.ConsoleReplicantSignup({services,inspect,node,button,facts,operator:identity});else if(location.hash==='#armada/sweep'&&identity)sweep();else if(location.hash==='#armada/appearance'&&identity)window.ConsoleAppearance({services,inspect,node,button,facts,operator:identity});
  }catch(e){if(generation!==state.generation)return;document.querySelector('#connection').textContent='Armada unavailable';host.replaceChildren(node('h1','Armada'),node('p',String(e.message || e)),button('Retry',()=>load(request)));}}
  function route(){
    window.ConsoleMessageReturn?.updateBack();
    if(location.hash.startsWith('#armada/roster/'))state.presetPath=null;
    if(pendingRosterView?.destination!==location.hash)pendingRosterView=null;
    const restoreViewFocus=!!document.activeElement?.matches('.energy-navigation a');
    host.consoleCleanup?.();
    host.consoleCleanup=null;
    ++state.generation;if(dialog.open)dialog.close();
    const settings=location.hash.split('/')[0]==='#settings',spectator=location.hash.split('/')[0]==='#spectator',cluster=location.hash.split('/')[0]==='#cluster',decks=location.hash.split('/')[0]==='#decks',lab=location.hash.split('/')[0]==='#lab',guild=location.hash.split('/')[0]==='#guild',comms=location.hash.split('/')[0]==='#comms',energy=location.hash.split('/')[0]==='#energy',destination=settings?'#settings':spectator?'#spectator':cluster?'#cluster':decks?'#decks':lab?'#lab':guild?'#guild':energy?'#energy':comms?'#comms':'#armada';
    document.querySelectorAll('.shell>nav a').forEach(a=>{if(a.hash===destination)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');});
    document.title='Structs · '+(settings?'Settings':spectator?'Spectator':cluster?'Cluster':decks?'Decks':lab?'Lab':guild?'Guild':energy?'Energy':comms?'Comms':'Armada');document.querySelector('#connection').textContent='';
    if(location.hash.startsWith('#armada/trace/')){
      const match=/^#armada\/trace\/(1-\d{1,9})$/.exec(location.hash);
      const roster=node('a','Open Armada roster');roster.href='#armada';
      if(!match){host.replaceChildren(node('h1','Invalid activity link'),roster);return;}
      const generation=state.generation,body=node('section');
      host.replaceChildren(node('h1','Recorded activity · '+match[1]),roster,body);
      window.ConsoleTrace({host:body,services,node,button,player:{player_id:match[1]},current:()=>generation===state.generation});
      return;
    }
    if(location.hash.startsWith('#armada/station/') && !/^#armada\/station\/4-\d{1,9}\/affected$/.test(location.hash)){
      host.replaceChildren(node('h1','Armada'),node('p','Invalid station link.'));return;
    }
    if(location.hash.startsWith('#armada/behaviour/')){
      const match=/^#armada\/behaviour\/([A-Za-z0-9_-]{1,64})$/.exec(location.hash);
      host.replaceChildren(node('h1','Armada'));
      const back=node('a','Open Armada roster');
      back.href='#armada';
      if(!match){host.append(node('p','Invalid Behaviour link.'),back);return;}
      const generation=state.generation;
      let request=0;
      const open=async()=>{
        const token=++request;
        let operator=null;
        try{operator=(await services.accountContext())?.player_id;}catch{/* Inspection also supports read-only access. */}
        if(generation!==state.generation || token!==request)return;
        inspectBehaviour(match[1],operator || null);
      };
      host.append(node('p',match[1]),button('Inspect Behaviour',open),back);
      open();
      return;
    }
    if(location.hash.startsWith('#armada/raid/')){const match=location.hash.match(/^#armada\/raid\/(2-\d{1,9})\/(1-\d{1,9})\/(0|10|20|40)$/);host.replaceChildren(node('h1','Armada'));if(!match){host.append(node('p','Invalid raid review link.'));return;}const open=()=>window.ConsoleRaidReview({planet:match[1],initialRaider:match[2],simulatedWait:Number(match[3]),services,node,button,inspect});const back=node('a','Open Armada roster');back.href='#armada';host.append(node('p','Raid review · '+match[1]+' · Lead '+match[2]),button('Open raid review',open),back);open();return;}
    if(settings){const generation=state.generation;window.ConsoleSettings({host,services,node,button,current:()=>state.generation===generation&&location.hash.split('/')[0]==='#settings'});}else if(spectator){const generation=state.generation;window.ConsoleSpectator({host,services,node,button,inspect,facts,current:()=>state.generation===generation && location.hash.split('/')[0]==='#spectator'});}else if(cluster){const generation=state.generation;window.ConsoleCluster({host,services,node,button,inspect,facts,current:()=>state.generation===generation && location.hash.split('/')[0]==='#cluster'});}else if(decks){const generation=state.generation;window.ConsoleDecks({host,services,node,button,inspect,facts,current:()=>state.generation===generation && location.hash.split('/')[0]==='#decks'});}else if(lab){const generation=state.generation;window.ConsoleLab({host,services,node,button,inspect,facts,current:()=>state.generation===generation && location.hash.split('/')[0]==='#lab'});}else if(guild){const generation=state.generation;window.ConsoleGuild({host,services,node,button,inspect,facts,current:()=>state.generation===generation && location.hash.split('/')[0]==='#guild'});}else if(energy){const generation=state.generation;window.ConsoleEnergy({host,services,node,button,inspect,facts,current:()=>state.generation===generation && location.hash.split('/')[0]==='#energy'});}else if(comms){const generation=state.generation;window.ConsoleComms({host,services,node,button,inspect,facts,onSpeaker:net=>accountControl?.setSpeaker(net),current:()=>state.generation===generation && location.hash.split('/')[0]==='#comms'});}else load({powerOrigin:history.state?.armadaPowerOrigin});
    if(restoreViewFocus)host.querySelector('.energy-navigation a[aria-current=page]')?.focus();
  }
  const runnable=item=>({...item,run:async active=>{
    if(item.chatWindow)return services.openChatWindow();
    if(item.mapId?.startsWith('5-')&&!window.__BOARD_WEB__){
      const target=await window.ConsoleCommandSyntax.locateStruct(item.mapId,ids=>services.objectRecords(ids));
      if(!active||active())return services.openMap(target,item.mapId);
      return;
    }
    if(item.mapId&&!window.__BOARD_WEB__)return services.openMap(item.mapId);
    if(location.hash===item.hash)route();else location.hash=item.hash;
  }});
  const commands=(window.ConsoleDestinations||[]).map(runnable);
  if(window.ConsoleCommandMenu){const menu=window.ConsoleCommandMenu({node,button,commands,getPlayer:async()=>(await services.accountContext())?.player_id,getContext:foreground=>{
    const subject=foreground?.querySelector('[data-command-subject-route]')?.dataset.commandSubjectRoute;
    const local=(foreground||host).querySelector('[data-workspace-commands]')?.workspaceCommands?.();
    if(foreground&&!subject)return local||null;
    const context=window.ConsoleCommandSyntax.contextForRoute(subject||location.hash);
    const destinations=context?.items.map(runnable)||[];
    if(local)return {title:local.title,items:[...local.items,...destinations]};
    return context&&{...context,items:destinations};
  },loadCatalog:async()=>{
    const [account,charts,decks]=await Promise.allSettled([services.accountContext(),services.savedCharts(),services.decks()]);
    const scope=account.status==='fulfilled'?account.value?.player_id:null;
    if(!scope)return {commands:[],note:'Account unavailable; recent commands hidden'};
    function destination(label,description,hash,keywords,key,prepare){
      return {label,description,hash,keywords,key,run:async(isOpen)=>{
        if((await services.accountContext())?.player_id!==scope)throw Error('Account changed. Reopen Commands.');
        if(isOpen&&!isOpen())return;
        prepare?.();
        if(location.hash===hash)route();else location.hash=hash;
      }};
    }
    const items=(charts.value||[]).map(record=>destination('Open chart '+record.name,'Saved chart'+(record.word?' · '+record.word:''),
      '#lab/charts/saved/'+encodeURIComponent(record.name),[record.name,record.word||'']));
    const titles=decks.value?.titles||{},counts=new Map();
    const records=(decks.value?.names||[]).filter(id=>/^[A-Za-z0-9_-]{1,40}$/.test(id)).map(id=>{
      const title=Object.hasOwn(titles,id)&&titles[id]||id;
      counts.set(title,(counts.get(title)||0)+1);return {id,title};
    });
    for(const {id,title} of records){
      const hash='#decks/saved/'+id,description=counts.get(title)>1?'Saved deck · '+id:'Saved deck';
      items.push(destination('Open deck '+title,description,hash,[id,title],hash));
    }
    let rosterNote='';
    try{
      for(const record of window.ConsoleRosterViewCatalog?.(scope)||[]){
        const {name,station,destination:hash,view}=record;
        const description=station?'Armada · Station '+station:hash.startsWith('#armada/production/')?'Armada · Production group':'Armada · Full roster';
        items.push(destination('Open roster view '+name,description,hash,[name,'Replicants',station||'Armada'],
          JSON.stringify(['roster',station,name]),()=>{pendingRosterView={operator:scope,destination:hash,view};}));
      }
    }catch{rosterNote='Saved roster views unavailable';}
    const note=[rosterNote,charts.status==='rejected'?'Saved charts unavailable':'',decks.status==='rejected'?'Saved decks unavailable':''].filter(Boolean).join(' · ');
    return {scope,commands:items,note};
  },resolve:text=>window.ConsoleCommandSyntax.suggestions(text).map(runnable)});const launch=button('Commands',menu.open,'command-launch');launch.append(node('span',' · ⌘K','command-keys'));launch.title='Open Commands (⌘K or Ctrl+K)';document.querySelector('.shell-header').append(launch);}
  if(window.ConsoleAccountContext&&services.accountContext){accountControl=window.ConsoleAccountContext({host:document.querySelector('#identity'),services,node,button,inspect,facts,onChange:()=>{state.selected.clear();state.lastReport=null;route();}});window.addEventListener('beforeunload',accountControl.dispose,{once:true});}
  window.addEventListener('hashchange',route);route();
})();
