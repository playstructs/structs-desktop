(function(){
 'use strict';
 const unitName=unit=>({power:'mW',mw:'mW',alpha:'ualpha',ore:'g ore',rate:'Alpha / kW / day',ratio:'Alpha / token',count:'count',raw:'',pct:'%'})[unit]??unit??'';
 window.ConsoleChartUnit=unitName;
 window.ConsoleMetricPlots=({host,node,data,display={}})=>{
  const options=window.ConsoleChartDefinition.displayOptions(display),log=options.scale==='log',indexed=options.index==='1';
  if(!Array.isArray(data?.series)||!Number.isFinite(data.start_ms)||!Number.isFinite(data.step_ms)||data.step_ms<=0)throw Error('Chart time grid is unavailable.');
  const count=Math.max(0,...data.series.map(s=>Array.isArray(s.values)?s.values.length:0));if(count>600)throw Error('Chart response exceeds the sample limit.');
  const valid=v=>typeof v==='number'&&Number.isFinite(v),fmt=v=>valid(v)?v.toLocaleString(undefined,{maximumSignificantDigits:12}):'No reading',stamp=i=>new Date(data.start_ms+(i+1)*data.step_ms).toLocaleString();
  const cursor=node('input'),label=node('label','Inspect time','metric-cursor'),readout=node('p');cursor.type='range';cursor.min=0;cursor.max=Math.max(0,count-1);cursor.value=Math.max(0,count-1);cursor.disabled=!count;cursor.setAttribute('aria-label','Chart time cursor');label.append(cursor);
  const method=node('details');method.append(node('summary','Reading and scale details'),node('p','Each timestamp marks an interval’s end. Readings use the last recorded value carried forward. Blank intervals have no reading; lines are not forecasts.','muted'));const timeline=node('div',null,'chart-timeline'),grid=node('div',null,'metric-grid');timeline.append(label,readout,method);host.append(timeline,grid);const inspectors=[];
  if(indexed)method.append(node('p','Index: 100 at each series’ first non-zero reading. Original values remain available in the readings table.','muted'));
  if(log)method.append(node('p','Logarithmic scale: zero and negative values are omitted from the plot, but remain in the readings table. Bars and areas start at the lowest axis value.','muted'));
  const drawable=v=>valid(v)&&(!log||v>0);
  const domains=new Map();
  const prepared=data.series.map(series=>{
    const unit=series.source==='bank'&&series.metric==='supply'?'base token units':unitName(series.unit);
    const raw=Array.isArray(series.values)?series.values:[];
    const base=indexed?raw.find(v=>valid(v)&&v!==0):null;
    const values=raw.map(v=>valid(v)?indexed?(base==null?null:v/base*100):v:null);
    const known=values.filter(drawable),minimum=Math.min(...known),maximum=Math.max(...known);
    const key=indexed?'index':JSON.stringify([series.source,series.metric,unit]);
    if(!series.error && known.length){
      const bounds=domains.get(key)||{low:minimum,high:maximum,count:0};
      bounds.low=Math.min(bounds.low,minimum);bounds.high=Math.max(bounds.high,maximum);bounds.count++;
      domains.set(key,bounds);
    }
    return {series,raw,values,unit,base,minimum,maximum,key};
  });
  if([...domains.values()].some(d=>d.count>1)){
    method.append(node('p',indexed?'Indexed plots share a vertical scale.':'Plots of the same metric and unit share a vertical scale.','muted'));
  }
  for(const {series,raw,values,unit,base,minimum,maximum,key} of prepared){
   const section=node('section',null,'metric-plot'),name=series.label||series.metric||'Reading';
   const heading=series.subject && name.split(/\s+/).includes(series.subject)?name:name+' · '+(series.subject||series.source);
   section.append(node('h3',heading));grid.append(section);
   if(series.error){section.append(node('p','Series unavailable. '+series.error));continue;}
   const selected=node('p');
   inspectors.push(()=>{const i=Number(cursor.value);selected.textContent=fmt(raw[i])+(valid(raw[i])&&unit?' '+unit:'')+(indexed?' · Index '+fmt(values[i]):'')+(valid(values[i])&&!drawable(values[i])?' · Outside logarithmic scale':'');});section.append(selected);
   const readings=node('details'),table=node('table'),thead=node('thead'),head=node('tr'),tbody=node('tbody');
   for(const title of ['Time','Original reading','Unit',...(indexed?['Index']:[])]){const th=node('th',title);th.scope='col';head.append(th);}thead.append(head);
   readings.append(node('summary','Readings table'));raw.forEach((v,i)=>{const row=node('tr');row.append(node('td',stamp(i)),node('td',valid(v)?String(v):'No reading'),node('td',unit));if(indexed)row.append(node('td',valid(values[i])?String(values[i]):'No reading'));tbody.append(row);});table.append(thead,tbody);readings.append(table);
   if(!Number.isFinite(minimum)){section.append(node('p',indexed&&base==null?'No non-zero reading is available to establish an index.':log?'No positive readings can be plotted on a logarithmic scale.':'No recorded values in this window.'),readings);continue;}
   const {low,high}=domains.get(key);let lo=log?low:Math.min(0,low),hi=log?high:Math.max(0,high);if(lo===hi){if(log){lo/=10;if(lo===0)lo=minimum;if(lo===hi)hi*=10;}else hi=lo+1;}
   const transform=log?Math.log10:!Number.isFinite(hi-lo)?v=>v/2:v=>v,span=transform(hi)-transform(lo),svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 600 180');svg.setAttribute('role','img');svg.setAttribute('aria-label',(series.label||series.metric)+' · '+options.mode+' · '+options.scale+' scale; minimum '+fmt(minimum)+', maximum '+fmt(maximum)+' '+(indexed?'index':unit));
   const line=(tag,attrs)=>{const n=document.createElementNS(svg.namespaceURI,tag);Object.entries(attrs).forEach(([k,v])=>n.setAttribute(k,v));svg.append(n);return n;},x=i=>60+i/Math.max(1,count-1)*520,y=v=>140-(transform(v)-transform(lo))/span*120,baseline=log?140:y(0);
   line('line',{x1:60,x2:580,y1:baseline,y2:baseline,stroke:'#5d7e90'});for(const [value,py] of [[lo,140],[hi,20]]){const t=line('text',{x:54,y:py+4,'text-anchor':'end',fill:'#a7c0c6','font-size':14});t.textContent=value.toLocaleString(undefined,{notation:Math.abs(value)>=10000?'compact':'standard',maximumSignificantDigits:4});}
   if(options.mode==='bars'){
    const width=Math.min(24,520/Math.max(1,count)*0.75);values.forEach((v,i)=>{if(!drawable(v))return;line('rect',{x:Math.max(60,Math.min(580-width,x(i)-width/2)),y:Math.min(y(v),baseline),width,height:Math.max(1,Math.abs(baseline-y(v))),fill:'#43cdb6'});});
   }else{
    let path='',segment=[],areas=[];const close=()=>{if(segment.length){const first=segment[0],last=segment[segment.length-1];areas.push('M'+x(first)+','+baseline+'L'+x(first)+','+y(values[first])+segment.slice(1).map(i=>'H'+x(i)+'V'+y(values[i])).join('')+'L'+x(last)+','+baseline+'Z');segment=[];}};
    values.forEach((v,i)=>{if(!drawable(v)){close();return;}path+=(segment.length?'H'+x(i)+'V'+y(v):'M'+x(i)+','+y(v));segment.push(i);});close();
    if(options.mode==='area')line('path',{d:areas.join(''),fill:'#43cdb6','fill-opacity':0.16,stroke:'none'});
    line('path',{d:path,fill:'none',stroke:'#43cdb6','stroke-width':2});values.forEach((v,i)=>{if(drawable(v)&&!drawable(values[i-1])&&!drawable(values[i+1]))line('circle',{cx:x(i),cy:y(v),r:3,fill:'#43cdb6'});});
   }
   const marker=line('line',{x1:580,x2:580,y1:15,y2:145,stroke:'#f4c16a','stroke-dasharray':'4 4'});inspectors.push(()=>{marker.setAttribute('x1',x(Number(cursor.value)));marker.setAttribute('x2',x(Number(cursor.value)));});svg.onclick=event=>{
     const matrix=svg.getScreenCTM();
     if(!matrix)return;
     const point=new DOMPoint(event.clientX,event.clientY).matrixTransform(matrix.inverse());
     if(point.x<60||point.x>580||point.y<15||point.y>145)return;
     inspectTime(Math.round((point.x-60)/520*(count-1)));
   };
   section.append(svg);
   if(minimum!==maximum){
     const extremes=node('div',null,'metric-extremes');
     for(const [label,value] of [['Low',minimum],['High',maximum]]){
       const i=values.indexOf(value),units=indexed?'index':unit;
       const jump=node('button',label+' '+fmt(value)+(units?' '+units:''),'text-button');
       jump.type='button';jump.title='First '+label.toLowerCase()+' at '+stamp(i);
       jump.onclick=()=>inspectTime(i);
       extremes.append(jump);
     }
     section.append(extremes);
   }
   const inWindow=series.samples_in_window,latest=series.last_sample_ms;
   let coverage=(series.samples??'Unknown')+' source samples';
   if(Number.isSafeInteger(inWindow) && inWindow>=0){
     coverage=inWindow+' sample'+(inWindow===1?'':'s')+' in this window';
     if(inWindow===0 && Number.isFinite(latest) && latest<data.start_ms){
       coverage+=' · Carried forward from '+new Date(latest).toLocaleString();
     }else if(inWindow>0 && Number.isFinite(latest) && ['provider','market'].includes(series.source)){
       coverage+=' · Last sample '+new Date(latest).toLocaleString();
     }
   }
   section.append(node('p',stamp(0)+' – '+stamp(Math.max(0,count-1))+' · '+coverage,'muted'),readings);
  }
  function inspectTime(index){cursor.value=index;update();cursor.focus({preventScroll:true});}
  function update(){readout.textContent=count?stamp(Number(cursor.value)):'No time samples';cursor.setAttribute('aria-valuetext',readout.textContent);inspectors.forEach(fn=>fn());}cursor.oninput=update;update();
 };
 function seriesEditor({node,button,catalog,addSeries}){
  const form=node('form',null,'chart-series-editor');
  const source=node('select'),metric=node('select'),choice=node('select'),id=node('input');
  const feedback=node('p',null,'muted');
  feedback.setAttribute('role','status');
  const prefix={guild:0,player:1,planet:2,reactor:3,substation:4,struct:5,allocation:6,infusion:7,fleet:9,provider:10,agreement:11};
  const sourceDef=()=>catalog.sources.find(s=>s.source===source.value);
  const metricDef=()=>sourceDef().metrics.find(m=>m.metric===metric.value);
  function field(control){
    const label=node('label'),caption=node('span');label.append(caption,control);form.append(label);
    return (name)=>{label.hidden=!name;caption.textContent=name;control.disabled=!name;};
  }
  function option(control,value,label=value){
    const item=node('option',label);item.value=value;control.append(item);
  }
  field(source)('Metric source');field(metric)('Metric');
  const showChoice=field(choice),showId=field(id);
  const add=button('Add series',()=>{});add.type='submit';form.append(add,feedback);
  function showFeedback(text){feedback.textContent=text;feedback.hidden=!text;}
  function configureId(){
    const kind=sourceDef().subject;
    const names={id:'Object ID',guild:'Guild ID',player:'Player ID'};
    let name=names[kind];
    if(kind==='provider' && (choice.disabled || choice.value==='other'))name='Provider ID';
    if(kind==='scope' && choice.value==='guild')name='Guild ID';
    if(kind==='object_type' && choice.disabled)name='Object type';
    const types=metricDef()?.object_types||[];
    const exampleKind=kind==='id'?types[0]:kind==='scope'?'guild':kind;
    id.placeholder=prefix[exampleKind]!=null?'e.g. '+prefix[exampleKind]+'-1':'';
    showId(name||'');
    showFeedback(kind==='id' && types.length?'Recorded for '+types.join(', ')+'.':'');
  }
  function configureSubject(previous){
    const {subject,known}=sourceDef(),types=metricDef()?.object_types;
    choice.replaceChildren();showChoice('');
    if(subject==='object_type' && types?.length){
      showChoice('Object type');types.forEach(t=>option(choice,t));
    }
    if(subject==='provider' && known?.length){
      showChoice('Provider');
      const ids=[...new Set(known.filter(v=>typeof v==='string' && /^10-\d+$/.test(v)))];
      ids.sort((a,b)=>a.localeCompare(b,'en',{numeric:true})).forEach(v=>option(choice,v));
      option(choice,'other','Enter another provider ID');
    }
    if(subject==='scope'){
      showChoice('Ledger scope');
      for(const [key,name] of [['armada','My armada'],['me','Primary player'],['guild','Guild'],['galaxy','Galaxy']])option(choice,key,name);
    }
    if([...choice.options].some(o=>o.value===previous))choice.value=previous;
    configureId();
  }
  function configureSource(){
    id.value='';metric.replaceChildren();
    for(const m of sourceDef().metrics){
      const unit=unitName(m.unit);
      option(metric,m.metric,(m.label||m.metric.replaceAll('_',' '))+(unit?' · '+unit:''));
    }
    configureSubject('');
  }
  catalog.sources.forEach(s=>option(source,s.source,s.label||s.source));
  source.onchange=configureSource;metric.onchange=()=>configureSubject(choice.value);choice.onchange=configureId;
  configureSource();
  form.onsubmit=e=>{
    e.preventDefault();
    const kind=sourceDef().subject;
    let subject=null;
    if(!id.disabled){
      subject=id.value.trim();
      const allowed=kind==='id'?metricDef()?.object_types:kind==='scope'?['guild']:[kind];
      if(!subject){showFeedback('Fill in the '+id.labels[0].textContent+'.');id.focus();return;}
      if(kind!=='object_type'){
        const match=/^(0|[1-9]\d*)-(\d+)$/.exec(subject);
        if(!match || (allowed?.length && !allowed.some(t=>String(prefix[t])===match[1]))){
          showFeedback('Enter a valid '+(allowed?.join(' / ')||'object')+' ID.');id.focus();return;
        }
      }
      if(kind==='scope')subject='guild:'+subject;
    }else if(!choice.disabled){subject=choice.value;}
    const error=addSeries({source:source.value,metric:metric.value,subject});
    if(error)showFeedback(error);else configureId();
  };
  return form;
 }
 window.ConsoleLabCharts=({host,services,node,button,current})=>{
  if(location.hash.startsWith('#lab/charts/saved/'))return window.ConsoleSavedChart({host,services,node,button,current});
  host.replaceChildren();const header=node('header',null,'workspace-header'),title=node('div');title.append(node('h1','Lab'),node('p','Recorded charts','muted'));header.append(title);host.append(header);let serial=0,requests=[];const status=node('p');status.setAttribute('role','status');host.append(status);
  async function load(){status.textContent='Reading metric catalogue…';try{const catalog=await services.chartCatalog();if(!current())return;if(!Array.isArray(catalog?.sources)||!catalog.sources.length)throw Error('Metric catalogue unavailable.');status.textContent='';const form=seriesEditor({node,button,catalog,addSeries});
    const windowChoice=node('select'),chosen=node('ul',null,'chart-series-list'),plots=node('section');
    windowChoice.setAttribute('aria-label','Chart window');[[3600,'Last hour'],[21600,'Last 6 hours'],[86400,'Last day'],[604800,'Last 7 days'],[2592000,'Last 30 days']].forEach(([v,t])=>{const o=node('option',t);o.value=v;windowChoice.append(o);});windowChoice.value='86400';const readControls=node('div',null,'actions lab-chart-read');readControls.append(windowChoice,button('Read chart',()=>{interruptOpening();read();}));host.append(form,chosen,readControls,plots);
    let lastData=null,templateRevision=0,opening=false;
    const templateRow=node('div',null,'actions'),label=node('label','Built-in chart '),preset=node('select');
    for(const {key,name} of window.ConsoleChartDefinition.listTemplates()){
      const option=node('option',name);option.value=key;preset.append(option);
    }
    const noPreset=node('option','Choose a chart');noPreset.value='';preset.prepend(noPreset);preset.value='RATES';
    const useTemplate=button('Open chart',openTemplate),templateNote=node('p',null,'muted');
    templateNote.hidden=true;templateNote.setAttribute('role','status');
    label.append(preset);templateRow.append(label,useTemplate);host.insertBefore(templateRow,form);
    host.insertBefore(templateNote,form);
    function setNote(message){templateNote.textContent=message;templateNote.hidden=!message;}
    function interruptOpening(){
      ++templateRevision;
      if(opening){opening=false;setNote('');}
    }
    function cancelTemplate(){interruptOpening();setNote('');}
    preset.onchange=()=>{cancelTemplate();useTemplate.disabled=!preset.value;};
    function clearPreset(){preset.value='';useTemplate.disabled=true;}
    form.addEventListener('input',cancelTemplate);
    form.addEventListener('change',cancelTemplate);
    const display=window.ConsoleChartControls({host:readControls,node,onChange:()=>{
      interruptOpening();
      plots.replaceChildren();
      if(lastData)window.ConsoleMetricPlots({host:plots,node,data:lastData,display:display.get()});
    }});
    function loadSeries(series,seconds,settings){
      requests=series;display.set(settings);lastData=null;++serial;
      if(![...windowChoice.options].some(o=>Number(o.value)===seconds)){
        const option=node('option',seconds+' seconds');option.value=seconds;windowChoice.append(option);
      }
      windowChoice.value=String(seconds);plots.replaceChildren();draw();
    }
    async function openTemplate(){
      const token=++templateRevision,params={template:preset.value};
      opening=true;setNote('Opening chart…');
      try{
        const resolved=await window.ConsoleChartDefinition.resolve(params,services);
        if(!current()||token!==templateRevision)return;
        opening=false;loadSeries(resolved.series,resolved.seconds,window.ConsoleChartDefinition.describe(params));
        setNote(resolved.notes.join(' '));await read();
      }catch(error){
        if(current()&&token===templateRevision){opening=false;setNote('Could not open chart. '+String(error.message||error));}
      }
    }
    const library=node('section'),custom=node('details'),customLabel=node('summary','Custom series');
    const tools=node('div',null,'lab-chart-tools');
    host.insertBefore(tools,form);
    tools.append(library,custom);custom.append(customLabel,form,chosen);
    window.ConsoleChartLibrary?.({host:library,services,node,button,current,
      beginLoad:()=>{interruptOpening();const revision=templateRevision;return ()=>revision===templateRevision;},
      snapshot:()=>({series:requests.map(r=>({...r})),window:Number(windowChoice.value),...display.get()}),
      onLoad:(series,seconds,settings)=>{
        cancelTemplate();clearPreset();loadSeries(series,seconds,settings);
        status.textContent='Saved series loaded. Read chart to fetch current data.';
      }});
    function selectionChanged(message){
      cancelTemplate();clearPreset();lastData=null;++serial;plots.replaceChildren();status.textContent=message;draw();
    }
    function draw(){
      customLabel.textContent=requests.length?'Edit series ('+requests.length+')':'Custom series';
      useTemplate.textContent=requests.length?'Replace current series':'Open chart';chosen.replaceChildren();
      requests.forEach((r,i)=>{
        const src=catalog.sources.find(s=>s.source===r.source),metric=src?.metrics.find(m=>m.metric===r.metric);
        const name=metric?.label||r.metric.replaceAll('_',' '),subject=r.subject||src?.label||r.source;
        const row=node('li'),remove=button('Remove',()=>{
          requests.splice(i,1);selectionChanged('Selection changed. Read chart to update.');
          (chosen.children[Math.min(i,chosen.children.length-1)]?.querySelector('button')||customLabel).focus();
        });
        remove.setAttribute('aria-label','Remove '+name+' · '+subject);
        row.append(node('strong',name),node('span',subject),remove);chosen.append(row);
      });
    }
    function addSeries(series){
      if(requests.length>=8)return 'Compare up to eight series.';
      if(requests.some(r=>r.source===series.source && r.metric===series.metric && r.subject===series.subject))return 'That series is already selected.';
      requests.push(series);selectionChanged('Series added. Read chart to update.');
    }
    windowChoice.onchange=()=>{cancelTemplate();lastData=null;++serial;plots.replaceChildren();status.textContent='Window changed. Read chart to update.';};
    async function read(){if(!requests.length){status.textContent='Add a series to read its chart.';return;}const token=++serial;status.textContent='Reading recorded metrics…';try{const data=await services.chartSeries(requests.map(r=>({...r})),Number(windowChoice.value));if(!current()||token!==serial)return;if(!Array.isArray(data?.series)||data.series.length!==requests.length||data.series.some((s,i)=>s.source!==requests[i].source||s.metric!==requests[i].metric||(s.subject||null)!==(requests[i].subject||null)))throw Error('Chart response does not match the selected series.');plots.replaceChildren();lastData=data;window.ConsoleMetricPlots({host:plots,node,data,display:display.get()});status.textContent='Recorded metrics loaded.';}catch(error){if(current()&&token===serial){lastData=null;plots.replaceChildren();status.textContent='Chart unavailable. '+String(error.message||error);}}}
    if(location.hash.startsWith('#lab/charts/providers/')){
      const [path,query]=location.hash.slice('#lab/charts/providers/'.length).split('?');
      const ids=path.split(',');
      if(ids.length>8 || !ids.every(id=>/^10-\d+$/.test(id)) || new Set(ids).size!==ids.length){
        status.textContent='Choose one to eight distinct providers for a rate comparison.';return;
      }
      let settings;
      try{settings=window.ConsoleChartDefinition.displayOptions(Object.fromEntries(new URLSearchParams(query)));}
      catch(error){status.textContent=error.message;return;}
      clearPreset();loadSeries(ids.map(subject=>({source:'provider',metric:'rate',subject})),604800,settings);
      await read();
    }
   }catch(error){if(current()){status.textContent=String(error.message||error);host.append(button('Retry catalogue',load));}}}load();
 };
})();
