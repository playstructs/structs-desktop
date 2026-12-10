/* Existing achievement definitions, new Console presentation. */
(function(){
 'use strict';
 window.ConsoleServiceRecord=({host,player,services,node,button,current,family='',columns='',mode='record'})=>{
  const catalogue=window.StructsAchievements;let serial=0,data,query='',selectedFamily=family,view=mode,sort='type',descending=false;
  const value=v=>v!==null&&v!==undefined&&(typeof v==='number'||typeof v==='string')&&String(v).trim()!==''&&Number.isSafeInteger(Number(v))&&Number(v)>=0?Number(v):null;
  const format=(v,row={})=>v===null?'Unavailable':window.ConsoleTransferDisplayUnits(v,row.fmt==='alpha'?6:0)+(row.fmt==='alpha'?' g Alpha':row.fmt==='ore'?' g ore':'');
  const columnLabels={built:'Built',kills:'Kills by this hull',damage:'Damage by this hull',destroyed:'Enemy hulls destroyed',lost:'Lost'};
  const requestedColumns=typeof columns!=='string'?[]:columns?columns.split(','):Object.keys(columnLabels);
  const link=node('a','Inspect player');link.href='#lab/lookup/object/'+encodeURIComponent(player);
  const header=node('header',null,'workspace-header'),actions=node('div',null,'actions');header.append(node('h3','Service record · '+player),actions);actions.append(link,button('Refresh record',()=>load()));
  const filters=node('div',null,'record-filters'),viewLabel=node('label','View'),viewInput=node('select'),familyLabel=node('label','Section'),familyInput=node('select'),searchLabel=node('label','Find a record or hull'),search=node('input');search.type='search';
  for(const [v,t] of [['record','Achievements'],['tally','Hull tally']]){const option=node('option',t);option.value=v;viewInput.append(option);}viewInput.value=view;viewLabel.append(viewInput);
  for(const f of [{key:'',label:'All sections'},...(catalogue?.FAMILIES||[])]){const o=node('option',f.label);o.value=f.key;familyInput.append(o);}familyInput.value=selectedFamily;familyLabel.append(familyInput);searchLabel.append(search);filters.append(viewLabel,familyLabel,searchLabel);
  const status=node('p'),content=node('div'),coverage=node('details');status.setAttribute('role','status');host.replaceChildren(header,filters,status,content,coverage);
  search.oninput=()=>{query=search.value.toLowerCase().trim();draw();};familyInput.onchange=()=>{selectedFamily=familyInput.value;draw();};viewInput.onchange=()=>{view=viewInput.value;draw();};
  function table(labels){const scroll=node('div',null,'table-scroll'),table=node('table',null,'service-record-table'),head=node('thead'),tr=node('tr'),body=node('tbody');scroll.tabIndex=0;scroll.setAttribute('role','region');scroll.setAttribute('aria-label',view==='record'?'Achievements':'Hull tally');for(const label of labels){const th=node('th',label);th.scope='col';tr.append(th);}head.append(tr);table.append(head,body);scroll.append(table);content.append(scroll);return {body,head:tr};}
  function draw(){if(!data)return;content.replaceChildren();familyLabel.hidden=view!=='record';
   if(view==='record'){
    const rows=catalogue.FAMILIES.filter(f=>!selectedFamily||f.key===selectedFamily).flatMap(f=>f.rows.map(r=>({...r,familyLabel:f.label}))).filter(r=>(r.name+' '+r.familyLabel).toLowerCase().includes(query));
    const {body}=table(['Achievement','Recorded','Tier','Next threshold']);
    for(const row of rows){const count=value(data.counters?.[row.key]),tier=catalogue.tierOf(count,row),tr=node('tr'),name=node('th',row.name);name.scope='row';if(!selectedFamily)name.append(node('small',row.familyLabel));tr.append(name,node('td',format(count,row)),node('td',count===null?'Unavailable':tier.tier?catalogue.ROMAN[tier.tier]:'Not earned'),node('td',count===null?'Unavailable':tier.next===null?'Highest tier':format(tier.next,row)));body.append(tr);}
    status.textContent=rows.length+' achievements · Read '+data.readAt+'. Native records may be cached for up to three minutes.';
    if(!rows.length)content.append(node('p','No matching achievements.'));
   }else{
    const rows=(data.hulls||[]).filter(h=>String(h.type).toLowerCase().includes(query)).slice().sort((a,b)=>{if(sort==='type')return String(a.type).localeCompare(String(b.type))*(descending?-1:1);const av=value(a[sort]),bv=value(b[sort]);if(av===null)return bv===null?0:1;if(bv===null)return -1;return (av-bv)*(descending?-1:1);});
    const cols=requestedColumns,keys=['type',...cols],{body,head}=table(['Hull',...cols.map(k=>columnLabels[k])]);
    [...head.children].forEach((th,i)=>{const key=keys[i],label=th.textContent;th.textContent='';th.setAttribute('aria-sort',sort===key?(descending?'descending':'ascending'):'none');th.append(button(label,()=>{descending=sort===key?!descending:key!=='type';sort=key;draw();[...content.querySelectorAll('thead button')][i]?.focus();}));});
    for(const hull of rows){const tr=node('tr'),name=node('th',String(hull.type));name.scope='row';const slug=catalogue.artSlug(hull.type);if(slug){const art=node('img');art.src='../img/structs/'+slug+'/'+slug+'-struct-base.png';art.alt='';art.loading='lazy';art.className='record-hull-art';art.onerror=()=>art.remove();name.prepend(art);}tr.append(name);for(const col of cols)tr.append(node('td',format(value(hull[col]))));body.append(tr);}
    status.textContent=rows.length+' hull types · Read '+data.readAt+'. Native records may be cached for up to three minutes.';
    if(!rows.length)content.append(node('p','No hull records returned for this filter.'));
    const ambit=node('dl',null,'object-facts');content.append(node('h4','Enemy hulls destroyed by ambit'),ambit);for(const name of ['land','water','air','space'])ambit.append(node('dt',name[0].toUpperCase()+name.slice(1)),node('dd',format(value(data.ambits?.kills?.[name]))));
   }
  }
  async function load(){const turn=++serial;data=null;content.replaceChildren();coverage.replaceChildren();status.textContent='Reading service record…';try{
    if(!catalogue)throw Error('Achievement definitions unavailable.');if(!/^1-\d{1,9}$/.test(player))throw Error('An exact player ID is required.');
    if(family&&!catalogue.FAMILIES.some(f=>f.key===family))throw Error('Saved achievement section is not supported.');
    if(!requestedColumns.length||requestedColumns.some(k=>!Object.hasOwn(columnLabels,k))||new Set(requestedColumns).size!==requestedColumns.length)throw Error('Saved hull columns are not supported.');
    const result=await services.playerAchievements(player);if(!current()||turn!==serial)return;if(result?.player_id!==player||!result.counters||!Array.isArray(result.hulls))throw Error('Service record did not match the requested player.');
    data={...result,readAt:new Date().toLocaleTimeString()};coverage.append(node('summary','Record coverage'),node('p','Combat coverage: '+(result.coverage?.combat==='full'?'Available':'Incomplete or unavailable')+'. Unavailable values are not zero.'));
    for(const [source,reason] of Object.entries(result.unavailable||{}))coverage.append(node('p',source+': '+String(reason)));
    if(result.height)coverage.append(node('p','Observed chain height: '+result.height+'. Historical counters may come from earlier indexed activity.'));draw();
   }catch(error){if(current()&&turn===serial){status.textContent='Service record unavailable. '+String(error.message||error);content.append(button('Retry record',load));}}
  }
  load();
 };
})();
