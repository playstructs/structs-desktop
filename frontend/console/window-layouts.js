(function(){
 'use strict';
 window.ConsoleWindowLayouts=({host,services,node,button,current})=>{
  const root=node('section',null,'window-layouts');host.append(root);if(window.__BOARD_WEB__){root.append(node('p','Named window layouts are available in the Structs desktop app. Use Separate window to arrange browser workspaces.'));return;}
  const status=node('p'),toolbar=node('div',null,'actions'),body=node('div'),reportHost=node('section');status.setAttribute('role','status');root.append(node('p','Save the current Console windows, their views and placements. Restore selected windows; other open windows stay where they are.'),toolbar,status,body,reportHost);
  const refresh=button('Refresh windows',load);toolbar.append(refresh);let serial=0,data,busy=false,selected=null,report=null,layoutQuery='';const key='structs.console.layout-report.'+(new URLSearchParams(location.search).get('workspace')||'main'),active=()=>current()&&root.isConnected;
  try{const saved=JSON.parse(localStorage.getItem(key));if(saved&&typeof saved.name==='string'&&Number.isSafeInteger(saved.revision)&&Array.isArray(saved.rows)&&saved.rows.every(r=>r&&typeof r.state==='string'&&typeof r.window?.label==='string'&&typeof r.window.route==='string')){report=saved;for(const row of report.rows)if(row.state==='Restoring')row.state='Outcome unknown';else if(row.state==='Waiting')row.state='Not attempted';}}catch{}
  function journal(){try{localStorage.setItem(key,JSON.stringify(report));}catch{status.textContent='Restore report could not be saved on this device.';}}
  function drawReport(){reportHost.replaceChildren();if(!report)return;const heading=node('h2','Restore report · '+report.name);heading.tabIndex=-1;reportHost.append(heading);const list=node('ul');for(const row of report.rows){const li=node('li',title(row.window)+' · '+row.state+(row.error?' · '+row.error:''));if(['Failed','Outcome unknown','Not attempted'].includes(row.state)){if(row.preview){const g=row.preview.geometry;li.append(node('p','Planned placement: '+g.x+', '+g.y+' · '+g.width+' × '+g.height));const retry=button((row.state==='Not attempted'?'Restore ':'Retry ')+title(row.window),()=>restore(report,[row]));retry.disabled=busy;li.append(retry);}else{const check=button('Review placement for '+title(row.window),async()=>{if(busy)return;check.disabled=true;try{const preview=await services.previewDesktopWindow(report.name,report.revision,row.window.label,'saved');if(!active())return;row.preview=preview;journal();drawReport();}catch(error){if(active()){row.error=String(error.message||error);drawReport();}}});check.disabled=busy;li.append(check);}}list.append(li);}reportHost.append(list);}
  function title(p){const slot=p.label==='console'?'Console':p.label.replace('console-','').replace(/^./,c=>c.toUpperCase()),view=(window.ConsoleDestinations||[]).find(d=>d.hash==='#'+p.route)?.label||p.route.replace(/^./,c=>c.toUpperCase());return slot===view?view:slot+' · '+view;}
  function table(windows){
   const wrap=node('div',null,'table-scroll'),table=node('table'),head=table.createTHead().insertRow(),rows=table.createTBody();
   for(const name of ['Window / view','Position · px','Size · px','State']){
    const th=node('th',name);th.scope='col';head.append(th);
   }
   for(const p of windows){
    const row=rows.insertRow();
    row.append(node('td',title(p)),node('td',p.x+', '+p.y),node('td',p.width+' × '+p.height),node('td',p.maximized?'Maximized':'Windowed'));
   }
   wrap.tabIndex=0;wrap.setAttribute('role','region');wrap.setAttribute('aria-label','Window placements');wrap.append(table);
   return wrap;
  }
  function draw(){body.replaceChildren();refresh.disabled=busy;if(!data)return;
   const startup=node('section'),startupForm=node('form',null,'actions'),startupLabel=node('label','On next launch'),choice=node('select'),startupSave=button('Save startup choice',()=>{}),startupNote=node('p');choice.setAttribute('aria-label','Console startup');
   const last=node('option','Reopen last session');last.value='';choice.append(last);for(const layout of data.layouts){const option=node('option',layout.name);option.value=layout.name;choice.append(option);}choice.value=data.startup_layout||'';startupLabel.append(choice);startupSave.type='submit';startupForm.append(startupLabel,startupSave);startup.append(node('h2','Console startup'),startupForm,startupNote);
   function previewStartup(){startupNote.textContent=choice.value?'On the next app launch, open the windows in “'+choice.value+'”. Later edits to that saved layout also apply at startup.':'On the next app launch, reopen Console windows that were left open when the app quit.';startupSave.disabled=busy||choice.value===(data.startup_layout||'');}choice.onchange=previewStartup;previewStartup();
   startupForm.onsubmit=async event=>{event.preventDefault();if(busy||startupSave.disabled||!active())return;const name=choice.value||null,revision=data.revision;busy=true;++serial;draw();status.textContent='Saving startup choice…';try{const saved=await services.setStartupLayout(name,revision);if(!Number.isSafeInteger(saved))throw Error('Startup save acknowledgement unavailable. Refresh before retrying.');if(active())status.textContent='Startup choice saved. Current windows stay open.';}catch(error){if(active())status.textContent=String(error.message||error);}finally{busy=false;if(active())await load(false);}};
   if(data.startup_report){if(data.startup_report.rows?.some(row=>row.state==='Failed'))startup.append(node('p','Some windows did not restore at startup. Review the original startup report.'));startup.append(button('View original startup report',()=>{report=JSON.parse(JSON.stringify(data.startup_report));journal();drawReport();reportHost.scrollIntoView?.({block:'nearest'});}));}

   const saveSection=node('section'),name=node('input'),form=node('form',null,'actions'),label=node('label','Layout name');name.required=true;name.maxLength=60;name.value=selected||'';name.setAttribute('aria-label','Layout name');label.append(name);const save=button('Save shown arrangement',()=>{});save.type='submit';form.append(label,save);saveSection.append(node('h2','Current arrangement'),table(data.windows),form);body.append(saveSection);
   form.onsubmit=async e=>{e.preventDefault();if(busy||!form.reportValidity())return;const layout={name:name.value.trim(),windows:data.windows},existing=data.layouts.some(l=>l.name===layout.name);if(existing){const review=node('section');review.append(node('p','Replace saved layout “'+layout.name+'” with the arrangement shown above?'),button('Replace layout',()=>saveLayout(layout)),button('Cancel',()=>review.remove()));form.after(review);save.disabled=true;review.querySelectorAll('button')[1].onclick=()=>{review.remove();save.disabled=false;};}else await saveLayout(layout);};
   const library=node('section',null,'layout-library');
   library.append(node('h2','Saved layouts'));
   const entries=node('ul'),search=node('input'),empty=node('p');
   if(data.layouts.length){
    search.type='search';search.placeholder='Find a layout or window';search.setAttribute('aria-label',search.placeholder);
    search.value=layoutQuery;library.append(search);
   }
   function filterLayouts(){
    layoutQuery=search.value;
    const query=layoutQuery.trim().toLowerCase();
    let matches=0;
    for(const entry of entries.children){
     entry.hidden=!entry.dataset.search.includes(query);
     if(!entry.hidden)matches++;
    }
    empty.textContent=data.layouts.length?'No layouts match this search.':'No saved layouts.';
    empty.hidden=matches>0;
   }
   for(const layout of data.layouts){
    const entry=node('li'),views=layout.windows.map(title);
    const b=button(layout.name,()=>{
     selected=layout.name;draw();
     const heading=body.querySelector('.restore-layout-review h2');
     heading?.focus({preventScroll:true});heading?.scrollIntoView?.({block:'nearest'});
    });
    b.disabled=busy;b.setAttribute('aria-pressed',String(layout.name===selected));
    entry.dataset.search=[layout.name,...views,...layout.windows.map(p=>p.route)].join(' ').toLowerCase();
    entry.append(b,node('span',views.join(' · ')));entries.append(entry);
   }
   search.oninput=filterLayouts;filterLayouts();library.append(entries,empty);
   body.prepend(library);
   const layout=data.layouts.find(l=>l.name===selected);
   if(layout){const review=node('section');library.after(review);restoreReview(layout,review);}
   body.append(startup);
   body.querySelectorAll('input,select,button').forEach(el=>{if(busy)el.disabled=true;});drawReport();
  }
  function restoreReview(layout,review){
   const selection=new Set(layout.windows.map(p=>p.label)),plans=new Map(),pending=new Set(),turns=new Map();
   review.className='restore-layout-review';const heading=node('h2','Review '+layout.name);heading.tabIndex=-1;review.append(heading,node('p','Review the destination and planned placement before restoring. Uncheck a window to leave it parked. Restoring a view can replace an unsaved editor in that window.'));
   const grid=node('div',null,'table-scroll layout-destinations'),placements=node('table');
   grid.tabIndex=0;grid.setAttribute('role','region');grid.setAttribute('aria-label','Review window destinations');
   const header=placements.createTHead().insertRow(),rows=placements.createTBody();
   for(const label of ['Restore window','Current view','Restore to','Planned placement · px']){
    const th=node('th',label);th.scope='col';header.append(th);
   }
   grid.append(placements);review.append(grid);
   const apply=button('Restore selected windows',()=>{if(busy||apply.disabled)return;const rows=layout.windows.map(p=>({window:{...p},preview:plans.get(p.label),state:selection.has(p.label)?'Waiting':'Parked'}));rows.sort((a,b)=>(a.window.label===data.current_label?1:0)-(b.window.label===data.current_label?1:0));report={name:layout.name,revision:data.revision,rows};journal();restore(report,rows.filter(r=>r.state==='Waiting'));});
   function ready(){apply.disabled=busy||!selection.size||[...selection].some(label=>pending.has(label)||!plans.has(label));}
   layout.windows.forEach(p=>{
    const row=rows.insertRow(),name=node('th'),label=node('label'),check=node('input');
    name.scope='row';check.type='checkbox';check.checked=true;
    check.setAttribute('aria-label','Restore '+title(p));
    check.onchange=()=>{
     if(check.checked)selection.add(p.label);else selection.delete(p.label);
     select.disabled=!check.checked;
     ready();
    };
    label.append(check,node('span',title(p)));name.append(label);
    const open=data.windows.find(w=>w.label===p.label),change=node('td');
    if(!open)change.textContent='Will open';
    else if(open.route===p.route)change.textContent='Same view';
    else change.append(node('strong','Will switch from'),node('span',title(open)));
    row.append(name,change);
    const where=node('td'),select=node('select'),proposed=node('td'),saved=node('option','Saved position');saved.value='saved';select.append(saved);select.setAttribute('aria-label','Display for '+title(p));for(const display of data.displays||[]){const option=node('option',display.name);option.value=display.key;select.append(option);}where.append(select);row.append(where,proposed);
    change.dataset.label='Current view';where.dataset.label='Restore to';proposed.dataset.label='Placement · px';
    async function preview(){const turn=(turns.get(p.label)||0)+1;turns.set(p.label,turn);const display=select.value;plans.delete(p.label);pending.add(p.label);proposed.textContent='Checking displays…';ready();try{const plan=await services.previewDesktopWindow(layout.name,data.revision,p.label,display);if(!active()||!review.isConnected||turn!==turns.get(p.label))return;if(plan?.geometry?.label!==p.label||plan.display!==display||typeof plan.displays!=='string')throw Error('Placement preview unavailable.');plans.set(p.label,plan);const g=plan.geometry;
     const adjusted=g.x!==p.x||g.y!==p.y||g.width!==p.width||g.height!==p.height;
     proposed.replaceChildren(node('span',g.x+', '+g.y+' · '+g.width+' × '+g.height+(p.maximized?' · Maximized':'')));
     if(adjusted)proposed.append(node('small','Adjusted from '+p.x+', '+p.y+' · '+p.width+' × '+p.height));}catch(error){if(active()&&review.isConnected&&turn===turns.get(p.label)){proposed.replaceChildren(node('p',String(error.message||error)),button('Check again',preview));}}finally{if(turn===turns.get(p.label)){pending.delete(p.label);ready();}}}
    select.onchange=preview;preview();
   });
   const remove=button('Delete saved layout',()=>{if(busy)return;const confirm=button('Confirm delete '+layout.name,()=>saveLayout(layout,true));review.append(node('p','Delete this saved arrangement? Open windows stay open.'+(data.startup_layout===layout.name?' Startup will return to reopening the last session.':'')),confirm);remove.disabled=true;});remove.disabled=busy;review.append(apply,remove);ready();
  }
  async function saveLayout(layout,remove=false){if(busy||!active())return;busy=true;++serial;draw();status.textContent='Saving layout…';try{const revision=await services.saveDesktopLayout(layout,data.revision,remove);if(!Number.isSafeInteger(revision))throw Error('Save acknowledgement unavailable. Refresh before retrying.');if(!active())return;selected=remove?null:layout.name;status.textContent=remove?'Layout deleted.':'Layout saved.';}catch(e){if(active())status.textContent=String(e.message||e);}finally{busy=false;if(active())await load(false);}}
  async function restore(plan,rows){
   if(busy||!active())return;
   busy=true;++serial;refresh.disabled=true;
   const controls=[...body.querySelectorAll('button,input,select')].filter(el=>!el.disabled);
   controls.forEach(el=>{el.disabled=true;});
   for(const row of rows){
    if(!active()){row.state='Not attempted';journal();continue;}
    row.state='Restoring';delete row.error;journal();drawReport();
    try{
     const result=await services.restoreDesktopWindow(plan.name,plan.revision,row.window.label,row.preview);
     if(result?.label!==row.window.label||result.status!=='restored')throw Error('Restore acknowledgement unavailable.');
     row.state=result.adjusted?'Restored · placement adjusted':'Restored';
    }catch(e){row.state='Failed';row.error=String(e.message||e);}
    journal();
   }
   busy=false;
   if(active()){
    controls.forEach(el=>{el.disabled=false;});
    status.textContent='Restore finished.';drawReport();await load(false);
    reportHost.querySelector('h2')?.focus();
   }
  }
  async function load(clear=true){if(busy)return;const turn=++serial;refresh.disabled=true;if(clear)status.textContent='Reading windows and layouts…';try{const result=await services.desktopLayouts();if(!active()||turn!==serial)return;if(!Number.isSafeInteger(result?.revision)||!Array.isArray(result.windows)||!Array.isArray(result.layouts))throw Error('Window layouts unavailable.');data=result;draw();if(clear)status.textContent='';}catch(e){if(active()&&turn===serial)status.textContent=String(e.message||e);}finally{if(active()&&turn===serial)refresh.disabled=false;}}
  drawReport();load();
 };
})();
