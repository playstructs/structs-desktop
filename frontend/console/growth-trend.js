(function(){
  'use strict';
  const dayMs=86400000;
  const catalog=[
    ['new','Players joined'],['activations','First activations'],
    ['signup_starts_daily','Signup starts','sessions'],['signup_completions_daily','Signup completions','sessions'],
    ['dau','Active humans · 1 day','level'],['wau','Active humans · trailing 7 days','level'],
    ['humans','Human population','level'],['replicants','Replicant population','level']
  ];
  const count=value=>Number.isSafeInteger(value)&&value>=0;
  const format=value=>count(value)?value.toLocaleString():'Unavailable';
  const dayName=ms=>new Date(ms).toISOString().slice(0,10);
  const shortDate=new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric',timeZone:'UTC'});

  window.ConsoleGrowthTrend=({host,node,segment,generatedMs,history,scopeIsGlobal=false,preferences={}})=>{
    const source=segment.pirate_series;
    host.className='growth-trend';
    host.append(node('h3','Growth history'));
    const days=source?.days;
    const times=Array.isArray(days)?days.map(day=>Date.parse(day+'T00:00:00Z')):[];
    if(!times.length||times.length>60||times.some((ms,i)=>!Number.isFinite(ms)||dayName(ms)!==days[i]||(i>0&&ms<=times[i-1]))){
      host.append(node('p','Daily readings unavailable.','muted'));return;
    }
    const generated=Number.isSafeInteger(generatedMs)&&generatedMs>0?Math.floor(generatedMs/dayMs)*dayMs:null;
    const end=times[times.length-1];
    if(generated!==null&&end>generated){host.append(node('p','Daily readings extend beyond the report date.'));return;}
    const byTime=new Map(times.map((ms,i)=>[ms,i]));
    const controls=node('div',null,'growth-trend-heading'),rangeLabel=node('label','Show '),range=node('select');
    range.setAttribute('aria-label','Daily trend window');
    for(const length of [7,30,60]){
      const option=node('option',length+' days');option.value=String(length);range.append(option);
    }
    range.value=['7','30','60'].includes(preferences.range)?preferences.range:'30';rangeLabel.append(range);
    const shared=node('input'),scaleLabel=node('label');
    shared.type='checkbox';shared.checked=preferences.shared===true;scaleLabel.append(shared,' Use shared scale');controls.append(rangeLabel,scaleLabel);
    const daily=node('div'),dates=node('div',null,'growth-trend-dates'),gaps=node('p',null,'muted');
    const readout=node('p',null,'growth-trend-readout'),cursor=node('input');
    cursor.type='range';cursor.min='0';cursor.setAttribute('aria-label','Inspect UTC day');
    const numbers=node('details'),summary=node('summary','Daily readings'),table=node('table'),thead=node('thead'),tr=node('tr'),tbody=node('tbody');
    const historyDays=history?.days;
    const historyIndex=new Map();
    if(scopeIsGlobal&&Array.isArray(historyDays)&&historyDays.length<=60&&historyDays.every((d,i)=>typeof d==='string'&&(!i||d>historyDays[i-1]))){
      historyDays.forEach((d,i)=>historyIndex.set(d,i));
    }
    const picker=node('details'),picked=node('summary'),choices=node('fieldset',null,'growth-trend-choices');
    choices.append(node('legend','Compare up to six measures'));
    const inputs=catalog.map(([key,label,kind])=>{
      const control=node('input'),line=node('label');
      control.type='checkbox';control.value=key;
      control.checked=(!kind||scopeIsGlobal)&&(preferences.keys||['new','activations']).includes(key);
      line.append(control,' '+label);choices.append(line);return control;
    });
    if(!scopeIsGlobal)choices.append(node('p','Signup, activity and population records cover all guilds.','muted'));
    picker.append(picked,choices);
    const csv=node('button','Copy CSV'),status=node('span'),fallback=node('textarea'),scroll=node('div',null,'growth-trend-table');
    csv.type='button';status.setAttribute('role','status');fallback.hidden=true;fallback.readOnly=true;
    fallback.setAttribute('aria-label','Daily readings CSV');
    thead.append(tr);table.append(thead,tbody);scroll.append(table);numbers.append(summary,csv,status,fallback,scroll);
    const definition=node('p',null,'muted');
    host.append(controls,picker,definition,daily,dates,cursor,readout,gaps,numbers);
    let measures=[];
    if(count(segment.pirate?.untimed)&&segment.pirate.untimed>0){
      host.append(node('p',format(segment.pirate.untimed)+(segment.pirate.untimed===1?' activation has':' activations have')+' no recorded date.','muted'));
    }
    let rows=[],lanes=[];
    const stamp=row=>dayName(row.ms)+(row.ms===generated?' · Partial day':'');
    function inspect(index){
      cursor.value=String(index);
      const row=rows[index],text=[stamp(row),...measures.map(([key,label])=>label+' · '+format(row[key]))].join('   |   ');
      cursor.setAttribute('aria-valuetext',text);readout.textContent=text;
      for(const lane of lanes){
        lane.querySelector('[data-current]')?.removeAttribute('data-current');
        lane.children[index].dataset.current='';
      }
    }
    function draw(){
      measures=catalog.filter((_,i)=>inputs[i].checked);
      picked.textContent='Measures · '+measures.length+' selected';
      inputs.forEach((input,i)=>{input.disabled=(!scopeIsGlobal&&Boolean(catalog[i][2]))||(!input.checked&&measures.length>=6);});
      definition.textContent=[
        measures.some(([key])=>key==='activations')?'A player activates after both refining Alpha and initiating a raid.':'',
        measures.some(([, ,kind])=>kind==='sessions')?'Signup counts are changes between consecutive daily server readings.':''
      ].filter(Boolean).join(' ');
      definition.hidden=!definition.textContent;
      for(const el of [daily,dates,cursor,numbers,readout])el.hidden=!measures.length;
      fallback.hidden=true;status.textContent='';
      if(!measures.length){gaps.hidden=false;gaps.textContent='Select a measure to see its history.';return;}
      tr.replaceChildren();
      for(const title of ['Date (UTC)',...measures.map(([,label])=>label)]){
        const cell=node('th',title);cell.scope='col';tr.append(cell);
      }
      const start=Math.max(times[0],end-(Number(range.value)-1)*dayMs);
      const selected=rows[Number(cursor.value)]?.ms??end;
      rows=[];
      for(let ms=start;ms<=end;ms+=dayMs){
        const row={ms},i=byTime.get(ms);
        for(const [key,,kind] of measures){
          const record=kind?history:source,idx=kind?historyIndex.get(dayName(ms)):i;
          const series=record?.series?.[key];
          row[key]=idx!==undefined&&Array.isArray(series)&&series.length===record.days.length&&count(series[idx])?series[idx]:null;
        }
        rows.push(row);
      }
      daily.replaceChildren();lanes=[];
      const missing=rows.some(row=>measures.some(([key])=>row[key]===null));
      gaps.hidden=!missing;
      gaps.textContent=missing?'Dashes mark days without a reading.':'';
      for(const [key,label,kind] of measures){
        const readings=rows.map(row=>row[key]).filter(count);
        const heading=node('div',null,'growth-trend-measure'),lane=node('div',null,'growth-trend-lane');
        heading.append(node('strong',label));
        if(readings.length){
          heading.append(node('span',kind==='level'?format(readings.at(-1))+' last recorded':format(readings.reduce((sum,n)=>sum+n,0))+' recorded'));
          const high=Math.max(...readings);
          if(high>0){
            const first=rows.findIndex(row=>row[key]===high);
            const jump=node('button','Peak '+format(high)+' · '+shortDate.format(rows[first].ms),'text-button');
            jump.type='button';jump.setAttribute('aria-label','Inspect peak for '+label.toLowerCase()+' on '+dayName(rows[first].ms));
            jump.onclick=()=>{inspect(first);cursor.focus({preventScroll:true});};heading.append(jump);
          }
        }else heading.append(node('span','Dates unavailable'));
        const unit=kind==='sessions'?'sessions':'players';
        const peers=shared.checked?measures.filter(([, ,other])=>(other==='sessions')===(kind==='sessions')):[[key]];
        const ceiling=Math.max(0,...rows.flatMap(row=>peers.map(([other])=>row[other]??0)));
        heading.append(node('small',ceiling?'0–'+format(ceiling)+' '+unit:unit));
        lane.dataset.measure=key;lane.setAttribute('aria-hidden','true');
        for(const row of rows){
          const slot=node('span'),bar=node('i'),v=row[key];
          if(v===null)bar.className='missing';
          else if(v===0)bar.className='zero';
          else bar.style.height=(v/ceiling*100)+'%';
          slot.append(bar);lane.append(slot);
        }
        lane.onclick=e=>{
          const rect=lane.getBoundingClientRect();
          if(!rect.width)return;
          inspect(Math.min(rows.length-1,Math.max(0,Math.floor((e.clientX-rect.left)/rect.width*rows.length))));
          cursor.focus({preventScroll:true});
        };
        daily.append(heading,lane);lanes.push(lane);
      }
      dates.replaceChildren(node('span',shortDate.format(start)),node('span',shortDate.format(end)+' UTC'+(end===generated?' · Partial day':'')));
      tbody.replaceChildren();
      for(const row of [...rows].reverse()){
        const tr=node('tr'),date=node('th',stamp(row));date.scope='row';
        tr.append(date,...measures.map(([key])=>node('td',format(row[key]))));tbody.append(tr);
      }
      cursor.max=String(rows.length-1);cursor.disabled=rows.length===1;
      inspect(Math.max(0,Math.min(rows.length-1,Math.round((selected-start)/dayMs))));
    }
    csv.onclick=async()=>{
      const header=['Date (UTC)','Partial day',...measures.map(([,label])=>label)];
      const lines=rows.map(row=>[dayName(row.ms),row.ms===generated,...measures.map(([key])=>row[key]??'')]);
      const content=[header,...lines].map(line=>line.join(',')).join('\r\n');
      try{await navigator.clipboard.writeText(content);status.textContent=' CSV copied.';}
      catch{fallback.value=content;fallback.hidden=false;fallback.focus();fallback.select();status.textContent=' CSV selected for copying.';}
    };
    for(const input of inputs)input.onchange=()=>{
      preferences.keys=inputs.filter(item=>item.checked).map(item=>item.value);draw();
    };
    cursor.oninput=()=>inspect(Number(cursor.value));range.onchange=shared.onchange=()=>{preferences.range=range.value;preferences.shared=shared.checked;draw();};draw();
  };
})();
