(function(){
 'use strict';
 window.ConsoleLab=ctx=>{const {host,node,button,current}=ctx;host.replaceChildren();const nav=node('nav',null,'energy-navigation'),body=node('div'),heading=node('div');nav.setAttribute('aria-label','Lab views');const simulatorStatus=node('p');simulatorStatus.setAttribute('role','status');const simulatorButton=button('Open Simulator',async()=>{if(!current()||simulatorButton.disabled)return;simulatorButton.disabled=true;try{await ctx.services.openSimulator();}catch(error){if(current())simulatorStatus.textContent='Simulator unavailable. '+String(error.message||error);}finally{if(current())simulatorButton.disabled=false;}});if(window.__BOARD_WEB__){simulatorButton.disabled=true;simulatorButton.textContent='Simulator · desktop only';}nav.append(simulatorButton);host.append(simulatorStatus);host.append(heading,nav,body);host.consoleCleanup=()=>body.consoleCleanup?.();let generation=0;const tabs={};for(const [id,label] of [['growth','Growth · AARRR'],['charts','Recorded charts'],['operations','Operations'],['lookup','Data lookup'],['network','Network'],['sound','Sound'],['trace','Sound trace']]){tabs[id]=node('a',label);tabs[id].href=id==='growth'?'#lab':'#lab/'+id;nav.append(tabs[id]);}function show(view){body.consoleCleanup?.();body.consoleCleanup=null;const token=++generation;Object.entries(tabs).forEach(([id,b])=>b.setAttribute('aria-current',id===view?'page':'false'));(view==='growth'?window.ConsoleGrowth:view==='charts'?window.ConsoleLabCharts:view==='lookup'?window.ConsoleLabLookup:view==='network'?window.ConsoleLabNetwork:view==='sound'?window.ConsoleLabSound:view==='trace'?window.ConsoleSoundTrace:window.ConsoleLabOperations)({...ctx,host:body,current:()=>current()&&generation===token});const viewHeader=body.querySelector(':scope > .workspace-header');heading.replaceChildren(...(viewHeader?[viewHeader]:[]));}show(Object.hasOwn(tabs,location.hash.split('/')[1])?location.hash.split('/')[1]:'growth');};

 function focusStage(section){
   const heading=section?.querySelector('h3');
   if(!heading)return;
   heading.tabIndex=-1;
   heading.focus();
   heading.scrollIntoView?.({block:'nearest'});
 }
 function measuredReturnWeeks(weeks,period){
   const key='retained_w'+period;
   return weeks.filter(w=>/^\d{4}-\d{2}-\d{2}$/.test(w?.week)&&
     Number.isSafeInteger(w.joined)&&w.joined>0&&Number.isSafeInteger(w[key])&&w[key]>=0&&w[key]<=w.joined)
     .sort((a,b)=>b.week.localeCompare(a.week));
 }
 function formatRate(part,total,digits=0){
   const percent=part/total*100,unit=10**-digits;
   const format=value=>(value/100).toLocaleString(undefined,{style:'percent',maximumFractionDigits:digits});
   if(part>0&&percent<unit/2)return '<'+format(unit);
   if(part<total&&percent>=100-unit/2)return '>'+format(100-unit);
   return format(percent);
 }
 function medianDelay(days){
  if(!Number.isFinite(days)||days<0)return 'Unavailable';
  if(days===0)return '0 min';
  if(days*1440<1)return '<1 min';
  const [value,unit]=days<1/24?[days*1440,'min']:days<1?[days*24,'h']:[days,'d'];
  return value.toLocaleString(undefined,{maximumFractionDigits:1})+' '+unit;
 }
 function timingCell(node,cohort,timing,reached){
   if(!timing)return node('td','Not tracked');
   if(reached==null)return node('td','Unavailable');
   if(!reached)return node('td','—');
   const timed=cohort.timed?.[timing];
   if(timed!=null&&(!Number.isSafeInteger(timed)||timed<0||timed>reached))return node('td','Unavailable');
   const cell=node('td',timed===0?'Unavailable':medianDelay(cohort[timing]));
   if(timed!=null&&timed<reached)cell.append(node('small',timed.toLocaleString()+' of '+reached.toLocaleString()+' timed'));
   return cell;
 }
 function recordedActivation(cohort,partition){
   const joined=cohort?.joined,activated=cohort?.activated;
   if(!Number.isSafeInteger(joined)||joined<0||!Number.isSafeInteger(activated)||activated<0||activated>joined)return 'Unavailable';
   if(!joined)return 'No joiners';
   if(partition?.unresolved===joined)return 'Awaiting records';
   return formatRate(activated,joined)+(partition?.unresolved?' recorded':'');
 }
 function returnCoverage(host,node,week,period,activityDays,inspect){
   if(week['retained_w'+period]===week.joined)return false;
   const roster=window.ConsoleRetentionPlayers;
   const players=roster?.read?.(week,period,activityDays);
   if(!players){
     host.append(node('small','Player-level activity coverage unavailable.','return-coverage'));return true;
   }
   const gaps=players.filter(roster.unverifiedReturn).length;
   if(!gaps)return false;
   const jump=node('button','Review coverage · '+gaps.toLocaleString()+(gaps===1?' player':' players'),'text-button return-coverage');
   jump.type='button';jump.setAttribute('aria-expanded','false');
   jump.setAttribute('aria-label','Inspect '+gaps+' with no recorded play and unverified activity coverage for week '+period+' · joined '+week.week);
   jump.onclick=()=>inspect(week,period,jump,{outcome:'unverified'});
   host.append(jump);
   return true;
 }
 function renderStages(section,node,segment,cohort,days,sections,cohortActions){
   const count=n=>Number.isSafeInteger(n)&&n>=0;
   const share=(part,total)=>count(part)&&count(total)&&total>0&&part<=total
     ?formatRate(part,total):'Unavailable';
   const weeks=Array.isArray(segment.pirate_cohorts?.weeks)?segment.pirate_cohorts.weeks:[];
   const span=days==='all'?(cohort?.from?'Joined since '+cohort.from:'All joiners in the recorded cohort'):days==='1'?'Joined in the last day':'Joined in the last '+days+' days';
   const partition=window.ConsoleGrowthActivation?.partition(cohort);
   const activationRate=recordedActivation(cohort,partition);
   let activationCaption=!cohort?.joined||activationRate==='Unavailable'?'Refined Alpha and initiated a raid':
     cohort.activated.toLocaleString()+' of '+cohort.joined.toLocaleString()+' joiners refined Alpha and initiated a raid';
   if(partition?.unresolved)activationCaption=cohort.activated.toLocaleString()+' of '+cohort.joined.toLocaleString()+' joiners have both milestones recorded · '+partition.unresolved.toLocaleString()+' unresolved';
   else if(cohort?.ledger_unread>0||cohort?.activity_unread>0)activationCaption+=' · Some play records are unread.';
   else if(cohort?.joined>0&&(!count(cohort.ledger_unread)||!count(cohort.activity_unread)))activationCaption+=' · Record coverage unknown.';
   const stages=node('ol',null,'lab-stages');
   stages.setAttribute('aria-label','Pirate metrics');
   let retentionValue,retentionCaption;
   for(const [name,value,caption] of [
     ['Acquisition',count(cohort?.joined)?cohort.joined.toLocaleString():'Unavailable',span],
     ['Activation',cohort?.joined===0?'No joiners':activationRate,activationCaption],
     ['Retention','',''],
     ['Referral',null,'Referral attribution not recorded'],
     ['Revenue',null,'Payment attribution not recorded']
   ]){
     const item=node('li'),target=sections[name];
     if(target){
       const jump=node('button',name,'growth-stage-jump');
       jump.type='button';jump.setAttribute('aria-label','View '+name.toLowerCase()+' details');
       jump.onclick=()=>focusStage(target);
       item.append(jump);
     }else{item.className='untracked-stage';item.append(node('strong',name));}
     if(value!==null)item.append(node('b',value));
     const description=node('p',caption);item.append(description);stages.append(item);
     if(name==='Retention'){retentionValue=item.querySelector('b');retentionCaption=description;}
   }
   const path=node('section',null,'growth-cohort-path');
   section.append(stages,path);
   function updateRetention(period){
     const mature=measuredReturnWeeks(weeks,period);
     path.replaceChildren();path.hidden=true;
     if(period>1&&(mature.length||growthView.pathWeek))window.ConsoleGrowthCohortPath?.({host:path,node,weeks:mature,period,
       activityDays:segment.pirate_cohorts?.activity_window_days,selected:growthView.pathWeek,
       select:date=>{cohortActions.close();growthView.pathWeek=date;showRetention(period,mature);},
       inspect:(...args)=>cohortActions.inspect(...args)});
     showRetention(period,mature);
   }
   function showRetention(period,mature){
     const key='retained_w'+period,selected=period>1&&growthView.pathWeek;
     const week=selected?mature.find(entry=>entry.week===selected):mature[0];
     if(!week){
       if(selected){
         retentionValue.textContent='Unavailable';
         retentionCaption.textContent='Week '+period+' return unavailable for joiners from '+selected+'.';
         return;
       }
       const pending=weeks.some(w=>count(w?.joined)&&w.joined>0&&w[key]===null);
       retentionValue.textContent=pending?'Not yet':'Unavailable';
       retentionCaption.textContent=pending?'The week '+period+' return window is still open for these joiners.':'Week '+period+' return among joiners';
       return;
     }
     retentionValue.textContent=share(week[key],week.joined);
     const days=((period-1)*7)+'–'+(period*7-1);
     let caption='Recorded play '+days+' days after joining · '+week[key].toLocaleString()+' of '+week.joined.toLocaleString()+' joined the week of '+week.week;
     if(week.exact===false)caption+=' (approximate)';
     if(week.ledger_unread>0||week.activity_unread>0)caption+=' · Some play records are unread.';
     else if(!count(week.ledger_unread)||!count(week.activity_unread))caption+=' · Record coverage unknown.';
     retentionCaption.textContent=caption;
     if(returnCoverage(retentionCaption,node,week,period,segment.pirate_cohorts?.activity_window_days,cohortActions.inspect))
       retentionValue.textContent+=' recorded';
   }
   updateRetention(Number(growthView.returnWeek)||2);
   return updateRetention;
 }
 function renderAcquisition(section,node,segment,windowDays,cohort,inspectPlayer,stepRecords){
   const panel=node('section',null,'growth-acquisition');
   panel.append(node('h3','Acquisition · signup sessions'));
   section.append(panel);
   renderSignupTotals(panel,node,segment,windowDays);
   renderSignupOutcomes(panel,node,cohort,windowDays,segment.pirate_cohorts?.activation_players,inspectPlayer);
   renderSignupCoverage(panel,node,segment.coverage);
   const steps=segment.signup?.steps;
   if(!Array.isArray(steps)||!steps.length)return;
   const players=window.ConsoleGrowthStepPlayers?.({node,records:stepRecords,segment,inspectPlayer});
   const detail=node('details'),table=node('table'),head=node('thead'),body=node('tbody');
   detail.append(node('summary','Signup steps · all time'));
   const heading=node('tr');
   for(const label of ['Signup step','Reached','Skipped','Dropped','Drop rate','Next step']){
     const cell=node('th',label);cell.scope='col';if(label==='Next step')cell.className='signup-next-heading';heading.append(cell);
   }
   head.append(heading);
   const count=value=>Number.isSafeInteger(value)&&value>=0;
   const format=value=>count(value)?value.toLocaleString():'—';
   const losses=[],entries=[];
   const order=node('select'),orderLabel=node('label','Order by ');
   for(const [value,label] of [['steps','Signup sequence'],['count','Most sessions dropped'],['rate','Highest drop rate']]){
     const option=node('option',label);option.value=value;order.append(option);
   }
   orderLabel.append(order);detail.append(orderLabel);
   const stepLabel=key=>String(key||'').replace(/^signup\./,'').split('.')
       .map(part=>part.replace(/_/g,' ').replace(/^./,initial=>initial.toUpperCase()).replace(/\b(faq|hr)\b/gi,word=>word.toUpperCase())).join(' · ');
   for(const step of steps){
     const label=stepLabel(step.key);
     const row=node('tr'),name=node('th',label);
     name.scope='row';
     if(step.previous==null&&step.next==null)name.append(node('small','Optional step'));
     const rate=count(step.dropped)&&count(step.reached)&&step.reached>0&&step.dropped<=step.reached
       ?formatRate(step.dropped,step.reached,1):'—';
     if(step.next&&rate!=='—'&&step.dropped>0){
       name.tabIndex=-1;
       losses.push({key:step.key,label,next:stepLabel(step.next),reached:step.reached,dropped:step.dropped,rate,name});
     }
     players?.addTo(name,step.key,label);
     const comparable=!!step.next&&rate!=='—';
     entries.push({row,count:comparable?step.dropped:null,rate:comparable?step.dropped/step.reached:null});
     const dropRate=node('td',comparable?rate:'—','signup-drop-rate');
     if(comparable){
       const bar=node('meter');
       bar.min=0;bar.max=step.reached;bar.value=step.dropped;
       bar.setAttribute('aria-hidden','true');dropRate.append(bar);
     }
     row.append(name,node('td',format(step.reached)),node('td',format(step.skipped)),node('td',format(step.dropped)),dropRate,node('td',stepLabel(step.next)||'—','signup-next-step'));
     body.append(row);
   }
   order.onchange=()=>{
     const sorted=[...entries],key=order.value;
     if(key==='count'||key==='rate')sorted.sort((a,b)=>{
       if(a[key]===null||b[key]===null)return Number(a[key]===null)-Number(b[key]===null);
       return b[key]-a[key];
     });
     body.replaceChildren(...sorted.map(entry=>entry.row));
   };
   if(losses.length){
     const summary=node('div',null,'signup-dropoff');
     function showLosses(title,rows){
       if(!rows.length)return;
       const list=node('ul');
       for(const loss of rows){
         const item=node('li');
         const transition=node('button',loss.label+' → '+loss.next,'text-button');
         transition.type='button';transition.setAttribute('aria-label','Inspect signup transition from '+loss.label+' to '+loss.next);
         transition.onclick=()=>{detail.open=true;loss.name.focus();};
         item.append(transition,document.createTextNode(' · '+format(loss.dropped)+' of '+format(loss.reached)+(loss.reached===1?' session (':' sessions (')+loss.rate+')'));
         players?.addTo(item,loss.key,loss.label);list.append(item);
       }
       summary.append(node('h4',title),list);
     }
     const most=Math.max(...losses.map(loss=>loss.dropped));
     const highest=Math.max(...losses.map(loss=>loss.dropped/loss.reached));
     const largest=losses.filter(loss=>loss.dropped===most);
     const steepest=losses.filter(loss=>loss.dropped/loss.reached===highest);
     const same=largest.length===steepest.length&&largest.every(loss=>steepest.includes(loss));
     showLosses(same?'Most signup drop-offs and highest drop rate · all time':'Most recorded signup drop-offs · all time',largest);
     if(!same)showLosses('Highest signup drop rate · all time',steepest);
     panel.append(summary);
   }
   table.append(head,body);
   const scroll=node('div',null,'table-scroll');
   scroll.tabIndex=0;scroll.setAttribute('role','region');
   scroll.setAttribute('aria-label',(segment.label||'Segment')+' signup steps');
   scroll.append(table);detail.append(scroll);panel.append(detail);
   if(players)panel.append(players.panel);
 }
 function renderSignupOutcomes(panel,node,cohort,windowDays,players,inspectPlayer){
   if(!cohort?.signup_outcomes)return;
   const {recorded,unrecorded}=cohort.signup_outcomes;
   const count=n=>Number.isSafeInteger(n)&&n>=0;
   const valid=row=>row&&[row.joined,row.activated,row.unresolved].every(count)&&row.activated+row.unresolved<=row.joined;
   if(!valid(recorded)||!valid(unrecorded)||recorded.joined+unrecorded.joined!==cohort.joined||
       recorded.activated+unrecorded.activated!==cohort.activated||recorded.joined!==cohort.tracked){
     panel.append(node('p','Activation by signup record unavailable.'));
     return;
   }
   const detail=node('details',null,'signup-outcomes');
   const period=windowDays==='all'?'all recorded joiners':windowDays==='1'?'last day':'last '+windowDays+' days';
   detail.append(node('summary','Activation by signup record · '+period));
   if(!cohort.joined){
     detail.append(node('p','No joiners in this window.'));panel.append(detail);return;
   }
   detail.append(node('p','Activation requires both refining Alpha and initiating a raid. Each rate includes every joiner in that row. Unresolved players have incomplete play records.'));
   const table=node('table'),head=node('thead'),header=node('tr'),body=node('tbody');
   const explorer=window.ConsoleGrowthActivation, rows=explorer?.cohortPlayers?.(cohort,players);
   const columns=[['joined','Joiners'],['activated','Activated'],['incomplete','Missing milestones'],['unresolved','Unresolved']];
   const groups=[{label:'Recorded',tracked:true,row:recorded},{label:'No record',tracked:false,row:unrecorded}];
   function outcome(player){
     return ['activated','unresolved'].includes(player.outcome)?player.outcome:'incomplete';
   }
   const lists=groups.map(({tracked})=>{
     const joined=rows?.filter(player=>player.signup_recorded===tracked)||[];
     return {joined,...Object.fromEntries(columns.slice(1).map(([key])=>[key,joined.filter(player=>outcome(player)===key)]))};
   });
   const available=rows && groups.every(({row},i)=>['joined','activated','unresolved'].every(key=>lists[i][key].length===row[key]));
   const roster=node('section',null,'activation-players'),choices=[];
   roster.hidden=true;
   for(const label of ['Signup record',...columns.map(([,label])=>label)]){
     const cell=node('th',label);cell.scope='col';header.append(cell);
   }
   groups.forEach(({label,tracked,row},i)=>{
     const tr=node('tr'),name=node('th',label);name.scope='row';tr.append(name);
     for(const [key,title] of columns){
       const count=key==='incomplete'?row.joined-row.activated-row.unresolved:row[key];
       const cell=node('td',count.toLocaleString());
       if(available&&count){
         const heading=title+' · '+(tracked?'with a signup record':'without a signup record');
         const choice=node('button',count.toLocaleString(),'signup-count');
         choice.type='button';choice.setAttribute('aria-label','Show players: '+heading);
         choice.setAttribute('aria-expanded','false');choices.push(choice);
         choice.onclick=()=>{
           const opening=choice.getAttribute('aria-expanded')==='false';
           choices.forEach(other=>other.setAttribute('aria-expanded',String(opening&&choice===other)));
           roster.hidden=!opening;roster.replaceChildren();
           if(!opening)return;
           const h=node('h4',heading);h.tabIndex=-1;roster.append(h);
           explorer.renderPlayers(roster,node,lists[i][key],inspectPlayer,true);
           h.focus();
         };
         cell.replaceChildren(choice);
       }
       if(key==='activated'&&row.joined){
         const rate=formatRate(row.activated,row.joined,1);
         cell.append(' ',node('small',row.unresolved===row.joined?'Awaiting records':rate+(row.unresolved?' recorded':'')));
       }
       tr.append(cell);
     }
     body.append(tr);
   });
   head.append(header);table.append(head,body);
   const scroll=node('div',null,'table-scroll');scroll.tabIndex=0;scroll.setAttribute('role','region');
   scroll.setAttribute('aria-label','Activation by signup record');scroll.append(table);detail.append(scroll,roster);
   if(!available)detail.append(node('p','A matching player breakdown is unavailable for this reading.','muted'));
   panel.append(detail);
 }
 function renderSignupCoverage(panel,node,coverage){
   const valid=row=>Number.isSafeInteger(row?.joined)&&row.joined>=0&&
     Number.isSafeInteger(row.tracked)&&row.tracked>=0&&row.tracked<=row.joined;
   const title=node('h4','Signup tracking coverage');
   panel.append(title);
   if(!valid(coverage)||!coverage.since){
     panel.append(node('p','Coverage unavailable.','muted'));return;
   }
   const fmt=n=>n.toLocaleString();
   const share=(n,total)=>formatRate(n,total,1);
   const scope='Since '+coverage.since;
   panel.append(node('p',coverage.joined?
     scope+', '+fmt(coverage.tracked)+' of '+fmt(coverage.joined)+' joiners had a recorded signup ('+share(coverage.tracked,coverage.joined)+').':
     scope+', no joiners were recorded for this segment.'));
   if(!Array.isArray(coverage.guilds)||coverage.guilds.length<2)return;
   const detail=node('details'),scroll=node('div',null,'table-scroll');
   detail.append(node('summary','Coverage by guild'));
   scroll.tabIndex=0;scroll.setAttribute('role','region');scroll.setAttribute('aria-label','Signup coverage by guild');
   const table=node('table'),head=node('thead'),labels=node('tr'),body=node('tbody');
   for(const name of ['Guild','Joiners','Tracked','Without signup record','Coverage']){
     const th=node('th',name);th.scope='col';labels.append(th);
   }
   const gap=row=>valid(row)?row.joined-row.tracked:-1;
   for(const guild of [...coverage.guilds].sort((a,b)=>gap(b)-gap(a))){
     const row=node('tr'),name=node('th',guild?.guild||'Unknown guild');name.scope='row';
     if(/^0-\d{1,9}$/.test(guild?.guild)){
       const link=node('a',guild.guild);link.href='#lab/lookup/object/'+guild.guild;name.replaceChildren(link);
     }
     const values=valid(guild)?[fmt(guild.joined),fmt(guild.tracked),fmt(gap(guild)),guild.joined?share(guild.tracked,guild.joined):'No joiners']:
       ['—','—','—','Unavailable'];
     row.append(name,...values.map(value=>node('td',value)));body.append(row);
   }
   head.append(labels);table.append(head,body);scroll.append(table);detail.append(scroll);panel.append(detail);
 }
 function renderSignupTotals(panel,node,segment,windowDays){
   const server=segment.pirate_server;
   if(!server){
     panel.append(node('p','Signup session counts are unavailable for this segment.','muted'));
     return;
   }
   const count=n=>Number.isSafeInteger(n)&&n>=0;
   const hasReading=row=>row && (count(row.started)||count(row.signed_up));
   const all=windowDays==='all';
   let reading=all?server.all:server.windows?.find(w=>String(w.days)===windowDays);
   let scope=all?'All recorded sessions for this signup version':
     windowDays==='1'?'Last day':'Last '+windowDays+' days';
   if(!hasReading(reading)){
     const prior=server.prior;
     if(all||!prior?.day||!hasReading(prior)){
       panel.append(node('p',scope+' · No reading available.','muted'));return;
     }
     panel.append(node('p',scope+' · Full window unavailable.'));
     reading=prior;scope='Change since '+prior.day;
   }
   panel.append(node('p',scope+(server.version?' · '+server.version:''),'muted'));
   const totals=node('dl',null,'energy-readings');
   for(const [label,value] of [['Signup starts',reading.started],['Completed signups',reading.signed_up]]){
     const pair=node('div');
     pair.append(node('dt',label),node('dd',count(value)?value.toLocaleString():'Unavailable'));
     totals.append(pair);
   }
   panel.append(totals);
   if(segment.shared_server)panel.append(node('p','This server records signups across '+segment.shared_server.guilds+' guilds. Individual guild totals are unavailable.'));
   panel.append(node('p','Starts and completions count events in this period. A session can start in one period and finish in another.','muted'));
 }
 function renderInactivePlayers(section,node,reading){
   if(!reading)return;
   const count=n=>Number.isSafeInteger(n)&&n>=0;
   section.append(node('h3','Inactivity by milestone'));
   if(!count(reading.days)||!reading.days||!count(reading.left)||!count(reading.players)||reading.left>reading.players){
     section.append(node('p','Inactivity counts unavailable.'));
     return;
   }
   section.append(node('p',reading.left.toLocaleString()+' of '+reading.players.toLocaleString()+
     ' players across all join dates have no recorded action in the last '+reading.days+' days.'));
   if(!reading.left)return;
   const groups=[
     ['never_acted','No action recorded'],['acted_only','Acted only'],['mined_only','Mined only'],
     ['refined_no_raid','Refined without a recorded raid'],['raided_no_refine','Raided without recorded refinement'],
     ['activated','Activated'],['not_read','Milestone unread']
   ].filter(([key])=>count(reading.furthest?.[key])&&reading.furthest[key]>0)
     .sort(([a],[b])=>reading.furthest[b]-reading.furthest[a]);
   if(!groups.length){section.append(node('p','Milestone breakdown unavailable.'));return;}
   const label=node('label','Last recorded milestone '),select=node('select'),records=node('div');
   for(const [key,title] of groups){
     const option=node('option',title+' · '+reading.furthest[key].toLocaleString());
     option.value=key;select.append(option);
   }
   function show(){
     const key=select.value,total=reading.furthest[key],players=reading.who?.[key];
     records.replaceChildren();
     if(!Array.isArray(players)||!players.length){records.append(node('p','Player list unavailable.'));return;}
     const detail=node('details'),list=node('ul');
     detail.append(node('summary','View players · '+players.length.toLocaleString()+' of '+total.toLocaleString()+' listed'));
     for(const player of players){
       const item=node('li'),id=player.player_id;
       const name=[player.name,id].filter(Boolean).join(' · ')||'Unnamed player';
       if(/^1-\d{1,9}$/.test(id)){
         const link=node('a',name);link.href='#lab/lookup/object/'+id;item.append(link);
       }else item.textContent=name;
       list.append(item);
     }
     detail.append(list);records.append(detail);
   }
   label.append(select);section.append(label,records);select.onchange=show;show();
 }
 function renderActivePlayers(section,node,segment){
   const active=segment.active_users;
   section.append(node('h3','Recently active players'));
   if(!active){
     section.append(node('p','Active player counts unavailable.'));
     return;
   }
   section.append(node('p','Players in this segment who have activated and acted within each period, regardless of when they joined.','muted'));
   const totals=node('dl',null,'energy-readings');
   const count=n=>Number.isSafeInteger(n)&&n>=0;
   for(const [key,label] of [['1','Last 24 hours'],['7','Last 7 days'],['30','Last 30 days']]){
     const value=active.within?.[key],pair=node('div');
     pair.append(node('dt',label),node('dd',count(value)?value.toLocaleString():'Unavailable'));
     totals.append(pair);
   }
   section.append(totals);
   if(!Array.isArray(active.players)||!active.players.length)return;
   const detail=node('details'),players=active.players,listed=players.length.toLocaleString();
   detail.append(node('summary','Players active in the last 30 days · '+listed+' listed'));
   if(count(active.total)&&active.total>players.length)
     detail.append(node('p','Showing '+listed+' of '+active.total.toLocaleString()+', ranked by days played.','muted'));
   const search=node('input');search.type='search';search.placeholder='Player name or ID';
   search.setAttribute('aria-label','Find a listed active player');
   const scroll=node('div',null,'table-scroll');scroll.tabIndex=0;
   scroll.setAttribute('role','region');scroll.setAttribute('aria-label','Recently active players');
   const table=node('table'),head=node('thead'),header=node('tr'),body=node('tbody');
   for(const label of ['Player','Days played in 30','Last action (UTC)']){
     const cell=node('th',label);cell.scope='col';header.append(cell);
   }
   head.append(header);table.append(head,body);scroll.append(table);detail.append(search,scroll);section.append(detail);
   function draw(){
     body.replaceChildren();
     const query=search.value.trim().toLowerCase();
     for(const player of players){
       if(!(String(player.name||'')+' '+String(player.player_id||'')).toLowerCase().includes(query))continue;
       const row=node('tr'),who=node('th');who.scope='row';
       const id=player.player_id,validId=/^1-\d{1,9}$/.test(id);
       const label=node(validId?'a':'span',player.name||id||'Unavailable');
       if(validId)label.href='#lab/lookup/object/'+id;
       who.append(label);
       if(player.name && id && player.name!==id)who.append(node('small',id));
       const date=new Date(player.last_ms),timestamp=Number.isSafeInteger(player.last_ms)&&Number.isFinite(date.getTime());
       row.append(who,node('td',count(player.played_30)&&player.played_30<=30?String(player.played_30):'Unavailable'),
         node('td',timestamp?date.toISOString().slice(0,16).replace('T',' '):'Unavailable'));
       body.append(row);
     }
     if(!body.rows.length){const row=node('tr'),message=node('td','No listed player matches this search.');message.colSpan=3;row.append(message);body.append(row);}
   }
   detail.ontoggle=()=>{if(detail.open)draw();};
   search.oninput=draw;
 }
 function compareReturnWeeks(host,node,weeks,period,activityDays,inspectWeek){
   host.replaceChildren();
   const key='retained_w'+period;
   const [recent,prior]=measuredReturnWeeks(weeks,period);
   if(!prior||Date.parse(recent.week)-Date.parse(prior.week)!==7*86400000)return;
   const rate=w=>100*w[key]/w.joined;
   const format=n=>n.toLocaleString(undefined,{maximumFractionDigits:1});
   const delta=rate(recent)-rate(prior);
   const change=delta===0?'No change':(delta>0?'Up ':'Down ')+(Math.abs(delta)<0.1?'less than 0.1':format(Math.abs(delta)))+' percentage '+(format(Math.abs(delta))==='1'?'point':'points');
   host.append(node('h4','Week '+period+' recorded return · '+change));
   for(const w of [recent,prior]){
     const counts=w[key].toLocaleString()+' of '+w.joined.toLocaleString()+' returned';
     const line=node('p'),reading=' · '+format(rate(w))+'% · '+counts+(w.exact===false?' · Approximate join week':'');
     if(Array.isArray(w.players)&&window.ConsoleRetentionPlayers){
       const inspect=node('button',w.week,'text-button');inspect.type='button';
       inspect.setAttribute('aria-label','Inspect joiners from '+w.week+' for return week '+period);
       inspect.setAttribute('aria-expanded','false');
       inspect.onclick=()=>inspectWeek(w,period,inspect);
       line.append(inspect,document.createTextNode(reading));
     }else line.textContent=w.week+reading;
     host.append(line);
     returnCoverage(line,node,w,period,activityDays,inspectWeek);
   }
   if([recent,prior].some(w=>w.ledger_unread!==0||w.activity_unread!==0))
     host.append(node('p','Record coverage is incomplete or unknown for this comparison.','muted'));
 }
 function renderRetention(section,node,segment,updateStage,inspectPlayer){
   const cohorts=segment.pirate_cohorts;
   section.append(node('h3','Retention by join week'));
   if(!Array.isArray(cohorts?.weeks)){
     section.append(node('p','Retention cohorts unavailable.'));
     return;
   }
   if(!cohorts.weeks.length){
     section.append(node('p','No join-week cohorts returned.'));
     return;
   }
   section.append(node('p','Each cell counts joiners who played during that week after joining. A week appears once the return window has closed for the entire cohort.'));
   const scroll=node('div',null,'table-scroll');
   scroll.tabIndex=0;
   scroll.setAttribute('role','region');
   scroll.setAttribute('aria-label',(segment.label||'Segment')+' retention cohorts');
   const table=node('table',null,'retention-cohorts'),head=node('thead'),header=node('tr'),body=node('tbody');
   const periods=[1,2,3,4,5,6,7,8];
   const periodFilter=node('label','Return window '),period=node('select');
   for(const n of [0,...periods]){
     const option=node('option',n?'Week '+n+' · days '+((n-1)*7)+'–'+(n*7-1):'All eight weeks');
     option.value=String(n);period.append(option);
   }
   const comparison=node('div'),players=node('section',null,'retention-players');
   players.hidden=true;
   const cellsByWeek=new Map();
   let activeCell,activeTrigger;
   function closePlayers(){
     if(activeCell)activeCell.setAttribute('aria-expanded','false');
     if(activeTrigger)activeTrigger.setAttribute('aria-expanded','false');
     activeCell=null;activeTrigger=null;players.hidden=true;players.replaceChildren();
   }
   function inspectWeek(week,n,trigger,initialFilter){
     const wasOpen=activeTrigger===trigger;closePlayers();if(wasOpen)return;
     activeCell=cellsByWeek.get(week)?.get(n);activeCell?.setAttribute('aria-expanded','true');
     activeTrigger=trigger;trigger.setAttribute('aria-expanded','true');
     window.ConsoleRetentionPlayers({host:players,node,week,period:n,segment:segment.label||segment.key||'Players',
       trigger,close:closePlayers,activityDays:cohorts.activity_window_days,inspectPlayer,initialFilter});
   }
   periodFilter.append(period);section.append(periodFilter,comparison);
   period.value=growthView.returnWeek;
   function applyReturnWeek(){
     const selected=Number(period.value);
     compareReturnWeeks(comparison,node,cohorts.weeks,selected||2,cohorts.activity_window_days,inspectWeek);
     for(const cell of table.querySelectorAll('[data-return-week]'))
       cell.hidden=selected!==0 && Number(cell.dataset.returnWeek)!==selected;
   }
   period.onchange=()=>{
     closePlayers();growthView.returnWeek=period.value;
     if(period.value==='1')growthView.pathWeek=null;
     updateStage(Number(period.value)||2);
     applyReturnWeek();
   };
   for(const label of ['Join week (UTC)','Joiners','Activated',...periods.map(n=>'Week '+n),'Unread records']){
     const th=node('th',label);th.scope='col';
     if(label.startsWith('Week '))th.dataset.returnWeek=label.slice(5);
     header.append(th);
   }
   head.append(header);
   const count=n=>Number.isSafeInteger(n)&&n>=0;
   for(const week of cohorts.weeks){
     const row=node('tr'),date=node('th',week.week||'Unavailable');
     date.scope='row';
     if(week.exact===false)date.append(node('small','Approximate'));
     row.append(date,node('td',count(week.joined)?week.joined.toLocaleString():'Unavailable'));
     const activated=count(week.activated)&&count(week.joined)&&week.activated<=week.joined;
     row.append(node('td',activated?week.activated.toLocaleString()+' / '+week.joined.toLocaleString():'Unavailable'));
     for(const n of periods){
       const value=week['retained_w'+n],cell=node('td');
       cell.dataset.returnWeek=String(n);
       if(value===null)cell.textContent='Not yet';
       else if(!count(value)||!count(week.joined)||value>week.joined)cell.textContent='Unavailable';
       else if(week.joined===0)cell.textContent='No joiners';
       else{
         const rate=value/week.joined*100;
         const percentage=node('strong',formatRate(value,week.joined)),number=node('small',value.toLocaleString()+' / '+week.joined.toLocaleString());
         if(Array.isArray(week.players)&&window.ConsoleRetentionPlayers){
           const open=node('button',null,'text-button');
           open.type='button';open.setAttribute('aria-expanded','false');
           open.setAttribute('aria-label','Inspect week '+n+' return for '+week.week+' · '+value+' of '+week.joined);
           if(!cellsByWeek.has(week))cellsByWeek.set(week,new Map());
           cellsByWeek.get(week).set(n,open);
           open.onclick=()=>inspectWeek(week,n,open);
           open.append(percentage,number);cell.append(open);
         }else cell.append(percentage,number);
         cell.style.setProperty('--retention-fill',rate+'%');
         cell.className='retention-reading';
       }
       row.append(cell);
     }
     const gaps=node('td');
     for(const [label,key] of [['Ledger','ledger_unread'],['Activity','activity_unread']])
       gaps.append(node('small',label+' '+(count(week[key])?week[key]:'unavailable')));
     row.append(gaps);body.append(row);
   }
   table.append(head,body);
   applyReturnWeek();
   scroll.append(table);section.append(scroll,players);
   if(cohorts.played_since)section.append(node('p','Latest activity reads begin on '+cohorts.played_since+' across this segment. Earlier play can come from saved activity, the ledger or raid history.','muted'));
   return {inspectWeek,closePlayers};
 }
 function compareCohorts({host,node,button,segments,compare,windowDays,selected,show,openRetention,ordering,setOrdering}){
   const training=compare==='tutorial';
   const title=node('h2',training?'Combat Training outcomes':'Compare join cohorts');
   const period=windowDays==='all'?'All recorded joiners':windowDays==='1'?'Joined in the last day':'Joined in the last '+windowDays+' days';
   host.append(title,node('p',period+' · Activation is measured through the latest reading.','muted'));
   const scroll=node('div',null,'table-scroll'),table=node('table'),header=node('thead'),line=node('tr'),body=node('tbody');
   scroll.tabIndex=0;scroll.setAttribute('role','region');scroll.setAttribute('aria-label','Join cohort comparison');
   for(const label of [training?'Training outcome':'Segment','Joiners','Activated','Activation rate','Without recorded activation','Median to activation','Unread records']){
     const th=node('th',label);th.scope='col';line.append(th);
   }
   header.append(line);
   const sortLabel=node('label','Order cohorts by '),sort=node('select');
   for(const [value,label] of [['source','Reported order'],['gap','Most without recorded activation'],['incomplete','Most confirmed incomplete'],['rate','Lowest activation rate']]){
     const option=node('option',label);option.value=value;sort.append(option);
   }
   if(training)host.append(node('p','Groups reflect all recorded training runs. Players with no training record may have joined before tracking began or through the API.','muted'));
   sort.value=ordering;sortLabel.append(sort);host.append(sortLabel);
   const retentionLink=button('',openRetention,'text-button');
   function setRetentionTarget(segment){
     retentionLink.hidden=!segment?.pirate_cohorts?.weeks?.length;
     retentionLink.textContent=segment?'View retention for '+(segment.label||segment.key||'players'):'View retention';
   }
   setRetentionTarget(selected);
   const selectors=[],ranked=[];
   const count=value=>Number.isSafeInteger(value)&&value>=0;
   segments.forEach((segment,index)=>{
     const label=segment.label||segment.key||'Players';
     const cohort=segment.pirate_cohorts?.windows?.find(w=>String(w.days)===windowDays);
     const row=node('tr'),name=node('th');name.scope='row';
     function selectSegment(outcome){
       selectors.forEach((control,i)=>control.setAttribute('aria-pressed',String(i===index)));
       show(segment,outcome);
       setRetentionTarget(segment);
     }
     const select=button(label,()=>selectSegment(),'text-button');
     select.setAttribute('aria-label','Show details for '+label);
     select.setAttribute('aria-pressed',String(segment===selected));
     selectors.push(select);name.append(select);
     const joined=cohort?.joined,activated=cohort?.activated;
     const valid=count(joined)&&count(activated)&&activated<=joined;
     const gap=valid?joined-activated:null;
     const partition=window.ConsoleGrowthActivation?.partition(cohort);
     const rateCell=node('td',recordedActivation(cohort,partition));
     const missing=node('td',gap===null?'Unavailable':gap.toLocaleString());
     if(partition&&gap){
       missing.append(node('small',partition.incomplete.toLocaleString()+' confirmed incomplete'));
       if(partition.unresolved){
         const open=button(partition.unresolved.toLocaleString()+' unresolved',()=>selectSegment('unresolved'),'text-button');
         open.setAttribute('aria-label','Inspect unresolved activation for '+label);
         missing.append(open);
       }
     }else if(gap>0)missing.append(node('small','Breakdown unavailable'));

     if(valid&&joined>0&&partition?.unresolved!==joined){
       const meter=node('meter');
       meter.min=0;meter.max=joined;meter.value=activated;
       meter.setAttribute('aria-hidden','true');
       rateCell.append(meter);
     }
     row.append(name,node('td',count(joined)?joined.toLocaleString():'Unavailable'),
       node('td',valid?activated.toLocaleString():'Unavailable'),
       rateCell,missing,timingCell(node,cohort,'days_to_activate',valid?activated:null));
     const gaps=node('td');
     for(const [source,key] of [['Ledger','ledger_unread'],['Activity','activity_unread']]){
       const value=cohort?.[key];
       gaps.append(node('small',source+' '+(count(value)?value.toLocaleString():'unavailable')));
     }
     row.append(gaps);
     ranked.push({row,index,gap,incomplete:partition?.incomplete??null,rate:valid&&joined>0&&partition?.unresolved!==joined?activated/joined:null});
   });
   function orderRows(){
     const key=sort.value;
     const ordered=ranked.slice().sort((a,b)=>{
       if(key==='source')return a.index-b.index;
       if(a[key]===null||b[key]===null)return Number(a[key]===null)-Number(b[key]===null)||a.index-b.index;
       return (key==='rate'?a.rate-b.rate:b[key]-a[key])||a.index-b.index;
     });
     body.append(...ordered.map(item=>item.row));
   }
   orderRows();
   sort.onchange=()=>{setOrdering(sort.value);orderRows();};
   table.className='growth-comparison';table.append(header,body);scroll.append(table);host.append(scroll,retentionLink);
 }
 const growthHistoryPreferences={global:{},segment:{}};
 const growthView={filters:{guild:null,compare:null,replicants:false},period:'7',returnWeek:'0',ordering:'source',segment:null};
 window.ConsoleGrowth=({host,services,node,button,current,inspect,facts})=>{
  const copied=location.hash.startsWith('#lab/growth/view/');
  const restored=copied&&window.ConsoleCommandSyntax?.growthRoute(location.hash);
  if(copied&&!restored){const back=node('a','Open growth telemetry');back.href='#lab';host.replaceChildren(node('h1','Lab'),node('p','Invalid growth view.'),back);return;}
  const historyScope=f=>!f.guild&&!f.interface&&!f.activity&&!f.replicants&&!f.compare&&!f.include_excluded;
  if(restored){
    const {history,...view}=restored;
    Object.assign(growthView,{retentionComparison:null,pathWeek:null},view);
    growthHistoryPreferences[historyScope(view.filters)?'global':'segment']=history||{};
  }
  let requestedSegment=restored?.segment,focusComparison=Boolean(restored?.retentionComparison);
  host.replaceChildren();
  let serial=0;
  const heading=node('header',null,'workspace-header'),intro=node('div');
  intro.append(node('h1','Lab'),node('p','Growth telemetry · AARRR','muted'));
  heading.append(intro,button('Refresh',()=>load(true)));
  const controls=node('form',null,'actions'),guild=node('input'),compare=node('select');
  guild.placeholder='All guilds · or enter 0-…';
  guild.setAttribute('aria-label','Guild filter');
  compare.setAttribute('aria-label','Comparison');
  for(const [value,label] of [
    ['','Combined'],['tutorial','Compare Combat Training outcomes'],['interface','Compare interfaces'],
    ['guild','Compare guilds'],['replicant','Compare players / Replicants']
  ]){
    const option=node('option',label);option.value=value;compare.append(option);
  }
  const replicants=node('input'),repLabel=node('label','Include Replicants ');
  replicants.type='checkbox';repLabel.append(replicants);
  const submit=button('Apply filters',()=>{});submit.type='submit';
  const period=node('select');
  period.setAttribute('aria-label','Join cohort window');
  for(const [value,label] of [
    ['1','Joined in last day'],['7','Joined in last 7 days'],['30','Joined in last 30 days'],['all','All recorded joiners']
  ]){
    const option=node('option',label);option.value=value;period.append(option);
  }
  period.value=growthView.period;
  guild.value=growthView.filters.guild||'';
  compare.value=growthView.filters.compare||'';
  replicants.checked=growthView.filters.replicants;
  controls.append(guild,compare,period,repLabel,submit);
  const results=node('section'),refreshStatus=node('p',null,'muted');
  refreshStatus.setAttribute('role','status');refreshStatus.hidden=true;
  host.append(heading,controls,refreshStatus,results);
  const pendingFilters=node('span','Filters have unapplied changes.','muted');
  pendingFilters.hidden=true;controls.append(pendingFilters);
  const feedback=node('span');feedback.setAttribute('role','status');
  const copy=button('Copy view for ⌘K',async()=>{
    const {filters,period,returnWeek,ordering,segment}=growthView;
    let hash='#lab/growth/view/'+[filters.guild||'all',filters.compare||'combined',filters.replicants?'everyone':'players',period,returnWeek,ordering,encodeURIComponent(segment)].join('/');
    const prefs=growthHistoryPreferences[historyScope(filters)?'global':'segment'];
    if(prefs.range||prefs.keys){
      const keys=prefs.keys||['new','activations'];
      hash+='/history/'+(prefs.range||'30')+'/'+(prefs.shared?'shared':'separate')+'/'+(keys.join(',')||'none');
    }
    const match=growthView.retentionComparison;
    if(match)hash+='/retention/'+match.week+'/'+match.period;
    if(growthView.pathWeek)hash+='/cohort/'+growthView.pathWeek;
    if(!window.ConsoleCommandSyntax?.growthRoute(hash)){feedback.textContent='This view could not be copied.';return;}
    const command='Open growth view '+hash;
    try{await navigator.clipboard.writeText(command);if(current())feedback.textContent='Growth view copied. Paste it in ⌘K.';}
    catch{if(current())feedback.textContent=command;}
  });
  copy.type='button';controls.append(copy,feedback);
  const formFilters=()=>({guild:guild.value.trim()||null,compare:compare.value||null,replicants:replicants.checked});
  controls.oninput=()=>{
    const draft=formFilters();
    pendingFilters.hidden=Object.keys(draft).every(key=>draft[key]===growthView.filters[key]);
  };
  controls.onsubmit=e=>{
    e.preventDefault();
    const next=formFilters();
    pendingFilters.hidden=true;
    if(Object.keys(next).some(key=>growthView.filters[key]!==next[key])){growthView.segment=null;growthView.retentionComparison=null;growthView.pathWeek=null;}
    requestedSegment=null;growthView.filters=next;
    load(false);
  };
  const number=v=>v==null||!Number.isFinite(Number(v))?'Unavailable':Number(v).toLocaleString();
  let reading=null,readingFilters=null;
  let requestedStage=/^#lab\/growth\/(acquisition|activation|retention)$/.exec(location.hash)?.[1];
  period.onchange=()=>{growthView.period=period.value;if(reading&&current())renderReading(reading);};
  async function load(fresh){
    const token=++serial,filters=growthView.filters;
    const retain=reading&&Object.keys({...readingFilters,...filters}).every(key=>filters[key]===readingFilters[key]);
    feedback.textContent='';
    refreshStatus.hidden=!retain;
    refreshStatus.textContent=retain?'Refreshing growth telemetry…':'';
    if(!retain){
      reading=null;readingFilters=null;copy.disabled=true;
      intro.querySelector('p').textContent='Growth telemetry · AARRR';
      results.replaceChildren(node('p','Reading growth telemetry…'));
    }
    try{
      const data=await services.growthTelemetry(filters,fresh);
      if(!current()||token!==serial)return;
      if(!Array.isArray(data?.segments))throw Error('Telemetry segments were not returned.');
      refreshStatus.hidden=true;refreshStatus.textContent='';copy.disabled=true;
      reading=data;readingFilters={...filters};renderReading(data);
    }catch(error){
      if(!current()||token!==serial)return;
      if(retain)refreshStatus.textContent='Refresh failed. Showing the previous reading. '+String(error.message||error);
      else results.replaceChildren(node('p','Growth telemetry unavailable. '+(error.message||error)),button('Retry',()=>load(true)));
    }
  }
  function renderReading(data){
   const windowDays=period.value;
   results.replaceChildren();
   intro.querySelector('p').textContent='Growth telemetry · '+(data.generated_ms?new Date(data.generated_ms).toLocaleString():'Read time unavailable');
   if(!data.segments.length){results.append(node('p','No segments returned for these filters.'));return;}
   const section=node('section',null,'lab-segment'),overview=node('div'),comparison=node('div'),detail=node('div');
   section.append(overview,comparison,detail);results.append(section);
   let retentionSection;
   const inspectPlayer=inspect&&window.ConsolePlayerOverview?(player,name)=>inspect(name||player,(body,visible)=>{
     const full=node('a','Open full Lab record');full.href='#lab/lookup/object/'+player;
     const overview=node('section');body.append(full,overview);
     window.ConsolePlayerOverview({host:overview,player,services,node,button,inspect,facts,current:()=>current()&&visible()});
   }):null;
   function show(segment,outcome){
     requestedSegment=null;
     growthView.segment=segment.key??segment.label;
     copy.disabled=!growthView.segment;
     feedback.textContent='';
     overview.replaceChildren(node('h2',segment.label||segment.key||'Players'));
     const cohort=segment.pirate_cohorts?.windows?.find(w=>String(w.days)===windowDays);
     const acquisition=node('div'),activation=node('section'),retention=node('section');
     retentionSection=retention;
     let cohortRoster;
     const updateRetentionStage=renderStages(overview,node,segment,cohort,windowDays,
       {Acquisition:acquisition,Activation:activation,Retention:retention},{inspect:(...args)=>cohortRoster?.inspectWeek(...args),close:()=>cohortRoster?.closePlayers()});
     const combined=data.segments.length===1&&!growthView.filters.compare&&!data.filters?.compare;
     const stepRecords=segment.step_players??(combined?data.stopped:null);
     window.ConsoleGrowthTraining?.({host:overview,node,segment,idleHours:data.idle_hours,version:data.version,stepRecords,inspectPlayer});
     renderAcquisition(acquisition,node,segment,windowDays,cohort,inspectPlayer,stepRecords);
     activation.append(node('h3','Activation · '+(windowDays==='all'?'all recorded joiners':windowDays==='1'?'joined in the last day':'joined in the last '+windowDays+' days')));
     if(cohort?.from)activation.append(node('p','Join dates from '+cohort.from,'muted'));
     if(cohort){
       const reading=recordedActivation(cohort,window.ConsoleGrowthActivation?.partition(cohort));
       const counts=reading!=='Unavailable'&&cohort.joined>0?' · '+number(cohort.activated)+' / '+number(cohort.joined):'';
       activation.append(node('p','Activation: '+reading+counts+'. Players can activate any time after joining.'));
       const unread=['ledger','activity'].map(source=>{
         const value=cohort[source+'_unread'];
         return source+' '+(Number.isSafeInteger(value)&&value>=0?number(value):'unavailable');
       });
       if(cohort.ledger_unread!==0||cohort.activity_unread!==0)activation.append(node('p','Unread records · '+unread.join(' · '),'muted'));
       if(window.ConsoleGrowthActivation)window.ConsoleGrowthActivation({host:activation,node,cohort,inspectPlayer,players:segment.pirate_cohorts.activation_players,weeks:Array.isArray(segment.pirate_cohorts.weeks)?segment.pirate_cohorts.weeks:[]});
     }else activation.append(node('p','Join-cohort counts unavailable.'));
     cohortRoster=renderRetention(retention,node,segment,updateRetentionStage,inspectPlayer);
     renderInactivePlayers(retention,node,segment.left);
     renderActivePlayers(retention,node,segment);
     const trend=node('section');
     const globalHistory=[growthView.filters,data.filters||{}].every(historyScope);
     window.ConsoleGrowthTrend?.({host:trend,node,segment,generatedMs:data.generated_ms,history:data.history_series,scopeIsGlobal:globalHistory,preferences:globalHistory?growthHistoryPreferences.global:growthHistoryPreferences.segment});
     detail.replaceChildren(trend,acquisition,activation,retention);
     if(outcome==='unresolved'){
       const choice=activation.querySelector('[data-outcome="unresolved"]');
       if(choice){choice.click();choice.focus();choice.scrollIntoView?.({block:'nearest'});}
     }
     if(requestedStage){
       focusStage({acquisition,activation,retention}[requestedStage]);
       requestedStage=null;
     }
   }
   const segments=growthView.filters.compare==='tutorial'?data.segments.map(segment=>
     ({...segment,label:window.ConsoleCommandSyntax?.trainingLabel?.(segment.key)??segment.label})):data.segments;
   const selected=segments.find(segment=>(segment.key??segment.label)===growthView.segment)||(requestedSegment?null:segments[0]);
   if(segments.length>1)compareCohorts({host:comparison,node,button,segments,compare:growthView.filters.compare,windowDays,selected,show,openRetention:()=>focusStage(retentionSection),ordering:growthView.ordering,setOrdering:value=>{growthView.ordering=value;}});
   if(growthView.filters.compare&&(segments.length>1||growthView.retentionComparison)){
     window.ConsoleGrowthReturnComparison?.({host:comparison,node,segments,inspectPlayer,compare:growthView.filters.compare,focus:focusComparison,selection:growthView.retentionComparison,
       save:value=>{growthView.retentionComparison=value;}});
     focusComparison=false;
   }
   if(selected)show(selected);
   else{
     overview.append(node('p','Cohort '+requestedSegment+' is unavailable in this reading.'));
     if(segments.length===1)overview.append(button('View '+(segments[0].label||segments[0].key),()=>show(segments[0])));
   }
  }
  load(false);
 };
 window.ConsoleGrowth.formatRate=formatRate;
 window.ConsoleGrowth.timingCell=timingCell;
})();
