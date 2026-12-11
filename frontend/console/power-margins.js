(function(){
 'use strict';
 const labels={short:'Shortfall',limit:'At capacity',thin:'Thin margin',clear:'Available',idle:'No supply or demand',unread:'Incomplete'};
 const byPlayer=new Intl.Collator(undefined,{numeric:true});
 const priority={short:0,limit:1,thin:2,unread:3,clear:4,idle:5};
 function marginText(p){
   if(p.margin_pct===null)return labels[p.state];
   if(p.margin_pct<0&&p.margin_pct>-0.1)return '<0.1% short';
   if(p.margin_pct>0&&p.margin_pct<0.1)return '<0.1% spare';
   if(p.state==='thin'&&p.margin_pct>=19.95)return '<20% spare';
   return Math.abs(p.margin_pct).toLocaleString(undefined,{maximumFractionDigits:1})+'% '+(p.state==='short'?'short':'spare');
 }
 window.ConsolePowerMargins=({host,services,node,button,current,inspect,card,group})=>{
   const root=node('section',null,'power-margins'),header=node('header'),heading=node(card?'h3':'h2',card?.title||'Power margins');
   if(group){
     const count=group.ids.length.toLocaleString(),kind=group.kind==='selected'?'selected':group.kind==='matching'?'matching':'in roster';
     heading.textContent='Power margins · '+count+' '+kind;
   }
   const metadata=node('p',null,'muted'),status=node('p'),filters=node('div',null,'power-margin-filters'),controls=node('div',null,'actions');
   status.setAttribute('role','status');filters.setAttribute('role','group');filters.setAttribute('aria-label','Filter power readings');
   const refresh=button('Refresh readings',load);header.append(heading);if(card)header.append(refresh);
   root.append(header,metadata,status,filters,controls);host.append(root);
   const query=node('input'),sort=node('select');
   query.type='search';query.placeholder='Find player or station';query.setAttribute('aria-label',query.placeholder);
   sort.setAttribute('aria-label','Order power readings');
   for(const [id,label] of [['priority','Shortfalls first'],['margin','Lowest margin'],['demand','Highest demand'],['name','Player name']]){
     const option=node('option',label);option.value=id;sort.append(option);
   }
   controls.append(query,sort);
   const table=node('table'),thead=table.createTHead().insertRow(),rows=table.createTBody();
   for(const label of ['Player','Power margin','Demand','Supply','Substation']){
     const th=node('th',label);th.scope='col';thead.append(th);
   }
   const empty=node('p'),pager=node('div',null,'pagination'),range=node('span');
   const prev=button('Previous players',()=>{page--;draw();}),next=button('Next players',()=>{page++;draw();});
   range.setAttribute('role','status');pager.append(prev,range,next);root.append(table,empty,pager);
   filters.hidden=controls.hidden=table.hidden=empty.hidden=pager.hidden=true;
   let reading=null,scope='all',page=0,timer,busy=false,disposed=false,expanded=null;
   const visible=()=>!disposed&&current()&&root.isConnected;
   const cleanup=()=>{disposed=true;clearTimeout(timer);};host.consoleCleanup=cleanup;
   const groups=new Map();
   for(const [key,text] of [['all','All players'],['short','Shortfall'],['limit','At capacity'],['thin','Thin margin'],['unread','Incomplete']]){
     const control=button(text,()=>{scope=key;page=0;draw();});
     groups.set(key,{control,text});filters.append(control);
   }
   function link(label,hash){const a=node('a',label);a.href=hash;return a;}
   const watts=value=>Number.isSafeInteger(value)?window.ConsolePower(value):'Unavailable';
   function explain(p,panel){
     const header=node('strong',labels[p.state]+' · '+p.player_id),facts=node('dl',null,'power-margin-facts');
     for(const [label,value] of [['Personal capacity',p.own_mw],['Station share',p.share_mw],['Demand',p.load_mw],
       [p.state==='short'?'Shortfall':'Headroom',p.balance_mw===null?null:Math.abs(p.balance_mw)]]){
       const pair=node('div');pair.append(node('dt',label),node('dd',watts(value)));facts.append(pair);
     }
     const actions=node('div',null,'actions');actions.append(link('Inspect player','#lab/lookup/object/'+p.player_id));
     const station=/^4-\d{1,9}$/.test(p.station)?p.station:null;
     if(station&&['short','limit','thin'].includes(p.state))actions.append(link('Review power contribution','#energy/distribution/'+station));
     else if(station)actions.append(link('Review station distribution','#energy/station/'+station));
     if(inspect&&window.ConsoleShareReference){
       const request=station&&p.state==='short',height=reading.height;
       actions.append(button(request?'Request power in Comms':'Share in Comms',()=>window.ConsoleShareReference({
         id:station||p.player_id,name:station?'Substation':p.name,relatedIds:station?[p.player_id]:[],
         kind:request?'need_power':'status',powerObservation:request?{scope:'armada',height,members:[{id:p.player_id,headroom_mw:p.balance_mw}]}:undefined,
         services,node,button,inspect
       })));
     }
     panel.append(header);if(p.reason)panel.append(node('p',p.reason));panel.append(facts,actions);
   }
   function compare(a,b){
     if(sort.value==='name')return a.name.localeCompare(b.name)||a.player_id.localeCompare(b.player_id);
     const metric=sort.value==='margin'?'margin_pct':sort.value==='demand'?'load_mw':null;
     if(metric){
       const av=a[metric],bv=b[metric];
       if(av===null||bv===null){if(av!==bv)return av===null?1:-1;}
       else if(av!==bv)return sort.value==='margin'?av-bv:bv-av;
     }
     return priority[a.state]-priority[b.state]||(a.state==='thin'?a.margin_pct-b.margin_pct:(a.balance_mw??0)-(b.balance_mw??0))||byPlayer.compare(a.player_id,b.player_id);
   }
   function draw(){
     if(!reading)return;
     filters.hidden=controls.hidden=false;
     const term=query.value.trim().toLowerCase(),players=reading.players;
     for(const [key,{control,text}] of groups){
       const count=key==='all'?players.length:players.filter(p=>p.state===key).length;
       control.textContent=text+' · '+count.toLocaleString();control.setAttribute('aria-pressed',String(scope===key));
     }
     const matches=players.filter(p=>(scope==='all'||p.state===scope)&&[p.name,p.player_id,p.station].some(v=>v?.toLowerCase().includes(term))).sort(compare);
     page=Math.max(0,Math.min(page,Math.ceil(matches.length/25)-1));
     const start=page*25,focused=document.activeElement?.dataset.player;
     rows.replaceChildren();
     for(const p of matches.slice(start,start+25)){
       const tr=rows.insertRow(),name=node('th'),toggle=button(p.name,()=>{
         expanded=expanded===p.player_id?null:p.player_id;draw();
         rows.querySelector('[data-player="'+p.player_id+'"]')?.focus();
       },'text-button');
       name.scope='row';toggle.dataset.player=p.player_id;toggle.setAttribute('aria-expanded',String(expanded===p.player_id));
       const identity=node('div',null,'power-margin-player'),words=node('span');
       if(p.pfp_attrs&&window.ConsolePortrait)identity.append(window.ConsolePortrait(node,p.pfp_attrs));
       words.append(toggle);if(p.name!==p.player_id)words.append(node('small',p.player_id));identity.append(words);name.append(identity);
       const margin=node('td'),strong=node('strong',p.state==='short'?watts(-p.balance_mw)+' short':p.state==='limit'?'At capacity':marginText(p));
       margin.dataset.state=p.state;margin.append(strong);
       if(p.state==='short'&&p.margin_pct!==null)margin.append(node('small',marginText(p)));
       if(p.supply_mw>0&&p.load_mw!==null){
         const meter=node('meter');meter.min=0;meter.max=100;meter.low=80;meter.high=100;meter.optimum=0;
         meter.value=Math.min(100,p.load_mw/p.supply_mw*100);
         const used=(p.load_mw/p.supply_mw*100).toLocaleString(undefined,{maximumFractionDigits:1})+'% of supply used';
         meter.setAttribute('aria-label',used);meter.title=used;margin.append(meter);
       }
       const station=node('td');station.append(/^4-\d{1,9}$/.test(p.station)?link(p.station,'#energy/station/'+p.station):node('span',p.station===null?'Unconnected':'Unavailable'));
       const demand=node('td',watts(p.load_mw)),supply=node('td',watts(p.supply_mw));
       demand.dataset.label='Demand';supply.dataset.label='Supply';station.dataset.label='Station';
       tr.append(name,margin,demand,supply,station);
       if(expanded===p.player_id){const detail=rows.insertRow().insertCell();detail.colSpan=5;detail.className='power-margin-detail';explain(p,detail);}
     }
     if(focused)rows.querySelector('[data-player="'+focused+'"]')?.focus({preventScroll:true});
     empty.hidden=matches.length>0;empty.textContent=players.length?'No players match this view.':'No players in the recorded Armada.';
     table.hidden=!matches.length;pager.hidden=!matches.length;
     prev.disabled=!page;next.disabled=start+25>=matches.length;prev.hidden=next.hidden=matches.length<=25;
     range.textContent=matches.length?(start+1)+'–'+Math.min(start+25,matches.length)+' of '+matches.length.toLocaleString()+' players':'';
   }
   query.oninput=sort.onchange=()=>{page=0;draw();};
   async function load(){
     if(busy||!visible())return;
     clearTimeout(timer);busy=true;refresh.disabled=true;if(!reading)status.textContent='Reading Armada power…';
     try{
       const result=await services.powerMargins(group);
       if(!visible())return;
       reading=result;status.textContent='';
       const minutes=Number.isFinite(result.age_ms)?Math.floor(Math.max(0,result.age_ms)/60000):null;
       metadata.textContent='Block '+result.height.toLocaleString()+(minutes===null?'':minutes?' · '+minutes+' min old':' · Less than a minute old')+
         ' · Thin margin is below 20% spare.'+(result.coverage?'':' Roster coverage unavailable.');
       draw();
     }catch(error){
       if(group&&visible()){
         reading=null;rows.replaceChildren();metadata.textContent='';
         filters.hidden=controls.hidden=table.hidden=empty.hidden=pager.hidden=true;
       }
       if(visible())status.replaceChildren(node('span',(reading?'Showing the previous reading. ':'')+String(error.message||error)),button('Try again',load));
     }finally{
       busy=false;refresh.disabled=false;
       schedule();
     }
   }
   function schedule(){
     if(visible())timer=setTimeout(()=>{if(document.hidden)schedule();else load();},30000);
   }
   load();return load;
 };
})();
