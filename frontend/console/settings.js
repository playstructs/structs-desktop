(function(){
 'use strict';
 window.ConsoleSettings=({host,services,node,button,current})=>{
  host.replaceChildren();const header=node('header',null,'workspace-header'),intro=node('div');intro.append(node('h1','Settings'),node('p','Notifications','muted'));const sound=node('a','Sound mixer');sound.href='#lab/sound';header.append(intro,sound);host.append(header);
  const navigation=node('div',null,'energy-navigation');for(const [label,href] of [['Notifications','#settings'],['Engine','#settings/engine'],['Price book','#settings/prices']]){const link=node('a',label);link.href=href;if(location.hash===href||(!location.hash&&href==='#settings'))link.setAttribute('aria-current','page');navigation.append(link);}host.append(navigation);
  if(location.hash==='#settings/prices'){intro.querySelector('p').textContent='Price book';sound.textContent='Open Energy market';sound.href='#energy/market';window.ConsolePriceSettings({host,services,node,button,current});return;}
  if(location.hash==='#settings/engine'){intro.querySelector('p').textContent='Hashing engine';sound.textContent='Open Cluster';sound.href='#cluster';window.ConsoleEngineSettings({host,services,node,button,current});return;}
  const controls=node('div',null,'actions'),search=node('input'),group=node('select'),refresh=button('Refresh',load);search.type='search';search.placeholder='Find an event';search.setAttribute('aria-label','Find notification event');group.setAttribute('aria-label','Notification group');controls.append(search,group,refresh);
  const permission=node('p'),status=node('p'),layout=node('div',null,'settings-layout'),list=node('section'),editor=node('section',null,'settings-editor');status.setAttribute('role','status');layout.append(list,editor);host.append(controls,permission,status,layout);
  const names={os:'Desktop',alert:'Alerts',needs:'Needs you',feed:'Activity feed',hud:'Game HUD'};let data=null,selected=null,serial=0,busy=false;
  const active=()=>current()&&host.isConnected;
  function valid(value){return Array.isArray(value?.rows)&&Array.isArray(value?.cues)&&value.rows.every(r=>typeof r.row==='string'&&r.dests);}
  function muted(row){return Number(row.mute_until_ms)>Date.now();}
  function cueName(id){return data.cues.find(c=>c.id===id)?.label||id||'No sound';}
  function draw(){
   const scrollTop=list.querySelector('.table-scroll')?.scrollTop||0;
   const query=search.value.trim().toLowerCase(),rows=data.rows.filter(r=>(!group.value||r.group===group.value)&&[r.label,r.group].join(' ').toLowerCase().includes(query));
   list.replaceChildren();const table=node('table'),head=node('thead'),tr=node('tr'),body=node('tbody');for(const name of ['Event','Delivery','Sound']){const th=node('th',name);th.scope='col';tr.append(th);}head.append(tr);table.append(head,body);
   for(const row of rows){const tr=node('tr'),name=node('th'),pick=button(row.label,()=>{selected=row.row;draw();editor.querySelector('h2').focus();});name.scope='row';pick.className='text-button';pick.setAttribute('aria-pressed',String(selected===row.row));pick.dataset.event=row.row;name.append(pick,node('small',row.group));const delivery=Object.entries(names).filter(([key])=>row.dests[key]?.on).map(([,label])=>label).join(' · ')||'No destinations';tr.append(name,node('td',muted(row)?'Muted until '+new Date(row.mute_until_ms).toLocaleTimeString():delivery),node('td',cueName(row.cue)));if(selected===row.row)tr.className='selected';body.append(tr);}
   const scroll=node('div',null,'table-scroll');scroll.tabIndex=0;scroll.setAttribute('role','region');scroll.setAttribute('aria-label','Notification events');scroll.append(table);list.append(scroll);scroll.scrollTop=scrollTop;if(!rows.length)list.append(node('p','No events match.'));
   const row=data.rows.find(r=>r.row===selected);editor.replaceChildren();if(!row){editor.append(node('p','Choose an event to change its delivery.'));return;}
   const title=node('h2',row.label);title.tabIndex=-1;editor.append(title,node('p',row.group,'muted'));const fields=node('fieldset'),legend=node('legend','Deliver to');fields.append(legend);
   for(const [key,label] of Object.entries(names)){const cell=row.dests[key];if(!cell)continue;const wrap=node('label',null,'notification-toggle'),input=node('input');input.type='checkbox';input.checked=cell.on===true;input.disabled=busy||!cell.allowed||cell.locked;input.dataset.setting=key;wrap.append(input,node('span',label+(cell.locked?' · Always on':!cell.allowed?' · Not available':'')));input.onchange=()=>save(row,{dest:key,on:input.checked},key);fields.append(wrap);}editor.append(fields);
   const label=node('label','Sound cue'),cue=node('select');cue.dataset.setting='sound';for(const c of [{id:'',label:'No sound'},...data.cues]){const option=node('option',c.label);option.value=c.id;cue.append(option);}if(row.cue&&!data.cues.some(c=>c.id===row.cue)){const option=node('option',row.cue);option.value=row.cue;cue.append(option);}cue.value=row.cue||'';cue.disabled=busy;cue.onchange=()=>save(row,{dest:'sound',cue:cue.value||null},'sound');label.append(cue);editor.append(label);
   const mute=button(muted(row)?'Unmute':'Mute for 1 hour',()=>save(row,{dest:'mute',minutes:muted(row)?0:60},'mute'));mute.dataset.setting='mute';mute.disabled=busy;editor.append(mute,node('p','Muting pauses desktop alerts, in-app alerts and sound. Activity and Needs you remain available.','muted'));if(row.opens)editor.append(node('p','Notification opens: '+row.opens,'muted'));
  }
  async function save(before,change,focus){
   if(busy||!active())return;busy=true;++serial;refresh.disabled=true;status.textContent='Saving '+before.label+'…';draw();
   try{const next=await services.saveNotificationRoute(before,change,active);if(!active())return;if(!valid(next))throw Error('Settings response unavailable.');data=next;status.textContent=before.label+' saved.';}
   catch(error){if(active())status.textContent=String(error.message||error)+' Refresh to check current settings.';}
   finally{busy=false;if(active()){refresh.disabled=false;draw();if(selected===before.row)editor.querySelector('[data-setting="'+focus+'"]')?.focus();}}
  }
  async function load(){if(busy)return;const token=++serial;refresh.disabled=true;status.textContent='Reading notification settings…';try{const next=await services.notificationRoutes();if(!active()||token!==serial)return;if(!valid(next))throw Error('Notification settings unavailable.');data=next;const was=group.value;group.replaceChildren();for(const name of ['',...new Set(data.rows.map(r=>r.group))]){const option=node('option',name||'All groups');option.value=name;group.append(option);}group.value=was;if(group.selectedIndex<0)group.value='';if(!data.rows.some(r=>r.row===selected))selected=data.rows[0]?.row||null;permission.textContent=data.permission===false?'Desktop notifications are blocked by the operating system. In-app delivery is still configurable.':'';status.textContent=data.rows.length+' events';draw();}catch(error){if(active()&&token===serial)status.textContent=String(error.message||error);}finally{if(active()&&token===serial)refresh.disabled=false;}}
  search.oninput=()=>{if(data)draw();};group.onchange=()=>{if(data)draw();};load();
 };
})();
