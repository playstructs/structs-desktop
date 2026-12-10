(function(){
 'use strict';
 window.ConsoleLabNetwork=({host,services,node,button,current})=>{
  host.replaceChildren();let serial=0;const header=node('header',null,'workspace-header'),title=node('div');title.append(node('h1','Lab'),node('p','Network diagnostics','muted'));header.append(title,button('Refresh',load));const content=node('section');host.append(header,content);const number=value=>value==null?'Unavailable':Number(value).toLocaleString(),time=value=>value?new Date(value).toLocaleString():'Not recorded';
  async function load(){const token=++serial;content.replaceChildren(node('p','Reading network health…'));try{const data=await services.networkHealth();if(!current()||token!==serial)return;if(!data||typeof data!=='object'||!Array.isArray(data.verdict?.parts))throw Error('Network health response unavailable.');content.replaceChildren(node('h2',data.verdict.line||'System health'),node('p','Observed '+time(data.verdict.at_ms),'muted'));
   const history=node('details'),historyBody=node('div');
   history.append(node('summary','System health history · last 24 hours'),historyBody);content.append(history);
   let started=false;
   async function readHistory(){
     started=true;historyBody.replaceChildren(node('p','Reading recorded health changes…'));
     try{
       const result=await services.networkHealthHistory();
       if(!current()||token!==serial)return;
       if(!Array.isArray(result?.verdict_changes))throw Error('Health history unavailable.');
       const labels={ok:'OK',degraded:'Degraded',stopped:'Stopped'};
       const changes=result.verdict_changes;
       if(changes.some(row=>!Number.isFinite(row?.t_ms)||!Object.hasOwn(labels,row.verdict)))throw Error('Unrecognized health reading.');
       if(!changes.length){historyBody.replaceChildren(node('p','No system health readings recorded in this window.'));return;}
       const list=node('ol',null,'activity');
       for(const [index,row] of changes.entries()){
         const item=node('li');item.append(node('time',time(row.t_ms)),document.createTextNode(' · '+labels[row.verdict]+(index===0?' (first reading)':'')));list.prepend(item);
       }
       historyBody.replaceChildren(list);
     }catch(error){if(current()&&token===serial)historyBody.replaceChildren(node('p',String(error.message||error)),button('Retry history',readHistory));}
   }
   history.ontoggle=()=>{if(history.open&&!started)readHistory();};
   for(const [group,label] of [['relays','Chain and relays'],['uplink','Connections'],['work','Signing and work']]){const parts=data.verdict.parts.filter(p=>p.group===group);if(!parts.length)continue;content.append(node('h3',label));const list=node('dl',null,'network-parts');for(const part of parts){list.append(node('dt',part.name));const dd=node('dd');dd.append(node('strong',part.word||part.state),node('span',(part.words||[]).join(' · ')));if(part.since_ms)dd.append(node('small','Since '+time(part.since_ms)));if(part.at_ms)dd.append(node('small','Last observation '+time(part.at_ms)));list.append(dd);}content.append(list);}
   const readings=node('dl',null,'energy-readings');[['Sync age',data.sync_age_ms==null?'Unavailable':number(Math.round(data.sync_age_ms/1000))+' s'],['Sync interval',data.sync_interval_ms==null?'Unavailable':number(Math.round(data.sync_interval_ms/1000))+' s'],['Dropped telemetry',number(data.telemetry_dropped)],['Agent last call',time(data.agent?.last_call_ms)]].forEach(([label,value])=>{const pair=node('div');pair.append(node('dt',label),node('dd',value));readings.append(pair);});content.append(readings,node('h3','Requests from this app'),node('p','Counts since launch and in calendar-minute buckets. This minute is still in progress.','muted'));
   const scroll=node('div',null,'table-scroll');scroll.tabIndex=0;scroll.setAttribute('role','region');scroll.setAttribute('aria-label','Network request counts');const table=node('table'),head=node('thead'),tr=node('tr'),body=node('tbody');['Source','Since launch','This minute','Last minute'].forEach(label=>{const th=node('th',label);th.scope='col';tr.append(th);});head.append(tr);for(const [key,label] of [['guild_api_requests','Guild API'],['lcd_requests','Chain LCD']]){const row=node('tr');row.append(node('td',label));['total','this_minute','last_minute'].forEach(k=>row.append(node('td',number(data[key]?.[k]))));body.append(row);}table.append(head,body);scroll.append(table);content.append(scroll);
   const details=node('details');details.append(node('summary','Raw diagnostic response'),node('pre',JSON.stringify(data,null,2)));content.append(details,node('p','Native observations may have different update times. Refresh reads the current diagnostic snapshot.','muted'));
  }catch(error){if(current()&&token===serial)content.replaceChildren(node('p','Network diagnostics unavailable. '+(error.message||error)),button('Retry',load));}}
  load();
 };
})();
