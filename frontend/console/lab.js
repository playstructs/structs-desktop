(function(){
 'use strict';
 window.ConsoleLab=ctx=>{const {host,node,button,current}=ctx;host.replaceChildren();const nav=node('nav',null,'energy-navigation'),body=node('div'),heading=node('div');nav.setAttribute('aria-label','Lab views');const simulatorStatus=node('p');simulatorStatus.setAttribute('role','status');const simulatorButton=button('Open Simulator',async()=>{if(!current()||simulatorButton.disabled)return;simulatorButton.disabled=true;try{await ctx.services.openSimulator();}catch(error){if(current())simulatorStatus.textContent='Simulator unavailable. '+String(error.message||error);}finally{if(current())simulatorButton.disabled=false;}});if(window.__BOARD_WEB__){simulatorButton.disabled=true;simulatorButton.textContent='Simulator · desktop only';}nav.append(simulatorButton);host.append(simulatorStatus);host.append(heading,nav,body);host.consoleCleanup=()=>body.consoleCleanup?.();let generation=0;const tabs={};for(const [id,label] of [['growth','Growth · AARRR'],['charts','Recorded charts'],['operations','Operations'],['lookup','Data lookup'],['network','Network'],['sound','Sound'],['trace','Sound trace']]){tabs[id]=node('a',label);tabs[id].href=id==='growth'?'#lab':'#lab/'+id;nav.append(tabs[id]);}function show(view){body.consoleCleanup?.();body.consoleCleanup=null;const token=++generation;Object.entries(tabs).forEach(([id,b])=>b.setAttribute('aria-current',id===view?'page':'false'));(view==='growth'?window.ConsoleGrowth:view==='charts'?window.ConsoleLabCharts:view==='lookup'?window.ConsoleLabLookup:view==='network'?window.ConsoleLabNetwork:view==='sound'?window.ConsoleLabSound:view==='trace'?window.ConsoleSoundTrace:window.ConsoleLabOperations)({...ctx,host:body,current:()=>current()&&generation===token});const viewHeader=body.querySelector(':scope > .workspace-header');heading.replaceChildren(...(viewHeader?[viewHeader]:[]));}show(Object.hasOwn(tabs,location.hash.split('/')[1])?location.hash.split('/')[1]:'growth');};

 function renderRetention(section,node,segment){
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
   section.append(node('p','Each cell shows how many joiners played during that week after joining.'));
   const scroll=node('div',null,'table-scroll');
   scroll.tabIndex=0;
   scroll.setAttribute('role','region');
   scroll.setAttribute('aria-label',(segment.label||'Segment')+' retention cohorts');
   const table=node('table',null,'retention-cohorts'),head=node('thead'),header=node('tr'),body=node('tbody');
   const periods=[1,2,3,4,5,6,7,8];
   for(const label of ['Join week (UTC)','Joiners','Activated',...periods.map(n=>'Week '+n),'Unread records']){
     const th=node('th',label);th.scope='col';header.append(th);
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
       if(value===null)cell.textContent='Not yet';
       else if(!count(value)||!count(week.joined)||value>week.joined)cell.textContent='Unavailable';
       else if(week.joined===0)cell.textContent='No joiners';
       else{
         const rate=Math.round(value/week.joined*100);
         cell.append(node('strong',rate+'%'),node('small',value.toLocaleString()+' / '+week.joined.toLocaleString()));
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
   table.append(head,body);scroll.append(table);section.append(scroll);
   if(cohorts.played_since)section.append(node('p','Before '+cohorts.played_since+', play counts only mining, refining and raids.','muted'));
 }
 window.ConsoleGrowth=({host,services,node,button,current})=>{
  host.replaceChildren();let serial=0;const heading=node('header',null,'workspace-header'),intro=node('div');intro.append(node('h1','Lab'),node('p','Growth telemetry · AARRR','muted'));heading.append(intro,button('Refresh',()=>load(true)));const controls=node('form',null,'actions'),guild=node('input'),compare=node('select'),replicants=node('input'),period=node('select'),repLabel=node('label','Include Replicants ');guild.placeholder='All guilds · or enter 0-…';guild.setAttribute('aria-label','Guild filter');for(const [value,label] of [['','Combined'],['interface','Compare interfaces'],['guild','Compare guilds'],['replicant','Compare players / Replicants']]){const o=node('option',label);o.value=value;compare.append(o);}compare.setAttribute('aria-label','Comparison');replicants.type='checkbox';repLabel.append(replicants);const submit=button('Apply filters',()=>{});submit.type='submit';period.setAttribute('aria-label','Join cohort window');for(const [value,label] of [['1','Joined in last day'],['7','Joined in last 7 days'],['30','Joined in last 30 days'],['all','All recorded joiners']]){const option=node('option',label);option.value=value;period.append(option);}period.value='7';controls.append(guild,compare,period,repLabel,submit);const results=node('section');host.append(heading,controls,results);controls.onsubmit=e=>{e.preventDefault();load(false);};
  const number=v=>v==null||!Number.isFinite(Number(v))?'Unavailable':Number(v).toLocaleString();
  function rate(value,total){return value==null?'Not yet / unavailable':!total?'—':Math.round(value/total*100)+'% · '+number(value)+' / '+number(total);}
  async function load(fresh){const token=++serial,windowDays=period.value,filters={guild:guild.value.trim()||null,compare:compare.value||null,replicants:replicants.checked};results.replaceChildren(node('p','Reading growth telemetry…'));try{const data=await services.growthTelemetry(filters,fresh);if(!current()||token!==serial)return;if(!Array.isArray(data?.segments))throw Error('Telemetry segments were not returned.');results.replaceChildren();intro.querySelector('p').textContent='Growth telemetry · '+(data.generated_ms?new Date(data.generated_ms).toLocaleString():'Read time unavailable');
   const stages=node('ol',null,'lab-stages');[['Acquisition','Players joining'],['Activation','Refined Alpha and initiated a raid'],['Retention','Gameplay in each week after joining'],['Referral','Attribution not recorded'],['Revenue','Payment attribution not recorded']].forEach(([label,description])=>{const li=node('li');li.append(node('strong',label),node('p',description));stages.append(li);});results.append(stages,node('p','Alpha production and energy transfers are gameplay activity, not revenue. Referral and revenue remain unmeasured in this data source.','muted'));
   if(!data.segments.length)results.append(node('p','No segments returned for these filters.'));
   for(const segment of data.segments){const section=node('section',null,'lab-segment');section.append(node('h2',segment.label||segment.key||'Players'));const windows=segment.pirate_cohorts?.windows,cohort=windows?.find(w=>String(w.days)===windowDays);section.append(node('h3',windowDays==='all'?'All recorded joiners':windowDays==='1'?'Joined in the last day':'Joined in the last '+windowDays+' days'));if(cohort?.from)section.append(node('p','Join dates from '+cohort.from,'muted'));if(cohort){const counts=node('dl',null,'energy-readings');[['Joined',cohort.joined],['Activated',cohort.activated],['Ledgers unread',cohort.ledger_unread]].forEach(([label,value])=>{const pair=node('div');pair.append(node('dt',label),node('dd',number(value)));counts.append(pair);});section.append(counts,node('p','Activation: '+rate(cohort.activated,cohort.joined)+'. Counts refer to the same join cohort; activation may occur at any time after joining.'));if(window.ConsoleGrowthActivation)window.ConsoleGrowthActivation({host:section,node,cohort});}else section.append(node('p','Join-cohort counts unavailable.'));
    renderRetention(section,node,segment);
    results.append(section);
   }
  }catch(error){if(current()&&token===serial)results.replaceChildren(node('p','Growth telemetry unavailable. '+(error.message||error)),button('Retry',()=>load(true)));}}
  load(false);
 };
})();
